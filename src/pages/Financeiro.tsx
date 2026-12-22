import { useMemo, useState } from 'react';
import { useJanela } from '@/hooks/useJanela';
import { Link } from 'react-router-dom';
import { Wallet, RefreshCw, Receipt, Percent, RotateCcw, CheckCircle2, ChevronRight, CalendarClock, ArrowUp, ArrowDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fmtBRL } from '@/lib/formato';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { useResumoVendas } from '@/hooks/useResumoVendas';
import { AoVivo } from '@/components/ui/ao-vivo';
import { useCustos } from '@/hooks/useCustos';
import { useVendasPendentes } from '@/hooks/useVendasPendentes';
import { montarPesoResolver } from '@/lib/custos';
import { agruparPendentes, saldoPendente } from '@/lib/saldo-pendente';
import { escreverEstadoFin, type StatusFin } from '@/lib/financeiro-detalhe-url';
import { periodoToParams, janelaAnterior, rotuloAnterior, type Periodo, type PeriodoDias } from '@/lib/metricas';
import { agruparPorPeriodo, formatProximaLiberacao } from '@/lib/resumo-vendas';
import { GraficoEvolucao } from '@/components/financeiro/grafico-evolucao';
import { BotaoExportar } from '@/components/export/botao-exportar';
import { buildFinanceiroReport } from '@/lib/export/adapters';
import { CanalTabs } from '@/components/canal-tabs';
import { useCanalAtivo } from '@/hooks/useCanalAtivo';
import { KpiCard, KpiInfoButton } from '@/components/ui/kpi-card';

export default function Financeiro() {
  const [periodo, setPeriodo] = useState<Periodo>({ tipo: 'preset', dias: 30 });
  const { canal: canalAtivo, setCanal, habilitados } = useCanalAtivo();
  const { janela, agora, avancar } = useJanela(periodo);
  const { resumo: r, isFetching, refetch, erroMensagem, dataUpdatedAt, carregado } = useResumoVendas(janela, canalAtivo);
  const janelaAnt = useMemo(() => janelaAnterior(janela, periodo), [janela, periodo]);
  const { resumo: rAnt, carregado: carregadoAnt } = useResumoVendas(janelaAnt, canalAtivo);

  // ADR-0230: a sacar e a liberar somam a fila inteira, de vendas de qualquer data.
  const pendentesQ = useVendasPendentes(canalAtivo);
  const custosQ = useCustos();
  const pedidosPendentes = useMemo(
    () => (pendentesQ.data ? agruparPendentes(pendentesQ.data, undefined, montarPesoResolver(custosQ.data)) : null),
    [pendentesQ.data, custosQ.data],
  );
  const saldo = useMemo(() => (pedidosPendentes ? saldoPendente(pedidosPendentes, agora) : null), [pedidosPendentes, agora]);
  const linkPendentes = (valores: StatusFin[]) => `/financeiro/detalhe?${escreverEstadoFin(
    new URLSearchParams({ escopo: 'pendentes', ...(canalAtivo !== 'todos' && { canal: canalAtivo }) }), { filtros: { lib: { valores, negar: false } } },
  )}`;

  const delta = (atual: number, anterior: number): { texto: string; trend: 'up' | 'down' | 'neutral' } => {
    if (!carregado || !carregadoAnt) return { texto: '—', trend: 'neutral' };
    if (anterior === 0) return { texto: atual > 0 ? `${rotuloAnterior(periodo)}: zero` : '—', trend: atual > 0 ? 'up' : 'neutral' };
    const p = ((atual - anterior) / Math.abs(anterior)) * 100;
    const trend = p > 0.5 ? 'up' : p < -0.5 ? 'down' : 'neutral';
    return { texto: `${p >= 0 ? '+' : ''}${Math.round(p)}% ${rotuloAnterior(periodo)}`, trend };
  };
  const horaAtualizacao = dataUpdatedAt
    ? new Date(dataUpdatedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : null;

  const pctRetido = r.bruto > 0 ? (r.descontos / r.bruto) * 100 : 0;
  const queryDetalhe = new URLSearchParams(periodoToParams(periodo)).toString();
  const podeDetalhar = r.pedidos > 0;

  const heroDelta = delta(r.liquido, rAnt.liquido);
  const HeroDeltaBar = () => (
    <div className={cn('mt-0.5 flex items-center gap-0.5 text-xs',
      heroDelta.trend === 'up' ? 'text-success' : heroDelta.trend === 'down' ? 'text-destructive' : 'text-muted-foreground')}>
      {heroDelta.trend === 'up' ? <ArrowUp className="h-3 w-3" /> : heroDelta.trend === 'down' ? <ArrowDown className="h-3 w-3" /> : null}
      {heroDelta.texto}
    </div>
  );

  const passo = periodo.tipo === 'hoje' || (periodo.tipo === 'preset' && periodo.dias <= 31) ? 'dia'
    : periodo.tipo === 'range'
      ? (!janela.desde || !janela.ate ? 'dia' : ((Date.parse(janela.ate) - Date.parse(janela.desde)) / 86_400_000 <= 31 ? 'dia' : 'semana'))
      : 'semana';
  const serie = useMemo(() => agruparPorPeriodo(r.vendas, passo), [r.vendas, passo]);

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title="Financeiro"
        subtitle="Vendas, líquido recebido e o que o Mercado Livre retém — por período."
        actions={
          <div className="flex items-center gap-3">
            <AoVivo isFetching={isFetching} />
            <BotaoExportar
              disabled={!carregado || !saldo || pendentesQ.isError} // o relatório não leva o período anterior
              temKpis
              montarReport={(config) =>
                buildFinanceiroReport({ r, saldo: saldo!, serie, periodo, config })
              }
            />
            <Button variant="outline" size="sm" onClick={() => { avancar(); refetch(); pendentesQ.refetch(); }} disabled={isFetching}>
              <RefreshCw className={cn('mr-1.5 h-4 w-4', isFetching && 'animate-spin')} />
              {isFetching ? 'Atualizando…' : 'Atualizar'}
            </Button>
          </div>
        }
      />

      <CanalTabs canal={canalAtivo} onCanal={setCanal} habilitados={habilitados} className="mb-3" />

      {erroMensagem && (
        <div className="mb-4 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-enter">
          {erroMensagem} Clique em Atualizar para tentar de novo.
        </div>
      )}

      {pendentesQ.isError && (
        <div role="alert" className="mb-4 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          Falha ao ler o saldo a sacar. Clique em Atualizar para tentar de novo.
        </div>
      )}

      {/* Seletor de período */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Vendas aprovadas em</span>
        <div className="flex gap-1">
          <Button
            size="sm"
            variant={periodo.tipo === 'hoje' ? 'default' : 'outline'}
            className="h-7 px-2.5 text-xs"
            onClick={() => setPeriodo({ tipo: 'hoje' })}
          >
            Hoje
          </Button>
          {([7, 30, 90] as PeriodoDias[]).map((d) => (
            <Button
              key={d}
              size="sm"
              variant={periodo.tipo === 'preset' && periodo.dias === d ? 'default' : 'outline'}
              className="h-7 px-2.5 text-xs"
              onClick={() => setPeriodo({ tipo: 'preset', dias: d })}
            >
              {d} dias
            </Button>
          ))}
          <Button
            size="sm"
            variant={periodo.tipo === 'range' ? 'default' : 'outline'}
            className="h-7 px-2.5 text-xs"
            onClick={() => setPeriodo((p) =>
              p.tipo === 'range' ? p : { tipo: 'range', desde: '', ate: '' })}
          >
            Personalizado
          </Button>
        </div>
        {periodo.tipo === 'range' && (
          <div className="flex items-center gap-1.5">
            <Input
              type="date" value={periodo.desde} max={periodo.ate || undefined}
              className="h-7 w-[9.5rem] text-xs"
              onChange={(e) => setPeriodo((p) => p.tipo === 'range' ? { ...p, desde: e.target.value } : p)}
            />
            <span className="text-xs text-muted-foreground">até</span>
            <Input
              type="date" value={periodo.ate} min={periodo.desde || undefined}
              className="h-7 w-[9.5rem] text-xs"
              onChange={(e) => setPeriodo((p) => p.tipo === 'range' ? { ...p, ate: e.target.value } : p)}
            />
          </div>
        )}
        {isFetching ? (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
            Atualizando…
          </span>
        ) : horaAtualizacao ? (
          <span className="text-xs text-muted-foreground">Atualizado às {horaAtualizacao}</span>
        ) : null}
      </div>

      {/* Destaque: líquido das vendas */}
      <div className="mb-4 grid grid-cols-1 gap-3 lg:grid-cols-3">
        {podeDetalhar ? (
          <Link
            to={{ pathname: '/financeiro/detalhe', search: queryDetalhe }}
            className="group block cursor-pointer rounded-lg border bg-[image:var(--brand-gradient-soft)] px-4 py-4 shadow-sm outline-none ring-offset-background transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Líquido das vendas — ver composição"
          >
            <div className="mb-1 flex items-center justify-between gap-1.5 text-xs text-success">
              <span className="flex items-center gap-1.5">
                <Wallet className="h-4 w-4 shrink-0" /> Líquido das vendas (você recebe)
                <KpiInfoButton infoKey="Líquido das vendas (você recebe)" />
              </span>
              <span className="flex items-center gap-0.5 text-muted-foreground">
                Ver detalhe <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </div>
            <div className="text-3xl font-bold tabular-nums text-success">{fmtBRL(r?.liquido ?? 0)}</div>
            <HeroDeltaBar />
            <div className="mt-1 text-xs text-muted-foreground">
              de {fmtBRL(r?.bruto ?? 0)} faturados — {pctRetido.toFixed(1).replace('.', ',')}% retido pelo ML
            </div>
          </Link>
        ) : (
          <div className="rounded-lg border bg-[image:var(--brand-gradient-soft)] px-4 py-4 shadow-sm">
            <div className="mb-1 flex items-center gap-1.5 text-xs text-success">
              <Wallet className="h-4 w-4 shrink-0" /> Líquido das vendas (você recebe)
              <KpiInfoButton infoKey="Líquido das vendas (você recebe)" />
            </div>
            <div className="text-3xl font-bold tabular-nums text-success">{fmtBRL(r?.liquido ?? 0)}</div>
            <HeroDeltaBar />
            <div className="mt-1 text-xs text-muted-foreground">
              de {fmtBRL(r?.bruto ?? 0)} faturados — {pctRetido.toFixed(1).replace('.', ',')}% retido pelo ML
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:col-span-2">
          <KpiCard size="compact" icon={Receipt} label="Faturamento bruto" value={fmtBRL(r?.bruto ?? 0)} delta={delta(r.bruto, rAnt.bruto).texto} deltaTrend={delta(r.bruto, rAnt.bruto).trend} />
          <KpiCard size="compact" icon={Percent} label="Taxas e frete (ML)" value={fmtBRL(r?.descontos ?? 0)} tom="warning" hint={`comissão ${fmtBRL(r?.comissao ?? 0)} · frete ${fmtBRL(r?.frete ?? 0)}`} />
          <KpiCard size="compact" icon={RotateCcw} label="Estornos" value={fmtBRL(r?.estornos ?? 0)} tom="danger" hint="devoluções e reembolsos do período" />
        </div>
      </div>

      {/* Caixa: a sacar e a liberar não seguem o período (ADR-0230); não é o saldo do MP. */}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiCard
          size="compact"
          icon={Wallet}
          label="Liberado a sacar"
          value={saldo ? fmtBRL(saldo.aSacar) : '—'}
          loading={pendentesQ.isLoading}
          to={linkPendentes(['liberado'])}
          tom="success"
          hint="vendas de qualquer data, ainda não marcadas como sacadas"
        />
        <KpiCard
          size="compact"
          icon={CalendarClock}
          label="A liberar"
          value={saldo ? fmtBRL(saldo.aLiberar) : '—'}
          loading={pendentesQ.isLoading}
          to={linkPendentes(['aliberar', 'sem_data'])}
          tom="warning"
          hint={!saldo ? undefined : saldo.proximaLiberacao
            ? formatProximaLiberacao(saldo.proximaLiberacao)
            : saldo.semData > 0 ? 'sem data informada pelo Mercado Pago' : 'nada pendente de liberação'}
        />
        <KpiCard
          size="compact"
          icon={CheckCircle2}
          label="Já sacado no período"
          value={fmtBRL(Math.max(0, (r?.liberado ?? 0) - (r?.aSacar ?? 0)))}
          hint="marcado como sacado no Detalhe do líquido"
        />
      </div>

      <div className="mt-6 rounded-lg border bg-card p-4 shadow-sm">
        <div className="mb-2 text-sm font-medium">Evolução do líquido ({passo === 'dia' ? 'por dia' : 'por semana'})</div>
        <GraficoEvolucao serie={serie} />
      </div>

      <p className="mt-6 text-xs text-muted-foreground">
        O "líquido" é o que sobra da venda depois das taxas do ML/Mercado Pago e do frete; "liberado
        a sacar" e "a liberar" somam vendas de qualquer data que você ainda não marcou como sacadas.
        Não são o saldo do Mercado Pago: fatura do Mercado Livre, retenção por reclamação e frete pago
        pelo comprador ficam fora. Confira o disponível no app do Mercado Pago antes de sacar.
        {saldo != null && saldo.semData > 0 && ` "A liberar" inclui ${fmtBRL(saldo.semData)} sem data informada.`}
      </p>
    </div>
  );
}
