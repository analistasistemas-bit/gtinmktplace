// ADR-0235: plano de envio ao Full. A regra e as travas vivem nas RPCs; aqui entram a validação do corpo e a
// releitura da situação no ML. Só leitura no ML.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import type { SituacaoFull } from '../_shared/reposicao/tipos.ts';
import type { RespostaAcao } from './acoes.ts';
import type { MotivoMl } from './a-venda.ts';

export interface DepsEnvioFull {
  db: SupabaseClient;
  /** Situação ao vivo só destes produtos. */
  situacaoFull(codigosPai: string[]): Promise<Record<string, SituacaoFull>>;
  /** ADR-0236: enfileira o envio de estoque dos SKUs cuja reserva mudou. */
  enviarReservas(): Promise<unknown>;
  /** Dos SKUs dados, os que o ML ainda vende (`saiu`) ou anuncia diferente do PubliAI (`igual`), ou que não deu para ler. */
  reprovadosNoMl(regra: 'saiu' | 'igual', codigos: string[]): Promise<Map<string, MotivoMl>>;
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

interface ItemLido { codigo: string; codigo_pai: string; produto: string; cor: string | null; tamanho: string | null }
async function lerItens(deps: DepsEnvioFull, orgId: string, envioId: string): Promise<ItemLido[]> {
  const { data, error } = await deps.db.from('envios_full_itens').select('codigo, codigo_pai, produto, cor, tamanho')
    .eq('org_id', orgId).eq('envio_id', envioId).eq('aberto', true);
  if (error) throw new Error(`reposicao/envio full itens: ${error.message}`);
  return (data ?? []) as ItemLido[];
}
const nomesDe = (itens: ItemLido[], ruins: { has(codigo: string): boolean }): string => {
  const nomes = itens.filter((i) => ruins.has(i.codigo)).map((i) => [i.produto, i.cor, i.tamanho].filter(Boolean).join(' '));
  return `${nomes.slice(0, 5).join('; ')}${nomes.length > 5 ? ` e mais ${nomes.length - 5}` : ''}`;
};

/** Envio na fila há mais que isso sem confirmação: as retentativas acabaram, pede de novo. */
const ESPERA_ENVIO_MS = 2 * 60 * 1000;

/**
 * Antes de liberar o caminhão: (1) nenhuma atualização do anúncio em andamento, (2) o envio da reserva atual foi confirmado e
 * (3) o ML mostra as peças fora da venda. Nessa ordem: um zero lido antes da confirmação pode ser de uma reserva anterior, com o envio que a desfaz ainda a caminho.
 */
async function recusaAVenda(deps: DepsEnvioFull, orgId: string, envioId: string): Promise<RespostaAcao | null> {
  const itens = await lerItens(deps, orgId, envioId);
  const codigos = itens.map((i) => i.codigo);
  // Atualização que já rodava quando a peça foi reservada grava o número antigo ao terminar. A que começar depois já lê a reserva.
  const pais = [...new Set(itens.map((i) => i.codigo_pai))];
  const [publicando, compondo] = await Promise.all([
    deps.db.from('familias').select('codigo_pai').eq('org_id', orgId).in('codigo_pai', pais).eq('status', 'publicando'),
    deps.db.from('anuncios_externos').select('codigo_pai').eq('org_id', orgId).in('codigo_pai', pais).eq('mudando_composicao', true),
  ]);
  if (publicando.error || compondo.error) throw new Error(`reposicao/envio full atualização: ${(publicando.error ?? compondo.error)!.message}`);
  const ocupados = new Set([...publicando.data, ...compondo.data].map((l) => l.codigo_pai as string));
  if (ocupados.size) {
    const nomes = [...new Set(itens.filter((i) => ocupados.has(i.codigo_pai)).map((i) => i.produto))];
    return erro(409, `Não despache ainda. O anúncio está sendo atualizado: ${nomes.slice(0, 5).join('; ')}. Espere terminar e tente de novo.`);
  }
  const { data: pendentes, error } = await deps.db.from('envios_full_push').select('codigo, enfileirado_em')
    .eq('org_id', orgId).in('codigo', codigos).is('aplicado_em', null);
  if (error) throw new Error(`reposicao/envio full push: ${error.message}`);
  if (pendentes?.length) {
    const parados = pendentes.filter((p) => p.enfileirado_em && Date.now() - Date.parse(p.enfileirado_em) > ESPERA_ENVIO_MS).map((p) => p.codigo);
    // Reenviar só com o ML lido e no mesmo número ou acima: abaixo é venda ainda sem baixa, e o envio a devolveria.
    const lidos = parados.length ? await deps.reprovadosNoMl('igual', parados) : new Map<string, MotivoMl>();
    const refazer = parados.filter((c) => (lidos.get(c) ?? 'acima') === 'acima');
    if (refazer.length) {
      const { error: e } = await deps.db.from('envios_full_push').update({ enfileirado_em: null })
        .eq('org_id', orgId).in('codigo', refazer).is('aplicado_em', null);
      if (e) throw new Error(`reposicao/envio full push: ${e.message}`);
    }
    return erro(409, `Não despache ainda. Estas peças ainda estão saindo da venda: ${nomesDe(itens, new Set(pendentes.map((p) => p.codigo)))}. Tente em 2 minutos. Se continuar, tire o item do plano e confira o anúncio.`);
  }
  const ruins = await deps.reprovadosNoMl('saiu', codigos);
  if (!ruins.size) return null;
  const acima = [...ruins].filter(([, m]) => m === 'acima').map(([c]) => c);
  // Sem leitura não se pede envio: o número novo poderia devolver à venda peça vendida e ainda sem baixa aqui.
  if (!acima.length) return erro(409, `Não despache ainda. Não deu para ler no Mercado Livre: ${nomesDe(itens, ruins)}. Tente em 2 minutos. Se continuar, tire o item do plano e confira o anúncio.`);
  const { error: e } = await deps.db.from('envios_full_push').update({ enfileirado_em: null, aplicado_em: null, pedido_em: new Date().toISOString() })
    .eq('org_id', orgId).in('codigo', acima);
  if (e) throw new Error(`reposicao/envio full push: ${e.message}`);
  return erro(409, `Não despache ainda. O Mercado Livre não confirmou a saída da venda de: ${nomesDe(itens, ruins)}. Já pedi de novo. Tente em 2 minutos. Se continuar, tire o item do plano e confira o anúncio.`);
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
    const itens = await lerItens(deps, ctx.orgId, c.envioId);
    const recusa = await recusaSituacao(deps, itens);
    if (recusa) return recusa;
    const ruins = await deps.reprovadosNoMl('igual', itens.map((i) => i.codigo));
    if (ruins.size) {
      return erro(409, `Não dá para reservar: a quantidade no Mercado Livre não foi lida ou está diferente da casa em ${nomesDe(itens, ruins)}. Pode ter venda chegando. Tente em alguns minutos ou acerte em Estoque.`);
    }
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
