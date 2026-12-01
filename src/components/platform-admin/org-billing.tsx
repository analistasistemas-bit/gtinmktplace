import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, FileText, Loader2 } from 'lucide-react';
import { BotaoExportar } from '@/components/export/botao-exportar';
import { CommercialTermsForm, UnitPricesForm } from '@/components/platform-admin/commercial-terms-form';
import { RevenueReconciliation, type ReconciliationCandidate } from '@/components/platform-admin/revenue-reconciliation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import {
  useClosePlatformStatement,
  useMonthlyReport,
  usePlatformPreview,
  usePlatformStatements,
  usePlatformTerms,
} from '@/hooks/usePlatformAdmin';
import { buildBillingReport } from '@/lib/export/platform-billing';
import { baixarRelatorioMensal } from '@/lib/export/relatorio-mensal-download';
import { fmtBRL } from '@/lib/formato';
import { diaMesBr, mesPorExtenso } from '@/lib/relatorio-mensal-ui';
import { latestTerm, type BillingLine, type BillingPreview, type PlatformAdminError } from '@/lib/platform-admin';

type Props = { orgId: string; month: string };

function currentFortalezaMonth(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Fortaleza',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  return `${year}-${month}`;
}

function amount(lines: BillingLine[], key: string): number {
  return lines.find((line) => line.key === key)?.amount_cents ?? 0;
}

function humanPercent(bps: number | null | undefined): string {
  if (bps == null) return '—';
  return `${(bps / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
}

function candidateFrom(preview: BillingPreview, index: number): ReconciliationCandidate | null {
  const blocker = preview.blockers[index];
  if (
    blocker?.code !== 'refund_reconciliation_required'
    || typeof blocker.sale_id !== 'string'
    || typeof blocker.source_updated_at !== 'string'
    || typeof blocker.gross_cents !== 'number'
  ) return null;
  return {
    sale_id: blocker.sale_id,
    order_ref: typeof blocker.order_ref === 'string' ? blocker.order_ref : null,
    source_updated_at: blocker.source_updated_at,
    gross_cents: blocker.gross_cents,
    status: typeof blocker.status === 'string' ? blocker.status : 'não informado',
  };
}

/** Estado da prévia como pill de uma linha, na mesma ordem de checagem de `canClose` — a primeira
 *  condição falsa é o motivo exibido (na pill e no `title` do botão desabilitado). */
function previewState(preview: BillingPreview, completedMonth: boolean): { tone: StatusTone; label: string } {
  if (!preview.terms) return { tone: 'warning', label: 'Sem condições comerciais' };
  if (preview.blockers.length > 0) {
    const n = preview.blockers.length;
    return { tone: 'warning', label: `Bloqueada · ${n} pendência${n === 1 ? '' : 's'}` };
  }
  if (!completedMonth) return { tone: 'info', label: 'Mês em aberto' };
  return { tone: 'success', label: 'Pronta para fechar' };
}

function Composition({ preview, cancelled }: { preview: BillingPreview; cancelled?: BillingPreview['cancelled'] }) {
  const setup = amount(preview.lines, 'setup');
  const infrastructure = amount(preview.lines, 'infrastructure');
  const credits = amount(preview.lines, 'credits');
  // Linha só existe com preço > 0 ou uso no mês (e nunca em snapshot anterior à cobrança de imagem).
  const image = preview.lines.find((line) => line.key === 'image_ia');
  const rows = [
    ['Receita bruta', preview.gross_cents],
    ['Ajustes da base', -preview.refund_cents || 0],
    [`Percentual (${humanPercent(preview.applied_bps)})`, preview.fee_cents],
    ['Infraestrutura', infrastructure],
    [`Consultas Sonar (${preview.sonar_units})`, preview.sonar_cents],
    ...(image ? [[`Imagens IA (${image.quantity ?? 0})`, image.amount_cents] as const] : []),
    ['Implantação', setup],
    ['Créditos', credits || (-preview.credit_cents || 0)],
  ] as const;
  return (
    <dl className="space-y-2">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4 text-sm">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="tabular-nums">{fmtBRL(value / 100)}</dd>
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-4 border-t pt-3 font-semibold">
        <dt className="text-base">{preview.total_cents < 0 ? 'Crédito a favor da organização' : 'Total a cobrar'}</dt>
        <dd className="text-2xl tabular-nums tracking-tight">{fmtBRL(Math.abs(preview.total_cents) / 100)}</dd>
      </div>
      {cancelled && cancelled.count > 0 && (
        <p className="text-xs text-muted-foreground">
          {cancelled.count} {cancelled.count === 1 ? 'venda cancelada' : 'vendas canceladas'} no mês ({fmtBRL(cancelled.gross_cents / 100)}) fora da receita bruta.
          Devoluções de vendas pagas aparecem em Ajustes da base.
        </p>
      )}
    </dl>
  );
}

/** ADR-0193 D-4: ponte entre o faturamento da loja (relatório) e o bruto do snapshot. Só com demonstrativo
 *  fechado; tudo vem do snapshot e do relatório, sem recalcular a cobrança. Snapshot antigo não traz cupons. */
function CouponBridge({ snapshotGross, coupon, storeGross }: { snapshotGross: number; coupon: number | null | undefined; storeGross: number | null }) {
  const diff = storeGross == null ? null : storeGross - snapshotGross;
  return (
    <div role="group" className="space-y-2 rounded-lg bg-muted/40 p-3 text-sm" aria-label="Ponte para o faturamento da loja">
      <dl className="space-y-2">
      <div className="flex justify-between gap-4">
        <dt className="text-muted-foreground">Cupons do vendedor no mês</dt>
        <dd className="text-right tabular-nums">{coupon == null ? 'Snapshot sem detalhamento de cupons' : fmtBRL(coupon / 100)}</dd>
      </div>
      {diff !== null && (
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Diferença para o faturamento da loja</dt>
          <dd className="font-medium tabular-nums">{diff > 0 ? '+' : diff < 0 ? '−' : ''}{fmtBRL(Math.abs(diff) / 100)}</dd>
        </div>
      )}
      </dl>
      <p className="text-xs text-muted-foreground">
        A diferença para o faturamento da loja das páginas anteriores vem de cupons do vendedor e ajustes posteriores ao fechamento.
      </p>
    </div>
  );
}

export function OrgBilling({ orgId, month }: Props) {
  const previewQuery = usePlatformPreview(orgId, month);
  const statementsQuery = usePlatformStatements(orgId);
  // Existência pela competência, não pela 1ª página da lista (com 21+ demonstrativos o antigo sumia).
  const statementDoMesQuery = usePlatformStatements(orgId, month);
  const termsQuery = usePlatformTerms(orgId);
  const close = useClosePlatformStatement();
  const [confirming, setConfirming] = useState(false);
  const [candidate, setCandidate] = useState<ReconciliationCandidate | null>(null);
  const [gerandoMes, setGerandoMes] = useState<string | null>(null);
  const completedMonth = useMemo(() => month < currentFortalezaMonth(), [month]);
  const preview = previewQuery.data;
  const current = useMemo(
    () => latestTerm(termsQuery.data?.rows ?? []),
    [termsQuery.data],
  );

  const statementDoMes = (statementDoMesQuery.data?.rows ?? []).find((row) => row.month === month) ?? null;
  // Relatório (cálculo pesado) só para a ponte de cupons, que só existe com o mês fechado.
  const reportQuery = useMonthlyReport(orgId, month, Boolean(statementDoMes));
  // Fechar só com a ausência de demonstrativo CONFIRMADA: carregando ou erro não é "mês aberto".
  const estadoMes: 'carregando' | 'erro' | 'fechado' | 'aberto' = statementDoMes ? 'fechado'
    : statementDoMesQuery.isError ? 'erro'
    : statementDoMesQuery.isLoading || !statementDoMesQuery.data ? 'carregando' : 'aberto';
  const canClose = Boolean(preview?.terms && preview.blockers.length === 0 && completedMonth && estadoMes === 'aberto');
  async function gerarRelatorio(mes: string) {
    setGerandoMes(mes);
    try {
      await baixarRelatorioMensal(orgId, mes);
      toast.success('Relatório mensal gerado.');
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'Não foi possível gerar o relatório mensal.');
    } finally {
      setGerandoMes(null);
    }
  }

  async function confirmClose() {
    if (!preview || !canClose) return;
    try {
      await close.mutateAsync({
        org_id: orgId,
        month,
        expected_revision: preview.revision,
      });
      setConfirming(false);
      toast.success('Demonstrativo fechado.');
    } catch (caught) {
      const error = caught as PlatformAdminError & { status?: number };
      if (error.code === 'conflict' || error.status === 409) {
        setConfirming(false);
        await previewQuery.refetch();
        toast.error('A prévia mudou. Revise os novos valores e confirme novamente.');
        return;
      }
      toast.error(error instanceof Error ? error.message : 'Não foi possível fechar o demonstrativo.');
    }
  }

  if (previewQuery.isLoading || termsQuery.isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-14 rounded-lg" />
        <Skeleton className="h-14 rounded-lg" />
        <Skeleton className="h-14 rounded-lg" />
      </div>
    );
  }

  if (previewQuery.isError || termsQuery.isError || !preview) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
        <span>Não foi possível carregar a cobrança.</span>
        <Button variant="outline" size="sm" onClick={() => { void previewQuery.refetch(); void termsQuery.refetch(); }}>
          Tentar novamente
        </Button>
      </div>
    );
  }

  const state = previewState(preview, completedMonth);

  const termsForm = (
    <CommercialTermsForm
      orgId={orgId}
      current={current}
      onSaved={() => {
        void previewQuery.refetch();
        void termsQuery.refetch();
        toast.success('✓ Condições salvas');
      }}
    />
  );
  const lojaGross = reportQuery.data?.summary.current.gross_cents ?? null;
  // Competência fechada fora da 1ª página continua com o botão do relatório na lista (achado Codex).
  const fechados = statementsQuery.data?.rows ?? [];
  const listaFechados = statementDoMes && !fechados.some((row) => row.month === statementDoMes.month)
    ? [statementDoMes, ...fechados]
    : fechados;

  return (
    <div className="space-y-4">
      {/* Sem primeiro contrato, o cadastro é a ação necessária: sobe para o topo. */}
      {!preview.terms && termsForm}

      <Card size="sm">
        <CardContent>
          <div className="min-w-0 space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Cobrança · competência</p>
            <p className="font-heading text-lg font-semibold leading-tight">{mesPorExtenso(month)}</p>
            <div className="flex flex-wrap items-center gap-2">
              {statementDoMesQuery.isError
                ? <StatusPill tone="warning">Estado do fechamento indisponível</StatusPill>
                : statementDoMes
                  ? <StatusPill tone="success">Demonstrativo fechado em {diaMesBr(statementDoMes.closed_at)}</StatusPill>
                  : statementDoMesQuery.isLoading ? null : <StatusPill tone="neutral">Demonstrativo em aberto</StatusPill>}
            </div>
            <p className="text-xs text-muted-foreground">
              Fechamento automático: dia 01, às 06h (Brasília), da competência anterior. Org com pendência fica aberta.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <CardTitle>{statementDoMes ? 'Demonstrativo' : 'Prévia de cobrança'} · {mesPorExtenso(month)}</CardTitle>
              <CardDescription>
                {statementDoMes
                  ? <StatusPill tone="success">Fechado em {diaMesBr(statementDoMes.closed_at)}</StatusPill>
                  : estadoMes === 'carregando' ? <StatusPill tone="neutral">Verificando o fechamento da competência…</StatusPill>
                  : estadoMes === 'erro' ? <StatusPill tone="warning">Fechamento indisponível</StatusPill>
                  : <StatusPill tone={state.tone}>{state.label}</StatusPill>}
              </CardDescription>
            </div>
            {estadoMes === 'erro' && (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
                <span>Não foi possível confirmar o fechamento da competência.</span>
                <Button variant="outline" size="sm" className="max-sm:min-h-11" onClick={() => void statementDoMesQuery.refetch()}>Tentar novamente</Button>
              </div>
            )}
            {estadoMes === 'aberto' && (
              <Button
                className="max-sm:min-h-11"
                disabled={!canClose || close.isPending}
                title={canClose ? undefined : state.label}
                onClick={() => setConfirming(true)}
              >
                Fechar demonstrativo
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Canceladas ao vivo só na prévia: no snapshot congelado mentiriam sobre o que foi cobrado (Codex). */}
          <Composition preview={statementDoMes ?? preview} cancelled={statementDoMes ? undefined : preview.cancelled} />
          {statementDoMes && (
            <CouponBridge snapshotGross={statementDoMes.gross_cents} coupon={statementDoMes.seller_coupon_cents} storeGross={lojaGross} />
          )}
          {!statementDoMes && preview.blockers.length > 0 && (
            <div className="space-y-2" aria-label="Pendências da cobrança">
              {preview.blockers.map((blocker, index) => {
                const reconciliation = candidateFrom(preview, index);
                return (
                  <div key={`${blocker.code}-${blocker.sale_id ?? index}`} className="flex flex-col gap-3 rounded-xl border border-warning/40 bg-warning/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <span className="flex items-start gap-2 text-sm">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                      <span>
                        {blocker.message}
                        {blocker.order_ref && (
                          <span className="block text-xs text-muted-foreground">Pedido {blocker.order_ref}</span>
                        )}
                      </span>
                    </span>
                    {reconciliation && (
                      <Button variant="outline" size="sm" className="max-sm:min-h-11 max-sm:self-start" onClick={() => setCandidate(reconciliation)}>
                        Conciliar devolução
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Demonstrativos fechados</CardTitle>
          <CardDescription>O relatório mensal do cliente é gerado a partir do demonstrativo fechado de cada mês.</CardDescription>
        </CardHeader>
        <CardContent>
          {statementsQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-14 rounded-lg" />
              <Skeleton className="h-14 rounded-lg" />
            </div>
          ) : statementsQuery.isError ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
              <span>Não foi possível carregar os demonstrativos.</span>
              <Button variant="outline" size="sm" onClick={() => statementsQuery.refetch()}>Tentar novamente</Button>
            </div>
          ) : listaFechados.length === 0 ? (
            <EmptyState icon={FileText} title="Nenhum demonstrativo fechado" />
          ) : (
            <ul className="space-y-2">
              {listaFechados.map((statement) => (
                <li key={statement.id} className="flex flex-col gap-3 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-medium">{mesPorExtenso(statement.month)}</p>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      Total: {fmtBRL(statement.total_cents / 100)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <Button
                      variant="outline"
                      size="sm"
                      className="max-sm:min-h-11"
                      disabled={gerandoMes !== null}
                      aria-label={`Gerar relatório mensal de ${mesPorExtenso(statement.month)}`}
                      onClick={() => void gerarRelatorio(statement.month)}
                    >
                      {gerandoMes === statement.month ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <FileText className="h-4 w-4" aria-hidden />}
                      {gerandoMes === statement.month ? 'Gerando relatório…' : 'Gerar relatório mensal'}
                    </Button>
                    <BotaoExportar
                      montarReport={() => buildBillingReport(statement)}
                      temKpis
                      totalLinhas={statement.lines.length}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <UnitPricesForm
        orgId={orgId}
        rows={termsQuery.data?.rows ?? []}
        onSaved={() => {
          void previewQuery.refetch();
          void termsQuery.refetch();
          toast.success('✓ Preços por unidade valendo a partir de agora');
        }}
      />

      {preview.terms && termsForm}

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent processando={close.isPending} rotuloProcessando="Fechando demonstrativo">
          <DialogHeader>
            <DialogTitle>Confirmar fechamento de {mesPorExtenso(month)}</DialogTitle>
            <DialogDescription>
              Depois de fechado, o demonstrativo não pode ser reaberto. Confira a composição antes de continuar.
            </DialogDescription>
          </DialogHeader>
          <Composition preview={preview} cancelled={preview.cancelled} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={close.isPending}>Cancelar</Button>
            <Button onClick={confirmClose} disabled={close.isPending}>
              {close.isPending ? 'Fechando…' : 'Confirmar fechamento'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <RevenueReconciliation
        orgId={orgId}
        month={month}
        candidate={candidate}
        onClose={() => setCandidate(null)}
        onDone={() => {
          setCandidate(null);
          void previewQuery.refetch();
        }}
      />
    </div>
  );
}
