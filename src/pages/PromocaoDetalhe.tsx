import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { UNSAFE_NavigationContext, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { ExternalLink, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { useSimularPrecos } from '@/hooks/useOperacoes';
import { parsePreco } from '@/lib/operacoes';
import {
  AVISO_DESCONTO, MAX_SIMULAR, aplicarSimulacao, descontoInvalido, foraDaFaixa, opcoesPai, paiDoItem, precoAlvo, sobreporSimulacao, type ModoAlvo,
} from '@/lib/promocao-simulacao';
import { PageHeader } from '@/components/ui/page-header';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { StatusPill } from '@/components/ui/status-pill';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DataTable, type Column } from '@/components/ui/data-table';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { EmptyState } from '@/components/ui/empty-state';
import { CarregandoMarca } from '@/components/ui/carregando-marca';
import { useAnunciosNoAr, useItensPromocao, usePaisPorItem, usePromocoes } from '@/hooks/usePromocoes';
import { calcularMarkup } from '@/lib/markup';
import { cn } from '@/lib/utils';
import { fmtBRL, fmtMarkup, fmtPct } from '@/lib/formato';
import { formatarNomeProduto } from '@/lib/texto';
import { ehTipoOperavel, type AcaoPromocao } from '@/lib/operacoes';
import {
  URL_PROMOCOES_ML, aguardandoMl, anuncioInativo, ehOfertaFixa, ehTipoSoSellerCenter, emPrecoMinimoVenda, ateQuantoDaLinha, convidadoAbaixoDoPiso, corDeReferencia, descontoPct, emLeitura, mlbExibido, rotuloMlb, rotuloSemLiquido, rotuloTipo,
  marcacaoValida, marcar, seloPreco, semConvitesInativos,
  type ItemPromocao, type Marcacao, type PaiDoItem, type Promocao, type SemaforoPromo, type VisaoParticipacao,
} from '@/lib/promocoes';
import { ChipFiltro, ContagemSemaforo, SEMAFORO_UI, rotuloSemaforo } from '@/components/promocoes/contagem-semaforo';
import { usePisoPlanilha } from '@/hooks/useConfiguracoes';
import type { PisoPlanilha } from '@/lib/semaforo';
import { SheetCores } from '@/components/promocoes/sheet-cores';
import { BarraSelecao } from '@/components/promocoes/barra-selecao';
import { PreviewOperacao } from '@/components/promocoes/preview-operacao';
import { FiltroFacetado, type OpcaoFaceta } from '@/components/filtro-facetado';
import { FiltroFaixa } from '@/components/filtro-faixa';
import { FotoAmpliavel } from '@/components/foto-ampliavel';
import { urlMlGrande } from '@/lib/produtos-saldo';
import { ExibicaoColunas } from '@/components/exibicao-colunas';
import { AbasViews } from '@/components/abas-views';
import { useUrlViva } from '@/hooks/useUrlViva';
import { useTextoBusca } from '@/hooks/useTextoBusca';
import { useExibicao } from '@/hooks/useExibicao';
import { useViewsDaTela } from '@/hooks/useViewsDaTela';
import { CHAVE_EXIBICAO_PROMO, REGISTRO_PROMO, type ColunaPromo } from '@/lib/promocao-detalhe-colunas';
import {
  CONFIG_PADRAO_PROMO, PARAMS_DE_ESTADO_PROMO, SEMAFOROS, TELA_PROMO, casaItemPromo, chaveConfigPromo, chaveUrlPromo,
  configDoEstadoPromo, contagensPromo, criarSnapshot, escreverEstadoPromo, lerEstadoPromo, motivoSnapshotInvalido,
  normalizarConfigPromo, normalizarFaixa, palavrasBusca, type EstadoPromo, type SnapshotPreview,
} from '@/lib/promocao-detalhe-url';

const PESO: Record<SemaforoPromo, number> = { vermelho: 0, amarelo: 1, verde: 2, indisponivel: 3 };
const SEM_PAIS = new Map<string, PaiDoItem>();

// Reutilizados pela coluna da tabela desktop e pelo cartão da lista mobile — mesmo conteúdo, um só lugar.
function precoPromo(r: ItemPromocao, sim?: { aviso: string | null }) {
  const d = descontoPct(r.preco_original, r.preco_avaliado);
  return (
    <span className="block">
      {/* Selo em linha própria: na coluna estreita do cartão mobile, ao lado do preço, ele invadia o Líquido. */}
      {sim && (
        <span className="block">
          <span className="inline-block rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">simulado</span>
        </span>
      )}
      <span className="block font-medium">{r.preco_avaliado != null ? fmtBRL(r.preco_avaliado) : '—'}</span>
      {r.preco_original != null && (
        <span className="block text-xs text-muted-foreground">
          <s>{fmtBRL(r.preco_original)}</s>{d != null && ` · −${d}%`}
        </span>
      )}
      {sim?.aviso && <span className="block text-xs font-medium text-danger">{sim.aviso}</span>}
    </span>
  );
}

/** Simulação ativa: itens mesclados com a projeção do servidor + preço escolhido por anúncio. */
interface Simulacao {
  itens: Map<string, ItemPromocao>; precos: Map<string, number>; ignorados: { ml_item_id: string; motivo: string }[];
  /** Aba em que foi feita (ADR-0219 F4): em outra aba ela não vale, sem esperar efeito. */
  visao: VisaoParticipacao;
}

/** A simulação só vale enquanto o item segue igual: mesmo status e, na Relâmpago, o mesmo convite de outro horário. */
const simulacaoVale = (s: ItemPromocao | undefined, i: ItemPromocao | undefined) =>
  !!s && !!i && s.status === i.status && !!s.convite_aberto === !!i.convite_aberto;

function liquidoCel(r: ItemPromocao) {
  const c = corDeReferencia(r);
  if (!c || c.custo == null) return <span className="text-muted-foreground">{rotuloSemLiquido(r)}</span>;
  return <span className="font-medium">{fmtBRL(c.liquido!)}</span>;
}

function markupCel(r: ItemPromocao) {
  const c = corDeReferencia(r);
  if (!c || c.custo == null) return '—';
  const { markup } = calcularMarkup(c.liquido!, c.custo);
  return <span className={markup < 0 ? 'text-danger' : undefined}>{fmtMarkup(markup)}</span>;
}

function ateQuanto(r: ItemPromocao, { tooltip, precoFixo = false }: { tooltip: boolean; precoFixo?: boolean }) {
  if (r.preco_min == null || r.preco_max == null) {
    // Campanha de preço fixo não tem faixa: rotula o convidado com líquido; sem líquido o motivo é outro (custo/cadastro).
    if (!precoFixo || r.status !== 'candidate' || !corDeReferencia(r)) return '—';
    const classe = 'text-xs text-muted-foreground';
    if (!tooltip) return <span className={classe}>Preço fixo</span>;
    return (
      <Tooltip>
        <TooltipTrigger className={classe}>Preço fixo</TooltipTrigger>
        <TooltipContent>O ML define o preço desta campanha; não dá para descer.</TooltipContent>
      </Tooltip>
    );
  }
  const a = ateQuantoDaLinha(r);
  if (a.motivo === 'nenhum') {
    // O alvo é max(piso, custo): com custo acima do piso, o que falta cobrir é o custo, não o mínimo cadastrado.
    const custo = r.projecao.some((c) => c.ate_quanto_motivo === 'nenhum' && c.custo != null && c.piso != null && c.custo > c.piso);
    const rotulo = custo ? 'Custo fora da faixa' : 'Piso fora da faixa';
    const classe = cn('text-xs font-medium', custo ? 'text-danger' : 'text-muted-foreground');
    if (!tooltip) return <span className={classe}>{rotulo}</span>;
    return (
      <Tooltip>
        <TooltipTrigger className={classe}>{rotulo}</TooltipTrigger>
        <TooltipContent>{custo ? 'Nem o maior preço da faixa cobre o custo.' : emPrecoMinimoVenda(r) ? 'Nem o maior preço da faixa atinge o preço mínimo de venda e cobre o custo. Confira o lucro antes de aderir.' : 'Nem o maior preço da faixa atinge seu líquido mínimo. Confira o lucro antes de aderir.'}</TooltipContent>
      </Tooltip>
    );
  }
  if (a.motivo === 'qualquer') return <span className="text-xs text-success">Qualquer preço da faixa</span>;
  return a.valor != null ? <span className="font-medium tabular-nums">{fmtBRL(a.valor)}</span> : '—';
}

export default function PromocaoDetalhe() {
  const { promocaoId = '' } = useParams();
  const promocoes = usePromocoes();
  const promoAtual = promocoes.data?.find((p) => p.promocao_id === promocaoId);
  const itens = useItensPromocao(promocaoId, promoAtual ? emLeitura(promoAtual, Date.now()) : false);
  // Ponto único (ADR-0170, emenda 2026-12-29 (3)): convite de anúncio inativo sai antes de lista, contagem, seleção,
  // simulação e confirmação. Status sem leitura não esconde nada; a tela avisa.
  const noAr = useAnunciosNoAr();
  const { itens: itensSync, ocultos: convitesOcultos } = useMemo(() => {
    if (!itens.data || noAr.isLoading) return { itens: undefined, ocultos: 0 };
    return noAr.data ? semConvitesInativos(itens.data, noAr.data) : { itens: itens.data, ocultos: 0 };
  }, [itens.data, noAr.data, noAr.isLoading]);
  // ADR-0219 F4: visão, semáforo, PAI e busca na URL (escritor único); views guardam visão, semáforo e Exibição.
  const [searchParams, setSearchParams] = useSearchParams();
  const { urlViva, navegar, atualizarUrl } = useUrlViva(searchParams, setSearchParams);
  const estado = useMemo(() => lerEstadoPromo(searchParams), [searchParams]);
  const { visao } = estado;
  const busca = searchParams.get('q') ?? '';
  const [textoBusca, setBusca] = useTextoBusca({ urlViva, atualizarUrl }, searchParams);
  const mudar = (m: (e: EstadoPromo) => EstadoPromo) => atualizarUrl((sp) => escreverEstadoPromo(sp, m(lerEstadoPromo(sp))));
  const { exibicao, setExibicao, editarPeloOperador, exibicaoNaSessao } = useExibicao<ColunaPromo>(CHAVE_EXIBICAO_PROMO, REGISTRO_PROMO.normalizar);
  const viewsTela = useViewsDaTela<ColunaPromo>({
    tela: TELA_PROMO, normalizar: normalizarConfigPromo, configPadrao: CONFIG_PADRAO_PROMO,
    configAtual: configDoEstadoPromo(estado, exibicao), chave: chaveConfigPromo, paramsDeEstado: PARAMS_DE_ESTADO_PROMO,
    searchParams, urlViva, navegar, setExibicao, exibicaoNaSessao,
  });
  // Localização efetiva do router (à frente do render ao voltar no histórico): a confirmação compara com ela.
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const { pathname } = useLocation();
  const urlEfetiva = () => {
    const l = (navigator as { location?: { pathname: string; search: string } }).location;
    return chaveUrlPromo(l?.pathname ?? pathname, l?.search ?? urlViva.current.toString());
  };
  // Só rótulos (ADR-0212): a cor de cada linha vem da projeção gravada.
  const modoPiso = usePisoPlanilha().data;
  const participando = visao === 'participando';
  const [aberto, setAberto] = useState<ItemPromocao | null>(null);
  // Cada marcação guarda a ação do clique (ADR-0174, emenda 2026-12-04, revisão Codex): a aba decide; no Todos, o
  // status. Convite de outro horário (Relâmpago) marcado em Convidados é Aderir, nas outras visões é Sair; trocar de
  // aba nunca troca a ação, e o sync que tira a validade derruba a marcação.
  const [selecionados, setSelecionados] = useState<Map<string, Marcacao>>(new Map());
  // Snapshot do que o operador viu ao abrir: envio só se URL, seleção e dados do sync seguem iguais (F4).
  const [preview, setPreview] = useState<{
    acao: AcaoPromocao; itens: ItemPromocao[]; foraDoFiltro: Set<string>; snap: SnapshotPreview;
    /** Congelado na abertura: um refetch não pode refazer as linhas que o operador já editou no painel. */
    simulados: Map<string, number> | undefined;
  } | null>(null);
  const paisPorItem = usePaisPorItem();
  const [modo, setModo] = useState<ModoAlvo>('preco');
  const [valorTexto, setValorTexto] = useState('');
  const [simulacaoGravada, setSimulacao] = useState<Simulacao | null>(null);
  const simulacao = simulacaoGravada?.visao === visao ? simulacaoGravada : null;
  const simularM = useSimularPrecos();
  // Achado 4 (Codex): cada simulação tem uma geração; resposta de geração velha (limpou, trocou aba/campanha) é descartada.
  const geracao = useRef(0);
  const limparSimulacao = () => { geracao.current++; setSimulacao(null); };

  const promo = promocoes.data?.find((p) => p.promocao_id === promocaoId) ?? null;
  // Trocar de campanha remonta a página (key na rota, App.tsx): seleção, preview e simulação nascem zerados.
  // Troca de aba de qualquer origem (aba, view, histórico) invalida a simulação e a resposta em voo (A→B→A não volta).
  const visaoAnterior = useRef(visao);
  useEffect(() => {
    if (visaoAnterior.current === visao) return;
    visaoAnterior.current = visao;
    limparSimulacao();
  }, [visao]);

  const podeSelecionar = promo != null && ehTipoOperavel(promo.tipo) && promo.status !== 'finished';
  // Preço escolhido: convidados de DEAL/Relâmpago (aderir) e participantes de DEAL (alterar preço — emenda 2026-11-03).
  // SMART: preço do ML; Relâmpago participando: o ML exige sair e entrar de novo.
  const podeSimular = podeSelecionar && (participando ? promo.tipo === 'DEAL' : promo.tipo === 'DEAL' || promo.tipo === 'LIGHTNING');
  // Alterar preço só na aba Participando (revisão Codex 04/12): no Todos a simulação é preço de adesão.
  const podeAlterar = podeSelecionar && participando && promo.tipo === 'DEAL';
  const precoFixo = promo?.tipo === 'SMART' || ehOfertaFixa(promo?.tipo);
  // Achado Codex (diff): sobre o item ATUAL (refetch traz status/faixa/reserva novos), só preço, projeção e semáforo
  // simulados — e só enquanto o item mantém o status de quando foi simulado (mudou → a simulação não vale mais).
  // Piso sobre o preço do sync, antes da simulação: simular abaixo de R$ 19 avisa, não some com a linha.
  const itensVisao = useMemo(() => (itensSync ?? []).filter((i) => !convidadoAbaixoDoPiso(i)).map((i) => {
    const s = simulacao?.itens.get(i.ml_item_id);
    return s && simulacaoVale(s, i) ? sobreporSimulacao(i, s) : i;
  }), [itensSync, simulacao]);
  const mapaPais = paisPorItem.data ?? SEM_PAIS;
  const palavras = useMemo(() => palavrasBusca(busca), [busca]);
  // PAI ativo sem o mapa de vínculos (carregando/erro): falha fechado — sem linhas, sem seleção em massa.
  const paiSuspenso = !!estado.filtros.pai && !paisPorItem.data;
  const linhas = useMemo(() => (paiSuspenso ? [] : itensVisao.filter((i) => casaItemPromo(i, estado, palavras, mapaPais))), [itensVisao, estado, palavras, mapaPais, paiSuspenso]);
  const contagens = useMemo(() => contagensPromo(itensVisao, estado, palavras, mapaPais), [itensVisao, estado, palavras, mapaPais]);
  // Opções do PAI: produtos da aba ∪ marcados na URL (fora da campanha aparece com 0).
  const opcoesDePai = useMemo<OpcaoFaceta[]>(() => {
    const daAba = itensVisao.filter((i) => casaItemPromo(i, { ...estado, filtros: { semaforo: null, pai: null }, markup: null }, [], mapaPais));
    const doItens = opcoesPai(daAba, mapaPais);
    const vistos = new Set(doItens.map((o) => o.codigo_pai));
    const extras = (estado.filtros.pai?.valores ?? []).filter((v) => !vistos.has(v)).map((v) => ({ valor: v, rotulo: `Cód. ${v}` }));
    return [...doItens.map((o) => ({ valor: o.codigo_pai, rotulo: o.nome })), ...extras]
      .map((o) => (paiSuspenso ? { ...o, semContagem: true, bloqueada: true } : o));
  }, [itensVisao, estado, mapaPais, paiSuspenso]);
  const opcoesSemaforo = useMemo<OpcaoFaceta[]>(() => SEMAFOROS.map((v) => ({ valor: v, rotulo: rotuloSemaforo(v, modoPiso) })), [modoPiso]);
  const filtrosAtivos = !!busca || !!estado.filtros.semaforo || !!estado.filtros.pai || !!estado.markup;
  // Limpa busca, semáforo, PAI e markup; aba, view e Exibição ficam.
  const limparFiltros = () => atualizarUrl((sp) => {
    const n = escreverEstadoPromo(sp, { ...lerEstadoPromo(sp), filtros: { semaforo: null, pai: null }, markup: null });
    n.delete('q');
    return n;
  });
  // Chip = atalho da faceta: um valor "é"; ativo só quando a faceta é exatamente esse valor.
  const fs = estado.filtros.semaforo;
  const chipAtivo = fs && !fs.negar && fs.valores.length === 1 ? fs.valores[0] : null;
  const setChip = (v: SemaforoPromo | null) => mudar((e) => ({ ...e, filtros: { ...e.filtros, semaforo: v ? { valores: [v] } : null } }));
  const linhasMobile = useMemo(() => [...linhas].sort((a, b) => PESO[a.pior_semaforo] - PESO[b.pior_semaforo]), [linhas]);

  // O sync que muda o status derruba a marcação que perdeu a validade (nunca troca aderir por sair).
  useEffect(() => {
    const porId = new Map((itensSync ?? []).map((i) => [i.ml_item_id, i]));
    setSelecionados((prev) => {
      const validos = [...prev].filter(([id, m]) => { const i = porId.get(id); return i != null && marcacaoValida(i, m); });
      return validos.length === prev.size ? prev : new Map(validos);
    });
  }, [itensSync]);
  const convidadosSelecionados = useMemo(() => itensVisao.filter((i) => { const m = selecionados.get(i.ml_item_id); return m?.acao === 'aderir' && marcacaoValida(i, m); }), [itensVisao, selecionados]);
  const participandoSelecionados = useMemo(() => itensVisao.filter((i) => { const m = selecionados.get(i.ml_item_id); return m?.acao === 'sair' && marcacaoValida(i, m); }), [itensVisao, selecionados]);
  const todosMarcadosNoFiltro = linhas.length > 0 && linhas.every((r) => selecionados.has(r.ml_item_id));
  // Fora do filtro = marcado que a busca, o semáforo, o PAI ou o markup escondem (a aba não conta: seleção mista é desenho).
  // Vai na barra por ação e abre desmarcado no preview: incluir é ato explícito.
  const foraDoFiltro = useMemo(() => {
    const semAba = { ...estado, visao: 'todos' as const };
    return new Set(itensVisao
      .filter((i) => selecionados.has(i.ml_item_id) && (paiSuspenso || !casaItemPromo(i, semAba, palavras, mapaPais)))
      .map((i) => i.ml_item_id));
  }, [itensVisao, selecionados, estado, palavras, mapaPais, paiSuspenso]);
  const foraAderir = convidadosSelecionados.filter((i) => foraDoFiltro.has(i.ml_item_id)).length;
  const foraParticipando = participandoSelecionados.filter((i) => foraDoFiltro.has(i.ml_item_id)).length;
  const baseSync = useMemo(() => new Map((itensSync ?? []).map((i) => [i.ml_item_id, i])), [itensSync]);
  // Preços simulados que valem: só os de item cuja simulação a tabela mostra (mesmo status do sync atual).
  const simuladosValidos = useMemo(() => (simulacao
    ? new Map([...simulacao.precos].filter(([id]) => simulacaoVale(simulacao.itens.get(id), baseSync.get(id))))
    : undefined), [simulacao, baseSync]);
  // URL do render (de onde vêm `alvo` e `foraDoFiltro`), não a efetiva: clique antes de o render alcançar uma troca
  // de filtro abre com a URL velha e a validação contra a efetiva fecha o painel.
  const abrirPreview = (acao: AcaoPromocao, alvo: ItemPromocao[]) => {
    const fora = new Set(alvo.filter((i) => foraDoFiltro.has(i.ml_item_id)).map((i) => i.ml_item_id));
    setPreview({
      acao, itens: alvo, foraDoFiltro: fora, simulados: simuladosValidos,
      snap: criarSnapshot(chaveUrlPromo(pathname, searchParams.toString()), acao, alvo.map((i) => i.ml_item_id), baseSync, simuladosValidos, fora),
    });
  };
  const motivoPreviewInvalido = () => (preview
    ? motivoSnapshotInvalido(preview.snap, { url: urlEfetiva(), base: baseSync, selecionados, simulados: simuladosValidos, fora: foraDoFiltro })
    : null);
  // Mudou o contexto com a confirmação aberta (histórico, view, sync, seleção): fecha sem enviar.
  const previewInvalido = motivoPreviewInvalido();
  useEffect(() => {
    if (previewInvalido) { toast.info(previewInvalido); setPreview(null); }
  }, [previewInvalido]);
  // A simulação age sobre o grupo da aba: participantes (alterar preço) ou, em Convidados e Todos, quem vai aderir.
  const alvoSimulacao = participando ? participandoSelecionados : convidadosSelecionados;
  const foraDaSimulacao = visao === 'todos' ? participandoSelecionados.length : 0;

  const valor = parsePreco(valorTexto);
  async function simularSelecionados() {
    if (!promo || valor == null) return;
    const base = new Map((itensSync ?? []).map((i) => [i.ml_item_id, i]));
    const pedidos: { ml_item_id: string; preco: number }[] = [];
    const semPreco: { ml_item_id: string; motivo: string }[] = [];
    for (const it of alvoSimulacao) {
      const p = precoAlvo(base.get(it.ml_item_id) ?? it, modo, valor);
      if (p == null) semPreco.push({ ml_item_id: it.ml_item_id, motivo: 'Sem preço original para aplicar o desconto' });
      else pedidos.push({ ml_item_id: it.ml_item_id, preco: p });
    }
    if (!pedidos.length) { toast.error('Nenhum anúncio selecionado pode receber esse valor.'); return; }
    if (pedidos.length > MAX_SIMULAR) { toast.error(`Selecione até ${MAX_SIMULAR} anúncios por simulação.`); return; }
    const g = ++geracao.current;
    try {
      const res = await simularM.mutateAsync({ promocao_id: promo.promocao_id, itens: pedidos });
      if (g !== geracao.current || lerEstadoPromo(urlViva.current).visao !== visao) return;
      const mesclados = aplicarSimulacao(itensSync ?? [], res);
      setSimulacao({
        itens: mesclados,
        precos: new Map([...mesclados].map(([id, it]) => [id, it.preco_avaliado!])),
        ignorados: [...semPreco, ...res.flatMap((r) => (r.status === 'ignorado' ? [{ ml_item_id: r.ml_item_id, motivo: r.motivo }] : []))],
        visao,
      });
    } catch (e) {
      if (g === geracao.current) toast.error(e instanceof Error ? e.message : 'Não foi possível simular agora.');
    }
  }

  function alternarItem(id: string) {
    const r = itensVisao.find((i) => i.ml_item_id === id);
    setSelecionados((prev) => {
      const novo = new Map(prev);
      if (novo.has(id)) novo.delete(id); else if (r) novo.set(id, marcar(r, visao));
      return novo;
    });
  }
  function alternarTodos(ligar: boolean) {
    // Só quem muda de estado: o já marcado (inclusive em outra aba) mantém a ação dele (revisão Grok).
    setSelecionados((prev) => {
      const novo = new Map(prev);
      for (const r of linhas) {
        if (!ligar) novo.delete(r.ml_item_id);
        else if (!novo.has(r.ml_item_id)) novo.set(r.ml_item_id, marcar(r, visao));
      }
      return novo;
    });
  }
  // Chips: mesma contagem da faceta Semáforo (aba + busca + PAI, sem o próprio semáforo).
  const contagem = useMemo(() => {
    const c = { convidados: 0, convidados_verde: 0, participando: 0, verde: 0, amarelo: 0, vermelho: 0, indisponivel: 0, participando_vermelho: 0, ml_pct_max: null };
    for (const v of SEMAFOROS) c[v] = paiSuspenso ? 0 : contagens.semaforo.get(v) ?? 0;
    return c;
  }, [contagens, paiSuspenso]);
  const totalDaAba = SEMAFOROS.reduce((n, v) => n + contagem[v], 0);

  // Código interno (PAI) ao lado do MLB; anúncio sem vínculo local fica só com o MLB.
  const codigoInterno = (r: ItemPromocao) => { const c = paiDoItem(r, mapaPais)?.codigo_pai; return c ? ` · Cód. ${c}` : ''; };

  const inativo = (r: ItemPromocao) => !!noAr.data && anuncioInativo(r, noAr.data);

  const simInfo = (r: ItemPromocao) => {
    const p = simuladosValidos?.get(r.ml_item_id);
    return p == null ? undefined : { aviso: foraDaFaixa(r, p) };
  };

  const colunasFixas: Column<ItemPromocao>[] = [
    ...(podeSelecionar ? [{
      key: 'sel', header: (
        <Checkbox aria-label="Selecionar todos" checked={todosMarcadosNoFiltro} onCheckedChange={(v) => alternarTodos(!!v)} />
      ), className: 'w-10',
      cell: (r: ItemPromocao) => (
        <Checkbox
          aria-label={`Selecionar ${mlbExibido(r)}`} checked={selecionados.has(r.ml_item_id)}
          onCheckedChange={() => alternarItem(r.ml_item_id)} onClick={(e) => e.stopPropagation()}
        />
      ),
    } satisfies Column<ItemPromocao>] : []),
    {
      key: 'semaforo', header: 'Semáforo', className: 'w-12',
      sortValue: (r) => PESO[r.pior_semaforo],
      cell: (r) => {
        const ui = SEMAFORO_UI[r.pior_semaforo];
        const label = rotuloSemaforo(r.pior_semaforo, modoPiso);
        return (
          <span title={label} className="inline-flex">
            <ui.Icon className={cn('size-4', ui.text)} aria-hidden />
            <span className="sr-only">{label}</span>
          </span>
        );
      },
    },
    {
      key: 'anuncio', header: 'Anúncio',
      sortValue: (r) => formatarNomeProduto(r.titulo) || r.ml_item_id,
      cell: (r) => (
        <div className={`flex min-w-0 items-center gap-3 ${r.pior_semaforo === 'indisponivel' ? 'text-muted-foreground' : ''}`}>
          {r.thumbnail && (
            <FotoAmpliavel temFoto urlGrande={urlMlGrande(r.thumbnail)} urlReserva={r.thumbnail} nome={formatarNomeProduto(r.titulo) || r.ml_item_id}>
              <img src={r.thumbnail} alt="" className="size-10 shrink-0 rounded object-cover" loading="lazy" />
            </FotoAmpliavel>
          )}
          <div className="min-w-0 max-w-[14rem] 2xl:max-w-[24rem]">
            <p className="truncate" title={formatarNomeProduto(r.titulo) || r.ml_item_id}>{formatarNomeProduto(r.titulo) || r.ml_item_id}</p>
            <p className="whitespace-normal text-xs text-muted-foreground">{rotuloMlb(r)}{codigoInterno(r)}{r.estoque_min != null ? ` · Estoque mín. ${r.estoque_min}` : ''}</p>
            {visao === 'todos' && <SeloStatus r={r} />}
            {r.convite_aberto && <p className="text-xs text-info">{avisoConvite(visao)}</p>}
            {inativo(r) && <StatusPill tone="neutral" className="mt-0.5">Anúncio inativo</StatusPill>}
            {promo && aguardandoMl(r, promo) && <p className="text-xs text-warning">Aguardando o ML ativar</p>}
          </div>
        </div>
      ),
    },
  ];
  const configuraveis: Record<ColunaPromo, Column<ItemPromocao>> = {
    preco: {
      key: 'preco', header: 'Preço na promoção', className: 'whitespace-normal text-right tabular-nums leading-tight',
      sortValue: (r) => r.preco_avaliado,
      cell: (r) => precoPromo(r, simInfo(r)),
    },
    banca: {
      key: 'banca', header: 'ML banca', className: 'text-right tabular-nums',
      sortValue: (r) => r.ml_pct || null,
      cell: (r) => r.ml_pct ? (
        <Tooltip>
          <TooltipTrigger className="underline decoration-dotted">{fmtPct(r.ml_pct)}</TooltipTrigger>
          <TooltipContent>Parte do desconto paga pelo Mercado Livre — não incluída no líquido.</TooltipContent>
        </Tooltip>
      ) : '—',
    },
    liquido: {
      key: 'liquido', header: 'Líquido', className: 'text-right tabular-nums',
      sortValue: (r) => corDeReferencia(r)?.liquido ?? null,
      cell: (r) => liquidoCel(r),
    },
    markup: {
      key: 'markup', header: 'Markup', className: 'text-right tabular-nums',
      sortValue: (r) => { const c = corDeReferencia(r); return c && c.custo ? calcularMarkup(c.liquido!, c.custo).markup : null; },
      cell: (r) => markupCel(r),
    },
    ate: {
      key: 'ate', header: 'Até quanto descer', className: 'whitespace-normal w-40 text-right leading-tight',
      // "Qualquer preço da faixa" desce até o mínimo da faixa; sem número (piso/custo fora, preço fixo) vai para o fim.
      sortValue: (r) => { const a = ateQuantoDaLinha(r); return a.valor ?? (a.motivo === 'qualquer' ? r.preco_min : null); },
      cell: (r) => ateQuanto(r, { tooltip: true, precoFixo }),
    },
  };
  const colunas: Column<ItemPromocao>[] = [
    ...colunasFixas,
    ...REGISTRO_PROMO.visiveis(exibicao, () => true).map((id) => configuraveis[id]),
    {
      key: 'ml', header: <span className="sr-only">Abrir no Mercado Livre</span>, stickyRight: true,
      cell: (r) => r.permalink ? (
        <a href={r.permalink} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
          aria-label={`Abrir ${mlbExibido(r)} no Mercado Livre`} className="inline-flex size-11 items-center justify-center rounded-md hover:bg-muted">
          <ExternalLink className="size-4" aria-hidden />
        </a>
      ) : null,
    },
  ];

  if (!promocoes.isLoading && !promo) {
    return (
      <div className="flex flex-col gap-6 p-4 sm:p-6">
        <EmptyState title="Campanha não encontrada." description="Ela pode ter saído da lista do Mercado Livre na última atualização." />
      </div>
    );
  }

  return (
    <TooltipProvider>
    <div className="flex h-full flex-col gap-6 p-4 sm:p-6">
      <Breadcrumbs items={[{ label: 'Promoções', to: '/promocoes' }, { label: promo?.nome ?? promocaoId }]} />
      <PageHeader
        title={promo?.nome ?? promocaoId}
        subtitle={promo ? `${rotuloTipo(promo.tipo)}${seloPreco(promo.tipo) ? ` · ${seloPreco(promo.tipo)}` : ''}${promo.prazo_adesao ? ` · adesão até ${new Date(promo.prazo_adesao).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''}` : undefined}
        actions={<Button asChild variant="outline"><a href={URL_PROMOCOES_ML} target="_blank" rel="noreferrer">Abrir no Seller Center <ExternalLink className="size-4" aria-hidden /></a></Button>}
      />
      {promo && ehTipoSoSellerCenter(promo.tipo) && (
        <p className="rounded-lg border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          Este tipo de campanha ainda não pode ser ativado pelo PubliAI. Use o Seller Center.
        </p>
      )}
      <AbasViews {...viewsTela.props} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <ChipFiltro ativo={estado.filtros.semaforo == null} onClick={() => setChip(null)}>
            <span className="font-semibold tabular-nums">{totalDaAba}</span>
            <span className="text-muted-foreground">Todos</span>
          </ChipFiltro>
          <ContagemSemaforo contagem={contagem} ativo={chipAtivo} onFiltro={setChip} modo={modoPiso} />
        </div>
        {/* Trocar a aba mantém semáforo, PAI e busca (faceta persiste); a simulação limpa pelo efeito de `visao`. */}
        <Tabs value={visao} onValueChange={(v) => mudar((e) => ({ ...e, visao: v as VisaoParticipacao }))}>
          <TabsList aria-label="Filtrar por participação">
            <TabsTrigger value="todos">Todos</TabsTrigger>
            <TabsTrigger value="convidados">Convidados</TabsTrigger>
            <TabsTrigger value="participando">Participando</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center xl:max-w-3xl">
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {/* Revisão Grok (seleção de outro PAI dentro da operação): agora a seleção fica, com aviso por ação na
              barra e inclusão explícita no preview (ADR-0219 F4). */}
          <FiltroFacetado titulo="Produto" opcoes={opcoesDePai} filtro={estado.filtros.pai}
            contagens={paiSuspenso ? undefined : contagens.pai}
            onChange={(f) => mudar((e) => ({ ...e, filtros: { ...e.filtros, pai: f } }))} />
          <FiltroFacetado titulo="Semáforo" opcoes={opcoesSemaforo} filtro={estado.filtros.semaforo} contagens={contagens.semaforo}
            onChange={(f) => mudar((e) => ({ ...e, filtros: { ...e.filtros, semaforo: f as EstadoPromo['filtros']['semaforo'] } }))} />
          <FiltroFaixa titulo="Markup" unidade="%" faixa={estado.markup}
            onChange={(f) => mudar((e) => ({ ...e, markup: f && normalizarFaixa(f.min, f.max) }))} />
          {filtrosAtivos && (
            <Button variant="ghost" size="sm" className="h-8 text-muted-foreground" onClick={limparFiltros}>
              Limpar <X className="size-3.5" aria-hidden />
            </Button>
          )}
          <div className="hidden md:block">
            <ExibicaoColunas registro={REGISTRO_PROMO} fixasInicio={['Semáforo', 'Anúncio']} fixasFim={['Mercado Livre']}
              exibicao={exibicao} disponivel={() => true} onChange={editarPeloOperador} />
          </div>
        </div>
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={textoBusca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar produto, MLB ou SKU"
            aria-label="Buscar anúncios da campanha" className="pl-9 pr-9"
          />
          {textoBusca && (
            <button type="button" onClick={() => setBusca('')} aria-label="Limpar busca"
              className="absolute right-1 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted">
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
        </div>
        {podeSimular && (
          <div className="flex flex-wrap items-center gap-2">
            <Tabs value={modo} onValueChange={(v) => setModo(v as ModoAlvo)}>
              <TabsList aria-label="Aplicar desconto ou preço">
                <TabsTrigger value="preco">Preço R$</TabsTrigger>
                <TabsTrigger value="desconto">Desconto %</TabsTrigger>
              </TabsList>
            </Tabs>
            <Input
              value={valorTexto} onChange={(e) => setValorTexto(e.target.value)} inputMode="decimal"
              placeholder={modo === 'desconto' ? 'Ex.: 15' : 'Ex.: 59,90'}
              aria-label={modo === 'desconto' ? 'Desconto em %' : 'Preço em reais'} className="w-28 tabular-nums"
            />
            <Button
              onClick={simularSelecionados}
              disabled={valor == null || descontoInvalido(modo, valor) || alvoSimulacao.length === 0 || simularM.isPending}>
              {simularM.isPending ? 'Calculando…' : `Simular ${alvoSimulacao.length || ''}`.trim()}
            </Button>
            {simulacao && <Button variant="ghost" onClick={limparSimulacao}>Limpar simulação</Button>}
            {descontoInvalido(modo, valor) && <p className="w-full text-xs text-danger">{AVISO_DESCONTO}</p>}
            {foraDaSimulacao > 0 && (
              <p className="w-full text-xs text-muted-foreground">
                {foraDaSimulacao} participante{foraDaSimulacao === 1 ? ' marcado fica' : 's marcados ficam'} fora da simulação (ela é preço de adesão).
              </p>
            )}
          </div>
        )}
      </div>
      {podeSimular && (simulacao || alvoSimulacao.length === 0) && (
        <p className="-mt-3 text-xs text-muted-foreground">
          {simulacao
            ? <>
                {simulacao.itens.size} simulado{simulacao.itens.size === 1 ? '' : 's'} com o líquido exato do Mercado Livre
                {simulacao.ignorados.length > 0 && (
                  <span title={simulacao.ignorados.slice(0, 8).map((i) => `${i.ml_item_id}: ${i.motivo}`).join('\n')} className="text-danger">
                    {` · ${simulacao.ignorados.length} não simulado${simulacao.ignorados.length === 1 ? '' : 's'} (ficam de fora)`}
                  </span>
                )}
                {participando ? '. Alterar preço usa o preço simulado.' : '. Aderir usa o preço simulado.'}
              </>
            : `Busque o produto, selecione as variações e aplique o mesmo desconto ou preço (até ${MAX_SIMULAR} por vez).`}
        </p>
      )}
      {!participando && convitesOcultos > 0 && (
        <p className="text-sm text-muted-foreground">
          {convitesOcultos === 1 ? '1 convite oculto' : `${convitesOcultos} convites ocultos`}: anúncio inativo no Mercado Livre (pausado, sem estoque ou encerrado).
        </p>
      )}
      {!noAr.data && !noAr.isLoading && (
        <p className="text-sm text-warning">Não foi possível conferir quais anúncios estão inativos; eles podem aparecer aqui.</p>
      )}
      {/* Achado 1 (revisão): quem rola é este bloco, não a página — a BarraSelecao (abaixo, fora
          do scroll) fica sempre visível, presa ao rodapé da área visível. */}
      <div className="flex-1 overflow-y-auto">
        {itens.isLoading || noAr.isLoading ? (
          <CarregandoMarca rotulo="Carregando" mensagem="Lendo os anúncios da campanha…" />
        ) : paiSuspenso ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {paisPorItem.isError ? 'Não foi possível ler os produtos dos anúncios. O filtro de produto fica suspenso.' : 'Carregando os produtos dos anúncios…'}
          </p>
        ) : (<>
        <div className="hidden overflow-x-auto md:block">
          <DataTable
            columns={colunas} rows={linhas} rowKey={(r) => r.ml_item_id}
            defaultSort={{ key: 'semaforo', dir: 'asc' }}
            onRowClick={setAberto}
            empty={<p className="py-8 text-center text-sm text-muted-foreground">Nenhum anúncio neste filtro.</p>}
          />
        </div>
        <div className="md:hidden" data-testid="lista-mobile">
          {podeSelecionar && (
            <div className="mb-2 flex items-center gap-2">
              <Checkbox
                id="sel-todos-mobile" aria-label="Selecionar todos" disabled={linhas.length === 0}
                checked={todosMarcadosNoFiltro} onCheckedChange={(v) => alternarTodos(!!v)}
              />
              <label htmlFor="sel-todos-mobile" className="text-sm text-muted-foreground">Selecionar todos</label>
            </div>
          )}
          <ListaMobile
            linhas={linhasMobile} onAbrir={setAberto} simInfo={simInfo} codigoInterno={codigoInterno} inativo={inativo}
            podeSelecionar={podeSelecionar} selecionados={selecionados} onToggle={alternarItem}
            visao={visao} campanha={promo} modoPiso={modoPiso}
          />
        </div>
        </>)}
      </div>
      <BarraSelecao
        convidados={convidadosSelecionados.length} participando={participandoSelecionados.length}
        foraAderir={foraAderir} foraParticipando={foraParticipando}
        onAderir={() => {
          // Achado Codex (diff): preview aberto no meio do cálculo congelaria a projeção velha com o preço novo.
          if (simularM.isPending) { toast.info('Aguarde a simulação terminar.'); return; }
          abrirPreview('aderir', convidadosSelecionados);
        }}
        onSair={() => abrirPreview('sair', participandoSelecionados)}
        onAlterar={podeAlterar ? () => {
          if (simularM.isPending) { toast.info('Aguarde a simulação terminar.'); return; }
          abrirPreview('alterar_preco', participandoSelecionados);
        } : undefined}
        onLimpar={() => setSelecionados(new Map())}
      />
      <SheetCores item={aberto} simulado={aberto != null && (simulacao?.precos.has(aberto.ml_item_id) ?? false)} onClose={() => setAberto(null)} />
      <PreviewOperacao
        acao={preview?.acao ?? 'aderir'} tipo={ehTipoOperavel(promo?.tipo) ? promo.tipo : 'DEAL'}
        promocaoId={promocaoId} promocaoNome={promo?.nome ?? promocaoId} itens={preview?.itens ?? []}
        aberto={preview != null} onClose={() => setPreview(null)}
        // Confirmar leva para a aba Operações (o detalhe desmonta): a seleção inteira encerra (revisão Grok).
        onSucesso={() => { setSelecionados(new Map()); limparSimulacao(); }}
        simulados={preview?.simulados}
        foraDoFiltro={preview?.foraDoFiltro} validar={motivoPreviewInvalido}
      />
    </div>
    </TooltipProvider>
  );
}

const avisoConvite = (visao: VisaoParticipacao) =>
  (visao === 'convidados' ? 'Já participa em outro horário' : visao === 'participando' ? 'Convite aberto para outro horário' : '+ convite para outro horário');

/** Selo da linha no Todos. Relâmpago com convite de outro horário conta como participando. */
function SeloStatus({ r }: { r: ItemPromocao }) {
  const participa = r.status === 'started' || r.status === 'pending';
  return (
    <span className={cn('mr-1 mt-0.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
      participa ? 'bg-success/15 text-success' : 'bg-info/15 text-info')}>
      {participa ? 'Participando' : 'Convidado'}
    </span>
  );
}

/** Cartões abaixo de `md` — a DataTable estoura a largura e some preço/líquido/markup no scroll horizontal. */
function ListaMobile({ linhas, onAbrir, podeSelecionar, selecionados, onToggle, simInfo, codigoInterno, inativo, visao, campanha, modoPiso }: {
  modoPiso?: PisoPlanilha;
  codigoInterno: (r: ItemPromocao) => string;
  inativo: (r: ItemPromocao) => boolean;
  visao: VisaoParticipacao; campanha: Pick<Promocao, 'status' | 'tipo'> | null;
  linhas: ItemPromocao[]; onAbrir: (r: ItemPromocao) => void;
  simInfo: (r: ItemPromocao) => { aviso: string | null } | undefined;
  podeSelecionar: boolean; selecionados: ReadonlyMap<string, Marcacao>; onToggle: (id: string) => void;
}) {
  if (linhas.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">Nenhum anúncio neste filtro.</p>;
  }
  return (
    <ul className="flex flex-col gap-3">
      {linhas.map((r) => {
        const ui = SEMAFORO_UI[r.pior_semaforo];
        const temFaixa = r.preco_min != null && r.preco_max != null;
        const a = temFaixa ? ateQuantoDaLinha(r) : null;
        return (
          <li key={r.ml_item_id} className="relative rounded-xl border bg-card shadow-xs">
            {podeSelecionar && (
              <div className="absolute left-3 top-4 z-10">
                <Checkbox
                  aria-label={`Selecionar ${mlbExibido(r)}`} checked={selecionados.has(r.ml_item_id)}
                  onCheckedChange={() => onToggle(r.ml_item_id)} onClick={(e) => e.stopPropagation()}
                />
              </div>
            )}
            {/* Foto fora do <button> do card (botão dentro de botão é inválido): sobreposta ao espaço reservado abaixo. */}
            {r.thumbnail && (
              <div className={cn('absolute top-4 z-10', podeSelecionar ? 'left-10' : 'left-4')}>
                <FotoAmpliavel temFoto urlGrande={urlMlGrande(r.thumbnail)} urlReserva={r.thumbnail} nome={formatarNomeProduto(r.titulo) || r.ml_item_id}>
                  <img src={r.thumbnail} alt="" className="size-12 shrink-0 rounded object-cover" loading="lazy" />
                </FotoAmpliavel>
              </div>
            )}
            <button type="button" onClick={() => onAbrir(r)}
              className={cn('w-full rounded-xl p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', podeSelecionar && 'pl-10')}>
              <div className={cn('flex min-w-0 items-start gap-3 pr-9', r.pior_semaforo === 'indisponivel' && 'text-muted-foreground')}>
                {r.thumbnail && <span className="size-12 shrink-0" aria-hidden />}
                <span title={rotuloSemaforo(r.pior_semaforo, modoPiso)} className="inline-flex shrink-0">
                  <ui.Icon className={cn('size-4', ui.text)} aria-hidden />
                  <span className="sr-only">{rotuloSemaforo(r.pior_semaforo, modoPiso)}</span>
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{formatarNomeProduto(r.titulo) || r.ml_item_id}</p>
                  <p className="text-xs text-muted-foreground">{rotuloMlb(r)}{codigoInterno(r)}{r.estoque_min != null ? ` · Estoque mín. ${r.estoque_min}` : ''}</p>
            {visao === 'todos' && <SeloStatus r={r} />}
            {r.convite_aberto && <p className="text-xs text-info">{avisoConvite(visao)}</p>}
            {inativo(r) && <StatusPill tone="neutral" className="mt-0.5">Anúncio inativo</StatusPill>}
            {campanha && aguardandoMl(r, campanha) && <p className="text-xs text-warning">Aguardando o ML ativar</p>}
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2">
                <div>
                  <dt className="text-xs text-muted-foreground">Promo</dt>
                  <dd className="tabular-nums">{precoPromo(r, simInfo(r))}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Líquido</dt>
                  <dd className="tabular-nums font-medium">{liquidoCel(r)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Markup</dt>
                  <dd className="tabular-nums font-medium">{markupCel(r)}</dd>
                </div>
              </dl>
              {(temFaixa || r.ml_pct) && (
                <div className="mt-3 flex flex-col gap-0.5 text-xs">
                  {temFaixa && (
                    <>
                      <p><span className="text-muted-foreground">Até quanto descer:</span> {ateQuanto(r, { tooltip: false })}</p>
                      {a?.motivo === 'nenhum' && (
                        <p className="text-muted-foreground">{emPrecoMinimoVenda(r) ? 'Nem o maior preço da faixa atinge o preço mínimo de venda e cobre o custo.' : 'Nenhum preço da faixa atinge o líquido mínimo.'}</p>
                      )}
                    </>
                  )}
                  {r.ml_pct ? <p className="text-muted-foreground">ML banca {fmtPct(r.ml_pct)}</p> : null}
                </div>
              )}
            </button>
            {r.permalink && (
              <a href={r.permalink} target="_blank" rel="noreferrer"
                aria-label={`Abrir ${mlbExibido(r)} no Mercado Livre`}
                className="absolute right-1 top-1 inline-flex size-11 items-center justify-center rounded-md hover:bg-muted">
                <ExternalLink className="size-4" aria-hidden />
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
