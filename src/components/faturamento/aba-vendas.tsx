import { useDeferredValue, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useJanela } from '@/hooks/useJanela';
import { useSearchParams } from 'react-router-dom';
import {
  ChevronDown, ChevronRight, DollarSign, ShoppingBag, Package, Target, TrendingUp,
  RefreshCw, RotateCcw, ArrowUp, ArrowDown, ChevronsUpDown,
  Truck, Layers, Users, X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { fmtBRL, fmtInt, fmtMarkup } from '@/lib/formato';
import { resolverJanela, type PeriodoDias, type Periodo } from '@/lib/metricas';
import { chaveVendas, useVendas } from '@/hooks/useVendas';
import { useCustos } from '@/hooks/useCustos';
import { useFotosProduto } from '@/hooks/useFotosProduto';
import { useCoresProduto } from '@/hooks/useCoresProduto';
import { useAnuncioCanonico } from '@/hooks/useAnuncioCanonico';
import { useSessionState } from '@/hooks/useSessionState';
import { useOrgEfetivaId } from '@/hooks/useOrgEfetivaId';
import { useAliquotas } from '@/hooks/useConfiguracoes';
import { aliquotasDeVenda, montarCustoResolver, montarPesoResolver, montarAliquotaResolver } from '@/lib/custos';
import { montarFotoResolver } from '@/lib/fotos-produto';
import { montarCorResolver } from '@/lib/cor-produto';
import { sincronizarFaturamento } from '@/lib/faturamento';
import { agruparPorPedido, calcularKpisPedidos, nomeCurtoComprador, nomeExibicaoComprador, type Pedido } from '@/lib/pedidos-faturamento';
import { casaFaceta } from '@/lib/faceta';
import { PilhaThumbs } from '@/components/faturamento/pilha-thumbs';
import { DetalhePedidoItens } from '@/components/faturamento/detalhe-pedido-itens';
import { labelStatusPedido, labelStatusEnvio, fmtDataCurta, rotuloChaveEnvio } from '@/lib/ml-status';
import { BotaoExportar } from '@/components/export/botao-exportar';
import { buildVendasReport } from '@/lib/export/adapters';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '@/components/ui/table';
import { KpiCard } from '@/components/ui/kpi-card';
import { toast } from 'sonner';
import { CarregandoMarca } from '@/components/ui/carregando-marca';
import { FiltroFacetado, type OpcaoFaceta } from '@/components/filtro-facetado';
import { ExibicaoColunas } from '@/components/exibicao-colunas';
import { AbasViews } from '@/components/abas-views';
import { useExibicao } from '@/hooks/useExibicao';
import { useTextoBusca } from '@/hooks/useTextoBusca';
import { useUrlViva, type UrlViva } from '@/hooks/useUrlViva';
import { useViewsDaTela } from '@/hooks/useViewsDaTela';
import { CHAVE_EXIBICAO_VENDAS, REGISTRO_VENDAS, type ColunaVendas } from '@/lib/vendas-colunas';
import {
  CONFIG_PADRAO_VENDAS, PARAMS_DE_ESTADO_VENDAS, PARAM_BUSCA_VENDAS, PARAM_VIEW_VENDAS, TELA_VENDAS, chaveConfigVendas,
  agruparPorOrigem, configDoEstadoVendas, escreverEstadoVendas, lerEstadoVendas, normalizarConfigVendas, recorteVendas,
  type EstadoVendas, type FacetaVendas,
} from '@/lib/vendas-url';

type SortKey = 'data' | 'comprador' | 'unidades' | 'valor' | 'liquido' | 'markup' | 'pagamento' | 'envio' | 'origem';
type Sort = { key: SortKey; dir: 'asc' | 'desc' };

const PERIODOS: { dias: PeriodoDias; label: string }[] = [
  { dias: 7, label: '7 dias' }, { dias: 30, label: '30 dias' }, { dias: 90, label: '90 dias' },
];
const OPCOES_ORIGEM: OpcaoFaceta[] = [{ valor: 'publiai', rotulo: 'PubliAI' }, { valor: 'fora', rotulo: 'Fora' }];
/** Coluna da tabela de onde sai cada ordenação: ordenar por coluna oculta fica sem efeito. */
const COLUNA_DO_SORT: Partial<Record<SortKey, ColunaVendas>> = {
  unidades: 'unidades', valor: 'valor', liquido: 'liquido', markup: 'markup', pagamento: 'pagamento', envio: 'envio', origem: 'origem',
};

const tom = (t: 'success' | 'warning' | 'danger' | 'muted'): StatusTone => (t === 'muted' ? 'neutral' : t);

/** Datas YYYY-MM-DD para o rascunho do período personalizado. */
function rascunhoDe(p: Periodo): { desde: string; ate: string } {
  if (p.tipo === 'range') return { desde: p.desde, ate: p.ate };
  const j = resolverJanela(p);
  return { desde: j.desde.slice(0, 10), ate: j.ate.slice(0, 10) };
}


/** Cabeçalho clicável que ordena a tabela pela coluna (seta indica direção). */
function ThSort({ k, label, sort, onSort, align = 'left' }: {
  k: SortKey; label: string; sort: Sort | null; onSort: (k: SortKey) => void; align?: 'left' | 'right';
}) {
  const ativo = sort?.key === k;
  return (
    <TableHead className={align === 'right' ? 'text-right' : undefined}>
      <button
        type="button"
        onClick={() => onSort(k)}
        className={cn('flex w-full items-center gap-1 transition-colors hover:text-foreground',
          align === 'right' && 'justify-end', ativo && 'text-foreground')}
        aria-label={`Ordenar por ${label}`}
      >
        {label}
        {!ativo ? <ChevronsUpDown className="h-3 w-3 opacity-40" />
          : sort!.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
      </button>
    </TableHead>
  );
}

/** Valor comparável de um pedido para a coluna escolhida. null = vai pro fim. */
function valorOrdenacao(p: Pedido, k: SortKey): string | number | null {
  switch (k) {
    case 'data': return p.data ? Date.parse(p.data) : null;
    case 'comprador': return nomeExibicaoComprador(p);
    case 'unidades': return p.unidades;
    case 'valor': return p.bruto;
    case 'liquido': return p.liquido;
    case 'markup': return p.markup;
    case 'pagamento': return labelStatusPedido(p.status).label;
    case 'envio': return labelStatusEnvio(p.shipping_status, p.shipping_substatus).label;
    case 'origem': return p.is_publiai ? 1 : 0;
  }
}

function CelulaPedido({ c, p, pgto, envio, markupCor }: {
  c: ColunaVendas; p: Pedido; pgto: ReturnType<typeof labelStatusPedido>; envio: ReturnType<typeof labelStatusEnvio>; markupCor?: string;
}) {
  switch (c) {
    case 'produtos': return <TableCell><PilhaThumbs itens={p.itens} /></TableCell>;
    case 'unidades': return <TableCell className="whitespace-nowrap text-right tabular-nums">{fmtInt(p.unidades)}</TableCell>;
    case 'valor': return <TableCell className="whitespace-nowrap text-right tabular-nums">{fmtBRL(p.bruto)}</TableCell>;
    case 'liquido': return <TableCell className="whitespace-nowrap text-right tabular-nums text-success">{fmtBRL(p.liquido)}</TableCell>;
    case 'markup': return (
      <TableCell className={cn('whitespace-nowrap text-right tabular-nums', markupCor)}>{p.markup != null ? fmtMarkup(p.markup) : '—'}</TableCell>
    );
    case 'pagamento': return <TableCell><StatusPill tone={tom(pgto.tom)}>{pgto.label}</StatusPill></TableCell>;
    case 'envio': return <TableCell><StatusPill tone={tom(envio.tom)}>{envio.label}</StatusPill></TableCell>;
    case 'origem': return (
      <TableCell><StatusPill tone={p.is_publiai ? 'info' : 'neutral'}>{p.is_publiai ? 'PubliAI' : 'Fora'}</StatusPill></TableCell>
    );
  }
}

function LinhaPedido({ p, colunas, isNovo, onVisto }: { p: Pedido; colunas: ColunaVendas[]; isNovo?: boolean; onVisto?: () => void }) {
  // Expansão persistida (sobrevive a remount por troca de aba e ao refetch de 3min), como o sort.
  const [aberto, setAberto] = useSessionState(`expand:faturamento-vendas:${p.chave}`, false);
  const pgto = labelStatusPedido(p.status);
  const envio = labelStatusEnvio(p.shipping_status, p.shipping_substatus);
  const markupCor = p.markup == null ? undefined
    : p.markup >= 0 ? 'text-success' : 'text-destructive';

  function toggle() {
    const abrindo = !aberto;
    setAberto(abrindo);
    if (abrindo && isNovo) onVisto?.();
  }

  return (
    <>
      <TableRow
        className={cn('cursor-pointer hover:bg-muted/40', isNovo && 'border-l-2 border-l-success')}
        onClick={toggle}
      >
        <TableCell className="w-8 align-middle">
          {aberto
            ? <ChevronDown className="h-4 w-4 text-muted-foreground" />
            : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
        </TableCell>
        <TableCell className="whitespace-nowrap tabular-nums">{fmtDataCurta(p.data)}</TableCell>
        <TableCell className="max-w-[220px]">
          <span className="flex items-center gap-1">
            <span className="flex min-w-0 items-center gap-1 truncate" title={nomeExibicaoComprador(p)}>
              {p.isPack && <Layers className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="Pack" />}
              {nomeCurtoComprador(p.comprador_nome) ?? nomeExibicaoComprador(p)}
            </span>
            {/* ADR-0219 F5: selos aqui (coluna fixa), não em Origem, que pode ser ocultada. ADR-0154 D-10: Kit é só badge. */}
            {p.ehKit && <StatusPill tone="info"><Package className="h-3 w-3" />Kit</StatusPill>}
            {p.tem_devolucao && <StatusPill tone="danger"><RotateCcw className="h-3 w-3" />Devolução</StatusPill>}
            {isNovo && (
              <span className="inline-flex animate-pulse items-center rounded-full bg-success/15 px-1.5 py-0.5 text-[10px] font-semibold text-success ring-1 ring-inset ring-success/30">
                Novo
              </span>
            )}
          </span>
        </TableCell>
        {colunas.map((c) => <CelulaPedido key={c} c={c} p={p} pgto={pgto} envio={envio} markupCor={markupCor} />)}
      </TableRow>
      {aberto && (
        <TableRow className="bg-muted/20 hover:bg-muted/20">
          <TableCell colSpan={3 + colunas.length} className="p-0">
            <DetalhePedidoItens pedido={p} linkSku />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

export interface AbaVendasProps {
  /** Escritor único da página (Faturamento): aba, filtros e views partem da mesma URL viva. */
  url?: UrlViva & { searchParams: URLSearchParams };
  /** Decisão de montagem (favorita) uma vez por montagem da página, não a cada volta à aba. */
  montagemDecidida?: MutableRefObject<boolean>;
  /** Conclusão de mutação de view só escreve com a aba Vendas ativa (lê a URL viva). */
  podeEscrever?: () => boolean;
}

export function AbaVendas({ url: urlPagina, montagemDecidida, podeEscrever }: AbaVendasProps = {}) {
  // ADR-0219 F5: filtros, busca e view na URL com prefixo `v` (mesma rota da Vendas SKU). Período fica local.
  const [spProprio, setSpProprio] = useSearchParams();
  const urlPropria = useUrlViva(spProprio, setSpProprio);
  const { searchParams: search, urlViva, navegar, atualizarUrl } = urlPagina ?? { searchParams: spProprio, ...urlPropria };
  const [periodo, setPeriodo] = useState<Periodo>({ tipo: 'mes_atual' });
  const [sincronizando, setSincronizando] = useState(false);
  const [modoCustom, setModoCustom] = useState(false);
  const [rascunho, setRascunho] = useState(() => rascunhoDe(periodo));
  const { janela, avancar } = useJanela(periodo);
  const presetAtivo = !modoCustom && periodo.tipo === 'preset' ? periodo.dias : null;
  const ehHoje = !modoCustom && periodo.tipo === 'hoje';
  const ehMesAtual = !modoCustom && periodo.tipo === 'mes_atual';
  const rascunhoValido = !!rascunho.desde && !!rascunho.ate && rascunho.desde <= rascunho.ate;
  const escolherPreset = (dias: PeriodoDias) => { setModoCustom(false); setPeriodo({ tipo: 'preset', dias }); };
  const escolherHoje = () => { setModoCustom(false); setPeriodo({ tipo: 'hoje' }); };
  const escolherMesAtual = () => { setModoCustom(false); setPeriodo({ tipo: 'mes_atual' }); };
  const abrirCustom = () => { setRascunho(rascunhoDe(periodo)); setModoCustom(true); };
  const aplicarCustom = () => { if (rascunhoValido) setPeriodo({ tipo: 'range', desde: rascunho.desde, ate: rascunho.ate }); };

  // Todas as origens: a Origem é faceta no cliente, aplicada por order antes do agrupamento (lib vendas-url).
  const { data: vendas, isFetching, refetch } = useVendas(janela, 'todos');
  const { data: custos } = useCustos();
  const { data: fotos } = useFotosProduto();
  const { data: cores } = useCoresProduto();
  const { data: canonico } = useAnuncioCanonico();
  const { data: aliquotas, isError: aliquotasErro } = useAliquotas();

  // Agrupa por pack/order_id → pedidos (os resolvers entram uma vez; a lib reagrupa por origem).
  const agrupar = useMemo(() => {
    const resolvers = [
      montarCustoResolver(custos),
      montarPesoResolver(custos),
      montarFotoResolver(fotos, canonico),
      montarAliquotaResolver(custos, aliquotasDeVenda({ data: aliquotas, isError: aliquotasErro })),
      montarCorResolver(cores, canonico),
    ] as const;
    return (vs: Parameters<typeof agruparPorPedido>[0]) => agruparPorPedido(vs, ...resolvers);
  }, [custos, fotos, canonico, aliquotas, aliquotasErro, cores]);

  const estado = useMemo(() => lerEstadoVendas(search), [search]);
  const busca = search.get(PARAM_BUSCA_VENDAS) ?? '';
  const [textoBusca, setBusca] = useTextoBusca({ urlViva, atualizarUrl }, search, PARAM_BUSCA_VENDAS);
  const mudar = (m: (e: EstadoVendas) => EstadoVendas) => atualizarUrl((sp) => escreverEstadoVendas(sp, m(lerEstadoVendas(sp))));
  const setFaceta = (f: FacetaVendas, v: EstadoVendas['filtros'][FacetaVendas]) => mudar((e) => ({ ...e, filtros: { ...e.filtros, [f]: v } }));
  // Card de envio = atalho: só esse status (é); clicar no único ativo limpa.
  const atalhoEnvio = (status: string) => {
    const f = estado.filtros.envio;
    const unico = !!f && !f.negar && f.valores.length === 1 && f.valores[0] === status;
    setFaceta('envio', unico ? null : { valores: [status] });
  };

  // Recorte final (tabela, KPIs e relatório) e contagens das facetas.
  const agrupamentos = useMemo(() => agruparPorOrigem(vendas ?? [], agrupar), [vendas, agrupar]);
  // Busca adiada: digitar não bloqueia o input enquanto o recorte (até 3 agrupamentos) é refeito.
  const buscaAdiada = useDeferredValue(busca);
  const recorte = useMemo(() => recorteVendas(agrupamentos, estado, buscaAdiada), [agrupamentos, estado, buscaAdiada]);
  const pedidosFiltrados = recorte.pedidos;
  const kpis = useMemo(() => calcularKpisPedidos(pedidosFiltrados), [pedidosFiltrados]);
  const filtrosAtivos = !!busca || Object.values(estado.filtros).some((f) => !!f?.valores.length);
  const limparFiltros = () => atualizarUrl((sp) => {
    const n = escreverEstadoVendas(sp, { filtros: {} });
    n.delete(PARAM_BUSCA_VENDAS);
    return n;
  });

  const { exibicao, setExibicao, editarPeloOperador, exibicaoNaSessao } = useExibicao<ColunaVendas>(CHAVE_EXIBICAO_VENDAS, REGISTRO_VENDAS.normalizar);
  const colunas = REGISTRO_VENDAS.visiveis(exibicao, () => true);
  const viewsTela = useViewsDaTela<ColunaVendas>({
    tela: TELA_VENDAS, normalizar: normalizarConfigVendas, configPadrao: CONFIG_PADRAO_VENDAS,
    configAtual: configDoEstadoVendas(estado, exibicao), chave: chaveConfigVendas, paramsDeEstado: PARAMS_DE_ESTADO_VENDAS,
    paramView: PARAM_VIEW_VENDAS, searchParams: search, urlViva, navegar, setExibicao, exibicaoNaSessao,
    podeEscrever, montagemDecidida,
  });

  // "Novo": pedidos que chegam no refetch do MESMO período (org + período escolhido + chave do cache: o corte anda a cada
  // minuto sem zerar a referência, e preset × range que dividem a chave não marcam a madrugada como nova). Chaves das vendas brutas (sem filtro: mudar faceta não
  // marca nada); a 1ª carga de cada janela (inclusive vazia) é a referência; cada selo expira sozinho em 60s.
  const chavesConhecidasRef = useRef<{ janela: string; chaves: Set<string> } | null>(null);
  // Selo → token da marcação: o timer só apaga a marcação que ele criou (o mesmo pack pode ser marcado de novo).
  const timersNovo = useRef<ReturnType<typeof setTimeout>[]>([]);
  const tokenNovo = useRef(0);
  useEffect(() => () => timersNovo.current.forEach(clearTimeout), []);
  const [novosChaves, setNovosChaves] = useState<Map<string, number>>(new Map());
  const orgId = useOrgEfetivaId();
  const chaveJanela = `${orgId}|${JSON.stringify(periodo)}|${chaveVendas(janela, 'todos', 'todos', orgId).slice(1, 3).join('|')}`;
  useEffect(() => {
    if (!vendas) return;
    const atuais = new Set(vendas.map((v) => String(v.pack_id ?? v.order_id)));
    const ref = chavesConhecidasRef.current;
    chavesConhecidasRef.current = { janela: chaveJanela, chaves: atuais };
    if (!ref || ref.janela !== chaveJanela) {
      if (ref) {
        timersNovo.current.forEach(clearTimeout);
        timersNovo.current = [];
        setNovosChaves(new Map());
      }
      return;
    }
    const novos = [...atuais].filter((c) => !ref.chaves.has(c));
    if (!novos.length) return;
    const token = ++tokenNovo.current;
    setNovosChaves((prev) => { const n = new Map(prev); novos.forEach((c) => n.set(c, token)); return n; });
    timersNovo.current.push(setTimeout(() => {
      setNovosChaves((prev) => {
        const n = new Map(prev);
        novos.forEach((c) => { if (n.get(c) === token) n.delete(c); });
        return n;
      });
    }, 60_000));
  }, [vendas, chaveJanela]);
  const marcarVisto = (chave: string) =>
    setNovosChaves((prev) => { const n = new Map(prev); n.delete(chave); return n; });

  const [sort, setSort] = useSessionState<Sort | null>('sort:faturamento-vendas', null);
  const toggleSort = (k: SortKey) => {
    const textual = k === 'comprador' || k === 'pagamento' || k === 'envio';
    setSort((s) => (s?.key === k
      ? { key: k, dir: s.dir === 'asc' ? 'desc' : 'asc' }
      : { key: k, dir: textual ? 'asc' : 'desc' }));
  };
  const colSort = sort ? COLUNA_DO_SORT[sort.key] : undefined;
  const sortAtivo = sort && (!colSort || colunas.includes(colSort)) ? sort : null;
  const pedidosOrdenados = useMemo(() => {
    const sort = sortAtivo;
    if (!sort) return pedidosFiltrados;
    return [...pedidosFiltrados].sort((a, b) => {
      const va = valorOrdenacao(a, sort.key);
      const vb = valorOrdenacao(b, sort.key);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      const cmp = typeof va === 'number' && typeof vb === 'number'
        ? va - vb
        : String(va).localeCompare(String(vb), 'pt-BR', { numeric: true });
      return sort.dir === 'asc' ? cmp : -cmp;
    });
  }, [pedidosFiltrados, sortAtivo]);

  async function sincronizar() {
    setSincronizando(true);
    // A janela é a MESMA que a tela está exibindo: o usuário escolhe o período nos botões acima e
    // o Sincronizar segue essa escolha. Antes era 7 dias fixo, então uma venda de 20 dias atrás
    // classificada errado nunca era reprocessada pela tela (só por console).
    // `sincronizarFaturamento` fatia a janela sozinho — o backfill não aguenta 30/90 dias de uma vez.
    // Resolve na hora do clique (o relógio da tela pode estar até 60 s atrás) e avança o corte da tela junto: o pedido
    // sincronizado aparece ao fim do refetch abaixo.
    const janela = resolverJanela(periodo);
    avancar();
    const id = toast.loading('Sincronizando…');
    try {
      const r = await sincronizarFaturamento(janela, (feitas, total) => {
        if (total > 1) toast.loading(`Sincronizando… ${feitas}/${total}`, { id });
      });
      const msg = `Sincronizado: ${r.sincronizados} pedido(s).`;
      // `incompletas` vem do corpo de respostas 200 (429 do ML, token morto, upsert recusado).
      // Sem ele, "0 pedidos" por falha era idêntico a "0 pedidos" por período vazio.
      if (r.falhas > 0) toast.warning(`${msg} ${r.falhas} de ${r.total} trecho(s) falharam — sincronize de novo.`, { id });
      // Sem número de propósito: `incompletas` mistura conexões e pedidos, e uma conexão perdida
      // pode valer centenas de pedidos. "3" seria lido como 3 pedidos — número com unidade errada
      // engana mais do que não ter número.
      else if (r.incompletas > 0) toast.warning(`${msg} Leitura incompleta no Mercado Livre — sincronize de novo.`, { id });
      // Informativo, não erro: as vendas entraram e o valor líquido também (ele vem do ML, não do
      // MP). O que fica pendente é a data de liberação, e `reconciliarLiberacoes` roda de hora em
      // hora sobre o mapa de 120 dias do MP — ou seja, se cura sozinha. O aviso existe só para o
      // operador não estranhar uma data vazia na tabela.
      else if (r.semDadosMP > 0) toast.info(`${msg} Mercado Pago não respondeu: datas de liberação ficam pendentes até a próxima reconciliação.`, { id });
      else toast.success(msg, { id });
      avancar(); // o sync pode levar minutos: o corte vai até o fim dele
      await refetch();
    } catch (e) {
      toast.error(`Falha ao sincronizar: ${(e as Error).message}`, { id });
    } finally {
      setSincronizando(false);
    }
  }

  const markupCor = kpis.markup == null ? undefined
    : kpis.markup >= 0 ? 'text-success' : 'text-destructive';

  return (
    <div className="space-y-4">
      {/* ── Filtros de período / origem / sincronizar ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1">
            <Button size="sm"
              variant={ehHoje ? 'default' : 'outline'}
              className="h-7 px-2.5 text-xs"
              onClick={escolherHoje}>
              Hoje
            </Button>
            {PERIODOS.map((p) => (
              <Button key={p.dias} size="sm"
                variant={presetAtivo === p.dias ? 'default' : 'outline'}
                className="h-7 px-2.5 text-xs"
                onClick={() => escolherPreset(p.dias)}>
                {p.label}
              </Button>
            ))}
            <Button size="sm"
              variant={ehMesAtual ? 'default' : 'outline'}
              className="h-7 px-2.5 text-xs"
              onClick={escolherMesAtual}>
              Mês atual
            </Button>
            <Button size="sm"
              variant={modoCustom ? 'default' : 'outline'}
              className="h-7 px-2.5 text-xs"
              onClick={abrirCustom}>
              Personalizado
            </Button>
            {modoCustom && (
              <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); aplicarCustom(); }}>
                <label className="text-xs text-muted-foreground" htmlFor="fat-de">De</label>
                <input id="fat-de" type="date" value={rascunho.desde} max={rascunho.ate}
                  onChange={(e) => setRascunho((r) => ({ ...r, desde: e.target.value }))}
                  className="h-7 rounded-md border bg-background px-2 text-xs dark:[color-scheme:dark]" />
                <label className="text-xs text-muted-foreground" htmlFor="fat-ate">Até</label>
                <input id="fat-ate" type="date" value={rascunho.ate} min={rascunho.desde}
                  onChange={(e) => setRascunho((r) => ({ ...r, ate: e.target.value }))}
                  className="h-7 rounded-md border bg-background px-2 text-xs dark:[color-scheme:dark]" />
                <Button type="submit" size="sm" className="h-7 px-2.5 text-xs" disabled={!rascunhoValido}>OK</Button>
              </form>
            )}
          </div>
          <Input
            placeholder="Buscar por cliente, produto, pedido, valor…"
            aria-label="Buscar vendas"
            value={textoBusca}
            onChange={(e) => setBusca(e.target.value)}
            className="h-7 w-[220px] text-xs"
          />
        </div>
        <div className="flex items-center gap-2">
          <span
            className="flex items-center gap-1.5 text-xs text-muted-foreground"
            title="Atualiza sozinho a cada 3 min (ou ao voltar pra aba) — novas vendas entram automaticamente"
          >
            <span className="relative flex h-2 w-2">
              {/* Pulso contínuo = sinal "ao vivo"; acelera no instante do refetch. */}
              <span className={cn(
                'absolute inline-flex h-full w-full rounded-full bg-success opacity-75',
                isFetching ? 'animate-ping' : 'animate-[ping_2.5s_ease-in-out_infinite]',
              )} />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
            </span>
            Ao vivo
          </span>
          <Button variant="outline" size="sm" onClick={sincronizar} disabled={sincronizando}>
            <RefreshCw className={cn('mr-1.5 h-4 w-4', sincronizando && 'animate-spin')} />
            {sincronizando ? 'Sincronizando…' : 'Sincronizar'}
          </Button>
          <BotaoExportar
            disabled={vendas === undefined}
            temExpansao
            temKpis
            montarReport={(config) =>
              buildVendasReport({ pedidos: pedidosOrdenados, kpis, periodo, filtros: estado.filtros, busca: buscaAdiada, config })
            }
          />
        </div>
      </div>

      <AbasViews {...viewsTela.props} />
      <div className="flex flex-wrap items-center gap-2">
        <FiltroFacetado titulo="Origem" opcoes={OPCOES_ORIGEM} filtro={estado.filtros.origem} contagens={recorte.contagens.origem}
          onChange={(v) => setFaceta('origem', v)} />
        <FiltroFacetado titulo="Envio" opcoes={recorte.opcoesEnvio.map((v) => ({ valor: v, rotulo: rotuloChaveEnvio(v) }))
          .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'))} filtro={estado.filtros.envio}
          contagens={recorte.contagens.envio} onChange={(v) => setFaceta('envio', v)} />
        {filtrosAtivos && (
          <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs text-muted-foreground" onClick={limparFiltros}>
            Limpar <X className="size-3.5" />
          </Button>
        )}
        <div className="ml-auto flex items-center gap-2">
          {filtrosAtivos && (
            <span className="text-xs tabular-nums text-muted-foreground">
              Recorte filtrado: {fmtInt(pedidosFiltrados.length)} de {fmtInt(recorte.total)} pedidos
            </span>
          )}
          <ExibicaoColunas registro={REGISTRO_VENDAS} fixasInicio={['Data', 'Comprador']} fixasFim={[]} exibicao={exibicao}
            disponivel={() => true} onChange={editarPeloOperador} />
        </div>
      </div>

      {aliquotasErro && (
        <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          Falha ao ler as alíquotas de imposto. O imposto não foi calculado: lucro e markup estão sem imposto. Atualize a página.
        </div>
      )}

      {/* ── KPIs ── */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <KpiCard size="compact" icon={DollarSign} label="Faturamento" infoKey="Faturamento::Faturamento/Vendas" value={fmtBRL(kpis.bruto)} tom="success" />
        <KpiCard size="compact" icon={DollarSign} label="Líquido" value={fmtBRL(kpis.liquido)} tom="success" valueClassName="text-success" />
        <KpiCard size="compact" icon={ShoppingBag} label="Pedidos" infoKey="Pedidos::Faturamento/Vendas" value={fmtInt(kpis.pedidos)} tom="info" />
        <KpiCard size="compact" icon={Package} label="Unidades" value={fmtInt(kpis.unidades)} tom="info" />
        <KpiCard size="compact" icon={Target} label="Ticket médio" infoKey="Ticket médio::Faturamento/Vendas" value={fmtBRL(kpis.ticket)} tom="info" />
        <KpiCard size="compact" icon={Layers} label="Itens / pedido" value={kpis.itensPorPedido.toFixed(1).replace('.', ',')} tom="info" />
        <KpiCard size="compact" icon={TrendingUp} label="Markup" value={kpis.markup != null ? fmtMarkup(kpis.markup) : '—'}
          tom={kpis.markup == null ? 'info' : kpis.markup >= 0 ? 'success' : 'danger'}
          valueClassName={markupCor} />
        <KpiCard size="compact" icon={Users} label="Compradores" value={fmtInt(kpis.compradoresUnicos)} tom="info"
          hint={`${kpis.pctRecompra.toFixed(1).replace('.', ',')}% recompra`} />
      </div>

      {/* ── Card de status de envio (clicável para filtrar) ── */}
      <div className="rounded-lg border bg-card px-3 py-2.5 shadow-sm transition-all duration-(--motion-duration-state) hover:shadow-md hover:brightness-105 dark:hover:brightness-110">
        <div className="mb-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Truck className="h-3.5 w-3.5 shrink-0" />Pedidos por status de envio
          {!!estado.filtros.envio?.valores.length && (
            <button
              type="button"
              onClick={() => setFaceta('envio', null)}
              className="ml-2 text-xs text-info hover:underline">
              limpar filtro
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {[...recorte.contagens.envio].sort((a, b) => b[1] - a[1]).map(([status, n]) => (
            <button
              key={status}
              type="button"
              onClick={() => atalhoEnvio(status)}
              className={cn(
                'tabular-nums transition-opacity hover:opacity-80',
                !!estado.filtros.envio?.valores.length && !casaFaceta(estado.filtros.envio, (v) => v === status) && 'opacity-40',
              )}
              aria-label={`${rotuloChaveEnvio(status)}: ${n} ${n === 1 ? 'pedido' : 'pedidos'}`}
              aria-pressed={!!estado.filtros.envio && !estado.filtros.envio.negar
                && estado.filtros.envio.valores.length === 1 && estado.filtros.envio.valores[0] === status}
            >
              <span className="font-semibold">{n}</span>{' '}
              <span className="text-muted-foreground">{rotuloChaveEnvio(status)}</span>
            </button>
          ))}
          {recorte.contagens.envio.size === 0 && <span className="text-muted-foreground">—</span>}
        </div>
      </div>

      {/* ── Tabela de pedidos ── */}
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs text-muted-foreground hover:bg-muted/50">
              <TableHead className="w-8" />
              <ThSort k="data" label="Data" sort={sortAtivo} onSort={toggleSort} />
              <ThSort k="comprador" label="Comprador" sort={sortAtivo} onSort={toggleSort} />
              {colunas.map((c) => (c === 'produtos'
                ? <TableHead key={c}>Produtos</TableHead>
                : <ThSort key={c} k={c} label={REGISTRO_VENDAS.def(c).rotulo} sort={sortAtivo} onSort={toggleSort}
                    align={c === 'unidades' || c === 'valor' || c === 'liquido' || c === 'markup' ? 'right' : 'left'} />))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {pedidosOrdenados.map((p) => (
              <LinhaPedido key={p.chave} p={p} colunas={colunas} isNovo={novosChaves.has(p.chave)} onVisto={() => marcarVisto(p.chave)} />
            ))}
          </TableBody>
        </Table>
        {!isFetching && (vendas ?? []).length === 0 && (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            Nenhuma venda no período. Clique em <span className="font-medium">Sincronizar</span> para importar do Mercado Livre.
          </div>
        )}
        {(vendas ?? []).length > 0 && pedidosOrdenados.length === 0 && (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            Nenhum pedido encontrado para essa busca/filtro.
          </div>
        )}
        {isFetching && (vendas ?? []).length === 0 && (
          <CarregandoMarca variante="compacta" rotulo="Carregando" mensagem="Lendo as vendas…" />
        )}
      </div>
    </div>
  );
}
