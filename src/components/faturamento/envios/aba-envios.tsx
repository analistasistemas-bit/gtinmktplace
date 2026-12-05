// ADR-0217: aba Envios (reputação, horário de despacho e vendas por situação do prazo).
// Valor vazio = '—', como nas demais abas do Faturamento (idioma herdado, não travessão de prosa).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ExternalLink, Inbox, Truck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import { CarregandoMarca } from '@/components/ui/carregando-marca';
import { ThumbAmpliavel } from '@/components/faturamento/pilha-thumbs';
import { Contador } from '@/components/faturamento/posvenda/lista-reclamacoes';
import { useProdutosPedidos } from '@/hooks/usePosvenda';
import { useContaEnvios, useMarcarEnviosVisto, useVendasEnvio, type ContaEnvios, type VendaEnvio } from '@/hooks/useEnvios';
import { urlVendaML } from '@/lib/ml-status';
import { rotuloReputacao } from '@/lib/pulse-formato';
import {
  DIAS, NIVEIS, ROTULO_DIA, diaHoraBrt, indiceDiaBrt, pct, situacaoDespacho, type Agenda, type Situacao,
} from '../../../../supabase/functions/_shared/envios/regras';

type Filtro = Exclude<Situacao, 'cancelado'> | 'punidas';

const SITUACAO: Record<Situacao, { rotulo: string; tom: StatusTone }> = {
  sem_prazo: { rotulo: 'Lendo o prazo', tom: 'neutral' },
  no_prazo: { rotulo: 'No prazo', tom: 'info' },
  vence_hoje: { rotulo: 'Vence hoje', tom: 'warning' },
  atrasado_nao_despachado: { rotulo: 'Atrasado, não despachado', tom: 'danger' },
  entregue_no_prazo: { rotulo: 'Entregue no prazo', tom: 'success' },
  fora_do_horario: { rotulo: 'Entregue fora do horário', tom: 'danger' },
  fora_do_dia: { rotulo: 'Entregue fora do dia', tom: 'danger' },
  cancelado: { rotulo: 'Cancelada', tom: 'neutral' },
};

// Cores do termômetro do Mercado Livre (o vendedor reconhece do painel); o texto ao lado carrega a informação.
const COR_NIVEL: Record<string, string> = {
  '1_red': '#e5484d', '2_orange': '#f59e0b', '3_yellow': '#facc15', '4_light_green': '#a3d977', '5_green': '#2f9e66',
};

const ehPunida = (v: VendaEnvio) => v.sla_status === 'delayed';

function CartaoReputacao({ conta }: { conta: ContaEnvios | null }) {
  const nivel = conta?.reputacao_nivel ?? null;
  const m = conta?.reputacao?.metrics ?? {};
  const periodo = (m.delayed_handling_time?.period ?? '60 days').replace('days', 'dias');
  const linhas: Array<[string, { rate?: number; value?: number } | undefined, boolean]> = [
    ['Envios atrasados', m.delayed_handling_time, true],
    ['Reclamações', m.claims, false],
    ['Cancelamentos', m.cancellations, false],
  ];
  return (
    <section aria-labelledby="envios-reputacao" className="rounded-lg border bg-card p-4">
      <h3 id="envios-reputacao" className="text-sm font-semibold">{conta?.reputacao ? rotuloReputacao(nivel) : 'Reputação ainda não lida'}</h3>
      <div className="mt-2 flex gap-1" role="img" aria-label={rotuloReputacao(nivel)}>
        {NIVEIS.map((n) => (
          <span key={n} className={cn('h-2.5 flex-1 rounded-sm', n === nivel ? 'ring-1 ring-foreground/20' : 'opacity-25')}
            style={{ backgroundColor: COR_NIVEL[n] }} />
        ))}
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
        {linhas.map(([rotulo, met, destaque]) => (
          <div key={rotulo}>
            <dt className="text-muted-foreground">{rotulo}</dt>
            <dd className={cn('tabular-nums', destaque ? 'text-base font-semibold' : 'text-sm font-medium')}>
              {met?.value ?? '—'}{met?.rate != null && <span className="ml-1 text-xs font-normal text-muted-foreground">({pct(met.rate)})</span>}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[11px] text-muted-foreground">Medido pelo Mercado Livre nos últimos {periodo}.</p>
    </section>
  );
}

function FaixaAgenda({ agenda, agora }: { agenda: Agenda | null; agora: Date }) {
  if (!agenda) {
    return (
      <section className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
        <h3 className="mb-1 text-sm font-semibold text-foreground">Horário de despacho</h3>
        O horário vale para envios por Agências e Correios. A leitura acontece todo dia às 07:00; Full e Coleta ficam fora.
      </section>
    );
  }
  const hoje = DIAS[indiceDiaBrt(agora)];
  const d = agenda.dias[hoje];
  const proximo = DIAS.slice(indiceDiaBrt(agora) + 1).find((x) => agenda.dias[x].work);
  return (
    <section aria-labelledby="envios-agenda" className="rounded-lg border bg-card p-4">
      <h3 id="envios-agenda" className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Hoje ({ROTULO_DIA[hoje]})</h3>
      {d.work ? (
        <>
          <p className="mt-1 text-sm">Levar à agência até <strong className="text-2xl font-semibold tabular-nums">{d.limite}</strong></p>
          <p className="text-xs text-muted-foreground">Vendas até {d.corte} saem hoje.</p>
        </>
      ) : (
        <p className="mt-1 text-sm">Sem despacho hoje.{proximo && ` Próximo: ${ROTULO_DIA[proximo]}, levar até ${agenda.dias[proximo].limite}.`}</p>
      )}
      <ul className="mt-3 flex flex-wrap gap-1.5 text-xs" aria-label="Horário da semana">
        {DIAS.map((x) => (
          <li key={x} className={cn('rounded-md border px-2 py-0.5 tabular-nums',
            x === hoje && 'border-primary bg-primary/10', !agenda.dias[x].work && 'text-muted-foreground')}>
            {ROTULO_DIA[x]} {agenda.dias[x].work ? agenda.dias[x].limite : '—'}
          </li>
        ))}
      </ul>
    </section>
  );
}

function LinhaVenda({ v, situacao, nova, produto }: {
  v: VendaEnvio; situacao: Situacao; nova: boolean; produto?: { fotoPath?: string | null; titulo?: string | null };
}) {
  const s = SITUACAO[situacao];
  const titulo = produto?.titulo ?? v.titulo;
  return (
    <div className={cn('flex flex-col gap-2 rounded-lg border bg-card p-3 sm:flex-row sm:items-center', nova && 'border-destructive/50 ring-1 ring-destructive/30')}>
      <div className="flex min-w-0 flex-1 gap-3">
        <ThumbAmpliavel path={produto?.fotoPath ?? null} titulo={titulo ?? null} size={40} />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{titulo ?? 'Produto'}</p>
          <a className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:underline"
            target="_blank" rel="noreferrer" href={urlVendaML(v.pack_id ?? v.order_id)}>
            Venda #{v.order_id}<ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 text-xs sm:w-56">
        <dt className="text-muted-foreground">Prazo</dt><dd className="tabular-nums">{v.prazo ? diaHoraBrt(v.prazo) : '—'}</dd>
        <dt className="text-muted-foreground">Entregue</dt><dd className="tabular-nums">{v.entregue_em ? diaHoraBrt(v.entregue_em) : '—'}</dd>
      </dl>
      <div className="flex flex-wrap items-center gap-1.5 sm:w-56 sm:justify-end">
        {nova && <StatusPill tone="danger">Nova</StatusPill>}
        {ehPunida(v) && <StatusPill tone="danger" title="O Mercado Livre marcou o envio como atrasado">Punida</StatusPill>}
        <StatusPill tone={s.tom}>{s.rotulo}</StatusPill>
      </div>
    </div>
  );
}

export function AbaEnvios() {
  const vendasQ = useVendasEnvio();
  const contaQ = useContaEnvios();
  const marcar = useMarcarEnviosVisto();
  const agora = useMemo(() => new Date(), []);
  const [vistoAntes, setVistoAntes] = useState<string | null | undefined>(undefined);
  const [filtro, setFiltro] = useState<Filtro>('vence_hoje');
  const marcou = useRef(false);

  // Abrir a aba = ver: some o badge; as punições novas desde a visita anterior ficam destacadas no topo.
  useEffect(() => {
    if (marcou.current) return;
    marcou.current = true;
    marcar.mutate(undefined, { onSuccess: (v) => setVistoAntes(v), onError: () => setVistoAntes(null) });
  }, [marcar]);

  const linhas = useMemo(() => (vendasQ.data ?? []).map((v) => ({ v, s: situacaoDespacho(v, agora) })), [vendasQ.data, agora]);
  const ehNova = (v: VendaEnvio) => ehPunida(v) && !v.historico && !!v.detectada_em && vistoAntes !== undefined
    && (vistoAntes === null || Date.parse(v.detectada_em) > Date.parse(vistoAntes));
  const casa = (f: Filtro, l: { v: VendaEnvio; s: Situacao }) => (f === 'punidas' ? ehPunida(l.v) : l.s === f);
  const n = (f: Filtro) => linhas.filter((l) => casa(f, l)).length;
  const novas = linhas.filter((l) => ehNova(l.v));
  const visiveis = [...novas, ...linhas.filter((l) => casa(filtro, l) && !ehNova(l.v))]
    .sort((a, b) => Number(ehNova(b.v)) - Number(ehNova(a.v)) || (Date.parse(a.v.prazo ?? '') || 0) - (Date.parse(b.v.prazo ?? '') || 0));
  const produtos = useProdutosPedidos(visiveis.map((l) => l.v.order_id));
  const lendo = n('sem_prazo');

  if (vendasQ.isPending || contaQ.isPending) return <CarregandoMarca variante="compacta" rotulo="Carregando" mensagem="Lendo os envios…" />;
  if (vendasQ.isError || contaQ.isError) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
        Não foi possível carregar os envios: {((vendasQ.error ?? contaQ.error) as Error).message}
        <Button size="sm" variant="outline" onClick={() => { void vendasQ.refetch(); void contaQ.refetch(); }}>Tentar de novo</Button>
      </div>
    );
  }
  const conta = contaQ.data ?? null;
  const caixa = (titulo: string, subs: Array<[string, Filtro]>, destaque?: boolean) => (
    <div className={cn('space-y-0.5 rounded-lg border bg-card p-1.5', destaque && 'border-warning/40')}>
      <p className="px-2 py-1 text-sm font-medium">{titulo}</p>
      {subs.map(([r, f]) => <Contador key={f} rotulo={r} n={n(f)} ativo={filtro === f} onClick={() => setFiltro(f)} className="pl-5 text-xs" />)}
    </div>
  );

  return (
    <div className="space-y-4">
      {conta?.erro && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg bg-warning/10 p-2.5 text-xs text-warning">
          <AlertTriangle className="h-4 w-4" />{conta.erro}. Os envios pararam de atualizar
          {conta.sincronizado_em ? ` em ${diaHoraBrt(conta.sincronizado_em)}` : ''}.
          <Button asChild size="sm" variant="outline"><Link to="/configuracoes/canais">Ver canais</Link></Button>
        </div>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        <FaixaAgenda agenda={conta?.agenda ?? null} agora={agora} />
        <CartaoReputacao conta={conta} />
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {caixa('Ainda com vocês', [['No prazo', 'no_prazo'], ['Vence hoje', 'vence_hoje'], ['Atrasado, não despachado', 'atrasado_nao_despachado']], n('atrasado_nao_despachado') > 0)}
        {caixa('Entregues na agência', [['No prazo', 'entregue_no_prazo'], ['Fora do horário', 'fora_do_horario'], ['Fora do dia', 'fora_do_dia']])}
        <div className="space-y-0.5 rounded-lg border bg-card p-1.5">
          <p className="px-2 py-1 text-sm font-medium">Reputação</p>
          <Contador rotulo="Punidas em 60 dias" n={n('punidas')} ativo={filtro === 'punidas'} onClick={() => setFiltro('punidas')} className="pl-5 text-xs" />
        </div>
      </div>
      {!conta && (
        <p className="flex items-center gap-2 rounded-lg bg-info/10 p-2.5 text-xs text-info">
          <Truck className="h-4 w-4" />A primeira leitura dos prazos acontece na próxima varredura (de hora em hora, das 08:00 às 22:00).
        </p>
      )}
      {conta && lendo > 0 && (
        <p className="text-xs text-muted-foreground">{lendo === 1 ? '1 venda aguardando' : `${lendo} vendas aguardando`} a leitura do prazo no Mercado Livre.</p>
      )}
      {visiveis.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          <Inbox className="h-6 w-6" />
          {filtro === 'vence_hoje' ? 'Nenhuma venda vence hoje.' : 'Nenhuma venda neste filtro.'}
          {filtro !== 'atrasado_nao_despachado' && n('atrasado_nao_despachado') > 0 && (
            <Button size="sm" variant="outline" onClick={() => setFiltro('atrasado_nao_despachado')}>
              Ver {n('atrasado_nao_despachado')} atrasada(s) ainda não despachada(s)
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {visiveis.map(({ v, s }) => (
            <LinhaVenda key={v.order_id} v={v} situacao={s} nova={ehNova(v)} produto={produtos.get(v.order_id)} />
          ))}
        </div>
      )}
    </div>
  );
}
