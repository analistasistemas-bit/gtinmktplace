import type { MetricsWarning, OrgMetrics } from './types.ts';
import { calcularResumo, type ResumoVendas } from './sales-summary.ts';
import {
  montarAliquotaResolver, montarCustoResolver, montarMapasCusto, montarPesoResolver, type MapasCusto,
  type VigenciaAliquota,
} from './sales-costs.ts';
import { comCustoCongelado, type CustoCongeladoRow, type Venda, type VendaItem } from './sales-types.ts';
import type { JanelaIso } from '../notificacoes/gerencial/janelas.ts';
import { calcularMes, type ComponentesSerie } from './monthly-report.ts';

type DbError = { message: string } | null;
type Page = { data: Record<string, unknown>[] | null; error: DbError };
type Query = {
  select(columns: string, options?: { count?: 'exact'; head?: boolean }): Query;
  eq(column: string, value: unknown): Query;
  in(column: string, values: unknown[]): Query;
  gte(column: string, value: unknown): Query;
  lt(column: string, value: unknown): Query;
  order(column: string, options: { ascending: boolean }): Query;
  range(from: number, to: number): Promise<Page>;
  upsert(row: Record<string, unknown>, options?: { onConflict: string }): Promise<{ error: DbError }>;
};
type RpcResult = { data: unknown; error: DbError };
export type MetricsDb = {
  from(table: string): Query;
  rpc(name: string, args: Record<string, unknown>): Promise<RpcResult>;
};

const PAGE_SIZE = 1000;
const BRT_OFFSET = '-03:00';
const CACHE_TABLE = 'platform_org_month_metrics';
const VALIDATION_RPC = 'platform_org_month_validation';
const CACHE_COLUMNS = 'org_id,month,gross_cents,orders,ticket_cents,markup,cost_covered_orders,total_orders,'
  + 'updated_at,source_count,source_max_updated_at,tax_config_stamp,cache_version,units,net_cents,tax_cents,'
  + 'cost_cents,profit_cents,covered_gross_cents,item_gross_cents,excluded_items,'
  + 'v2_source_count,v2_source_max_updated_at,v2_tax_config_stamp';
/** ADR-0193 D-8: v2 = linha com os componentes do lucro por item calculável. Outra versão = miss
 *  (recalcula ao vivo e regrava), nunca zero. */
const CACHE_VERSION = 2;

/** Perf FASE 2.1: lista mínima que `readOrgMetrics`/`calcularResumo` de fato leem — não a de
 *  `buscarVendas` (`src/lib/faturamento.ts`), que alimenta telas com mais colunas (Publicados,
 *  Faturamento, Financeiro). `org_id` é obrigatório: `normalizeSales` descarta toda linha sem ele
 *  (`normalizeSales`, abaixo). `custos:venda_item_custo(...)` é obrigatório: sem ele o custo
 *  congelado (ADR-0109) some e o markup histórico muda. `select('*')` traria `ml_vendas.raw`
 *  (~4 MB por render da carteira) que ninguém lê (ADR-0158 §4).
 *  Cortado (conferido em `sales-summary.ts`/`sales-costs.ts`: nenhum leitor usa): status_detail,
 *  comprador_nick/nome/id, cidade, paid_amount, money_release_date, sacado_em, sacado_por, currency,
 *  shipping_status/substatus/logistic, tracking_number, is_publiai, tem_devolucao, kit_item_id da
 *  venda; id, titulo, cor, sale_fee, is_publiai do item (`titulo` alimenta `descricaoVenda`, mas o
 *  resultado vai para `summary.vendas`, que este arquivo descarta). `org_id` do item: sem ele o filtro
 *  de itens de outra loja em `normalizeSales` nunca dispara; idem `org_id`/`venda_id` do custo (Emenda 7 da ADR-0210). */
const SALES_COLUMNS = 'id, org_id, order_id, pack_id, status, date_closed, date_created, uf, total_amount, '
  + 'sale_fee_total, frete_vendedor, frete_fatura_cobrado, frete_fatura_cancelado, frete_devolucao, envio_com_venda, liquido, cupom_vendedor, estorno, atualizado_em, shipping_id, '
  + 'itens:ml_vendas_itens(ml_item_id, variation_id, codigo, ean, quantity, unit_price, cupom_vendedor, org_id), '
  + 'custos:venda_item_custo(ml_item_id, variation_id, custo_unitario, org_id, venda_id)';
/** ADR-0190: `SALES_COLUMNS` + `titulo` do item — a notificação gerencial nomeia o produto (prejuízo,
 *  sem custo, top). Lista separada para não engordar a leitura da carteira, que não usa o título.
 *  `kit_item_id`: o relatório mensal (ADR-0193 D-5) conta o pedido de kit no MLB do kit. */
const COLUNAS_VENDAS_GERENCIAL = 'id, org_id, order_id, pack_id, status, date_closed, date_created, uf, total_amount, '
  + 'sale_fee_total, frete_vendedor, frete_fatura_cobrado, frete_fatura_cancelado, frete_devolucao, envio_com_venda, liquido, cupom_vendedor, estorno, atualizado_em, shipping_id, kit_item_id, '
  + 'itens:ml_vendas_itens(ml_item_id, variation_id, titulo, codigo, ean, quantity, unit_price, cupom_vendedor, org_id), '
  + 'custos:venda_item_custo(ml_item_id, variation_id, custo_unitario, org_id, venda_id)';

function addMonths(month: string, delta: number): string {
  const [year, number] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, number - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function startOf(month: string): string {
  return `${month}-01T00:00:00${BRT_OFFSET}`;
}

function currentMonth(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit',
  }).formatToParts(now);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}`;
}

/** Perf FASE 3.3: mês fechado (regra de gravação, 3.1) é `value < currentMonth`. Elegível para
 *  LEITURA do cache é mais estrito: exclui também o mês imediatamente anterior ao real — medido em
 *  produção que 486 vendas de meses fechados foram tocadas em setembro (devolução/estorno tardios),
 *  e é justo esse mês que ainda recebe a maior parte das correções. Continua podendo ser GRAVADO
 *  (write gate, `isClosed`) para já chegar pronto quando deixar de ser "anterior". */
function isClosed(value: string, now: Date): boolean {
  return value < currentMonth(now);
}
function isCacheEligible(value: string, now: Date): boolean {
  return isClosed(value, now) && value !== addMonths(currentMonth(now), -1);
}

/** `YYYY-MM-DD` (coluna `date`) ou `YYYY-MM` → sempre `YYYY-MM`. */
function monthKey(value: unknown): string {
  return String(value).slice(0, 7);
}

/** Teto de vendas lidas por execução do gerencial (ADR-0190): acima disso a edge para em vez de
 *  estourar CPU/memória com um número parcial. */
export const LIMITE_VENDAS_POR_EXECUCAO = 5000;
export class VolumeAcimaDoLimite extends Error {}
/** Catálogo de custo ou config tributária ilegível: o gerencial não segue com custo/imposto parciais. */
export class ContextoIndisponivel extends Error {}

/** Paginação ordenada por `range`. `maxLinhas` (opcional): lança `VolumeAcimaDoLimite` ao acumular a
 *  linha `maxLinhas + 1`. Sem opções, lê tudo (comportamento original). */
async function readPages(
  build: () => Query, opcoes?: { maxLinhas?: number },
): Promise<{ rows: Record<string, unknown>[]; error: DbError }> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const page = await build().range(from, from + PAGE_SIZE - 1);
    if (page.error) return { rows: [], error: page.error };
    const values = page.data ?? [];
    rows.push(...values);
    if (opcoes?.maxLinhas != null && rows.length > opcoes.maxLinhas) {
      throw new VolumeAcimaDoLimite(`mais de ${opcoes.maxLinhas} linhas`);
    }
    if (values.length < PAGE_SIZE) return { rows, error: null };
  }
}

/** Perf FASE 2.2: uma leitura por mês-calendário, em paralelo, em vez de um único `range` sequencial
 *  sobre a janela inteira. NÃO é count + offsets paralelos (proposta rejeitada na revisão): sem
 *  snapshot comum, venda inserida no meio deslocaria offsets e duplicaria/perderia linha, alterando
 *  número financeiro. Cada mês é uma faixa `gte/lt` fechada e independente de offset. */
async function readSalesByMonth(
  db: MetricsDb, orgId: string, months: string[],
): Promise<{ rows: Record<string, unknown>[]; error: DbError }> {
  const perMonth = await Promise.all(months.map((monthValue) => readPages(() => db.from('ml_vendas')
    .select(SALES_COLUMNS)
    .eq('org_id', orgId).gte('date_closed', startOf(monthValue)).lt('date_closed', startOf(addMonths(monthValue, 1)))
    .order('date_closed', { ascending: true }).order('id', { ascending: true }))));
  const failed = perMonth.find((page) => page.error);
  if (failed) return { rows: [], error: failed.error };
  return { rows: perMonth.flatMap((page) => page.rows), error: null };
}

function sameOrg(row: Record<string, unknown>, orgId: string): boolean {
  return row.org_id == null || row.org_id === orgId;
}

function normalizeSales(rows: Record<string, unknown>[], orgId: string): Venda[] {
  return rows.filter((row) => row.org_id === orgId).map((row) => {
    const sale = row as unknown as Venda & { custos?: CustoCongeladoRow[] | null };
    const costs = (sale.custos ?? []).filter((cost) => {
      const scoped = cost as CustoCongeladoRow & { org_id?: string; venda_id?: string };
      return (scoped.org_id == null || scoped.org_id === orgId) && (scoped.venda_id == null || scoped.venda_id === sale.id);
    });
    const items = ((sale.itens ?? []) as Array<VendaItem & { org_id?: string; venda_id?: string }>).filter((item) =>
      (item.org_id == null || item.org_id === orgId) && (item.venda_id == null || item.venda_id === sale.id)
    );
    const { custos: _costs, ...plain } = sale;
    return { ...plain, itens: comCustoCongelado({ ...plain, itens: items, custos: costs }) };
  });
}

function rangeSales(sales: Venda[], start: string, end: string): Venda[] {
  const from = Date.parse(start);
  const to = Date.parse(end);
  return sales.filter((sale) => {
    const at = Date.parse(sale.date_closed ?? sale.date_created ?? '');
    return Number.isFinite(at) && at >= from && at < to;
  });
}

/** `vigencias` (ADR-0208): histórico de `aliquotas_vigencia`; venda antiga usa a vigente na data dela. */
export type Rates = {
  nacional: number; importado: number; ufEmpresa: string | null; internaPct: number | null;
  vigencias: VigenciaAliquota[];
};

function summarize(
  sales: Venda[], maps: MapasCusto | undefined, rates: Rates | null,
  now: Date, costsAvailable: boolean, configAvailable: boolean,
): ResumoVendas {
  const summary = calcularResumo(
    sales, montarCustoResolver(maps), montarPesoResolver(maps), now.getTime(),
    configAvailable ? montarAliquotaResolver(maps, rates) : undefined,
  );
  if (!costsAvailable || !configAvailable) summary.markup = null;
  return summary;
}

function cents(value: number): number { return Math.round(value * 100); }

// ---------------------------------------------------------------------------------------------
// Perf FASE 3 (ADR-0159): configuração tributária é lida UMA vez por chamada (não muda por mês) e
// reaproveitada tanto pelos meses ao vivo quanto por `materializeMonth`/`resolveMonth` abaixo.
// ---------------------------------------------------------------------------------------------
export type ConfigState = { configAvailable: boolean; rates: Rates | null; configErrored: boolean; errorMessage: string | null };

export async function loadConfigState(db: MetricsDb, orgId: string): Promise<ConfigState> {
  const [configResult, vigResult] = await Promise.all([
    readPages(() => db.from('configuracoes')
      .select('org_id,aliquota_nacional_pct,aliquota_importado_pct,uf_empresa,aliquota_interna_pct,aliquotas_confirmadas_em')
      .eq('org_id', orgId).order('org_id', { ascending: true })),
    // ADR-0208: ordem total (`vigente_desde`, `id`) — a ordem das linhas não pode mudar o carimbo.
    readPages(() => db.from('aliquotas_vigencia')
      .select('id,vigente_desde,nacional_pct,importado_pct,uf_empresa,interna_pct')
      .eq('org_id', orgId)
      .order('vigente_desde', { ascending: true }).order('id', { ascending: true })),
  ]);
  // ADR-0208: falha ao ler as vigências NUNCA cai na alíquota atual (reaplicaria a nova às vendas
  // antigas). Marca `configErrored`: mês fechado não é materializado e o gerencial fica sem lucro.
  if (vigResult.error) console.error('[metrics-repository] aliquotas_vigencia:', vigResult.error.message);
  const errors = [configResult.error, vigResult.error].filter((e): e is { message: string } => e != null);
  const vigOk = !vigResult.error;
  // ADR-0158 §6: alíquota nunca é presumida. Sem linha em `configuracoes`, sem
  // `aliquotas_confirmadas_em` ou sem as alíquotas, o markup sai `null` — jamais 8/16 % (ADR-0055).
  const config = configResult.error ? null : configResult.rows.find((row) => row.org_id === orgId) ?? null;
  const configAvailable = vigOk && !configResult.error && config != null && config.aliquotas_confirmadas_em != null
    && config.aliquota_nacional_pct != null && config.aliquota_importado_pct != null;
  const vigencias: VigenciaAliquota[] = vigResult.rows.map((row) => ({
    vigenteDesde: String(row.vigente_desde),
    nacional: Number(row.nacional_pct), importado: Number(row.importado_pct),
    ufEmpresa: typeof row.uf_empresa === 'string' ? row.uf_empresa : null,
    internaPct: row.interna_pct != null ? Number(row.interna_pct) : null,
  }));
  const rates: Rates | null = configAvailable && config != null
    ? {
      nacional: Number(config.aliquota_nacional_pct), importado: Number(config.aliquota_importado_pct),
      ufEmpresa: typeof config.uf_empresa === 'string' ? config.uf_empresa : null,
      internaPct: config.aliquota_interna_pct != null ? Number(config.aliquota_interna_pct) : null,
      vigencias,
    }
    : null;
  return {
    configAvailable, rates, configErrored: errors.length > 0,
    errorMessage: errors.length > 0 ? errors.map((e) => e.message).join('; ') : null,
  };
}

/** Assinatura da config usada no cálculo — grava na linha (`tax_config_stamp`) e invalida o cache
 *  se mudar. Assina as alíquotas atuais E a lista de vigências (ADR-0208): mês fechado recalculado
 *  dá o mesmo número, e vigência nova invalida o cache. `'unconfirmed'` cobre tanto "sem
 *  confirmação" quanto "leitura falhou": nos dois casos o cálculo ao vivo também produz
 *  `markup: null`, então servir uma linha antiga com esse carimbo nunca diverge do cálculo de hoje. */
export function taxConfigStamp(configState: ConfigState): string {
  if (!configState.configAvailable || !configState.rates) return 'unconfirmed';
  const r = configState.rates;
  return JSON.stringify([
    r.nacional, r.importado, r.ufEmpresa, r.internaPct,
    r.vigencias.map((v) => [v.vigenteDesde, v.nacional, v.importado, v.ufEmpresa, v.internaPct]),
  ]);
}

type MonthComputed = {
  gross_cents: number; orders: number; ticket_cents: number; markup: number | null;
  cost_covered_orders: number; total_orders: number; updated_at: string | null;
  source_count: number; source_max_updated_at: string | null;
  costsAvailable: boolean; catalogErrorMessage: string | null;
  /** ADR-0193: componentes do lucro por item (mesmo `calcularMes` do relatório). */
  componentes: ComponentesSerie;
};

/** Linhas planas de `platform_org_cost_catalog` → mapas de custo/peso/origem. */
function mapasDoCatalogo(catalogRows: Record<string, unknown>[], orgId: string): MapasCusto {
  return montarMapasCusto(
    catalogRows.filter((row) => sameOrg(row, orgId))
      .map((row) => ({ ...row, familias: { ml_item_id: row.ml_item_id, origem: row.origem } })),
  );
}

/** Núcleo único de cálculo de um mês (ou fração de mês, via `end`): busca as vendas de
 *  `[startOf(month), end)`, o catálogo de custo (`p_since = startOf(month)` — ver prova em
 *  `platform_org_cost_catalog`: o `IN` do catálogo é por chave, não por linha, então restringir a
 *  janela ao próprio mês nunca troca o vencedor de uma chave referenciada por uma venda desse mês)
 *  e resume com `calcularResumo`. `materializeMonth`, o job e o read-through convergem aqui — é
 *  isso que garante paridade por construção (perf FASE 3.2). */
async function computeMonth(
  db: MetricsDb, orgId: string, month: string, now: Date, end: string, configState: ConfigState,
  opcoes?: { maxLinhas?: number },
): Promise<MonthComputed> {
  const salesResult = await readPages(() => db.from('ml_vendas').select(SALES_COLUMNS)
    .eq('org_id', orgId).gte('date_closed', startOf(month)).lt('date_closed', end)
    .order('date_closed', { ascending: true }).order('id', { ascending: true }), opcoes);
  if (salesResult.error) throw new Error(salesResult.error.message);
  const sales = normalizeSales(salesResult.rows, orgId);

  const catalogResult = await db.rpc('platform_org_cost_catalog', { p_org: orgId, p_since: startOf(month) });
  const catalogRows = Array.isArray(catalogResult.data) ? catalogResult.data as Record<string, unknown>[] : null;
  const costsAvailable = !catalogResult.error && catalogRows != null;
  const maps = catalogRows == null || catalogResult.error ? undefined : mapasDoCatalogo(catalogRows, orgId);

  // `calcularMes` roda o mesmo `calcularResumo` de `summarize` (com as mesmas travas de markup) e, em
  // cima, o lucro por item calculável — o relatório mensal e o cache não divergem por construção.
  const { resumo: summary, componentes: completos } = calcularMes(sales, {
    maps, rates: configState.rates, custosOk: costsAvailable, configOk: configState.configAvailable,
  }, now);
  if (!costsAvailable || !configState.configAvailable) summary.markup = null;
  // Só o que o cache guarda: ao vivo e servido do cache têm o mesmo formato.
  const { ticket_cents: _t, seller_coupon_cents: _s, cancelled_orders: _c, exclusions: _e, ...componentes } = completos;
  const updated = sales.map((sale) => sale.atualizado_em).filter(Boolean).sort().at(-1) ?? null;

  return {
    gross_cents: cents(summary.bruto), orders: summary.pedidos, ticket_cents: cents(summary.ticket),
    markup: summary.markup, cost_covered_orders: summary.vendasComCusto, total_orders: summary.totalVendas,
    updated_at: updated, source_count: sales.length, source_max_updated_at: updated,
    costsAvailable,
    catalogErrorMessage: catalogResult.error?.message ?? (catalogRows == null ? 'catálogo em formato inesperado' : null),
    componentes,
  };
}

export type MaterializedMonth = {
  org_id: string; month: string; gross_cents: number; orders: number; ticket_cents: number;
  markup: number | null; cost_covered_orders: number; total_orders: number; updated_at: string | null;
  source_count: number; source_max_updated_at: string | null; tax_config_stamp: string;
  /** Íntegro o bastante p/ persistir (nunca grava um mês calculado sob falha — ver `resolveMonth`). */
  costs_ok: boolean; config_ok: boolean;
};

/** Perf FASE 3.2: `readOrgMetrics` restrito a UM mês fechado — mesmo `computeMonth` que alimenta o
 *  read-through (`resolveMonth`), então o job (`materializar-metricas`) e a leitura ao vivo nunca
 *  podem divergir por implementação duplicada. Usado standalone pelo job e testado contra
 *  `readOrgMetrics` (paridade, com cache vazio) no teste de unidade. */
export async function materializeMonth(db: MetricsDb, orgId: string, month: string, now: Date): Promise<MaterializedMonth> {
  const configState = await loadConfigState(db, orgId);
  const computed = await computeMonth(db, orgId, month, now, startOf(addMonths(month, 1)), configState);
  return {
    org_id: orgId, month, gross_cents: computed.gross_cents, orders: computed.orders,
    ticket_cents: computed.ticket_cents, markup: computed.markup, cost_covered_orders: computed.cost_covered_orders,
    total_orders: computed.total_orders, updated_at: computed.updated_at, source_count: computed.source_count,
    source_max_updated_at: computed.source_max_updated_at, tax_config_stamp: taxConfigStamp(configState),
    costs_ok: computed.costsAvailable, config_ok: !configState.configErrored,
  };
}

type CachedMonthRow = {
  gross_cents: number; orders: number; ticket_cents: number; markup: number | null;
  cost_covered_orders: number; total_orders: number; updated_at: string | null;
  source_count: number; source_max_updated_at: string | null; tax_config_stamp: string;
  cache_version: number; componentes: ComponentesSerie | null;
  /** Assinatura da fonte dos componentes, gravada SÓ pelo código v2 (o upsert legado não toca). */
  v2_source_count: number | null; v2_source_max_updated_at: string | null; v2_tax_config_stamp: string | null;
};
type MonthValidation = { count: number; maxUpdatedAt: string | null };

/** Cache carregado para um conjunto de organizações + mês exibido — ver `loadMetricsCache`. */
export type MetricsCache = { cachedRows: Map<string, CachedMonthRow>; validation: Map<string, MonthValidation> };
const EMPTY_CACHE: MetricsCache = { cachedRows: new Map(), validation: new Map() };
const cacheKey = (orgId: string, month: string) => `${orgId}|${month}`;

/** PostgREST devolve `numeric`/`bigint` como número JSON, não como string — o `Number()` aqui é
 *  defensivo (inofensivo se o valor já vier numérico), não uma correção de tipo necessária. */
function toCachedRow(row: Record<string, unknown>): CachedMonthRow {
  return {
    gross_cents: Number(row.gross_cents), orders: Number(row.orders), ticket_cents: Number(row.ticket_cents),
    markup: row.markup == null ? null : Number(row.markup),
    cost_covered_orders: Number(row.cost_covered_orders), total_orders: Number(row.total_orders),
    updated_at: row.updated_at == null ? null : String(row.updated_at),
    source_count: Number(row.source_count),
    source_max_updated_at: row.source_max_updated_at == null ? null : String(row.source_max_updated_at),
    tax_config_stamp: String(row.tax_config_stamp),
    cache_version: Number(row.cache_version ?? 1),
    componentes: Number(row.cache_version ?? 1) !== CACHE_VERSION ? null : {
      gross_cents: Number(row.gross_cents), orders: Number(row.orders), units: Number(row.units),
      net_cents: Number(row.net_cents), tax_cents: nullableNumber(row.tax_cents),
      cost_cents: nullableNumber(row.cost_cents), profit_cents: nullableNumber(row.profit_cents),
      covered_gross_cents: Number(row.covered_gross_cents), item_gross_cents: Number(row.item_gross_cents),
      excluded_items: Number(row.excluded_items),
    },
    v2_source_count: nullableNumber(row.v2_source_count),
    v2_source_max_updated_at: row.v2_source_max_updated_at == null ? null : String(row.v2_source_max_updated_at),
    v2_tax_config_stamp: row.v2_tax_config_stamp == null ? null : String(row.v2_tax_config_stamp),
  };
}
const nullableNumber = (value: unknown): number | null => (value == null ? null : Number(value));

/** Linha do cache ainda vale para (count, max atualizado_em, config)? Com `exigeV2` (componentes do
 *  lucro: série do relatório e backfill), também precisa da versão 2 E da assinatura v2 batendo com a
 *  fonte atual: um upsert do código antigo atualiza só as colunas base, a assinatura v2 fica velha e a
 *  linha vira miss. Sem `exigeV2` (carteira: volume/markup) a linha v1 segue valendo — as colunas base
 *  são as mesmas de antes, e isso evita recalcular 6 meses × todas as orgs na 1ª abertura pós-deploy. */
function cacheValido(
  cached: CachedMonthRow | undefined, check: MonthValidation | undefined, stamp: string, exigeV2 = false,
): cached is CachedMonthRow {
  const base = !!cached && !!check && cached.source_count === check.count
    && cached.source_max_updated_at === check.maxUpdatedAt && cached.tax_config_stamp === stamp;
  if (!base || !exigeV2) return base;
  return cached.cache_version === CACHE_VERSION && cached.componentes != null && cached.v2_source_count === check.count
    && cached.v2_source_max_updated_at === check.maxUpdatedAt && cached.v2_tax_config_stamp === stamp;
}

function mesSemVenda(configState: ConfigState, now: Date): MonthComputed {
  const { componentes: c } = calcularMes([], { maps: undefined, rates: configState.rates, custosOk: true, configOk: configState.configAvailable }, now);
  return {
    gross_cents: 0, orders: 0, ticket_cents: 0, markup: null, cost_covered_orders: 0, total_orders: 0, updated_at: null,
    source_count: 0, source_max_updated_at: null, costsAvailable: true, catalogErrorMessage: null,
    componentes: { gross_cents: c.gross_cents, orders: c.orders, units: c.units, net_cents: c.net_cents, tax_cents: c.tax_cents,
      cost_cents: c.cost_cents, profit_cents: c.profit_cents, covered_gross_cents: c.covered_gross_cents,
      item_gross_cents: c.item_gross_cents, excluded_items: c.excluded_items },
  };
}

/** Orçamento de vendas lidas por execução, compartilhado entre meses (e orgs, no job). */
export type Orcamento = { restante: number };

async function contarVendasDoMes(db: MetricsDb, orgId: string, month: string): Promise<number> {
  const r = await (db.from('ml_vendas').select('id', { count: 'exact', head: true })
    .eq('org_id', orgId).gte('date_closed', startOf(month)).lt('date_closed', startOf(addMonths(month, 1))) as unknown as PromiseLike<
      { count: number | null; error: DbError }>);
  if (r.error) throw new Error(r.error.message);
  return r.count ?? 0;
}

/** Miss calculado dentro do orçamento (achados Codex 2/3): conta ANTES de paginar; não cabe → `volume`
 *  sem ler nada; cabe → reserva antes de ler (chamadas paralelas não sobrecomprometem) e lê com teto
 *  no saldo. Leitura que estoura o teto (vendas chegaram depois da contagem) zera o orçamento — as
 *  páginas recebidas já custaram. */
async function missComOrcamento(
  db: MetricsDb, orgId: string, value: string, now: Date, configState: ConfigState, orcamento: Orcamento,
): Promise<{ computed: MonthComputed } | { motivo: 'volume' | 'leitura' }> {
  let contagem: number;
  try { contagem = await contarVendasDoMes(db, orgId, value); } catch { return { motivo: 'leitura' }; }
  // Mês sem venda: componentes conhecidos (zero de volume, lucro indisponível) sem ler vendas nem catálogo.
  if (contagem === 0) return { computed: mesSemVenda(configState, now) };
  if (contagem > orcamento.restante) return { motivo: 'volume' };
  const disponivel = orcamento.restante;
  orcamento.restante -= contagem;
  try {
    const computed = await computeMonth(db, orgId, value, now, startOf(addMonths(value, 1)), configState, { maxLinhas: disponivel });
    orcamento.restante = Math.max(0, orcamento.restante + contagem - computed.source_count);
    return { computed };
  } catch (error) {
    if (error instanceof VolumeAcimaDoLimite) { orcamento.restante = 0; return { motivo: 'volume' }; }
    return { motivo: 'leitura' };
  }
}

/** Perf FASE 3.3: UMA leitura da tabela materializada + (só se houver linha candidata) UMA
 *  validação por RPC, para a CARTEIRA INTEIRA (`orgIds` de mais de uma organização, `p_org: null` —
 *  nunca por org). Sem linha candidata, a validação nem roda: nada a validar, tudo cai no cálculo
 *  ao vivo, sem round-trip extra (é o caso de hoje, cache frio — mantém os testes antigos intactos).
 *  Nunca lança: qualquer falha devolve cache vazio e tudo vira ao vivo (nunca zero silencioso). */
export async function loadMetricsCache(
  db: MetricsDb, orgIds: string[], month: string, now: Date, months = 6,
): Promise<MetricsCache> {
  if (!orgIds.length) return EMPTY_CACHE;
  const seriesMonths = janelaMeses(month, months);
  const eligible = seriesMonths.filter((value) => isCacheEligible(value, now));
  if (!eligible.length) return EMPTY_CACHE;
  try {
    // A coluna `month` é `date` (`YYYY-MM-DD`) — postgres não aceita `YYYY-MM` como literal de data,
    // então o filtro precisa do dia (`-01`); as chaves internas do cache continuam em `YYYY-MM`
    // (`monthKey`, abaixo), formato de todo o resto deste arquivo.
    const cached = await readPages(() => db.from(CACHE_TABLE).select(CACHE_COLUMNS)
      .in('org_id', orgIds).in('month', eligible.map((value) => `${value}-01`))
      .order('org_id', { ascending: true }).order('month', { ascending: true }));
    if (cached.error || cached.rows.length === 0) return EMPTY_CACHE;
    const cachedRows = new Map<string, CachedMonthRow>();
    for (const row of cached.rows) cachedRows.set(cacheKey(String(row.org_id), monthKey(row.month)), toCachedRow(row));

    const validationResult = await db.rpc(VALIDATION_RPC, {
      p_org: orgIds.length === 1 ? orgIds[0] : null, p_since: startOf(seriesMonths[0]),
    });
    if (validationResult.error || !Array.isArray(validationResult.data)) return { cachedRows, validation: new Map() };
    const validation = new Map<string, MonthValidation>();
    for (const row of validationResult.data as Record<string, unknown>[]) {
      validation.set(cacheKey(String(row.org_id), monthKey(row.month)), {
        count: Number(row.source_count),
        maxUpdatedAt: row.source_max_updated_at == null ? null : String(row.source_max_updated_at),
      });
    }
    // A RPC agrupa por venda existente: um mês sem nenhuma venda não gera grupo. Com a RPC OK, a
    // ausência de grupo é "0 vendas", não "não sei" — senão um mês de 0 vendas nunca bate o cache.
    for (const orgId of orgIds) {
      for (const value of eligible) {
        const key = cacheKey(orgId, value);
        if (!validation.has(key)) validation.set(key, { count: 0, maxUpdatedAt: null });
      }
    }
    return { cachedRows, validation };
  } catch {
    return EMPTY_CACHE;
  }
}

type ResolvedMonth = {
  gross_cents: number; orders: number; ticket_cents: number; markup: number | null;
  cost_covered_orders: number; total_orders: number; updated_at: string | null;
  costsAvailable: boolean; catalogErrorMessage: string | null;
};

/** `months` meses terminando em `month` (inclusive), ascendentes. */
function janelaMeses(month: string, months: number): string[] {
  return Array.from({ length: months }, (_, index) => addMonths(month, index - (months - 1)));
}

async function upsertMonth(
  db: MetricsDb, orgId: string, month: string, computed: MonthComputed, stamp: string, now: Date,
): Promise<void> {
  await db.from(CACHE_TABLE).upsert({
    org_id: orgId, month: `${month}-01`, gross_cents: computed.gross_cents, orders: computed.orders,
    ticket_cents: computed.ticket_cents, markup: computed.markup, cost_covered_orders: computed.cost_covered_orders,
    total_orders: computed.total_orders, updated_at: computed.updated_at, source_count: computed.source_count,
    source_max_updated_at: computed.source_max_updated_at, tax_config_stamp: stamp, computed_at: now.toISOString(),
    cache_version: CACHE_VERSION, units: computed.componentes.units, net_cents: computed.componentes.net_cents,
    tax_cents: computed.componentes.tax_cents, cost_cents: computed.componentes.cost_cents,
    profit_cents: computed.componentes.profit_cents, covered_gross_cents: computed.componentes.covered_gross_cents,
    item_gross_cents: computed.componentes.item_gross_cents, excluded_items: computed.componentes.excluded_items,
    v2_source_count: computed.source_count, v2_source_max_updated_at: computed.source_max_updated_at, v2_tax_config_stamp: stamp,
    // Estorno pela data do estorno não é invalidado pelo watermark de `ml_vendas` (date_closed):
    // não grava um número que pode envelhecer em silêncio. KPIs do mês leem as devoluções ao vivo.
    refunds_cents: null,
  }, { onConflict: 'org_id,month' });
}

/** Perf FASE 3.3: resolve UM mês fechado — cache válido → usa; ausente ou inválido →
 *  `computeMonth` (mesmo núcleo de `materializeMonth`) + upsert. Gravar só quando custo E config
 *  vieram íntegros: uma falha transitória de catálogo geraria `markup: null` "congelado" para
 *  sempre num mês que nunca mais recalcula sozinho (config-inconfirmada já se autocorrige pelo
 *  carimbo, catálogo não tem carimbo equivalente). Nunca lança: erro no upsert é best-effort. */
async function resolveMonth(
  db: MetricsDb, orgId: string, value: string, now: Date, cache: MetricsCache, configState: ConfigState,
): Promise<ResolvedMonth> {
  if (isCacheEligible(value, now)) {
    const key = cacheKey(orgId, value);
    const cached = cache.cachedRows.get(key);
    if (cacheValido(cached, cache.validation.get(key), taxConfigStamp(configState))) {
      return {
        gross_cents: cached.gross_cents, orders: cached.orders, ticket_cents: cached.ticket_cents,
        markup: cached.markup, cost_covered_orders: cached.cost_covered_orders, total_orders: cached.total_orders,
        updated_at: cached.updated_at, costsAvailable: true, catalogErrorMessage: null,
      };
    }
  }
  const computed = await computeMonth(db, orgId, value, now, startOf(addMonths(value, 1)), configState);
  if (isClosed(value, now) && computed.costsAvailable && !configState.configErrored) {
    try {
      await upsertMonth(db, orgId, value, computed, taxConfigStamp(configState), now);
    } catch { /* best-effort: o valor ao vivo já está correto, só o pré-aquecimento falhou */ }
  }
  return computed;
}

/** Perf FASE 3.4: pré-aquecimento (job `materializar-metricas`, QStash diário). Materializa, para
 *  UMA organização, os últimos 6 meses fechados que estiverem ausentes ou inválidos — inclui o mês
 *  anterior real (write gate = `isClosed`, mais amplo que a leitura), para já chegar pronto quando
 *  ele deixar de ser "anterior". Sem o job o sistema continua correto (o read-through materializa
 *  na hora); ele só evita que o primeiro operador a abrir o mês pague o cálculo ao vivo. Nunca
 *  lança: falha de leitura do cache vira "materializar tudo de novo", falha de materialização de UM
 *  mês vira "pular esse mês e seguir os outros". */
export async function materializeRecentMonths(
  db: MetricsDb, orgId: string, now: Date, count = 6, orcamento: Orcamento = { restante: LIMITE_VENDAS_POR_EXECUCAO },
): Promise<{ materialized: string[]; skipped: string[] }> {
  const cur = currentMonth(now);
  const months = Array.from({ length: count }, (_, index) => addMonths(cur, -(index + 1)));
  const configState = await loadConfigState(db, orgId);
  const stamp = taxConfigStamp(configState);

  const cachedRows = new Map<string, CachedMonthRow>();
  const validation = new Map<string, MonthValidation>();
  try {
    const cached = await readPages(() => db.from(CACHE_TABLE).select(CACHE_COLUMNS)
      .eq('org_id', orgId).in('month', months.map((value) => `${value}-01`)));
    if (!cached.error) for (const row of cached.rows) cachedRows.set(monthKey(row.month), toCachedRow(row));
    if (cachedRows.size > 0) {
      const validationResult = await db.rpc(VALIDATION_RPC, { p_org: orgId, p_since: startOf(months[months.length - 1]) });
      if (!validationResult.error && Array.isArray(validationResult.data)) {
        for (const row of validationResult.data as Record<string, unknown>[]) {
          validation.set(monthKey(row.month), {
            count: Number(row.source_count),
            maxUpdatedAt: row.source_max_updated_at == null ? null : String(row.source_max_updated_at),
          });
        }
        // RPC OK: mês sem grupo = 0 vendas, não "não sei" (mesmo raciocínio de `loadMetricsCache`).
        for (const value of months) {
          if (!validation.has(value)) validation.set(value, { count: 0, maxUpdatedAt: null });
        }
      }
    }
  } catch { /* cache ilegível: trata como tudo ausente, materializa de novo — nunca falha o job */ }

  const materialized: string[] = [];
  const skipped: string[] = [];
  // Achado Codex 2 (ADR-0173): um mês por vez, do mais recente ao mais antigo, dentro do orçamento
  // compartilhado da execução. O que não coube fica em `skipped` e a próxima rodada continua (as linhas
  // já gravadas validam e são puladas). Linha só é gravada depois do mês inteiro calculado.
  for (const value of months) {
    if (cacheValido(cachedRows.get(value), validation.get(value), stamp, true)) continue;
    if (configState.configErrored) { skipped.push(value); continue; }
    const miss = await missComOrcamento(db, orgId, value, now, configState, orcamento);
    if (!('computed' in miss) || !miss.computed.costsAvailable) { skipped.push(value); continue; }
    try {
      await upsertMonth(db, orgId, value, miss.computed, stamp, now);
      materialized.push(value);
    } catch {
      skipped.push(value);
    }
  }
  return { materialized, skipped };
}

export type SerieMes = { month: string; componentes: ComponentesSerie | null; unavailable_reason: 'volume' | 'leitura' | null };

/** ADR-0193 D-8: componentes de `months` meses terminando em `month` (ascendentes), pelo cache v2 e,
 *  nos misses, ao vivo dentro do `orcamento` (compartilhado com quem já leu M/M−1): mês que não cabe
 *  vira ponto `volume`, falha de leitura vira `leitura` — nunca zero. `conhecidos`: meses que o
 *  chamador já calculou ao vivo (não relê). Miss íntegro é gravado (best-effort), como `resolveMonth`. */
export async function readMonthSeries(
  db: MetricsDb, orgId: string, month: string, now: Date, months: number,
  conhecidos: Map<string, ComponentesSerie> = new Map(), orcamento: Orcamento = { restante: LIMITE_VENDAS_POR_EXECUCAO },
): Promise<SerieMes[]> {
  const lista = janelaMeses(month, months);
  const [configState, cache] = await Promise.all([
    loadConfigState(db, orgId), loadMetricsCache(db, [orgId], month, now, months),
  ]);
  const stamp = taxConfigStamp(configState);
  const out = new Map<string, SerieMes>();
  const ponto = (value: string, componentes: ComponentesSerie | null, unavailable_reason: SerieMes['unavailable_reason']) =>
    out.set(value, { month: value, componentes, unavailable_reason });
  // Do mais recente para o mais antigo: o orçamento favorece os meses perto da competência.
  for (const value of [...lista].reverse()) {
    const conhecido = conhecidos.get(value);
    if (conhecido) { ponto(value, conhecido, null); continue; }
    const key = cacheKey(orgId, value);
    const cached = cache.cachedRows.get(key);
    const check = cache.validation.get(key);
    if (isCacheEligible(value, now) && cacheValido(cached, check, stamp, true)) { ponto(value, cached.componentes, null); continue; }
    if (configState.configErrored) { ponto(value, null, 'leitura'); continue; }
    const miss = await missComOrcamento(db, orgId, value, now, configState, orcamento);
    if (!('computed' in miss)) { ponto(value, null, miss.motivo); continue; }
    if (!miss.computed.costsAvailable) { ponto(value, null, 'leitura'); continue; }
    if (isClosed(value, now)) {
      try { await upsertMonth(db, orgId, value, miss.computed, stamp, now); } catch { /* best-effort */ }
    }
    ponto(value, miss.computed.componentes, null);
  }
  return lista.map((value) => out.get(value)!);
}

export async function readOrgMetrics(
  db: MetricsDb, orgId: string, month: string, now: Date, cache?: MetricsCache, months = 6,
): Promise<OrgMetrics> {
  if (!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('month inválido');
  if (!orgId) throw new Error('org_id inválido');

  const seriesMonths = janelaMeses(month, months);
  const isCurrent = month === currentMonth(now);
  const previousMonth = addMonths(month, -1);
  const selectedEnd = isCurrent ? now.toISOString() : startOf(addMonths(month, 1));

  const [configState, effectiveCache] = await Promise.all([
    loadConfigState(db, orgId),
    cache ?? loadMetricsCache(db, [orgId], month, now, months),
  ]);

  let selected: ResolvedMonth;
  let previous: ResolvedMonth;
  // Mapa dos 6 meses da série já resolvidos (evita recomputar `month`/`previousMonth`).
  const seriesByMonth = new Map<string, ResolvedMonth>();

  if (isCurrent) {
    // Perf FASE 3.3: mês corrente e mês anterior real são SEMPRE ao vivo — nunca lidos do cache,
    // mesmo que uma linha exista e valide (a leitura simplesmente não tenta: `isCacheEligible`
    // exclui os dois). `previousMonth` é buscado UMA vez (mês cheio) e fatiado de duas formas: para
    // `.previous` (parcial, mesmo tempo decorrido do mês corrente) e para a última posição "cheia"
    // da série — herda a estrutura do código anterior à FASE 3, só com a janela de busca reduzida a
    // estes 2 meses (os outros 4 resolvem por `resolveMonth`, abaixo).
    const salesResult = await readSalesByMonth(db, orgId, [previousMonth, month]);
    if (salesResult.error) throw new Error(salesResult.error.message);
    const sales = normalizeSales(salesResult.rows, orgId);
    const catalogResult = await db.rpc('platform_org_cost_catalog', { p_org: orgId, p_since: startOf(previousMonth) });
    const catalogRows = Array.isArray(catalogResult.data) ? catalogResult.data as Record<string, unknown>[] : null;
    const costsAvailable = !catalogResult.error && catalogRows != null;
    const maps = catalogRows == null || catalogResult.error ? undefined : montarMapasCusto(
      catalogRows.filter((row) => sameOrg(row, orgId))
        .map((row) => ({ ...row, familias: { ml_item_id: row.ml_item_id, origem: row.origem } })),
    );
    const catalogErrorMessage = catalogResult.error?.message ?? (catalogRows == null ? 'catálogo em formato inesperado' : null);

    const toResolved = (rows: Venda[]): ResolvedMonth => {
      const summary = summarize(rows, maps, configState.rates, now, costsAvailable, configState.configAvailable);
      const updated = rows.map((sale) => sale.atualizado_em).filter(Boolean).sort().at(-1) ?? null;
      return {
        gross_cents: cents(summary.bruto), orders: summary.pedidos, ticket_cents: cents(summary.ticket),
        markup: summary.markup, cost_covered_orders: summary.vendasComCusto, total_orders: summary.totalVendas,
        updated_at: updated, costsAvailable, catalogErrorMessage,
      };
    };

    selected = toResolved(rangeSales(sales, startOf(month), selectedEnd));
    const elapsed = Date.parse(selectedEnd) - Date.parse(startOf(month));
    const previousFullEnd = Date.parse(startOf(month));
    const previousEndMs = Math.min(Date.parse(startOf(previousMonth)) + elapsed, previousFullEnd);
    previous = toResolved(rangeSales(sales, startOf(previousMonth), new Date(previousEndMs).toISOString()));
    seriesByMonth.set(month, selected);
    seriesByMonth.set(previousMonth, toResolved(rangeSales(sales, startOf(previousMonth), startOf(month))));
  } else {
    // Mês exibido é um mês fechado normal: `month` e `previousMonth` passam pelo mesmo resolvedor
    // de cache/materialização que qualquer outro ponto da série (nenhum dos dois precisa de
    // fatiamento parcial fora do caso "mês corrente" acima).
    [selected, previous] = await Promise.all([
      resolveMonth(db, orgId, month, now, effectiveCache, configState),
      resolveMonth(db, orgId, previousMonth, now, effectiveCache, configState),
    ]);
    seriesByMonth.set(month, selected);
    seriesByMonth.set(previousMonth, previous);
  }

  const seriesResolved = await Promise.all(seriesMonths.map((value) =>
    seriesByMonth.get(value) ?? resolveMonth(db, orgId, value, now, effectiveCache, configState)));

  // Falha de leitura (não sabemos o custo/alíquota real) é `error`; ausência esperada e acionável
  // (organização sem confirmar a alíquota) é `warning` — a UI não pode misturar as duas na mesma
  // cor. Derivadas do mês EXIBIDO (`selected`): um cache hit não tentou ler catálogo nesta chamada,
  // logo não há o que reportar como falha — `warnings` continua sendo do leitor, nunca da tabela.
  const warnings: MetricsWarning[] = [];
  if (!selected.costsAvailable) {
    warnings.push({
      code: 'cost_catalog_read_failed', severity: 'error',
      message: `Falha ao carregar os custos: ${selected.catalogErrorMessage ?? 'catálogo em formato inesperado'}`,
    });
  }
  if (configState.configErrored) {
    warnings.push({
      code: 'tax_config_read_failed', severity: 'error',
      message: `Falha ao carregar a configuração tributária: ${configState.errorMessage}`,
    });
  } else if (!configState.configAvailable) {
    warnings.push({ code: 'tax_config_unconfirmed', severity: 'warning', message: 'Configuração tributária não confirmada' });
  }

  return {
    org_id: orgId, month, gross_cents: selected.gross_cents, orders: selected.orders,
    ticket_cents: selected.ticket_cents, markup: selected.markup,
    cost_covered_orders: selected.cost_covered_orders, total_orders: selected.total_orders,
    active_ads: null, publications: null, pending_operations: null, updated_at: selected.updated_at,
    previous: { gross_cents: previous.gross_cents, orders: previous.orders, markup: previous.markup },
    series: seriesMonths.map((value, index) => ({ month: value, gross_cents: seriesResolved[index].gross_cents, markup: seriesResolved[index].markup })),
    warnings,
  };
}

// ---------------------------------------------------------------------------------------------
// ADR-0190: núcleo exportado para a notificação gerencial (mesmos helpers de `computeMonth`).
// ---------------------------------------------------------------------------------------------
export { readPages as lerPaginas };

export interface ContextoCalculo { maps: MapasCusto | undefined; rates: Rates | null; custosOk: boolean; configOk: boolean }

/** Config tributária + catálogo de custo (`p_since = desde`). Diferente de `computeMonth`, LANÇA
 *  `ContextoIndisponivel` se qualquer leitura falhar: o gerencial nunca segue com custo/imposto
 *  parciais. Config apenas não confirmada não é falha: volta `configOk: false`. */
export async function carregarContexto(db: MetricsDb, orgId: string, desde: string): Promise<ContextoCalculo> {
  const [configState, catalogResult] = await Promise.all([
    loadConfigState(db, orgId),
    db.rpc('platform_org_cost_catalog', { p_org: orgId, p_since: desde }),
  ]);
  if (configState.configErrored) throw new ContextoIndisponivel(`config tributária: ${configState.errorMessage}`);
  if (catalogResult.error) throw new ContextoIndisponivel(`catálogo de custo: ${catalogResult.error.message}`);
  if (!Array.isArray(catalogResult.data)) throw new ContextoIndisponivel('catálogo em formato inesperado');
  return {
    maps: mapasDoCatalogo(catalogResult.data as Record<string, unknown>[], orgId),
    rates: configState.rates, custosOk: true, configOk: configState.configAvailable,
  };
}

/** Vendas com `date_closed ∈ [desde, ate)`. Conta antes (`head`) e recusa acima do teto sem paginar;
 *  a leitura também para no teto (inserções entre o count e as páginas). */
export async function lerVendasJanela(db: MetricsDb, orgId: string, j: JanelaIso): Promise<Venda[]> {
  const contagem = await (db.from('ml_vendas').select('id', { count: 'exact', head: true })
    .eq('org_id', orgId).gte('date_closed', j.desde).lt('date_closed', j.ate) as unknown as PromiseLike<
      { count: number | null; error: DbError }>);
  if (contagem.error) throw new Error(contagem.error.message);
  if ((contagem.count ?? 0) > LIMITE_VENDAS_POR_EXECUCAO) {
    throw new VolumeAcimaDoLimite(`${contagem.count} vendas na janela (teto ${LIMITE_VENDAS_POR_EXECUCAO})`);
  }
  const result = await readPages(() => db.from('ml_vendas').select(COLUNAS_VENDAS_GERENCIAL)
    .eq('org_id', orgId).gte('date_closed', j.desde).lt('date_closed', j.ate)
    .order('date_closed', { ascending: true }).order('id', { ascending: true }),
  { maxLinhas: LIMITE_VENDAS_POR_EXECUCAO });
  if (result.error) throw new Error(result.error.message);
  return normalizeSales(result.rows, orgId);
}

/** `summarize` exportado (paridade dos KPIs de período com a tela/carteira). */
export function resumirVendas(vendas: Venda[], ctx: ContextoCalculo, agora: Date): ResumoVendas {
  return summarize(vendas, ctx.maps, ctx.rates, agora, ctx.custosOk, ctx.configOk);
}

/** Todas as orders do carrinho (`pack_id`, ou a própria order sem pack), sem janela de data: um
 *  pack pode atravessar a meia-noite. */
export async function lerVendasDoCarrinho(
  db: MetricsDb, orgId: string, chave: { packId: number | null; orderId: number },
): Promise<Venda[]> {
  const result = await readPages(() => {
    const q = db.from('ml_vendas').select(COLUNAS_VENDAS_GERENCIAL).eq('org_id', orgId);
    return (chave.packId != null ? q.eq('pack_id', chave.packId) : q.eq('order_id', chave.orderId))
      .order('order_id', { ascending: true }).order('id', { ascending: true });
  }, { maxLinhas: LIMITE_VENDAS_POR_EXECUCAO });
  if (result.error) throw new Error(result.error.message);
  return normalizeSales(result.rows, orgId);
}
