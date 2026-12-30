// ADR-0235: plano de envio ao Full. A regra e as travas vivem nas RPCs; aqui entram a validação do corpo e a
// releitura da situação no ML. Só leitura no ML.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import type { SituacaoFull } from '../_shared/reposicao/tipos.ts';
import type { RespostaAcao } from './acoes.ts';

export interface DepsEnvioFull {
  db: SupabaseClient;
  /** Situação ao vivo só destes produtos. */
  situacaoFull(codigosPai: string[]): Promise<Record<string, SituacaoFull>>;
  /** ADR-0236: enfileira o envio de estoque dos SKUs cuja reserva mudou. */
  enviarReservas(): Promise<unknown>;
  /** Dos SKUs dados, os que o ML ainda vende acima do vendável, ou que não deu para ler. */
  aindaAVenda(codigos: string[]): Promise<string[]>;
}

const ACOES = new Set(['reservar', 'quantidade', 'separar', 'conferir', 'remessa', 'anuncios', 'cancelar', 'despachar', 'desfazer_despacho']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MOTIVO: Record<Exclude<SituacaoFull, 'fora'>, string> = {
  full: 'já está no Full', kit: 'faz parte de um kit', nao_lida: 'não pôde ser lido no Mercado Livre agora',
};
const erro = (status: number, mensagem: string): RespostaAcao => ({ status, body: { error: mensagem } });
const STATUS: Record<string, number> = { P0002: 404, '23514': 409, '23505': 409, '22023': 400, '22P02': 400, '22003': 400 };

function responder(r: { data: unknown; error: { code?: string; message: string } | null }): RespostaAcao {
  if (!r.error) return { status: 200, body: { ok: true, ...(r.data as Record<string, unknown> | null) } };
  const status = STATUS[r.error.code ?? ''];
  if (!status) throw new Error(`reposicao/envio full: ${r.error.message}`);
  // 23505 e erros de conversão trazem texto do Postgres em inglês.
  return erro(status, ['P0002', '23514', '22023'].includes(r.error.code!) && !/violates/.test(r.error.message)
    ? r.error.message : status === 409 ? 'Outra pessoa mudou o plano agora. Atualize e tente de novo.' : 'Dados inválidos.');
}

/** Antes de liberar o caminhão, o ML precisa mostrar que as peças saíram da venda. Se não mostra, pede o envio de novo. */
async function recusaAVenda(deps: DepsEnvioFull, orgId: string, envioId: string): Promise<RespostaAcao | null> {
  const { data, error } = await deps.db.from('envios_full_itens').select('codigo, produto, cor, tamanho')
    .eq('org_id', orgId).eq('envio_id', envioId).eq('aberto', true);
  if (error) throw new Error(`reposicao/envio full itens: ${error.message}`);
  const itens = (data ?? []) as { codigo: string; produto: string; cor: string | null; tamanho: string | null }[];
  const ruins = new Set(await deps.aindaAVenda(itens.map((i) => i.codigo)));
  if (!ruins.size) return null;
  const { error: e } = await deps.db.from('envios_full_push').update({ enfileirado_em: null, pedido_em: new Date().toISOString() })
    .eq('org_id', orgId).in('codigo', [...ruins]);
  if (e) throw new Error(`reposicao/envio full push: ${e.message}`);
  const nomes = itens.filter((i) => ruins.has(i.codigo)).map((i) => [i.produto, i.cor, i.tamanho].filter(Boolean).join(' '));
  return erro(409, `Não despache ainda. O Mercado Livre não confirmou a saída da venda de: ${nomes.slice(0, 5).join('; ')}${nomes.length > 5 ? ` e mais ${nomes.length - 5}` : ''}. Já pedi de novo. Tente em 2 minutos.`);
}

/** Produto que virou Full, kit ou não foi lido não entra em plano nem é reservado. */
async function recusaSituacao(deps: DepsEnvioFull, itens: { codigo_pai: string; produto: string }[]): Promise<RespostaAcao | null> {
  const nomes = new Map(itens.map((i) => [i.codigo_pai, i.produto]));
  const situacoes = await deps.situacaoFull([...nomes.keys()]);
  const ruins = [...nomes].flatMap(([pai, nome]) => {
    const s = situacoes[pai];
    return s === 'fora' ? [] : [`${nome} ${s ? MOTIVO[s] : 'não tem anúncio no Mercado Livre'}`];
  });
  return ruins.length ? erro(409, `Não dá para reservar: ${ruins.slice(0, 5).join('; ')}${ruins.length > 5 ? ` e mais ${ruins.length - 5}` : ''}. Tire do plano ou tente de novo.`) : null;
}

export async function processarEnvioFull(deps: DepsEnvioFull, ctx: { orgId: string; userId: string }, c: Record<string, unknown>): Promise<RespostaAcao> {
  if (c.action === 'envio_full_salvar') {
    if (!Array.isArray(c.itens) || !c.itens.length || c.itens.length > 1000) return erro(400, 'Marque pelo menos um produto.');
    const rascunho = c.rascunhoId ?? null;
    if (rascunho !== null && (typeof rascunho !== 'string' || !UUID.test(rascunho))) return erro(400, 'Dados inválidos.');
    return responder(await deps.db.rpc('envio_full_salvar', { p_org: ctx.orgId, p_user: ctx.userId, p_rascunho: rascunho, p_itens: c.itens }));
  }
  const acao = String(c.acao ?? '');
  // A fila é durável no banco: falhar aqui não desfaz a ação, e a reconciliação diária recolhe.
  const enviar = () => deps.enviarReservas().catch((e) => console.error('envio_full_push_falhou', ctx.orgId, String(e)));
  if (!ACOES.has(acao) || typeof c.envioId !== 'string' || !UUID.test(c.envioId)) return erro(400, 'Dados inválidos.');
  if (acao === 'reservar') {
    const { data, error } = await deps.db.from('envios_full_itens').select('codigo_pai, produto').eq('org_id', ctx.orgId).eq('envio_id', c.envioId).eq('aberto', true);
    if (error) throw new Error(`reposicao/envio full itens: ${error.message}`);
    const recusa = await recusaSituacao(deps, (data ?? []) as { codigo_pai: string; produto: string }[]);
    if (recusa) return recusa;
  }
  if (acao === 'despachar' || acao === 'desfazer_despacho') {
    if (acao === 'despachar') {
      const recusa = await recusaAVenda(deps, ctx.orgId, c.envioId);
      await enviar();
      if (recusa) return recusa;
    }
    return responder(await deps.db.rpc('envio_full_despachar', {
      p_org: ctx.orgId, p_user: ctx.userId, p_envio: c.envioId, p_valor: acao === 'despachar', p_dados: c.dados ?? {},
    }));
  }
  const r = responder(await deps.db.rpc('envio_full_acao', {
    p_org: ctx.orgId, p_user: ctx.userId, p_envio: c.envioId, p_acao: acao, p_dados: c.dados ?? {},
  }));
  if (r.status === 200 && ['reservar', 'quantidade', 'cancelar'].includes(acao)) await enviar();
  return r;
}
