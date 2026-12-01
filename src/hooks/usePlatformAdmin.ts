import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/auth-store';
import {
  callPlatformAdmin,
  type AuditRow,
  type BillingPreview,
  type BillingStatement,
  type CommercialTerms,
  type CommercialTermsInput,
  type ExtensaoUsage,
  type Month,
  type MonthlyReport,
  type OrgSummary,
  type Page,
  type PaymentProfile,
  type PaymentProfileInput,
  type NoticeSubscription,
  type PulseUsage,
  type RevenueReconciliationInput,
  type UnitPricesInput,
  type Wallet,
} from '@/lib/platform-admin';

export type PlatformWalletParams = {
  month: Month;
  search?: string;
  include_test?: boolean;
  include_archived?: boolean;
  page?: number;
  page_size?: number;
  sort?: 'name' | 'slug' | 'gross_desc';
};

export type PlatformPulseUsageParams = {
  org_id: string;
  month: Month;
  page?: number;
  page_size?: number;
};

export type PlatformAuditParams = PlatformPulseUsageParams & {
  category?: AuditRow['category'];
  actor_id?: string;
  result?: string;
};

export type ClosePlatformStatementInput = {
  org_id: string;
  month: Month;
  expected_revision: string;
};

type Filters = Record<string, unknown>;
type UserId = string | null;

function filters(values: Filters): Filters {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}

function key(
  userId: UserId,
  action: string,
  orgId: string | null,
  month: Month | null,
  queryFilters: Filters,
) {
  return ['platform-admin', userId, action, orgId, month, queryFilters] as const;
}

export const platformAdminKeys = {
  wallet: (userId: UserId, params: PlatformWalletParams) =>
    key(userId, 'wallet', null, params.month, filters({
      search: params.search,
      include_test: params.include_test,
      include_archived: params.include_archived,
      page: params.page,
      page_size: params.page_size,
      sort: params.sort,
    })),
  organization: (userId: UserId, orgId: string, month: Month) =>
    key(userId, 'organization', orgId, month, {}),
  terms: (userId: UserId, orgId: string) =>
    key(userId, 'terms', orgId, null, {}),
  preview: (userId: UserId, orgId: string, month: Month) =>
    key(userId, 'preview', orgId, month, {}),
  statements: (userId: UserId, orgId: string, month: Month | null = null) =>
    key(userId, 'statements', orgId, month, {}),
  pulseUsage: (userId: UserId, params: PlatformPulseUsageParams) =>
    key(userId, 'pulse_usage', params.org_id, params.month, filters({
      page: params.page,
      page_size: params.page_size,
    })),
  extensaoUsage: (userId: UserId, orgId: string, month: Month) =>
    key(userId, 'extensao_usage', orgId, month, {}),
  monthlyReport: (userId: UserId, orgId: string, month: Month) =>
    key(userId, 'monthly_report', orgId, month, {}),
  paymentProfile: (userId: UserId) =>
    key(userId, 'payment_profile', null, null, {}),
  noticeSubscription: (userId: UserId) =>
    key(userId, 'notice_subscription', null, null, {}),
  audit: (userId: UserId, params: PlatformAuditParams) =>
    key(userId, 'audit', params.org_id, params.month, filters({
      category: params.category,
      actor_id: params.actor_id,
      result: params.result,
      page: params.page,
      page_size: params.page_size,
    })),
};

function requireUser(userId: UserId): void {
  if (!userId) throw new Error('Usuário não autenticado');
}

// Perf FASE 1.5: 5 min em vez dos 30 s globais (`query-client.ts`) — só para os hooks de
// platform-admin. O dado muda por ação humana (fechamento, condição comercial, reconciliação),
// não por segundo, e cada uma dessas ações já invalida a query afetada (`invalidateBilling`).
const PLATFORM_ADMIN_STALE_TIME = 5 * 60_000;

export function usePlatformWallet(params: PlatformWalletParams) {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  return useQuery<Wallet>({
    queryKey: platformAdminKeys.wallet(userId, params),
    queryFn: () => callPlatformAdmin('wallet', { ...params }),
    enabled: Boolean(userId && params.month),
    staleTime: PLATFORM_ADMIN_STALE_TIME,
    placeholderData: keepPreviousData,
  });
}

export function usePlatformOrganization(orgId: string, month: Month) {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  return useQuery<OrgSummary>({
    queryKey: platformAdminKeys.organization(userId, orgId, month),
    queryFn: () => callPlatformAdmin('organization', { org_id: orgId, month }),
    enabled: Boolean(userId && orgId && month),
    staleTime: PLATFORM_ADMIN_STALE_TIME,
  });
}

export function usePlatformTerms(orgId: string) {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  return useQuery<{ rows: CommercialTerms[] }>({
    queryKey: platformAdminKeys.terms(userId, orgId),
    queryFn: () => callPlatformAdmin('terms', { org_id: orgId }),
    enabled: Boolean(userId && orgId),
    staleTime: PLATFORM_ADMIN_STALE_TIME,
  });
}

export function usePlatformPreview(orgId: string, month: Month) {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  return useQuery<BillingPreview>({
    queryKey: platformAdminKeys.preview(userId, orgId, month),
    queryFn: () => callPlatformAdmin('preview', { org_id: orgId, month }),
    enabled: Boolean(userId && orgId && month),
    staleTime: PLATFORM_ADMIN_STALE_TIME,
  });
}

/** Com `month`, só o demonstrativo daquela competência (0 ou 1 linha), independente da paginação. */
export function usePlatformStatements(orgId: string, month?: Month) {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  return useQuery<Page<BillingStatement>>({
    queryKey: platformAdminKeys.statements(userId, orgId, month ?? null),
    queryFn: () => callPlatformAdmin('statements', month ? { org_id: orgId, month, page_size: 1 } : { org_id: orgId }),
    enabled: Boolean(userId && orgId),
    staleTime: PLATFORM_ADMIN_STALE_TIME,
  });
}

export function usePlatformPulseUsage(params: PlatformPulseUsageParams) {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  return useQuery<PulseUsage>({
    queryKey: platformAdminKeys.pulseUsage(userId, params),
    queryFn: () => callPlatformAdmin('pulse_usage', { ...params }),
    enabled: Boolean(userId && params.org_id && params.month),
    staleTime: PLATFORM_ADMIN_STALE_TIME,
  });
}

/** Uso e erros de leitura da Extensão PubliAI no mês (ADR-0189, Task 25). */
export function usePlatformExtensaoUsage(orgId: string, month: Month) {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  return useQuery<ExtensaoUsage>({
    queryKey: platformAdminKeys.extensaoUsage(userId, orgId, month),
    queryFn: () => callPlatformAdmin('extensao_usage', { org_id: orgId, month }),
    enabled: Boolean(userId && orgId && month),
    staleTime: PLATFORM_ADMIN_STALE_TIME,
  });
}

/** Relatório mensal do cliente (ADR-0193): fonte única do PDF e da aba Resultados. */
export function useMonthlyReport(orgId: string, month: Month, enabled = true) {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  return useQuery<MonthlyReport>({
    queryKey: platformAdminKeys.monthlyReport(userId, orgId, month),
    queryFn: () => callPlatformAdmin('monthly_report', { org_id: orgId, month }),
    // Cálculo mais pesado da Central: só quando a aba Resultados está aberta.
    enabled: Boolean(enabled && userId && orgId && month),
    staleTime: PLATFORM_ADMIN_STALE_TIME,
  });
}

/** Dados de recebimento da Daludi (ADR-0193 D-9): linha única de plataforma; null = sem cadastro. */
export function usePaymentProfile() {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  return useQuery<PaymentProfile | null>({
    queryKey: platformAdminKeys.paymentProfile(userId),
    queryFn: () => callPlatformAdmin('payment_profile', {}),
    enabled: Boolean(userId),
    staleTime: PLATFORM_ADMIN_STALE_TIME,
  });
}

export function useSavePaymentProfile() {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const queryClient = useQueryClient();
  return useMutation<PaymentProfile, Error, PaymentProfileInput>({
    mutationFn: (input) => {
      requireUser(userId);
      return callPlatformAdmin('save_payment_profile', { ...input });
    },
    onSuccess: async () => {
      if (!userId) return;
      await queryClient.invalidateQueries({ queryKey: platformAdminKeys.paymentProfile(userId) });
    },
  });
}

export function usePlatformAudit(params: PlatformAuditParams) {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  return useQuery<Page<AuditRow>>({
    queryKey: platformAdminKeys.audit(userId, params),
    queryFn: () => callPlatformAdmin('audit', { ...params }),
    enabled: Boolean(userId && params.org_id && params.month),
    staleTime: PLATFORM_ADMIN_STALE_TIME,
  });
}

async function invalidateBilling(
  queryClient: QueryClient,
  userId: string,
  orgId: string,
  month: Month,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['platform-admin', userId, 'wallet', null, month] }),
    queryClient.invalidateQueries({ queryKey: ['platform-admin', userId, 'preview', orgId, month] }),
    queryClient.invalidateQueries({ queryKey: ['platform-admin', userId, 'statements', orgId] }),
    // fechar muda `statement` do relatório mensal do mês
    queryClient.invalidateQueries({ queryKey: ['platform-admin', userId, 'monthly_report', orgId, month] }),
  ]);
}

export function useSavePlatformTerms() {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const queryClient = useQueryClient();
  return useMutation<CommercialTerms, Error, CommercialTermsInput>({
    mutationFn: (input) => {
      requireUser(userId);
      return callPlatformAdmin('save_terms', { ...input });
    },
    onSuccess: async (_terms, input) => {
      if (!userId) return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['platform-admin', userId, 'terms', input.org_id] }),
        invalidateBilling(queryClient, userId, input.org_id, input.starts_on.slice(0, 7)),
      ]);
    },
  });
}

/** Emenda 2026-11-08 ao ADR-0155: preços por unidade valendo já na competência aberta. */
export function useSavePlatformUnitPrices() {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const queryClient = useQueryClient();
  return useMutation<CommercialTerms, Error, UnitPricesInput>({
    mutationFn: (input) => {
      requireUser(userId);
      return callPlatformAdmin('save_unit_prices', { ...input });
    },
    onSuccess: async (terms, input) => {
      if (!userId) return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['platform-admin', userId, 'terms', input.org_id] }),
        invalidateBilling(queryClient, userId, input.org_id, terms.starts_on.slice(0, 7)),
      ]);
    },
  });
}

export function useClosePlatformStatement() {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const queryClient = useQueryClient();
  return useMutation<BillingStatement, Error, ClosePlatformStatementInput>({
    mutationFn: (input) => {
      requireUser(userId);
      return callPlatformAdmin('close', { ...input });
    },
    onSuccess: async (_statement, input) => {
      if (!userId) return;
      await invalidateBilling(queryClient, userId, input.org_id, input.month);
    },
  });
}

export function useReconcilePlatformRevenue(month: Month) {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const queryClient = useQueryClient();
  return useMutation<{ id: string }, Error, RevenueReconciliationInput>({
    mutationFn: (input) => {
      requireUser(userId);
      return callPlatformAdmin('reconcile_revenue', { ...input });
    },
    onSuccess: async (_result, input) => {
      if (!userId) return;
      await invalidateBilling(queryClient, userId, input.org_id, month);
    },
  });
}

/** Aviso de fechamento mensal no Telegram (ADR-0193 D-11): assinatura do próprio super-admin. */
export function useNoticeSubscription(enabled = true) {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  return useQuery<NoticeSubscription>({
    queryKey: platformAdminKeys.noticeSubscription(userId),
    queryFn: () => callPlatformAdmin('notice_subscription', {}),
    enabled: Boolean(userId) && enabled,
    staleTime: PLATFORM_ADMIN_STALE_TIME,
  });
}

export function useSaveNoticeSubscription() {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const queryClient = useQueryClient();
  return useMutation<NoticeSubscription, Error, NoticeSubscription>({
    mutationFn: (input) => {
      requireUser(userId);
      return callPlatformAdmin('save_notice_subscription', { ...input });
    },
    onSuccess: async () => {
      if (!userId) return;
      await queryClient.invalidateQueries({ queryKey: platformAdminKeys.noticeSubscription(userId) });
    },
  });
}
