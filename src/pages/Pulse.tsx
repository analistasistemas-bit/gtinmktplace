// Pulse (ADR-0119): radar dirigido de concorrência — preços e vendedores dos produtos de
// catálogo dos nossos anúncios, com price-to-win e simulador de margem.
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type MutableRefObject } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Activity, Plus, RefreshCw, Search, TrendingUp, Unlink, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { KpiCard } from '@/components/ui/kpi-card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  contarPulse, focoDependeDoResumo, recorteRadar, temFiltroAtivo, FOCOS, SITUACOES,
  type FiltrosPulse, type FocoPulse,
} from '@/lib/pulse-filtros';
import {
  abaDoPulse, chaveConfigRadar, configDoEstadoRadar, CONFIG_PADRAO_RADAR, escreverEstadoRadar, irParaRadarMaisCaro,
  lerEstadoRadar, normalizarConfigRadar, PARAMS_DE_ESTADO_RADAR, TELA_RADAR, type EstadoRadar,
} from '@/lib/pulse-radar-url';
import { CHAVE_EXIBICAO_RADAR, REGISTRO_RADAR, type ColunaRadar } from '@/lib/pulse-radar-colunas';
import type { FiltroValores } from '@/lib/faceta';
import { FiltroFacetado } from '@/components/filtro-facetado';
import { ExibicaoColunas } from '@/components/exibicao-colunas';
import { AbasViews } from '@/components/abas-views';
import { useUrlViva, type UrlViva } from '@/hooks/useUrlViva';
import { useTextoBusca } from '@/hooks/useTextoBusca';
import { useExibicao } from '@/hooks/useExibicao';
import { useViewsDaTela } from '@/hooks/useViewsDaTela';
import { PageHeader } from '@/components/ui/page-header';
import { BorderTrail } from '@/components/ui/border-trail';
import { PulsoAoVivo } from '@/components/ui/ao-vivo';
import { EmptyState } from '@/components/ui/empty-state';
import { TabelaRadar } from '@/components/pulse/tabela-radar';
import { DialogDetalhe } from '@/components/pulse/dialog-detalhe';
import { DialogAdicionar } from '@/components/pulse/dialog-adicionar';
import { AbaAlertas } from '@/components/pulse/aba-alertas';
import { DialogReprecificar } from '@/components/pulse/dialog-reprecificar';
import { useModulosHabilitados } from '@/hooks/useModulosHabilitados';
import { QK } from '@/lib/queries';
import {
  fetchPulseProdutos, fetchPulseResumoOfertas, coletarPulseAgora, contarPulseAlertas,
  fetchContextoMargemEmLote, fetchPulseHistoricoOfertas, type PulseProduto,
  type PulseResumoOfertas,
} from '@/lib/pulse';
import { cn } from '@/lib/utils';
import { fmtInt } from '@/lib/formato';
import { useCountUp } from '@/hooks/use-count-up';
import PulseSonar from './PulseSonar';
import { CarregandoMarca } from '@/components/ui/carregando-marca';

/** Alvo único da reprecificação: a aba Alertas e a linha do Radar alimentam o MESMO dialog. */
type AlvoReprecificar = { codigoPai: string | null; precoInicial: number | null; produtoId: string | null };

function coletaMaisRecente(produtos: PulseProduto[]): string | null {
  let maisRecente: string | null = null;
  for (const produto of produtos) {
    if (produto.ultimo_snapshot_em && (!maisRecente || produto.ultimo_snapshot_em > maisRecente)) {
      maisRecente = produto.ultimo_snapshot_em;
    }
  }
  return maisRecente;
}

function horarioColeta(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso));
}

/** Isola o re-render por frame da animação nos cards — o rAF não pode repintar a tabela inteira. */
function ValorAnimado({ n }: { n: number }) {
  return <>{fmtInt(useCountUp(n))}</>;
}

const ROTULO_FOCO: Record<FocoPulse, string> = {
  mais_caro: 'Mais caro que o mercado', menor_preco: 'Você é o menor preço', sem_vinculo: 'Sem vínculo de catálogo',
};
const OPCOES_FOCO = FOCOS.map((v) => ({ valor: v, rotulo: ROTULO_FOCO[v] }));
// Situação do anúncio no Mercado Livre — é o que o operador quer saber ("quais dos meus anúncios estão
// parados?"). O pausar/reativar do menu da linha é outra coisa: só tira o produto do acompanhamento.
const OPCOES_SITUACAO = SITUACOES.map((v) => ({
  valor: v, rotulo: { ativo: 'Ativo', pausado: 'Pausado', nao_lida: 'Situação não lida' }[v],
}));

interface AbaRadarProps {
  url: UrlViva & { searchParams: URLSearchParams };
  montagemDecidida: MutableRefObject<boolean>;
  podeEscrever: () => boolean;
  lista: PulseProduto[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onTentarDeNovo: () => void;
  resumoOfertas: Map<string, PulseResumoOfertas> | undefined;
  resumoCarregando: boolean;
  /** 1ª leitura das ofertas ainda sem resposta — inclui consulta pausada (offline), que não é `isLoading`. */
  resumoPendente: boolean;
  contextos: ComponentProps<typeof TabelaRadar>['contextos'];
  contextosErro: boolean;
  historico: ComponentProps<typeof TabelaRadar>['historico'];
  onAdicionar: () => void;
  onAbrirDetalhe: (id: string) => void;
  onReprecificar: (p: PulseProduto) => void;
}

/** Aba Radar (ADR-0219 F7): facetas Situação e Foco na URL, cards como atalho, Exibição e views. Vive dentro do
 *  TabsContent (desmonta fora do Radar): a escrita pós-mutação e a favorita nunca tocam a URL de outra aba. */
function AbaRadar({
  url, montagemDecidida, podeEscrever, lista, isLoading, isError, error, onTentarDeNovo, resumoOfertas,
  resumoCarregando, resumoPendente, contextos, contextosErro, historico, onAdicionar, onAbrirDetalhe, onReprecificar,
}: AbaRadarProps) {
  const { searchParams, urlViva, navegar, atualizarUrl } = url;
  const estado = useMemo(() => lerEstadoRadar(searchParams), [searchParams]);
  const [textoBusca, setBusca] = useTextoBusca({ urlViva, atualizarUrl }, searchParams);
  const filtros: FiltrosPulse = { busca: searchParams.get('q') ?? '', ...estado };
  const mudar = (m: (e: EstadoRadar) => EstadoRadar) =>
    atualizarUrl((sp) => escreverEstadoRadar(sp, m(lerEstadoRadar(sp))));
  const setFaceta = (f: keyof EstadoRadar, v: FiltroValores | null) => mudar((e) => ({ ...e, [f]: v }));
  // Card aceso = Foco é exatamente aquele valor ("é"). Clicar no aceso desliga; nos outros vira só aquele.
  // Decide pela URL viva: dois cliques antes do re-render ligam e desligam.
  const focoDoCardDe = (e: EstadoRadar) => (e.foco && !e.foco.negar && e.foco.valores.length === 1 ? e.foco.valores[0] : null);
  const focoDoCard = focoDoCardDe(estado);
  const alternarFoco = (foco: FocoPulse) =>
    mudar((e) => ({ ...e, foco: focoDoCardDe(e) === foco ? null : { valores: [foco] } }));
  // "No radar" e Limpar: facetas e busca saem; `view` e `tab` ficam (padrão F2).
  const limparFiltros = () => atualizarUrl((sp) => {
    const n = escreverEstadoRadar(sp, { situacao: null, foco: null });
    n.delete('q');
    return n;
  });

  const menorRelevanteDe = useCallback(
    (p: PulseProduto) => resumoOfertas?.get(p.id)?.menorRelevante ?? null,
    [resumoOfertas],
  );
  // Cards: lista inteira, pela mesma regra que filtra (sem outro filtro, card de 12 → 12 linhas).
  // O menu de cada faceta conta com os outros filtros aplicados.
  const contagens = useMemo(() => contarPulse(lista, menorRelevanteDe), [lista, menorRelevanteDe]);
  const recorte = recorteRadar(lista, filtros, menorRelevanteDe);
  const filtrada = recorte.produtos;
  const filtrando = temFiltroAtivo(filtros);
  // Foco de posição antes das ofertas: "é" daria vazio e "não é" a lista inteira — nenhum dos dois é verdade.
  const aguardandoOfertas = resumoPendente && focoDependeDoResumo(filtros);

  const { exibicao, setExibicao, editarPeloOperador, exibicaoNaSessao } =
    useExibicao<ColunaRadar>(CHAVE_EXIBICAO_RADAR, REGISTRO_RADAR.normalizar);
  const colunas = REGISTRO_RADAR.visiveis(exibicao, () => true);
  const viewsTela = useViewsDaTela<ColunaRadar>({
    tela: TELA_RADAR, normalizar: normalizarConfigRadar, configPadrao: CONFIG_PADRAO_RADAR,
    configAtual: configDoEstadoRadar(estado, exibicao), chave: chaveConfigRadar, paramsDeEstado: PARAMS_DE_ESTADO_RADAR,
    searchParams, urlViva, navegar, setExibicao, exibicaoNaSessao, podeEscrever, montagemDecidida,
  });

  return (
    <>
      <p className="mb-4 text-sm text-muted-foreground">
        Acompanha os anúncios de catálogo que você já vende, compara o preço com o dos
        concorrentes e avisa quando o mercado se move — o par do Sonar, que prospecta antes de
        você cadastrar.
      </p>

      {lista.length > 0 && (
        // Cada card é o atalho para as linhas que ele conta. "No radar" não filtra nada — ele
        // limpa: é o caminho de volta para a lista inteira depois de qualquer recorte.
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <KpiCard
            size="compact"
            label="No radar"
            value={<ValorAnimado n={contagens.total} />}
            icon={Activity}
            tom="info"
            onClick={limparFiltros}
            ativo={!filtrando}
          />
          <KpiCard
            size="compact"
            label="Mais caro que o mercado"
            value={<ValorAnimado n={contagens.maisCaro} />}
            icon={TrendingUp}
            tom={contagens.maisCaro > 0 ? 'warning' : 'success'}
            hint={contagens.comparaveis > 0 ? `de ${contagens.comparaveis} comparáveis` : 'sem comparação ainda'}
            onClick={() => alternarFoco('mais_caro')}
            ativo={focoDoCard === 'mais_caro'}
          />
          <KpiCard
            size="compact"
            label="Você é o menor preço"
            value={<ValorAnimado n={contagens.menorPreco} />}
            icon={TrendingUp}
            // Zero em "menor preço" não é bom nem ruim — verde com 0 lê como parabéns por nada.
            // Mesma alternância que "Mais caro que o mercado" já usa logo acima.
            tom={contagens.menorPreco > 0 ? 'success' : 'info'}
            onClick={() => alternarFoco('menor_preco')}
            ativo={focoDoCard === 'menor_preco'}
          />
          <KpiCard
            size="compact"
            label="Sem vínculo de catálogo"
            value={<ValorAnimado n={contagens.semVinculo} />}
            icon={Unlink}
            tom={contagens.semVinculo > 0 ? 'warning' : 'info'}
            hint={contagens.semVinculo > 0 ? 'não disputam a página' : undefined}
            onClick={() => alternarFoco('sem_vinculo')}
            ativo={focoDoCard === 'sem_vinculo'}
          />
        </div>
      )}

      {/* Sempre com itens (não só acima de 3): filtro vindo de link ou view precisa ser editável. */}
      {lista.length > 0 && (
        <div className="mb-3 flex flex-col gap-3">
          <AbasViews {...viewsTela.props} />
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full max-w-xs">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={textoBusca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar por nome ou EAN"
                aria-label="Buscar produto no radar"
                className="h-8 pl-8"
              />
            </div>
            <FiltroFacetado titulo="Situação" opcoes={OPCOES_SITUACAO} filtro={estado.situacao}
              contagens={aguardandoOfertas ? undefined : recorte.contagens.situacao} onChange={(v) => setFaceta('situacao', v)} />
            <FiltroFacetado titulo="Foco" opcoes={OPCOES_FOCO} filtro={estado.foco}
              // Sem ofertas ainda, a posição não tem número: a contagem some em vez de mostrar 0.
              contagens={resumoPendente ? undefined : recorte.contagens.foco} onChange={(v) => setFaceta('foco', v)} />
            {filtrando && (
              <Button variant="ghost" size="sm" className="h-8" onClick={limparFiltros}>
                <X className="mr-1.5 h-3.5 w-3.5" />
                Limpar filtros
              </Button>
            )}
            {filtrando && !aguardandoOfertas && (
              <span className="text-sm text-muted-foreground" role="status">
                {filtrada.length} de {lista.length}
              </span>
            )}
            <div className="ml-auto">
              <ExibicaoColunas registro={REGISTRO_RADAR} fixasInicio={['Produto']} fixasFim={['Ações']} exibicao={exibicao}
                disponivel={() => true} onChange={editarPeloOperador} />
            </div>
          </div>
        </div>
      )}

      {isLoading ? (
        <CarregandoMarca variante="compacta" rotulo="Carregando" mensagem="Lendo o radar…" />
      ) : isError ? (
        // Falha de leitura não pode se disfarçar de "radar vazio" — o operador leria "sem
        // concorrência nova" quando na verdade a consulta caiu.
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4">
          <p className="text-sm font-medium text-destructive">Não foi possível carregar o radar.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {error instanceof Error ? error.message : 'Erro desconhecido ao consultar os produtos.'}
          </p>
          <Button variant="outline" size="sm" className="mt-3" onClick={onTentarDeNovo}>
            Tentar de novo
          </Button>
        </div>
      ) : lista.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="Nenhum produto no radar ainda."
          description="O radar acompanha automaticamente os concorrentes dos seus anúncios de catálogo. Publique anúncios ou adicione um produto manualmente."
          action={<Button onClick={onAdicionar}>Adicionar produto</Button>}
        />
      ) : aguardandoOfertas ? (
        <CarregandoMarca variante="compacta" rotulo="Carregando" mensagem="Comparando com o mercado…" />
      ) : filtrada.length === 0 ? (
        <EmptyState
          icon={Search}
          title={filtros.busca.trim() ? `Nenhum produto para “${filtros.busca}”.` : 'Nenhum produto neste filtro.'}
          description="Ajuste o filtro, ou busque pelo nome do produto ou pelo EAN exibido sob ele."
          action={<Button variant="outline" onClick={limparFiltros}>Limpar filtros</Button>}
        />
      ) : (
        <TabelaRadar
          produtos={filtrada}
          colunas={colunas}
          resumo={resumoOfertas}
          resumoCarregando={resumoCarregando}
          contextos={contextos}
          // A tabela precisa saber POR QUE o Map caiu vazio — senão "falhou a consulta" e "consultei
          // e não achei custo" viram o mesmo travessão com o motivo errado.
          contextosErro={contextosErro}
          historico={historico}
          onAbrirDetalhe={onAbrirDetalhe}
          onReprecificar={onReprecificar}
        />
      )}
    </>
  );
}

export default function Pulse() {
  const { data: modulos, isLoading: modulosLoading } = useModulosHabilitados();
  const [searchParams, setSearchParams] = useSearchParams();
  // Escritor único da página (ADR-0219 F7): aba e filtros do Radar partem da mesma URL viva.
  const url = useUrlViva(searchParams, setSearchParams);
  const { atualizarUrl } = url;
  const tabParam = searchParams.get('tab');
  const tab = abaDoPulse(searchParams);
  // Views do Radar: a favorita decide uma vez por entrada na página (o Radix desmonta a aba inativa).
  const radarMontagemDecidida = useRef(false);
  const qc = useQueryClient();

  // `?tab=xyz` (ou `?tab=radar`) cai no Radar, mas o parâmetro ficava na URL: o Radix não dispara
  // `onValueChange` para a aba já selecionada. Sai só ele — filtros, busca e view ficam.
  useEffect(() => {
    if (tabParam !== null && tab === 'radar') atualizarUrl((p) => { p.delete('tab'); return p; });
  }, [tabParam, tab, atualizarUrl]);

  const [adicionarAberto, setAdicionarAberto] = useState(false);
  const [detalheId, setDetalheId] = useState<string | null>(null);
  const [reprecificar, setReprecificar] = useState<AlvoReprecificar | null>(null);

  const { data: produtos, isLoading, isError, error, refetch } = useQuery({
    queryKey: QK.pulseProdutos,
    queryFn: fetchPulseProdutos,
    enabled: !!modulos?.includes('pulse'),
    staleTime: 60_000,
  });

  // Badge da aba Alertas: só `acao` não lido, nunca o total (ADR-0133 D-6) — os alertas
  // históricos foram backfillados como `info`, então o número certo é 0 até haver decisão real.
  const { data: acaoPendente } = useQuery({
    queryKey: QK.pulseAlertasContagem('acao'),
    queryFn: () => contarPulseAlertas('acao'),
    enabled: !!modulos?.includes('pulse'),
    staleTime: 30_000,
  });

  // Uma única query de ofertas para a página inteira: KPIs e tabela leem o mesmo Map. A chave usa
  // os ids de TODOS os produtos (não os filtrados pela busca), senão cada tecla digitada criaria
  // uma entrada de cache nova e as colunas de mercado piscariam para "—".
  const ids = (produtos ?? []).map((p) => p.id);
  const { data: resumoOfertas, isLoading: resumoCarregando, isPending: resumoSemResposta } = useQuery({
    queryKey: ['pulse', 'ofertas-resumo', ids],
    queryFn: () => fetchPulseResumoOfertas(ids),
    enabled: ids.length > 0,
  });

  // Consulta separada e de baixa prioridade: a série é enfeite decisório, não bloqueia a lista.
  // Desligada até o resumo chegar — a âncora do último ponto vem dele. A chave não depende do
  // resumo: um refetch dele só re-ancora o histórico depois do `staleTime`.
  const { data: historicoOfertas, isError: historicoErro } = useQuery({
    queryKey: ['pulse', 'historico-ofertas', ids],
    queryFn: () => fetchPulseHistoricoOfertas(
      ids, new Map([...resumoOfertas!].map(([id, r]) => [id, r.menorObservado])),
    ),
    enabled: ids.length > 0 && !!resumoOfertas,
    staleTime: 5 * 60_000,
  });

  // Uma consulta para a página inteira (ADR-0119 Errata 12 D-3): 229 catálogos seriam 229 idas ao
  // PostgREST só para desenhar uma coluna.
  const codigosPai = [...new Set((produtos ?? []).map((p) => p.codigo_pai).filter((c): c is string => !!c))];
  const { data: contextosMargem, isError: contextoErro } = useQuery({
    queryKey: ['pulse', 'contexto-margem-lote', codigosPai],
    queryFn: () => fetchContextoMargemEmLote(codigosPai),
    enabled: codigosPai.length > 0,
    staleTime: 60_000,
  });

  const atualizar = useMutation({
    mutationFn: coletarPulseAgora,
    onSuccess: (r) => {
      toast.success(`✓ Radar atualizado — ${r.produtos} produto(s), ${r.alertas} alerta(s) novo(s)`);
      // Prefixo: também alcança o resumo de ofertas (menor preço/nº de ofertas) e qualquer
      // detalhe/contexto de margem abertos — todos derivam do que o coletor acabou de gravar.
      qc.invalidateQueries({ queryKey: ['pulse'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (modulosLoading) {
    return <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Carregando…</div>;
  }
  if (!modulos?.includes('pulse')) return <Navigate to="/" replace />;

  const lista = produtos ?? [];
  const ofertasObservadas = [...(resumoOfertas?.values() ?? [])]
    .reduce((total, resumo) => total + resumo.nOfertas, 0);
  const ofertasRelevantes = [...(resumoOfertas?.values() ?? [])]
    .reduce((total, resumo) => total + resumo.nOfertasRelevantes, 0);
  const ultimaColeta = coletaMaisRecente(lista);
  const produtoDetalhe = lista.find((p) => p.id === detalheId) ?? null;

  return (
    <div className="p-4 md:p-6">
      <BorderTrail active={atualizar.isPending} radius={12} className="mb-6">
        <div className="relative z-[2] rounded-xl border border-primary/15 bg-gradient-to-br from-primary/[0.055] via-background to-background px-4 pt-4 shadow-sm md:px-5 md:pt-5">
          <PageHeader
            className="mb-3"
            title="Pulse"
            subtitle="Inteligência de mercado para detectar movimentos, priorizar decisões e proteger sua margem."
            actions={tab === 'radar' ? (
              <>
                <Button variant="outline" onClick={() => atualizar.mutate()} disabled={atualizar.isPending}>
                  <RefreshCw className={cn('mr-2 h-4 w-4', atualizar.isPending && 'animate-spin')} />
                  {atualizar.isPending ? 'Analisando mercado…' : 'Atualizar agora'}
                </Button>
                <Button onClick={() => setAdicionarAberto(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  Adicionar produto
                </Button>
              </>
            ) : undefined}
          />
          {tab === 'radar' && lista.length > 0 && (
            <div role="group" className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-primary/10 py-3 text-xs text-muted-foreground" aria-label="Telemetria do Pulse">
              <span
                className="inline-flex items-center gap-1.5 font-medium text-foreground"
                title="Coleta completa todo dia às 06:00 e coleta rápida a cada 6h. A tela lê o que já foi coletado — use Atualizar agora para forçar uma leitura nova."
              >
                <PulsoAoVivo isFetching={atualizar.isPending} tom="primary" />
                {atualizar.isPending ? 'Motor analisando' : 'Monitorando mercado'}
              </span>
              <span><strong className="font-semibold text-foreground">{fmtInt(lista.length)}</strong> itens no radar</span>
              {resumoOfertas && (
                <>
                  <span><strong className="font-semibold text-foreground">{fmtInt(ofertasObservadas)}</strong> ofertas observadas</span>
                  <span><strong className="font-semibold text-foreground">{fmtInt(ofertasRelevantes)}</strong> relevantes</span>
                </>
              )}
              {ultimaColeta && <span className="ml-auto">Última leitura {horarioColeta(ultimaColeta)}</span>}
            </div>
          )}
        </div>
      </BorderTrail>

      <Tabs
        value={tab}
        onValueChange={(v) => atualizarUrl((p) => { if (v === 'radar') p.delete('tab'); else p.set('tab', v); return p; })}
      >
        <TabsList className="mb-4" aria-label="Seções do Pulse">
          <TabsTrigger value="radar">Radar</TabsTrigger>
          <TabsTrigger value="sonar">Sonar</TabsTrigger>
          <TabsTrigger value="alertas">
            Alertas
            {!!acaoPendente && (
              // animate-pulse: mesmo padrão de destaque já usado no Financeiro e no app de
              // faturamento (opacidade, sem trocar cor). motion-reduce:animate-none é reforço
              // explícito — o bloco global em src/index.css já zera a duração da animação sob
              // prefers-reduced-motion, então isto nunca chega a piscar para quem pediu menos movimento.
              <span className="ml-1.5 animate-pulse rounded-full bg-warning px-1.5 text-xs font-medium text-warning-foreground motion-reduce:animate-none">
                {acaoPendente}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="radar">
          <AbaRadar
            url={{ ...url, searchParams }} montagemDecidida={radarMontagemDecidida}
            podeEscrever={() => abaDoPulse(url.urlViva.current) === 'radar'}
            lista={lista} isLoading={isLoading} isError={isError} error={error} onTentarDeNovo={() => refetch()}
            resumoOfertas={resumoOfertas} resumoCarregando={resumoCarregando}
            // Erro terminal sai do pendente (regra de hoje: sem comparação não casa posição); offline pausado não.
            resumoPendente={lista.length > 0 && resumoSemResposta}
            // Falha de leitura não pode virar esqueleto eterno: como na query irmã de ofertas, o
            // carregamento termina e a célula cai no travessão.
            contextos={codigosPai.length === 0 || contextoErro ? new Map() : contextosMargem}
            contextosErro={contextoErro}
            // Em falha, Map vazio = célula vazia, que é a verdade ("não temos série").
            historico={historicoErro ? new Map() : historicoOfertas}
            onAdicionar={() => setAdicionarAberto(true)}
            onAbrirDetalhe={setDetalheId}
            onReprecificar={(p) => setReprecificar({
              codigoPai: p.codigo_pai!, precoInicial: p.meu_preco, produtoId: p.id,
            })}
          />
        </TabsContent>

        <TabsContent value="sonar">
          <PulseSonar />
        </TabsContent>

        <TabsContent value="alertas">
          <AbaAlertas
            onVerProduto={setDetalheId}
            onReprecificar={(a) => setReprecificar({
              codigoPai: a.pulse_produtos?.codigo_pai ?? null,
              precoInicial: Number(a.payload.para),
              produtoId: a.produto_id,
            })}
            onVerRadar={() => atualizarUrl(irParaRadarMaisCaro)}
          />
        </TabsContent>
      </Tabs>

      <DialogAdicionar aberto={adicionarAberto} onFechar={() => setAdicionarAberto(false)} />
      <DialogDetalhe produto={produtoDetalhe} onFechar={() => setDetalheId(null)} />
      <DialogReprecificar
        codigoPai={reprecificar?.codigoPai ?? null}
        precoInicial={reprecificar?.precoInicial ?? null}
        custos={(() => {
          const p = lista.find((x) => x.id === reprecificar?.produtoId);
          return p
            ? {
                comissaoPct: p.comissao_pct, comissaoFixa: p.comissao_fixa,
                comissaoPreco: p.comissao_preco, frete: p.ptw_custos?.frete ?? null,
              }
            : null;
        })()}
        onFechar={() => setReprecificar(null)}
      />
    </div>
  );
}
