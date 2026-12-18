import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams, useLocation, UNSAFE_NavigationContext } from 'react-router-dom';
import { Collapsible } from 'radix-ui';
import { AlertTriangle, FileText, RotateCw, X } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { EmptyState } from '@/components/ui/empty-state';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { PageHeader } from '@/components/ui/page-header';
import { Pagination } from '@/components/ui/pagination';
import { usePaginacao } from '@/hooks/usePaginacao';
import { useSessionState } from '@/hooks/useSessionState';
import { AvisoCoresNovas } from '@/components/aviso-cores-novas';
import { FamiliaRow } from '@/components/familia-row';
import { FamiliaExpanded } from '@/components/familia-expanded';
import { JornadaLote } from '@/components/jornada-lote';
import { resultadoPublicacao } from '@/lib/jornada';
import { DropZoneImagensExistente } from '@/components/drop-zone-imagens-existente';
import { useFamilias } from '@/hooks/useFamilias';
import { useLote } from '@/hooks/useLotes';
import { useAuth } from '@/hooks/useAuth';
import { useLoteRealtime } from '@/hooks/useLoteRealtime';
import { useStatusFamilias } from '@/hooks/useStatusFamilias';
import { uploadImagensLote } from '@/lib/upload-imagens';
import { QK, fetchConexoes, fetchKitsDosProdutos } from '@/lib/queries';
import { familiaPublicavel, idsPublicaveis, loteTemPublicacao, familiaPrecosDivergentes } from '@/lib/publicavel';
import { titulosRepetidos } from '@/lib/conferencia-titulo';
import { ordenarPorExcecao } from '@/lib/revisao-ordem';
import { coresNovasSemFoto } from '@/lib/cores-novas';
import { FiltroFacetado } from '@/components/filtro-facetado';
import { useUrlViva } from '@/hooks/useUrlViva';
import { useTextoBusca } from '@/hooks/useTextoBusca';
import {
  chaveFiltroRevisao, escreverEstadoRevisao, lerEstadoRevisao, CORES_REVISAO, recorteRevisao, type CoresRevisao, type EstadoRevisao,
} from '@/lib/revisao-url';
import { publicarFamilias, familiasEnviadas, type ListingType } from '@/lib/publicar';
import { contarKitsAguardandoPorPai } from '@/lib/kit';
import { canaisOperaveis, canaisEmBreve } from '@/lib/canais';
import { LogoCanal } from '@/components/canal-badge';
import { useCanaisHabilitados } from '@/hooks/useCanaisHabilitados';
import { avisosCapabilities } from '@/lib/capabilities-canal';
import { useReprocessar, useSetAtacadoLote } from '@/hooks/useFamiliaMutations';
import { useItensUpPorCodigoPai, useParticipacoesPorItem } from '@/hooks/usePromocoes';
import { AtacadoEditor } from '@/components/atacado-editor';
import { validarFaixas, type FaixaAtacado } from '@/lib/atacado';
import { cn } from '@/lib/utils';
import { temAlteracaoPreco } from '@/lib/preco-alterado';
import { exigeDivisaoUpdate } from '@/lib/grupos-preco';
import type { Familia } from '@/lib/tipos-dominio';
import { CarregandoMarca } from '@/components/ui/carregando-marca';

/** Task 9 (ADR-0174 decisão 9): aviso na Revisão (quem recusa é o `publicar-familias`) quando uma família UPDATE com
 *  preço alterado tem algum anúncio participando (`started`/`pending`) de campanha do ML. Um
 *  aviso por família (a primeira campanha achada entre os MLBs dela). `itensUp` são os MLBs por
 *  cor de família User Products (`anuncios_externos_itens.item_externo_id`, chave `codigoPai`) —
 *  Legacy não entra em `itensUp` e usa só `familia.mlItemId`. `participacoes` é `ml_item_id -> nome
 *  da promoção` (só quem está participando agora).
 *  Fix round 1 (achado 2): com "Somente estoque" efetivo (global ou exceção por produto), o preço
 *  não vai ao ML — mesma fórmula de `exigemDivisao` (~l.777) — então a família não entra no aviso. */
export function avisosParticipacaoPromocao(
  familias: Familia[],
  itensUp: Map<string, string[]>,
  participacoes: Map<string, string>,
  somenteEstoque: { global: boolean; overrides: Set<string> },
): { id: string; texto: string }[] {
  const avisos: { id: string; texto: string }[] = [];
  for (const f of familias) {
    if (f.operacao !== 'UPDATE' || !temAlteracaoPreco(f)) continue;
    const emSomenteEstoque = somenteEstoque.overrides.has(f.id) ? !somenteEstoque.global : somenteEstoque.global;
    if (emSomenteEstoque) continue;
    const ids = [f.mlItemId, ...(itensUp.get(f.codigoPai) ?? [])].filter((id): id is string => !!id);
    const promocao = ids.map((id) => participacoes.get(id)).find((nome) => nome != null);
    if (promocao) {
      avisos.push({
        id: f.id,
        texto: `⚠️ ${f.titulo} participa da ${promocao}. Preço igual ou abaixo da oferta será recusado.`,
      });
    }
  }
  return avisos;
}

/** ADR-0151 D-2: sinaliza no card (sempre visível, sem precisar expandir) que a família tem
 *  kits vinculados esperando este produto publicar. Kit não vira card próprio na Revisão
 *  (Decisão 4) — este badge é o único rastro dele por aqui até a base publicar ou falhar.
 *  M-0: `qtd` vem de uma única query por página (ver `kitsAguardandoPorPai` em Revisao), não
 *  mais de uma query por família — componente puro, sem fetch próprio. */
function BadgeKitsAguardando({ qtd }: { qtd: number }) {
  if (qtd === 0) return null;
  return (
    <div
      className="flex items-center gap-2 border-b bg-info/10 px-4 py-1.5 text-xs text-info"
      title="Os kits só vão ao ar depois que este produto for publicado com sucesso. Se a publicação falhar, nenhum kit é publicado."
    >
      🧩 {qtd} {qtd === 1 ? 'kit aguardando' : 'kits aguardando'} a publicação deste produto
    </div>
  );
}

const FILTROS_CORES: readonly { valor: CoresRevisao; rotulo: string; dica: string }[] = [
  { valor: 'novas', rotulo: 'Só com cores novas', dica: 'Famílias com cores novas da planilha que ainda não estão no anúncio' },
  { valor: 'prontas', rotulo: 'Prontas para publicar', dica: 'Famílias com ao menos uma cor nova com foto e nome, pronta para ir ao Mercado Livre' },
  { valor: 'sem_foto', rotulo: 'Precisam de imagem', dica: 'Famílias com ao menos uma cor nova ainda sem foto ou sem nome de cor' },
];

export default function Revisao() {
  const { loteId } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  useLoteRealtime(loteId);
  // Polling de fallback do realtime (mesma corrida de Progresso): o cadastro de produto
  // entra aqui direto com a família 'pendente' — se o evento de conclusão se perde, a tela
  // congela no estado pré-IA (sem categoria/preço, "em processamento") até o F5.
  // Polla só o status (leve); a lista completa recarrega no máx. a cada 20 s e no fim da IA (ADR-0227).
  const { data: familias = [], isLoading, error } = useFamilias(loteId);
  useStatusFamilias(loteId, {
    // 'publicando' também (kit reenviado, ou voltar à Revisão durante a publicação): sem isso a linha ficava
    // presa em "publicando" até o F5. O teto de 20 s da completa continua valendo.
    emTransito: (s) => s.some((f) => f.status === 'pendente' || f.status === 'processando' || f.status === 'publicando'),
    intervaloMs: 4000,
    idadeMinMs: 20_000,
    pesadas: [QK.familias(loteId ?? '')],
  });
  const { data: lote } = useLote(loteId, {
    refetchInterval: (q) =>
      q.state.data?.status === 'processando' || q.state.data?.status === 'importando' ? 4000 : false,
  });
  // ADR-0219 F9: filtro na URL (Tipo, Situação, cores novas, busca `q`); sem views (a tela é por lote).
  const [searchParams, setSearchParams] = useSearchParams();
  const url = useUrlViva(searchParams, setSearchParams);
  const [textoBusca, setBusca] = useTextoBusca(url, searchParams);
  const estado = useMemo(() => lerEstadoRevisao(searchParams), [searchParams]);
  const busca = searchParams.get('q') ?? '';
  const { pathname } = useLocation();
  // Chave do filtro DESTE render (o mesmo que fez `visiveis`): a confirmação de publicar é amarrada a ela.
  const chaveRender = `${pathname}|${chaveFiltroRevisao(searchParams)}`;
  // Localização efetiva do router (à frente do render ao voltar no histórico) e a última escrita (busca em transição).
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const chavesAtuais = () => {
    const l = (navigator as { location?: { pathname: string; search: string } }).location;
    return [
      `${l?.pathname ?? pathname}|${chaveFiltroRevisao(new URLSearchParams(l?.search ?? url.urlViva.current.toString()))}`,
      `${pathname}|${chaveFiltroRevisao(url.urlViva.current)}`,
    ];
  };
  const mudarEstado = (e: Partial<EstadoRevisao>) =>
    url.atualizarUrl((p) => escreverEstadoRevisao(p, { ...lerEstadoRevisao(p), ...e }));
  const filtrando = !!(estado.tipo || estado.situacao || estado.cores || busca);
  const limparFiltros = () =>
    url.atualizarUrl((p) => { escreverEstadoRevisao(p, { tipo: null, situacao: null, cores: null }); p.delete('q'); return p; });
  // Ligado por padrão: o operador foca nas cores com estoque; as zeradas (catálogo
  // que dorme até reposição) ficam escondidas até ele clicar para mostrá-las.
  const [ocultarSemEstoque, setOcultarSemEstoque] = useState(true);
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  // Versão (digital) de cada família quando o operador a marcou: mudou depois → só vai se confirmada no diálogo.
  const versaoMarcada = useRef(new Map<string, string>());
  // Expansão persistida por lista (sobrevive a sair/voltar da tela e ao refetch das famílias),
  // como o sort. Array em vez de Set porque sessionStorage é JSON (Set não serializa).
  const [expandidas, setExpandidas] = useSessionState<string[]>('expand:revisao', []);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [progresso, setProgresso] = useState<{ feito: number; total: number } | null>(null);
  // Confirmação de publicar (F9): snapshot do que o operador viu ao abrir. Envio só se a URL e as famílias seguem
  // iguais; as marcadas fora do filtro só vão se incluídas uma a uma no diálogo.
  const [snap, setSnap] = useState<{
    chave: string; noFiltro: string[]; fora: { id: string; motivo: 'fora do filtro' | 'mudou desde que você marcou' }[];
    digital: Map<string, string>; incluidas: Set<string>;
  } | null>(null);
  const confirmando = snap !== null;
  const [publicando, setPublicando] = useState(false);
  const [listingType, setListingType] = useState<ListingType>('gold_special');
  // Escolha global "Atualizar tudo × Somente estoque" para UPDATEs (ADR-0078 F1). Default
  // `false` = atualizar tudo, espelha o default do backend (`?? false`, 100% comportamento atual).
  const [somenteEstoqueGlobal, setSomenteEstoqueGlobal] = useState(false);
  // familiaIds que invertem a escolha global (override por produto).
  const [somenteEstoqueOverrides, setSomenteEstoqueOverrides] = useState<Set<string>>(new Set());
  // Seleção de canais (D6): grupo SEMPRE visível — operáveis marcáveis (se conectados),
  // em-breve desabilitados como vitrine. ML pré-marcado.
  const { data: conexoes = [] } = useQuery({ queryKey: QK.conexoes, queryFn: fetchConexoes });
  const { data: habilitados = ['mercado_livre'] } = useCanaisHabilitados();
  const [canaisSelecionados, setCanaisSelecionados] = useState<Set<string>>(new Set(['mercado_livre']));
  const operaveis = canaisOperaveis(habilitados);
  const emBreve = canaisEmBreve(habilitados);
  const canaisConectados = useMemo(() => new Set(conexoes.map((c) => c.canal)), [conexoes]);
  // Canais que realmente vão no payload: selecionados com conexão; vazio → ML (caminho atual).
  const { canaisEfetivos, semCanalMarcado } = useMemo(() => {
    const marcados = [...canaisSelecionados].filter((c) => canaisConectados.has(c));
    return { canaisEfetivos: marcados.length > 0 ? marcados : ['mercado_livre'], semCanalMarcado: marcados.length === 0 };
  }, [canaisSelecionados, canaisConectados]);
  // Variação-alvo ao clicar no selo de pendência do pai: expande + rola até ela.
  const [focoCritica, setFocoCritica] = useState<{ familiaId: string; codigo: string } | null>(null);
  const qc = useQueryClient();
  const setAtacadoLote = useSetAtacadoLote(loteId ?? '');
  const [atacadoAberto, setAtacadoAberto] = useState(false);
  const [faixasLote, setFaixasLote] = useState<FaixaAtacado[]>([{ min_unidades: 5, desconto_pct: 5 }]);
  const erroFaixasLote = validarFaixas(faixasLote);
  const reprocessarLote = useReprocessar(loteId ?? '');
  // Ações em lote aplicam atacado às famílias do lote sem olhar preço por
  // cor (UPDATE ... WHERE lote_id, cego). Se alguma família tem cores com preços
  // diferentes, ela herdaria o mesmo bug do controle individual (ver familiaPrecosDivergentes)
  // — bloqueia a ativação em lote nesse caso.
  const familiasDivergentes = useMemo(() => familias.filter(familiaPrecosDivergentes), [familias]);
  const idsTituloRepetido = useMemo(() => titulosRepetidos(familias), [familias]);
  const qtdErros = useMemo(() => familias.filter((f) => f.status === 'erro').length, [familias]);
  const resultadoLote = useMemo(() => resultadoPublicacao(familias), [familias]);

  // O lote volta para 'revisao' quando ainda restam famílias publicáveis, escondendo
  // o relatório da última publicação (acessível via card do Dashboard só em 'concluido').
  // Este atalho reabre o relatório do lote enquanto houver ≥1 família já publicada.
  const temPublicacao = useMemo(() => loteTemPublicacao(familias), [familias]);

  const recorte = useMemo(() => recorteRevisao(familias, estado, busca), [familias, estado, busca]);
  const visiveis = useMemo(() => ordenarPorExcecao(recorte.visiveis), [recorte]);
  const idsVisiveis = useMemo(() => new Set(visiveis.map((f) => f.id)), [visiveis]);
  const porId = useMemo(() => new Map(familias.map((f) => [f.id, f])), [familias]);
  // Seleção válida: existe no lote e segue publicável. Barra, diálogo e envio partem dela.
  const invalida = (id: string) => { const f = porId.get(id); return !f || !familiaPublicavel(f).ok; };
  const marcadas = useMemo(() => [...selecionadas].filter((id) => !invalida(id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selecionadas, porId]);
  const marcadasNoFiltro = marcadas.filter((id) => idsVisiveis.has(id));
  const marcadasFora = marcadas.filter((id) => !idsVisiveis.has(id));
  // Poda: o checkbox de família não publicável fica desabilitado, o operador não conseguiria desmarcá-la.
  useEffect(() => {
    if (isLoading) return;
    const podar = (s: Set<string>) => ([...s].some(invalida) ? new Set([...s].filter((id) => !invalida(id))) : s);
    setSelecionadas(podar);
    setSomenteEstoqueOverrides(podar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [porId, isLoading]);
  const pag = usePaginacao(visiveis);
  const listaRef = useRef<HTMLDivElement>(null);

  // M-0: badge "kits aguardando" por família visível na página — 1 query pra página inteira,
  // não 1 por família (ver BadgeKitsAguardando).
  const codigosPagina = useMemo(() => pag.itensPagina.map((f) => f.codigoPai), [pag.itensPagina]);
  const { data: kitsPagina } = useQuery({
    queryKey: QK.kitsDaPagina(codigosPagina),
    queryFn: () => fetchKitsDosProdutos(codigosPagina),
    enabled: codigosPagina.length > 0,
    staleTime: 30_000,
  });
  const kitsAguardandoPorPai = useMemo(
    () => contarKitsAguardandoPorPai(kitsPagina ?? []),
    [kitsPagina],
  );

  const irPara = (p: number) => {
    pag.irPara(p);
    // Desktop: a lista rola sozinha. Celular: rola a página (app-shell), então leva o topo da lista à vista.
    const el = listaRef.current;
    if (el && el.scrollHeight > el.clientHeight) el.scrollTo({ top: 0, behavior: 'smooth' });
    else el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Mudar filtro/busca volta para a página 1. (idsSelecionaveis continua derivando de `visiveis`, a lista
  // filtrada inteira.)
  const chaveFiltro = chaveFiltroRevisao(searchParams);
  useEffect(() => {
    pag.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveFiltro]);
  // "Selecionar todos" age só sobre as famílias publicáveis visíveis (respeita
  // filtro/busca) — espelha a regra do toggleSelecao, que ignora as incompletas.
  const idsSelecionaveis = useMemo(() => idsPublicaveis(visiveis), [visiveis]);
  const todasSelecionadas =
    idsSelecionaveis.length > 0 && idsSelecionaveis.every((id) => selecionadas.has(id));
  const algumaSelecionada = idsSelecionaveis.some((id) => selecionadas.has(id));
  const coresNovas = useMemo(() => coresNovasSemFoto(familias), [familias]);
  const totalCoresNovas = useMemo(
    () => coresNovas.reduce((acc, f) => acc + f.codigos.length, 0),
    [coresNovas],
  );

  async function lidarArquivosDrop(arquivos: File[]) {
    if (!loteId) return;
    const TAMANHO_CHUNK = 5;
    const acumulado = {
      ok: 0,
      ja_tinha: 0,
      sem_match: 0,
      capas_ok: 0,
      capas_sem_match: 0,
      erros: [] as Array<{ arquivo: string; motivo: string }>,
    };
    setUploadStatus(null);
    setProgresso({ feito: 0, total: arquivos.length });
    try {
      for (let i = 0; i < arquivos.length; i += TAMANHO_CHUNK) {
        const chunk = arquivos.slice(i, i + TAMANHO_CHUNK);
        const r = await uploadImagensLote(loteId, chunk);
        acumulado.ok += r.ok;
        acumulado.ja_tinha += r.ja_tinha;
        acumulado.sem_match += r.sem_match;
        acumulado.capas_ok += r.capas_ok;
        acumulado.capas_sem_match += r.capas_sem_match;
        acumulado.erros.push(...r.erros);
        setProgresso({
          feito: Math.min(i + TAMANHO_CHUNK, arquivos.length),
          total: arquivos.length,
        });
      }
      const partes = [
        `${acumulado.ok} cor(es) nova(s)`,
        `${acumulado.ja_tinha} cor(es) substituída(s)`,
        `${acumulado.sem_match} cor(es) sem match`,
        `${acumulado.capas_ok} capa(s)`,
        `${acumulado.capas_sem_match} capa(s) sem match`,
      ];
      if (acumulado.erros.length) partes.push(`${acumulado.erros.length} erro(s)`);
      setUploadStatus(`✓ ${partes.join(' · ')}`);
      qc.invalidateQueries({ queryKey: QK.familias(loteId) });
      if (acumulado.erros.length) console.error('Erros no upload:', acumulado.erros);
      setTimeout(() => setUploadStatus(null), 4000);
    } catch (e) {
      setUploadStatus(`✗ ${(e as Error).message}`);
      setTimeout(() => setUploadStatus(null), 6000);
    } finally {
      setProgresso(null);
    }
  }

  function tirarDaSelecao(id: string) {
    const sem = (s: Set<string>) => { const n = new Set(s); n.delete(id); return n; };
    setSelecionadas(sem);
    setSomenteEstoqueOverrides(sem);
    setExpandidas((e) => e.filter((x) => x !== id));
  }

  function toggleSelecao(id: string, valor: boolean) {
    setSelecionadas((prev) => {
      const novo = new Set(prev);
      if (valor) {
        const familia = familias.find((f) => f.id === id);
        if (familia && !familiaPublicavel(familia).ok) return prev;
        if (familia) versaoMarcada.current.set(id, JSON.stringify(familia));
        novo.add(id);
      } else {
        novo.delete(id);
      }
      return novo;
    });
  }

  function toggleTodas(marcar: boolean) {
    setSelecionadas((prev) => {
      const novo = new Set(prev);
      for (const id of idsSelecionaveis) {
        if (marcar) {
          if (!novo.has(id)) versaoMarcada.current.set(id, JSON.stringify(porId.get(id)));
          novo.add(id);
        } else novo.delete(id);
      }
      return novo;
    });
  }

  function toggleCanal(canal: string, marcar: boolean) {
    setCanaisSelecionados((prev) => {
      const novo = new Set(prev);
      if (marcar) novo.add(canal);
      else novo.delete(canal);
      return novo;
    });
  }

  function toggleSomenteEstoqueOverride(familiaId: string, marcar: boolean) {
    setSomenteEstoqueOverrides((prev) => {
      const novo = new Set(prev);
      if (marcar) novo.add(familiaId);
      else novo.delete(familiaId);
      return novo;
    });
  }

  function toggleExpansao(id: string) {
    setExpandidas((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function irParaCritica(familiaId: string, codigo: string) {
    setExpandidas((prev) => (prev.includes(familiaId) ? prev : [...prev, familiaId]));
    setFocoCritica({ familiaId, codigo });
  }

  const variacoesDe = (ids: string[]) =>
    ids.reduce((acc, id) => acc + (porId.get(id)?.variacoes.filter((v) => !v.excluidaDaPublicacao).length ?? 0), 0);

  function abrirConfirmacao() {
    if (chavesAtuais().some((c) => c !== chaveRender)) {
      toast.error('A lista ainda está atualizando: tente de novo.');
      return;
    }
    const mudou = (id: string) => versaoMarcada.current.get(id) !== JSON.stringify(porId.get(id));
    setSnap({
      chave: chaveRender, noFiltro: marcadasNoFiltro.filter((id) => !mudou(id)), incluidas: new Set(),
      fora: [
        ...marcadasNoFiltro.filter(mudou).map((id) => ({ id, motivo: 'mudou desde que você marcou' as const })),
        ...marcadasFora.map((id) => ({ id, motivo: 'fora do filtro' as const })),
      ],
      digital: new Map(marcadas.map((id) => [id, JSON.stringify(porId.get(id))])),
    });
  }
  // A confirmação vale para a URL e as famílias que o operador viu ao abrir.
  const snapQuebrado = (sn: NonNullable<typeof snap>) =>
    chaveRender !== sn.chave || chavesAtuais().some((c) => c !== sn.chave) ||
    [...sn.digital].some(([id, d]) => invalida(id) || JSON.stringify(porId.get(id)) !== d);
  useEffect(() => {
    if (snap && !publicando && snapQuebrado(snap)) {
      setSnap(null);
      toast.error('A lista mudou: confira de novo antes de publicar.');
    }
  });

  // Alvo = marcadas no filtro ao abrir + as de fora incluídas uma a uma. Tudo no diálogo e no envio sai dele.
  const alvo = snap ? [...snap.noFiltro, ...snap.fora.map((x) => x.id).filter((id) => snap.incluidas.has(id))] : [];
  const familiasAlvo = alvo.map((id) => porId.get(id)).filter((f): f is Familia => !!f);
  const coresSelecionadas = variacoesDe(alvo);
  const selecaoTemCreate = familiasAlvo.some((f) => f.operacao === 'CREATE');
  const selecaoTemUpdate = familiasAlvo.some((f) => f.operacao === 'UPDATE');
  // Selecionadas com badge "preço alterado" (D4/ADR-0078): candidatas ao override por produto.
  const familiasComPrecoAlterado = familiasAlvo.filter((f) => f.operacao === 'UPDATE' && temAlteracaoPreco(f));
  // Só vai a exceção que o operador vê na lista acima (a edge inverte o global para qualquer id recebido).
  const overridesEfetivos = new Set(familiasComPrecoAlterado.filter((f) => somenteEstoqueOverrides.has(f.id)).map((f) => f.id));
  const alvoAbaixo20 = familiasAlvo.filter((f) => f.precoAbaixo20pc).length;
  function alternarInclusao(id: string, incluir: boolean) {
    setSnap((sn) => {
      if (!sn) return sn;
      const n = new Set(sn.incluidas);
      if (incluir) n.add(id); else n.delete(id);
      return { ...sn, incluidas: n };
    });
  }

  // Task 9 (ADR-0174 decisão 9): só busca com o diálogo aberto — clicar em produtos na lista não
  // deve disparar refetch a cada seleção.
  const codigosPaiUp = confirmando
    ? familiasComPrecoAlterado.filter((f) => f.formatoPublicacaoMl === 'user_products').map((f) => f.codigoPai)
    : [];
  const { data: itensUp, isFetching: itensUpCarregando, isError: itensUpFalhou } = useItensUpPorCodigoPai(codigosPaiUp);
  const idsParaChecarPromocao = confirmando
    ? [
        ...familiasComPrecoAlterado.map((f) => f.mlItemId).filter((id): id is string => !!id),
        ...[...(itensUp?.values() ?? [])].flat(),
      ]
    : [];
  const {
    data: participacoesPromocao, isFetching: participacoesCarregando, isError: participacoesFalhou,
  } = useParticipacoesPorItem(idsParaChecarPromocao);
  // Fix round 1 (achado 3): sem isto, a busca atrasar ou falhar passava batido — o diálogo ficava
  // liberado pra publicar sem o aviso mesmo quando a conferência ainda não tinha terminado.
  const conferindoPromocao = itensUpCarregando || participacoesCarregando;
  const promocaoFalhou = itensUpFalhou || participacoesFalhou;
  const avisosPromocao = avisosParticipacaoPromocao(
    familiasComPrecoAlterado, itensUp ?? new Map(), participacoesPromocao ?? new Map(),
    { global: somenteEstoqueGlobal, overrides: overridesEfetivos },
  );

  async function confirmarPublicacao() {
    if (!loteId || !snap) return;
    // O cache pode já ter dado novo que este render ainda não mostrou (refetch concluído).
    const cache = new Map((qc.getQueryData<Familia[]>(QK.familias(loteId)) ?? familias).map((f) => [f.id, f]));
    const cacheMudou = [...snap.digital].some(([id, d]) => {
      const f = cache.get(id);
      return !f || !familiaPublicavel(f).ok || JSON.stringify(f) !== d;
    });
    if (snapQuebrado(snap) || cacheMudou) {
      setSnap(null);
      toast.error('A lista mudou: confira de novo antes de publicar.');
      return;
    }
    if (alvo.length === 0 || conferindoPromocao) return;
    setPublicando(true);
    const total = alvo.length;
    try {
      const resultado = await publicarFamilias(alvo, listingType, canaisEfetivos, {
        somenteEstoqueGlobal,
        somenteEstoqueOverrides: [...overridesEfetivos],
      });
      // A edge `publicar-familias` já fez o claim síncrono (status→'publicando') antes de
      // enfileirar. Invalidar aqui força o Relatório a buscar esse status real já no mount —
      // sem isso, a cache 'pronto' da Revisão (staleTime 30s) mostrava "não publicada (não
      // selecionada)" por ~15s até o worker/realtime tocar a linha, parecendo travado.
      qc.invalidateQueries({ queryKey: QK.familias(loteId) });
      qc.invalidateQueries({ queryKey: QK.lote(loteId) });
      // Status também: o Relatório parte do cache (staleTime 30 s); com 'pronto' velho ali o polling nem começa.
      qc.invalidateQueries({ queryKey: QK.statusFamilias(loteId) });
      setSelecionadas(new Set());
      setSomenteEstoqueOverrides(new Set());
      setSnap(null);
      toast.success(`${familiasEnviadas(total, resultado)} família(s) enfileirada(s) para publicação`, {
        description: 'Acompanhe o andamento no relatório.',
      });
      nav(`/relatorio/${loteId}`);
    } catch (e) {
      toast.error('Falha ao enfileirar a publicação', {
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setPublicando(false);
    }
  }

  return (
    // Celular: a página toda rola (filtros e avisos sobem junto); de md para cima só a lista rola.
    <div className="flex flex-col md:h-full">
      <div className="border-b bg-background px-4 pt-4 pb-0">
        <PageHeader
          title="Revisão"
          subtitle={`${familias.length} famílias`}
          className="mb-3"
          actions={
            loteId && familias.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                {qtdErros > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={reprocessarLote.isPending}
                    onClick={() =>
                      reprocessarLote.mutate(
                        { loteId },
                        {
                          onSuccess: (r) =>
                            toast.success(`${r.reenviadas} família(s) reenviada(s) para processamento`),
                          onError: (e) =>
                            toast.error('Falha ao reenviar', {
                              description: e instanceof Error ? e.message : String(e),
                            }),
                        },
                      )
                    }
                  >
                    <RotateCw className={cn('mr-1.5 h-4 w-4', reprocessarLote.isPending && 'animate-spin')} />
                    Reenviar {qtdErros} com erro
                  </Button>
                )}
                {temPublicacao && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => nav(`/relatorio/${loteId}`)}
                  >
                    <FileText className="mr-1.5 h-4 w-4" />
                    Ver relatório da última publicação
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className={familiasDivergentes.length > 0 ? 'opacity-50' : undefined}
                  title={
                    familiasDivergentes.length > 0
                      ? `${familiasDivergentes.length} família(s) do lote têm cores com preços diferentes: clique para saber por quê`
                      : undefined
                  }
                  onClick={() => {
                    if (familiasDivergentes.length > 0) {
                      toast.error('Não é possível ativar atacado no lote', {
                        description: `${familiasDivergentes.length} família(s) têm cores com preços diferentes (ex.: ${familiasDivergentes[0].titulo}). O atacado usa um único preço-base por família, o que ficaria incorreto nas cores mais caras dessas famílias. Configure atacado POR FAIXA dentro de cada família divergente (a ação em lote é cega ao preço por cor).`,
                      });
                      return;
                    }
                    setFaixasLote([{ min_unidades: 5, desconto_pct: 5 }]);
                    setAtacadoAberto(true);
                  }}
                >
                  Atacado no lote
                </Button>
              </div>
            ) : undefined
          }
        />
        {lote && (
          <div className="mb-3">
            {/* A Revisão TAMBÉM exibe lote concluído: "Editar e tentar de novo" traz o operador
                de volta para cá com o lote já fechado (lote #46). Sem o resultado, o stepper
                acendia "Publicado" logo acima do botão "Reenviar 1 com erro". */}
            <JornadaLote status={lote.status} resultado={resultadoLote} />
          </div>
        )}
        {/* Padrão das telas com filtro (Publicados): busca, facetas, alternadores, Limpar, opções à direita. */}
        <div className="flex flex-wrap items-center gap-2 pb-3">
          <Input
            placeholder="Buscar por código ou nome…"
            aria-label="Buscar por código ou nome"
            value={textoBusca}
            onChange={(e) => setBusca(e.target.value)}
            className="h-8 w-full min-w-0 text-sm sm:w-[240px]"
          />
            <FiltroFacetado
              titulo="Tipo"
              opcoes={[{ valor: 'CREATE', rotulo: 'CREATE (novo)' }, { valor: 'UPDATE', rotulo: 'UPDATE (já publicado)' }]}
              filtro={estado.tipo}
              contagens={recorte.contagens.tipo}
              onChange={(f) => mudarEstado({ tipo: f as EstadoRevisao['tipo'] })}
            />
            <FiltroFacetado
              titulo="Situação"
              opcoes={[
              { valor: 'avisos', rotulo: 'Preço >20% abaixo' },
              { valor: 'incompletas', rotulo: 'Incompletas' },
              ...(familias.some((f) => f.operacao === 'UPDATE') || estado.situacao?.valores.includes('preco_alterado')
                ? [{ valor: 'preco_alterado', rotulo: 'Preço alterado' }] : []),
            ]}
              filtro={estado.situacao}
              contagens={recorte.contagens.situacao}
              onChange={(f) => mudarEstado({ situacao: f as EstadoRevisao['situacao'] })}
            />
            {(estado.cores || CORES_REVISAO.some((c) => (recorte.contagens.cores.get(c) ?? 0) > 0)) && (
              <div role="group" aria-label="Filtrar por cores novas" className="flex flex-wrap gap-2">
                {FILTROS_CORES.map(({ valor, rotulo, dica }) => {
                  const ativo = estado.cores === valor;
                  const qtd = recorte.contagens.cores.get(valor) ?? 0;
                  return (
                    <Button
                      key={valor}
                      variant="outline"
                      size="sm"
                      className={cn('h-8', ativo && 'border-primary/40 bg-primary/5 text-primary')}
                      aria-pressed={ativo}
                      disabled={!ativo && qtd === 0}
                      onClick={() => mudarEstado({ cores: ativo ? null : valor })}
                      title={dica}
                    >
                      {rotulo}
                      <span className="tabular-nums text-muted-foreground">{qtd}</span>
                    </Button>
                  );
                })}
              </div>
            )}
            {filtrando && (
              <Button variant="ghost" size="sm" className="h-8 px-2 text-sm text-muted-foreground" onClick={limparFiltros}>
                Limpar <X className="size-3.5" />
              </Button>
            )}
          <div className="ml-auto flex min-h-8 items-center gap-2 text-sm" title="Esconde as variações com estoque 0 nas famílias abertas">
            <Switch id="ocultar-sem-estoque" checked={ocultarSemEstoque} onCheckedChange={setOcultarSemEstoque} />
            <label htmlFor="ocultar-sem-estoque" className="cursor-pointer select-none">Ocultar sem estoque</label>
          </div>
        </div>
      </div>
      {estado.situacao && !estado.situacao.negar && estado.situacao.valores.length === 1 && estado.situacao.valores[0] === 'avisos' && (
        <div className="flex items-start gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-enter">
          <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Famílias com preço sugerido <strong>mais de 20% abaixo</strong> do preço da sua planilha.
          Reveja antes de aprovar para não vender no prejuízo.</span>
        </div>
      )}
      {totalCoresNovas > 0 && (
        <AvisoCoresNovas coresNovas={coresNovas} totalCoresNovas={totalCoresNovas} onVerFamilia={setBusca} />
      )}
      {loteId && (
        <div className="border-b bg-background px-4 py-2">
          <DropZoneImagensExistente onArquivos={lidarArquivosDrop} />
          {progresso && (
            <div className="mt-2 space-y-1">
              <Progress value={(progresso.feito / Math.max(progresso.total, 1)) * 100} />
              <div role="status" className="text-xs text-muted-foreground">
                Processando {progresso.feito} de {progresso.total} imagem(ns)…
              </div>
            </div>
          )}
          {uploadStatus && !progresso && (
            <div role="status" className="mt-2 text-xs text-muted-foreground motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-enter">{uploadStatus}</div>
          )}
        </div>
      )}
      <div ref={listaRef} className="md:flex-1 md:overflow-auto">
        {isLoading ? (
          <CarregandoMarca variante="compacta" rotulo="Carregando" mensagem="Lendo as famílias…" />
        ) : error && familias.length === 0 ? (
          <div role="alert" className="m-4">
            <EmptyState
              title="Não foi possível carregar as famílias."
              description={(error as Error).message}
              action={<Button variant="outline" onClick={() => qc.invalidateQueries({ queryKey: QK.familias(loteId ?? '') })}>Tentar de novo</Button>}
            />
          </div>
        ) : (
          /* Entrada única no mount real dos resultados (contrato §8.1): o wrapper só é
             montado na transição loading→dados; filtro/paginação/refetch não re-animam. */
          <div className="motion-safe:animate-in fade-in-0 slide-in-from-bottom-2 duration-(--motion-duration-enter) ease-enter">
            {visiveis.length > 0 && (
              <div className="flex items-center gap-3 border-b bg-muted/30 px-4 py-2">
                <Checkbox
                  id="sel-todos"
                  checked={todasSelecionadas ? true : algumaSelecionada ? 'indeterminate' : false}
                  onCheckedChange={(v) => toggleTodas(v === true)}
                  disabled={idsSelecionaveis.length === 0}
                  aria-label="Selecionar todas as famílias publicáveis do filtro, em todas as páginas"
                />
                <label htmlFor="sel-todos" className="cursor-pointer select-none text-sm text-muted-foreground">
                  {todasSelecionadas ? 'Desmarcar todos' : 'Selecionar todos'}
                  {/* Marca o filtro inteiro, não só a página à vista: avisa quando há mais de uma página. */}
                  {idsSelecionaveis.length > 0 && (visiveis.length > pag.itensPagina.length
                    ? ` (${idsSelecionaveis.length}, em todas as páginas)`
                    : ` (${idsSelecionaveis.length})`)}
                </label>
              </div>
            )}
            {pag.itensPagina.map((familia) => (
              <div key={familia.id}>
                <FamiliaRow
                  familia={familia}
                  selecionada={selecionadas.has(familia.id)}
                  expandida={expandidas.includes(familia.id)}
                  onSelecionar={toggleSelecao}
                  onExpandir={toggleExpansao}
                  onIrParaCritica={irParaCritica}
                  onTirada={lote?.userId && lote.userId === user?.id ? tirarDaSelecao : undefined}
                />
                <BadgeKitsAguardando qtd={kitsAguardandoPorPai.get(familia.codigoPai) ?? 0} />
                {/* Radix Collapsible: mede a altura real e mantém o conteúdo montado só
                    durante a animação de saída — mesmo custo de mount de antes quando
                    fechada. Reversível (contrato §6.4); motion-safe = fallback explícito
                    (reduced-motion abre/fecha instantâneo, sem depender do bloco global). */}
                <Collapsible.Root open={expandidas.includes(familia.id)}>
                  <Collapsible.Content
                    className="overflow-hidden ease-reversible duration-(--motion-duration-state) motion-safe:data-[state=open]:animate-collapsible-down motion-safe:data-[state=closed]:animate-collapsible-up"
                  >
                    <FamiliaExpanded
                      familia={familia}
                      focoCodigo={focoCritica?.familiaId === familia.id ? focoCritica.codigo : null}
                      onFocoConcluido={() => setFocoCritica(null)}
                      ocultarSemEstoque={ocultarSemEstoque}
                      tituloRepetido={idsTituloRepetido.has(familia.id)}
                      adicionarVariacao={lote?.origem === 'manual'}
                    />
                  </Collapsible.Content>
                </Collapsible.Root>
              </div>
            ))}
            {visiveis.length > 0 && (
              <div className="px-4">
                <Pagination
                  rotuloItem="família"
                  paginaAtual={pag.paginaAtual}
                  totalPaginas={pag.totalPaginas}
                  inicio={pag.inicio}
                  fim={pag.fim}
                  total={pag.total}
                  tamanho={pag.tamanho}
                  onIrPara={irPara}
                  onTamanho={pag.setTamanho}
                />
              </div>
            )}
            {visiveis.length === 0 && (
              <div role="status" className="m-4">
                <EmptyState
                  title="Nenhuma família encontrada com esses filtros."
                  action={filtrando ? <Button variant="outline" onClick={limparFiltros}>Limpar filtros</Button> : undefined}
                />
              </div>
            )}
          </div>
        )}
      </div>
      {marcadas.length > 0 && (
        /* Entrada da barra de ação (feedback de seleção); sem exit — sumir na hora ao
           desmarcar não pode atrasar a próxima ação (contrato §8.2 e regra 5). */
        <div className="sticky bottom-0 z-30 flex flex-wrap items-center justify-between gap-3 border-t bg-background/95 px-4 py-3 shadow-md backdrop-blur motion-safe:animate-in fade-in-0 slide-in-from-bottom-2 duration-(--motion-duration-state) ease-enter">
          <div role="status" className="text-sm font-medium">
            {marcadasNoFiltro.length > 0 && (
              <>{marcadasNoFiltro.length} família(s) · {variacoesDe(marcadasNoFiltro)} variação(ões) incluída(s)</>
            )}
            {marcadasFora.length > 0 && (
              <strong className="text-warning">{marcadasNoFiltro.length > 0 && ' · '}{marcadasFora.length} fora do filtro</strong>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSelecionadas(new Set())}>Limpar</Button>
            <Button onClick={abrirConfirmacao}>
              Publicar selecionada{marcadas.length > 1 ? 's' : ''}
            </Button>
          </div>
        </div>
      )}
      <Dialog open={atacadoAberto} onOpenChange={setAtacadoAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Preço de atacado no lote inteiro</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Aplica estas faixas a <strong>todas</strong> as {familias.length} famílias do lote
            (sobrescreve o atacado individual). O preço de cada família é o dela.
          </p>
          <AtacadoEditor faixas={faixasLote} precoBase={0} onChange={setFaixasLote} />
          <DialogFooter>
            <Button variant="outline" onClick={() => { setFaixasLote([]); setAtacadoLote.mutate([], {
              onSuccess: () => { toast.success('Atacado removido de todas as famílias'); setAtacadoAberto(false); },
            }); }}>
              Remover de todas
            </Button>
            <Button disabled={!!erroFaixasLote || setAtacadoLote.isPending}
              onClick={() => setAtacadoLote.mutate(faixasLote, {
                onSuccess: () => { toast.success('Atacado aplicado a todas as famílias do lote'); setAtacadoAberto(false); },
                onError: (e) => toast.error('Falha ao aplicar atacado', { description: e instanceof Error ? e.message : String(e) }),
              })}>
              {setAtacadoLote.isPending ? 'Aplicando…' : 'Aplicar a todas'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={confirmando} onOpenChange={(o) => { if (!o) setSnap(null); }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl" processando={publicando} rotuloProcessando="Enfileirando publicação">
          <DialogHeader>
            <DialogTitle>Publicar no Mercado Livre</DialogTitle>
          </DialogHeader>
          <p className="text-sm">
            {alvo.length === 0 ? (
              <>Nenhuma família no envio: inclua abaixo as que quer publicar.</>
            ) : selecaoTemCreate && selecaoTemUpdate ? (
              <>Vou publicar/atualizar <strong>{alvo.length}</strong> família(s) no Mercado Livre, com <strong>{coresSelecionadas}</strong> variação(ões) incluída(s).</>
            ) : !selecaoTemCreate && selecaoTemUpdate ? (
              <>Vou atualizar <strong>{alvo.length}</strong> família(s) já publicada(s), com <strong>{coresSelecionadas}</strong> variação(ões) incluída(s).</>
            ) : (
              <>Vou publicar <strong>{alvo.length}</strong> família(s) como anúncios novos no Mercado Livre, com <strong>{coresSelecionadas}</strong> variação(ões) incluída(s).</>
            )}
          </p>
          {familiasAlvo.length > 0 && (
            <details className="rounded border px-3 py-2 text-xs" open={familiasAlvo.length <= 10}>
              <summary className="cursor-pointer font-semibold text-muted-foreground">
                Ver as {familiasAlvo.length} família(s) do envio
              </summary>
              <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto" aria-label="Famílias do envio">
                {familiasAlvo.map((f) => (
                  <li key={f.id} className="flex min-w-0 gap-1.5">
                    <span className="shrink-0 font-mono">{f.codigoPai}</span>
                    <span className="min-w-0 truncate" title={f.titulo}>{f.titulo}</span>
                    <span className="shrink-0 text-muted-foreground">({f.operacao})</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {snap && snap.fora.length > 0 && (
            <p className="text-xs font-semibold text-warning">
              {snap.fora.length - snap.fora.filter((x) => snap.incluidas.has(x.id)).length} selecionada(s) ficam de fora deste envio (veja abaixo).
            </p>
          )}
          {snap && snap.fora.length > 0 && (
            <div className="rounded border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
              <p className="font-semibold text-warning">
                {snap.fora.length} selecionada(s) que você não conferiu agora: só vão se você marcar aqui
              </p>
              <div className="mt-1 max-h-40 space-y-1 overflow-y-auto">
                {snap.fora.map(({ id, motivo }) => {
                  const f = porId.get(id);
                  if (!f) return null;
                  return (
                    <label key={id} className="flex min-w-0 cursor-pointer items-center gap-1.5">
                      <Checkbox
                        checked={snap.incluidas.has(id)}
                        onCheckedChange={(v) => alternarInclusao(id, v === true)}
                        aria-label={`Incluir ${f.codigoPai} ${f.titulo}`}
                      />
                      <span className="shrink-0 font-mono">{f.codigoPai}</span>
                      <span className="min-w-0 truncate" title={f.titulo}>{f.titulo}</span>
                      <span className="shrink-0 text-muted-foreground">({f.operacao} · {motivo})</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
          {alvoAbaixo20 > 0 && (
            <p className="text-xs text-destructive">
              {alvoAbaixo20} família(s) com preço sugerido mais de 20% abaixo do preço da sua planilha.
            </p>
          )}
          {selecaoTemCreate && (
            <div className="mt-1">
              <span className="block text-xs font-semibold text-muted-foreground">Tipo de anúncio</span>
              <div className="mt-1 flex gap-2">
                {([
                  { v: 'gold_special', rotulo: 'Clássico', desc: 'comissão menor' },
                  { v: 'gold_pro', rotulo: 'Premium', desc: 'parcelamento + exposição' },
                ] as const).map((opt) => (
                  <button
                    key={opt.v}
                    type="button"
                    onClick={() => setListingType(opt.v)}
                    aria-pressed={listingType === opt.v}
                    className={
                      listingType === opt.v
                        ? 'flex-1 rounded-lg border-2 border-primary bg-accent px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                        : 'flex-1 rounded-lg border px-3 py-2 text-left text-muted-foreground hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                    }
                  >
                    <span className="block text-sm font-medium text-foreground">{opt.rotulo}</span>
                    <span className="block text-[11px]">{opt.desc}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {selecaoTemUpdate && (
            <div className="mt-1">
              <span className="block text-xs font-semibold text-muted-foreground">Produtos já publicados</span>
              <div className="mt-1 flex gap-2">
                {([
                  { v: false, rotulo: 'Atualizar tudo', desc: 'preço, estoque e demais campos' },
                  { v: true, rotulo: 'Somente estoque', desc: 'preserva o preço no ar' },
                ] as const).map((opt) => (
                  <button
                    key={String(opt.v)}
                    type="button"
                    onClick={() => setSomenteEstoqueGlobal(opt.v)}
                    aria-pressed={somenteEstoqueGlobal === opt.v}
                    className={
                      somenteEstoqueGlobal === opt.v
                        ? 'flex-1 rounded-lg border-2 border-primary bg-accent px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                        : 'flex-1 rounded-lg border px-3 py-2 text-left text-muted-foreground hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                    }
                  >
                    <span className="block text-sm font-medium text-foreground">{opt.rotulo}</span>
                    <span className="block text-[11px]">{opt.desc}</span>
                  </button>
                ))}
              </div>
              {familiasComPrecoAlterado.length > 0 && (
                <div className="mt-2 space-y-1">
                  <span className="block text-xs font-semibold text-muted-foreground">
                    {familiasComPrecoAlterado.length} produto(s) com preço alterado — exceção à escolha acima
                  </span>
                  {familiasComPrecoAlterado.map((f) => (
                    <label key={f.id} className="flex min-w-0 items-center gap-1.5 text-xs cursor-pointer">
                      <Checkbox
                        checked={overridesEfetivos.has(f.id)}
                        onCheckedChange={(v) => toggleSomenteEstoqueOverride(f.id, v === true)}
                        aria-label={`Exceção para ${f.titulo}`}
                      />
                      <span className="min-w-0 truncate" title={f.titulo}>{f.titulo}</span>
                      <span className="shrink-0 whitespace-nowrap text-muted-foreground">
                        ({overridesEfetivos.has(f.id)
                          ? (somenteEstoqueGlobal ? 'atualizar tudo' : 'somente estoque')
                          : (somenteEstoqueGlobal ? 'somente estoque' : 'atualizar tudo')})
                      </span>
                    </label>
                  ))}
                </div>
              )}
              {conferindoPromocao && (
                <p className="mt-2 text-xs text-muted-foreground">Conferindo promoções…</p>
              )}
              {promocaoFalhou && (
                <p className="mt-2 text-xs text-warning">
                  Não foi possível conferir promoções agora — confira manualmente no Seller Center.
                </p>
              )}
              {avisosPromocao.length > 0 && (
                <div className="mt-2 space-y-1 rounded border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                  {avisosPromocao.map((a) => <p key={a.id}>{a.texto}</p>)}
                </div>
              )}
            </div>
          )}
          {(() => {
            // "Somente estoque" nunca empurra preço (invariante #3) — família nessa condição
            // efetiva nunca exige divisão de fato. Mesma fórmula do backend (resolverSomenteEstoque).
            const exigemDivisao = familiasAlvo.filter(
              (f) =>
                !(overridesEfetivos.has(f.id) ? !somenteEstoqueGlobal : somenteEstoqueGlobal) &&
                exigeDivisaoUpdate(f),
            );
            if (exigemDivisao.length === 0) return null;
            return (
              <div className="mt-2 rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <p className="font-semibold">
                  ⚠ {exigemDivisao.length} produto(s) publicado(s) cujos novos preços exigem DIVIDIR o anúncio
                </p>
                {exigemDivisao.map((f) => (
                  <p key={f.id} className="truncate">· {f.titulo}</p>
                ))}
                <p className="mt-1">
                  Mover cores entre anúncios perde histórico, vendas e perguntas. Com "Atualizar tudo",
                  a publicação desses produtos vai <strong>falhar de propósito</strong> (nada é enviado
                  ao ML). Opções: marcar "Somente estoque" para eles (adia a decisão), igualar os preços
                  das cores do mesmo anúncio, ou remover o anúncio e republicar aceitando a perda.
                </p>
              </div>
            );
          })()}
          <div className="mt-1">
            <span className="block text-xs font-semibold text-muted-foreground">Publicar em</span>
            <div className="mt-1 flex flex-wrap gap-3">
              {operaveis.map((c) => {
                const conectado = canaisConectados.has(c.id);
                return (
                  <label
                    key={c.id}
                    className={cn('flex items-center gap-1.5 text-sm', conectado ? 'cursor-pointer' : 'cursor-not-allowed opacity-60')}
                    title={conectado ? undefined : 'Conecte este canal no menu Canais para publicar nele'}
                  >
                    <Checkbox
                      checked={canaisSelecionados.has(c.id)}
                      disabled={!conectado}
                      onCheckedChange={(v) => toggleCanal(c.id, v === true)}
                      aria-label={`Publicar em ${c.nome}`}
                    />
                    <LogoCanal canal={c.id} />
                    {c.nome}
                  </label>
                );
              })}
              {emBreve.map((c) => (
                <span key={c.id} className="flex items-center gap-1.5 text-sm text-muted-foreground opacity-50 grayscale" title="Em breve no PubliAI">
                  <Checkbox disabled aria-label={`${c.nome} (em breve)`} />
                  <LogoCanal canal={c.id} />
                  {c.nome} <span className="text-[10px] uppercase">em breve</span>
                </span>
              ))}
            </div>
          </div>
          {(() => {
            const titulos = familiasAlvo.map((f) => f.titulo);
            const avisos = avisosCapabilities(titulos, canaisEfetivos);
            return avisos.length > 0 ? (
              <div className="mt-1 rounded border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                {avisos.map((a) => <p key={a}>{a}</p>)}
              </div>
            ) : null;
          })()}
          {publicando && (
            <div role="status" className="mt-1 space-y-2 motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-enter">
              <p className="text-xs text-muted-foreground">
                Enfileirando famílias e enviando fotos ao Mercado Livre…
              </p>
            </div>
          )}
          {semCanalMarcado && (
            <p className="mt-1 text-xs text-warning">Marque ao menos um canal para publicar.</p>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={publicando} onClick={() => setSnap(null)}>Cancelar</Button>
            <Button disabled={publicando || semCanalMarcado || alvo.length === 0 || conferindoPromocao} onClick={confirmarPublicacao}>
              {publicando ? 'Enfileirando…' : 'Confirmar publicação'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
