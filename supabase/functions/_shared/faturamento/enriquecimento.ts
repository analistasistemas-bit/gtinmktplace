// Enriquecimento das vendas (ADR-0037): estorno/liberação (Mercado Pago) e GTIN p/ vendas de
// catálogo. Os carregadores do MP são testados por vitest com o fetch mockado; `carregarGtinsFallback` não.
import { chunk } from './utils.ts';
import { buscarPagamentoMP, buscarPagamentosMP, type PagamentoMP } from '../mercadopago/financeiro.ts';
import { buscarGtinsDosItens } from '../ml/pedidos.ts';
import type { PedidoML, DadosPagamentoMP } from './venda.ts';
import { round2 } from '../dinheiro.ts';

/** paymentId → dados do MP, só das vendas da própria conta. Pura. */
export function montarMapaLiquido(
  pagamentos: PagamentoMP[],
  contaId: number,
): Map<string, DadosPagamentoMP> {
  const mapa = new Map<string, DadosPagamentoMP>();
  // Sem conta resolvida não dá para separar venda própria de compra: `Number(null)` é 0 (não NaN),
  // então com contaId 0/null/undefined um pagamento sem collector_id passaria como venda da conta.
  // Duplicado de propósito com os carregadores: lá o guard evita o fetch, aqui mantém esta função
  // pura correta (e testável) sozinha. Não remova nenhum dos dois achando que é redundância.
  if (!contaId || !Number.isFinite(contaId)) return mapa;
  for (const p of pagamentos) {
    if (Number(p.collector_id) !== contaId) continue;       // exclui compras/terceiros
    if (p.description === 'marketplace_shipment') continue;  // exclui pagamento de frete
    mapa.set(String(p.id), {
      estorno: Number(p.transaction_amount_refunded ?? 0),
      releaseDate: p.money_release_date ?? null,
      orderId: p.order?.id != null ? String(p.order.id) : null,
      // ADR-0180: só o coupon_fee pago pelo vendedor. Cupom bancado pelo ML não gera esta tarifa.
      cupom: round2((p.fee_details ?? [])
        .filter((f) => f?.type === 'coupon_fee' && f?.fee_payer === 'collector')
        .reduce((s, f) => s + Number(f?.amount ?? 0), 0)),
    });
  }
  return mapa;
}

/**
 * order_id → data de liberação MAIS RECENTE entre os pagamentos daquele pedido, derivada do mapa
 * por pagamento (mesmos dois filtros do ADR-0031, já aplicados lá). Pura.
 *
 * Existe porque o MP ANTECIPA `money_release_date` quando a entrega é confirmada, e isso não gera
 * webhook de pedido: a venda sai da janela de 72h de `reconciliar-faturamento` com a estimativa
 * original (~D+30) congelada, e o Detalhe do líquido mostra como "a liberar" dinheiro que já caiu
 * na conta. Medido em 2026-08-18 na org AVIL: 222 de 1157 vendas divergentes, R$ 3.136,21 já
 * liberados no MP e exibidos como pendentes.
 */
export function mapaLiberacaoPorOrder(
  porPayment: Map<string, DadosPagamentoMP>,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of porPayment.values()) {
    if (!d.orderId || !d.releaseDate) continue;
    const atual = out.get(d.orderId);
    if (!atual || Date.parse(d.releaseDate) > Date.parse(atual)) out.set(d.orderId, d.releaseDate);
  }
  return out;
}

/**
 * paymentId → dados do MP (líquido, estorno, data de liberação) das vendas da própria conta.
 * Mesma fonte do menu Financeiro (ADR-0038). O token e a conta são os da conexão `mercado_livre`
 * da org, que o worker chamador já tem em escopo (ADR-0093) — não há token de MP próprio.
 *
 * Retorno: `null` = a leitura do MP falhou (o chamador decide re-tentar); mapa vazio = leu e não
 * havia pagamento correspondente, ou a conta não está resolvida (condição permanente, retry não
 * ajuda). Os dois casos precisam ser distinguíveis: com mapa vazio o upsert grava
 * estorno/liberação null, e é `preservarDadosMP` que impede isso de apagar dado bom.
 */
export async function carregarLiquidoMP(
  token: string, contaId: number, lookbackDias = 120,
): Promise<Map<string, DadosPagamentoMP> | null> {
  // Antes do fetch: sem conta resolvida varrer 120 dias do MP só para descartar tudo é desperdício.
  if (!contaId || !Number.isFinite(contaId)) return new Map();
  try {
    const pagamentos = await buscarPagamentosMP(token, lookbackDias);
    return montarMapaLiquido(pagamentos, contaId);
  } catch (e) {
    console.warn('carregarLiquidoMP falhou:', (e as Error).message);
    return null;
  }
}

/**
 * Igual a `carregarLiquidoMP`, mas só dos pagamentos DO pedido — para os workers de evento
 * (`sync-venda`, `sync-devolucao`), que atendem um pedido por vez. A varredura de 120 dias custa
 * até 40 requisições ao MP para extrair o estorno de um único pedido; aqui é 1 por pagamento
 * (1-2 por pedido). Os workers de lote continuam varrendo — lá a varredura é o certo.
 *
 * Mesma semântica de retorno: `null` = a leitura falhou (chamador re-tenta); mapa vazio = nada a
 * gravar (sem ids, ou conta não resolvida — condição permanente).
 */
export async function carregarLiquidoMPDoPedido(
  token: string, contaId: number, paymentIds: Array<string | number>,
): Promise<Map<string, DadosPagamentoMP> | null> {
  // Ver o comentário do guard em montarMapaLiquido: aqui ele evita o fetch, lá mantém a pureza.
  if (!contaId || !Number.isFinite(contaId)) return new Map();
  if (paymentIds.length === 0) return new Map();
  try {
    const pagamentos = await Promise.all(paymentIds.map((id) => buscarPagamentoMP(token, id)));
    // A varredura pede `status=approved` na busca; por id vem qualquer status, então o filtro
    // equivalente entra aqui — sem ele um pagamento recusado do mesmo pedido gravaria estorno 0
    // (e uma data de liberação) por cima do que já estava correto. 'refunded' também entra: no
    // estorno TOTAL o MP move o pagamento de 'approved' para 'refunded' (não mantém 'approved'
    // com transaction_amount_refunded>0 como no estorno PARCIAL) — só aceitar 'approved' descarta
    // esse pagamento pra sempre, em qualquer execução futura.
    return montarMapaLiquido(pagamentos.filter((p) => p.status === 'approved' || p.status === 'refunded'), contaId);
  } catch (e) {
    console.warn('carregarLiquidoMPDoPedido falhou:', (e as Error).message);
    return null;
  }
}

/** Venda ainda a liberar, com os pagamentos que o pedido do ML traz (`raw.payments`). */
export interface VendaALiberar { order_id: number; pagamentos: PedidoML['payments'] | null }

/**
 * order_id → data de liberação, completando a varredura (que para em 2.000 pagamentos) com leitura por pedido das vendas
 * que ela não cobriu inteiras (ADR-0230, Emenda 1). Pedido cuja leitura falhou SAI do mapa: com um pagamento a menos, a
 * maior data poderia ser a errada. Passado `ateMs`, o que falta conta como falha: a rodada precisa de tempo para gravar.
 */
export async function completarLiberacoes(
  token: string, contaId: number, porPayment: Map<string, DadosPagamentoMP>, vendas: VendaALiberar[], ateMs: number,
): Promise<{ porOrder: Map<string, string>; lidas: number; falhas: number }> {
  const faltam = vendas.flatMap((v) => {
    const ids = (v.pagamentos ?? []).flatMap((p) => (p?.id != null && (p.status === 'approved' || p.status === 'refunded') ? [String(p.id)] : []));
    return ids.some((id) => !porPayment.has(id)) ? [{ order: String(v.order_id), ids }] : [];
  });
  const todos = new Map(porPayment);
  const falhas: string[] = [];
  for (const lote of chunk(faltam, 5)) {
    await Promise.all(lote.map(async ({ order, ids }) => {
      const lido = Date.now() < ateMs ? await carregarLiquidoMPDoPedido(token, contaId, ids) : null;
      if (lido === null) falhas.push(order);
      // Por id o MP pode omitir `order`: o vínculo é o do pedido que trouxe o pagamento.
      else for (const [id, d] of lido) todos.set(id, { ...d, orderId: d.orderId ?? order });
    }));
  }
  const porOrder = mapaLiberacaoPorOrder(todos);
  for (const order of falhas) porOrder.delete(order);
  return { porOrder, lidas: faltam.length - falhas.length, falhas: falhas.length };
}

/** ml_item_id → GTIN, só p/ itens cujo id NÃO está no escopo (vendas de catálogo). */
export async function carregarGtinsFallback(
  token: string, pedidos: PedidoML[], idsPubliai: Set<string>, opts: { estrito?: boolean; signal?: AbortSignal } = {},
): Promise<Map<string, string>> {
  const ids = new Set<string>();
  for (const p of pedidos) {
    for (const oi of p.order_items ?? []) {
      const id = oi?.item?.id;
      if (id && !idsPubliai.has(id)) ids.add(id);
    }
  }
  if (ids.size === 0) return new Map();
  const rec = await buscarGtinsDosItens(token, [...ids], opts);
  return new Map(Object.entries(rec));
}

/**
 * ADR-0200 (portão da Task 3, sync-venda): com o módulo de kit, GTIN estrito. A falha não derruba a venda: devolve
 * mapa vazio e `incerto`, e quem chama não baixa nem estorna nesta execução. Sem o módulo, tolerante como sempre.
 */
export async function carregarGtinsDaVenda(
  token: string, pedidos: PedidoML[], idsPubliai: Set<string>, kitLigado: boolean,
): Promise<{ gtinPorItem: Map<string, string>; incerto: boolean }> {
  if (!kitLigado) return { gtinPorItem: await carregarGtinsFallback(token, pedidos, idsPubliai), incerto: false };
  try {
    return { gtinPorItem: await carregarGtinsFallback(token, pedidos, idsPubliai, { estrito: true }), incerto: false };
  } catch (e) {
    console.error('gtin_fallback_falhou', String(e));
    return { gtinPorItem: new Map(), incerto: true };
  }
}
