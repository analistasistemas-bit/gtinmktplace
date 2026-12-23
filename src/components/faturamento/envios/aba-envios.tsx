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

type Filtro = Exclude<Situacao, 'cancelado'> | 'pode_afetar' | 'nao_afeta';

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

const ROTULO_ATRASO = {
  pode_afetar: 'Atrasos que podem afetar a reputação', nao_afeta: 'Atrasos que não afetam a reputação',
} as const;

const atrasou = (v: VendaEnvio) => v.sla_status === 'delayed';
// Ainda sem classificação conta como "pode afetar" (mesma régua do badge, `envios_badge`).
const podeAfetar = (v: VendaEnvio) => atrasou(v) && v.sem_impacto !== true;

/** O painel do ML conta envios; a lista mostra vendas. Os dois números lado a lado evitam a comparação errada. */
const vendasEnvios = (ls: Array<{ v: VendaEnvio }>) => {
  const e = new Set(ls.map((l) => l.v.shipping_id)).size;
  return `${ls.length === 1 ? '1 venda' : `${ls.length} vendas`} em ${e === 1 ? '1 envio' : `${e} envios`}`;
};

function CartaoReputacao({ conta }: { conta: ContaEnvios | null }) {
  const nivel = conta?.reputacao_nivel ?? null;
  const m = conta?.reputacao?.metrics ?? {};
  const dias = /(\d+)/.exec(m.delayed_handling_time?.period ?? '')?.[1] ?? '60';
  const linhas: Array<[string, { rate?: number; value?: number } | undefined, boolean]> = [
    ['Atrasos que afetaram', m.delayed_handling_time, true],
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
      <dl className="mt-3 grid grid-cols-1 gap-2 text-xs min-[420px]:grid-cols-3">
        {linhas.map(([rotulo, met, destaque]) => (
          <div key={rotulo} className="min-w-0">
            <dt className="text-muted-foreground">{rotulo}</dt>
            <dd className={cn('tabular-nums', destaque ? 'text-base font-semibold' : 'text-sm font-medium')}>
              {met?.value ?? '—'}{met?.rate != null && <span className="ml-1 text-xs font-normal text-muted-foreground">({pct(met.rate)})</span>}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[11px] text-muted-foreground">Medido pelo Mercado Livre nos últimos {dias} dias.</p>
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
  const i = indiceDiaBrt(agora);
  const proximo = [...DIAS.slice(i + 1), ...DIAS.slice(0, i)].find((x) => agenda.dias[x].work);
  return (
    <section aria-labelledby="envios-agenda" className="rounded-lg border bg-card p-4">
      <h3 id="envios-agenda" className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Hoje ({ROTULO_DIA[hoje]})</h3>
      {d.work ? (
        <>
          <p className="mt-1 text-sm text-muted-foreground">Levar à agência até</p>
          <p className="text-4xl font-semibold leading-tight tabular-nums">{d.limite}</p>
          <p className="text-xs text-muted-foreground">Vendas até {d.corte} saem hoje.</p>
        </>
      ) : (
        <p className="mt-1 text-sm">Sem despacho hoje.{proximo && ` Próximo: ${ROTULO_DIA[proximo]}, levar até ${agenda.dias[proximo].limite}.`}</p>
      )}
      <ul className="mt-3 flex flex-wrap gap-1.5 text-xs" aria-label="Horário da semana">
        {DIAS.map((x) => (
          <li key={x} aria-current={x === hoje ? 'date' : undefined} className={cn('rounded-md border px-2 py-0.5 tabular-nums',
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
  const atraso = atrasou(v);
  // Um destaque por linha: o selo do atraso já diz o essencial; a situação vira texto neutro ao lado.
  const tom: StatusTone = atraso ? 'neutral' : s.tom;
  return (
    <div className={cn('flex flex-col gap-2 rounded-lg border bg-card p-3 lg:flex-row lg:items-center', nova && 'border-destructive/60')}>
      <div className="flex min-w-0 flex-1 gap-3">
        <ThumbAmpliavel path={produto?.fotoPath ?? null} titulo={titulo ?? null} size={40} />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{titulo ?? 'Produto'}</p>
          <a className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:underline"
            target="_blank" rel="noreferrer" href={urlVendaML(v.pack_id ?? v.order_id)}>
            Venda #{v.order_id}<ExternalLink className="h-3 w-3" aria-hidden /><span className="sr-only">(abre em nova aba)</span>
          </a>
        </div>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-xs lg:w-52">
        <dt className="text-muted-foreground">Prazo</dt><dd className="text-sm font-medium tabular-nums">{v.prazo ? diaHoraBrt(v.prazo) : '—'}</dd>
        <dt className="text-muted-foreground">Entregue</dt><dd className="tabular-nums">{v.entregue_em ? diaHoraBrt(v.entregue_em) : '—'}</dd>
      </dl>
      <div className="flex flex-wrap items-center gap-1.5 lg:w-60 lg:justify-end">
        {atraso && (podeAfetar(v) ? (
          <StatusPill tone="danger" className="whitespace-nowrap" title="Estimativa: o número oficial está em Atrasos que afetaram">
            Atrasada · pode afetar
          </StatusPill>
        ) : (
          <StatusPill tone="info" className="whitespace-nowrap" title="Etiqueta impressa até o prazo e entrega no mesmo dia">
            Atrasada · não afeta
          </StatusPill>
        ))}
        <StatusPill tone={tom} className="whitespace-nowrap">{s.rotulo}</StatusPill>
      </div>
    </div>
  );
}

export function AbaEnvios() {
  const vendasQ = useVendasEnvio();
  const contaQ = useContaEnvios();
  const marcar = useMarcarEnviosVisto();
  // Relógio de 1 min: "vence hoje" e o horário do dia mudam com a aba aberta.
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 60_000); return () => clearInterval(t); }, []);
  // undefined = ainda marcando; null = 1ª visita; 'sem' = falhou (sem destaque, para não marcar tudo como nova).
  const [vistoAntes, setVistoAntes] = useState<string | null | undefined | 'sem'>(undefined);
  const [filtro, setFiltro] = useState<Filtro>('vence_hoje');
  const marcou = useRef(false);

  // Abrir a aba = ver: some o badge; os atrasos novos que podem afetar, desde a visita anterior ficam destacados no topo.
  // Só marca depois que a lista carregou: falha na leitura não zera o badge de punições nunca vistas.
  const carregou = vendasQ.isSuccess && vendasQ.isFetchedAfterMount;
  useEffect(() => {
    if (marcou.current || !carregou) return;
    marcou.current = true;
    // Cursor = última punição que esta tela mostrou; o que chegar depois continua contando no badge.
    const ate = (vendasQ.data ?? []).reduce<string | null>((m, v) =>
      podeAfetar(v) && !v.historico && v.detectada_em && (!m || v.detectada_em > m) ? v.detectada_em : m, null);
    marcar.mutate(ate, { onSuccess: (v) => setVistoAntes(v && Number.isFinite(Date.parse(v)) ? v : null), onError: () => setVistoAntes('sem') });
  }, [marcar, carregou, vendasQ.data]);

  const linhas = useMemo(() => (vendasQ.data ?? []).map((v) => ({ v, s: situacaoDespacho(v, agora) })), [vendasQ.data, agora]);
  const ehNova = (v: VendaEnvio) => podeAfetar(v) && !v.historico && !!v.detectada_em
    && vistoAntes !== undefined && vistoAntes !== 'sem'
    && (vistoAntes === null || Date.parse(v.detectada_em) > Date.parse(vistoAntes));
  const casa = (f: Filtro, l: { v: VendaEnvio; s: Situacao }) => (
    f === 'pode_afetar' ? podeAfetar(l.v) : f === 'nao_afeta' ? atrasou(l.v) && !podeAfetar(l.v) : l.s === f);
  const n = (f: Filtro) => linhas.filter((l) => casa(f, l)).length;
  // Pendentes: prazo mais próximo primeiro; entregues e atrasos: mais recentes primeiro.
  const sentido = filtro === 'no_prazo' || filtro === 'vence_hoje' || filtro === 'atrasado_nao_despachado' ? 1 : -1;
  const prazoMs = (v: VendaEnvio) => Date.parse(v.prazo ?? '') || 0;
  // Atrasos novos ficam num bloco próprio, com título: misturados à lista, pareciam furar o filtro.
  const novas = linhas.filter((l) => ehNova(l.v)).sort((a, b) => prazoMs(b.v) - prazoMs(a.v));
  const filtradas = linhas.filter((l) => !ehNova(l.v) && casa(filtro, l))
    .sort((a, b) => sentido * (prazoMs(a.v) - prazoMs(b.v)));
  const produtos = useProdutosPedidos([...novas, ...filtradas].map((l) => l.v.order_id));
  const rotuloFiltro = filtro === 'pode_afetar' || filtro === 'nao_afeta' ? ROTULO_ATRASO[filtro] : SITUACAO[filtro].rotulo;
  const lendo = n('sem_prazo');
  const atrasados = n('atrasado_nao_despachado');

  if (vendasQ.isPending || contaQ.isPending) return <CarregandoMarca variante="compacta" rotulo="Carregando" mensagem="Lendo os envios…" />;
  // Com dados em cache, uma releitura que falha não derruba a tela.
  if ((vendasQ.isError && !vendasQ.data) || (contaQ.isError && contaQ.data === undefined)) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
        Não foi possível carregar os envios. Confira a conexão e tente de novo.
        <Button size="sm" variant="outline" onClick={() => { void vendasQ.refetch(); void contaQ.refetch(); }}>Tentar de novo</Button>
      </div>
    );
  }
  const conta = contaQ.data ?? null;
  const caixa = (titulo: string, subs: Array<[string, Filtro]>, destaque?: boolean) => (
    <div role="group" aria-label={titulo} className={cn('space-y-0.5 rounded-lg border bg-card p-1.5', destaque && 'border-destructive/40')}>
      <p className="px-2 py-1 text-sm font-medium">{titulo}</p>
      {subs.map(([r, f]) => <Contador key={f} rotulo={r} n={n(f)} ativo={filtro === f} onClick={() => setFiltro(f)} className="pl-5 text-xs" />)}
    </div>
  );

  return (
    <div className="space-y-4">
      {conta?.erro && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg bg-warning/10 p-2.5 text-xs text-warning">
          <AlertTriangle className="h-4 w-4" aria-hidden />{conta.erro}. Os envios pararam de atualizar
          {conta.sincronizado_em ? ` em ${diaHoraBrt(conta.sincronizado_em)}` : ''}.
          <Button asChild size="sm" variant="outline"><Link to="/configuracoes/canais">Ver canais</Link></Button>
        </div>
      )}
      <div className="grid gap-3 lg:grid-cols-[3fr_2fr]">
        <FaixaAgenda agenda={conta?.agenda ?? null} agora={agora} />
        <CartaoReputacao conta={conta} />
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {caixa('Ainda com vocês', [['No prazo', 'no_prazo'], ['Vence hoje', 'vence_hoje'], ['Atrasado, não despachado', 'atrasado_nao_despachado']], atrasados > 0)}
        {caixa('Entregues na agência', [['No prazo', 'entregue_no_prazo'], ['Fora do horário', 'fora_do_horario'], ['Fora do dia', 'fora_do_dia']])}
        <div role="group" aria-label="Atrasos em 60 dias" className="space-y-0.5 rounded-lg border bg-card p-1.5">
          <p className="px-2 py-1 text-sm font-medium">Atrasos em 60 dias</p>
          <Contador rotulo="Podem afetar a reputação" n={n('pode_afetar')} ativo={filtro === 'pode_afetar'} onClick={() => setFiltro('pode_afetar')} className="pl-5 text-xs" />
          <Contador rotulo="Não afetam" n={n('nao_afeta')} ativo={filtro === 'nao_afeta'} onClick={() => setFiltro('nao_afeta')} className="pl-5 text-xs" />
        </div>
      </div>
      {!conta && (
        <p className="flex items-center gap-2 rounded-lg bg-info/10 p-2.5 text-xs text-info">
          <Truck className="h-4 w-4" aria-hidden />A primeira leitura dos prazos acontece na próxima varredura (de hora em hora, das 08:00 às 22:00).
        </p>
      )}
      {filtro !== 'atrasado_nao_despachado' && atrasados > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg bg-destructive/10 p-2.5 text-xs text-destructive">
          <AlertTriangle className="h-4 w-4" aria-hidden />
          {atrasados === 1 ? '1 venda passou do prazo e ainda não foi entregue na agência.' : `${atrasados} vendas passaram do prazo e ainda não foram entregues na agência.`}
          <Button size="sm" variant="outline" onClick={() => setFiltro('atrasado_nao_despachado')}>Ver atrasadas</Button>
        </div>
      )}
      {conta && (
        <p className="text-xs text-muted-foreground">
          {conta.sincronizado_em ? `Atualizado em ${diaHoraBrt(conta.sincronizado_em)}.` : 'Aguardando a primeira leitura.'}
          {lendo > 0 && ` ${lendo === 1 ? '1 venda aguardando' : `${lendo} vendas aguardando`} a leitura do prazo no Mercado Livre.`}
        </p>
      )}
      {novas.length > 0 && (
        <section aria-label={`${ROTULO_ATRASO.pode_afetar} desde a sua última visita`} className="space-y-2">
          <h3 className="text-sm font-medium text-destructive">{ROTULO_ATRASO.pode_afetar} desde a sua última visita ({vendasEnvios(novas)})</h3>
          {novas.map(({ v, s }) => (
            <LinhaVenda key={v.order_id} v={v} situacao={s} nova produto={produtos.get(v.order_id)} />
          ))}
        </section>
      )}
      <section aria-label={rotuloFiltro} className="space-y-2">
        {(novas.length > 0 || filtro === 'pode_afetar' || filtro === 'nao_afeta') && (
          <h3 className="text-sm font-medium">{rotuloFiltro} ({vendasEnvios(filtradas)})</h3>
        )}
        {filtradas.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
            <Inbox className="h-6 w-6" aria-hidden />
            {filtro === 'vence_hoje' ? 'Nenhuma venda vence hoje.' : 'Nenhuma venda neste filtro.'}
          </div>
        ) : filtradas.map(({ v, s }) => (
          <LinhaVenda key={v.order_id} v={v} situacao={s} nova={false} produto={produtos.get(v.order_id)} />
        ))}
      </section>
    </div>
  );
}
