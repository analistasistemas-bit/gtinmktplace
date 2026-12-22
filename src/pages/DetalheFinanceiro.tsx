import { Fragment, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, UNSAFE_NavigationContext, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowUp, ArrowDown, ChevronsUpDown, ChevronDown, ChevronRight, RefreshCw, Layers, CheckCircle2, RotateCcw, X } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { BotaoExportar } from '@/components/export/botao-exportar';
import { buildFinanceiroDetalheReport } from '@/lib/export/adapters';
import { fmtBRL, fmtInt, fmtMarkup } from '@/lib/formato';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { PageHeader } from '@/components/ui/page-header';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { KpiInfoButton } from '@/components/ui/kpi-card';
import {
  Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { registrarSaque, desfazerSaque, type Venda } from '@/lib/faturamento';
import {
  digitalDoPedido, idsDaAcao, resumoSelecaoSaque, selecionarPedidosFaturaveis, type AcaoSaque,
} from '@/lib/saque-selecao';
import { resolverJanela, type Janela, type Periodo } from '@/lib/metricas';
import { agruparPendentes } from '@/lib/saldo-pendente';
import { chavePendentes, useVendasPendentes } from '@/hooks/useVendasPendentes';
import { calcularResumo } from '@/lib/resumo-vendas';
import { orderIdsComDevolucaoReal } from '@/lib/devolucoes';
import { agruparPorPedido, nomeCurtoComprador, nomeExibicaoComprador, retidoDoPedido, rotuloNaoFaturavel, totaisFinanceiro, type Pedido } from '@/lib/pedidos-faturamento';
import { useDevolucoes } from '@/hooks/useDevolucoes';
import { aliquotasDeVenda, montarCustoResolver, montarPesoResolver, montarAliquotaResolver } from '@/lib/custos';
import { montarFotoResolver } from '@/lib/fotos-produto';
import { montarCorResolver } from '@/lib/cor-produto';
import { labelStatusLiberacao, statusLiberacao } from '@/lib/status-liberacao';
import { chaveVendas, recortarVendas, useVendas } from '@/hooks/useVendas';
import { useJanela } from '@/hooks/useJanela';
import { useOrgEfetivaId } from '@/hooks/useOrgEfetivaId';
import { useUrlViva } from '@/hooks/useUrlViva';
import { useTextoBusca } from '@/hooks/useTextoBusca';
import { useExibicao } from '@/hooks/useExibicao';
import { useViewsDaTela } from '@/hooks/useViewsDaTela';
import { useCustos } from '@/hooks/useCustos';
import { useAliquotas } from '@/hooks/useConfiguracoes';
import { useSessionState } from '@/hooks/useSessionState';
import { useFotosProduto } from '@/hooks/useFotosProduto';
import { useCoresProduto } from '@/hooks/useCoresProduto';
import { useAnuncioCanonico } from '@/hooks/useAnuncioCanonico';
import { useNomesUsuarios } from '@/hooks/useNomesUsuarios';
import { PilhaThumbs } from '@/components/faturamento/pilha-thumbs';
import { DetalhePedidoItens } from '@/components/faturamento/detalhe-pedido-itens';
import { AoVivo } from '@/components/ui/ao-vivo';
import { FiltroFacetado, type OpcaoFaceta } from '@/components/filtro-facetado';
import { ExibicaoColunas } from '@/components/exibicao-colunas';
import { AbasViews } from '@/components/abas-views';
import { filtroAtivo, textoFaceta, type FiltroValores } from '@/lib/faceta';
import { CHAVE_EXIBICAO_FIN, REGISTRO_FIN, type ColunaFin } from '@/lib/financeiro-detalhe-colunas';
import {
  CONFIG_PADRAO_FIN, PARAMS_DE_ESTADO_FIN, PARAM_VIEW_FIN, ROTULO_STATUS_FIN, STATUS_FIN, TELA_FIN,
  canalPendentes, chaveConfigFin, chaveConfirmacaoFin, chaveFiltroFin, chaveOrigemFin, chavePeriodoFin, configDoEstadoFin, escreverEstadoFin,
  escopoPendentes, lerEstadoFin, normalizarConfigFin, recorteFinanceiro, statusDoPedido, type EstadoFin, type StatusFin,
} from '@/lib/financeiro-detalhe-url';

function pct(n: number): string {
  return `${n.toFixed(1).replace('.', ',')}%`;
}

function fmtData(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('pt-BR');
}

function CelulaLiberacao({
  iso, sacadoEm, temMembrosSemDataLiberacao, faturavel, sacadoPorNome, agora,
}: {
  /** O mesmo instante do recorte e da faceta (F3). */
  agora: number;
  iso: string | null;
  sacadoEm: string | null;
  temMembrosSemDataLiberacao: boolean;
  faturavel: boolean;
  /** Nome de quem marcou o saque. null quando não é saque ou o perfil não é visível. */
  sacadoPorNome: string | null;
}) {
  const status = statusLiberacao({
    money_release_date: iso,
    sacado_em: sacadoEm,
    temMembrosSemDataLiberacao,
    faturavel,
  }, agora);
  if (status === 'sem_data') {
    return <TableCell className="align-top whitespace-nowrap text-sm tabular-nums text-muted-foreground">—</TableCell>;
  }
  // Devolvido: a data que o ML gravou antes da devolução continua lá, mas não significa mais nada —
  // mostrar "10/08 liberado" numa linha devolvida é anunciar dinheiro que voltou ao comprador.
  if (status === 'sem_direito') {
    return (
      <TableCell className="align-top whitespace-nowrap text-sm tabular-nums text-muted-foreground">
        <span className="block">—</span>
        <span className="text-xs">{labelStatusLiberacao(status)}</span>
      </TableCell>
    );
  }
  return (
    <TableCell className="align-top whitespace-nowrap text-sm tabular-nums">
      <span className="block">{fmtData(iso)}</span>
      <span className={cn(
        'text-xs',
        status === 'sacado' ? 'text-primary' : status === 'liberado' ? 'text-success' : 'text-warning',
      )}>
        {labelStatusLiberacao(status)}
      </span>
      {/* Trilha da única ação de escrita do menu: o banco já gravava `sacado_por` e a tela nunca
          mostrava. Numa org com mais de um admin, é o que responde "quem marcou isso?". */}
      {status === 'sacado' && sacadoPorNome && (
        <span className="block text-xs text-muted-foreground">por {sacadoPorNome}</span>
      )}
    </TableCell>
  );
}

// Deriva o rótulo do período JÁ RESOLVIDO (não do query cru) para o texto sempre
// refletir a janela efetivamente consultada, mesmo com URL malformada.
function rotuloPeriodo(periodo: Periodo): string {
  if (periodo.tipo === 'hoje') return 'hoje';
  if (periodo.tipo === 'mes_atual') return 'mês atual';
  return periodo.tipo === 'preset'
    ? `últimos ${periodo.dias} dias`
    : `${periodo.desde} a ${periodo.ate}`;
}

type SortKey = 'data' | 'comprador' | 'unidades' | 'liberacao' | 'bruto' | 'retido' | 'liquido' | 'markup';
type Sort = { key: SortKey; dir: 'asc' | 'desc' };

/** Cabeçalho clicável que ordena pela coluna (seta indica direção). */
function ThSort({ k, label, sort, onSort, align = 'left' }: {
  k: SortKey; label: string; sort: Sort | null; onSort: (k: SortKey) => void; align?: 'left' | 'right';
}) {
  const ativo = sort?.key === k;
  return (
    <TableHead className={align === 'right' ? 'text-right' : undefined}>
      <button
        type="button"
        onClick={() => onSort(k)}
        className={cn(
          'flex w-full items-center gap-1 transition-colors hover:text-foreground',
          align === 'right' && 'justify-end',
          ativo && 'text-foreground',
        )}
        aria-label={`Ordenar por ${label}`}
      >
        {label}
        {!ativo ? <ChevronsUpDown className="h-3 w-3 opacity-40" />
          : sort!.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
      </button>
    </TableHead>
  );
}

/** Linha de um pedido — expansível (clique) para ver os itens com custo/líquido/markup, como no Faturamento. */
function LinhaDetalhe({
  p,
  colunas,
  agora,
  selecionado,
  onSelecionar,
  sacadoPorNome,
  orderIdsDevolucao,
}: {
  p: Pedido;
  colunas: ColunaFin[];
  agora: number;
  selecionado: boolean;
  onSelecionar: (checked: boolean) => void;
  sacadoPorNome: string | null;
  orderIdsDevolucao: Set<number>;
}) {
  // Expansão persistida (sobrevive a sair/voltar do detalhe e ao refetch), como o sort.
  const [aberto, setAberto] = useSessionState(`expand:detalhe-financeiro:${p.chave}`, false);
  // Pedido no prejuízo: o líquido recebido ficou abaixo do custo (markup negativo).
  const prejuizo = p.custo != null && p.custo > 0 && p.liquido < p.custo;
  const retido = retidoDoPedido(p);
  // Devolvido/cancelado: fora dos totais (ADR-0038). Sem a marca, a linha mostrava bruto cheio e
  // líquido zerado como se o ML tivesse retido tudo — na verdade o dinheiro voltou ao comprador.
  const naoFaturavel = rotuloNaoFaturavel(p, orderIdsDevolucao);
  const celula: Record<ColunaFin, ReactNode> = {
    produtos: (
        <TableCell className="align-top"><PilhaThumbs itens={p.itens} /></TableCell>
    ),
    unidades: (
        <TableCell className="align-top whitespace-nowrap text-right text-sm tabular-nums">{fmtInt(p.unidades)}</TableCell>
    ),
    bruto: (
        <TableCell className={cn(
          'align-top text-right text-sm tabular-nums',
          naoFaturavel && 'text-muted-foreground line-through',
        )}>{fmtBRL(p.bruto)}</TableCell>
    ),
    retido: (
        <TableCell className={cn(
          'align-top text-right text-sm tabular-nums',
          naoFaturavel ? 'text-muted-foreground' : retido < 0 ? 'text-success' : 'text-warning',
        )}>
          {naoFaturavel ? '—' : retido < 0 ? `+${fmtBRL(-retido)}` : fmtBRL(retido)}
          {!naoFaturavel && retido < 0 && <span className="block text-xs text-muted-foreground">crédito</span>}
        </TableCell>
    ),
    liquido: (
        <TableCell className={cn(
          'align-top text-right text-sm tabular-nums',
          naoFaturavel ? 'text-muted-foreground' : 'text-success',
        )}>{naoFaturavel ? '—' : fmtBRL(p.liquido + p.imposto)}</TableCell>
    ),
    markup: (
        <TableCell className={cn(
          'align-top text-right text-sm font-medium tabular-nums',
          p.markup == null ? 'text-muted-foreground' : p.markup >= 0 ? 'text-success' : 'text-destructive',
        )}>
          {p.markup != null ? fmtMarkup(p.markup) : '—'}
        </TableCell>
    ),
  };
  return (
    <>
      <TableRow
        className={cn('cursor-pointer hover:bg-muted/40', prejuizo && 'bg-destructive/10')}
        data-state={selecionado ? 'selected' : undefined}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('[role="checkbox"]')) return;
          setAberto((a) => !a);
        }}
      >
        <TableCell className="w-12 align-top">
          <div className="flex items-center gap-2">
            <Checkbox
              checked={selecionado}
              onCheckedChange={(checked) => onSelecionar(checked === true)}
              // Não há o que sacar num pedido devolvido: o dinheiro voltou ao comprador. A RPC já
              // recusa, mas sem isto o operador seleciona, clica e recebe um "0 registro(s)
              // marcado(s)" sem explicação — no filtro Devolvidos essas linhas ficam visíveis.
              disabled={!p.faturavel}
              aria-label={p.faturavel
                ? `Selecionar pedido ${p.chave}`
                : `Pedido ${p.chave} devolvido — sem valor a sacar`}
            />
            {aberto ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
          </div>
        </TableCell>
        <TableCell className={cn(
          'align-top whitespace-nowrap text-sm tabular-nums',
          prejuizo && 'border-l-2 border-l-destructive',
        )}>{fmtData(p.data)}</TableCell>
        <TableCell className="align-top text-sm">
          <span className="flex max-w-[140px] items-center gap-1 truncate" title={nomeExibicaoComprador(p)}>
            {p.isPack && <Layers className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="Pack" />}
            {nomeCurtoComprador(p.comprador_nome) ?? nomeExibicaoComprador(p)}
          </span>
          {naoFaturavel && (
            <span className="block text-xs font-medium uppercase text-destructive">{naoFaturavel}</span>
          )}
          {p.estorno > 0 && (
            <span className="text-xs text-destructive">estornado {fmtBRL(p.estorno)}</span>
          )}
        </TableCell>
        <CelulaLiberacao
          iso={p.money_release_date}
          sacadoEm={p.sacado_em}
          temMembrosSemDataLiberacao={p.temMembrosSemDataLiberacao}
          faturavel={p.faturavel}
          sacadoPorNome={sacadoPorNome}
          agora={agora}
        />
        {colunas.map((c) => <Fragment key={c}>{celula[c]}</Fragment>)}
      </TableRow>
      {aberto && (
        <TableRow className="bg-muted/20 hover:bg-muted/20">
          <TableCell colSpan={FIXAS + colunas.length} className="p-0 motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-reversible">
            <DetalhePedidoItens pedido={p} liquidoBruto />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

const ROTULO_COLUNA: Record<ColunaFin, { label: string; sort?: SortKey; align?: 'right' }> = {
  produtos: { label: 'Produtos' },
  unidades: { label: 'Un.', sort: 'unidades', align: 'right' },
  bruto: { label: 'Bruto', sort: 'bruto', align: 'right' },
  retido: { label: 'Retido (ML)', sort: 'retido', align: 'right' },
  liquido: { label: 'Líquido', sort: 'liquido', align: 'right' },
  markup: { label: 'Markup', sort: 'markup', align: 'right' },
};
/** Seleção, Data, Comprador e Liberação: fixas, antes das configuráveis. */
const FIXAS = 4;
const OPCOES_LIB: OpcaoFaceta[] = STATUS_FIN.map((s) => ({ valor: s, rotulo: ROTULO_STATUS_FIN[s] }));
const STATUS_DA_ACAO: Record<AcaoSaque, StatusFin> = { registrar: 'liberado', desfazer: 'sacado' };
const VAZIO = new Map<string, string>();
/** Números das vendas (order_id) do pack que este envio altera: no pack parcial o operador vê quais vão. */
const vendasDoEnvio = (it: { pedido: Pedido; ids: string[] }) =>
  it.ids.map((id) => it.pedido.orderIds[it.pedido.vendaIds.indexOf(id)]);

/** Candidato da confirmação, congelado na abertura (F3 do ADR-0219). */
interface ItemSnap {
  pedido: Pedido;
  ids: string[];
  parcial: boolean;
  digital: string;
  /** Estava no recorte ao abrir: o oculto incluído continua oculto e vai; o visível que sumiu recusa. */
  noRecorte: boolean;
  /** null = vai; senão fica pendente, desmarcado, até o operador incluir. */
  motivo: null | 'fora' | 'mudou';
}
interface SnapSaque {
  acao: AcaoSaque;
  chave: string;
  estado: EstadoFin;
  busca: string;
  itens: Map<string, ItemSnap>;
  incluidas: Set<string>;
  ignorados: number;
  /** Carimbo de custos e alíquotas do render (peso rateia o frete, alíquota dá o imposto: mudam líquido e busca). */
  auxEm: [number, number];
  /** Chave do cache das vendas ao abrir: virou o dia com o diálogo aberto → recusa. */
  chaveCache: string;
}

export default function DetalheFinanceiro() {
  const [search, setSearch] = useSearchParams();
  const url = useUrlViva(search, setSearch);
  const { urlViva, navegar, atualizarUrl } = url;
  const queryClient = useQueryClient();
  const orgId = useOrgEfetivaId();
  // Período só pelos params dele, normalizados (F3): faceta, busca e view na URL não refazem a janela nem a carga.
  const chavePeriodo = chavePeriodoFin(search);
  const periodo = useMemo(() => JSON.parse(chavePeriodo) as Periodo, [chavePeriodo]);
  // Um relógio só para janela, recorte, célula, contagem e elegibilidade: anda sozinho (o corte do período e a
  // liberação viram pelo relógio; emenda 2026-12-06b do ADR-0082).
  const { janela, agora, avancar } = useJanela(periodo);
  // ADR-0230: `?escopo=pendentes` troca o período pela fila inteira de recebimento.
  const naFila = escopoPendentes(search);
  const canalPend = canalPendentes(search);
  const chaveOrigem = chaveOrigemFin(search);

  const periodoQ = useVendas(janela, 'todos', 'todos', !naFila);
  const pendentesQ = useVendasPendentes(canalPend, naFila);
  const vendasQ = naFila ? pendentesQ : periodoQ;
  const devolucoesQ = useDevolucoes();
  const custosQ = useCustos();
  const fotosQ = useFotosProduto();
  const coresQ = useCoresProduto();
  const { data: nomesUsuarios } = useNomesUsuarios();
  const canonicoQ = useAnuncioCanonico();
  const aliquotasQ = useAliquotas();
  const isFetching = vendasQ.isFetching;
  const filaDesatualizada = naFila && (isFetching || vendasQ.isError);
  const error = vendasQ.isError;

  // Banner agregado (líquido/bruto/retido do período) — mesma fonte dos outros menus (ADR-0038).
  const r = useMemo(
    () => calcularResumo(
      vendasQ.data ?? [],
      montarCustoResolver(custosQ.data),
      montarPesoResolver(custosQ.data),
      undefined,
      montarAliquotaResolver(custosQ.data, aliquotasDeVenda({ data: aliquotasQ.data, isError: aliquotasQ.isError })),
    ),
    [vendasQ.data, custosQ.data, aliquotasQ.data, aliquotasQ.isError],
  );
  // Tabela por PEDIDO (pack agrupado), igual ao Faturamento. Os mesmos resolvers agrupam o cache no Confirmar.
  const agrupar = useMemo(() => {
    const resolvers = [
      montarCustoResolver(custosQ.data),
      montarPesoResolver(custosQ.data),
      montarFotoResolver(fotosQ.data, canonicoQ.data),
      montarAliquotaResolver(custosQ.data, aliquotasDeVenda({ data: aliquotasQ.data, isError: aliquotasQ.isError })),
      montarCorResolver(coresQ.data, canonicoQ.data),
    ] as const;
    return (vs: Venda[]) => (naFila ? agruparPendentes : agruparPorPedido)(vs, ...resolvers);
  }, [naFila, custosQ.data, fotosQ.data, canonicoQ.data, aliquotasQ.data, aliquotasQ.isError, coresQ.data]);
  const pedidos = useMemo(() => agrupar(vendasQ.data ?? []), [agrupar, vendasQ.data]);
  const vendasPorId = useMemo(() => new Map((vendasQ.data ?? []).map((v) => [v.id, v])), [vendasQ.data]);
  const pedidosPorChave = useMemo(() => new Map(pedidos.map((p) => [p.chave, p])), [pedidos]);


  const orderIdsDevolucao = useMemo(
    () => orderIdsComDevolucaoReal(devolucoesQ.data ?? []),
    [devolucoesQ.data],
  );

  // ADR-0219 F3: Liberação (multi), busca e view na URL.
  const estado = useMemo(() => lerEstadoFin(search), [search]);
  const busca = search.get('q') ?? '';
  const [textoBusca, setBusca] = useTextoBusca(url, search);
  // A faceta só oferece STATUS_FIN; a leitura da URL descarta o resto de qualquer forma.
  const setLib = (f: FiltroValores | null) => { atualizarUrl((sp) => escreverEstadoFin(sp, { filtros: { lib: f as EstadoFin['filtros']['lib'] } })); };
  const filtrosAtivos = !!busca || filtroAtivo(estado.filtros.lib);
  const limparFiltros = () => atualizarUrl((sp) => {
    const n = escreverEstadoFin(sp, { filtros: {} });
    n.delete('q');
    return n;
  });
  const recorte = useMemo(
    () => recorteFinanceiro(pedidos, estado, busca, agora, orderIdsDevolucao),
    [pedidos, estado, busca, agora, orderIdsDevolucao],
  );
  const pedidosFiltrados = recorte.pedidos;
  const recorteSet = useMemo(() => new Set(pedidosFiltrados.map((p) => p.chave)), [pedidosFiltrados]);

  const { exibicao, setExibicao, editarPeloOperador, exibicaoNaSessao } = useExibicao<ColunaFin>(CHAVE_EXIBICAO_FIN, REGISTRO_FIN.normalizar);
  const colunas = REGISTRO_FIN.visiveis(exibicao, () => true);
  const viewsTela = useViewsDaTela<ColunaFin>({
    tela: TELA_FIN, normalizar: normalizarConfigFin, configPadrao: CONFIG_PADRAO_FIN,
    configAtual: configDoEstadoFin(estado, exibicao), chave: chaveConfigFin, paramsDeEstado: PARAMS_DE_ESTADO_FIN,
    paramView: PARAM_VIEW_FIN, searchParams: search, urlViva, navegar, setExibicao, exibicaoNaSessao,
  });

  // Ordenação: colunas textuais começam em A→Z; numéricas/data em maior→menor (mais recente).
  const [sort, setSort] = useSessionState<Sort | null>('sort:detalhe-financeiro', null);
  const toggleSort = (k: SortKey) => {
    const textual = k === 'comprador';
    setSort((s) => (s?.key === k
      ? { key: k, dir: s.dir === 'asc' ? 'desc' : 'asc' }
      : { key: k, dir: textual ? 'asc' : 'desc' }));
  };
  // Ordenação gravada numa coluna oculta vale como "sem ordenação" (a escolha fica guardada para quando ela voltar).
  const colunaDoSort = sort ? (Object.keys(ROTULO_COLUNA) as ColunaFin[]).find((c) => ROTULO_COLUNA[c].sort === sort.key) : undefined;
  const sortEfetivo = sort && (!colunaDoSort || colunas.includes(colunaDoSort)) ? sort : null;

  const pedidosOrdenados = useMemo(() => {
    if (!sortEfetivo) {
      // Padrão: o que vai liberar MAIS CEDO primeiro (a liberar, soonest no topo); depois o já
      // liberado (mais recente primeiro); pedidos sem data de liberação por último.
      return [...pedidosFiltrados].sort((a, b) => {
        const ta = a.money_release_date ? new Date(a.money_release_date).getTime() : null;
        const tb = b.money_release_date ? new Date(b.money_release_date).getTime() : null;
        if (ta == null && tb == null) return 0;
        if (ta == null) return 1;
        if (tb == null) return -1;
        const aFut = ta > agora;
        const bFut = tb > agora;
        if (aFut !== bFut) return aFut ? -1 : 1; // a liberar antes do já liberado
        return aFut ? ta - tb : tb - ta; // a liberar: mais cedo primeiro; liberado: mais recente
      });
    }
    const val = (p: Pedido): string | number | null => {
      switch (sortEfetivo.key) {
        case 'data': return p.data;
        case 'comprador': return nomeExibicaoComprador(p);
        case 'unidades': return p.unidades;
        case 'liberacao': return p.money_release_date;
        case 'bruto': return p.bruto;
        case 'retido': return retidoDoPedido(p);
        case 'liquido': return p.liquido + p.imposto;
        case 'markup': return p.markup;
      }
    };
    return [...pedidosFiltrados].sort((a, b) => {
      const va = val(a);
      const vb = val(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1; // sem valor sempre por último
      if (vb == null) return -1;
      const cmp = typeof va === 'number' && typeof vb === 'number'
        ? va - vb
        : String(va).localeCompare(String(vb), 'pt-BR');
      return sortEfetivo.dir === 'asc' ? cmp : -cmp;
    });
  }, [pedidosFiltrados, sortEfetivo?.key, sortEfetivo?.dir, agora]); // eslint-disable-line react-hooks/exhaustive-deps

  // Paginação client-side: os dados já estão todos em memória (a query não muda). Sem isto a
  // tabela renderiza a base inteira do período — 985 pedidos em 30 dias, medido em 2026-08-12.
  const POR_PAGINA = 50;
  const [pagina, setPagina] = useState(1);
  const totalPaginas = Math.max(1, Math.ceil(pedidosOrdenados.length / POR_PAGINA));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const pedidosPagina = useMemo(
    () => pedidosOrdenados.slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA),
    [pedidosOrdenados, paginaAtual],
  );
  // Mudou o recorte, volta para a primeira página — senão o operador busca algo e cai numa página
  // vazia por estar na página 7 do resultado anterior.
  const chaveFiltro = chaveFiltroFin(search);
  useEffect(() => { setPagina(1); }, [chaveFiltro]);

  // Seleção (F3): marca → digital do pedido no clique. Vale só no período em que foi feita: trocar de período a
  // descarta (A → B → A não a traz de volta). Sobrevive a filtro e busca.
  const [sel, setSel] = useState<{ periodo: string; marcas: Map<string, string> }>(
    () => ({ periodo: chaveOrigem, marcas: new Map() }),
  );
  if (sel.periodo !== chaveOrigem) setSel({ periodo: chaveOrigem, marcas: new Map() });
  const marcas = sel.periodo === chaveOrigem ? sel.marcas : VAZIO;
  const mudarMarcas = (f: (m: Map<string, string>) => Map<string, string>) =>
    setSel((s) => ({ periodo: chaveOrigem, marcas: f(s.periodo === chaveOrigem ? s.marcas : new Map()) }));
  // Poda a cada resposta da janela atual (inclusive vazia): pedido que sumiu ou deixou de ser faturável sai do
  // estado — se reaparecer, não volta marcado. Até o efeito rodar, a leitura abaixo já filtra.
  const carregado = vendasQ.isSuccess;
  useEffect(() => {
    if (!carregado) return;
    setSel((s) => {
      const sairam = [...s.marcas.keys()].filter((k) => !pedidosPorChave.get(k)?.faturavel);
      if (sairam.length === 0) return s;
      const n = new Map(s.marcas);
      sairam.forEach((k) => n.delete(k));
      return { ...s, marcas: n };
    });
  }, [pedidosPorChave, carregado]);
  const marcadasValidas = vendasQ.data !== undefined ? [...marcas.keys()].filter((k) => pedidosPorChave.get(k)?.faturavel) : [];
  const marcadasNoFiltro = pedidosOrdenados.filter((p) => p.faturavel && marcas.has(p.chave));
  const foraDoFiltro = marcadasValidas.filter((k) => !recorteSet.has(k)).map((k) => pedidosPorChave.get(k)!);

  // Selecionar todos cobre o filtro inteiro; a paginação limita apenas o que é renderizado.
  const pedidosSelecionaveis = useMemo(() => pedidosFiltrados.filter((p) => p.faturavel), [pedidosFiltrados]);
  const todosVisiveisSelecionados = pedidosSelecionaveis.length > 0
    && pedidosSelecionaveis.every((p) => marcas.has(p.chave));
  const digital = (p: Pedido) => digitalDoPedido(p, vendasPorId);
  function setSelecionado(p: Pedido, checked: boolean) {
    mudarMarcas((m) => {
      const n = new Map(m);
      if (checked) n.set(p.chave, digital(p)); else n.delete(p.chave);
      return n;
    });
  }
  function selecionarVisiveis(checked: boolean) {
    mudarMarcas((m) => selecionarPedidosFaturaveis(m, pedidosFiltrados, checked, digital));
  }

  type SaqueMutationVars = { ids: string[]; chaves: string[]; periodo: string; pedidosIgnorados: number };
  const aoTerminar = (verbo: string) => (atualizados: number, vars: SaqueMutationVars) => {
    const semMudanca = Math.max(0, vars.ids.length - atualizados);
    const avisos = [
      vars.pedidosIgnorados > 0 ? `${vars.pedidosIgnorados} pedido(s) ignorado(s)` : '',
      semMudanca > 0 ? `${semMudanca} venda(s) sem mudança` : '',
    ].filter(Boolean);
    toast.success(`${fmtInt(vars.chaves.length)} pedido(s): ${atualizados} venda(s) ${verbo}`, {
      description: avisos.length > 0 ? `${avisos.join(' · ')}.` : undefined,
    });
    // Tira só o que foi enviado, e só se a seleção ainda é daquele período (marcas feitas depois ficam).
    setSel((sl) => {
      if (sl.periodo !== vars.periodo) return sl;
      const n = new Map(sl.marcas);
      vars.chaves.forEach((k) => n.delete(k));
      return { ...sl, marcas: n };
    });
    queryClient.invalidateQueries({ queryKey: ['vendas'] });
  };
  const mutationRegistrar = useMutation({
    mutationFn: ({ ids }: SaqueMutationVars) => registrarSaque(ids),
    onSuccess: aoTerminar('marcada(s) como sacada(s)'),
    onError: (e) => toast.error('Falha ao registrar saque', { description: e instanceof Error ? e.message : 'Erro desconhecido' }),
  });
  const mutationDesfazer = useMutation({
    mutationFn: ({ ids }: SaqueMutationVars) => desfazerSaque(ids),
    onSuccess: aoTerminar('voltaram para liberado'),
    onError: (e) => toast.error('Falha ao desfazer saque', { description: e instanceof Error ? e.message : 'Erro desconhecido' }),
  });
  const ocupado = mutationRegistrar.isPending || mutationDesfazer.isPending;

  // Confirmação de saque (F3): sempre abre, com snapshot do que o operador viu. Identidade = período + filtro + view
  // do render que fez o recorte; a URL viva e a localização efetiva do router (à frente do render) têm de bater.
  const { pathname } = useLocation();
  const chaveRender = `${pathname}|${chaveConfirmacaoFin(search)}`;
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const chavesAtuais = () => {
    const l = (navigator as { location?: { pathname: string; search: string } }).location;
    return [
      `${l?.pathname ?? pathname}|${chaveConfirmacaoFin(new URLSearchParams(l?.search ?? urlViva.current.toString()))}`,
      `${pathname}|${chaveConfirmacaoFin(urlViva.current)}`,
    ];
  };
  const [snap, setSnap] = useState<SnapSaque | null>(null);
  const enviando = useRef(false);

  const chaveCacheDe = (j: Janela) => (naFila ? chavePendentes(canalPend, orgId) : chaveVendas(j, 'todos', 'todos', orgId));

  function abrirConfirmacao(acao: AcaoSaque) {
    if (chavesAtuais().some((c) => c !== chaveRender)) {
      toast.error('A lista ainda está atualizando: tente de novo.');
      return;
    }
    const itens = new Map<string, ItemSnap>();
    let ignorados = 0;
    for (const p of [...marcadasNoFiltro, ...foraDoFiltro]) {
      const { ids, parcial } = idsDaAcao(p, vendasPorId, acao, agora);
      if (statusDoPedido(p, agora, orderIdsDevolucao) !== STATUS_DA_ACAO[acao] || ids.length === 0) { ignorados++; continue; }
      const d = digital(p);
      const noRecorte = recorteSet.has(p.chave);
      itens.set(p.chave, {
        pedido: p, ids, parcial, digital: d, noRecorte,
        motivo: !noRecorte ? 'fora' : marcas.get(p.chave) !== d ? 'mudou' : null,
      });
    }
    if (itens.size === 0) {
      toast.error(acao === 'registrar' ? 'Selecione pedido(s) liberado(s).' : 'Selecione pedido(s) sacado(s).');
      return;
    }
    setSnap({
      acao, chave: chaveRender, estado, busca, itens, incluidas: new Set(), ignorados,
      auxEm: [custosQ.dataUpdatedAt ?? 0, aliquotasQ.dataUpdatedAt ?? 0],
      chaveCache: JSON.stringify(chaveCacheDe(janela)),
    });
  }
  // Vale para a URL e os pedidos que o operador viu ao abrir.
  const snapQuebrado = (sn: SnapSaque) =>
    chaveRender !== sn.chave || chavesAtuais().some((c) => c !== sn.chave) ||
    [...sn.itens].some(([k, it]) => {
      const p = pedidosPorChave.get(k);
      return !p || digital(p) !== it.digital || recorteSet.has(k) !== it.noRecorte
        || statusDoPedido(p, agora, orderIdsDevolucao) !== STATUS_DA_ACAO[sn.acao];
    });
  useEffect(() => {
    if (snap && !enviando.current && snapQuebrado(snap)) {
      setSnap(null);
      toast.error('A lista mudou: confira de novo.');
    }
  });

  // Alvo = os do filtro inalterados + os pendentes incluídos um a um. Título, valor, lista e payload saem dele.
  const alvoDe = (sn: SnapSaque | null) =>
    sn ? [...sn.itens.values()].filter((it) => it.motivo === null || sn.incluidas.has(it.pedido.chave)) : [];
  const alvo = alvoDe(snap);
  // Conteúdo do diálogo: o último snapshot segue visível enquanto ele anima a saída (sem "0 pedidos, R$ 0,00").
  const ultimoSnap = useRef<SnapSaque | null>(null);
  if (snap) ultimoSnap.current = snap;
  const sv = snap ?? ultimoSnap.current;
  const alvoVisivel = alvoDe(sv);
  const pendentes = sv ? [...sv.itens.values()].filter((it) => it.motivo !== null) : [];
  const resumoAlvo = resumoSelecaoSaque(alvoVisivel.map((it) => it.pedido));
  const parciais = alvoVisivel.filter((it) => it.parcial).length;
  function alternarInclusao(chave: string, incluir: boolean) {
    setSnap((sn) => {
      if (!sn) return sn;
      const n = new Set(sn.incluidas);
      if (incluir) n.add(chave); else n.delete(chave);
      return { ...sn, incluidas: n };
    });
  }

  function confirmarSaque() {
    if (!snap || enviando.current) return;
    if (naFila) {
      // Direto do cache: a releitura do foco da aba pode ter começado antes deste render.
      const q = queryClient.getQueryState(chaveCacheDe(resolverJanela(periodo, Date.now())));
      if (q?.status !== 'success' || q.fetchStatus !== 'idle') return;
    }
    const recusar = () => { setSnap(null); toast.error('A lista mudou: confira de novo.'); };
    // O cache pode já ter dado novo que este render ainda não mostrou: refaz o recorte dele com as mesmas regras.
    // Janela da hora do clique (o relógio da tela pode estar até 60 s atrás): pedido que saiu do período não vai, e se
    // o dia virou a chave do cache não é a do diálogo — recusa (a seleção fica).
    const agoraClique = Date.now();
    const janelaClique = resolverJanela(periodo, agoraClique);
    const chaveClique = chaveCacheDe(janelaClique);
    // Dia virou: recusa e acerta o corte da tela na hora (senão reabrir grava a chave velha e recusa de novo).
    if (JSON.stringify(chaveClique) !== snap.chaveCache) { avancar(); return recusar(); }
    const bruto = queryClient.getQueryData<Venda[]>(chaveClique);
    if (!bruto) return recusar();
    const vendasCache = naFila ? bruto : recortarVendas(bruto, janelaClique);
    const porIdCache = new Map(vendasCache.map((v) => [v.id, v]));
    const pedidosCache = agrupar(vendasCache);
    const porChaveCache = new Map(pedidosCache.map((p) => [p.chave, p]));
    const noRecorteCache = new Set(
      recorteFinanceiro(pedidosCache, snap.estado, snap.busca, agoraClique, orderIdsDevolucao).pedidos.map((p) => p.chave),
    );
    const cacheMudou = [...snap.itens].some(([k, it]) => {
      const p = porChaveCache.get(k);
      if (!p) return true;
      return digitalDoPedido(p, porIdCache) !== it.digital || noRecorteCache.has(k) !== it.noRecorte
        || statusDoPedido(p, agoraClique, orderIdsDevolucao) !== STATUS_DA_ACAO[snap.acao]
        || idsDaAcao(p, porIdCache, snap.acao, agoraClique).ids.join() !== it.ids.join();
    });
    const auxNovo = ([['custos', orgId], ['configuracoes', 'aliquotas', orgId]] as const).some(
      (k, i) => (queryClient.getQueryState(k)?.dataUpdatedAt ?? 0) > snap.auxEm[i],
    );
    if (snapQuebrado(snap) || cacheMudou || auxNovo) return recusar();
    if (alvo.length === 0) return;
    enviando.current = true;
    const vars = {
      ids: alvo.flatMap((it) => it.ids), chaves: alvo.map((it) => it.pedido.chave), periodo: chaveOrigem,
      pedidosIgnorados: snap.ignorados,
    };
    (snap.acao === 'desfazer' ? mutationDesfazer : mutationRegistrar)
      .mutate(vars, { onSettled: () => { enviando.current = false; } });
    setSnap(null);
  }

  // Totais e markup agregado sobre os pedidos FILTRADOS (coerente com o que está visível), contando
  // só faturáveis — igual ao banner de KPIs (ADR-0038).
  const totaisFiltrados = useMemo(() => totaisFinanceiro(pedidosFiltrados), [pedidosFiltrados]);
  // Banner: na fila, o mesmo recorte da tabela (o card de R$ X abre R$ X); por período, o período inteiro.
  const { bruto, liquido, retido } = naFila ? totaisFiltrados : { bruto: r.bruto, liquido: r.liquido, retido: r.descontos };
  const pctRetido = bruto > 0 ? (retido / bruto) * 100 : 0;
  // Somatório do que o operador marcou e está vendo (mesma base da coluna "Líquido").
  const resumoSelecao = resumoSelecaoSaque(marcadasNoFiltro);
  const markupTotal = totaisFiltrados.markup;

  // Relatório = o que está na tela: marcadas do filtro (na ordem da tela); sem marcada no filtro, o recorte inteiro.
  const pedidosExport = marcadasNoFiltro.length > 0 ? marcadasNoFiltro : pedidosOrdenados;
  const filtrosExport = [
    ...(filtroAtivo(estado.filtros.lib)
      ? [`Liberação: ${textoFaceta(estado.filtros.lib, (v) => ROTULO_STATUS_FIN[v as StatusFin] ?? v)}`] : []),
    ...(busca ? [`Busca: ${busca}`] : []),
  ];
  const nCol = FIXAS + colunas.length;

  return (
    <div className="p-4 sm:p-6">
      <Breadcrumbs items={[{ label: 'Financeiro', to: '/financeiro' }, { label: 'Detalhe do líquido' }]} />
      <PageHeader
        title="Detalhe do líquido"
        subtitle={naFila
          ? 'Tudo o que ainda não foi marcado como sacado, de vendas de qualquer data.'
          : `Composição do líquido recebido — ${rotuloPeriodo(periodo)}.`}
        actions={
          <div className="flex items-center gap-2">
            <AoVivo isFetching={isFetching} />
            <BotaoExportar
              disabled={vendasQ.data === undefined}
              temExpansao
              temKpis
              totalLinhas={pedidosExport.length}
              montarReport={(config) =>
                buildFinanceiroDetalheReport({
                  pedidos: pedidosExport,
                  totais: marcadasNoFiltro.length > 0 ? totaisFinanceiro(pedidosExport) : totaisFiltrados,
                  filtros: filtrosExport,
                  periodo: naFila ? null : periodo,
                  config,
                  orderIdsDevolucao,
                  agora,
                })
              }
            />
            <Button variant="outline" size="sm" onClick={() => { avancar(); vendasQ.refetch(); }} disabled={isFetching}>
              <RefreshCw className={cn('mr-1.5 h-4 w-4', isFetching && 'animate-spin')} />
              {isFetching ? 'Atualizando…' : 'Atualizar'}
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link to="/financeiro"><ArrowLeft className="mr-1.5 h-4 w-4" />Voltar</Link>
            </Button>
          </div>
        }
      />

      {error && (
        <div className="mb-4 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-enter">
          Falha ao ler as vendas. Clique em Atualizar para tentar de novo.
        </div>
      )}

      {aliquotasQ.isError && (
        <div role="alert" className="mb-4 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          Falha ao ler as alíquotas de imposto. O imposto não foi calculado: lucro e markup estão sem imposto. Atualize a página.
        </div>
      )}

      {/* Resumo */}
      <div className="mb-5 rounded-lg border bg-[image:var(--brand-gradient-soft)] px-4 py-4 shadow-sm">
        <div className="flex items-baseline justify-between">
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            {naFila ? 'Líquido pendente de saque' : (
              <>Líquido total (você recebe)<KpiInfoButton infoKey="Líquido total (você recebe)" /></>
            )}
          </span>
          <span className="text-2xl font-bold tabular-nums text-success">{fmtBRL(liquido)}</span>
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          de {fmtBRL(bruto)} faturados — {pct(pctRetido)} retido pelo ML · {fmtInt(naFila ? pedidosFiltrados.length : r.pedidos)} venda(s)
        </div>
      </div>

      <AbasViews {...viewsTela.props} />
      <div className="mb-3 mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <FiltroFacetado titulo="Liberação" opcoes={OPCOES_LIB} filtro={estado.filtros.lib}
            contagens={recorte.contagens} onChange={setLib} />
          <Input
            value={textoBusca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar comprador, nº do pedido, produto, código ou valor"
            className="h-7 w-full min-w-0 text-xs sm:w-72"
            aria-label="Buscar pedido"
          />
          {filtrosAtivos && (
            <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs text-muted-foreground"
              onClick={limparFiltros} aria-label="Limpar filtros">
              Limpar <X className="size-3.5" />
            </Button>
          )}
          <ExibicaoColunas registro={REGISTRO_FIN} fixasInicio={['Data', 'Comprador', 'Liberação']} fixasFim={[]}
            exibicao={exibicao} disponivel={() => true} onChange={editarPeloOperador} />
        </div>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
          <span className="text-xs text-muted-foreground">
            {marcadasNoFiltro.length} selecionado(s)
            {marcadasNoFiltro.length > 0 && (
              <> · <span className="font-medium text-emerald-500">{fmtBRL(resumoSelecao.valor)}</span></>
            )}
            {/* Marcada que o filtro escondeu não some calada: só vai se incluída no diálogo. */}
            {foraDoFiltro.length > 0 && (
              <> · <span className="font-medium text-warning">{foraDoFiltro.length} fora do filtro</span></>
            )}
          </span>
          <Button size="sm" variant="outline" onClick={() => abrirConfirmacao('registrar')}
            disabled={marcadasValidas.length === 0 || ocupado}>
            <CheckCircle2 className="mr-1.5 h-4 w-4" />Registrar saque
          </Button>
          {/* Na fila só há venda não sacada: desfazer é no detalhe por período. */}
          {!naFila && (
            <Button size="sm" variant="outline" onClick={() => abrirConfirmacao('desfazer')}
              disabled={marcadasValidas.length === 0 || ocupado}>
              <RotateCcw className="mr-1.5 h-4 w-4" />Desfazer saque
            </Button>
          )}
        </div>
      </div>

      {/* Detalhe por pedido */}
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs text-muted-foreground hover:bg-muted/50">
              <TableHead className="w-12">
                <Checkbox
                  checked={todosVisiveisSelecionados}
                  onCheckedChange={(checked) => selecionarVisiveis(checked === true)}
                  aria-label="Selecionar todos os pedidos do filtro"
                />
              </TableHead>
              <ThSort k="data" label="Data" sort={sortEfetivo} onSort={toggleSort} />
              <ThSort k="comprador" label="Comprador" sort={sortEfetivo} onSort={toggleSort} />
              <ThSort k="liberacao" label="Liberação" sort={sortEfetivo} onSort={toggleSort} />
              {colunas.map((c) => {
                const def = ROTULO_COLUNA[c];
                return def.sort
                  ? <ThSort key={c} k={def.sort} label={def.label} sort={sortEfetivo} onSort={toggleSort} align={def.align} />
                  : <TableHead key={c}>{def.label}</TableHead>;
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {pedidosOrdenados.length === 0 ? (
              <TableRow>
                <TableCell colSpan={nCol} className="py-6 text-center text-sm text-muted-foreground">
                  {vendasQ.data === undefined && !error ? 'Carregando…' : naFila ? 'Nenhuma venda pendente de saque.' : 'Sem vendas no período.'}
                </TableCell>
              </TableRow>
            ) : (
              pedidosPagina.map((p) => (
                <LinhaDetalhe
                  key={p.chave}
                  p={p}
                  colunas={colunas}
                  agora={agora}
                  selecionado={marcas.has(p.chave)}
                  onSelecionar={(checked) => setSelecionado(p, checked)}
                  sacadoPorNome={p.sacado_por ? nomesUsuarios?.get(p.sacado_por) ?? null : null}
                  orderIdsDevolucao={orderIdsDevolucao}
                />
              ))
            )}
          </TableBody>
          {pedidosOrdenados.length > 0 && (
            <TableFooter>
              <TableRow className="border-t font-medium">
                <TableCell colSpan={FIXAS} className="text-sm">Total</TableCell>
                {colunas.map((c) => {
                  if (c === 'bruto') return <TableCell key={c} className="text-right text-sm tabular-nums">{fmtBRL(totaisFiltrados.bruto)}</TableCell>;
                  if (c === 'retido') return <TableCell key={c} className="text-right text-sm tabular-nums text-warning">{fmtBRL(totaisFiltrados.retido)}</TableCell>;
                  if (c === 'liquido') return <TableCell key={c} className="text-right text-sm tabular-nums text-success">{fmtBRL(totaisFiltrados.liquido)}</TableCell>;
                  if (c === 'markup') {
                    return (
                      <TableCell key={c} className={cn(
                        'text-right text-sm tabular-nums',
                        markupTotal == null ? 'text-muted-foreground'
                          : markupTotal >= 0 ? 'text-success' : 'text-destructive',
                      )}>
                        {markupTotal == null ? '—' : fmtMarkup(markupTotal)}
                      </TableCell>
                    );
                  }
                  return <TableCell key={c} />;
                })}
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </div>

      {totalPaginas > 1 && (
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            {fmtInt(pedidosOrdenados.length)} pedido(s) — mostrando {fmtInt(pedidosPagina.length)} nesta página
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs"
              onClick={() => setPagina((n) => Math.max(1, n - 1))} disabled={paginaAtual <= 1}>
              Anterior
            </Button>
            <span className="text-xs tabular-nums text-muted-foreground">
              página {paginaAtual} de {totalPaginas}
            </span>
            <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs"
              onClick={() => setPagina((n) => Math.min(totalPaginas, n + 1))} disabled={paginaAtual >= totalPaginas}>
              Próxima
            </Button>
          </div>
        </div>
      )}

      <Dialog open={snap != null} onOpenChange={(o) => !o && setSnap(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {sv?.acao === 'desfazer' ? 'Desfazer' : 'Registrar'} saque de {fmtInt(alvoVisivel.length)}{' '}
              {alvoVisivel.length === 1 ? 'pedido' : 'pedidos'}?
            </DialogTitle>
            <DialogDescription>
              {sv?.acao === 'desfazer' ? 'Remove' : 'Marca'} {fmtBRL(resumoAlvo.valor)}{' '}
              {sv?.acao === 'desfazer' ? 'do' : 'como já'} sacado. Não movimenta dinheiro no Mercado Livre — é o seu
              controle de conciliação.
            </DialogDescription>
          </DialogHeader>
          {alvoVisivel.length > 0 && (
            <ul aria-label="Pedidos do envio" className="max-h-48 divide-y overflow-y-auto rounded-md border text-xs">
              {alvoVisivel.map((it) => (
                <li key={it.pedido.chave} className="flex items-center justify-between gap-2 px-2 py-1.5">
                  <span className="truncate">
                    <span className="font-mono">#{it.pedido.chave}</span> · {fmtData(it.pedido.data)} · {nomeExibicaoComprador(it.pedido)}
                    {it.pedido.isPack && (
                      <span className="text-muted-foreground"> · vendas {vendasDoEnvio(it).join(', ')}</span>
                    )}
                  </span>
                  <span className="shrink-0 tabular-nums">{fmtBRL(it.pedido.liquido + it.pedido.imposto)}</span>
                </li>
              ))}
            </ul>
          )}
          {parciais > 0 && (
            <p className="text-xs text-warning">
              {parciais} pack(s) parcial(is): só as vendas pendentes vão; o valor mostra o pedido inteiro.
            </p>
          )}
          {(sv?.ignorados ?? 0) > 0 && (
            <p className="text-xs text-muted-foreground">
              {sv!.ignorados} ignorado(s): marcados, mas fora do status desta ação.
            </p>
          )}
          {pendentes.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-medium">Marcados que só vão se você incluir:</p>
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2 text-xs">
                {pendentes.map((it) => (
                  <label key={it.pedido.chave} className="flex items-center gap-2">
                    <Checkbox
                      checked={sv!.incluidas.has(it.pedido.chave)}
                      onCheckedChange={(c) => alternarInclusao(it.pedido.chave, c === true)}
                      aria-label={`Incluir pedido ${it.pedido.chave}, ${nomeExibicaoComprador(it.pedido)}, ${fmtBRL(it.pedido.liquido + it.pedido.imposto)}: ${it.motivo === 'fora' ? 'fora do filtro atual' : 'mudou desde que você marcou'}`}
                    />
                    <span className="truncate">
                      <span className="font-mono">#{it.pedido.chave}</span> · {fmtData(it.pedido.data)} · {nomeExibicaoComprador(it.pedido)} · {fmtBRL(it.pedido.liquido + it.pedido.imposto)}
                    </span>
                    <span className="ml-auto shrink-0 text-warning">
                      {it.motivo === 'fora' ? 'Fora do filtro atual' : 'Mudou desde que você marcou'}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSnap(null)}>Cancelar</Button>
            {/* Fila sendo relida, ou releitura que falhou: não confirma sobre valor velho. */}
            <Button onClick={confirmarSaque} disabled={alvo.length === 0 || ocupado || filaDesatualizada}>
              {sv?.acao === 'desfazer'
                ? <RotateCcw className="mr-1.5 h-4 w-4" />
                : <CheckCircle2 className="mr-1.5 h-4 w-4" />}
              {sv?.acao === 'desfazer' ? 'Confirmar desfazer' : 'Confirmar registro'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <p className="mt-4 text-xs text-muted-foreground">
        Cada linha é um pedido {naFila ? 'pendente de saque' : 'do período'} (carrinho do cliente; packs agrupados, igual ao Faturamento);
        clique para ver os itens com custo, líquido e markup. "Retido" é o que o ML/MP desconta da venda
        (comissão + frete). Em pedidos com vários produtos (mesmo envio), o frete é rateado entre os itens
        por peso. O "líquido" aqui é sempre o dinheiro que efetivamente cai na conta — nunca desconta
        imposto — e bate com o "Líquido total" do banner acima e com o Mercado Pago. O "markup" é a exceção:
        continua líquido do imposto estimado por origem (nacional/importado, ADR-0055), pra refletir a
        margem real do produto: (líquido − imposto − custo) ÷ custo. Pedidos sem custo cadastrado ou de
        produtos fora do PubliAI mostram "—". "Liberação" é a data em que o Mercado Livre libera aquele
        recebimento para saque ("a liberar" = ainda retido; "liberado" = já no saldo; "sacado" = marcado
        manualmente como já sacado pelo usuário). Linhas destacadas em vermelho são pedidos no prejuízo
        (líquido, já descontado o imposto, abaixo do custo). Clique no cabeçalho para ordenar.
      </p>
    </div>
  );
}
