import { round2 } from './formato';
import type { Venda } from './faturamento';
import type { Pedido } from './pedidos-faturamento';
import { ehFaturavel } from './resumo-vendas';

/** Atualiza a seleção do filtro inteiro; a paginação só limita o que é renderizado. Cada marca guarda a digital do
 *  pedido no clique: mudou até a confirmação → vai para os pendentes do diálogo (F3 do ADR-0219). */
export function selecionarPedidosFaturaveis(
  selecionados: Map<string, string>,
  pedidos: Pedido[],
  checked: boolean,
  digital: (p: Pedido) => string,
): Map<string, string> {
  const next = new Map(selecionados);
  for (const pedido of pedidos) {
    if (!pedido.faturavel) continue;
    if (checked) next.set(pedido.chave, digital(pedido));
    else next.delete(pedido.chave);
  }
  return next;
}

export interface ResumoSelecaoSaque {
  quantidade: number;
  /** Σ líquido da seleção, na mesma base que a coluna "Líquido" da tela exibe (sem descontar
   *  imposto — ADR-0066), para o número da confirmação bater com o que o operador está lendo. */
  valor: number;
}

export function resumoSelecaoSaque(selecionados: Pedido[]): ResumoSelecaoSaque {
  let valor = 0;
  for (const p of selecionados) valor += p.liquido + p.imposto;
  return {
    quantidade: selecionados.length,
    valor: round2(valor),
  };
}

export type AcaoSaque = 'registrar' | 'desfazer';

/** Vendas do pedido que a ação marca, com as mesmas travas das RPCs (ADR-0038/0060): registrar → faturável, liberada
 *  e não sacada; desfazer → faturável e sacada (a cancelada com `sacado_em` legado fica fora: o operador não a vê).
 *  `parcial` = pack em que a ação não alcança todas as vendas faturáveis (o valor mostrado é do pedido inteiro). */
export function idsDaAcao(
  p: Pedido, vendasPorId: Map<string, Venda>, acao: AcaoSaque, agoraMs: number,
): { ids: string[]; parcial: boolean } {
  const faturaveis = p.vendaIds.map((id) => vendasPorId.get(id)).filter((x): x is Venda => !!x && ehFaturavel(x.status));
  const ids = faturaveis.filter((x) => acao === 'desfazer'
    ? x.sacado_em != null
    : x.sacado_em == null && x.money_release_date != null && Date.parse(x.money_release_date) <= agoraMs).map((x) => x.id);
  return { ids, parcial: ids.length > 0 && ids.length < faturaveis.length };
}

/** Digital por conteúdo (não por `atualizado_em`, que todo upsert do backfill bumpa): o que o diálogo mostra (data,
 *  comprador, líquido exibido), os membros do pedido e, por venda, o que decide a ação. Mudou → a marcação ou a confirmação não valem mais. */
export function digitalDoPedido(p: Pedido, vendasPorId: Map<string, Venda>): string {
  return JSON.stringify([
    p.chave, p.data, p.comprador_nome, p.comprador_nick, round2(p.liquido + p.imposto),
    [...p.vendaIds].sort().map((id) => {
      const x = vendasPorId.get(id);
      return x ? [id, x.status, x.sacado_em, x.money_release_date, x.liquido, x.estorno] : [id];
    }),
  ]);
}
