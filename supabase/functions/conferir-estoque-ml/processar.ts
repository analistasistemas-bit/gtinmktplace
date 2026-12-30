// ADR-0234: confere, por organização, o saldo de cada SKU com o do anúncio no ML e avisa quando a diferença se
// repete em duas rodadas. Só lê o ML. Todas as leituras terminam antes da primeira gravação.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import type { ConexaoCanal } from '../_shared/canais/conexao.ts';
import { lerReservasFull, vendavel } from '../_shared/estoque/reserva-full.ts';
import { compararAnuncio, decidir, rodadaDe, type Comparacao } from '../_shared/estoque/divergencia.ts';
import type { EstoqueItem } from '../_shared/ml/ler-estoque-itens.ts';
import { skusParticipantes } from '../_shared/kit-variacao/politica.ts';
import { montarMensagemDivergencia } from '../_shared/notificacoes/estoque.ts';
import { listarOrgsArquivadas } from '../_shared/orgs-arquivadas.ts';
import { moduloHabilitadoStrict } from '../_shared/produto/modulo.ts';
import { emLotes, lerAdiados, lerAnuncios, lerCasosAbertos, lerSaldos } from './deps.ts';

export interface DepsConferencia {
  admin: SupabaseClient;
  agora(): Date;
  resolverConexao(admin: SupabaseClient, orgId: string, canal: string): Promise<ConexaoCanal | null>;
  getToken(conexao: ConexaoCanal): Promise<string>;
  lerEstoqueItens(token: string, ids: string[]): Promise<Record<string, EstoqueItem | 'erro'>>;
  notificarCategoria(
    admin: SupabaseClient, orgId: string, categoria: 'estoque', texto: string, opcoes?: { chave?: string },
  ): Promise<number>;
}

const MOVIMENTO_RECENTE_MS = 60 * 60 * 1000;

/** Chave do aviso: o mesmo conjunto de casos não repete; um caso a mais na retentativa sai em nova mensagem. */
async function resumoDosCasos(ids: string[]): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode([...ids].sort().join(',')));
  return [...new Uint8Array(h).slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const falhou = (onde: string, { error }: { error: { message: string } | null }) => {
  if (error) throw new Error(`${onde}: ${error.message}`);
};

export async function processarOrg(deps: DepsConferencia, orgId: string, rodada: string) {
  const { admin } = deps;
  const r = { lidos: 0, abertos: 0, avisados: 0, fechados: 0, inconclusivos: 0 };
  // Mensagem de um disparo anterior reabriria caso já fechado.
  if (Date.parse(rodada) < Date.parse(rodadaDe(deps.agora()))) return r;
  if ((await listarOrgsArquivadas(admin)).has(orgId)) return r;
  if (!(await moduloHabilitadoStrict(admin, orgId, 'estoque'))) {
    r.fechados = (await lerCasosAbertos(admin, orgId)).length;
    if (r.fechados > 0) {
      falhou('fechar casos sem módulo', await admin.from('estoque_divergencias')
        .update({ resolvida_em: deps.agora().toISOString(), resolucao: 'fora_de_escopo' })
        .eq('org_id', orgId).is('resolvida_em', null));
    }
    return r;
  }
  const conexao = await deps.resolverConexao(admin, orgId, 'mercado_livre');
  if (!conexao?.contaExternaId) return r;

  const { anuncios, emTransicao } = await lerAnuncios(admin, orgId);
  // Publicado sem SKU vinculado: não há o que comparar, nem motivo para fechar caso.
  const semVinculo = new Set(anuncios.filter((a) => a.skus.length === 0).map((a) => a.itemId));
  const soEmTransicao = [...emTransicao].filter((id) => !anuncios.some((a) => a.itemId === id));
  const naoLidos = semVinculo.size + soEmTransicao.length;
  r.inconclusivos = naoLidos;
  const codigos = [...new Set(anuncios.flatMap((a) => a.skus.map((s) => s.codigo)))];
  const saldos = await lerSaldos(admin, orgId, codigos);
  // ADR-0236: o ML recebe o vendável (casa menos reservado para o Full); comparar com a casa acusaria toda peça reservada.
  const reservas = await lerReservasFull(admin, orgId);
  for (const [codigo, s] of saldos) saldos.set(codigo, { ...s, estoque: vendavel(reservas, codigo, s.estoque) });
  const participantes = await skusParticipantes(
    admin, orgId, codigos, await moduloHabilitadoStrict(admin, orgId, 'kit_variacao'),
  );
  // Kit vinculado e SKU de kit com variação têm saldo derivado ou triagem própria.
  const excluido = (codigo: string) => participantes.has(codigo) || saldos.get(codigo)?.kitVinculado === true;
  // Código repetido em dois produtos: o envio de cada um usa o saldo do próprio, não o canônico.
  const deOutroProduto = (s: { codigo: string; codigoPai: string }) => {
    const local = saldos.get(s.codigo);
    return local !== undefined && local.codigoPai !== s.codigoPai;
  };
  const comparavel = (s: { codigo: string; codigoPai: string }) =>
    saldos.has(s.codigo) && !excluido(s.codigo) && !deOutroProduto(s);

  const aLer = anuncios.filter((a) => a.skus.some(comparavel));
  const lido: Record<string, EstoqueItem | 'erro'> = {};
  if (aLer.length > 0) {
    const token = await deps.getToken(conexao);
    // Em fatias: `lerEstoqueItens` dispara todos os blocos de uma vez.
    for (const lote of emLotes(aLer.map((a) => a.itemId))) Object.assign(lido, await deps.lerEstoqueItens(token, lote));
  }
  r.lidos = Object.values(lido).filter((v) => v !== 'erro').length;
  // Erro geral do ML (token, fora do ar): nada é alterado.
  if (aLer.length > 0 && r.lidos === 0) return { ...r, inconclusivos: naoLidos + aLer.length };

  const comparacoes: Comparacao[] = [];
  const foraDoML = new Set<string>();
  for (const a of aLer) {
    // Vão todos os SKUs do anúncio: tirar antes faria um vínculo ambíguo parecer único e mudaria o teto.
    const skus = a.skus.map((s) => ({ ...s, saldo: saldos.get(s.codigo)?.estoque ?? null }));
    const c = compararAnuncio({ ...a, skus }, lido[a.itemId]);
    if (c.tipo === 'fora') foraDoML.add(a.itemId);
    else if (c.tipo === 'inconclusivo') r.inconclusivos++;
    else comparacoes.push(...c.skus.filter((s) => comparavel(a.skus.find((k) => k.codigo === s.codigo)!)));
  }

  const casos = await lerCasosAbertos(admin, orgId);
  // Por último, imediatamente antes de decidir: venda durante a leitura do ML adia o SKU em vez de virar diferença.
  const adiados = await lerAdiados(admin, orgId, new Date(deps.agora().getTime() - MOVIMENTO_RECENTE_MS).toISOString());

  const chave = (itemId: string, codigo: string) => `${itemId}|${codigo}`;
  const porItem = new Map(anuncios.map((a) => [a.itemId, a]));
  const fechar = async (id: string, resolucao: 'igualou' | 'fora_de_escopo') => {
    falhou('fechar caso', await admin.from('estoque_divergencias')
      .update({ resolvida_em: deps.agora().toISOString(), resolucao }).eq('id', id).is('resolvida_em', null));
    r.fechados++;
  };

  // Fora de escopo não espera adiamento: é sobre o vínculo, não sobre o saldo.
  const abertos = new Map<string, (typeof casos)[number]>();
  for (const c of casos) {
    if (semVinculo.has(c.itemId)) continue;
    const vinculado = porItem.get(c.itemId)?.skus.find((s) => s.codigo === c.codigo);
    if (!vinculado && emTransicao.has(c.itemId)) continue; // a linha segue lá: não saiu
    // `lerSaldos` lança em falha: SKU ausente do mapa não tem mesmo variação local.
    if (!vinculado || !saldos.has(c.codigo) || excluido(c.codigo) || deOutroProduto(vinculado) || foraDoML.has(c.itemId)) {
      await fechar(c.id, 'fora_de_escopo');
    }
    else abertos.set(chave(c.itemId, c.codigo), c);
  }

  const novos: Record<string, unknown>[] = [];
  const avisar: { id: string; produto: string | null; codigo: string; saldoLocal: number; saldoMl: number }[] = [];
  for (const s of comparacoes) {
    const codigoPai = porItem.get(s.itemId)!.skus.find((k) => k.codigo === s.codigo)!.codigoPai;
    if (saldos.get(s.codigo)!.emRevisao || adiados.skus.has(s.codigo) || adiados.produtos.has(codigoPai)) continue;
    const caso = abertos.get(chave(s.itemId, s.codigo)) ?? null;
    const passo = decidir(caso, s.igual, rodada);
    const leitura = { saldo_local: s.saldoLocal, saldo_ml: s.saldoMl, ultima_rodada: rodada };
    if (passo === 'abrir') {
      novos.push({ org_id: orgId, codigo_pai: codigoPai, codigo: s.codigo, item_externo_id: s.itemId, primeira_rodada: rodada, ...leitura });
    }
    if (!caso || Date.parse(rodada) < Date.parse(caso.ultimaRodada)) continue; // nunca retrocede
    if (passo === 'fechar') { await fechar(caso.id, 'igualou'); continue; }
    falhou('atualizar caso', await admin.from('estoque_divergencias')
      .update(passo === 'recomecar' ? { ...leitura, primeira_rodada: rodada } : leitura)
      .eq('id', caso.id).is('resolvida_em', null).lte('ultima_rodada', rodada));
    if (passo === 'avisar') {
      avisar.push({
        id: caso.id, produto: saldos.get(s.codigo)?.produto ?? null,
        codigo: s.codigo, saldoLocal: s.saldoLocal, saldoMl: s.saldoMl,
      });
    }
  }
  // Insert simples: o índice único é parcial. Entrega concorrente dá 23505, lança e a retentativa converge.
  if (novos.length > 0) falhou('abrir casos', await admin.from('estoque_divergencias').insert(novos));
  r.abertos = novos.length;

  if (avisar.length > 0) {
    // Envia antes de marcar: se o envio ou a marcação falhar, a retentativa dos mesmos casos reaproveita a chave.
    await deps.notificarCategoria(admin, orgId, 'estoque', montarMensagemDivergencia(avisar), {
      chave: `estoque_divergente:${orgId}:${rodada}:${await resumoDosCasos(avisar.map((a) => a.id))}`,
    });
    // 80 UUIDs por vez: o `.in` vai na URL, e 200 passam do limite (414), o que repetiria a mensagem.
    for (const lote of emLotes(avisar.map((a) => a.id), 80)) {
      falhou('marcar aviso', await admin.from('estoque_divergencias')
        .update({ avisada_em: deps.agora().toISOString() }).in('id', lote).is('resolvida_em', null));
    }
    r.avisados = avisar.length;
  }
  return r;
}
