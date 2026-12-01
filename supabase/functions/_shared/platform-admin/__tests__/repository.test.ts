import { describe, expect, it } from 'vitest';
import { createPlatformAdminRepository } from '../repository.ts';

type Row = Record<string, unknown>;
type Tables = Record<string, { rows?: Row[]; error?: string }>;

function fakeDb(tables: Tables, previews: Record<string, Row | Error> = {}) {
  const calls: Array<{ table: string; op: string; column?: string; value?: unknown }> = [];
  return {
    calls,
    async rpc(name: string, args: Record<string, unknown>) {
      if (name !== 'platform_billing_preview') return { data: {}, error: null };
      const value = previews[String(args.p_org)];
      return value instanceof Error ? { data: null, error: { message: value.message } } : { data: value, error: null };
    },
    from(table: string) {
      const filters: Array<(row: Row) => boolean> = [];
      const orders: Array<{ column: string; ascending: boolean }> = [];
      let countRequested = false;
      let head = false;
      const execute = (from = 0, to = Number.MAX_SAFE_INTEGER) => {
        const source = tables[table] ?? {};
        if (source.error) return { data: null, error: { message: source.error }, count: null };
        let rows = (source.rows ?? []).filter((row) => filters.every((filter) => filter(row)));
        for (const order of [...orders].reverse()) rows = [...rows].sort((a, b) => {
          const left = String(a[order.column] ?? ''); const right = String(b[order.column] ?? '');
          return (left < right ? -1 : left > right ? 1 : 0) * (order.ascending ? 1 : -1);
        });
        return { data: head ? null : rows.slice(from, to + 1), error: null, count: countRequested ? rows.length : null };
      };
      const query = {
        select(_columns?: string, options?: { count?: string; head?: boolean }) { countRequested = options?.count === 'exact'; head = options?.head === true; return query; },
        eq(column: string, value: unknown) { calls.push({ table, op: 'eq', column, value }); filters.push((row) => row[column] === value); return query; },
        is(column: string, value: null) { filters.push((row) => (row[column] ?? null) === value); return query; },
        gte(column: string, value: unknown) { filters.push((row) => String(row[column] ?? '') >= String(value)); return query; },
        gt(column: string, value: unknown) { calls.push({ table, op: 'gt', column, value }); filters.push((row) => String(row[column] ?? '') > String(value)); return query; },
        lt(column: string, value: unknown) { filters.push((row) => String(row[column] ?? '') < String(value)); return query; },
        in(column: string, values: unknown[]) { calls.push({ table, op: 'in', column, value: values }); filters.push((row) => values.includes(row[column])); return query; },
        like(column: string, pattern: string) { const prefix = pattern.endsWith('%') ? pattern.slice(0, -1) : pattern; filters.push((row) => String(row[column] ?? '').startsWith(prefix)); return query; },
        order(column: string, options?: { ascending?: boolean }) { orders.push({ column, ascending: options?.ascending !== false }); return query; },
        async range(from: number, to: number) { calls.push({ table, op: 'range', value: [from, to] }); return execute(from, to); },
        async limit(size: number) { return execute(0, size - 1); },
        async maybeSingle() { const result = execute(0, 0); return { ...result, data: Array.isArray(result.data) ? result.data[0] ?? null : null }; },
        async single() { const result = execute(0, 0); return { ...result, data: Array.isArray(result.data) ? result.data[0] ?? null : null }; },
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) { return Promise.resolve(execute()).then(resolve, reject); },
      };
      return query;
    },
  };
}

function sale(id: string, orgId: string, amount: number, date = '2026-08-05T12:00:00-03:00'): Row {
  return { id, org_id: orgId, order_id: Number(id.replace(/\D/g, '')) || 1, status: 'paid', date_closed: date,
    date_created: date, total_amount: amount, paid_amount: amount, liquido: amount, sale_fee_total: 0, atualizado_em: date,
    currency: 'BRL', is_publiai: true, tem_devolucao: false, itens: [], custos: [] };
}

const preview = (total: number, blockers: Row[] = [], terms: Row | null = { modality: 2 }): Row => ({ total_cents: total, sonar_units: 2, blockers, terms });

describe('createPlatformAdminRepository', () => {
  it('statements filtra pela competência quando informada (mês fora da 1ª página)', async () => {
    const rows = Array.from({ length: 21 }, (_, i) => ({ id: `st-${i}`, org_id: 'org-a', month: `2025-${String((i % 12) + 1).padStart(2, '0')}-01`.replace('2025', String(2025 + Math.floor(i / 12))), snapshot: { month: 'x' }, closed_at: 'c', closed_by: 'a' }));
    const db = fakeDb({ platform_billing_statements: { rows } });
    const repository = createPlatformAdminRepository(db as never);
    const filtrado = await repository.statements('actor', 'org-a', 1, 20, '2025-01');
    expect(filtrado.total).toBe(1);
    expect(filtrado.rows[0].id).toBe('st-0');
    expect(db.calls).toContainEqual({ table: 'platform_billing_statements', op: 'eq', column: 'month', value: '2025-01-01' });
    expect((await repository.statements('actor', 'org-a', 1, 20)).total).toBe(21);
  });

  it('assinatura do aviso de fechamento grava só o próprio perfil e preserva as outras categorias', async () => {
    const perfis: Row[] = [{ id: 'eu', telegram_chat_id: null, telegram_categorias: ['vendas'] }, { id: 'outro', telegram_chat_id: '9', telegram_categorias: [] }];
    const db = {
      from: () => {
        let alvo = ''; let patch: Row | null = null;
        // deno-lint-ignore no-explicit-any
        const q: any = {
          select: () => q,
          update: (v: Row) => { patch = v; return q; },
          eq: (_c: string, v: string) => { alvo = v; if (patch) Object.assign(perfis.find((p) => p.id === alvo)!, patch); return patch ? Promise.resolve({ error: null }) : q; },
          maybeSingle: async () => ({ data: perfis.find((p) => p.id === alvo) ?? null, error: null }),
        };
        return q;
      },
    };
    const repo = createPlatformAdminRepository(db as never, () => new Date('2026-11-02T00:00:00Z'));
    expect(await repo.noticeSubscription('eu')).toEqual({ chat_id: null, ativo: false });
    await repo.saveNoticeSubscription('eu', { chatId: '123', ativo: true });
    expect(perfis[0]).toMatchObject({ telegram_chat_id: '123', telegram_categorias: ['vendas', 'fechamento_mensal'] });
    expect(await repo.noticeSubscription('eu')).toEqual({ chat_id: '123', ativo: true });
    await repo.saveNoticeSubscription('eu', { chatId: '123', ativo: false });
    expect(perfis[0].telegram_categorias).toEqual(['vendas']);
    expect(perfis[1]).toEqual({ id: 'outro', telegram_chat_id: '9', telegram_categorias: [] });
  });

  it('lê a linha única dos dados de recebimento e devolve null sem cadastro', async () => {
    const vazio = createPlatformAdminRepository(fakeDb({ platform_payment_profile: { rows: [] } }) as never);
    expect(await vazio.paymentProfile('actor')).toBeNull();
    const db = fakeDb({ platform_payment_profile: { rows: [{ id: true, beneficiary_name: 'X', pix_key: 'k' }] } });
    expect(await createPlatformAdminRepository(db as never).paymentProfile('actor')).toMatchObject({ beneficiary_name: 'X' });
    expect(db.calls).toContainEqual({ table: 'platform_payment_profile', op: 'eq', column: 'id', value: true });
  });

  it('totals the whole wallet before paginating and leaves organizations without terms out of the forecast', async () => {
    const organizations = [
      { id: 'org-a', nome: 'Alpha', slug: 'alpha', is_test: false, arquivada_em: null },
      { id: 'org-b', nome: 'Beta', slug: 'beta', is_test: false, arquivada_em: null },
    ];
    const db = fakeDb(
      { organizations: { rows: organizations }, ml_vendas: { rows: [sale('sale-1', 'org-a', 100), sale('sale-2', 'org-b', 300)] }, variacoes: {}, configuracoes: {}, platform_sonar_searches: {} },
      { 'org-a': { ...preview(10), image_units: 3, image_cents: 150 }, 'org-b': preview(0, [{ code: 'commercial_terms_required' }], null) },
    );
    const repository = createPlatformAdminRepository(db as never, () => new Date('2026-09-06T12:00:00Z'));
    const wallet = await repository.wallet('actor', { month: '2026-08', page: 1, page_size: 1, sort: 'gross_desc' });
    // Perf FASE 2.4: com 2 organizações (≤ 200), a carteira devolve todas as linhas mesmo com
    // page_size: 1 — o corte de página só se aplica acima do limiar (teste dedicado abaixo).
    expect(wallet).toMatchObject({
      total: 2, page: 1, page_size: 1,
      rows: [{ id: 'org-b', metrics: { gross_cents: 30_000 } }, { id: 'org-a', metrics: { gross_cents: 10_000 } }],
    });
    // Pendência é bloqueio da prévia (ADR-0158 §2): sem contrato → 1; consumo é contável sem contrato.
    expect(wallet.rows[0]).toMatchObject({ modality: null, forecast_cents: null, billable_units: 2, pending_count: 1 });
    // Imagens IA (Task 16): quantidade e valor da prévia; prévia antiga sem os campos → null.
    expect(wallet.rows[1]).toMatchObject({ image_units: 3, image_cents: 150 });
    expect(wallet.rows[0]).toMatchObject({ image_units: null, image_cents: null });
    expect(wallet.totals).toEqual({
      gross_cents: 40_000, forecast_cents: 10, orgs_without_terms: 1, orgs_future_terms: 0, org_count: 2,
      pending_count: 1, orders: 2, previous_gross_cents: 0, previous_available: true, warnings: [],
    });
    // A contagem de buscas Sonar em voo deixou de ser pendência. O `toContainEqual` positivo prova
    // que a forma registrada em `calls` é essa — sem ele, o negativo passaria de graça.
    expect(db.calls).toContainEqual({ table: 'platform_sonar_searches', op: 'eq', column: 'origin', value: 'daludi' });
    expect(db.calls).not.toContainEqual({ table: 'platform_sonar_searches', op: 'eq', column: 'state', value: 'pending' });
  });

  // ADR-0155: contrato cadastrado hoje pode valer só do mês seguinte. A carteira precisa separar
  // "não existe condição" de "a condição começa depois do mês exibido" — o backend é quem carrega
  // essa informação (o frontend não tem como saber).
  it('distinguishes no terms, future terms, and current terms for the displayed month', async () => {
    const organizations = [
      { id: 'org-sem', nome: 'SemNada', slug: 'sem-nada', is_test: false, arquivada_em: null },
      { id: 'org-futuro', nome: 'Futuro', slug: 'futuro', is_test: false, arquivada_em: null },
      { id: 'org-vigente', nome: 'Vigente', slug: 'vigente', is_test: false, arquivada_em: null },
    ];
    const terms = [
      // Duas vigências futuras: vale a MENOR (a que começa antes).
      { org_id: 'org-futuro', starts_on: '2026-11-01' },
      { org_id: 'org-futuro', starts_on: '2026-10-01' },
      // Vigente no mês exibido não é "próxima vigência", e a de 2026-12 não pode vazar por cima dela.
      { org_id: 'org-vigente', starts_on: '2026-09-01' },
      { org_id: 'org-vigente', starts_on: '2026-12-01' },
    ];
    const db = fakeDb(
      { organizations: { rows: organizations }, platform_commercial_terms: { rows: terms }, ml_vendas: {}, variacoes: {}, configuracoes: {}, platform_sonar_searches: {} },
      {
        'org-sem': preview(0, [{ code: 'commercial_terms_required' }], null),
        'org-futuro': preview(0, [{ code: 'commercial_terms_required' }], null),
        'org-vigente': preview(500),
      },
    );
    const wallet = await createPlatformAdminRepository(db as never).wallet('actor', { month: '2026-09', page: 1, page_size: 10, sort: 'slug' });
    const bySlug = new Map(wallet.rows.map((row) => [row.slug, row]));
    expect(bySlug.get('sem-nada')).toMatchObject({ modality: null, next_terms_starts_on: null });
    expect(bySlug.get('futuro')).toMatchObject({ modality: null, next_terms_starts_on: '2026-10-01' });
    expect(bySlug.get('vigente')).toMatchObject({ modality: 2, next_terms_starts_on: null });
    expect(wallet.totals).toMatchObject({ orgs_without_terms: 2, orgs_future_terms: 1 });
    // Orçamento do ADR-0158 §3: a carteira lê as condições UMA vez para todas as organizações.
    expect(db.calls.filter((call) => call.table === 'platform_commercial_terms' && call.op === 'gt')).toEqual([
      { table: 'platform_commercial_terms', op: 'gt', column: 'starts_on', value: '2026-09-01' },
    ]);
  });

  it('never claims a future term when the preview failed', async () => {
    const db = fakeDb(
      { organizations: { rows: [{ id: 'org-futuro', nome: 'Futuro', slug: 'futuro', is_test: false, arquivada_em: null }] },
        platform_commercial_terms: { rows: [{ org_id: 'org-futuro', starts_on: '2026-10-01' }] },
        ml_vendas: {}, variacoes: {}, configuracoes: {}, platform_sonar_searches: {} },
      { 'org-futuro': new Error('preview unavailable') },
    );
    const wallet = await createPlatformAdminRepository(db as never).wallet('actor', { month: '2026-09', page: 1, page_size: 10, sort: 'name' });
    expect(wallet.rows[0]).toMatchObject({ pending_count: null, next_terms_starts_on: null });
  });

  it('preview soma as vendas canceladas do mês da org (fora da receita bruta), sem mexer na revisão', async () => {
    const vendas = [
      { org_id: 'org-a', status: 'cancelled', total_amount: 24.22, date_closed: '2026-08-10T12:00:00Z' },
      { org_id: 'org-a', status: 'cancelled', total_amount: '59.9', date_closed: '2026-08-20T12:00:00Z' },
      { org_id: 'org-a', status: 'paid', total_amount: 100, date_closed: '2026-08-11T12:00:00Z' },
      { org_id: 'org-a', status: 'cancelled', total_amount: 10, date_closed: '2026-09-02T12:00:00Z' },
      { org_id: 'org-b', status: 'cancelled', total_amount: 10, date_closed: '2026-08-15T12:00:00Z' },
    ];
    const db = fakeDb({ ml_vendas: { rows: vendas } }, { 'org-a': preview(10) });
    const result = await createPlatformAdminRepository(db as never).preview('actor', 'org-a', '2026-08');
    expect(result.cancelled).toEqual({ count: 2, gross_cents: 8_412 });
    expect(result.revision).toBe(preview(10).revision);
  });

  it('loads and enriches one organization by id (sem métricas: o detalhe não usa)', async () => {
    const organizations = [{ id: 'org-a', nome: 'Alpha', slug: 'alpha', is_test: false, arquivada_em: null }];
    const db = fakeDb({ organizations: { rows: organizations }, ml_vendas: { rows: [sale('sale-1', 'org-a', 100)] }, variacoes: {}, configuracoes: {}, platform_sonar_searches: {} }, { 'org-a': preview(10) });
    const repository = createPlatformAdminRepository(db as never, () => new Date('2026-09-06T12:00:00Z'));
    await expect(repository.organization('actor', 'org-a', '2026-08')).resolves.toMatchObject({
      id: 'org-a',
      metrics: null,
      forecast_cents: 10,
      next_terms_starts_on: null,
    });
    await expect(repository.organization('actor', 'missing', '2026-08')).resolves.toBeNull();

    // Mesma distinção na tela de detalhe: sem vigente no mês, mas com contrato para outubro.
    const comFuturo = fakeDb(
      { organizations: { rows: organizations }, platform_commercial_terms: { rows: [{ org_id: 'org-a', starts_on: '2026-10-01' }] },
        ml_vendas: {}, variacoes: {}, configuracoes: {}, platform_sonar_searches: {} },
      { 'org-a': preview(0, [{ code: 'commercial_terms_required' }], null) },
    );
    await expect(createPlatformAdminRepository(comFuturo as never).organization('actor', 'org-a', '2026-09'))
      .resolves.toMatchObject({ modality: null, next_terms_starts_on: '2026-10-01' });
  });

  it('keeps metric and preview failures unknown and warns instead of emitting silent zeroes', async () => {
    const organizations = [{ id: 'org-a', nome: 'Alpha', slug: 'alpha', is_test: false, arquivada_em: null }];
    const db = fakeDb({ organizations: { rows: organizations }, ml_vendas: { error: 'metrics unavailable' }, platform_sonar_searches: {} }, { 'org-a': new Error('preview unavailable') });
    const repository = createPlatformAdminRepository(db as never);
    const wallet = await repository.wallet('actor', { month: '2026-08', page: 1, page_size: 20, sort: 'name' });
    expect(wallet.totals).toMatchObject({
      gross_cents: null, orders: null, pending_count: null, forecast_cents: 0,
      warnings: ['Métricas indisponíveis para parte da carteira', 'Prévia indisponível para parte da carteira'],
    });

    const blocked = fakeDb({ organizations: { rows: organizations }, ml_vendas: {}, variacoes: {}, configuracoes: {}, platform_sonar_searches: {} }, { 'org-a': preview(999, [{ code: 'refund_reconciliation_required' }]) });
    const blockedWallet = await createPlatformAdminRepository(blocked as never).wallet('actor', { month: '2026-08', page: 1, page_size: 20, sort: 'name' });
    // Com contrato mas bloqueada: fica fora da previsão e conta 1 pendência.
    expect(blockedWallet.rows[0]).toMatchObject({ forecast_cents: null, pending_count: 1, modality: 2 });
    expect(blockedWallet.totals).toMatchObject({ forecast_cents: 0, orgs_without_terms: 0, pending_count: 1 });
  });

  // ADR-0175: org arquivada some da carteira e dos totais; o detalhe continua acessível.
  describe('organizações arquivadas (ADR-0175)', () => {
    const base = [
      { id: 'org-a', nome: 'Alpha', slug: 'alpha', is_test: false, arquivada_em: null },
      { id: 'org-x', nome: 'Arquivada', slug: 'arquivada', is_test: false, arquivada_em: '2026-10-01T00:00:00Z' },
    ];
    const tables = (extra: Tables = {}) => ({ organizations: { rows: base }, ml_vendas: { rows: [sale('sale-1', 'org-a', 100), sale('sale-2', 'org-x', 300)] }, variacoes: {}, configuracoes: {}, platform_sonar_searches: {}, ...extra });
    const previews = { 'org-a': preview(10), 'org-x': preview(50) };
    const input = { month: '2026-08', page: 1, page_size: 20, sort: 'name' };
    const now = () => new Date('2026-09-06T12:00:00Z');

    it('wallet sem flag não devolve a arquivada nem a conta nos totais', async () => {
      const wallet = await createPlatformAdminRepository(fakeDb(tables(), previews) as never, now).wallet('actor', input);
      expect(wallet.rows.map((r) => r.id)).toEqual(['org-a']);
      expect(wallet.totals).toMatchObject({ org_count: 1, gross_cents: 10_000, forecast_cents: 10, orders: 1 });
    });

    it('include_archived devolve a linha com arquivada_em, mas os totais seguem só das ativas', async () => {
      const wallet = await createPlatformAdminRepository(fakeDb(tables(), previews) as never, now).wallet('actor', { ...input, include_archived: true });
      expect(wallet.rows.map((r) => r.id)).toEqual(['org-a', 'org-x']);
      expect(wallet.rows[1].arquivada_em).toBe('2026-10-01T00:00:00Z');
      expect(wallet.totals).toMatchObject({ org_count: 1, gross_cents: 10_000, forecast_cents: 10, orders: 1 });
    });

    it('arquivada com leitura falhando não deixa total null nem gera warning', async () => {
      const db = fakeDb(tables(), { 'org-a': preview(10), 'org-x': new Error('preview unavailable') });
      const wallet = await createPlatformAdminRepository(db as never, now).wallet('actor', { ...input, include_archived: true });
      expect(wallet.totals).toMatchObject({ gross_cents: 10_000, pending_count: 0 });
      expect(wallet.totals.warnings).toEqual([]);
    });

    it('organization(orgId) devolve a org arquivada', async () => {
      const org = await createPlatformAdminRepository(fakeDb(tables(), previews) as never, now).organization('actor', 'org-x', '2026-08');
      expect(org).toMatchObject({ id: 'org-x', arquivada_em: '2026-10-01T00:00:00Z' });
    });
  });

  // Perf FASE 2.4: "devolver tudo" só vale até 200 organizações — acima disso o comportamento de
  // sempre (corte de página no servidor) tem que continuar intacto.
  it('keeps server-side pagination once the wallet has more than 200 organizations', async () => {
    const organizations = Array.from({ length: 201 }, (_, n) => {
      const label = String(n).padStart(3, '0');
      return { id: `org-${label}`, nome: `Org ${label}`, slug: `org-${label}`, is_test: false, arquivada_em: null };
    });
    const db = fakeDb({ organizations: { rows: organizations }, ml_vendas: {}, variacoes: {}, configuracoes: {}, platform_sonar_searches: {} });
    const wallet = await createPlatformAdminRepository(db as never).wallet('actor', { month: '2026-08', page: 2, page_size: 50, sort: 'name' });
    expect(wallet.total).toBe(201);
    expect(wallet.rows).toHaveLength(50);
    expect(wallet.rows[0]).toMatchObject({ id: 'org-050' });
    expect(wallet.rows.at(-1)).toMatchObject({ id: 'org-099' });
  });

  // ADR-0193 D-12: a variação do hero sai dos totais (mesmo universo, antes de paginar), nunca das linhas.
  describe('carteira: anterior agregado e estado do fechamento', () => {
    const now = () => new Date('2026-09-06T12:00:00Z');
    const JUL = '2026-07-10T12:00:00-03:00';
    const org = (n: number, extra: Row = {}) => {
      const label = String(n).padStart(3, '0');
      return { id: `org-${label}`, nome: `Org ${label}`, slug: `org-${label}`, is_test: false, arquivada_em: null, ...extra };
    };
    // Primeiras 10 orgs caem (jul 200 → ago 100); a 11ª dispara (jul 100 → ago 2000): página 1 cai, carteira sobe.
    const vendasOpostas = (orgs: Row[]) => orgs.flatMap((o, i) => {
      const sobe = i === orgs.length - 1;
      return [sale(`s${i}a`, String(o.id), sobe ? 2000 : 100), sale(`s${i}j`, String(o.id), sobe ? 100 : 200, JUL)];
    });
    const tabelas = (orgs: Row[], extra: Tables = {}) => ({ organizations: { rows: orgs }, ml_vendas: { rows: vendasOpostas(orgs) }, variacoes: {}, configuracoes: {}, platform_sonar_searches: {}, ...extra });

    it('11 orgs: anterior agregado é global e não muda com a página', async () => {
      const orgs = Array.from({ length: 11 }, (_, n) => org(n));
      const repo = createPlatformAdminRepository(fakeDb(tabelas(orgs)) as never, now);
      const p1 = await repo.wallet('actor', { month: '2026-08', page: 1, page_size: 10, sort: 'name' });
      const p2 = await repo.wallet('actor', { month: '2026-08', page: 2, page_size: 10, sort: 'gross_desc' });
      expect(p1.totals).toMatchObject({ gross_cents: 10 * 10_000 + 200_000, previous_gross_cents: 10 * 20_000 + 10_000, previous_available: true });
      expect(p2.totals).toEqual(p1.totals);
    });

    it('>200 orgs paginado no servidor: totais iguais em páginas com tendências opostas', async () => {
      const orgs = Array.from({ length: 201 }, (_, n) => org(n));
      const repo = createPlatformAdminRepository(fakeDb(tabelas(orgs)) as never, now);
      const p1 = await repo.wallet('actor', { month: '2026-08', page: 1, page_size: 50, sort: 'name' });
      const p5 = await repo.wallet('actor', { month: '2026-08', page: 5, page_size: 50, sort: 'name' });
      expect(p1.rows).toHaveLength(50);
      expect(p5.rows.map((r) => r.id)).toEqual(['org-200']);
      expect(p1.totals).toMatchObject({ gross_cents: 200 * 10_000 + 200_000, previous_gross_cents: 200 * 20_000 + 10_000, previous_available: true });
      expect(p5.totals).toEqual(p1.totals);
    });

    it('anterior zero é zero real (sem percentual no front), não indisponível', async () => {
      const db = fakeDb({ organizations: { rows: [org(1)] }, ml_vendas: { rows: [sale('s1', 'org-001', 100)] }, variacoes: {}, configuracoes: {}, platform_sonar_searches: {} });
      const wallet = await createPlatformAdminRepository(db as never, now).wallet('actor', { month: '2026-08', page: 1, page_size: 20, sort: 'name' });
      expect(wallet.totals).toMatchObject({ gross_cents: 10_000, previous_gross_cents: 0, previous_available: true });
    });

    it('métrica ausente torna o anterior indisponível, nunca zero', async () => {
      const db = fakeDb({ organizations: { rows: [org(1)] }, ml_vendas: { error: 'metrics unavailable' }, platform_sonar_searches: {} });
      const wallet = await createPlatformAdminRepository(db as never, now).wallet('actor', { month: '2026-08', page: 1, page_size: 20, sort: 'name' });
      expect(wallet.totals).toMatchObject({ previous_gross_cents: null, previous_available: false });
    });

    it('arquivada fica fora do anterior agregado', async () => {
      const orgs = [org(1), org(2, { arquivada_em: '2026-10-01T00:00:00Z' })];
      const db = fakeDb({ ...tabelas(orgs), ml_vendas: { rows: [sale('a', 'org-001', 100), sale('b', 'org-001', 50, JUL), sale('c', 'org-002', 999, JUL)] } });
      const wallet = await createPlatformAdminRepository(db as never, now).wallet('actor', { month: '2026-08', page: 1, page_size: 20, sort: 'name', include_archived: true });
      expect(wallet.totals).toMatchObject({ gross_cents: 10_000, previous_gross_cents: 5_000, previous_available: true });
    });

    it('estado do fechamento por org (fechada/aberta/sem condição/desconhecido) em UMA consulta filtrada por org_id', async () => {
      const orgs = [org(1), org(2), org(3), org(4)];
      const statements = [
        { id: 'st-1', org_id: 'org-001', month: '2026-08-01', closed_at: '2026-09-02T10:00:00Z', total_cents: 4321 },
        { id: 'st-old', org_id: 'org-002', month: '2026-07-01', closed_at: '2026-08-02T10:00:00Z', total_cents: 1 },
        { id: 'st-outra', org_id: 'org-fora', month: '2026-08-01', closed_at: '2026-09-02T10:00:00Z', total_cents: 9 },
      ];
      const db = fakeDb({ ...tabelas(orgs), platform_billing_statements: { rows: statements } }, {
        'org-001': preview(10), 'org-002': preview(10), 'org-003': preview(0, [{ code: 'commercial_terms_required' }], null), 'org-004': new Error('preview unavailable'),
      });
      const wallet = await createPlatformAdminRepository(db as never, now).wallet('actor', { month: '2026-08', page: 1, page_size: 20, sort: 'name' });
      const byId = new Map(wallet.rows.map((r) => [r.id, r]));
      expect(byId.get('org-001')!.statement).toEqual({ status: 'closed', id: 'st-1', closed_at: '2026-09-02T10:00:00Z', total_cents: 4321 });
      expect(byId.get('org-002')!.statement).toEqual({ status: 'open' });
      expect(byId.get('org-003')!.statement).toBeNull();
      expect(byId.get('org-004')).not.toHaveProperty('statement');
      const inCalls = db.calls.filter((c) => c.table === 'platform_billing_statements' && c.op === 'in');
      expect(inCalls).toEqual([{ table: 'platform_billing_statements', op: 'in', column: 'org_id', value: ['org-001', 'org-002', 'org-003', 'org-004'] }]);
      expect(db.calls).toContainEqual({ table: 'platform_billing_statements', op: 'eq', column: 'month', value: '2026-08-01' });
    });

    it('falha ao ler os fechamentos deixa o estado desconhecido e avisa', async () => {
      const db = fakeDb({ ...tabelas([org(1)]), platform_billing_statements: { error: 'boom' } }, { 'org-001': preview(10) });
      const wallet = await createPlatformAdminRepository(db as never, now).wallet('actor', { month: '2026-08', page: 1, page_size: 20, sort: 'name' });
      expect(wallet.rows[0]).not.toHaveProperty('statement');
      expect(wallet.totals.warnings).toContain('Fechamento indisponível para parte da carteira');
    });
  });

  it('maps delivery amounts by search_id and counts month-wide Daludi, failures, and reopen intents', async () => {
    const searches = [
      { id: 'search-client', org_id: 'org-a', actor_id: 'actor', created_at: '2026-08-04T12:00:00-03:00', normalized_query: 'cliente', query_type: 'termo', origin: 'cliente', state: 'completed', result_id: 'shared', intent_key: 'normal' },
      { id: 'search-daludi', org_id: 'org-a', actor_id: 'actor', created_at: '2026-08-03T12:00:00-03:00', normalized_query: 'daludi', query_type: 'ean', origin: 'daludi', state: 'completed', result_id: 'shared', intent_key: 'normal-2' },
      { id: 'search-failed', org_id: 'org-a', actor_id: 'actor', created_at: '2026-08-02T12:00:00-03:00', normalized_query: 'falha', query_type: 'termo', origin: 'cliente', state: 'failed', result_id: null, intent_key: 'normal-3' },
      { id: 'search-reopen', org_id: 'org-a', actor_id: 'actor', created_at: '2026-08-01T12:00:00-03:00', normalized_query: 'reopen', query_type: 'termo', origin: 'cliente', state: 'completed', result_id: 'other', intent_key: 'reopen:00000000-0000-0000-0000-000000000001' },
    ];
    const deliveries = [
      { id: 'delivery-client', org_id: 'org-a', search_id: 'search-client', result_id: 'other', month: '2026-08-01', units: 1, total_cents: 120, reason: 'completed' },
      { id: 'delivery-reopen', org_id: 'org-a', search_id: 'search-reopen', result_id: 'shared', month: '2026-08-01', units: 1, total_cents: 120, reason: 'completed' },
    ];
    const db = fakeDb({ platform_sonar_searches: { rows: searches }, platform_sonar_deliveries: { rows: deliveries }, platform_sonar_events: {} });
    const usage = await createPlatformAdminRepository(db as never).pulseUsage('actor', 'org-a', '2026-08', 1, 2);
    expect(usage.rows).toEqual([
      expect.objectContaining({ id: 'search-client', units: 1, total_cents: 120 }),
      expect.objectContaining({ id: 'search-daludi', exempt_reason: 'daludi', units: 0, total_cents: 0 }),
    ]);
    expect(usage).toMatchObject({ total: 4, client_units: 2, client_cents: 240, daludi_searches: 1, failures: 1, reopens: 1 });
  });

  it('extensaoUsage: soma o mês por tipo e por pessoa, conta vínculos e lista os erros (ADR-0189, Task 25)', async () => {
    const db = fakeDb({
      extensao_uso_diario: { rows: [
        { org_id: 'org-a', user_id: 'u1', dia: '2026-10-21', tipo_pagina: 'anuncio', analises: 5 },
        { org_id: 'org-a', user_id: 'u1', dia: '2026-10-22', tipo_pagina: 'catalogo', analises: 2 },
        { org_id: 'org-a', user_id: 'u2', dia: '2026-10-22', tipo_pagina: 'anuncio', analises: 1 },
        { org_id: 'org-a', user_id: 'u2', dia: '2026-09-30', tipo_pagina: 'anuncio', analises: 9 },
        { org_id: 'org-b', user_id: 'u9', dia: '2026-10-22', tipo_pagina: 'anuncio', analises: 50 },
        { org_id: 'org-b', user_id: 'u9', dia: '2026-08-01', tipo_pagina: 'anuncio', analises: 1 },
      ] },
      extensao_erros_leitura: { rows: [
        { org_id: 'org-a', dia: '2026-10-21', tipo_pagina: 'anuncio', versao_extensao: '0.1.0', motivo: 'campo_ausente:preco', ocorrencias: 2, ultimo_ml_item_id: 'MLB1' },
        { org_id: 'org-a', dia: '2026-10-22', tipo_pagina: 'catalogo', versao_extensao: '0.1.0', motivo: 'estado_nao_encontrado', ocorrencias: 1, ultimo_ml_item_id: null },
        { org_id: 'org-b', dia: '2026-10-22', tipo_pagina: 'anuncio', versao_extensao: '0.1.0', motivo: 'campo_ausente:preco', ocorrencias: 40, ultimo_ml_item_id: 'MLB-OUTRA-ORG' },
        { org_id: 'org-a', dia: '2026-09-30', tipo_pagina: 'anuncio', versao_extensao: '0.1.0', motivo: 'campo_ausente:preco', ocorrencias: 7, ultimo_ml_item_id: 'MLB-MES-ANTERIOR' },
      ] },
      extensao_vinculos: { rows: [{ id: 'v1', org_id: 'org-a' }, { id: 'v2', org_id: 'org-a' }, { id: 'v3', org_id: 'org-b' }] },
      profiles: { rows: [{ id: 'u1', nome: 'Diego' }] },
    });
    const r = await createPlatformAdminRepository(db as never).extensaoUsage('actor', 'org-a', '2026-10');
    expect(r).toMatchObject({ analises: 8, por_tipo: { anuncio: 6, busca: 0, catalogo: 2 }, pessoas_ativas: 2, dias_com_uso: 2, vinculos: 2, erros_total: 3, primeiro_uso: '2026-09-30' });
    expect(r.pessoas).toEqual([
      { actor_id: 'u1', actor_name: 'Diego', analises: 7, ultimo_dia: '2026-10-22' },
      { actor_id: 'u2', actor_name: null, analises: 1, ultimo_dia: '2026-10-22' },
    ]);
    expect(r.erros.map((e) => [e.dia, e.motivo, e.ocorrencias])).toEqual([['2026-10-22', 'estado_nao_encontrado', 1], ['2026-10-21', 'campo_ausente:preco', 2]]);
    expect(JSON.stringify(r)).not.toMatch(/OUTRA-ORG|MES-ANTERIOR/);
  });

  it('extensaoUsage: mês sem uso e contagem de vínculos indisponível', async () => {
    const db = fakeDb({ extensao_uso_diario: {}, extensao_erros_leitura: {}, extensao_vinculos: { error: 'falhou' } });
    const r = await createPlatformAdminRepository(db as never).extensaoUsage('actor', 'org-a', '2026-10');
    expect(r).toEqual({ analises: 0, por_tipo: { anuncio: 0, busca: 0, catalogo: 0 }, pessoas_ativas: 0, dias_com_uso: 0, vinculos: null, pessoas: [], erros: [], erros_total: 0, primeiro_uso: null });
  });

  it('resolves actor names for the page in one read and keeps them null when profiles fails', async () => {
    const searches = [
      { id: 's1', org_id: 'org-a', actor_id: 'actor-1', created_at: '2026-08-04T12:00:00-03:00', normalized_query: 'a', query_type: 'termo', origin: 'cliente', state: 'completed', result_id: null, intent_key: 'k1' },
      { id: 's2', org_id: 'org-a', actor_id: 'actor-2', created_at: '2026-08-03T12:00:00-03:00', normalized_query: 'b', query_type: 'termo', origin: 'cliente', state: 'completed', result_id: null, intent_key: 'k2' },
    ];
    const profiles = { rows: [{ id: 'actor-1', nome: 'Diego' }, { id: 'actor-2', nome: 'Ana' }, { id: 'actor-3', nome: 'Fora da pagina' }] };
    const db = fakeDb({ platform_sonar_searches: { rows: searches }, platform_sonar_deliveries: {}, profiles });
    const usage = await createPlatformAdminRepository(db as never).pulseUsage('actor', 'org-a', '2026-08', 1, 10);
    expect(usage.rows.map((row) => row.actor_name)).toEqual(['Diego', 'Ana']);
    // Uma unica leitura de profiles, so com os atores da pagina.
    expect(db.calls.filter((call) => call.table === 'profiles')).toEqual([{ table: 'profiles', op: 'in', column: 'id', value: ['actor-1', 'actor-2'] }]);

    const broken = fakeDb({ platform_sonar_searches: { rows: searches }, platform_sonar_deliveries: {}, profiles: { error: 'profiles unavailable' } });
    const degraded = await createPlatformAdminRepository(broken as never).pulseUsage('actor', 'org-a', '2026-08', 1, 10);
    expect(degraded.rows.map((row) => row.actor_name)).toEqual([null, null]);
    expect(degraded).toMatchObject({ total: 2, rows: [{ id: 's1' }, { id: 's2' }] });

    const at = '2026-08-05T12:00:00-03:00';
    const auditTables = (nomes: Tables['profiles']) => ({
      platform_audit_events: { rows: [{ id: 'c', org_id: 'org-a', actor_id: 'actor-1', occurred_at: at, category: 'billing', action: 'closed', result: 'success', target: null, reason: null, details: {} }] },
      support_audit_events: { rows: [{ id: 'a', org_id: 'org-a', actor_id: null, created_at: at, event: 'view', result: 'success', target_type: null, target_id: null, support_request_id: 's' }] },
      profiles: nomes,
    });
    const audit = await createPlatformAdminRepository(fakeDb(auditTables({ rows: [{ id: 'actor-1', nome: 'Diego' }] })) as never).audit('actor', 'org-a', '2026-08', {}, 1, 10);
    expect(audit.rows).toEqual([
      expect.objectContaining({ id: 'c', actor_name: 'Diego' }),
      expect.objectContaining({ id: 'a', actor_id: null, actor_name: null }),
    ]);
    const auditFailed = await createPlatformAdminRepository(fakeDb(auditTables({ error: 'profiles unavailable' })) as never).audit('actor', 'org-a', '2026-08', {}, 1, 10);
    expect(auditFailed).toMatchObject({ total: 2, rows: [{ id: 'c', actor_name: null }, { id: 'a', actor_name: null }] });
  });

  it('sanitizes and merges audit sources before stable filtering and pagination', async () => {
    const at = '2026-08-05T12:00:00-03:00';
    const db = fakeDb({
      platform_audit_events: { rows: [{ id: 'c', org_id: 'org-a', actor_id: 'actor', occurred_at: at, category: 'billing', action: 'closed', result: 'success', target: 'statement', reason: null, details: { safe: true }, secret: 'no' }] },
      platform_sonar_events: { rows: [{ id: 'b', org_id: 'org-a', actor_id: 'actor', occurred_at: at, stage: 'complete', outcome: 'success', reason: null, search_id: 'search', result_id: 'result', payload: { secret: true } }] },
      support_audit_events: { rows: [{ id: 'a', org_id: 'org-a', actor_id: 'actor', created_at: '2026-08-04T12:00:00-03:00', event: 'view', result: 'success', target_type: 'request', target_id: 'target', support_request_id: 'support', private_note: 'no' }] },
    });
    const repository = createPlatformAdminRepository(db as never);
    const merged = await repository.audit('actor', 'org-a', '2026-08', { result: 'success' }, 1, 2);
    expect(merged).toMatchObject({ total: 3, rows: [{ id: 'c' }, { id: 'b' }] });
    expect(JSON.stringify(merged.rows)).not.toMatch(/secret|private_note/);
    const pulse = await repository.audit('actor', 'org-a', '2026-08', { category: 'pulse', actor_id: 'actor', result: 'success' }, 1, 20);
    expect(pulse.rows).toEqual([expect.objectContaining({ id: 'b', category: 'pulse', target: 'search', details: { result_id: 'result' } })]);
  });

  it('filtra a carteira de organizações de forma insensível a acentos e maiúsculas', async () => {
    const organizations = [
      { id: 'org-1', nome: 'AVIL Confecções', slug: 'empresa-um', is_test: false, arquivada_em: null },
      { id: 'org-2', nome: 'Padaria do Pão de Açúcar', slug: 'empresa-dois', is_test: false, arquivada_em: null },
      { id: 'org-3', nome: 'Outro Negócio', slug: 'empresa-tres', is_test: false, arquivada_em: null },
    ];
    const db = fakeDb(
      { organizations: { rows: organizations }, ml_vendas: {}, variacoes: {}, configuracoes: {}, platform_sonar_searches: {} },
      { 'org-1': preview(100), 'org-2': preview(200), 'org-3': preview(300) },
    );
    const repository = createPlatformAdminRepository(db as never);

    // Busca sem acento "confeccoes" encontra "AVIL Confecções"
    const r1 = await repository.wallet('actor', { month: '2026-08', page: 1, page_size: 10, sort: 'name', search: 'confeccoes' });
    expect(r1.rows).toHaveLength(1);
    expect(r1.rows[0].id).toBe('org-1');

    // Busca sem acento "acucar" encontra "Padaria do Pão de Açúcar"
    const r2 = await repository.wallet('actor', { month: '2026-08', page: 1, page_size: 10, sort: 'name', search: 'acucar' });
    expect(r2.rows).toHaveLength(1);
    expect(r2.rows[0].id).toBe('org-2');

    // Busca com acento "AÇÚCAR" encontra "Padaria do Pão de Açúcar"
    const r3 = await repository.wallet('actor', { month: '2026-08', page: 1, page_size: 10, sort: 'name', search: 'AÇÚCAR' });
    expect(r3.rows).toHaveLength(1);
    expect(r3.rows[0].id).toBe('org-2');
  });
});

