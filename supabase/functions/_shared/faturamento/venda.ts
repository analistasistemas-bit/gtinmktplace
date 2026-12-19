// Transformações puras do módulo Faturamento (ADR-0037). Sem Deno/npm — testável no vitest.
// Converte o payload de /orders/{id} do ML em linhas de `ml_vendas` + `ml_vendas_itens`, e
// faz o parse da notificação de webhook do ML.
import { round2 } from '../dinheiro.ts';

/** GTIN normalizado (sem zeros à esquerda) para casar entre ML e planilha. */
export const normGtin = (g: string) => g.replace(/^0+/, '');

/** Notificação de webhook do ML, já normalizada. */
export interface WebhookEvento {
  topic: string;
  resource: string;
  resourceId: string;
  /** id do vendedor no ML (numérico). Usado para resolver o user_id local. */
  mlUserId: number;
  /** `actions` da notificação (ex.: `messages` → `created` | `read`). [] quando ausente. */
  actions: string[];
}

/** Extrai o último segmento numérico de um resource (`/orders/123` → `123`). null se ausente. */
export function extrairIdDoResource(resource: string | null | undefined): string | null {
  if (!resource) return null;
  const partes = resource.split('/').filter(Boolean);
  const ultimo = partes[partes.length - 1];
  return ultimo && /^\d+$/.test(ultimo) ? ultimo : null;
}

/** Extrai o pack_id do resource de uma notificação `messages` (`/messages/packs/123/sellers/456`
 *  → `123`). O último segmento é o seller, por isso não serve `extrairIdDoResource`. null se ausente.
 *  ponytail: shape confirmado só na 1ª notificação real (topic pendente no DevCenter, ADR-0067). */
export function extrairPackIdDeMensagem(resource: string | null | undefined): string | null {
  if (!resource) return null;
  const m = resource.match(/\/packs\/(\d+)/);
  return m ? m[1] : null;
}

/** Teto de tamanho do `resource`. Os maiores caminhos reais do ML (packs de mensagem) não
 *  passam de ~60 chars; 256 é folga generosa e ainda cabe no índice único (topic, resource). */
/** Webhook `shipments` → pedido(s) do envio. Carrinho (pack) compartilha o `shipping_id`: com 2+
 *  pedidos, um `maybeSingle` dava erro e o aviso de envio do carrinho era ignorado para sempre. */
export type RotaJobEnvio = { tipo: 'ignorar' } | { tipo: 'processar'; orderId: string } | { tipo: 'espalhar'; orderIds: string[] };
export function rotearJobEnvio(orderIds: string[]): RotaJobEnvio {
  const unicos = [...new Set(orderIds)];
  if (unicos.length === 0) return { tipo: 'ignorar' };
  if (unicos.length === 1) return { tipo: 'processar', orderId: unicos[0] };
  return { tipo: 'espalhar', orderIds: unicos };
}

export const MAX_RESOURCE_LEN = 256;
/** Formato de caminho de recurso do ML: só segmentos alfanuméricos, '-', '_' e '.'. Rejeita
 *  espaço, byte de controle e qualquer coisa que não seja path — o valor vai para uma coluna
 *  indexada de um endpoint público, e falha de INSERT por valor malformado abria o fail-open. */
const RESOURCE_VALIDO = /^\/[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*\/?$/;
/** Id de mensagem do ML no `resource` do topic `messages` (ex.: `3f6da1e35ac84f70a24af7360d24c7bc`). */
export const ID_MENSAGEM = /^[0-9a-f]{16,64}$/i;

/** Normaliza a notificação do ML. null quando faltam campos obrigatórios. */
export function parseWebhookNotification(raw: unknown): WebhookEvento | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  // Reclamação chega como `post_purchase` (actions claims/claims_actions); a rota é a de `claims`.
  const topic = p.topic === 'post_purchase' ? 'claims' : typeof p.topic === 'string' ? p.topic : null;
  let resource = typeof p.resource === 'string' ? p.resource : null;
  const mlUserId = typeof p.user_id === 'number' ? p.user_id : Number(p.user_id);
  if (!topic || !resource || !Number.isFinite(mlUserId)) return null;
  const actions = Array.isArray(p.actions) ? p.actions.filter((a): a is string => typeof a === 'string') : [];
  // `messages` traz só o id da mensagem (hash), não um path — o worker resolve o pack.
  if (topic === 'messages' && ID_MENSAGEM.test(resource)) return { topic, resource, resourceId: resource, mlUserId, actions };
  // A doc do post_purchase mostra o resource com e sem a barra inicial.
  if (!resource.startsWith('/')) resource = `/${resource}`;
  if (resource.length > MAX_RESOURCE_LEN || !RESOURCE_VALIDO.test(resource)) return null;
  // `items` (ADR-0229): o id do anúncio tem prefixo (`/items/MLB123`); só o recurso do próprio anúncio.
  if (topic === 'items') {
    const m = /^\/items\/(MLB\d+)$/.exec(resource);
    return m ? { topic, resource, resourceId: m[1], mlUserId, actions } : null;
  }
  const resourceId = extrairIdDoResource(resource);
  if (!resourceId) return null;
  return { topic, resource, resourceId, mlUserId, actions };
}

/**
 * O pedido pertence à conta conectada como VENDEDOR? `false` = é uma COMPRA da empresa e não pode
 * virar linha de venda — o webhook `orders_v2` notifica os dois casos. Mesmo papel do filtro
 * `collector_id` no caminho do Mercado Pago (ADR-0031).
 *
 * Sem `contaExternaId` conhecido não há como decidir: aceita (comportamento anterior) em vez de
 * descartar venda legítima. Pedido sem `seller` com conta conhecida é recusado — o `/orders` do ML
 * sempre traz o vendedor, então a ausência indica payload inesperado, e numa base financeira o
 * silêncio custa mais que a linha perdida (reprocessável pelo backfill, que busca por `seller=`).
 */
export function ehVendaDaConta(
  pedido: Pick<PedidoML, 'seller'>, contaExternaId: string | null | undefined,
): boolean {
  if (!contaExternaId) return true;
  const seller = pedido.seller?.id != null ? String(pedido.seller.id) : null;
  return seller === String(contaExternaId);
}

/** Líquido estimado: total − comissão ML − frete do vendedor (frete null = 0) − cupom bancado pelo
 *  vendedor (ADR-0180). 2 casas. */
/** Substatus do envio em que o ML cancela a etiqueta porque o frete passa do valor da venda
 *  ("O envio é mais caro que a venda"). `/shipments/{id}/costs` segue devolvendo o custo da
 *  cotação cancelada, mas o vendedor não paga nada (medido em 2026-11-11, pedido 2000019473934850). */
export const SUBSTATUS_ENVIO_CARO = 'cost_exceeded';

/** Tag do envio ainda sem etiqueta, cujo `/costs` devolve cotação provisória de reserva (medido em
 *  2026-11-18: pedido 2000019635870412 trazia frete 91,10 contra 46,45 pagos de fato na mesma rota). */
export const TAG_ENVIO_COTACAO_PROVISORIA = 'fallback_options';

/** Frete que o vendedor realmente paga: 0 quando a etiqueta foi cancelada por custo excedido;
 *  null (não lido) quando o envio `pending` ainda carrega a cotação provisória — o valor real
 *  entra no próximo aviso `shipments` (reprocessado desde 08/12/2026) ou no `reconciliar-faturamento`. */
export function freteEfetivo(
  frete: number | null,
  substatusEnvio: string | null | undefined,
  tagsEnvio: readonly string[] = [],
  statusEnvio?: string | null,
): number | null {
  if (substatusEnvio === SUBSTATUS_ENVIO_CARO) return 0;
  if (statusEnvio === 'pending' && tagsEnvio.includes(TAG_ENVIO_COTACAO_PROVISORIA)) return null;
  return frete;
}

export function calcularLiquido(total: number, saleFee: number, frete: number | null, cupom: number | null = 0): number {
  return round2(total - saleFee - (frete ?? 0) - (cupom ?? 0));
}

export interface VendaRow {
  order_id: number;
  pack_id: number | null;
  status: string;
  status_detail: string | null;
  date_created: string | null;
  date_closed: string | null;
  comprador_id: number | null;
  comprador_nick: string | null;
  comprador_nome: string | null;
  total_amount: number;
  paid_amount: number | null;
  sale_fee_total: number;
  frete_vendedor: number | null;
  liquido: number | null;
  /** Total estornado na venda (MP). null = sem dado do MP. */
  estorno: number | null;
  /** Data de liberação do recebimento (MP money_release_date). null = sem dado. */
  money_release_date: string | null;
  /** Cupom bancado pelo vendedor (MP coupon_fee, ADR-0180). null = MP não lido. Já descontado do líquido. */
  cupom_vendedor: number | null;
  currency: string;
  shipping_id: number | null;
  is_publiai: boolean;
  /** ADR-0154 D-10: item_id do Kit Virtual (bundle.parent_item.id de um order_item). null =
   *  venda comum, sem componente de kit. Só um badge; faturamento não usa este campo. */
  kit_item_id: string | null;
}

/** Dados do pagamento vindos do Mercado Pago (ADR-0038), por payment id. */
export interface DadosPagamentoMP {
  /** transaction_amount_refunded — estornado. */
  estorno: number;
  /** money_release_date — quando o saldo é liberado (ISO). */
  releaseDate: string | null;
  /** order.id do pagamento (== ml_vendas.order_id). null quando o MP não informa. */
  orderId: string | null;
  /** Σ fee_details coupon_fee pago pelo vendedor (collector) — cupom bancado por ele (ADR-0180). */
  cupom: number;
}

export interface VendaItemRow {
  ml_item_id: string | null;
  variation_id: number | null;
  titulo: string | null;
  codigo: string | null;
  /** Cor vendida (variation_attributes COLOR do pedido). null = sem variação/cor. */
  cor: string | null;
  /** EAN/GTIN do produto (resolvido do catálogo). null = não mapeado. */
  ean: string | null;
  quantity: number;
  unit_price: number;
  sale_fee: number;
  is_publiai: boolean;
  /** Fatia do cupom do vendedor da order neste item (ADR-0180). */
  cupom_vendedor: number;
}

/** Recorte do pedido do ML (/orders/{id}) usado no mapeamento. */
export interface PedidoML {
  id: number | string;
  status?: string | null;
  status_detail?: string | null;
  pack_id?: number | string | null;
  date_created?: string | null;
  date_closed?: string | null;
  currency_id?: string | null;
  total_amount?: number | null;
  paid_amount?: number | null;
  buyer?: { id?: number | string | null; nickname?: string | null; first_name?: string | null; last_name?: string | null } | null;
  /** Vendedor do pedido. O webhook `orders_v2` notifica pedidos em que a conta é comprador OU
   *  vendedor — é este campo que distingue os dois casos. Ver `ehVendaDaConta`. */
  seller?: { id?: number | string | null; nickname?: string | null } | null;
  shipping?: { id?: number | string | null } | null;
  order_items?: Array<{
    item?: {
      id?: string | null; title?: string | null; variation_id?: number | string | null;
      variation_attributes?: Array<{ id?: string | null; name?: string | null; value_name?: string | null }> | null;
      /** SKU do vendedor no anúncio. O ML manda um dos dois — `seller_sku` é o campo novo. */
      seller_custom_field?: string | null;
      seller_sku?: string | null;
    } | null;
    quantity?: number | null;
    unit_price?: number | null;
    sale_fee?: number | null;
    /** ADR-0154 D-10: presente só em order de componente de Kit Virtual. `parent_item.id` é o
     *  item_id do kit — nunca aparece em `item.id` de nenhuma order. */
    bundle?: { parent_item?: { id?: string | null } | null } | null;
    tags?: string[] | null;
  }> | null;
  payments?: Array<{ id?: number | string | null; status?: string | null } | null> | null;
  /** `order_has_discount` indica desconto (promoção ou cupom) — usado no alerta de nova venda. */
  tags?: string[] | null;
}

export interface MapearOpts {
  /** ml_item_id dos anúncios gerenciados pelo PubliAI (define is_publiai). */
  idsPubliai: Set<string>;
  /** Resolve o código do catálogo a partir do (ml_item_id, variation_id). null = não mapeado. */
  codigoResolver: (mlItemId: string | null, variationId: number | null) => string | null;
  /** Resolve o EAN/GTIN a partir do (ml_item_id, variation_id). null = não mapeado. */
  eanResolver?: (mlItemId: string | null, variationId: number | null) => string | null;
  /** normGtin → {codigo, ean} do catálogo do vendedor — casa vendas de catálogo (item.id de catálogo). */
  infoPorGtin?: Map<string, { codigo: string | null; ean: string | null }>;
  /** ml_item_id → GTIN do item (buscado via /items), p/ o fallback por GTIN. */
  gtinPorItem?: Map<string, string>;
  /** paymentId → dados do MP (líquido, estorno, data de liberação). Define o líquido/estorno/
   *  liberação reais da venda; sem entrada → cai na estimativa (ADR-0038). */
  liquidoPorPayment?: Map<string, DadosPagamentoMP>;
  /** Custo de envio pago pelo vendedor (vem do shipment, opcional). */
  freteVendedor?: number | null;
}

/** Extrai a cor (variation_attributes COLOR) de um item do pedido. null se ausente. */
function extrairCor(attrs: Array<{ id?: string | null; name?: string | null; value_name?: string | null }> | null | undefined): string | null {
  for (const a of attrs ?? []) {
    if (a?.id === 'COLOR' || /cor/i.test(a?.name ?? '')) return a?.value_name ?? null;
  }
  return null;
}

/**
 * Extrai cidade/UF do endereço de entrega de um shipment do ML (/shipments/{id} com `x-format-new`).
 * No formato novo o endereço fica em `destination.shipping_address`; mantém fallback ao
 * `receiver_address` (formato antigo). A UF vem como `state.id` "BR-SP" — devolvemos sem o prefixo
 * ("SP"). Pura e defensiva: cidade/uf null quando ausente.
 */
export function extrairGeo(shipment: unknown): { cidade: string | null; uf: string | null } {
  type Endereco = { city?: { name?: string | null } | null; state?: { id?: string | null } | null } | null;
  const s = shipment as {
    destination?: { shipping_address?: Endereco } | null;
    receiver_address?: Endereco;
  } | null | undefined;
  const addr = s?.destination?.shipping_address ?? s?.receiver_address ?? null;
  const cidade = addr?.city?.name ?? null;
  const stateId = addr?.state?.id ?? null;
  const uf = typeof stateId === 'string' ? stateId.replace(/^BR-/, '') : null;
  return { cidade: cidade ?? null, uf };
}

/** Nome do destinatário do envio (shipment, x-format-new). null quando ausente. Pura. */
export function extrairReceiverNome(shipment: unknown): string | null {
  const s = shipment as { destination?: { receiver_name?: string | null } | null } | null | undefined;
  const nome = s?.destination?.receiver_name ?? null;
  return typeof nome === 'string' && nome.trim() ? nome.trim() : null;
}

/**
 * Nome do comprador a gravar neste sync. O ML é inconsistente ao retornar
 * buyer.first_name/last_name (o mesmo pedido pode vir com e sem em syncs
 * diferentes) — por isso nunca deixa um sync sem esse dado apagar um nome
 * real já capturado antes. Prioridade: nome real agora → nome já salvo →
 * nome do destinatário do envio (só quando nunca tivemos nada melhor). Pura.
 */
export function escolherCompradorNome(
  buyerNomeAtual: string | null,
  compradorNomeExistente: string | null,
  receiverNome: string | null,
): string | null {
  return buyerNomeAtual ?? compradorNomeExistente ?? receiverNome ?? null;
}

/**
 * Dados do MP a gravar neste sync. O upsert regrava a linha inteira, então uma leitura do MP que
 * falhou ou não achou o pagamento traria null e apagaria estorno/liberação já corretos — o selo de
 * liberação sumiria e a notificação nunca dispararia. Campo a campo, e independentes: a mesma
 * passada pode trazer estorno numérico com data null. Só null preserva; 0 é informação (estorno
 * cancelado no MP) e sobrescreve normalmente. Pura.
 */
export function preservarDadosMP(
  novo: { estorno: number | null; money_release_date: string | null; cupom_vendedor?: number | null },
  anterior: { estorno: number | null; money_release_date: string | null; cupom_vendedor?: number | null } | null,
): { estorno: number | null; money_release_date: string | null; cupom_vendedor: number | null } {
  return {
    estorno: novo.estorno ?? anterior?.estorno ?? null,
    money_release_date: novo.money_release_date ?? anterior?.money_release_date ?? null,
    // ADR-0180: sem esta preservação, um sync com o MP fora do ar reinflaria o líquido pelo cupom.
    cupom_vendedor: novo.cupom_vendedor ?? anterior?.cupom_vendedor ?? null,
  };
}

/**
 * Valor do alerta de nova venda: o que o comprador pagou (total − cupom do vendedor, ADR-0180).
 * null quando o MP não foi lido e a order tem desconto — o cupom é desconhecido e o alerta sai uma
 * vez só, então é melhor sem valor do que com o valor cheio. Pura.
 */
export function totalNovaVenda(
  pedido: { total_amount?: number | null; tags?: string[] | null },
  itens: Array<{ cupom_vendedor?: number | null }>,
  mpLido: boolean,
): number | null {
  if (!mpLido && (pedido.tags ?? []).includes('order_has_discount')) return null;
  return round2(Number(pedido.total_amount ?? 0) - itens.reduce((s, i) => s + (i.cupom_vendedor ?? 0), 0));
}

/**
 * Cupom do vendedor da order rateado pelos itens (unit_price × qty), resíduo de centavos no item de
 * maior valor. Na prática toda order do ML tem 1 item (0 de 4.801 com 2+, medido em 2026-10-05). Pura.
 */
export function ratearCupomNosItens(
  itens: Array<{ unit_price: number; quantity: number }>, cupom: number | null,
): number[] {
  const valores = itens.map((it) => it.unit_price * it.quantity);
  const base = valores.reduce((s, v) => s + v, 0);
  if (!cupom || base <= 0) return itens.map(() => 0);
  const partes = valores.map((v) => round2((cupom * v) / base));
  const idxMaior = valores.indexOf(Math.max(...valores));
  partes[idxMaior] = round2(partes[idxMaior] + cupom - partes.reduce((s, p) => s + p, 0));
  return partes;
}

const num = (v: unknown): number | null => {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Converte um pedido do ML em uma linha de venda + suas linhas de item. Pura. */
export function mapearPedidoParaVenda(
  pedido: PedidoML,
  opts: MapearOpts,
): { venda: VendaRow; itens: VendaItemRow[] } {
  const itensRaw = pedido.order_items ?? [];
  let saleFeeTotal = 0;
  let isPubliai = false;
  // ADR-0154 D-10: id do Kit Virtual, se a order for de um componente. Não agrupa nem casa SKU —
  // só extrai o que o ML já manda em bundle.parent_item.
  const kitItemId = itensRaw.map((oi) => oi?.bundle?.parent_item?.id).find((id) => id != null) ?? null;

  const itens: Omit<VendaItemRow, 'cupom_vendedor'>[] = itensRaw.map((oi) => {
    const mlItemId = oi?.item?.id ?? null;
    const variationId = num(oi?.item?.variation_id ?? null);
    // sale_fee do ML é a tarifa POR UNIDADE; a comissão do pedido é sale_fee × quantidade.
    const saleFee = round2(Number(oi?.sale_fee ?? 0));
    saleFeeTotal += saleFee * Number(oi?.quantity ?? 0);

    // 1) Match direto pelo ml_item_id (anúncio do próprio vendedor).
    let itemPubliai = mlItemId != null && opts.idsPubliai.has(mlItemId);
    let codigo = itemPubliai ? opts.codigoResolver(mlItemId, variationId) : null;
    let ean = itemPubliai && opts.eanResolver ? opts.eanResolver(mlItemId, variationId) : null;

    // 2) Fallback por GTIN: venda de catálogo traz item.id de catálogo (não casa por id),
    //    mas o GTIN do produto bate com o catálogo do vendedor → é PubliAI (igual financeiro).
    const gtin = mlItemId ? opts.gtinPorItem?.get(mlItemId) ?? null : null;
    if (!itemPubliai && gtin && opts.infoPorGtin) {
      const info = opts.infoPorGtin.get(normGtin(gtin));
      if (info) { itemPubliai = true; codigo = info.codigo; ean = info.ean ?? gtin; }
    }
    if (!ean && gtin) ean = gtin; // mostra o EAN mesmo p/ itens fora do catálogo

    // 3) Último recurso: o SKU que o PRÓPRIO ML carrega no pedido (`seller_custom_field`, ou
    //    `seller_sku` quando o vendedor usa o campo novo). Cobre o anúncio publicado fora do
    //    app e o catálogo desatualizado — no incidente de 2026-08-11 o SKU vinha aqui,
    //    preenchido e correto, enquanto o item era descartado por "não ter código".
    //    NÃO marca `itemPubliai`: esse campo significa "anúncio gerenciado por nós" e o
    //    vendedor pode preencher o custom_field em qualquer anúncio dele. Serve para exibir o
    //    código na tela e para a baixa de estoque, que valida o SKU contra `variacoes`.
    if (!codigo) {
      const skuDoPedido = (oi?.item?.seller_custom_field ?? oi?.item?.seller_sku ?? '').trim();
      if (skuDoPedido) codigo = skuDoPedido;
    }

    if (itemPubliai) isPubliai = true;
    return {
      ml_item_id: mlItemId,
      variation_id: variationId,
      titulo: oi?.item?.title ?? null,
      codigo,
      cor: extrairCor(oi?.item?.variation_attributes),
      ean,
      quantity: Number(oi?.quantity ?? 0),
      unit_price: Number(oi?.unit_price ?? 0),
      sale_fee: saleFee,
      is_publiai: itemPubliai,
    };
  });

  saleFeeTotal = round2(saleFeeTotal);
  const total = Number(pedido.total_amount ?? 0);
  const frete = opts.freteVendedor ?? null;

  // Líquido = estimativa econômica `bruto − comissão − frete real do vendedor` (calcularLiquido).
  // NÃO usamos o net_received_amount do MP: em envio cross-docking (`shp_cross_docking`) o pagamento
  // do item é debitado o frete CHEIO da etiqueta e a parte do comprador volta num pagamento à parte
  // (`marketplace_shipment`); além disso a comissão é cobrada FORA do pagamento (fee_details vazio
  // na conta). Logo o net isolado desconta frete a mais e ignora a comissão → markup falso. O frete
  // real do vendedor vem de `/shipments/{id}/costs` (senders[].cost), em `opts.freteVendedor`.
  // Estorno/liberação seguem vindo do MP (informação confiável por pagamento). Ver ADR-0042.
  let estorno: number | null = null;
  let releaseDate: string | null = null;
  let cupom: number | null = null;
  if (opts.liquidoPorPayment) {
    let somaEstorno = 0, somaCupom = 0, achou = false, faltouAprovado = false;
    for (const pg of pedido.payments ?? []) {
      const id = pg?.id != null ? String(pg.id) : null;
      const d = id ? opts.liquidoPorPayment.get(id) : undefined;
      if (d) {
        somaEstorno += d.estorno;
        somaCupom += d.cupom ?? 0;
        if (d.releaseDate && (!releaseDate || d.releaseDate > releaseDate)) releaseDate = d.releaseDate;
        achou = true;
      } else if (pg?.status === 'approved' || pg?.status === 'refunded') {
        faltouAprovado = true;
      }
    }
    if (achou) estorno = round2(somaEstorno);
    // ADR-0180: cupom só com TODOS os pagamentos aprovados lidos — leitura parcial (página do MP
    // perdida) daria um cupom menor que sobrescreveria o certo. null = preserva o gravado.
    if (achou && !faltouAprovado) cupom = round2(somaCupom);
  }

  const venda: VendaRow = {
    order_id: Number(pedido.id),
    pack_id: num(pedido.pack_id ?? null),
    status: pedido.status ?? 'unknown',
    status_detail: pedido.status_detail ?? null,
    date_created: pedido.date_created ?? null,
    date_closed: pedido.date_closed ?? null,
    comprador_id: num(pedido.buyer?.id ?? null),
    comprador_nick: pedido.buyer?.nickname ?? null,
    comprador_nome: [pedido.buyer?.first_name, pedido.buyer?.last_name].filter(Boolean).join(' ').trim() || null,
    total_amount: round2(total),
    paid_amount: num(pedido.paid_amount ?? null),
    sale_fee_total: saleFeeTotal,
    frete_vendedor: frete,
    liquido: calcularLiquido(total, saleFeeTotal, frete, cupom),
    estorno,
    money_release_date: releaseDate,
    cupom_vendedor: cupom,
    currency: pedido.currency_id ?? 'BRL',
    shipping_id: num(pedido.shipping?.id ?? null),
    is_publiai: isPubliai,
    kit_item_id: kitItemId,
  };

  const cupomItens = ratearCupomNosItens(itens, cupom);
  return { venda, itens: itens.map((it, i) => ({ ...it, cupom_vendedor: cupomItens[i] })) };
}
