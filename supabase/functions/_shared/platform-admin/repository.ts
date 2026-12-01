import { loadMetricsCache, readOrgMetrics, type MetricsCache } from './metrics-repository.ts';
import { montarRelatorioMensal } from './monthly-report-io.ts';
import { CATEGORIA_FECHAMENTO } from './fechamento-automatico.ts';
import type { AuditRow, PaymentProfile, PaymentProfileInput, BillingPreview, BillingStatement, CommercialTerms, ExtensaoErroLeitura, ExtensaoUsage, ExtensaoUsoPessoa, NoticeSubscription, OrgSummary, Page, PulseUsage, PulseUsageRow, Wallet, WalletStatementState, WalletTotals } from './types.ts';

type DbResult = { data: unknown; error: { message: string } | null; count?: number | null };
type DbQuery = PromiseLike<DbResult> & {
  select(columns: string, options?: { count?: 'exact'; head?: boolean }): DbQuery;
  eq(column: string, value: unknown): DbQuery;
  is(column: string, value: null): DbQuery;
  order(column: string, options?: { ascending: boolean }): DbQuery;
  range(from: number, to: number): DbQuery;
  maybeSingle(): DbQuery;
  single(): DbQuery;
  in(column: string, values: unknown[]): DbQuery;
  gte(column: string, value: unknown): DbQuery;
  gt(column: string, value: unknown): DbQuery;
  lt(column: string, value: unknown): DbQuery;
  like(column: string, value: string): DbQuery;
  limit(n: number): DbQuery;
};
type DbTable = { select(columns: string, options?: { count?: 'exact'; head?: boolean }): DbQuery; update(values: Record<string, unknown>): DbQuery };
type Db = { from(table: string): DbTable; rpc(name: string, args: Record<string, unknown>): PromiseLike<DbResult> };

type OrgRow = { id: string; nome: string; slug: string; is_test: boolean; arquivada_em: string | null };
type StatementRow = { id: string; snapshot: BillingStatement; closed_at: string; closed_by: string };
type SearchRow = {
  id: string; actor_id: string; created_at: string; normalized_query: string; query_type: string;
  origin: string; state: string; result_id: string | null;
};
type DeliveryRow = { id: string; search_id: string; units: number; total_cents: number; reason: string | null };
type DeliveryTotals = { units: number; total_cents: number };
type ExtensaoUsoRow = { user_id: string; dia: string; tipo_pagina: string; analises: number };
type ExtensaoErroRow = { dia: string; tipo_pagina: string; versao_extensao: string; motivo: string; ocorrencias: number; ultimo_ml_item_id: string | null };
type PlatformAuditRow = {
  id: string; org_id: string; actor_id: string | null; occurred_at: string; category: string;
  action: string; result: string; target: string | null; reason: string | null; details: Record<string, unknown> | null;
};
type SonarAuditRow = {
  id: string; org_id: string; actor_id: string; occurred_at: string; stage: string;
  outcome: string; reason: string | null; search_id: string | null; result_id: string | null;
};
type SupportAuditRow = {
  id: string; org_id: string; actor_id: string | null; created_at: string; event: string;
  result: string; target_type: string | null; target_id: string | null; support_request_id: string | null;
};

// Perf FASE 2.4: limiar de "cabe tudo" da carteira (repository.ts `wallet`).
const WALLET_ALL_ROWS_MAX = 200;

function fail(error: { message: string } | null): void { if (error) throw new Error(error.message); }
function monthDate(month: string): string { return `${month}-01`; }
function monthBounds(month: string): [string, string] {
  const [year, number] = month.split('-').map(Number); const next = new Date(Date.UTC(year, number, 1));
  return [`${month}-01T00:00:00-03:00`, `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-01T00:00:00-03:00`];
}
async function mapLimit<T, R>(values: T[], limit: number, fn: (value: T) => Promise<R>): Promise<R[]> {
  const result = new Array<R>(values.length); let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, values.length) }, async () => {
    for (;;) { const index = cursor++; if (index >= values.length) return; result[index] = await fn(values[index]); }
  })); return result;
}
async function allRows<T>(build: (from: number, to: number) => PromiseLike<DbResult>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0;; from += 1000) {
    const { data, error } = await build(from, from + 999); fail(error); const page = (data ?? []) as T[]; rows.push(...page);
    if (page.length < 1000) return rows;
  }
}
async function exactCount(query: PromiseLike<DbResult>): Promise<number | null> {
  const result = await query; return result.error ? null : result.count ?? 0;
}

export function createPlatformAdminRepository(db: Db, now = () => new Date()) {
  const rpc = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await db.rpc(name, args); fail(error); return data as T;
  };
  // ADR-0155: a renegociação vale a partir do mês seguinte e o primeiro contrato pode começar no
  // mês que vem, então "sem condição vigente no mês exibido" não é o mesmo que "sem contrato".
  // Uma leitura para a carteira inteira: o orçamento do ADR-0158 §3 não comporta uma ida por
  // organização. `starts_on` é sempre o dia 1 (check constraint), logo `> mês exibido` = futura.
  const nextTermsStarts = async (orgIds: string[], month: string): Promise<Map<string, string>> => {
    const starts = new Map<string, string>();
    if (!orgIds.length) return starts;
    const rows = await allRows<{ org_id: string; starts_on: string }>((from, to) => db
      .from('platform_commercial_terms').select('org_id,starts_on').in('org_id', orgIds)
      .gt('starts_on', monthDate(month)).order('starts_on', { ascending: true }).range(from, to));
    for (const row of rows) if (!starts.has(row.org_id)) starts.set(row.org_id, row.starts_on);
    return starts;
  };
  // `comMetricas: false` (detalhe da org): a tela não usa `metrics` e o cálculo de 6 meses era o
  // maior custo da abertura da página (lentidão relatada em 01/12/2026).
  const enrichOne = async (actorId: string, org: OrgRow, month: string, nextStartsOn: string | null, cache?: MetricsCache, comMetricas = true): Promise<OrgSummary> => {
    const [metricsResult, previewResult, daludi] = await Promise.all([
      comMetricas
        ? readOrgMetrics(db as never, org.id, month, now(), cache).then((value) => ({ value })).catch(() => ({ value: null }))
        : { value: null },
      rpc<BillingPreview>('platform_billing_preview', { p_actor: actorId, p_org: org.id, p_month: monthDate(month) }).then((value) => ({ value })).catch(() => ({ value: null })),
      exactCount(db.from('platform_sonar_searches').select('id', { count: 'exact', head: true }).eq('org_id', org.id).eq('origin', 'daludi').gte('created_at', monthBounds(month)[0]).lt('created_at', monthBounds(month)[1])),
    ]);
    // ADR-0158 §2/§3: pendência é bloqueio da prévia (não busca Sonar em voo); consumo é contável sem
    // contrato; previsão só entra com condição vigente E sem bloqueio.
    const preview = previewResult.value;
    return { ...org, modality: preview?.terms?.modality ?? null, metrics: metricsResult.value,
      forecast_cents: preview && preview.terms && preview.blockers.length === 0 ? preview.total_cents : null,
      billable_units: preview?.sonar_units ?? null,
      image_units: preview?.image_units ?? null,
      image_cents: preview?.image_cents ?? null,
      daludi_searches: daludi,
      // Só afirma vigência futura quando a prévia respondeu e provou que não há condição vigente.
      next_terms_starts_on: preview && !preview.terms ? nextStartsOn : null,
      pending_count: preview ? preview.blockers.length : null };
  };
  // Nome de quem agiu vem de `profiles.nome` (coluna conferida em produção), uma leitura por página.
  // ponytail: falha na leitura mantém `actor_name` null — nome é rótulo, não pode derrubar a tela.
  const fillActorNames = async (rows: { actor_id: string | null; actor_name: string | null }[]): Promise<void> => {
    const ids = [...new Set(rows.map((row) => row.actor_id).filter((id): id is string => !!id))];
    if (!ids.length) return;
    try {
      const { data, error } = await db.from('profiles').select('id,nome').in('id', ids);
      if (error) return;
      const byId = new Map(((data ?? []) as { id: string; nome: string | null }[]).map((row) => [row.id, row.nome]));
      for (const row of rows) row.actor_name = (row.actor_id && byId.get(row.actor_id)) || null;
    } catch {
      return;
    }
  };
  // ADR-0193 D-12: estado do fechamento das linhas devolvidas — UMA leitura por carteira, org_id
  // explícito (service_role ignora RLS). Só o total do snapshot (JSON path), não o snapshot inteiro.
  // Falha de leitura deixa `statement` ausente (desconhecido) e devolve false para o aviso.
  const fillStatements = async (rows: OrgSummary[], month: string): Promise<boolean> => {
    if (!rows.length) return true;
    let closed: Map<string, WalletStatementState>;
    try {
      const found = await allRows<{ org_id: string; id: string; closed_at: string; total_cents: number | string }>((from, to) => db
        .from('platform_billing_statements').select('org_id,id,closed_at,total_cents:snapshot->total_cents')
        .in('org_id', rows.map((row) => row.id)).eq('month', monthDate(month)).order('org_id').range(from, to));
      closed = new Map(found.map((row) => [row.org_id, { status: 'closed', id: row.id, closed_at: row.closed_at, total_cents: Number(row.total_cents) }]));
    } catch {
      return false;
    }
    for (const row of rows) {
      const state = closed.get(row.id);
      // Prévia falhou e não há fechamento: não sabemos se há condição vigente — fica ausente.
      if (state) row.statement = state;
      else if (row.pending_count !== null) row.statement = row.modality === null ? null : { status: 'open' };
    }
    return true;
  };
  const loadOrganizations = (includeTest: boolean, includeArchived: boolean) => allRows<OrgRow>((from, to) => {
    let query = db.from('organizations').select('id,nome,slug,is_test,arquivada_em').order('id');
    if (!includeTest) query = query.eq('is_test', false);
    if (!includeArchived) query = query.is('arquivada_em', null);
    return query.range(from, to);
  });

  return {
    async organizationExists(orgId: string): Promise<boolean> {
      const { data, error } = await db.from('organizations').select('id').eq('id', orgId).maybeSingle(); fail(error); return !!data;
    },
    async organization(actorId: string, orgId: string, month: string): Promise<OrgSummary | null> {
      const { data, error } = await db.from('organizations').select('id,nome,slug,is_test,arquivada_em').eq('id', orgId).maybeSingle(); fail(error);
      if (!data) return null;
      const starts = await nextTermsStarts([orgId], month);
      return enrichOne(actorId, data as OrgRow, month, starts.get(orgId) ?? null, undefined, false);
    },
    // ADR-0158 §3: uma ação por render — enriquece cada organização UMA vez e devolve totais da
    // carteira inteira (antes de paginar) junto com a página.
    async wallet(actorId: string, input: { month: string; search?: string; include_test?: boolean; include_archived?: boolean; page: number; page_size: number; sort: string }): Promise<Wallet> {
      const normalizar = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR').trim();
      const needle = normalizar(input.search);
      const organizations = (await loadOrganizations(!!input.include_test, !!input.include_archived)).filter((org) => !needle || normalizar(org.nome).includes(needle) || normalizar(org.slug).includes(needle));
      const nextStarts = await nextTermsStarts(organizations.map((org) => org.id), input.month);
      // Perf FASE 3.3: UMA leitura do cache de meses fechados para a carteira INTEIRA (nunca por
      // org) — `readOrgMetrics` só valida o que já veio pronto aqui, em vez de repetir a validação
      // por organização.
      const cache = await loadMetricsCache(db as never, organizations.map((org) => org.id), input.month, now());
      const summaries = await mapLimit(organizations, 4, (org) => enrichOne(actorId, org, input.month, nextStarts.get(org.id) ?? null, cache));
      summaries.sort(input.sort === 'gross_desc'
        ? (a, b) => (b.metrics?.gross_cents ?? -1) - (a.metrics?.gross_cents ?? -1) || a.nome.localeCompare(b.nome)
        : input.sort === 'slug' ? (a, b) => a.slug.localeCompare(b.slug) : (a, b) => a.nome.localeCompare(b.nome));
      // ADR-0175 §6: arquivada aparece na tabela, mas nunca entra em totais/completude/warnings.
      const ativas = summaries.filter((s) => !s.arquivada_em);
      const completeMetrics = ativas.every((row) => row.metrics);
      const completePreviews = ativas.every((row) => row.pending_count !== null);
      const warnings: string[] = [];
      if (!completeMetrics) warnings.push('Métricas indisponíveis para parte da carteira');
      // `pending_count === null` só vem de prévia que falhou: a previsão sai incompleta sem que
      // `orgs_without_terms` distinga isso de "sem contrato".
      if (!completePreviews) warnings.push('Prévia indisponível para parte da carteira');
      // ADR-0193 D-12: o anterior sai do MESMO universo do bruto (ativas, antes de paginar) —
      // `metrics.previous` já vem de `readOrgMetrics`, sem leitura nova.
      const previousAvailable = ativas.every((row) => row.metrics?.previous);
      const totals: WalletTotals = {
        gross_cents: completeMetrics ? ativas.reduce((sum, row) => sum + (row.metrics?.gross_cents ?? 0), 0) : null,
        forecast_cents: ativas.reduce((sum, row) => sum + (row.forecast_cents ?? 0), 0),
        orgs_without_terms: ativas.filter((row) => row.modality === null).length,
        orgs_future_terms: ativas.filter((row) => row.next_terms_starts_on !== null).length,
        org_count: ativas.length,
        pending_count: completePreviews ? ativas.reduce((sum, row) => sum + (row.pending_count ?? 0), 0) : null,
        orders: completeMetrics ? ativas.reduce((sum, row) => sum + (row.metrics?.orders ?? 0), 0) : null,
        previous_gross_cents: previousAvailable ? ativas.reduce((sum, row) => sum + row.metrics!.previous!.gross_cents, 0) : null,
        previous_available: previousAvailable,
        warnings,
      };
      // Perf FASE 2.4: o servidor já enriqueceu TODAS as organizações acima (precisa, para os
      // totais) — cabendo na carteira inteira (≤ 200), devolver tudo custa ~1 KB a mais por org e
      // deixa o cliente ordenar/paginar sem nova ida ao servidor. Acima disso, mantém o corte de
      // página de sempre — sem isso, 30 orgs de ~30 KB cada estourariam o payload à toa.
      const from = (input.page - 1) * input.page_size;
      const rows = summaries.length <= WALLET_ALL_ROWS_MAX ? summaries : summaries.slice(from, from + input.page_size);
      if (!(await fillStatements(rows, input.month))) warnings.push('Fechamento indisponível para parte da carteira');
      return { rows, total: summaries.length, page: input.page, page_size: input.page_size, totals };
    },
    metrics: (_actorId: string, orgId: string, month: string) => readOrgMetrics(db as never, orgId, month, now()),
    // ADR-0193 Fatia 1: toda leitura filtra org_id explicitamente (service_role ignora RLS).
    monthlyReport: (_actorId: string, orgId: string, month: string) => montarRelatorioMensal(db as never, orgId, month, now()),
    async terms(_actorId: string, orgId: string) { const { data, error } = await db.from('platform_commercial_terms').select('*').eq('org_id', orgId).order('starts_on', { ascending: false }).order('version', { ascending: false }); fail(error); return { rows: data ?? [] }; },
    saveTerms: (actorId: string, input: Record<string, unknown>) => rpc<CommercialTerms>('platform_save_terms', { p_actor: actorId, p_input: input }),
    saveUnitPrices: (actorId: string, input: Record<string, unknown>) => rpc<CommercialTerms>('platform_save_unit_prices', { p_actor: actorId, p_input: input }),
    async paymentProfile(_actorId: string): Promise<PaymentProfile | null> {
      const { data, error } = await db.from('platform_payment_profile').select('beneficiary_name,document,bank_name,branch,account,pix_key_type,pix_key,city,updated_at,updated_by').eq('id', true).maybeSingle(); fail(error);
      return (data as PaymentProfile | null) ?? null;
    },
    savePaymentProfile: (actorId: string, input: PaymentProfileInput) => rpc<PaymentProfile>('platform_save_payment_profile', { p_actor: actorId, p_input: input }),
    // ADR-0193 D-11: assinatura do aviso de fechamento mensal no PRÓPRIO perfil (userId vem da autenticação de super-admin).
    async noticeSubscription(userId: string): Promise<NoticeSubscription> {
      const { data, error } = await db.from('profiles').select('telegram_chat_id,telegram_categorias').eq('id', userId).maybeSingle(); fail(error);
      const row = data as { telegram_chat_id: string | null; telegram_categorias: string[] | null } | null;
      return { chat_id: row?.telegram_chat_id ?? null, ativo: (row?.telegram_categorias ?? []).includes(CATEGORIA_FECHAMENTO) };
    },
    async saveNoticeSubscription(userId: string, input: { chatId: string | null; ativo: boolean }): Promise<NoticeSubscription> {
      const { data, error } = await db.from('profiles').select('telegram_categorias').eq('id', userId).maybeSingle(); fail(error);
      const outras = ((data as { telegram_categorias: string[] | null } | null)?.telegram_categorias ?? []).filter((c) => c !== CATEGORIA_FECHAMENTO);
      const { error: e2 } = await db.from('profiles').update({
        telegram_chat_id: input.chatId, telegram_categorias: input.ativo ? [...outras, CATEGORIA_FECHAMENTO] : outras, updated_at: now().toISOString(),
      }).eq('id', userId); fail(e2);
      return { chat_id: input.chatId, ativo: input.ativo };
    },
    // Canceladas saem da receita bruta sem aparecer em "Ajustes da base": mostradas à parte, mesma
    // janela da RPC (date_closed no mês, fuso -03:00 de America/Fortaleza). Falha → null, nunca 0.
    async preview(actorId: string, orgId: string, month: string): Promise<BillingPreview> {
      const [start, end] = monthBounds(month);
      const [preview, cancelled] = await Promise.all([
        rpc<BillingPreview>('platform_billing_preview', { p_actor: actorId, p_org: orgId, p_month: monthDate(month) }),
        allRows<{ total_amount: number | string | null }>((from, to) => db.from('ml_vendas').select('total_amount')
          .eq('org_id', orgId).eq('status', 'cancelled').gte('date_closed', start).lt('date_closed', end).order('id').range(from, to))
          .then((rows) => ({ count: rows.length, gross_cents: rows.reduce((sum, row) => sum + Math.round(Number(row.total_amount ?? 0) * 100), 0) }))
          .catch(() => null),
      ]);
      return { ...preview, cancelled };
    },
    close: (actorId: string, orgId: string, month: string, revision: string) => rpc<BillingStatement>('platform_billing_close', { p_actor: actorId, p_org: orgId, p_month: monthDate(month), p_expected_revision: revision }),
    reconcile: (actorId: string, input: Record<string, unknown>) => rpc<{ id: string }>('platform_reconcile_revenue', { p_actor: actorId, p_input: input }),
    async statements(_actorId: string, orgId: string, page: number, pageSize: number, month?: string): Promise<Page<BillingStatement>> {
      const from = (page - 1) * pageSize; let query = db.from('platform_billing_statements').select('id,snapshot,closed_at,closed_by', { count: 'exact' }).eq('org_id', orgId);
      if (month) query = query.eq('month', monthDate(month));
      const { data, error, count } = await query.order('month', { ascending: false }).range(from, from + pageSize - 1); fail(error);
      return { rows: ((data ?? []) as StatementRow[]).map((row) => ({ ...row.snapshot, id: row.id, closed_at: row.closed_at, closed_by: row.closed_by })), total: count ?? 0, page, page_size: pageSize };
    },
    async statement(_actorId: string, orgId: string, statementId: string): Promise<BillingStatement> {
      const { data, error } = await db.from('platform_billing_statements').select('id,snapshot,closed_at,closed_by').eq('org_id', orgId).eq('id', statementId).single(); fail(error); const row = data as StatementRow;
      return { ...row.snapshot, id: row.id, closed_at: row.closed_at, closed_by: row.closed_by };
    },
    async pulseUsage(_actorId: string, orgId: string, month: string, page: number, pageSize: number): Promise<PulseUsage> {
      const [start, end] = monthBounds(month); const from = (page - 1) * pageSize;
      const { data, error, count } = await db.from('platform_sonar_searches').select('id,actor_id,created_at,normalized_query,query_type,origin,state,result_id', { count: 'exact' }).eq('org_id', orgId).gte('created_at', start).lt('created_at', end).order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, from + pageSize - 1); fail(error);
      const searches = (data ?? []) as SearchRow[]; const ids = searches.map((row) => row.id); let deliveries: DeliveryRow[] = [];
      if (ids.length) { const deliveryResult = await db.from('platform_sonar_deliveries').select('id,search_id,units,total_cents,reason').eq('org_id', orgId).in('search_id', ids); fail(deliveryResult.error); deliveries = (deliveryResult.data ?? []) as DeliveryRow[]; }
      const bySearch = new Map(deliveries.map((row) => [row.search_id, row]));
      const rows: PulseUsageRow[] = searches.map((row) => { const delivery = bySearch.get(row.id); return { id: row.id, org_id: orgId, actor_id: row.actor_id, actor_name: null, at: row.created_at, query: row.normalized_query, query_type: row.query_type === 'ean' ? 'ean' : 'termo', origin: row.origin === 'daludi' ? 'daludi' : 'cliente', result: row.state, exempt_reason: row.origin === 'daludi' ? 'daludi' : delivery?.reason ?? null, units: delivery?.units ?? 0, total_cents: delivery?.total_cents ?? 0, result_id: row.result_id }; });
      const [allDeliveries, daludi, failures, reopens, first] = await Promise.all([
        allRows<DeliveryTotals>((a, b) => db.from('platform_sonar_deliveries').select('units,total_cents').eq('org_id', orgId).eq('month', monthDate(month)).range(a, b)),
        exactCount(db.from('platform_sonar_searches').select('id', { count: 'exact', head: true }).eq('org_id', orgId).eq('origin', 'daludi').gte('created_at', start).lt('created_at', end)),
        exactCount(db.from('platform_sonar_searches').select('id', { count: 'exact', head: true }).eq('org_id', orgId).eq('state', 'failed').gte('created_at', start).lt('created_at', end)),
        exactCount(db.from('platform_sonar_searches').select('id', { count: 'exact', head: true }).eq('org_id', orgId).like('intent_key', 'reopen:%').gte('created_at', start).lt('created_at', end)),
        db.from('platform_sonar_searches').select('created_at').eq('org_id', orgId).order('created_at', { ascending: true }).limit(1),
        fillActorNames(rows),
      ]); fail(first.error);
      return { rows, total: count ?? 0, page, page_size: pageSize, client_units: allDeliveries.reduce((sum, row) => sum + Number(row.units), 0), client_cents: allDeliveries.reduce((sum, row) => sum + Number(row.total_cents), 0), daludi_searches: daludi ?? 0, failures: failures ?? 0, reopens: reopens ?? 0, measured_cost_cents: null, tracked_since: ((first.data as { created_at: string }[] | null)?.[0]?.created_at ?? null) };
    },
    async extensaoUsage(_actorId: string, orgId: string, month: string): Promise<ExtensaoUsage> {
      // `dia` é date no fuso de São Paulo (extensao_registrar_uso): recorta pelo primeiro dia do mês e do seguinte.
      // Ordem pela chave primária: allRows pagina de 1000 em 1000 e precisa de ordem estável.
      const inicio = monthDate(month); const fim = monthBounds(month)[1].slice(0, 10);
      const [uso, erros, vinculos, primeiro] = await Promise.all([
        allRows<ExtensaoUsoRow>((a, b) => db.from('extensao_uso_diario').select('user_id,dia,tipo_pagina,analises').eq('org_id', orgId).gte('dia', inicio).lt('dia', fim)
          .order('dia', { ascending: true }).order('user_id', { ascending: true }).order('tipo_pagina', { ascending: true }).range(a, b)),
        allRows<ExtensaoErroRow>((a, b) => db.from('extensao_erros_leitura').select('dia,tipo_pagina,versao_extensao,motivo,ocorrencias,ultimo_ml_item_id').eq('org_id', orgId).gte('dia', inicio).lt('dia', fim)
          .order('dia', { ascending: true }).order('tipo_pagina', { ascending: true }).order('versao_extensao', { ascending: true }).order('motivo', { ascending: true }).range(a, b)),
        exactCount(db.from('extensao_vinculos').select('id', { count: 'exact', head: true }).eq('org_id', orgId)),
        db.from('extensao_uso_diario').select('dia').eq('org_id', orgId).order('dia', { ascending: true }).limit(1),
      ]); fail(primeiro.error);
      const porTipo = { anuncio: 0, busca: 0, catalogo: 0 };
      const porPessoa = new Map<string, ExtensaoUsoPessoa>();
      for (const row of uso) {
        const n = Number(row.analises) || 0;
        if (row.tipo_pagina === 'anuncio' || row.tipo_pagina === 'busca' || row.tipo_pagina === 'catalogo') porTipo[row.tipo_pagina] += n;
        const atual = porPessoa.get(row.user_id) ?? { actor_id: row.user_id, actor_name: null, analises: 0, ultimo_dia: row.dia };
        atual.analises += n; if (row.dia > atual.ultimo_dia) atual.ultimo_dia = row.dia;
        porPessoa.set(row.user_id, atual);
      }
      const pessoas = [...porPessoa.values()].sort((a, b) => b.analises - a.analises || b.ultimo_dia.localeCompare(a.ultimo_dia));
      await fillActorNames(pessoas);
      const linhasErro: ExtensaoErroLeitura[] = erros
        .map((row) => ({ dia: row.dia, tipo_pagina: row.tipo_pagina, versao: row.versao_extensao, motivo: row.motivo, ocorrencias: Number(row.ocorrencias) || 0, ultimo_ml_item_id: row.ultimo_ml_item_id }))
        .sort((a, b) => b.dia.localeCompare(a.dia) || b.ocorrencias - a.ocorrencias);
      return {
        analises: porTipo.anuncio + porTipo.busca + porTipo.catalogo,
        por_tipo: porTipo,
        pessoas_ativas: pessoas.length,
        dias_com_uso: new Set(uso.map((row) => row.dia)).size,
        vinculos,
        pessoas,
        erros: linhasErro,
        erros_total: linhasErro.reduce((s, row) => s + row.ocorrencias, 0),
        primeiro_uso: ((primeiro.data ?? []) as { dia: string }[])[0]?.dia ?? null,
      };
    },
    async audit(_actorId: string, orgId: string, month: string, filters: { category?: string; actor_id?: string; result?: string }, page: number, pageSize: number): Promise<Page<AuditRow>> {
      const [start, end] = monthBounds(month);
      const [platform, sonar, support] = await Promise.all([
        allRows<PlatformAuditRow>((a, b) => db.from('platform_audit_events').select('id,org_id,actor_id,occurred_at,category,action,result,target,reason,details').eq('org_id', orgId).gte('occurred_at', start).lt('occurred_at', end).range(a, b)),
        allRows<SonarAuditRow>((a, b) => db.from('platform_sonar_events').select('id,org_id,actor_id,occurred_at,stage,outcome,reason,search_id,result_id').eq('org_id', orgId).gte('occurred_at', start).lt('occurred_at', end).range(a, b)),
        allRows<SupportAuditRow>((a, b) => db.from('support_audit_events').select('id,org_id,actor_id,created_at,event,result,target_type,target_id,support_request_id').eq('org_id', orgId).gte('created_at', start).lt('created_at', end).range(a, b)),
      ]);
      const rows: AuditRow[] = [
        ...platform.map((row) => ({ id: row.id, org_id: row.org_id, actor_id: row.actor_id, actor_name: null, at: row.occurred_at, category: (row.category === 'billing' || row.category === 'pulse' || row.category === 'support' ? row.category : 'admin') as AuditRow['category'], action: row.action, result: row.result, target: row.target, reason: row.reason, details: row.details ?? {} })),
        ...sonar.map((row) => ({ id: row.id, org_id: row.org_id, actor_id: row.actor_id, actor_name: null, at: row.occurred_at, category: 'pulse' as const, action: row.stage, result: row.outcome, target: row.search_id, reason: row.reason, details: { result_id: row.result_id } })),
        ...support.map((row) => ({ id: row.id, org_id: row.org_id, actor_id: row.actor_id, actor_name: null, at: row.created_at, category: 'support' as const, action: String(row.event), result: String(row.result), target: row.target_id ?? row.support_request_id, reason: null, details: { target_type: row.target_type } })),
      ].filter((row) => (!filters.category || row.category === filters.category) && (!filters.actor_id || row.actor_id === filters.actor_id) && (!filters.result || row.result === filters.result));
      rows.sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id)); const from = (page - 1) * pageSize;
      const pageRows = rows.slice(from, from + pageSize); await fillActorNames(pageRows);
      return { rows: pageRows, total: rows.length, page, page_size: pageSize };
    },
  };
}
