import { useMemo, type MutableRefObject } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CloudOff, ExternalLink, PackageX, Percent, RotateCcw, Undo2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DataTable, type Column } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { KpiCard } from '@/components/ui/kpi-card';
import { SeletorPeriodo } from '@/components/ui/seletor-periodo';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import { AbasViews } from '@/components/abas-views';
import { BotaoExportar } from '@/components/export/botao-exportar';
import { ExibicaoColunas } from '@/components/exibicao-colunas';
import { FiltroFacetado } from '@/components/filtro-facetado';
import { LinkDossie } from '@/components/faturamento/ranking-sku';
import { ThumbAmpliavel } from '@/components/faturamento/pilha-thumbs';
import { useAnaliseDevolucoes } from '@/hooks/useAnaliseDevolucoes';
import { useExibicao } from '@/hooks/useExibicao';
import { useTextoBusca } from '@/hooks/useTextoBusca';
import { useUrlViva, type UrlViva } from '@/hooks/useUrlViva';
import { useViewsDaTela } from '@/hooks/useViewsDaTela';
import {
  GRUPOS, ROTULO_GRUPO, ROTULO_SITUACAO, SITUACOES, perdaDaLinha, ranking, resumir, serieDevolucoes, type LinhaAnalise, type SituacaoRetorno,
} from '@/lib/analise-devolucoes';
import {
  CHAVE_EXIBICAO_DEV, CONFIG_PADRAO_DEV, PARAM_BUSCA_DEV, PARAM_VIEW_DEV, PARAMS_DE_ESTADO_DEV, REGISTRO_DEV, REPUTACOES, TELA_DEV,
  casaLinhaDev, chaveConfigDev, configDoEstadoDev, contagensDev, escreverEstadoDev, lerEstadoDev, normalizarConfigDev, reputacaoDe,
  type ColunaDev, type EstadoDev, type FacetaDev,
} from '@/lib/analise-devolucoes-url';
import { buildAnaliseDevolucoesReport } from '@/lib/export/adapters';
import { fmtBRL, fmtInt } from '@/lib/formato';
import { MES_ATUAL, comPeriodo, periodoDaQuery, rotuloAnterior, type Periodo } from '@/lib/metricas';
import { fmtDataCurta, urlVendaML } from '@/lib/ml-status';
import { normalizarParaBusca } from '@/lib/texto';
import { deltaPp, deltaValor, type Delta } from '@/lib/vendas-sku';
import { COR_GRUPO, EvolucaoDevolucoes, LegendaGrupos, MotivosDevolucao, ProdutosDevolvidos, nPedidos, nomeDaLinha } from './paineis';

const NADA = '—';
const DIA_MS = 86_400_000;
const pct = (v: number | null) => (v == null ? NADA : `${(v * 100).toFixed(1).replace('.', ',')}%`);
const ROTULO_REPUTACAO: Record<(typeof REPUTACOES)[number], string> = { afeta: 'Afeta', nao_afeta: 'Não afeta', nao_informado: 'Não informado' };
const TOM_SITUACAO: Record<SituacaoRetorno, StatusTone> = {
  chegou: 'success', a_caminho: 'info', outro_destino: 'neutral', nao_voltou: 'warning', sem_retorno: 'warning', nao_informado: 'neutral',
};
const opcoes = <T extends string>(vs: readonly T[], r: Record<T, string>) => vs.map((v) => ({ valor: v, rotulo: r[v] }));

/** Em devolução subir é ruim, e o delta do KpiCard pinta alta de verde: a comparação vai como texto neutro. */
const comDelta = (d: Delta | null, rot: string) => (!d ? {} : {
  hint: `${d.texto.replace(/^[+−]/, (s) => (d.tendencia === 'neutral' ? '' : s))} ${rot}`,
});

const NaoInformado = () => <span className="text-muted-foreground">Não informado</span>;

function colunaDe(id: ColunaDev): Column<LinhaAnalise> {
  const header = REGISTRO_DEV.def(id).rotulo;
  const num = 'whitespace-nowrap text-right tabular-nums';
  switch (id) {
    case 'grupo': return { key: id, header, sortValue: (l) => ROTULO_GRUPO[l.grupo], cell: (l) => (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="size-2 shrink-0 rounded-[2px]" style={{ backgroundColor: COR_GRUPO[l.grupo] }} aria-hidden />{ROTULO_GRUPO[l.grupo]}
      </span>) };
    case 'motivo': return { key: id, header, className: 'min-w-36', sortValue: (l) => l.motivo, cell: (l) => l.motivo };
    case 'valor': return { key: id, header, className: num, sortValue: (l) => l.valor, cell: (l) => (l.valor == null ? <NaoInformado /> : fmtBRL(l.valor)) };
    case 'retorno': return { key: id, header, sortValue: (l) => ROTULO_SITUACAO[l.situacao],
      cell: (l) => <StatusPill tone={TOM_SITUACAO[l.situacao]}>{ROTULO_SITUACAO[l.situacao]}</StatusPill> };
    case 'dias': return { key: id, header, className: num, sortValue: (l) => l.diasRetorno, cell: (l) => (l.diasRetorno == null ? NADA : fmtInt(l.diasRetorno)) };
    case 'perda': return { key: id, header, className: num, sortValue: perdaDaLinha, cell: (l) => {
      const total = perdaDaLinha(l);
      if (total == null) return <NaoInformado />;
      const partes = [l.custoNaoRecuperado == null ? 'produto não informado' : l.custoNaoRecuperado > 0 && `produto ${fmtBRL(l.custoNaoRecuperado)}`,
        l.fretePerdido == null ? 'frete não informado' : l.fretePerdido > 0 && `frete ${fmtBRL(l.fretePerdido)}`].filter(Boolean);
      return (
        <>
          <span className="block">{total === 0 ? NADA : fmtBRL(total)}</span>
          {partes.map((p) => <span key={String(p)} className="block text-xs text-muted-foreground">{p}</span>)}
        </>
      );
    } };
    case 'reputacao': return { key: id, header, sortValue: (l) => ROTULO_REPUTACAO[reputacaoDe(l)],
      cell: (l) => (l.afetaReputacao ? <StatusPill tone="danger">Afeta</StatusPill> : <span className="text-muted-foreground">{ROTULO_REPUTACAO[reputacaoDe(l)]}</span>) };
  }
}
const FIXAS: Column<LinhaAnalise>[] = [
  { key: 'data', header: 'Estorno', className: 'whitespace-nowrap tabular-nums', sortValue: (l) => Date.parse(l.data), cell: (l) => (
    <>
      <span className="block">{fmtDataCurta(l.data)}</span>
      {l.orderId == null ? <span className="text-xs text-muted-foreground">Sem pedido</span> : (
        <a href={urlVendaML(l.packId ?? l.orderId)} target="_blank" rel="noreferrer" aria-label={`Abrir o pedido ${l.packId ?? l.orderId} no Mercado Livre`}
          className="inline-flex items-center gap-1 rounded-sm text-xs text-info max-sm:min-h-11 max-sm:pr-3 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="max-sm:hidden">#{l.packId ?? l.orderId}</span><span className="sm:hidden">Pedido</span><ExternalLink className="size-3" aria-hidden />
        </a>
      )}
    </>) },
  { key: 'produto', header: 'Produto', className: 'min-w-56 max-w-56 sm:max-w-64', sortValue: nomeDaLinha, cell: (l) => (
    <div className="flex items-center gap-2.5">
      <ThumbAmpliavel path={l.imagemPath} titulo={nomeDaLinha(l)} size={32} />
      <div className="min-w-0">
        {l.codigo ? (
          <LinkDossie to={`/faturamento/sku/${encodeURIComponent(l.codigo)}`} className="line-clamp-2 whitespace-normal leading-snug">
            <span title={nomeDaLinha(l)}>{nomeDaLinha({ ...l, cor: null })}</span>
          </LinkDossie>
        ) : <span className="line-clamp-2 whitespace-normal leading-snug" title={nomeDaLinha(l)}>{nomeDaLinha(l)}</span>}
        <span className="block text-xs text-muted-foreground">{l.codigo ?? 'Sem SKU'}{l.cor && ` · ${l.cor}`}{l.unidades > 1 && ` · ${fmtInt(l.unidades)} un.`}</span>
        <span className="block whitespace-normal text-xs tabular-nums sm:hidden">{l.valor == null ? 'Valor não informado' : fmtBRL(l.valor)} · {l.motivo}</span>
      </div>
    </div>) },
];

function Carregando() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Carregando devoluções">
      <Skeleton className="h-9 w-32 rounded-lg" />
      <div className="flex flex-wrap gap-2"><Skeleton className="h-8 w-56" />{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-8 w-24" />)}</div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => <KpiCard key={i} size="compact" label="" value="" loading />)}
      </div>
      <Skeleton className="h-80 w-full rounded-lg" />
      <div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-64 rounded-lg" /><Skeleton className="h-64 rounded-lg" /></div>
      <Skeleton className="h-96 w-full rounded-lg" />
    </div>
  );
}

interface Props {
  /** Escritor único da página (Faturamento), como nas abas Vendas e Vendas SKU. */
  url?: UrlViva & { searchParams: URLSearchParams };
  montagemDecidida?: MutableRefObject<boolean>;
  podeEscrever?: () => boolean;
}

/** Faturamento › Devoluções (ADR-0232): análise. A fila de ação continua em Pós-venda. */
export function AbaAnaliseDevolucoes({ url: urlPagina, montagemDecidida, podeEscrever }: Props = {}) {
  const [spProprio, setSpProprio] = useSearchParams();
  const urlPropria = useUrlViva(spProprio, setSpProprio);
  const { searchParams: search, urlViva, navegar, atualizarUrl } = urlPagina ?? { searchParams: spProprio, ...urlPropria };
  const chavePeriodo = JSON.stringify(['periodo', 'dias', 'de', 'ate'].map((k) => search.get(k)));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- chavePeriodo resume os parâmetros lidos
  const periodo = useMemo(() => periodoDaQuery(search, MES_ATUAL), [chavePeriodo]);
  const setPeriodo = (p: Periodo) => atualizarUrl((sp) => comPeriodo(sp, p));
  const estado = useMemo(() => lerEstadoDev(search), [search]);
  const [textoBusca, setBusca] = useTextoBusca({ urlViva, atualizarUrl }, search, PARAM_BUSCA_DEV);
  const q = normalizarParaBusca(search.get(PARAM_BUSCA_DEV) ?? '');
  const setFaceta = (f: FacetaDev, v: EstadoDev['filtros'][FacetaDev]) =>
    atualizarUrl((sp) => { const e = lerEstadoDev(sp); return escreverEstadoDev(sp, { filtros: { ...e.filtros, [f]: v } }); });
  /** Clique no painel: liga só esse valor; de novo, desliga. */
  const alternar = (f: FacetaDev, v: string) => {
    const at = estado.filtros[f];
    setFaceta(f, at && !at.negar && at.valores.length === 1 && at.valores[0] === v ? null : { valores: [v] });
  };
  const marcados = (f: FacetaDev) => { const at = estado.filtros[f]; return at && !at.negar ? at.valores : []; };

  const { exibicao, setExibicao, editarPeloOperador, exibicaoNaSessao } = useExibicao<ColunaDev>(CHAVE_EXIBICAO_DEV, REGISTRO_DEV.normalizar);
  const viewsTela = useViewsDaTela<ColunaDev>({
    tela: TELA_DEV, normalizar: normalizarConfigDev, configPadrao: CONFIG_PADRAO_DEV, configAtual: configDoEstadoDev(estado, exibicao),
    chave: chaveConfigDev, paramsDeEstado: PARAMS_DE_ESTADO_DEV, paramView: PARAM_VIEW_DEV,
    searchParams: search, urlViva, navegar, setExibicao, exibicaoNaSessao, podeEscrever, montagemDecidida,
  });
  const colunas = useMemo(() => [...FIXAS, ...REGISTRO_DEV.visiveis(exibicao, () => true).map(colunaDe)], [exibicao]);

  const { dados, custosErro, isError, isFetching, refetch } = useAnaliseDevolucoes(periodo);
  const r = useMemo(() => {
    if (!dados) return null;
    const filtrar = (ls: LinhaAnalise[], exceto?: FacetaDev) => ls.filter((l) => casaLinhaDev(l, estado, q, exceto));
    const linhas = filtrar(dados.linhas);
    const passo = Date.parse(dados.janela.ate) - Date.parse(dados.janela.desde) > 120 * DIA_MS ? 'mes' as const : 'semana' as const;
    return {
      linhas, passo, resumo: resumir(linhas), anterior: resumir(filtrar(dados.anteriores)),
      semGrupo: filtrar(dados.linhas, 'grupo'), serie: serieDevolucoes(linhas, dados.janela, passo),
      motivos: ranking(filtrar(dados.linhas, 'motivo'), (l) => l.motivo), produtos: ranking(linhas, (l) => l.codigo),
      contagens: contagensDev(dados.linhas, estado, q),
      opcoesMotivo: [...new Set([...dados.linhas.map((l) => l.motivo), ...(estado.filtros.motivo?.valores ?? [])])]
        .sort((a, b) => a.localeCompare(b, 'pt-BR')).map((v) => ({ valor: v, rotulo: v })),
    };
  }, [dados, estado, q]);

  const filtrosAtivos = !!q || Object.values(estado.filtros).some((f) => !!f?.valores.length);
  const limpar = () => atualizarUrl((sp) => { const n = escreverEstadoDev(sp, { filtros: {} }); n.delete(PARAM_BUSCA_DEV); return n; });
  const seletor = <SeletorPeriodo periodo={periodo} onPeriodo={setPeriodo} mostrarMesAtual rotulo="Estornos em" carregando={isFetching && !!dados} />;

  if (isError && !dados) {
    return (
      <div className="space-y-4">
        {seletor}
        <EmptyState icon={CloudOff} title="Não foi possível carregar as devoluções"
          description="A leitura das devoluções ou das vendas falhou. Tente de novo; se continuar, recarregue a página."
          action={<Button variant="outline" size="sm" onClick={() => { void refetch(); }}>Tentar de novo</Button>} />
      </div>
    );
  }
  if (!dados || !r) return <div className="space-y-4">{seletor}<Carregando /></div>;
  if (dados.linhas.length === 0) {
    const ja90 = periodo.tipo === 'preset' && periodo.dias === 90;
    return (
      <div className="space-y-4">
        {seletor}
        <AbasViews {...viewsTela.props} />
        <EmptyState icon={RotateCcw} title="Nenhuma devolução neste período"
          description={`Nenhum pedido teve estorno por devolução ou mediação no recorte escolhido.${dados.taxa.devolvidos > 0
            ? ` Dos pedidos vendidos nele, ${nPedidos(dados.taxa.devolvidos)} com devolução em outra data (${pct(dados.taxa.taxa)}).` : ''}`}
          action={ja90 ? undefined : <Button variant="outline" size="sm" onClick={() => setPeriodo({ tipo: 'preset', dias: 90 })}>Ver últimos 90 dias</Button>} />
      </div>
    );
  }

  const rot = rotuloAnterior(periodo);
  const { resumo, anterior } = r;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {seletor}
        <BotaoExportar temKpis montarReport={(config) => buildAnaliseDevolucoesReport({ linhas: r.linhas, resumo, taxa: dados.taxa.taxa, periodo, filtros: estado.filtros, busca: textoBusca, config })} />
      </div>

      {isError && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          <p className="min-w-0 flex-1">Falha ao atualizar. Os números são da última leitura que deu certo.</p>
          <Button variant="outline" size="sm" onClick={() => { void refetch(); }}>Tentar de novo</Button>
        </div>
      )}
      {custosErro && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          <p className="min-w-0 flex-1">Falha ao ler os custos dos produtos. A perda fica incompleta até a leitura voltar.</p>
          <Button variant="outline" size="sm" onClick={() => { void refetch(); }}>Tentar de novo</Button>
        </div>
      )}

      <AbasViews {...viewsTela.props} />
      <div className="flex flex-wrap items-center gap-2">
        <Input className="h-8 w-full text-xs sm:w-56" placeholder="Buscar produto, SKU ou pedido…" aria-label="Buscar devolução"
          value={textoBusca} onChange={(e) => setBusca(e.target.value)} />
        <FiltroFacetado titulo="Grupo" opcoes={opcoes(GRUPOS, ROTULO_GRUPO)} filtro={estado.filtros.grupo} contagens={r.contagens.grupo} onChange={(v) => setFaceta('grupo', v)} />
        <FiltroFacetado titulo="Motivo" opcoes={r.opcoesMotivo} filtro={estado.filtros.motivo} contagens={r.contagens.motivo} onChange={(v) => setFaceta('motivo', v)} />
        <FiltroFacetado titulo="Retorno" opcoes={opcoes(SITUACOES, ROTULO_SITUACAO)} filtro={estado.filtros.retorno} contagens={r.contagens.retorno} onChange={(v) => setFaceta('retorno', v)} />
        <FiltroFacetado titulo="Reputação" opcoes={opcoes(REPUTACOES, ROTULO_REPUTACAO)} filtro={estado.filtros.reputacao} contagens={r.contagens.reputacao} onChange={(v) => setFaceta('reputacao', v)} />
        {filtrosAtivos && <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs text-muted-foreground" onClick={limpar}>Limpar <X className="size-3.5" /></Button>}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard size="compact" icon={Undo2} label="Valor estornado" infoKey="Valor estornado::devolucoes" tom="danger" value={fmtBRL(resumo.valor)}
          {...(resumo.semValor > 0 ? { hint: `${nPedidos(resumo.semValor)} sem valor informado` } : comDelta(deltaValor(resumo.valor, anterior.valor, fmtBRL), rot))} />
        <KpiCard size="compact" icon={RotateCcw} label="Pedidos estornados" infoKey="Pedidos estornados::devolucoes" tom="info" value={fmtInt(resumo.pedidos)}
          {...comDelta(deltaValor(resumo.pedidos, anterior.pedidos, fmtInt), rot)} />
        <KpiCard size="compact" icon={Percent} label="Taxa de devolução" infoKey="Taxa de devolução::devolucoes" tom="info" value={pct(dados.taxa.taxa)}
          hint={filtrosAtivos ? 'do período inteiro, sem os filtros' : comDelta(deltaPp(dados.taxa.taxa, dados.taxaAnterior.taxa), rot).hint
            ?? `${fmtInt(dados.taxa.devolvidos)} de ${nPedidos(dados.taxa.base)}`} />
        <KpiCard size="compact" icon={PackageX} label={resumo.incompletos > 0 ? 'Perda conhecida' : 'Perda'} infoKey="Perda::devolucoes" tom="warning"
          value={resumo.perda == null ? 'Não informada' : fmtBRL(resumo.perda)}
          hint={`${resumo.custo == null ? 'Produto não informado' : `${fmtBRL(resumo.custo)} produto`}, ${resumo.frete == null ? 'frete não informado' : `${fmtBRL(resumo.frete)} frete`}${resumo.incompletos > 0 ? `. ${nPedidos(resumo.incompletos)} com dado faltando` : ''}`} />
      </div>

      <EvolucaoDevolucoes serie={r.serie} passo={r.passo}>
        <LegendaGrupos linhas={r.semGrupo} marcados={marcados('grupo')} onGrupo={(g) => alternar('grupo', g)} />
      </EvolucaoDevolucoes>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <MotivosDevolucao itens={r.motivos} marcados={marcados('motivo')} onMotivo={(m) => alternar('motivo', m)} />
        <ProdutosDevolvidos itens={r.produtos} semProduto={r.linhas.filter((l) => l.codigo == null).length} />
      </div>

      <section className="space-y-2" aria-labelledby="devolucoes-pedidos">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="devolucoes-pedidos" className="text-sm font-medium">
            Pedidos <span className="font-normal tabular-nums text-muted-foreground">{fmtInt(r.linhas.length)}{filtrosAtivos && ` de ${fmtInt(dados.linhas.length)}`}</span>
          </h3>
          <ExibicaoColunas registro={REGISTRO_DEV} fixasInicio={['Estorno', 'Produto']} fixasFim={[]} exibicao={exibicao} disponivel={() => true} onChange={editarPeloOperador} />
        </div>
        <DataTable className="bg-card" columns={colunas} rows={r.linhas} rowKey={(l) => String(l.claimId)} defaultSort={{ key: 'data', dir: 'desc' }}
          empty={(
            <div className="px-4 py-10 text-center text-sm text-muted-foreground">
              Nenhuma devolução com esses filtros.
              <Button variant="link" size="sm" className="ml-1 h-auto p-0 text-sm" onClick={limpar}>Limpar filtros</Button>
            </div>
          )} />
      </section>
    </div>
  );
}
