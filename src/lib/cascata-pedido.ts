// Cascata de dinheiro de um pedido (detalhe da venda): venda − comissão − frete = líquido após ML,
// depois imposto e custo até a margem de contribuição. Pura e testável; nenhum cálculo novo de
// líquido/imposto/markup — só reapresenta os números que `agruparPorPedido` já fechou.
import type { Pedido } from './pedidos-faturamento';
import { round2 } from './formato';
import { valorDoItem } from './resumo-vendas';

export interface CascataPedido {
  /** Valor da venda que conta como faturamento (`brutoFaturavel`). */
  venda: number;
  comissao: number;
  /** Frete de ida pago pelo vendedor; no pedido todo devolvido, só o que a fatura do ML confirmou (ADR-0231). */
  frete: number;
  /** Tarifa de devolução cobrada pelo ML (ADR-0231). */
  freteDevolucao: number;
  /** Resíduo para a conta fechar (arredondamento, rateio do frete no pack); 0 na maioria dos pedidos.
   *  Não é estorno: o líquido não desconta `estorno`, que o detalhe mostra à parte. */
  ajustes: number;
  /** `liquido + imposto`: líquido após ML, antes do imposto estimado (ADR-0042/0055). */
  recebido: number;
  imposto: number;
  /** Média da alíquota ponderada pelo valor dos itens tributados. null sem imposto/alíquota. */
  aliquotaPct: number | null;
  custo: number | null;
  /** Há item faturável e todos têm custo. Sem isso a margem não é confiável. */
  custoCompleto: boolean;
  /** Margem de contribuição em R$ = venda − comissão − frete − ajustes − imposto − custo = `liquido − custo`. */
  margem: number | null;
  /** Margem ÷ venda × 100. */
  margemPct: number | null;
  markup: number | null;
}

export function cascataDoPedido(p: Pedido): CascataPedido {
  // Alíquota exibida vem de `it.aliquotaPct` (valor cru do resolver — 8/16, ADR-0055), nunca de
  // `imposto ÷ valor` (o imposto é arredondado a centavos). Média ponderada cobre origens mistas.
  const tributados = p.itens.filter((it) => it.imposto > 0 && it.aliquotaPct != null);
  const baseTributada = tributados.reduce((s, it) => s + valorDoItem(it), 0);
  const aliquotaPct = baseTributada > 0
    ? tributados.reduce((s, it) => s + (it.aliquotaPct ?? 0) * valorDoItem(it), 0) / baseTributada
    : null;

  const venda = p.brutoFaturavel;
  const perda = p.perdaDevolucao;
  // Todo devolvido: a perda é frete de ida (se cobrado) + tarifa de devolução. Pack com um envio devolvido e outro pago:
  // a perda do devolvido entra na linha de devolução.
  const freteDevolucao = p.faturavel ? round2(p.freteDevolucao + perda) : Math.min(p.freteDevolucao, perda);
  const frete = p.faturavel ? p.frete ?? 0 : round2(perda - freteDevolucao);
  const recebido = round2(p.liquido + p.imposto - perda);
  const faturaveis = p.itens.filter((it) => it.faturavel);
  const custoCompleto = faturaveis.length > 0 && faturaveis.every((it) => it.custo != null);
  const margem = custoCompleto && p.custo != null ? round2(p.liquido - p.custo - perda)
    : !p.faturavel && perda > 0 ? -perda : null;
  return {
    venda,
    comissao: p.comissao,
    frete,
    freteDevolucao,
    ajustes: round2(venda - p.comissao - frete - freteDevolucao - recebido),
    recebido,
    imposto: p.imposto,
    aliquotaPct,
    custo: p.custo,
    custoCompleto,
    margem,
    margemPct: margem != null && venda > 0 ? (margem / venda) * 100 : null,
    // Com custo faltando, o líquido do item sem custo entra no numerador e infla o markup.
    markup: custoCompleto ? p.markup : null,
  };
}
