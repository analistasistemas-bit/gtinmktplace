import { describe, expect, it } from 'vitest';
import { materializeMonth, materializeRecentMonths, readMonthSeries, readOrgMetrics } from '../metrics-repository.ts';

type Row = Record<string, unknown>;
type TableData = Record<string, { rows?: Row[]; error?: string }>;

/** Fake db. `platform_org_cost_catalog` entra em `tables` como se fosse uma tabela: a RPC devolve
 *  `rows` (array jsonb) ou `error`. */
function dbFor(tables: TableData) {
  const calls: Array<{ table: string; op: string; column?: string; value?: unknown }> = [];
  /** Linhas de `ml_vendas` efetivamente devolvidas em páginas (trabalho transferido). */
  const transferidas = { ml_vendas: 0 };
  return {
    calls, transferidas,
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ table: name, op: 'rpc', value: args });
      const source = tables[name] ?? {};
      if (source.error) return Promise.resolve({ data: null, error: { message: source.error } });
      return Promise.resolve({ data: source.rows ?? [], error: null });
    },
    from(table: string) {
      const filters: Array<(row: Row) => boolean> = [];
      let head = false;
      const query = {
        select(columns: string, options?: { head?: boolean }) {
          calls.push({ table, op: 'select', value: columns });
          head = !!options?.head;
          return query;
        },
        // `select('id', { count, head })` aguardado direto (contagem antes de paginar)
        then(resolve: (value: unknown) => void, reject: (reason: unknown) => void) {
          const source = tables[table] ?? {};
          if (!head) return Promise.reject(new Error('fake: await sem head')).then(resolve, reject);
          calls.push({ table, op: 'count' });
          return Promise.resolve(source.error ? { count: null, error: { message: source.error } }
            : { count: (source.rows ?? []).filter((row) => filters.every((filter) => filter(row))).length, error: null }).then(resolve, reject);
        },
        eq(column: string, value: unknown) {
          calls.push({ table, op: 'eq', column, value });
          filters.push((row) => row[column] === value);
          return query;
        },
        gte(column: string, value: unknown) {
          calls.push({ table, op: 'gte', column, value });
          filters.push((row) => String(row[column] ?? '') >= String(value));
          return query;
        },
        lt(column: string, value: unknown) {
          calls.push({ table, op: 'lt', column, value });
          filters.push((row) => String(row[column] ?? '') < String(value));
          return query;
        },
        in(column: string, values: unknown[]) {
          calls.push({ table, op: 'in', column, value: values });
          filters.push((row) => values.includes(row[column]));
          return query;
        },
        order: () => query,
        async range(from: number, to: number) {
          calls.push({ table, op: 'range', value: [from, to] });
          const source = tables[table] ?? {};
          if (source.error) return { data: null, error: { message: source.error } };
          const data = (source.rows ?? []).filter((row) => filters.every((filter) => filter(row))).slice(from, to + 1);
          if (table === 'ml_vendas') transferidas.ml_vendas += data.length;
          return { data, error: null };
        },
        // Perf FASE 3: upsert do cache (`platform_org_month_metrics`) — best-effort nos testes,
        // só registra a chamada; nenhum teste depende de reler a linha gravada.
        // Persiste (substitui por org/mês): permite testar a continuação do backfill entre execuções.
        async upsert(row: Row) {
          calls.push({ table, op: 'upsert', value: row });
          const source = tables[table] ?? (tables[table] = { rows: [] });
          source.rows = [...(source.rows ?? []).filter((r) => !(r.org_id === row.org_id && r.month === row.month)), row];
          return { error: null };
        },
      };
      return query;
    },
  };
}

function item(patch: Row = {}): Row {
  return { id: 'item', ml_item_id: 'MLB1', variation_id: 1, titulo: null, codigo: 'SKU', cor: null,
    ean: null, quantity: 1, unit_price: 100, sale_fee: 0, is_publiai: true, ...patch };
}

function sale(id: string, date: string, orgId = 'org-a', patch: Row = {}): Row {
  return { id, org_id: orgId, order_id: Number(id.replace(/\D/g, '')) || 1, pack_id: null, status: 'paid',
    status_detail: null, date_closed: date, date_created: date, comprador_nick: null, comprador_nome: null,
    comprador_id: null, uf: 'CE', cidade: null, total_amount: 100, paid_amount: 100, liquido: 80,
    sale_fee_total: 20, frete_vendedor: null, estorno: null, money_release_date: null, sacado_em: null,
    sacado_por: null, atualizado_em: date, currency: 'BRL', shipping_id: null, shipping_status: null,
    shipping_substatus: null, shipping_logistic: null, tracking_number: null, is_publiai: true,
    tem_devolucao: false, itens: [item({ venda_id: id, org_id: orgId })],
    custos: [{ org_id: orgId, venda_id: id, ml_item_id: 'MLB1', variation_id: 1, custo_unitario: 50 }], ...patch };
}

/** Linhas como a RPC `platform_org_cost_catalog` devolve: planas, com ml_item_id/origem da família. */
const catalog: Row[] = [{ id: 'v1', org_id: 'org-a', custo: 60, peso_gramas: 100, ml_variation_id: '1',
  gtin: 'EAN', codigo: 'SKU', atualizado_em: '2026-01-01', ml_item_id: 'MLB1', origem: 'nacional' }];
const config: Row[] = [{ org_id: 'org-a', aliquota_nacional_pct: 8, aliquota_importado_pct: 16,
  uf_empresa: 'CE', aliquota_interna_pct: 8, aliquotas_confirmadas_em: '2026-07-21T18:16:19Z' }];

const base = (patch: TableData = {}): TableData => ({
  platform_org_cost_catalog: { rows: catalog }, configuracoes: { rows: config }, ...patch,
});

describe('readOrgMetrics', () => {
  it('pagina mais de mil vendas e aplica org_id a todas as tabelas', async () => {
    const rows = Array.from({ length: 1001 }, (_, n) => sale(`sale-${n + 1}`, '2026-10-02T12:00:00-03:00'));
    const db = dbFor(base({ ml_vendas: { rows } }));
    const metrics = await readOrgMetrics(db, 'org-a', '2026-10', new Date('2026-10-31T00:00:00Z'));
    expect(metrics.gross_cents).toBe(10_010_000);
    expect(db.calls.filter((call) => call.op === 'eq')).toEqual(expect.arrayContaining([
      { table: 'ml_vendas', op: 'eq', column: 'org_id', value: 'org-a' },
      { table: 'configuracoes', op: 'eq', column: 'org_id', value: 'org-a' },
    ]));
    // Perf FASE 2.2: uma leitura por mês-calendário (6), em paralelo — outubro (as 1001 vendas)
    // pagina uma segunda vez, os outros cinco meses (vazios) fazem 1 `range` cada = 7 no total.
    const ranges = db.calls.filter((call) => call.table === 'ml_vendas' && call.op === 'range');
    expect(ranges).toHaveLength(7);
    // Seis meses-calendário distintos, não uma janela única — um bare count de 7 passaria também
    // com uma partição errada (ex.: 7 páginas da janela inteira, sem virar leitura por mês).
    const gtes = db.calls.filter((call) => call.table === 'ml_vendas' && call.op === 'gte').map((call) => call.value);
    expect(new Set(gtes).size).toBe(6);
  });

  it('lê ml_vendas por lista explícita de colunas, sem * e sem raw, mantendo org_id', async () => {
    const db = dbFor(base({ ml_vendas: { rows: [sale('sale-1', '2026-10-02T12:00:00-03:00')] } }));
    await readOrgMetrics(db, 'org-a', '2026-10', new Date('2026-10-15T12:00:00-03:00'));
    const columns = db.calls.find((call) => call.table === 'ml_vendas' && call.op === 'select')?.value as string;
    expect(columns).toBeTypeOf('string');
    expect(columns).not.toMatch(/\*/);
    expect(columns).not.toMatch(/\braw\b/);
    // `normalizeSales` filtra por `row.org_id === orgId`: sem org_id no select toda métrica zera.
    expect(columns.split(/[,(]/).map((part) => part.trim())).toContain('org_id');
    expect(columns).toContain('itens:ml_vendas_itens(');
    expect(columns).toContain('custos:venda_item_custo(');
  });

  // Perf FASE 2.1: lista definitiva do plano — nem um campo a mais (payload), nem um a menos
  // (`org_id`/`custos` zerariam a carteira ou o custo congelado; ver comentário de `SALES_COLUMNS`).
  it('projeta exatamente a lista mínima de colunas de ml_vendas', async () => {
    const db = dbFor(base({ ml_vendas: { rows: [sale('sale-1', '2026-10-02T12:00:00-03:00')] } }));
    await readOrgMetrics(db, 'org-a', '2026-10', new Date('2026-10-15T12:00:00-03:00'));
    const columns = db.calls.find((call) => call.table === 'ml_vendas' && call.op === 'select')?.value as string;
    expect(columns).toBe(
      'id, org_id, order_id, pack_id, status, date_closed, date_created, uf, total_amount, '
      + 'sale_fee_total, frete_vendedor, frete_fatura_cobrado, frete_fatura_cancelado, frete_devolucao, envio_com_venda, liquido, cupom_vendedor, estorno, atualizado_em, shipping_id, '
      + 'itens:ml_vendas_itens(ml_item_id, variation_id, codigo, ean, quantity, unit_price, cupom_vendedor, org_id), '
      + 'custos:venda_item_custo(ml_item_id, variation_id, custo_unitario, org_id, venda_id)',
    );
  });

  // Perf FASE 3: cache vazio (nenhuma linha em platform_org_month_metrics) → o par ao vivo
  // (mês corrente + anterior) lê o catálogo com p_since do início do mês anterior, e cada um dos
  // quatro meses mais antigos da série materializa avulso, com p_since do seu próprio início — nunca
  // mais uma janela única de 6 meses (a materialização por mês prova que a redução de escopo do
  // catálogo, feita em `computeMonth`, não depende de ver a série inteira de uma vez).
  it('lê o catálogo de custo pela RPC por mês (par ao vivo + materialização avulsa), nunca variacoes', async () => {
    const db = dbFor(base({ ml_vendas: { rows: [sale('sale-1', '2026-10-02T12:00:00-03:00')] } }));
    await readOrgMetrics(db, 'org-a', '2026-10', new Date('2026-10-15T12:00:00-03:00'));
    const catalogCalls = db.calls.filter((call) => call.op === 'rpc' && call.table === 'platform_org_cost_catalog');
    expect(new Set(catalogCalls.map((call) => (call.value as { p_since: string }).p_since))).toEqual(new Set([
      '2026-09-01T00:00:00-03:00', // par ao vivo (mês anterior real, 2026-09)
      '2026-08-01T00:00:00-03:00', '2026-07-01T00:00:00-03:00',
      '2026-06-01T00:00:00-03:00', '2026-05-01T00:00:00-03:00', // materialização avulsa
    ]));
    expect(db.calls.some((call) => call.table === 'variacoes')).toBe(false);
  });

  it('isola organização e descarta filhos incompatíveis', async () => {
    const own = sale('sale-1', '2026-10-02T12:00:00-03:00', 'org-a', {
      itens: [item({ venda_id: 'sale-1', org_id: 'org-b' })],
      custos: [{ org_id: 'org-b', venda_id: 'sale-1', ml_item_id: 'MLB1', variation_id: 1, custo_unitario: 1 }],
    });
    const db = dbFor(base({
      ml_vendas: { rows: [own, sale('sale-2', '2026-10-02T12:00:00-03:00', 'org-b')] },
      platform_org_cost_catalog: { rows: [...catalog, { ...catalog[0], id: 'v2', org_id: 'org-b' }] },
    }));
    const metrics = await readOrgMetrics(db, 'org-a', '2026-10', new Date('2026-10-15T12:00:00-03:00'));
    expect(metrics.gross_cents).toBe(10_000);
    expect(metrics.markup).toBeNull();
  });

  it('calcula seis meses e período anterior equivalente em mês corrente', async () => {
    const rows = [sale('sale-1', '2026-02-10T12:00:00-03:00'), sale('sale-2', '2026-03-10T12:00:00-03:00'),
      sale('sale-3', '2026-03-25T12:00:00-03:00')];
    const db = dbFor(base({ ml_vendas: { rows } }));
    const metrics = await readOrgMetrics(db, 'org-a', '2026-03', new Date('2026-03-15T12:00:00-03:00'));
    expect(metrics.series).toHaveLength(6);
    expect(metrics.series.at(-1)?.gross_cents).toBe(10_000);
    expect(metrics.previous?.gross_cents).toBe(10_000);
  });

  it('calcula markup com alíquota confirmada e não avisa nada', async () => {
    const db = dbFor(base({ ml_vendas: { rows: [sale('sale-1', '2026-10-02T12:00:00-03:00')] } }));
    const metrics = await readOrgMetrics(db, 'org-a', '2026-10', new Date('2026-10-15T12:00:00-03:00'));
    // R$ 100 bruto, R$ 80 líquido, custo R$ 50, imposto 8 % → markup 0,44 (ADR-0109).
    expect(metrics.markup).toBeCloseTo(0.44);
    expect(metrics.warnings).toEqual([]);
  });

  it('nunca presume alíquota: sem linha ou sem confirmação o markup some com aviso', async () => {
    const semLinha = { rows: [] as Row[] };
    const semConfirmacao = { rows: [{ ...config[0], aliquotas_confirmadas_em: null }] };
    for (const configuracoes of [semLinha, semConfirmacao]) {
      const db = dbFor(base({ ml_vendas: { rows: [sale('sale-1', '2026-10-02T12:00:00-03:00')] }, configuracoes }));
      const metrics = await readOrgMetrics(db, 'org-a', '2026-10', new Date('2026-10-15T12:00:00-03:00'));
      expect(metrics.markup).toBeNull();
      expect(metrics.warnings).toContainEqual({ code: 'tax_config_unconfirmed', severity: 'warning', message: 'Configuração tributária não confirmada' });
    }
  });

  it('retorna zeros sem vendas e indisponibiliza markup em falha de custo ou config', async () => {
    const empty = await readOrgMetrics(dbFor(base({ ml_vendas: {} })), 'org-a', '2026-10', new Date('2026-10-15T12:00:00-03:00'));
    expect(empty.gross_cents).toBe(0);
    expect(empty.orders).toBe(0);
    expect(empty.series).toHaveLength(6);
    expect(empty.warnings).toEqual([]);

    for (const failed of ['platform_org_cost_catalog', 'configuracoes']) {
      const db = dbFor(base({
        ml_vendas: { rows: [sale('sale-1', '2026-10-02T12:00:00-03:00')] },
        [failed]: { error: `sem ${failed}` },
      }));
      const metrics = await readOrgMetrics(db, 'org-a', '2026-10', new Date('2026-10-15T12:00:00-03:00'));
      expect(metrics.markup).toBeNull();
      // Falha de leitura é `error` (não ausência esperada) e nunca usa a palavra "indisponível"
      // (ADR-0158/central-cockpit: essa palavra some da central).
      expect(metrics.warnings.every((warning) => warning.severity === 'error')).toBe(true);
      expect(metrics.warnings.map((warning) => warning.message).join(' ')).not.toMatch(/indisponível/i);
    }
  });

  it('trata catálogo com payload não-array como falha de custo, não como catálogo vazio', async () => {
    const inner = dbFor(base({ ml_vendas: { rows: [sale('sale-1', '2026-10-02T12:00:00-03:00')] } }));
    const db = { from: inner.from, rpc: () => Promise.resolve({ data: null, error: null }) };
    const metrics = await readOrgMetrics(db, 'org-a', '2026-10', new Date('2026-10-15T12:00:00-03:00'));
    expect(metrics.markup).toBeNull();
    expect(metrics.warnings).toContainEqual(expect.objectContaining({ code: 'cost_catalog_read_failed', severity: 'error' }));
    expect(metrics.warnings.map((warning) => warning.message).join(' ')).toMatch(/Falha ao carregar os custos/);
  });
});

// Perf FASE 3.3: read-through de `platform_org_month_metrics`. Mês exibido 2026-06, agora em
// 2026-10-15 — fechado e diferente do mês anterior real (2026-09), então é elegível a cache.
/** Componentes v2 (ADR-0193) de uma linha do cache. */
const V2: Row = { cache_version: 2, units: 7, net_cents: 400_000, tax_cents: 40_000, cost_cents: 200_000, profit_cents: 160_000,
  covered_gross_cents: 555_500, item_gross_cents: 555_500, excluded_items: 0,
  v2_source_count: 1, v2_source_max_updated_at: '2026-06-10T12:00:00-03:00', v2_tax_config_stamp: '[8,16,"CE",8,[]]' };

describe('cache de meses fechados (FASE 3)', () => {
  // Carimbo da config padrão do módulo (nacional 8, importado 16, UF CE, interna 8) — mesmo formato
  // que `taxConfigStamp` grava (`JSON.stringify([nacional, importado, ufEmpresa, internaPct, vigencias])`).
  const stamp = '[8,16,"CE",8,[]]';
  const now = new Date('2026-10-15T12:00:00-03:00');
  const junSale = sale('sale-jun', '2026-06-10T12:00:00-03:00'); // bruto R$ 100 → 10 000 centavos ao vivo

  const cachedRow = (patch: Row = {}): Row => ({
    org_id: 'org-a', month: '2026-06-01', gross_cents: 555_500, orders: 7, ticket_cents: 79_357,
    markup: 0.5, cost_covered_orders: 7, total_orders: 7, updated_at: '2026-06-10T12:00:00-03:00',
    source_count: 1, source_max_updated_at: '2026-06-10T12:00:00-03:00', tax_config_stamp: stamp,
    ...V2, ...patch,
  });
  const validationRow = (patch: Row = {}): Row => ({
    org_id: 'org-a', month: '2026-06-01', source_count: 1, source_max_updated_at: '2026-06-10T12:00:00-03:00', ...patch,
  });

  it('reaproveita uma linha válida (count e atualizado_em batem) em vez de recalcular ao vivo', async () => {
    const db = dbFor(base({
      ml_vendas: { rows: [junSale] },
      platform_org_month_metrics: { rows: [cachedRow()] },
      platform_org_month_validation: { rows: [validationRow()] },
    }));
    const metrics = await readOrgMetrics(db, 'org-a', '2026-06', now);
    // 555 500 ≠ 10 000 (o que a única venda real de junho daria ao vivo) — prova que veio do cache.
    expect(metrics.gross_cents).toBe(555_500);
    expect(metrics.orders).toBe(7);
  });

  it('carteira (readOrgMetrics) segue servindo a linha v1 válida: só volume/markup, sem tempestade de recálculo', async () => {
    const v1: Row = { ...cachedRow() };
    for (const k of Object.keys(V2)) delete v1[k];
    const db = dbFor(base({
      ml_vendas: { rows: [junSale] },
      platform_org_month_metrics: { rows: [v1] },
      platform_org_month_validation: { rows: [validationRow()] },
    }));
    expect((await readOrgMetrics(db, 'org-a', '2026-06', now)).gross_cents).toBe(555_500);
  });

  it('série (componentes) trata v1, v2 sem assinatura e v2 sobrescrito por upsert legado como miss: recalcula e regrava v2', async () => {
    const v1: Row = { ...cachedRow() };
    for (const k of Object.keys(V2)) delete v1[k];
    // upsert legado: base atualizada para a fonte nova (count 2), assinatura v2 ficou na fonte antiga (count 1)
    const legado = cachedRow({ source_count: 2, source_max_updated_at: '2026-06-11T00:00:00-03:00' });
    const sales = [junSale, sale('sale-jun2', '2026-06-11T00:00:00-03:00', 'org-a', { custos: [] })];
    for (const [row, vendas, validacao] of [
      [v1, [junSale], validationRow()], [cachedRow({ cache_version: 1 }), [junSale], validationRow()],
      [cachedRow({ v2_source_count: null }), [junSale], validationRow()],
      [legado, sales, validationRow({ source_count: 2, source_max_updated_at: '2026-06-11T00:00:00-03:00' })],
    ] as Array<[Row, Row[], Row]>) {
      const db = dbFor(base({
        ml_vendas: { rows: vendas },
        platform_org_month_metrics: { rows: [row] },
        platform_org_month_validation: { rows: [validacao] },
      }));
      const serie = await readMonthSeries(db, 'org-a', '2026-06', now, 1);
      expect(serie[0].componentes!.gross_cents).toBe(vendas.length * 10_000);
      const upsert = db.calls.find((call) => call.op === 'upsert' && (call.value as Row).month === '2026-06-01');
      // junSale: R$ 100, líquido 80, imposto 8, custo congelado 50 → lucro 22
      expect(upsert).toMatchObject({ value: { cache_version: 2, v2_source_count: vendas.length, v2_tax_config_stamp: stamp,
        v2_source_max_updated_at: (upsert!.value as Row).source_max_updated_at, refunds_cents: null } });
      if (vendas.length === 1) {
        expect(upsert).toMatchObject({ value: { gross_cents: 10_000, profit_cents: 2_200, cost_cents: 5_000,
          covered_gross_cents: 10_000, item_gross_cents: 10_000, excluded_items: 0, units: 1, net_cents: 8_000, tax_cents: 800 } });
      }
    }
  });

  it('invalida por count diferente da validação e recalcula ao vivo', async () => {
    const db = dbFor(base({
      ml_vendas: { rows: [junSale] },
      platform_org_month_metrics: { rows: [cachedRow()] },
      platform_org_month_validation: { rows: [validationRow({ source_count: 2 })] },
    }));
    const metrics = await readOrgMetrics(db, 'org-a', '2026-06', now);
    expect(metrics.gross_cents).toBe(10_000);
  });

  it('invalida por atualizado_em mais novo na validação e recalcula ao vivo', async () => {
    const db = dbFor(base({
      ml_vendas: { rows: [junSale] },
      platform_org_month_metrics: { rows: [cachedRow()] },
      platform_org_month_validation: { rows: [validationRow({ source_max_updated_at: '2026-06-11T00:00:00-03:00' })] },
    }));
    const metrics = await readOrgMetrics(db, 'org-a', '2026-06', now);
    expect(metrics.gross_cents).toBe(10_000);
  });

  it('invalida quando a configuração tributária mudou (tax_config_stamp) e recalcula ao vivo', async () => {
    const db = dbFor(base({
      ml_vendas: { rows: [junSale] },
      platform_org_month_metrics: { rows: [cachedRow({ tax_config_stamp: '[10,16,"CE",8]' })] },
      platform_org_month_validation: { rows: [validationRow()] },
    }));
    const metrics = await readOrgMetrics(db, 'org-a', '2026-06', now);
    expect(metrics.gross_cents).toBe(10_000);
  });

  it('nunca grava o mês corrente nem o mês anterior real, mesmo sendo "fechados" no sentido do write gate', async () => {
    const db = dbFor(base({ ml_vendas: { rows: [sale('sale-1', '2026-10-05T12:00:00-03:00')] } }));
    await readOrgMetrics(db, 'org-a', '2026-10', now);
    const upserts = db.calls.filter((call) => call.op === 'upsert' && call.table === 'platform_org_month_metrics');
    const months = upserts.map((call) => (call.value as Row).month);
    expect(months).not.toContain('2026-10-01'); // mês corrente
    expect(months).not.toContain('2026-09-01'); // mês anterior real (sempre ao vivo na leitura)
  });
});

describe('materializeMonth (paridade com readOrgMetrics, FASE 3.2)', () => {
  it('produz os mesmos campos que readOrgMetrics calcula ao vivo para o mesmo mês fechado', async () => {
    const now = new Date('2026-10-15T12:00:00-03:00');
    const rows = [sale('sale-1', '2026-06-10T12:00:00-03:00'), sale('sale-2', '2026-06-20T12:00:00-03:00')];
    // Cache vazio nas duas chamadas (sem platform_org_month_metrics): readOrgMetrics cai no cálculo
    // ao vivo, e é ESSE número que precisa bater com materializeMonth — o mesmo `computeMonth` por
    // baixo dos dois é o que garante a paridade "por construção" do plano (3.2).
    const live = await readOrgMetrics(dbFor(base({ ml_vendas: { rows } })), 'org-a', '2026-06', now);
    const materialized = await materializeMonth(dbFor(base({ ml_vendas: { rows } })), 'org-a', '2026-06', now);
    expect(materialized).toMatchObject({
      org_id: 'org-a', month: '2026-06',
      gross_cents: live.gross_cents, orders: live.orders, ticket_cents: live.ticket_cents,
      markup: live.markup, cost_covered_orders: live.cost_covered_orders, total_orders: live.total_orders,
      updated_at: live.updated_at,
    });
    expect(materialized.costs_ok).toBe(true);
    expect(materialized.config_ok).toBe(true);
  });
});

// Perf FASE 3.4: job `materializar-metricas` — mesma validação do read-through, aplicada aos
// últimos 6 meses fechados (agora = 2026-10-15 → 2026-04..2026-09, incluindo o mês anterior real).
describe('materializeRecentMonths (job de pré-aquecimento, FASE 3.4)', () => {
  it('materializa o que está ausente/inválido e pula o que já está válido', async () => {
    const now = new Date('2026-10-15T12:00:00-03:00');
    const stamp = '[8,16,"CE",8,[]]';
    const db = dbFor(base({
      ml_vendas: { rows: [sale('sale-1', '2026-07-10T12:00:00-03:00')] },
      // 2026-08 já tem linha válida de um mês sem vendas — não deve materializar de novo. A RPC real
      // agrupa por venda existente: um mês de 0 vendas nunca gera linha (por isso nenhuma linha para
      // 2026-08 abaixo) — ausência de grupo com a RPC OK é "0 vendas", não "não sei" (fix aplicado).
      platform_org_month_metrics: { rows: [{
        org_id: 'org-a', month: '2026-08-01', gross_cents: 1, orders: 0, ticket_cents: 0, markup: null,
        cost_covered_orders: 0, total_orders: 0, updated_at: null, source_count: 0, source_max_updated_at: null,
        tax_config_stamp: stamp, cache_version: 2, units: 0, net_cents: 0, tax_cents: 0, cost_cents: null, profit_cents: null,
        covered_gross_cents: 0, item_gross_cents: 0, excluded_items: 0,
        v2_source_count: 0, v2_source_max_updated_at: null, v2_tax_config_stamp: stamp,
      }] },
      platform_org_month_validation: { rows: [] },
    }));
    const result = await materializeRecentMonths(db, 'org-a', now);
    expect(result.materialized).toEqual(expect.arrayContaining(['2026-09', '2026-07', '2026-06', '2026-05', '2026-04']));
    expect(result.materialized).not.toContain('2026-08');
    expect(result.skipped).toEqual([]);
    const julUpsert = db.calls.find((call) => call.op === 'upsert' && (call.value as Row).month === '2026-07-01');
    expect(julUpsert).toMatchObject({ value: { gross_cents: 10_000 } });
  });
});

describe('janela parametrizada (ADR-0193 D-8)', () => {
  const now = new Date('2026-11-02T12:00:00-03:00');

  it('materializeRecentMonths com 12 meses grava 12 linhas v2; padrão segue 6', async () => {
    const twelve = await materializeRecentMonths(dbFor(base({ ml_vendas: { rows: [] } })), 'org-a', now, 12);
    expect(twelve.materialized.sort()).toEqual(['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05',
      '2026-06', '2026-07', '2026-08', '2026-09', '2026-10']);
    expect((await materializeRecentMonths(dbFor(base({ ml_vendas: { rows: [] } })), 'org-a', now)).materialized).toHaveLength(6);
  });

  it('readOrgMetrics mantém 6 pontos por padrão', async () => {
    expect((await readOrgMetrics(dbFor(base({ ml_vendas: { rows: [] } })), 'org-a', '2026-10', now)).series).toHaveLength(6);
  });

  it('readMonthSeries: paridade ao vivo × cache e conhecidos não são relidos', async () => {
    const rows = [sale('s1', '2026-07-10T12:00:00-03:00'), sale('s2', '2026-08-10T12:00:00-03:00')];
    const live = await readMonthSeries(dbFor(base({ ml_vendas: { rows } })), 'org-a', '2026-10', now, 12);
    expect(live.map((p) => p.month)).toHaveLength(12);
    const jul = live.find((p) => p.month === '2026-07')!;
    expect(jul).toMatchObject({ unavailable_reason: null, componentes: { gross_cents: 10_000, profit_cents: 2_200, excluded_items: 0 } });
    // a linha gravada pelo miss volta igual quando servida do cache
    const db = dbFor(base({ ml_vendas: { rows } }));
    await readMonthSeries(db, 'org-a', '2026-10', now, 12);
    const julRow = db.calls.find((c) => c.op === 'upsert' && (c.value as Row).month === '2026-07-01')!.value as Row;
    const cached = await readMonthSeries(dbFor(base({
      ml_vendas: { rows: [] }, // vazio: se recalculasse, sairia zero
      platform_org_month_metrics: { rows: [{ ...julRow, org_id: 'org-a' }] },
      platform_org_month_validation: { rows: [{ org_id: 'org-a', month: '2026-07-01', source_count: julRow.source_count, source_max_updated_at: julRow.source_max_updated_at }] },
    })), 'org-a', '2026-10', now, 12);
    expect(cached.find((p) => p.month === '2026-07')!.componentes).toEqual(jul.componentes);

    const conhecido = { ...jul.componentes!, gross_cents: 1 };
    const db2 = dbFor(base({ ml_vendas: { rows } }));
    const comConhecido = await readMonthSeries(db2, 'org-a', '2026-10', now, 12, new Map([['2026-10', conhecido]]));
    expect(comConhecido.at(-1)!.componentes).toBe(conhecido);
  });

  it('readMonthSeries: mês acima do orçamento vira ponto volume, nunca zero', async () => {
    const many = Array.from({ length: 5001 }, (_, i) => sale(`s${i + 1}`, '2026-05-10T12:00:00-03:00'));
    const serie = await readMonthSeries(dbFor(base({ ml_vendas: { rows: many } })), 'org-a', '2026-10', now, 12);
    expect(serie.find((p) => p.month === '2026-05')).toEqual({ month: '2026-05', componentes: null, unavailable_reason: 'volume' });
    expect(serie.find((p) => p.month === '2026-06')!.componentes).toMatchObject({ gross_cents: 0 });
  });

  it('readMonthSeries: falha do catálogo vira ponto leitura', async () => {
    const rows = [sale('s9', '2026-09-10T12:00:00-03:00'), sale('s10', '2026-10-10T12:00:00-03:00')];
    const serie = await readMonthSeries(dbFor(base({ ml_vendas: { rows }, platform_org_cost_catalog: { error: 'boom' } })), 'org-a', '2026-10', now, 3);
    // mês sem venda não precisa de custo: fica conhecido (zero de volume, lucro indisponível)
    expect(serie.map((p) => p.unavailable_reason)).toEqual([null, 'leitura', 'leitura']);
    expect(serie[0].componentes).toMatchObject({ gross_cents: 0, orders: 0, profit_cents: null });
  });
});

describe('limite de trabalho (achados Codex 2 e 3)', () => {
  const now = new Date('2026-10-15T12:00:00-03:00');
  const doMes = (mes: string, n: number) => Array.from({ length: n }, (_, i) => sale(`s${mes}${i}`, `2026-${mes}-10T12:00:00-03:00`));

  it('backfill para no teto compartilhado e a execução seguinte continua de onde parou', async () => {
    const tables = base({ ml_vendas: { rows: [...doMes('07', 2), ...doMes('08', 2), ...doMes('09', 2)] } });
    tables.platform_org_month_validation = { rows: ['07', '08', '09'].map((m) => ({ org_id: 'org-a', month: `2026-${m}-01`,
      source_count: 2, source_max_updated_at: `2026-${m}-10T12:00:00-03:00` })) };
    const rodada = async () => {
      const db = dbFor(tables);
      const r = await materializeRecentMonths(db, 'org-a', now, 6, { restante: 3 });
      return { r, transferidas: db.transferidas.ml_vendas };
    };
    const r1 = await rodada();
    expect(r1.r.materialized).toContain('2026-09');
    expect(r1.r.skipped).toEqual(expect.arrayContaining(['2026-08', '2026-07']));
    expect(r1.transferidas).toBeLessThanOrEqual(3);
    const r2 = await rodada();
    expect(r2.r.materialized).toEqual(['2026-08']);
    const r3 = await rodada();
    expect(r3.r.materialized).toEqual(['2026-07']);
    expect((await rodada()).r).toEqual({ materialized: [], skipped: [] });
  });

  it('série: orçamento compartilhado conta antes de paginar; esgotou, os misses seguintes viram volume sem ler', async () => {
    const db = dbFor(base({ ml_vendas: { rows: [...doMes('07', 60), ...doMes('08', 60), ...doMes('09', 60)] } }));
    const orcamento = { restante: 100 };
    const serie = await readMonthSeries(db, 'org-a', '2026-09', now, 3, new Map(), orcamento);
    expect(serie.map((p) => p.unavailable_reason)).toEqual(['volume', 'volume', null]);
    expect(db.transferidas.ml_vendas).toBe(60);
    expect(orcamento.restante).toBe(40);
  });

  it('série: leitura que estoura o teto (venda chegou entre a contagem e as páginas) zera o orçamento', async () => {
    const tables = base({ ml_vendas: { rows: [...doMes('08', 3), ...doMes('09', 3)] } });
    const db = dbFor(tables);
    const from = db.from.bind(db);
    let contagens = 0;
    db.from = (table: string) => {
      const q = from(table);
      if (table !== 'ml_vendas') return q;
      const select = q.select.bind(q);
      q.select = (columns: string, options?: { head?: boolean }) => {
        const r = select(columns, options);
        if (options?.head) contagens++;
        else if (contagens === 1) (tables.ml_vendas.rows as Row[]).push(...doMes('09', 5));
        return r;
      };
      return q;
    };
    const orcamento = { restante: 6 };
    const serie = await readMonthSeries(db, 'org-a', '2026-09', now, 2, new Map(), orcamento);
    expect(serie.map((p) => p.unavailable_reason)).toEqual(['volume', 'volume']);
    expect(orcamento.restante).toBe(0);
  });
});
