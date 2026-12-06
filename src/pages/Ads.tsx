import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, CalendarClock, CalendarX2, Megaphone, RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { CarregandoMarca } from '@/components/ui/carregando-marca';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAdsPainel } from '@/hooks/useAdsPainel';
import { useAdsCampanhas } from '@/hooks/useAdsCampanhas';
import { useAdsMetricas } from '@/hooks/useAdsMetricas';
import type { PedidoAdsMetricas } from '../../supabase/functions/_shared/ads/metricas';
import {
  MOTIVOS_PERIODO_ADS, PERIODO_PADRAO_ADS, resolverPeriodoAds, type DiasAds, type PeriodoAds,
} from '@/lib/ads-painel-dados';
import { indicadoresAds, lidoAsAds } from '@/lib/ads-metricas';
import { contarFamiliasAds, ehEstadoAcesso } from '@/lib/ads-apresentacao';
import { useUrlViva } from '@/hooks/useUrlViva';
import { useTextoBusca } from '@/hooks/useTextoBusca';
import { useExibicao } from '@/hooks/useExibicao';
import { useViewsDaTela } from '@/hooks/useViewsDaTela';
import type { FiltroValores } from '@/lib/faceta';
import { FiltroFacetado } from '@/components/filtro-facetado';
import { ExibicaoColunas } from '@/components/exibicao-colunas';
import { BarraTabelaAds } from '@/components/ads/barra-tabela-ads';
import {
  CHAVE_EXIBICAO_FAMILIAS, CONFIG_PADRAO_FAMILIAS, PARAM_BUSCA_FAMILIAS, PARAM_VIEW_FAMILIAS, PARAMS_DE_ESTADO_FAMILIAS,
  REGISTRO_FAMILIAS, TELA_FAMILIAS, chaveConfigFamilias, configDoEstadoFamilias, escreverEstadoFamilias, lerEstadoFamilias,
  normalizarConfigFamilias, recorteFamilias, urlVerAcima, urlVerDesempenho,
  type ColunaFamilias, type EstadoFamilias, type FaixaAds,
} from '@/lib/ads-familias-url';
import {
  CONFIG_PADRAO_CAMPANHAS, PARAM_BUSCA_CAMPANHAS, PARAM_VIEW_CAMPANHAS, PARAMS_DE_ESTADO_CAMPANHAS, TELA_CAMPANHAS,
  chaveConfigCampanhas, configDoEstadoCampanhas, escreverEstadoCampanhas, lerEstadoCampanhas, normalizarConfigCampanhas,
} from '@/lib/ads-campanhas-url';
import { inicioAtribuicaoAberta } from '@/lib/sku-ads';
import { PeriodoAdsSeletor, type CompararAds } from '@/components/ads/periodo-ads';
import { FaixaKpis } from '@/components/ads/faixa-kpis';
import { SerieDiaria } from '@/components/ads/serie-diaria';
import { LinhaResultado, ResumoConta } from '@/components/ads/resumo-conta';
import { RankingFamilias } from '@/components/ads/ranking-familias';
import { IntegridadeAds } from '@/components/ads/integridade-ads';
import { Aviso, AvisoAcesso, AVISO } from '@/components/ads/aviso';
import { AbaCampanhas } from '@/components/ads/campanhas/aba-campanhas';
import type { ControleCampanhas } from '@/components/ads/campanhas/tabela-campanhas';
import type { PedidoBaseDetalhe } from '@/components/ads/campanhas/detalhe-campanha';
import { contarFamiliasEmAlerta } from '@/components/ads/campanhas/formato-campanha';
import { TELA_ADS } from '@/components/ads/tela-ads';
import { dataBRT } from '@/components/sku-dossie/formato-dossie';

// Contexto único (plano ads-redesign §3.1): período, comparação e aba valem para as duas abas e vivem na URL
// (?aba=&periodo=7|30|90|mes_atual|range&desde=&ate=&comparar=). A preferência antiga só entra quando a URL não diz.
const CHAVE = 'ads-painel-dias';
const CHAVE_ABA = 'ads-aba';

function presetDe(v: string | null): PeriodoAds | null {
  if (v === 'mes_atual') return { tipo: 'mes_atual' };
  if (v === '7' || v === '30' || v === '90') return { tipo: 'preset', dias: Number(v) as DiasAds };
  return null;
}

function periodoSalvo(): PeriodoAds {
  try {
    return presetDe(localStorage.getItem(CHAVE)) ?? PERIODO_PADRAO_ADS;
  } catch {
    return PERIODO_PADRAO_ADS;
  }
}

/** `periodo=range` passa como veio, até com datas ausentes ou ilegíveis: o resolvedor dá o motivo (data_invalida,
 *  ordem, futuro, retenção) e nenhuma outra janela é consultada. Só `periodo` ausente ou desconhecido recai na
 *  preferência. */
function periodoDaUrl(p: URLSearchParams): PeriodoAds | null {
  if (p.get('periodo') !== 'range') return presetDe(p.get('periodo'));
  return { tipo: 'range', desde: p.get('desde') ?? '', ate: p.get('ate') ?? '' };
}

const identidade = (p: PeriodoAds) =>
  (p.tipo === 'preset' ? String(p.dias) : p.tipo === 'range' ? `range:${p.desde}:${p.ate}` : p.tipo);

/** Dia literal YYYY-MM-DD → DD/MM/AAAA (sem `new Date`, que leria o dia em UTC). */
const dataDia = (dia: string) =>
  `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;

const BOTAO_ACAO = 'h-8 max-sm:h-11 pointer-coarse:h-11';

type Aba = 'desempenho' | 'campanhas';
const abaValida = (v: string | null): Aba | null => (v === 'desempenho' || v === 'campanhas' ? v : null);
// Desempenho sem dado para mostrar (ou campanha recém-criada): a aba útil é Campanhas.
const ESTADOS_SEM_DADO: readonly string[] = ['sem_ads', 'aguardando_mes', 'sem_coleta', 'coletando'];

const OPCOES_FAIXA: { valor: FaixaAds; rotulo: string }[] = [
  { valor: 'acima', rotulo: 'Acima do equilíbrio' },
  { valor: 'dentro', rotulo: 'Dentro do equilíbrio' },
  { valor: 'sem_referencia', rotulo: 'Sem referência' },
];
/** Card aceso = Faixa é exatamente aquele valor ("é"). */
const faixaDoCardDe = (e: EstadoFamilias) =>
  (e.faixa && !e.faixa.negar && e.faixa.valores.length === 1 ? e.faixa.valores[0] : null);
// Campanhas não têm Exibição livre (a Visão é o controle de colunas e vai na `q` da view).
const semExibicao = () => {};

function abaSalva(): Aba | null {
  try {
    return abaValida(localStorage.getItem(CHAVE_ABA));
  } catch {
    return null;
  }
}

export default function Ads() {
  const [params, setParams] = useSearchParams();
  // Escritor único da página (ADR-0219 F8): aba, período e os filtros das duas tabelas partem da mesma URL viva.
  const url = useUrlViva(params, setParams);
  const { urlViva, navegar, atualizarUrl } = url;
  const periodo = periodoDaUrl(params) ?? periodoSalvo();
  const comparar: CompararAds = params.get('comparar') === 'nenhum' ? 'nenhum' : 'anterior';
  const {
    painel,
    resultadoConta,
    metricasConta,
    metricasContaDesatualizada,
    janela,
    comparacao,
    situacaoPeriodo,
    historicoDesde,
    ultimoOkEm,
    faturamentoConta,
    blocos,
    isFetching,
    isError,
    refetch,
    atualizar,
  } = useAdsPainel(periodo, comparar);

  const [automatica, setAutomatica] = useState<Aba | null>(null);
  const [foco, setFoco] = useState<string | null>(null);
  // Contador do atalho "Ver famílias acima do equilíbrio": cada clique remonta o ranking já filtrado.
  const [atalho, setAtalho] = useState(0);

  // URL > escolha guardada > decisão automática (uma única vez, quando o estado do painel já é conhecido, sem
  // piscar). A automática nunca vai para a URL e nunca vence uma escolha explícita, por mais tardia a resposta.
  const escolha = abaValida(params.get('aba')) ?? abaSalva();
  // Período inválido já decide (Desempenho): o motivo aparece nas duas abas e o seletor fica acima delas.
  // Sem acesso à Publicidade (conexão, anunciante, permissão): um aviso só, no lugar das duas abas. A leitura ao
  // vivo da conta manda; o estado do painel (vem da coleta, pode ser antigo) só vale enquanto ela não responde.
  // Leitura ao vivo válida com coleta recusada: os blocos ficam e o aviso da coleta vai para as famílias.
  const estadoAcesso = metricasConta
    ? (ehEstadoAcesso(metricasConta.estado) ? metricasConta.estado : null)
    : painel && ehEstadoAcesso(painel.estado) ? painel.estado : null;
  const estadoPainel = situacaoPeriodo === 'aguardando_mes' || situacaoPeriodo === 'invalido'
    ? situacaoPeriodo : painel?.estado ?? (isError || blocos.grupos.isError ? 'erro' : estadoAcesso);
  if (escolha === null && automatica === null && estadoPainel !== null) {
    setAutomatica(ESTADOS_SEM_DADO.includes(estadoPainel) ? 'campanhas' : 'desempenho');
  }
  const aba: Aba | null = escolha ?? automatica;
  // A mesma regra, lida da URL viva: as views de cada tabela só escrevem com a aba dela ativa (a automática e a
  // salva nunca vão para a URL).
  const automaticaRef = useRef(automatica);
  automaticaRef.current = automatica;
  const abaEfetiva = useCallback(
    (): Aba | null => abaValida(urlViva.current.get('aba')) ?? abaSalva() ?? automaticaRef.current, [urlViva]);

  // ---- Ranking de famílias (ADR-0219 F8): filtros na URL com prefixo `f`, views 'ads-familias' ----
  // Hooks aqui, acima das abas e da `key` do ranking: trocar aba ou período não refaz Exibição nem a montagem.
  const estadoF = useMemo(() => lerEstadoFamilias(params), [params]);
  const buscaF = params.get(PARAM_BUSCA_FAMILIAS) ?? '';
  const [textoBuscaF, setBuscaF] = useTextoBusca(url, params, PARAM_BUSCA_FAMILIAS);
  const exibF = useExibicao<ColunaFamilias>(CHAVE_EXIBICAO_FAMILIAS, REGISTRO_FAMILIAS.normalizar);
  const colunasF = REGISTRO_FAMILIAS.visiveis(exibF.exibicao, () => true);
  const familiasDecidida = useRef(false);
  // "Ver desempenho" limpou o ranking para a família aparecer: a favorita não abre por cima (as colunas de um link
  // ficam). "Ver famílias acima" não precisa: a Faixa que ele escreve já barra a favorita.
  const atalhoFamilias = useRef(false);
  const bloqueiaFavoritaF = useCallback(() => atalhoFamilias.current, []);
  const viewsF = useViewsDaTela<ColunaFamilias>({
    tela: TELA_FAMILIAS, normalizar: normalizarConfigFamilias, configPadrao: CONFIG_PADRAO_FAMILIAS,
    configAtual: configDoEstadoFamilias(estadoF, exibF.exibicao), chave: chaveConfigFamilias,
    paramsDeEstado: PARAMS_DE_ESTADO_FAMILIAS, paramView: PARAM_VIEW_FAMILIAS, searchParams: params, urlViva, navegar,
    setExibicao: exibF.setExibicao, exibicaoNaSessao: exibF.exibicaoNaSessao, montagemDecidida: familiasDecidida,
    bloqueiaFavorita: bloqueiaFavoritaF, podeEscrever: () => abaEfetiva() === 'desempenho',
  });
  const filtrandoF = !!estadoF.faixa || !!buscaF.trim();
  // Sem lista para mostrar (sem Ads, zero famílias), a barra fica com filtro ou view ativa: sempre há como sair.
  const barraSemListaF = filtrandoF || params.has(PARAM_VIEW_FAMILIAS);
  const mudarF = (e: EstadoFamilias) => atualizarUrl(sp => escreverEstadoFamilias(sp, e));
  // Decide pela URL viva: dois cliques antes do re-render ligam e desligam.
  const alternarCardF = (f: FaixaAds) => atualizarUrl(sp =>
    escreverEstadoFamilias(sp, { faixa: faixaDoCardDe(lerEstadoFamilias(sp)) === f ? null : { valores: [f] } }));
  // Limpar / "Todas" / "Ver todas": faixa e busca saem; aba, período e view ficam.
  const limparF = () => atualizarUrl(sp => {
    const n = escreverEstadoFamilias(sp, { faixa: null });
    n.delete(PARAM_BUSCA_FAMILIAS);
    return n;
  });

  // ---- Campanhas (ADR-0219 F8): prefixo `c`, views 'ads-campanhas' ----
  const estadoC = useMemo(() => lerEstadoCampanhas(params), [params]);
  const [textoBuscaC, setBuscaC] = useTextoBusca(url, params, PARAM_BUSCA_CAMPANHAS);
  const campanhasDecidida = useRef(false);
  const semColunasNaSessao = useRef(true);
  const viewsC = useViewsDaTela<never>({
    tela: TELA_CAMPANHAS, normalizar: normalizarConfigCampanhas, configPadrao: CONFIG_PADRAO_CAMPANHAS,
    configAtual: configDoEstadoCampanhas(estadoC), chave: chaveConfigCampanhas,
    paramsDeEstado: PARAMS_DE_ESTADO_CAMPANHAS, paramView: PARAM_VIEW_CAMPANHAS, searchParams: params, urlViva, navegar,
    setExibicao: semExibicao, exibicaoNaSessao: semColunasNaSessao, montagemDecidida: campanhasDecidida,
    podeEscrever: () => abaEfetiva() === 'campanhas',
  });
  const controleC: ControleCampanhas = {
    estado: estadoC, busca: params.get(PARAM_BUSCA_CAMPANHAS) ?? '', textoBusca: textoBuscaC, setBusca: setBuscaC,
    mudar: m => atualizarUrl(sp => escreverEstadoCampanhas(sp, m(lerEstadoCampanhas(sp)))),
    limpar: () => atualizarUrl(sp => {
      const n = escreverEstadoCampanhas(sp, { ...lerEstadoCampanhas(sp), status: null });
      n.delete(PARAM_BUSCA_CAMPANHAS);
      return n;
    }),
    views: viewsC.props,
  };
  const campanhasDados = useAdsCampanhas(aba === 'campanhas');
  const emAlerta = contarFamiliasEmAlerta(campanhasDados.campanhas);

  const gravarUrl = (mudar: (p: URLSearchParams) => void) => atualizarUrl(p => { mudar(p); return p; });

  const salvarAba = (proxima: Aba) => {
    try {
      localStorage.setItem(CHAVE_ABA, proxima);
    } catch {
      // A escolha continua válida nesta visita (está na URL).
    }
  };
  const trocarAba = (proxima: Aba) => {
    gravarUrl(p => p.set('aba', proxima));
    salvarAba(proxima);
  };
  const codigosComDesempenho = new Set((painel?.familias ?? []).map(f => f.codigoPai));
  // Uma escrita só (aba + filtros do ranking): a família focada precisa aparecer.
  const verDesempenho = (codigoPai: string) => {
    atalhoFamilias.current = true;
    setFoco(codigoPai);
    setAtalho(0);
    atualizarUrl(urlVerDesempenho);
    salvarAba('desempenho');
  };

  const escolherContexto = ({ periodo: proximo, comparar: cmp }: { periodo: PeriodoAds; comparar: CompararAds }) => {
    const valor = proximo.tipo === 'preset' ? String(proximo.dias) : proximo.tipo;
    if (identidade(proximo) !== identidade(periodo)) {
      setFoco(null);
      setAtalho(0);
    }
    gravarUrl(p => {
      p.set('periodo', valor);
      if (proximo.tipo === 'range') {
        p.set('desde', proximo.desde);
        p.set('ate', proximo.ate);
      } else {
        p.delete('desde');
        p.delete('ate');
      }
      if (cmp === 'nenhum') p.set('comparar', 'nenhum');
      else p.delete('comparar');
    });

    // Preferência antiga só guarda presets: um range vive só na URL.
    if (proximo.tipo === 'range') return;
    try {
      localStorage.setItem(CHAVE, valor);
    } catch {
      // A seleção continua válida nesta visita.
    }
  };
  const escolherPeriodo = (proximo: PeriodoAds) => escolherContexto({ periodo: proximo, comparar });
  const atual = periodo.tipo === 'preset' ? String(periodo.dias) : periodo.tipo;

  const pedido = useMemo<PedidoBaseDetalhe | null>(
    () => (janela ? { desde: janela.desde, ate: janela.ate, comparar } : null),
    [janela, comparar],
  );
  // Tabela de campanhas do período: lida aqui (só com a aba aberta) para o Atualizar do cabeçalho alcançá-la.
  const pedidoCampanhas = useMemo<PedidoAdsMetricas | null>(() => (pedido ? { ...pedido, escopo: 'campanhas' } : null), [pedido]);
  const metricasCampanhas = useAdsMetricas(pedidoCampanhas, aba === 'campanhas' && pedidoCampanhas !== null);
  const atualizarTudo = () => {
    void atualizar();
    if (aba !== 'campanhas') return;
    void metricasCampanhas.atualizar();
    void campanhasDados.atualizar();
  };

  const provisoria = comparar === 'anterior' && metricasConta?.comparacao.estado === 'provisoria';
  const contexto = (
    <div className="mb-6 space-y-2">
      <PeriodoAdsSeletor valor={periodo} comparar={comparar} onChange={escolherContexto} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
        {janela && <span>{`${dataDia(janela.desde)} a ${dataDia(janela.ate)} · BRT`}</span>}
        {janela && comparar === 'anterior' && comparacao?.tipo === 'pronta' && (
          <span className="inline-flex items-center gap-1.5">
            {`Comparado com ${dataDia(comparacao.janela.desde)} a ${dataDia(comparacao.janela.ate)}`}
            {provisoria && <span>Comparação provisória: o ML ainda pode revisar a atribuição de vendas.</span>}
          </span>
        )}
        {janela && comparar === 'anterior' && comparacao?.tipo === 'indisponivel' && (
          <span>Sem comparação: o período anterior está fora do histórico disponível no ML.</span>
        )}
        {isFetching && <span role="status">Atualizando…</span>}
      </div>
    </div>
  );

  const verificar = (
    <Button variant="outline" size="sm" className={BOTAO_ACAO} onClick={() => refetch()}>Verificar novamente</Button>
  );

  // Sem janela pronta não há número em nenhuma das abas.
  let semPeriodo: ReactNode = null;
  if (situacaoPeriodo === 'aguardando_mes') {
    semPeriodo = (
      <EmptyState
        icon={CalendarClock}
        title="Aguardando o primeiro dia de Ads deste mês"
        description="Os dados de hoje ainda não entram no painel. O mês aparecerá quando houver um dia encerrado coletado."
        action={(
          <Button variant="outline" size="sm" className={BOTAO_ACAO}
            onClick={() => escolherPeriodo({ tipo: 'preset', dias: 30 })}>
            Ver últimos 30 dias
          </Button>
        )}
      />
    );
  } else if (situacaoPeriodo === 'invalido') {
    const r = resolverPeriodoAds(periodo, new Date(), null);
    semPeriodo = (
      <EmptyState
        icon={CalendarX2}
        title="Período inválido"
        description={r.tipo === 'invalido' ? MOTIVOS_PERIODO_ADS[r.motivo] : 'Escolha outro período.'}
        action={(
          <Button variant="outline" size="sm" className={BOTAO_ACAO} onClick={() => escolherPeriodo(PERIODO_PADRAO_ADS)}>
            Ver mês atual
          </Button>
        )}
      />
    );
  }

  // ---- Conta inteira: os mesmos KPIs, gráfico e resultado nas duas abas ----
  const kpiAtual = useMemo(
    () => (metricasConta?.atual ? indicadoresAds(metricasConta.atual.resumo, faturamentoConta?.atual ?? null) : null),
    [metricasConta, faturamentoConta],
  );
  const kpiAnterior = useMemo(
    () => (comparar === 'anterior' && metricasConta?.anterior
      ? indicadoresAds(metricasConta.anterior.resumo, faturamentoConta?.anterior ?? null) : null),
    [comparar, metricasConta, faturamentoConta],
  );
  let kpis: ReactNode;
  if (!metricasConta) {
    kpis = blocos.conta.isError ? (
      <div role="alert" className="rounded-lg border border-border bg-card p-4 text-sm">
        <p className="flex items-start gap-2">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
          Não foi possível ler as métricas da conta no Mercado Livre.
        </p>
        <Button variant="outline" size="sm" className={`mt-3 ${BOTAO_ACAO}`} onClick={() => refetch()}>Tentar novamente</Button>
      </div>
    ) : <FaixaKpis atual={{}} anterior={null} comparacao="desligada" loading />;
  } else if (!kpiAtual || (metricasConta.estado !== 'ok' && metricasConta.estado !== 'parcial')) {
    kpis = <Aviso texto={AVISO[metricasConta.estado] ?? 'Não foi possível ler as métricas da conta neste período.'} />;
  } else {
    // Comparação que falhou na leitura (a de fora da retenção já é explicada no cabeçalho): o período atual fica.
    const motivoComparacao = comparar === 'anterior' && comparacao?.tipo === 'pronta'
      && metricasConta.comparacao.estado === 'indisponivel' ? metricasConta.comparacao.motivo : undefined;
    // Falha ao atualizar com a leitura anterior em mãos: valores mantidos, falha visível e recuperável.
    const lidoEm = metricasConta.atual?.lidoEm;
    kpis = (
      <>
        {metricasContaDesatualizada && (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
            <AlertTriangle aria-hidden className="size-4 shrink-0 text-warning" />
            <span>{`Não foi possível atualizar a conta agora; os valores exibidos são da leitura${lidoEm ? ` das ${lidoAsAds(lidoEm)}` : ' anterior'}.`}</span>
            <Button variant="outline" size="sm" className={BOTAO_ACAO} onClick={() => refetch()}>Tentar novamente</Button>
          </div>
        )}
        {motivoComparacao !== undefined && (
          <p className="text-xs text-muted-foreground">
            {motivoComparacao ? `Comparação indisponível: ${motivoComparacao}` : 'Comparação indisponível.'}
          </p>
        )}
        <FaixaKpis atual={kpiAtual} anterior={kpiAnterior}
          comparacao={comparar === 'nenhum' ? 'desligada' : metricasConta.comparacao.estado} />
        {metricasConta.atual && (
          <SerieDiaria serie={metricasConta.atual.serie} janela={metricasConta.atual.janela} completo={metricasConta.atual.completo}
            provisorioDesde={inicioAtribuicaoAberta(metricasConta.atual.janela, metricasConta.atual.lidoEm)} />
        )}
      </>
    );
  }

  const liberado = painel?.semaforoLiberado ?? false;
  const contagem = painel ? contarFamiliasAds(painel.familias, liberado) : null;
  const temAcima = contagem != null && contagem.acima + contagem.semEspaco > 0;
  const recorteF = painel ? recorteFamilias(painel.familias, estadoF, buscaF, liberado) : null;
  const barraFamilias = (
    <BarraTabelaAds views={viewsF.props} textoBusca={textoBuscaF} onBusca={setBuscaF}
      rotuloBusca="Buscar família por nome ou código" filtrando={filtrandoF} onLimpar={limparF}
      faceta={<FiltroFacetado titulo="Faixa" opcoes={OPCOES_FAIXA} filtro={estadoF.faixa} contagens={recorteF?.contagens}
        onChange={v => mudarF({ faixa: v as FiltroValores<FaixaAds> | null })} />}
      direita={<ExibicaoColunas registro={REGISTRO_FAMILIAS} fixasInicio={['Família']} fixasFim={['Detalhes']}
        exibicao={exibF.exibicao} disponivel={() => true} onChange={exibF.editarPeloOperador} />} />
  );
  const rankingRef = useRef<HTMLDivElement>(null);
  const verAcima = () => {
    setFoco(null);
    setAtalho(n => n + 1);
    atualizarUrl(urlVerAcima);
    salvarAba('desempenho');
    // O ranking remonta já filtrado; rola até ele depois do commit.
    requestAnimationFrame(() => rankingRef.current?.scrollIntoView?.({
      block: 'start',
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    }));
  };

  const erroLeituraConta = !metricasConta && blocos.conta.isError;
  const resumo = (comComposicao: boolean) => {
    if (!resultadoConta) {
      // Leitura da conta com erro: o alerta dos KPIs já explica e oferece a nova consulta.
      if (erroLeituraConta) return null;
      if (isError || blocos.conta.isError) {
        return (
          <div role="alert" className="rounded-lg border border-border bg-card p-4 text-sm">
            <p className="flex items-start gap-2">
              <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
              Não foi possível carregar as vendas do período. O resultado da conta e o das famílias ficam indisponíveis.
            </p>
            <Button variant="outline" size="sm" className={`mt-3 ${BOTAO_ACAO}`} onClick={() => refetch()}>Tentar novamente</Button>
          </div>
        );
      }
      return <Skeleton aria-hidden className="h-48 w-full rounded-lg" />;
    }
    return (
      <ResumoConta
        conta={resultadoConta.conta}
        motivo={blocos.conta.motivo ?? resultadoConta.motivo}
        historicoDesde={historicoDesde}
        faturamentoConta={faturamentoConta?.atual.valor ?? null}
        // Composição só com a coleta conciliada com a leitura ao vivo (já implica grupos cobertos): sem isso,
        // famílias/compartilhado da coleta ficariam ao lado de um investimento de outra base (ADR-0179 emenda, item 6).
        composicao={comComposicao && painel?.conciliacao?.estado === 'ok' ? painel.conta ?? undefined : undefined}
        onVerAcima={temAcima && !comComposicao ? verAcima : undefined}
      />
    );
  };

  // Linha-resumo acima da faixa: mesmo resultado do ResumoConta (sem recalcular), atalho só em Desempenho.
  const linhaResumo = (comAtalho: boolean) => resultadoConta && (
    <LinhaResultado conta={resultadoConta.conta} motivo={blocos.conta.motivo ?? resultadoConta.motivo}
      historicoDesde={historicoDesde} onVerAcima={comAtalho && temAcima ? verAcima : undefined} />
  );

  const blocoConta = (comComposicao: boolean) => (
    <div className="space-y-6">
      {linhaResumo(comComposicao)}
      <section aria-labelledby="ads-conta-inteira" className="space-y-3">
        <h2 id="ads-conta-inteira" className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Conta inteira</h2>
        {kpis}
      </section>
      {resumo(comComposicao)}
    </div>
  );

  // Integridade e procedência: fim das duas abas (plano §3.2, linha 5), só com o painel montado.
  // `divergenciaNoResumo`: em Desempenho o resumo (com composição) já avisa; em Campanhas avisa aqui.
  const integridade = (divergenciaNoResumo: boolean) => painel && janela && painel.estado === 'ok' && (
    <IntegridadeAds painel={painel} janelaDesde={janela.desde} historicoDesde={historicoDesde}
      coletadoEm={ultimoOkEm} lidoEm={metricasConta?.atual?.lidoEm ?? null} divergenciaNoResumo={divergenciaNoResumo} />
  );

  // ---- Desempenho: famílias e integridade ----
  let corpo: ReactNode;
  let rankingNoCorpo = false;
  if (isError) {
    // A nova consulta fica no alerta do resultado (mesma causa: vendas).
    corpo = <p className="text-sm text-muted-foreground">Famílias indisponíveis: as vendas do período não carregaram.</p>;
  } else if (blocos.grupos.isError) {
    corpo = (
      <div role="alert" className="rounded-lg border border-border bg-card p-4 text-sm">
        <p className="flex items-start gap-2">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
          Não foi possível carregar as famílias do período.
        </p>
        <Button variant="outline" size="sm" className={`mt-3 ${BOTAO_ACAO}`} onClick={() => refetch()}>Tentar novamente</Button>
      </div>
    );
  } else if (!painel) {
    corpo = <CarregandoMarca rotulo="Carregando" mensagem="Calculando o gasto e o resultado das famílias…" />;
  } else if (painel.estado === 'sem_coleta' || painel.estado === 'coletando') {
    corpo = <Aviso texto={AVISO[painel.estado]!} acao={verificar} />;
  } else if (ehEstadoAcesso(painel.estado)) {
    corpo = <AvisoAcesso estado={painel.estado} />;
  } else if (painel.estado === 'sem_ads') {
    corpo = (
      <EmptyState
        icon={Megaphone}
        title="Sem investimento em Ads neste período"
        description="Suas campanhas continuam disponíveis."
        action={(
          <div className="flex flex-wrap justify-center gap-2">
            {atual !== '90' && (
              <Button variant="outline" size="sm" className={BOTAO_ACAO}
                onClick={() => escolherPeriodo({ tipo: 'preset', dias: 90 })}>
                Ver últimos 90 dias
              </Button>
            )}
            <Button variant="outline" size="sm" className={BOTAO_ACAO} onClick={() => trocarAba('campanhas')}>
              Ver campanhas
            </Button>
          </div>
        )}
      />
    );
  } else {
    rankingNoCorpo = true;
    corpo = (
      <>
        {!painel.semaforoLiberado && (
          <p className="text-xs text-muted-foreground">Semáforo em validação: por ora o painel mostra o ACOS de equilíbrio de cada família como referência, sem verde ou vermelho.</p>
        )}
        {/* A key reinicia ordem e detalhes ao trocar seleção, janela, foco ou atalho; os filtros vivem na URL. */}
        <div ref={rankingRef} className="scroll-mt-4 space-y-6">
        <RankingFamilias key={`${atual}:${janela?.desde}:${janela?.ate}:${foco}:${atalho}`} painel={painel}
          historicoDesde={historicoDesde} focoCodigoPai={foco} controle={{
            lista: recorteF?.familias ?? [], faixaDoCard: faixaDoCardDe(estadoF), semFiltro: !filtrandoF,
            buscando: !!buscaF.trim(), alternarCard: alternarCardF, limpar: limparF, colunas: colunasF, barra: barraFamilias,
            barraSemLista: barraSemListaF,
          }} />
        {integridade(true)}
        </div>
      </>
    );
  }

  const bloqueio = estadoAcesso && <AvisoAcesso estado={estadoAcesso} />;
  const contagemAlerta = (
    <StatusPill tone="warning" title={emAlerta === 1 ? '1 família em alerta' : `${emAlerta} famílias em alerta`}>
      <span aria-hidden>{emAlerta}</span>
      <span className="sr-only">{emAlerta === 1 ? '1 família em alerta' : `${emAlerta} famílias em alerta`}</span>
    </StatusPill>
  );
  const desempenho = (
    <div className="space-y-6">
      {semPeriodo ?? bloqueio ?? (
        <>
          {blocoConta(true)}
          {/* Sem ranking (sem Ads no período, coleta, erro): filtro vindo de link ou view continua removível. */}
          {!rankingNoCorpo && barraSemListaF && barraFamilias}
          {corpo}
        </>
      )}
      <div className="space-y-1 text-xs text-muted-foreground">
        <p>Despesa informada pela API de Ads do Mercado Livre.</p>
        {!resultadoConta && <p>Resultado depois da despesa de Ads; não é o lucro causado pelo Ads.</p>}
        <p>
          {historicoDesde
            ? `Vendas desde ${dataBRT(historicoDesde)}, quando a organização começou a vender pelo PubliAI.`
            : 'Vendas desde a entrada da organização no PubliAI.'}
        </p>
      </div>
    </div>
  );

  return (
    <div className={`mx-auto w-full min-w-0 max-w-[1440px] p-4 sm:p-6 ${TELA_ADS}`}>
      <PageHeader
        title="Ads"
        subtitle="Quanto o Ads custa e o que sobra depois dele."
        actions={(
          <Button variant="outline" size="sm" className={BOTAO_ACAO} disabled={isFetching} onClick={atualizarTudo}>
            <RefreshCw aria-hidden className="h-4 w-4" />
            Atualizar
          </Button>
        )}
      />
      {contexto}
      {aba === null ? (
        <CarregandoMarca rotulo="Carregando" mensagem="Abrindo o Ads…" />
      ) : (
        <Tabs value={aba} onValueChange={v => trocarAba(v as Aba)} className="gap-6">
          <TabsList className="group-data-horizontal/tabs:h-auto">
            <TabsTrigger value="desempenho" className="h-8 px-3 max-sm:h-11 pointer-coarse:h-11">Desempenho</TabsTrigger>
            <TabsTrigger value="campanhas" className="h-8 px-3 max-sm:h-11 pointer-coarse:h-11">
              Campanhas
              {emAlerta > 0 && contagemAlerta}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="desempenho">{desempenho}</TabsContent>
          <TabsContent value="campanhas">
            {semPeriodo ?? bloqueio ?? (
              <AbaCampanhas dados={campanhasDados} metricas={metricasCampanhas} pedido={pedido} conta={blocoConta(false)}
                integridade={integridade(false) || undefined}
                acoes={{ verDesempenho, temDesempenho: codigo => codigosComDesempenho.has(codigo) }} controle={controleC} />
            )}
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
