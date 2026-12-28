// ADR-0232: análise de devoluções (Faturamento › Devoluções). Puro: uma linha por PEDIDO, em um de três grupos.
// O estorno é da venda (ml_vendas.estorno): pedido com dois claims soma uma vez.
import { dataNoPeriodo, type Devolucao } from './devolucoes';
import { intervalosBRT, type Intervalo, type Passo } from './calendario-brt';
import { round2 } from './formato';
import type { Janela } from './metricas';
import type { ItemPedido } from './pedidos-faturamento';
import type { Venda } from './faturamento';
import { brutoDaVenda, ehFaturavel, perdasDeDevolucao, ratearPorValor } from './resumo-vendas';
import { dentroDaJanela } from './vendas-sku';

export const GRUPOS = ['devolucao', 'mediacao', 'sem_devolucao'] as const;
export type GrupoDevolucao = (typeof GRUPOS)[number];
export const ROTULO_GRUPO: Record<GrupoDevolucao, string> = {
  devolucao: 'Devolução', mediacao: 'Mediação com devolução', sem_devolucao: 'Reembolso sem devolução',
};

export const SITUACOES = ['chegou', 'a_caminho', 'outro_destino', 'nao_voltou', 'sem_retorno', 'nao_informado'] as const;
export type SituacaoRetorno = (typeof SITUACOES)[number];
export const ROTULO_SITUACAO: Record<SituacaoRetorno, string> = {
  chegou: 'Chegou', a_caminho: 'A caminho', outro_destino: 'Outro destino', nao_voltou: 'Envio não concluído',
  sem_retorno: 'Sem envio de volta', nao_informado: 'Não informado',
};
export const SEM_MOTIVO = 'Não informado';

/** O rastreio do retorno só é lido para claims abertos a partir daqui (CORTE_FILAS em devolucoes-io.ts). */
export const INICIO_RASTREIO_RETORNO = '2026-10-01T03:00:00Z';

export interface LinhaAnalise {
  /** null = o ML mandou o claim sem pedido: conta na lista (como no Dashboard), sem valor nem produto. */
  orderId: number | null; packId: number | null; claimId: number; tipoClaim: string | null;
  grupo: GrupoDevolucao; motivo: string; data: string; valor: number | null;
  situacao: SituacaoRetorno; diasRetorno: number | null; afetaReputacao: boolean | null;
  codigo: string | null; titulo: string | null; cor: string | null; imagemPath: string | null; unidades: number;
  /** Custo do produto que não voltou: 0 = não se aplica (voltou, a caminho, reembolso parcial); null = não dá para saber. */
  custoNaoRecuperado: number | null;
  /** Frete de ida e tarifa de devolução que ficaram com a loja, da fatura do ML (ADR-0231). null = não dá para saber. */
  fretePerdido: number | null;
}

const ORDEM: Record<GrupoDevolucao, number> = { devolucao: 0, mediacao: 1, sem_devolucao: 2 };

const POSTADO = new Set(['shipped', 'delivered', 'not_delivered']);
const ETIQUETA = new Set(['pending', 'label_generated']);
const DESISTIU = new Set(['cancelled', 'expired', 'failed']);
/** O produto foi postado de volta? É o que gera a tarifa de devolução. null = o ML ainda não disse. */
export function foiPostado(d: Devolucao): boolean | null {
  if (d.recebida_em || (d.return_id != null && POSTADO.has(d.return_status ?? ''))) return true;
  if (d.return_id != null) return ETIQUETA.has(d.return_status ?? '') || DESISTIU.has(d.return_status ?? '') ? false : null;
  return situacaoDe(d) === 'sem_retorno' ? false : null;
}

/** Grupo de um claim. "Devolução" é o critério do Dashboard (ADR-0106). null = fora da análise. */
export function grupoDe(d: Devolucao): GrupoDevolucao | null {
  const estornado = (d.valor_estornado ?? 0) > 0;
  if (d.type === 'returns') return d.return_status_money === 'refunded' ? 'devolucao' : null;
  if (d.type !== 'mediations') return null;
  // O estorno é do pedido, não do claim: retorno que nunca foi postado não faz dele uma mediação COM devolução.
  if (d.return_id != null) {
    if (d.return_status_money === 'refunded') return 'mediacao';
    if (estornado) return foiPostado(d) === false ? 'sem_devolucao' : 'mediacao';
    return null;
  }
  return estornado ? 'sem_devolucao' : null;
}

export function situacaoDe(d: Devolucao): SituacaoRetorno {
  if (d.recebida_em) return d.retorno_destino === 'outro' ? 'outro_destino' : 'chegou';
  // Sem `return_id` só é "não houve retorno" em mediação encerrada e já lida no ML; claim de devolução tem retorno por definição.
  if (d.return_id == null) return d.type !== 'returns' && d.fechado_em && d.enriquecido_em ? 'sem_retorno' : 'nao_informado';
  if (d.retorno_checado_em || d.return_status === 'not_delivered' || DESISTIU.has(d.return_status ?? '')) return 'nao_voltou';
  // Só postado está a caminho: etiqueta gerada ou status que não conhecemos não provam nada.
  if (!POSTADO.has(d.return_status ?? '')) return 'nao_informado';
  return d.aberto_em && Date.parse(d.aberto_em) >= Date.parse(INICIO_RASTREIO_RETORNO) ? 'a_caminho' : 'nao_informado';
}

function custoNaoRecuperado(situacao: SituacaoRetorno, v: Venda | undefined, itens: ItemPedido[]): number | null {
  if (situacao === 'chegou' || situacao === 'a_caminho') return 0;
  // Reembolso parcial: o comprador ficou com o produto e pagou parte dele. Não é produto perdido. O status decide (medido:
  // integral = `cancelled`); fora dele vale o estorno, e sem estorno informado não dá para saber.
  if (v?.status === 'partially_refunded') return 0;
  if (situacao === 'outro_destino' || situacao === 'nao_informado' || !v) return null;
  if (v.status !== 'cancelled') {
    if (v.estorno == null) return null;
    if (v.estorno < v.total_amount - (v.cupom_vendedor ?? 0) - 0.01) return 0;
  }
  // Sem entrega confirmada o produto pode nem ter saído da loja ("não recebi", envio cancelado).
  if (v.shipping_status !== 'delivered') return null;
  if (itens.length === 0 || itens.some((i) => i.custo == null)) return null;
  return round2(itens.reduce((s, i) => s + (i.custo ?? 0), 0));
}

/** venda.id → frete perdido com a devolução; null = não dá para saber (fatura não lida, sem a base do
 *  frete de ida, ou tarifa sem dono conhecido). Envio sem nenhuma venda: a mesma perda que o lucro das
 *  outras telas já desconta. Envio que ainda tem venda: só a tarifa de devolução, porque a ida segue paga por quem ficou.
 *  O valor é do envio: pedidos devolvidos juntos dividem, nunca repetem. Por isso recebe as vendas de TODAS as devoluções, não
 *  só as do período. `postado` (por order_id): só quem postou o produto de volta paga a tarifa num envio com venda; havendo dúvida
 *  sobre algum pedido do envio, ninguém recebe palpite. */
export function fretePerdidoPorVenda(todas: Venda[], postado: Map<number, boolean | null>): Map<string, number | null> {
  // Ordem fixa: o centavo que sobra do rateio cai sempre no mesmo pedido.
  const vendas = [...todas].sort((a, b) => a.order_id - b.order_id);
  const totais = perdasDeDevolucao(vendas);
  const envios = new Map<number, Venda[]>();
  for (const v of vendas) {
    const k = v.shipping_id ?? v.pack_id ?? v.order_id;
    envios.set(k, [...(envios.get(k) ?? []), v]);
  }
  const out = new Map<string, number | null>();
  for (const membros of envios.values()) {
    const f = membros.find((m) => m.frete_fatura)?.frete_fatura;
    if (!f) { membros.forEach((m) => out.set(m.id, null)); continue; }
    // ponytail: a tarifa conhecida também fica de fora neste caso (nenhum pedido assim em 28/12/2026); separar se aparecer.
    if (!f.com_venda && f.cobrado > f.cancelado && membros.every((m) => m.frete_vendedor == null)) {
      membros.forEach((m) => out.set(m.id, null)); continue;
    }
    if (!f.com_venda) { membros.forEach((m) => out.set(m.id, totais.get(m.id) ?? 0)); continue; }
    const voltaram = membros.filter((m) => postado.get(m.order_id) === true);
    if (f.devolucao > 0 && (voltaram.length === 0 || membros.some((m) => postado.get(m.order_id) == null))) { membros.forEach((m) => out.set(m.id, null)); continue; }
    const tarifa = ratearPorValor(f.devolucao, voltaram.map((m) => brutoDaVenda(m)));
    membros.forEach((m) => out.set(m.id, tarifa[voltaram.indexOf(m)] ?? 0));
  }
  return out;
}

/** Uma linha por pedido. Dois claims no mesmo pedido: vale o grupo de maior prioridade e, no empate, o mais recente. */
export function montarLinhas(
  devolucoes: Devolucao[], vendas: Map<number, Venda>, itensPorOrder: Map<number, ItemPedido[]>,
): LinhaAnalise[] {
  const porPedido = new Map<number, { d: Devolucao; grupo: GrupoDevolucao; data: string }>();
  for (const d of devolucoes) {
    const grupo = grupoDe(d);
    const data = dataNoPeriodo(d);
    if (!grupo || !data) continue;
    // Sem pedido não há com o que juntar: chave própria (negativa, não colide com order_id).
    const chave = d.order_id ?? -d.claim_id;
    const atual = porPedido.get(chave);
    if (atual) {
      const dif = ORDEM[grupo] - ORDEM[atual.grupo];
      if (dif > 0 || (dif === 0 && Date.parse(data) <= Date.parse(atual.data))) continue;
    }
    porPedido.set(chave, { d, grupo, data });
  }
  // O rateio usa todo claim da análise, até o que não tem data para aparecer: ele também divide o frete do envio.
  const postado = new Map<number, boolean | null>();
  for (const d of devolucoes) {
    if (d.order_id == null || !grupoDe(d)) continue;
    const antes = postado.get(d.order_id), agora = foiPostado(d);
    postado.set(d.order_id, antes || agora ? true : antes === null || agora === null ? null : false);
  }
  const fretes = fretePerdidoPorVenda([...postado.keys()].flatMap((id) => vendas.get(id) ?? []), postado);
  return [...porPedido.values()].map(({ d, grupo, data }) => {
    const orderId = d.order_id;
    const itens = orderId == null ? [] : itensPorOrder.get(orderId) ?? [];
    const situacao = situacaoDe(d);
    const venda = orderId == null ? undefined : vendas.get(orderId);
    const i = itens[0];
    return {
      orderId, packId: d.pack_id ?? null, claimId: d.claim_id, tipoClaim: d.type, grupo, data,
      motivo: d.reason_texto?.trim() || SEM_MOTIVO, valor: d.valor_estornado ?? null, situacao,
      diasRetorno: d.recebida_em && d.aberto_em
        ? Math.max(0, Math.round((Date.parse(d.recebida_em) - Date.parse(d.aberto_em)) / 86_400_000)) : null,
      afetaReputacao: d.afeta_reputacao === 'affected' ? true : d.afeta_reputacao === 'not_affected' ? false : null,
      codigo: i?.codigo?.trim() || null, titulo: i?.titulo ?? null, cor: i?.cor ?? null, imagemPath: i?.imagem_path ?? null,
      unidades: itens.reduce((s, x) => s + x.quantity, 0),
      custoNaoRecuperado: custoNaoRecuperado(situacao, venda, itens),
      fretePerdido: venda ? fretes.get(venda.id) ?? null : null,
    };
  }).sort((a, b) => Date.parse(b.data) - Date.parse(a.data) || b.claimId - a.claimId);
}

export const linhasDaJanela = (ls: LinhaAnalise[], j: Janela) => ls.filter((l) => dentroDaJanela(l.data, j));

export const perdaIncompleta = (l: LinhaAnalise) => l.custoNaoRecuperado == null || l.fretePerdido == null;
/** O que se sabe da perda do pedido; null = nada se sabe. */
export const perdaDaLinha = (l: LinhaAnalise): number | null =>
  (l.custoNaoRecuperado == null && l.fretePerdido == null ? null : round2((l.custoNaoRecuperado ?? 0) + (l.fretePerdido ?? 0)));

export interface ResumoAnalise {
  valor: number; pedidos: number; semValor: number;
  /** Perda = custo do produto que não voltou + frete e tarifa que ficaram com a loja. null = nenhum pedido tem o dado:
   *  "não informado", nunca R$ 0,00. */
  custo: number | null; frete: number | null; perda: number | null;
  /** Pedidos em que falta o custo ou a fatura: a perda real é maior ou igual à mostrada. */
  incompletos: number;
}
export function resumir(ls: LinhaAnalise[]): ResumoAnalise {
  const soma = (vs: (number | null)[]) => (vs.length > 0 && vs.every((v) => v == null) ? null : round2(vs.reduce<number>((s, v) => s + (v ?? 0), 0)));
  const custo = soma(ls.map((l) => l.custoNaoRecuperado));
  const frete = soma(ls.map((l) => l.fretePerdido));
  return {
    valor: round2(ls.reduce((s, l) => s + (l.valor ?? 0), 0)), pedidos: ls.length,
    semValor: ls.filter((l) => l.valor == null).length,
    custo, frete, perda: custo == null && frete == null ? null : round2((custo ?? 0) + (frete ?? 0)), incompletos: ls.filter(perdaIncompleta).length,
  };
}

/** Taxa por coorte (ADR-0172 D-4): dos pedidos VENDIDOS na janela, quantos já tiveram devolução reembolsada, em
 *  qualquer data. Reembolso sem devolução não entra. null = nenhuma venda na janela. */
export function taxaDevolucao(
  vendas: Venda[], linhas: LinhaAnalise[], j: Janela,
): { taxa: number | null; devolvidos: number; base: number } {
  const voltaram = new Set(linhas.filter((l) => l.grupo !== 'sem_devolucao').map((l) => l.orderId));
  let base = 0;
  let devolvidos = 0;
  for (const v of vendas) {
    if (!dentroDaJanela(v.date_closed, j)) continue;
    const dev = voltaram.has(v.order_id);
    if (!dev && !ehFaturavel(v.status)) continue;
    base++;
    if (dev) devolvidos++;
  }
  return { taxa: base > 0 ? devolvidos / base : null, devolvidos, base };
}

export type PontoDevolucao = Record<GrupoDevolucao, number> & { intervalo: Intervalo; total: number; pedidos: number };
export function serieDevolucoes(ls: LinhaAnalise[], j: Janela, passo: Passo, agora: Date = new Date()): PontoDevolucao[] {
  return intervalosBRT(j.desde, j.ate, passo, agora).map((intervalo) => {
    const de = Date.parse(intervalo.inicio);
    const ate = Date.parse(intervalo.fim);
    const dentro = ls.filter((l) => { const t = Date.parse(l.data); return t >= de && t < ate; });
    const soma = (g: GrupoDevolucao) => resumir(dentro.filter((l) => l.grupo === g)).valor;
    return {
      intervalo, devolucao: soma('devolucao'), mediacao: soma('mediacao'), sem_devolucao: soma('sem_devolucao'),
      total: resumir(dentro).valor, pedidos: dentro.length,
    };
  });
}

export interface ItemRanking { chave: string; pedidos: number; valor: number; exemplo: LinhaAnalise; motivoPrincipal: string }
/** Ranking por pedidos (empate: valor). `chaveDe` null = linha fora do ranking. */
export function ranking(ls: LinhaAnalise[], chaveDe: (l: LinhaAnalise) => string | null): ItemRanking[] {
  const m = new Map<string, LinhaAnalise[]>();
  for (const l of ls) {
    const k = chaveDe(l);
    if (k == null) continue;
    const g = m.get(k);
    if (g) g.push(l); else m.set(k, [l]);
  }
  return [...m].map(([chave, g]) => {
    const cont = new Map<string, number>();
    for (const l of g) cont.set(l.motivo, (cont.get(l.motivo) ?? 0) + 1);
    return {
      chave, pedidos: g.length, valor: resumir(g).valor, exemplo: g[0],
      motivoPrincipal: [...cont].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))[0][0],
    };
  }).sort((a, b) => b.pedidos - a.pedidos || b.valor - a.valor || a.chave.localeCompare(b.chave, 'pt-BR'));
}
