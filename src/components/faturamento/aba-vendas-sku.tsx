import { useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, Boxes, CloudOff, ChevronRight, DollarSign, Lightbulb, Package, Percent, PieChart, ReceiptText, Scale, TrendingUp, X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { KpiCard } from '@/components/ui/kpi-card';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { SeletorPeriodo } from '@/components/ui/seletor-periodo';
import { fmtBRL, fmtBRLSinal, fmtInt, fmtMarkup } from '@/lib/formato';
import { MES_ATUAL, comPeriodo, periodoDaQuery, rotuloAnterior, type Periodo } from '@/lib/metricas';
import { formatarNomeProduto, normalizarParaBusca } from '@/lib/texto';
import { useVendasSku } from '@/hooks/useVendasSku';
import { LinkDossie, RankingSku, type ChaveOrdem } from '@/components/faturamento/ranking-sku';
import { SEM_CODIGO, agruparPorFamilia, unidadesPorTamanho, curvaAbc, deltaPp, deltaValor, type Delta, type LinhaSku, type MetricasSku } from '@/lib/vendas-sku';
import { FiltroFacetado, type OpcaoFaceta } from '@/components/filtro-facetado';
import { ExibicaoColunas } from '@/components/exibicao-colunas';
import { AbasViews } from '@/components/abas-views';
import { useExibicao } from '@/hooks/useExibicao';
import { useUrlViva, type UrlViva } from '@/hooks/useUrlViva';
import { useViewsDaTela } from '@/hooks/useViewsDaTela';
import { CHAVE_EXIBICAO_SKU, REGISTRO_SKU, type ColunaSku } from '@/lib/vendas-sku-colunas';
import {
  CONFIG_PADRAO_SKU, PARAMS_DE_ESTADO_SKU, TELA_VENDAS_SKU, casaLinhaSku, chaveConfigSku, configDoEstadoSku, contagensSku,
  escreverEstadoSku, lerEstadoSku, normalizarConfigSku, type EstadoSku, type FacetaSku,
} from '@/lib/vendas-sku-url';

// Idioma do app para "sem valor" (o mesmo de fmtMarkup e da aba Vendas).
const NADA = '—';
const pct = (v: number | null) => (v == null ? NADA : `${(v * 100).toFixed(1).replace('.', ',')}%`);
// Delta zero não tem sinal nem cor: "+R$ 0,00" em verde lia como alta.
const comDelta = (d: Delta | null, rot: string) => (!d ? {}
  : { delta: `${d.tendencia === 'neutral' ? d.texto.replace(/^[+\u2212]/, '') : d.texto} ${rot}`, deltaTrend: d.tendencia });
const valorOrdem = (l: Pick<LinhaSku, 'acc' | 'm'>, k: ChaveOrdem): number =>
  k === 'lucro' ? l.m.lucro ?? -Infinity : k === 'lucroPorUnidade' ? l.m.lucroPorUnidade ?? -Infinity
    : k === 'bruto' ? l.acc.bruto : l.acc.unidades;
const OPCOES_ORIGEM: OpcaoFaceta[] = [{ valor: 'nacional', rotulo: 'Nacional' }, { valor: 'importado', rotulo: 'Importado' }];
const SEM_FILTRO = { familia: null, fornecedor: null, origem: null } as const;
const BOTAO = 'h-7 px-2.5 text-xs';

/** Alíquota ilegível: o lucro saiu com imposto 0. A tela não pode mostrar esse número. */
function semLucroDeImposto(m: MetricasSku): MetricasSku {
  return { ...m, lucro: null, lucroPorUnidade: null, markup: null, margemSVenda: null };
}

function Carregando() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Carregando vendas por SKU">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => <KpiCard key={i} size="compact" label="" value="" loading />)}
      </div>
      <div className="rounded-lg border bg-card">
        <div className="h-10 border-b bg-muted/50" />
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 border-b px-3 py-2.5 last:border-0">
            <Skeleton className="size-8 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-1/2 max-w-64" />
              <Skeleton className="h-3 w-20" />
            </div>
            <Skeleton className="h-4 w-20" />
            <Skeleton className="hidden h-4 w-16 sm:block" />
            <Skeleton className="hidden h-4 w-16 md:block" />
          </div>
        ))}
      </div>
    </div>
  );
}

function Painel({ icone: Icone, titulo, children }: { icone: typeof Lightbulb; titulo: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-lg border bg-card px-3 py-2.5 shadow-sm">
      <h3 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icone className="h-3.5 w-3.5 shrink-0" aria-hidden />{titulo}
      </h3>
      {children}
    </section>
  );
}

export interface AbaVendasSkuProps {
  /** Escritor único da página (Faturamento): aba, filtros, período e views partem da mesma URL viva. */
  url?: UrlViva & { searchParams: URLSearchParams };
  /** Decisão de montagem (favorita) uma vez por montagem da página, não a cada volta à aba. */
  montagemDecidida?: MutableRefObject<boolean>;
  /** Volta do dossiê: a favorita não abre por cima do que o operador tinha. */
  bloqueiaFavorita?: () => boolean;
  /** "Ir para Vendas" do estado vazio passa pelo setAba da página. */
  onIrParaVendas?: () => void;
}

export function AbaVendasSku({ url: urlPagina, montagemDecidida, bloqueiaFavorita, onIrParaVendas }: AbaVendasSkuProps = {}) {
  // Estado na URL (ADR-0219): filtros, atalhos, ABC, ordenação, busca e período voltam no reload e do dossiê.
  // Sem a página (testes, uso solto), a aba tem o próprio escritor.
  const [spProprio, setSpProprio] = useSearchParams();
  const urlPropria = useUrlViva(spProprio, setSpProprio);
  const { searchParams: search, urlViva, navegar, atualizarUrl } = urlPagina ?? { searchParams: spProprio, ...urlPropria };
  // Só os parâmetros de período mudam o período: com o filtro na URL, recalcular a cada filtro gerava janela
  // relativa nova (agora) e recarregava os dados a cada clique.
  const chavePeriodo = ['periodo', 'dias', 'de', 'ate'].map((k) => search.get(k)).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- chavePeriodo resume os parâmetros lidos
  const periodo = useMemo(() => periodoDaQuery(search, MES_ATUAL), [chavePeriodo]);
  const setPeriodo = (p: Periodo) => atualizarUrl((sp) => comPeriodo(sp, p));
  const estado = useMemo(() => lerEstadoSku(search), [search]);
  const busca = search.get('q') ?? '';
  const mudar = (m: (e: EstadoSku) => EstadoSku) => atualizarUrl((sp) => escreverEstadoSku(sp, m(lerEstadoSku(sp))));
  // Campo com texto local: o router atualiza a URL numa transição e um input controlado por ela perde letra.
  // Só ressincroniza quando a URL muda por fora (Limpar, view, voltar), não com os valores que a digitação gravou.
  const [textoBusca, setTextoBusca] = useState(busca);
  const buscaVista = useRef(busca);
  const buscasGravadas = useRef<string[]>([]);
  if (busca !== buscaVista.current) {
    buscaVista.current = busca;
    const i = buscasGravadas.current.indexOf(busca);
    if (i >= 0) buscasGravadas.current = buscasGravadas.current.slice(i + 1);
    else { buscasGravadas.current = []; setTextoBusca(busca); }
  }
  const setBusca = (q: string) => {
    setTextoBusca(q);
    buscasGravadas.current.push(q);
    atualizarUrl((sp) => { if (q) sp.set('q', q); else sp.delete('q'); return sp; });
  };
  const setFaceta = (f: FacetaSku, v: EstadoSku['filtros'][FacetaSku]) => mudar((e) => ({ ...e, filtros: { ...e.filtros, [f]: v } }));
  const alternarSemCusto = () => mudar((e) => ({ ...e, semCusto: !e.semCusto }));
  const { semCusto: soSemCusto, agrupar: porFamilia, abc: baseAbc, ord: ordem } = estado;
  const { exibicao, setExibicao, editarPeloOperador, exibicaoNaSessao } = useExibicao<ColunaSku>(CHAVE_EXIBICAO_SKU, REGISTRO_SKU.normalizar);
  const colunas = REGISTRO_SKU.visiveis(exibicao, () => true);
  const viewsTela = useViewsDaTela<ColunaSku>({
    tela: TELA_VENDAS_SKU, normalizar: normalizarConfigSku, configPadrao: CONFIG_PADRAO_SKU,
    configAtual: configDoEstadoSku(estado, exibicao), chave: chaveConfigSku, paramsDeEstado: PARAMS_DE_ESTADO_SKU,
    searchParams: search, urlViva, navegar, setExibicao, exibicaoNaSessao,
    bloqueiaFavorita,
    // Com a página, conclusão de mutação só escreve se a aba SKU ainda é a ativa (URL viva compartilhada).
    podeEscrever: urlPagina && (() => urlViva.current.get('aba') === 'sku'),
    montagemDecidida,
  });
  const { dados, baseFiscal, isLoading, isFetching, isError, refetch } = useVendasSku(periodo);
  const aliquotasErro = baseFiscal != null && !baseFiscal.ok && baseFiscal.motivo === 'aliquotas_erro';

  // Opções = valores do período ∪ marcados na URL (valor de view/link fora do período aparece com 0 e desmarca).
  const opcoes = useMemo(() => {
    const ls = dados?.linhas ?? [];
    const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort((x, y) => x.localeCompare(y, 'pt-BR'));
    const com = (f: FacetaSku, xs: (string | null)[]) => uniq([...xs, ...(estado.filtros[f]?.valores ?? [])]);
    return {
      familias: com('familia', ls.map((l) => l.nomeFamilia)).map((v) => ({ valor: v, rotulo: formatarNomeProduto(v) || v })),
      fornecedores: com('fornecedor', ls.map((l) => l.fornecedor)).map((v) => ({ valor: v, rotulo: v })),
    };
  }, [dados, estado.filtros]);
  const q = normalizarParaBusca(busca);
  const contagens = useMemo(() => contagensSku(dados?.linhas ?? [], estado, busca), [dados, estado, busca]);
  const filtradas = useMemo(() => (dados?.linhas ?? [])
    .filter((l) => casaLinhaSku(l, estado, q))
    .map((l) => (aliquotasErro ? { ...l, m: semLucroDeImposto(l.m) } : l))
    .sort((a, b) => valorOrdem(b, ordem) - valorOrdem(a, ordem) || a.codigo.localeCompare(b.codigo)),
  [dados, estado, q, ordem, aliquotasErro]);
  const familias = useMemo(() => (porFamilia
    ? agruparPorFamilia(filtradas)
      .map((f) => (aliquotasErro ? { ...f, m: semLucroDeImposto(f.m) } : f))
      .sort((a, b) => valorOrdem(b, ordem) - valorOrdem(a, ordem) || a.codigoPai.localeCompare(b.codigoPai))
    : null), [filtradas, porFamilia, ordem, aliquotasErro]);
  // ABC na linha que a tabela mostra: família quando agrupado, variação quando não.
  const abc = useMemo(() => curvaAbc(
    familias ? familias.map((f) => ({ ...f.filhos[0], codigo: f.codigoPai, acc: f.acc, m: f.m })) : filtradas, baseAbc,
  ), [familias, filtradas, baseAbc]);

  const tamanhos = useMemo(() => unidadesPorTamanho(filtradas), [filtradas]);
  const filtrosAtivos = !!busca || Object.values(estado.filtros).some((f) => !!f?.valores.length) || soSemCusto;
  // Limpa filtros, Só sem custo e busca; agrupar, ABC, ordenação, view e período ficam.
  const limparFiltros = () => atualizarUrl((sp) => {
    const n = escreverEstadoSku(sp, { ...lerEstadoSku(sp), filtros: { ...SEM_FILTRO }, semCusto: false });
    n.delete('q');
    return n;
  });
  const irParaVendas = onIrParaVendas ?? (() => atualizarUrl((sp) => { sp.delete('aba'); return sp; }));

  const barra = (
    <>
      <AbasViews {...viewsTela.props} />
      <div className="flex flex-wrap items-center gap-2">
        <Input className="h-8 w-full text-xs sm:w-56" placeholder="Buscar SKU ou produto…" aria-label="Buscar SKU"
          value={textoBusca} onChange={(e) => setBusca(e.target.value)} />
        <FiltroFacetado titulo="Família" opcoes={opcoes.familias} filtro={estado.filtros.familia} contagens={contagens.familia}
          onChange={(v) => setFaceta('familia', v)} />
        <FiltroFacetado titulo="Fornecedor" opcoes={opcoes.fornecedores} filtro={estado.filtros.fornecedor} contagens={contagens.fornecedor}
          onChange={(v) => setFaceta('fornecedor', v)} />
        <FiltroFacetado titulo="Origem" opcoes={OPCOES_ORIGEM} filtro={estado.filtros.origem} contagens={contagens.origem}
          onChange={(v) => setFaceta('origem', v)} />
        <Button size="sm" className={BOTAO} variant={soSemCusto ? 'default' : 'outline'} aria-pressed={soSemCusto}
          onClick={alternarSemCusto}>Só sem custo</Button>
        <Button size="sm" className={BOTAO} variant={porFamilia ? 'default' : 'outline'} aria-pressed={porFamilia}
          onClick={() => mudar((e) => ({ ...e, agrupar: !e.agrupar }))}>Agrupar por família</Button>
        {/* Trocar a base também ordena por ela: a curva lê A→B→C de cima para baixo. Só o selo mudando parecia não fazer nada. */}
        <div className="flex items-center gap-1" role="group" aria-label="Base da curva ABC">
          <span className="text-xs text-muted-foreground">Curva ABC por</span>
          {(['lucro', 'bruto'] as const).map((b) => (
            <Button key={b} size="sm" className={BOTAO} variant={baseAbc === b ? 'secondary' : 'outline'} aria-pressed={baseAbc === b}
              onClick={() => mudar((e) => ({ ...e, abc: b, ord: b }))}>{b === 'lucro' ? 'lucro' : 'faturamento'}</Button>
          ))}
        </div>
        {filtrosAtivos && (
          <Button variant="ghost" size="sm" className={cn(BOTAO, 'text-muted-foreground')} onClick={limparFiltros}>
            Limpar <X className="size-3.5" />
          </Button>
        )}
        <div className="ml-auto flex items-center gap-2">
          <span className="text-xs text-muted-foreground tabular-nums">
            {fmtInt(familias ? familias.length : filtradas.length)} {familias ? (familias.length === 1 ? 'família' : 'famílias') : (filtradas.length === 1 ? 'SKU' : 'SKUs')}
            {filtrosAtivos && ` de ${fmtInt(dados?.linhas.length ?? 0)}`}
          </span>
          <ExibicaoColunas registro={REGISTRO_SKU} fixasInicio={['SKU']} fixasFim={[]} exibicao={exibicao}
            disponivel={() => true} onChange={editarPeloOperador} />
        </div>
      </div>
    </>
  );

  const seletor = (
    <SeletorPeriodo periodo={periodo} onPeriodo={setPeriodo} mostrarMesAtual rotulo="Período" carregando={isFetching && !isLoading} />
  );

  if (isError && !dados) {
    return (
      <div className="space-y-4">
        {seletor}
        <EmptyState
          icon={CloudOff}
          title="Não foi possível carregar as vendas por SKU"
          description="A busca das vendas ou do catálogo falhou. Tente de novo; se continuar, troque o período ou recarregue a página."
          action={<Button variant="outline" size="sm" onClick={() => { void refetch(); }}>Tentar de novo</Button>}
        />
      </div>
    );
  }

  if (isLoading || !dados) return <div className="space-y-4">{seletor}<Carregando /></div>;

  if (dados.linhas.length === 0) {
    const ja90 = periodo.tipo === 'preset' && periodo.dias === 90;
    return (
      <div className="space-y-4">
        {seletor}
        {barra}
        <EmptyState
          icon={Boxes}
          title="Nenhuma venda neste período"
          description={ja90
            ? 'Sem pedidos faturados nos últimos 90 dias. Sincronize as vendas na aba Vendas para trazê-las do Mercado Livre.'
            : 'Sem pedidos faturados no recorte escolhido. Amplie o período ou sincronize as vendas na aba Vendas.'}
          action={ja90
            ? <Button variant="outline" size="sm" onClick={irParaVendas}>Ir para Vendas</Button>
            : <Button variant="outline" size="sm" onClick={() => setPeriodo({ tipo: 'preset', dias: 90 })}>Ver últimos 90 dias</Button>}
        />
      </div>
    );
  }

  const { kpis: kpisBrutos, kpisAnterior: kaBrutos } = dados;
  const kpis = aliquotasErro
    ? { ...kpisBrutos, lucro: null, markup: null, margemSVenda: null, concentracaoTop5: null }
    : kpisBrutos;
  const ka = aliquotasErro
    ? { ...kaBrutos, lucro: null, markup: null, margemSVenda: null }
    : kaBrutos;
  const insights = aliquotasErro
    ? dados.insights.filter((ins) => !/lucro|prejuízo/i.test(ins.texto))
    : dados.insights;
  const variacoes = aliquotasErro ? [] : dados.variacoes;
  const rot = rotuloAnterior(periodo);
  const semCusto = dados.linhas.filter((l) => l.m.fonteCusto === 'sem_custo');
  const parciais = dados.linhas.filter((l) => l.m.fonteCusto === 'parcial');
  const brutoSemCusto = [...semCusto, ...parciais].reduce((s, l) => s + l.acc.bruto - l.acc.brutoComCusto, 0);
  const nPrejuizo = aliquotasErro ? 0 : dados.linhas.filter((l) => l.codigo !== SEM_CODIGO && l.m.lucro != null && l.m.lucro < 0).length;

  return (
    <div className="space-y-4">
      {seletor}

      {aliquotasErro && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          <p className="min-w-0 flex-1">
            Falha ao ler as alíquotas de imposto. O imposto não foi calculado, então lucro, markup, margem e a curva ABC não são exibidos.
          </p>
          <Button variant="outline" size="sm" onClick={() => { void refetch(); }}>Tentar de novo</Button>
        </div>
      )}

      {(semCusto.length > 0 || parciais.length > 0) && (
        <button
          type="button"
          onClick={alternarSemCusto}
          aria-pressed={soSemCusto}
          className="group flex w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2.5 text-left text-sm transition-colors duration-(--motion-duration-state) hover:bg-warning/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden />
          {semCusto.length > 0 && <span className="font-medium">{semCusto.length} {semCusto.length === 1 ? 'SKU sem custo' : 'SKUs sem custo'}</span>}
          {semCusto.length > 0 && parciais.length > 0 && <span className="text-muted-foreground" aria-hidden>·</span>}
          {parciais.length > 0 && <span className="font-medium">{parciais.length} com lucro parcial</span>}
          <span className="text-muted-foreground">
            <span className="tabular-nums">{fmtBRL(brutoSemCusto)}</span> de faturamento sem lucro calculado. Cadastre o custo para entrar na conta.
          </span>
          <span className="ml-auto inline-flex items-center gap-0.5 text-xs font-medium">
            {soSemCusto ? 'Mostrar todos' : 'Ver só esses'}
            {!soSemCusto && <ChevronRight className="h-3.5 w-3.5 transition-transform motion-safe:group-hover:translate-x-0.5" aria-hidden />}
          </span>
        </button>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <KpiCard size="compact" icon={TrendingUp} label="Lucro" infoKey="Lucro::vendas-sku"
          tom={kpis.lucro == null ? 'info' : kpis.lucro < 0 ? 'danger' : 'success'}
          valueClassName={kpis.lucro == null ? undefined : kpis.lucro < 0 ? 'text-destructive' : 'text-success'}
          value={kpis.lucro == null ? NADA : fmtBRLSinal(kpis.lucro)}
          hint={nPrejuizo > 0 ? `${nPrejuizo} ${nPrejuizo === 1 ? 'SKU' : 'SKUs'} no prejuízo: ${fmtBRLSinal(kpis.prejuizo)}` : undefined}
          {...comDelta(deltaValor(kpis.lucro, ka.lucro, fmtBRL), rot)} />
        <KpiCard size="compact" icon={DollarSign} label="Faturamento" tom="success" value={fmtBRL(kpis.bruto)}
          {...comDelta(deltaValor(kpis.bruto, ka.bruto, fmtBRL), rot)} />
        <KpiCard size="compact" icon={Percent} label="Markup" infoKey="Markup::vendas-sku" tom="info" value={fmtMarkup(kpis.markup)}
          {...comDelta(deltaPp(kpis.markup, ka.markup), rot)} />
        <KpiCard size="compact" icon={Scale} label="Margem s/ venda" infoKey="Margem s/ venda::vendas-sku" tom="info" value={pct(kpis.margemSVenda)}
          {...comDelta(deltaPp(kpis.margemSVenda, ka.margemSVenda), rot)} />
        {/* infoKey sem entrada de propósito: a descrição de "Unidades" é a da aba Vendas (por pedido) e
            o botão "O que é Unidades" disputaria o nome com o cabeçalho que ordena a tabela. */}
        <KpiCard size="compact" icon={Package} label="Unidades" infoKey="Unidades::vendas-sku" tom="info" value={fmtInt(kpis.unidades)}
          {...comDelta(deltaValor(kpis.unidades, ka.unidades, fmtInt), rot)} />
        <KpiCard size="compact" icon={Boxes} label="SKUs com venda" tom="info" value={fmtInt(kpis.skusComVenda)}
          hint={`${fmtInt(kpis.skusVendaUnica)} ${kpis.skusVendaUnica === 1 ? 'vendeu' : 'venderam'} 1 vez`} />
        <KpiCard size="compact" icon={PieChart} label="Concentração top 5" tom="info" value={pct(kpis.concentracaoTop5)} hint="do lucro positivo" />
        <KpiCard size="compact" icon={ReceiptText} label="Faturamento com custo real" infoKey="Faturamento com custo real::vendas-sku"
          // ponytail: abaixo de 80% com custo real o lucro depende muito do custo estimado; recalibrar com uso.
          tom={kpis.pctBrutoCustoReal != null && kpis.pctBrutoCustoReal < 0.8 ? 'warning' : 'info'} value={pct(kpis.pctBrutoCustoReal)} />
      </div>

      {(insights.length > 0 || variacoes.length > 0) && (
        <div className="grid gap-3 lg:grid-cols-2">
          {insights.length > 0 && (
            <Painel icone={Lightbulb} titulo="Leituras do período">
              <ul className="space-y-1.5 text-sm">
                {insights.map((ins) => (
                  <li key={ins.texto} className="flex gap-2">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary/60" aria-hidden />
                    {!ins.skus?.length ? ins.texto : (
                      <details className="group min-w-0 flex-1">
                        <summary className="cursor-pointer list-none rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                          {ins.texto}{' '}
                          <span className="inline-flex items-center gap-0.5 text-xs font-medium text-muted-foreground">
                            <span className="group-open:hidden">ver quais</span><span className="hidden group-open:inline">ocultar</span>
                            <ChevronRight className="h-3 w-3 transition-transform group-open:rotate-90" aria-hidden />
                          </span>
                        </summary>
                        <ul className="mt-1.5 max-h-48 space-y-0.5 overflow-y-auto pr-1 text-xs">
                          {ins.skus.map((s) => (
                            <li key={s.codigo} className="flex items-baseline gap-2">
                              <LinkDossie to={`/faturamento/sku/${encodeURIComponent(s.codigo)}`} className="min-w-0 truncate">
                                <span title={s.nome}>{s.nome}</span>
                              </LinkDossie>
                              <span className="ml-auto shrink-0 tabular-nums text-muted-foreground">{s.detalhe}</span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            </Painel>
          )}
          {variacoes.length > 0 && (
            <Painel icone={TrendingUp} titulo={`Quem explica a variação do lucro (${rot})`}>
              <ul className="space-y-2 text-sm">
                {variacoes.map((v) => (
                  <li key={v.codigo} className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <LinkDossie to={`/faturamento/sku/${encodeURIComponent(v.codigo)}`} className="min-w-0 truncate">
                        <span title={v.titulo ?? v.codigo}>{v.nome}</span>
                      </LinkDossie>
                      {v.situacao !== 'mudou' && (
                        <span className="shrink-0 rounded-full border px-1.5 text-[10px] font-medium leading-4 text-muted-foreground">
                          {v.situacao === 'entrou' ? 'novo' : 'parou de vender'}
                        </span>
                      )}
                      <span className={cn('ml-auto shrink-0 pl-2 font-medium tabular-nums', v.delta < 0 ? 'text-destructive' : 'text-success')}>
                        {v.delta > 0 ? '+' : '−'}{fmtBRL(Math.abs(v.delta))}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                      <span className="min-w-0 flex-1 truncate">{v.codigo}{v.familia && ` · ${v.familia}`}</span>
                      {/* Barra ∝ |Δ| do maior da lista: mostra quem pesa sem precisar comparar os valores. */}
                      <span className="h-1 w-20 shrink-0 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <span className={cn('block h-full rounded-full', v.delta < 0 ? 'bg-destructive/70' : 'bg-success/70')}
                          style={{ width: `${Math.max(4, (Math.abs(v.delta) / Math.abs(variacoes[0].delta)) * 100)}%` }} />
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </Painel>
          )}
        </div>
      )}

      {barra}

      {filtrosAtivos && tamanhos.porTamanho.length >= 2 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs" role="list" aria-label="Unidades por tamanho" data-testid="por-tamanho">
          <span className="text-muted-foreground">Unidades por tamanho (todas as cores):</span>
          {tamanhos.porTamanho.map((t, i) => (
            <span key={t.tamanho} role="listitem"
              className={cn('rounded-md border px-2 py-0.5 tabular-nums', i === 0 ? 'border-primary/40 bg-primary/10 font-medium text-foreground' : 'text-muted-foreground')}>
              Tam. {t.tamanho} · {fmtInt(t.unidades)} un. ({Math.round((t.unidades / tamanhos.total) * 100)}%)
            </span>
          ))}
        </div>
      )}

      <RankingSku linhas={filtradas} familias={familias} tendencias={dados.tendencias} coberturas={dados.coberturas}
        alertas={dados.alertas} abc={abc} ordem={ordem} onOrdem={(k) => mudar((e) => ({ ...e, ord: k }))} colunas={colunas}
        vazio={(
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            Nenhum SKU com esses filtros.
            <Button variant="link" size="sm" className="ml-1 h-auto p-0 text-sm" onClick={limparFiltros}>Limpar filtros</Button>
          </div>
        )} />

      <div className="space-y-1 text-xs text-muted-foreground">
        {dados.devolucoesNaoAtribuidas > 0 && (
          <p>
            {fmtInt(dados.devolucoesNaoAtribuidas)} {dados.devolucoesNaoAtribuidas === 1 ? 'devolução do período não chega' : 'devoluções do período não chegam'} a um SKU (carrinho ou envio sem pedido).
          </p>
        )}
        <p>
          {dados.historicoDesde
            ? `Histórico desde ${new Date(dados.historicoDesde).toLocaleDateString('pt-BR')}, quando a organização começou a vender pelo PubliAI.`
            : 'Histórico desde a entrada da organização no PubliAI.'}
        </p>
      </div>
    </div>
  );
}
