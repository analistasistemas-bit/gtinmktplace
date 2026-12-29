// Linha de produto da tela Estoque. Não existe <table> nesta tela (guarda em Estoque.test.tsx):
// o painel expandido é filho da linha e o min-content de tabela aninhada estourava a largura da
// página. O alinhamento de colunas vem de CSS Grid com tracks FIXOS — grid não dimensiona track
// por conteúdo do jeito que a tabela dimensiona, então GTIN/nome longo não empurra nada.
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, Ban, ChevronRight, ChevronsUpDown, ClipboardCheck, ExternalLink, MoreVertical, PackageMinus, PackagePlus, Plus, Receipt, Tag, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { CanalBadge } from '@/components/canal-badge';
import { FotoCapaFamilia } from '@/components/foto-capa-familia';
import { FotoAmpliavel } from '@/components/foto-ampliavel';
import { MovimentosEstoque } from '@/components/movimentos-estoque';
import {
  VariacaoEstoqueLinha, CabecalhoVariacoes, PillSaldo, type StatusPublicacaoLinha,
} from '@/components/estoque/variacao-estoque-linha';
import {
  skusConfirmadosNoMl, promoverConfirmados, esperaEsgotada, temSkuAguardando,
  type MarcadorSyncMl,
} from '@/lib/estoque-sync-ml';
import { useImageUrl } from '@/hooks/useImageUrl';
import { useStatusPublicados } from '@/hooks/useStatusPublicados';
import { useMarcaOrg } from '@/hooks/useMarcaOrg';
import { useOrgEfetivaId } from '@/hooks/useOrgEfetivaId';
import { useProfile } from '@/hooks/useProfile';
import { DialogEditarMarca } from '@/components/estoque/dialog-editar-marca';
import { DialogForaDeLinha } from '@/components/estoque/dialog-fora-de-linha';
import type { foraDeLinhaDoProduto } from '@/hooks/useReposicao';
import { atualizarMarcaFamilia, fetchMarcaProduto } from '@/lib/marca-produto';
import { urlAnuncioML } from '@/lib/ml-status';
import { cn } from '@/lib/utils';
import { REGISTRO_ESTOQUE, estiloGridProduto, type ColunaEstoque } from '@/lib/estoque-colunas';
import { campoDaOrdem, type CampoOrdemEstoque, type OrdemEstoque } from '@/lib/estoque-url';
import { QK, type DivergenciaEstoque } from '@/lib/queries';
import { diaMesHoraBRT } from '@/components/sku-dossie/formato-dossie';
import {
  fetchVariacoesProduto, itemParaVerAnuncio, mergeProdutoComVariacoes,
  urlFotoMl, type ProdutoComSaldo, type ProdutoEstoqueResumo, type VariacaoComSaldo,
} from '@/lib/produtos-saldo';
import { formatarNomeProduto } from '@/lib/texto';
import { StatusPill } from '@/components/ui/status-pill';
import { ROTULO_URGENCIA, TOM_URGENCIA } from '@/components/reposicao/por-que';
import type { Urgencia } from '../../../supabase/functions/_shared/reposicao/calculo';

/** Acima deste limite a lista de variações no expand usa virtualização. */
export const VARIACOES_VIRTUAL_THRESHOLD = 50;

export const VARIACAO_ROW_ESTIMATE_PX = 56;

function ListaVariacoesEstoque({ variacoes, nomeProduto, precoMl, statusPublicacao, syncMl }: {
  variacoes: VariacaoComSaldo[];
  nomeProduto: string;
  precoMl: (v: VariacaoComSaldo) => number | null;
  statusPublicacao: (codigo: string) => StatusPublicacaoLinha;
  syncMl: (codigo: string) => 'aguardando' | 'ok' | undefined;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: variacoes.length,
    getScrollElement: () => scrollRef.current,
    // Desktop (~2 linhas na célula identidade). Mobile ganha 3ª linha (custo/preço) — measureElement corrige.
    estimateSize: () => VARIACAO_ROW_ESTIMATE_PX,
    overscan: 5,
  });

  return (
    <div
      ref={scrollRef}
      data-testid="variacoes-virtual-scroll"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- região scrollável precisa ser focável (WCAG 2.1.1)
      tabIndex={0}
      role="region"
      aria-label={`Variações de ${nomeProduto}`}
      className="max-h-[min(24rem,50vh)] overflow-y-auto overscroll-contain [scrollbar-gutter:stable]"
    >
      <div
        data-testid="variacoes-virtual-inner"
        className="relative w-full"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((virtualRow) => (
          <div
            key={virtualRow.key}
            data-index={virtualRow.index}
            ref={virtualizer.measureElement}
            className="absolute left-0 top-0 w-full"
            style={{ transform: `translateY(${virtualRow.start}px)` }}
          >
            <VariacaoEstoqueLinha
              variacao={variacoes[virtualRow.index]!}
              precoMl={precoMl(variacoes[virtualRow.index]!)}
              statusPublicacao={statusPublicacao(variacoes[virtualRow.index]!.codigo)}
              syncMl={syncMl(variacoes[virtualRow.index]!.codigo)}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

export interface AlvoEntrada {
  /** Só o botão do topo da página abre a entrada sem produto; do card vem sempre `codigoPai`,
   *  e o diálogo lista as cores dele (produto de uma cor vira uma lista de uma linha). */
  sku?: string;
  codigoPai: string;
}

/**
 * Template compartilhado entre o cabeçalho de colunas e cada linha. Toda track numérica tem
 * largura fixa (é o que mantém os números na mesma coluna em todas as linhas) e a única track
 * elástica é `minmax(0,1fr)` — o `0` é o que permite o `truncate` dos filhos.
 *
 * Ordem no DOM: produto · colunas da Exibição (na ordem do operador, `estiloGridProduto`) · ação.
 * Abaixo de `md` só Saldo é coluna; SKUs, Disponibilidade e Canais ficam `hidden` (um item por track).
 */
// Última track (ação) em 21rem, não mais 19rem: o atalho "ML" (ícone-only, shrink-0) somado ao
// menu "⋮" deixava só ~230px pros 3 botões com texto (Entrada/Ajustar/Fiscal) — truncavam pra
// "Entr…"/"Ajus…" mesmo com espaço de sobra na tela (medido via playwright-cli, harness real).
export const GRID_LINHA_PRODUTO =
  'grid items-center gap-x-2 grid-cols-[var(--grid-sm)] md:gap-x-3 md:grid-cols-[var(--grid-md)]';

const PADRAO = REGISTRO_ESTOQUE.padrao.ordem;

const CELULA_MD = 'hidden md:block';

/** Cabeçalho de colunas da lista — é o que faz a lista ler como planilha de conferência. */
const DIREITA: Partial<Record<ColunaEstoque, boolean>> = { skus: true, saldo: true };

/** Coluna → campo de ordenação. Disponibilidade é a pílula do saldo: não ordena (seria a mesma ordem do Saldo). */
const CAMPO_DA_COLUNA: Record<ColunaEstoque, CampoOrdemEstoque | null> = {
  skus: 'skus', saldo: 'saldo', disponibilidade: null, canais: 'canais',
};

function TituloOrdenavel({ rotulo, campo, ordem, onOrdenar, className }: {
  rotulo: string; campo: CampoOrdemEstoque | null; ordem?: OrdemEstoque;
  onOrdenar?: (c: CampoOrdemEstoque) => void; className?: string;
}) {
  if (!onOrdenar || !ordem || !campo) return <span className={className}>{rotulo}</span>;
  const atual = campoDaOrdem(ordem);
  const ativa = atual?.campo === campo;
  const Icone = !ativa ? ChevronsUpDown : atual.desc ? ArrowDown : ArrowUp;
  return (
    <span className={className}>
      <button type="button" onClick={() => onOrdenar(campo)}
        className={cn('-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 uppercase tracking-wider transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          ativa && 'text-foreground')}>
        {rotulo}
        {/* Leitor de tela: a direção vai no nome do botão (o ícone é decorativo). */}
        {ativa && <span className="sr-only">, ordem {atual.desc ? 'decrescente' : 'crescente'}</span>}
        <Icone aria-hidden className={cn('h-3 w-3 shrink-0', ativa ? 'opacity-100' : 'opacity-50')} />
      </button>
    </span>
  );
}

export function CabecalhoProdutos({ colunas = PADRAO, ordem, onOrdenar }: {
  colunas?: readonly ColunaEstoque[];
  /** Com os dois, cada título vira botão de ordenar (clicar de novo inverte). */
  ordem?: OrdemEstoque;
  onOrdenar?: (c: CampoOrdemEstoque) => void;
}) {
  return (
    <div
      className={cn(
        GRID_LINHA_PRODUTO,
        'px-3 pb-1.5 text-[0.6875rem] font-medium uppercase tracking-wider text-muted-foreground',
      )}
      style={estiloGridProduto(colunas)}
    >
      <TituloOrdenavel rotulo="Produto" campo="nome" ordem={ordem} onOrdenar={onOrdenar} className="pl-7" />
      {colunas.map((c) => (
        <TituloOrdenavel key={c} rotulo={REGISTRO_ESTOQUE.def(c).rotulo} campo={CAMPO_DA_COLUNA[c]} ordem={ordem} onOrdenar={onOrdenar}
          className={cn(REGISTRO_ESTOQUE.def(c).soMd && CELULA_MD, DIREITA[c] && 'text-right')} />
      ))}
      <span aria-hidden />
    </div>
  );
}

function CelulaSaldo({ saldo }: { saldo: number }) {
  return (
    <div className={cn(
      'text-right text-sm font-semibold tabular-nums tracking-tight',
      saldo <= 0 && 'font-normal text-muted-foreground',
    )}>
      {saldo}
    </div>
  );
}

/** Conta SKUs, não anúncios: o mesmo SKU em dois anúncios é um só, com os saldos do ML distintos. */
function resumirDivergencias(casos: DivergenciaEstoque[]) {
  const skus = new Set(casos.map((c) => c.codigo)).size;
  const conferida = casos.map((c) => c.conferidaEm).sort().at(-1)!;
  const conferido = `Conferido em ${diaMesHoraBRT(conferida).replace(', ', ' às ')}`;
  return {
    conferido,
    // Com um SKU só, o selo e os saldos já dizem tudo.
    linhas: skus === 1 ? [] : casos.map((c) => ({
      chave: `${c.itemId}|${c.codigo}`, texto: `${c.codigo} · PubliAI ${c.saldoLocal} · ML ${c.saldoMl}`,
    })),
    selo: skus === 1 ? 'Diferente do ML' : `${skus} SKUs diferentes`,
    saldos: skus === 1
      ? `PubliAI ${casos[0]!.saldoLocal} · ML ${[...new Set(casos.map((c) => c.saldoMl))].join(' e ')}`
      : null,
    titulo: [
      ...casos.map((c) => `${c.codigo}: PubliAI ${c.saldoLocal} · ML ${c.saldoMl} (${c.itemId})`),
      conferido,
    ].join('\n'),
  };
}

export function ProdutoCard({
  produto, canais, onDarEntrada, onAjustar, onExcluir, onAdicionarVariacao, statusUpdate,
  loteRevisaoId, coresSemVinculo, onPreencherFiscal, fiscalPendente, urgencia, foraDeLinha, divergencias, colunas = PADRAO,
}: {
  /** ADR-0219 F2: colunas visíveis na ordem da Exibição (mesma lista do cabeçalho). */
  colunas?: readonly ColunaEstoque[];
  produto: ProdutoEstoqueResumo;
  canais: string[];
  onDarEntrada: (alvo: AlvoEntrada) => void;
  onAjustar?: (produto: ProdutoComSaldo) => void;
  onExcluir?: (produto: ProdutoEstoqueResumo) => void;
  /** ADR-0129 D-7: admin-only — a página só passa esta prop para admin (esconder o botão é
   *  navegação, não fronteira de segurança; o gate real vive na edge). */
  onAdicionarVariacao?: (produto: ProdutoEstoqueResumo) => void;
  /** ADR-0129 D-11: família UPDATE mais recente deste produto (lib estoque-update-status.ts). */
  statusUpdate?: 'atualizando' | 'erro';
  /** Lote da mesma família UPDATE do `statusUpdate` — habilita o botão "Revisar" quando deu erro
   *  (o card não tem como corrigir o anúncio; quem corrige e reenvia é a tela de Revisão). */
  loteRevisaoId?: string;
  /** Cores desta família que ainda não existem no anúncio (lib estoque-update-status.ts). Com
   *  `statusUpdate='erro'`, são elas que ganham a pílula "Erro" na linha — o header diz que a
   *  família falhou, isto diz QUAL cor. */
  coresSemVinculo?: Set<string>;
  /** ADR-0135 D-9: abre o DialogFiscalProduto (T13) para esta família. Só a página passa esta
   *  prop quando a org tem o módulo fiscal — o botão em si só some quando `fiscalPendente` é
   *  false (ou a família não tem `familiaId`, ex.: fixture antigo de teste). */
  onPreencherFiscal?: (produto: ProdutoEstoqueResumo) => void;
  /** Calculado pela página (`produtoFiscalPendente`, depende do regime tributário da org — não
   *  é um campo do resumo). Fix round 1 (I1): deixou de vir embutido no `produto`. */
  fiscalPendente?: boolean;
  /** ADR-0207: urgência de reposição da família. A página só passa com o módulo `reposicao`;
   *  `em_dia`/ausente não mostra selo. */
  urgencia?: Urgencia | null;
  /** Emenda 23–24 do ADR-0207: marcas "fora de linha" do produto. A página só passa com o módulo `reposicao`. */
  foraDeLinha?: ReturnType<typeof foraDeLinhaDoProduto>;
  /** ADR-0234: diferenças abertas com o ML (uma por SKU e anúncio). */
  divergencias?: DivergenciaEstoque[];
}) {
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [editandoMarca, setEditandoMarca] = useState(false);
  const [foraAberto, setForaAberto] = useState(false);
  const painelId = useId();
  const nomePai = formatarNomeProduto(produto.nomePai) || produto.nomePai;
  const { data: capaUrl } = useImageUrl(produto.capaStoragePath);
  const capa = capaUrl ?? urlFotoMl(produto.capaMlPictureId);

  // ADR-0188: "Editar marca" só para admin (a edge recusa o resto) e só em org com marca própria.
  const { isAdmin } = useProfile();
  const { data: marcaOrg } = useMarcaOrg();
  const marcaPropria = !!marcaOrg?.marca_propria;
  const podeEditarMarca = marcaPropria && isAdmin;
  // Estado da marca (família vigente + sync da raiz ML): só para quem tem anúncio ou abriu o diálogo.
  const orgId = useOrgEfetivaId();
  const { data: marcaProduto, isLoading: marcaCarregando, error: marcaErro } = useQuery({
    queryKey: QK.marcaProduto(orgId, produto.codigoPai),
    queryFn: () => fetchMarcaProduto(produto.codigoPai),
    enabled: !!orgId && marcaPropria && (!!produto.mlItemId || editandoMarca),
    staleTime: 30_000,
    refetchInterval: (q) => (q.state.data?.status === 'pendente' ? 10_000 : false),
  });
  const reenviarMarca = useMutation({
    mutationFn: () => atualizarMarcaFamilia(produto.codigoPai, marcaProduto?.marca ?? null),
    onSettled: () => qc.invalidateQueries({ queryKey: QK.marcaProduto(orgId, produto.codigoPai) }),
  });

  const { data: variacoes, isLoading: variacoesLoading } = useQuery({
    queryKey: QK.variacoesEstoque(produto.codigoPai),
    queryFn: () => fetchVariacoesProduto(produto.codigoPai),
    enabled: aberto,
    staleTime: 30_000,
  });

  const itemVerAnuncio = itemParaVerAnuncio(produto.mlItemId, variacoes);
  // Variações só carregam com o card aberto: lê ao passar o mouse para o link já sair certo.
  const prefetchVariacoes = () => {
    void qc.prefetchQuery({
      queryKey: QK.variacoesEstoque(produto.codigoPai),
      queryFn: () => fetchVariacoesProduto(produto.codigoPai),
      staleTime: 30_000,
    });
  };

  // Pedido do Diego (2026-08-21): badge por linha (Publicado/Erro/Publicando) nas variações da
  // última submissão de "Adicionar variação". `queryFn` nunca roda de verdade — o marcador só
  // chega via `qc.setQueryData` no dialog; `staleTime: Infinity` evita que o useQuery dispare a
  // queryFn (que apagaria o marcador com `[]`) toda vez que o card reabre.
  const { data: recemAdicionadas } = useQuery({
    queryKey: QK.variacoesRecemAdicionadas(produto.codigoPai),
    queryFn: (): string[] => [],
    staleTime: Infinity,
  });
  const recemAdicionadasSet = useMemo(() => new Set(recemAdicionadas ?? []), [recemAdicionadas]);
  // A pílula da linha tem duas fontes: o marcador em memória do diálogo (cobre 'Publicando…'/
  // 'Publicado' logo após enviar, some no F5) e — para erro — a cor que de fato não entrou no
  // anúncio, que é dado persistido e sobrevive a recarregar a página.
  const statusPublicacao = (codigo: string): StatusPublicacaoLinha => {
    if (statusUpdate === 'erro' && coresSemVinculo?.has(codigo)) return 'erro';
    return recemAdicionadasSet.has(codigo) ? (statusUpdate ?? 'publicado') : undefined;
  };

  // Badge "atualizando no ML…" (pedido do Diego 03/09/2026): SKUs da última entrada de estoque
  // deste produto, marcados pelo DialogEntrada. Marcador de sessão, como o de cores novas.
  const { data: marcadorSync } = useQuery<MarcadorSyncMl | null>({
    queryKey: QK.skusAguardandoMl(produto.codigoPai),
    // null (não undefined): o React Query v5 rejeita undefined no queryFn e ignora setQueryData(key, undefined).
    queryFn: (): MarcadorSyncMl | null => null,
    staleTime: Infinity,
    // Card fora da lista (filtro/busca) fica sem observer: o gcTime padrão (5 min) descartaria o
    // marcador antes do teto de espera. Quem limpa é o próprio card (teto / "✓ no ML").
    gcTime: Infinity,
  });
  const aguardandoMl = temSkuAguardando(marcadorSync);

  // Preço vivo do canal, só com o card aberto (a chamada varre todos os anúncios da org). A
  // lista NUNCA espera por ele: enquanto não chega, cada linha mostra o preço local.
  // Com push em voo o status vira poll: é a leitura do canal que confirma a badge — "enfileirou"
  // não prova nada (`sincronizar-estoque` devolve 200 até em falha definitiva).
  const { data: statusPublicados } = useStatusPublicados({
    enabled: aberto || aguardandoMl,
    refetchInterval: aguardandoMl ? 15_000 : false,
  });
  const precoMlPorItem = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const i of statusPublicados?.itens ?? []) {
      if (i.preco != null) mapa.set(i.ml_item_id, i.preco);
    }
    return mapa;
  }, [statusPublicados]);
  const precoMl = (v: VariacaoComSaldo) =>
    (v.mlItemId ? precoMlPorItem.get(v.mlItemId) ?? null : null);

  // Confirmação da badge: o saldo do app bateu com o que o canal devolve. Item sem estoque lido
  // (canal sem credencial, leitura falha) NUNCA confirma — dizer "✓ no ML" sem ter lido o ML
  // seria pior que não dizer nada. Passado o teto de espera o marcador é descartado inteiro:
  // em anúncio Legacy o ML devolve a soma do item, e uma divergência antiga em outra cor faria
  // a conta nunca fechar, deixando a badge acesa mentindo que ainda está atualizando.
  const estoquePorItem = useMemo(() => {
    const mapa = new Map<string, number | null>();
    for (const i of statusPublicados?.itens ?? []) mapa.set(i.ml_item_id, i.estoque);
    return mapa;
  }, [statusPublicados]);

  useEffect(() => {
    if (!marcadorSync) return;
    if (esperaEsgotada(marcadorSync)) {
      qc.setQueryData(QK.skusAguardandoMl(produto.codigoPai), null);
      return;
    }
    const aguardando = Object.entries(marcadorSync.porSku)
      .filter(([, e]) => e === 'aguardando').map(([sku]) => sku);
    if (aguardando.length === 0) return;
    const confirmados = skusConfirmadosNoMl(
      aguardando,
      (variacoes ?? []).map((v) => ({ codigo: v.codigo, estoque: v.estoque, mlItemId: v.mlItemId })),
      estoquePorItem,
    );
    const proximo = promoverConfirmados(marcadorSync, confirmados);
    if (proximo !== marcadorSync) qc.setQueryData(QK.skusAguardandoMl(produto.codigoPai), proximo);
  }, [marcadorSync, variacoes, estoquePorItem, qc, produto.codigoPai]);

  // "✓ no ML" é confirmação, não estado: some sozinho depois de alguns segundos.
  useEffect(() => {
    if (!marcadorSync || temSkuAguardando(marcadorSync)) return;
    const t = setTimeout(() => qc.setQueryData(QK.skusAguardandoMl(produto.codigoPai), null), 8_000);
    return () => clearTimeout(t);
  }, [marcadorSync, qc, produto.codigoPai]);

  const syncMl = (codigo: string) => marcadorSync?.porSku[codigo];

  // ADR-0151 D-13/D-10: kit vinculado só existe pra produto de UMA variação, então uma linha
  // já carrega o array completo — não precisa unir entre variações. Busca pela linha que tem
  // kits em vez de assumir a primeira: `disponivel` é calculado por variação na RPC, e a
  // lista vem ordenada por cor (não por código), então posição aqui não significa nada.
  const kits = variacoes?.find((v) => v.kits.length > 0)?.kits ?? [];

  const alvo: AlvoEntrada = { codigoPai: produto.codigoPai };

  async function handleAjustar() {
    if (!onAjustar) return;
    const vars = variacoes ?? await fetchVariacoesProduto(produto.codigoPai);
    onAjustar(mergeProdutoComVariacoes(produto, vars));
  }

  const coresFora = foraDeLinha?.cores.filter((c) => c.marcaId).length ?? 0;
  const rotuloFora = foraDeLinha?.familiaId ? 'Fora de linha' : coresFora ? `${coresFora} ${coresFora === 1 ? 'cor fora de linha' : 'cores fora de linha'}` : null;

  const diferenca = divergencias?.length ? resumirDivergencias(divergencias) : null;

  const seloUrgencia = (onde: string) => urgencia && urgencia !== 'em_dia' && (
    <Link
      to={`/reposicao?produto=${encodeURIComponent(produto.codigoPai)}`}
      aria-label={`${ROTULO_URGENCIA[urgencia]}: ver reposição de ${nomePai}`}
      className={cn('min-h-11 shrink-0 items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0', onde)}
    >
      <StatusPill tone={TOM_URGENCIA[urgencia]} className="transition-opacity hover:opacity-80">{ROTULO_URGENCIA[urgencia]}</StatusPill>
    </Link>
  );

  // ADR-0219 F2: só a célula pedida (switch, não um objeto com as 4 a cada coluna).
  const celula = (c: ColunaEstoque) => {
    switch (c) {
      case 'skus': return (
        <div className={cn(CELULA_MD, 'text-right text-sm tabular-nums text-muted-foreground')}>
          {produto.qtdSkus}
        </div>
          );
      case 'saldo': return <CelulaSaldo saldo={produto.saldoTotal} />;
      case 'disponibilidade': return (
        <div className={CELULA_MD}>
          <PillSaldo saldo={produto.saldoTotal} />
        </div>
          );
      case 'canais': return (
        <div className={cn(CELULA_MD, 'min-w-0')}>
          {canais.length > 0 && (
            <div className="flex min-w-0 items-center gap-1">
              <CanalBadge canal={canais[0]} className="min-w-0 max-w-full overflow-hidden" />
              {canais.length > 1 && (
                <span className="shrink-0 text-xs text-muted-foreground">+{canais.length - 1}</span>
              )}
            </div>
          )}
        </div>
          );
    }
  };

  return (
    <div className={cn(
      'rounded-lg border bg-card transition-colors hover:bg-muted/40',
      aberto && 'bg-muted/40 ring-1 ring-primary/25',
    )}>
      <div className={cn(GRID_LINHA_PRODUTO, 'px-3 py-2')} style={estiloGridProduto(colunas)}>
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
          {/* Fora do botão do card: o gatilho de ampliar também é <button>, e botão dentro de botão é HTML inválido. */}
          <FotoAmpliavel
            temFoto={!!produto.capaStoragePath || !!produto.capaMlPictureId}
            urlGrande={capaUrl ?? urlFotoMl(produto.capaMlPictureId, 'O')}
            urlReserva={capa}
            nome={nomePai}
          >
            <FotoCapaFamilia capaUrl={capa} tamanho="small" />
          </FotoAmpliavel>
          <button
            type="button"
            aria-expanded={aberto}
            aria-controls={painelId}
            onClick={() => setAberto((v) => !v)}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-md py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRight className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', aberto && 'rotate-90')} />
            <div className="min-w-0">
              <div className="truncate text-sm font-medium leading-tight">{nomePai}</div>
              <div className="truncate font-mono text-xs leading-tight text-muted-foreground">{produto.codigoPai}</div>
              {/* Linha própria: ao lado da pílula de urgência o selo fazia o nome truncar. */}
              {rotuloFora && <div className="pt-0.5"><StatusPill tone="neutral">{rotuloFora}</StatusPill></div>}
              {/* ADR-0129 D-11: sinaliza o lote de "Adicionar variação" desta tela mesmo antes de
                  expandir o card — pareado com o sino de notificação no fim do processamento. */}
              {statusUpdate && (
                <div className={cn(
                  'truncate text-xs leading-tight',
                  statusUpdate === 'atualizando' ? 'text-amber-600 dark:text-amber-500' : 'text-destructive',
                )}>
                  {statusUpdate === 'atualizando' ? 'Atualizando…' : 'Erro na última atualização'}
                </div>
              )}
              {marcaProduto?.status === 'pendente' && (
                <div className="truncate text-xs leading-tight text-amber-600 dark:text-amber-500">
                  Enviando marca ao Mercado Livre…
                </div>
              )}
              {marcaProduto?.status === 'erro' && (
                <div className="truncate text-xs leading-tight text-destructive" title={marcaProduto.erro ?? undefined}>
                  Marca não enviada: {marcaProduto.erro ?? 'erro desconhecido'}
                </div>
              )}
            </div>
          </button>
          {podeEditarMarca && marcaProduto?.status === 'erro' && (
            <Button
              variant="outline" size="sm" className="h-7 shrink-0 px-2"
              aria-label={`Reenviar marca de ${nomePai}`}
              disabled={reenviarMarca.isPending}
              onClick={() => reenviarMarca.mutate()}
            >
              Reenviar
            </Button>
          )}
          {seloUrgencia('hidden sm:flex')}
          {statusUpdate === 'erro' && loteRevisaoId && (
            <Button asChild variant="outline" size="sm" className="h-7 shrink-0 px-2">
              <Link to={`/revisao/${loteRevisaoId}`} aria-label={`Revisar atualização de ${nomePai}`}>
                <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />
                {/* Mesmo padrão de Entrada/Ajustar: abaixo de md a coluna do produto não comporta
                    rótulo + nome, e o nome é o que identifica a linha. */}
                <span className="hidden md:inline">Revisar</span>
              </Link>
            </Button>
          )}
          </div>
          {/* Fora da coluna do nome: a 390 px ela tem ~100 px e o selo quebrava dentro da pílula. */}
          {diferenca && (
            <div className="flex flex-wrap items-center gap-x-2 pt-0.5 sm:ml-[4.75rem]" title={diferenca.titulo}>
              <StatusPill tone="warning" className="whitespace-nowrap">{diferenca.selo}</StatusPill>
              {diferenca.saldos && <span className="text-xs tabular-nums text-muted-foreground">{diferenca.saldos}</span>}
            </div>
          )}
          {/* Celular: o selo desce para baixo do nome, senão espreme o nome até sobrar uma letra. ml-[4.75rem] = foto small
              (2,5rem) + gap 0,5rem + seta (1rem) + gap 0,75rem: alinha com o texto do nome. */}
          {seloUrgencia('ml-[4.75rem] flex w-fit sm:hidden')}
        </div>

        {colunas.map((c) => <Fragment key={c}>{celula(c)}</Fragment>)}

        <div className="flex min-w-0 gap-1.5">
          <Button
            variant="outline"
            size="sm"
            className="h-9 min-w-0 flex-1 px-2 md:h-7"
            aria-label={`Dar entrada em ${nomePai}`}
            onClick={() => onDarEntrada(alvo)}
          >
            <PackagePlus className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden truncate md:inline">Entrada</span>
          </Button>
          {onAjustar && (
            <Button
              variant="outline"
              size="sm"
              className="h-9 min-w-0 flex-1 px-2 md:h-7"
              aria-label={`Ajustar estoque de ${nomePai}`}
              onClick={() => void handleAjustar()}
            >
              <PackageMinus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden truncate md:inline">Ajustar</span>
            </Button>
          )}
          {onPreencherFiscal && fiscalPendente && produto.familiaId && (
            <Button
              variant="outline"
              size="sm"
              className="h-9 min-w-0 flex-1 px-2 md:h-7"
              aria-label={`Preencher fiscal de ${nomePai}`}
              onClick={() => onPreencherFiscal(produto)}
            >
              <Receipt className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden truncate md:inline">Fiscal</span>
            </Button>
          )}
          {itemVerAnuncio && (
            // Ícone só (sem rótulo "ML"): mesmo com o track de ação alargado pra 21rem (comentário
            // em GRID_LINHA_PRODUTO acima), um 5º botão com texto force-trunca Entrada/Ajustar/
            // Fiscal pra "E…"/"Aj…"/"Fi…" (medido via playwright-cli no harness real). Shrink-0
            // tira este botão da divisão flex-1, então os demais mantêm o rótulo por inteiro.
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-9 w-9 shrink-0 px-0 md:h-7 md:w-7"
            >
              <a
                href={urlAnuncioML(itemVerAnuncio)}
                onPointerEnter={prefetchVariacoes}
                onFocus={prefetchVariacoes}
                target="_blank"
                rel="noreferrer"
                aria-label={`Ver ${nomePai} no Mercado Livre`}
                title="Ver anúncio no Mercado Livre"
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            </Button>
          )}
          {(onExcluir || onAdicionarVariacao || podeEditarMarca || foraDeLinha) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="hidden shrink-0 px-0 md:flex md:h-7 md:w-7"
                  aria-label={`Mais ações para ${nomePai}`}
                >
                  <MoreVertical className="h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {podeEditarMarca && (
                  <DropdownMenuItem onSelect={() => setEditandoMarca(true)}>
                    <Tag className="mr-2 h-3.5 w-3.5" />
                    Editar marca
                  </DropdownMenuItem>
                )}
                {foraDeLinha && (
                  <DropdownMenuItem onSelect={() => setForaAberto(true)}>
                    <Ban className="mr-2 h-3.5 w-3.5" />
                    Fora de linha…
                  </DropdownMenuItem>
                )}
                {onAdicionarVariacao && (
                  <>
                    <DropdownMenuItem
                      disabled={produto.mlItemId == null}
                      onSelect={() => onAdicionarVariacao(produto)}
                    >
                      <Plus className="mr-2 h-3.5 w-3.5" />
                      Adicionar variação
                    </DropdownMenuItem>
                    {produto.mlItemId == null && (
                      <p className="px-2 pb-1.5 pt-0.5 text-xs text-muted-foreground">
                        Disponível após publicar no ML.
                      </p>
                    )}
                  </>
                )}
                {onExcluir && (
                  <>
                    <DropdownMenuItem
                      disabled={produto.mlItemId != null}
                      onSelect={() => onExcluir(produto)}
                      className="text-destructive focus:text-destructive"
                    >
                      <Trash2 className="mr-2 h-3.5 w-3.5" />
                      Excluir produto
                    </DropdownMenuItem>
                    {produto.mlItemId != null && (
                      <p className="px-2 pb-1.5 pt-0.5 text-xs text-muted-foreground">
                        Publicado — remova pela tela Publicados primeiro.
                      </p>
                    )}
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {foraDeLinha && foraAberto && (
        <DialogForaDeLinha open onOpenChange={setForaAberto} codigoPai={produto.codigoPai} nome={nomePai} info={foraDeLinha} />
      )}

      {podeEditarMarca && (
        <DialogEditarMarca
          open={editandoMarca}
          onOpenChange={setEditandoMarca}
          codigoPai={produto.codigoPai}
          nomePai={nomePai}
          marcaAtual={marcaProduto?.marca ?? null}
          marcaOrg={marcaOrg?.marca_padrao ?? ''}
          carregando={marcaCarregando}
          erroLeitura={marcaErro ? 'Não foi possível ler a marca atual do produto.' : null}
        />
      )}

      {aberto && (
        <div id={painelId} className="border-t px-3 py-3">
          {diferenca && (
            <div className="mb-2 text-xs tabular-nums text-muted-foreground">
              {diferenca.linhas.map((l) => <div key={l.chave}>{l.texto}</div>)}
              <div>{diferenca.conferido}</div>
            </div>
          )}
          <Tabs defaultValue="variacoes">
            <TabsList>
              <TabsTrigger value="variacoes">Variações ({produto.qtdSkus})</TabsTrigger>
              <TabsTrigger value="movimentos">Movimentos</TabsTrigger>
            </TabsList>
            <TabsContent value="variacoes">
              {/* O ⋯ da linha é só de md para cima; no celular o item "Fora de linha" mora aqui (só com o módulo). */}
              {foraDeLinha && (
                <Button variant="outline" className="mb-2 h-11 md:hidden" onClick={() => setForaAberto(true)}>
                  <Ban className="mr-2 h-3.5 w-3.5" />
                  Fora de linha…
                </Button>
              )}
              <div className="overflow-hidden rounded-lg border bg-background">
                <CabecalhoVariacoes />
                {variacoesLoading ? (
                  <div className="space-y-2 p-3">
                    {[0, 1].map((i) => <Skeleton key={i} className="h-10 w-full" />)}
                  </div>
                ) : (() => {
                  const lista = variacoes ?? [];
                  if (lista.length <= VARIACOES_VIRTUAL_THRESHOLD) {
                    return (
                      <div className="[&>*:last-child]:border-b-0">
                        {lista.map((v) => (
                          <VariacaoEstoqueLinha
                            key={v.codigo}
                            variacao={v}
                            precoMl={precoMl(v)}
                            statusPublicacao={statusPublicacao(v.codigo)}
                            syncMl={syncMl(v.codigo)}
                          />
                        ))}
                      </div>
                    );
                  }
                  return (
                    <ListaVariacoesEstoque
                      variacoes={lista}
                      nomeProduto={nomePai}
                      precoMl={precoMl}
                      statusPublicacao={statusPublicacao}
                      syncMl={syncMl}
                    />
                  );
                })()}
              </div>
              {kits.length > 0 && (
                <div className="mt-3 rounded-lg border bg-muted/30 p-3">
                  <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Kits vinculados
                  </div>
                  <ul className="mt-1.5 space-y-1 text-sm">
                    {kits.map((k) => (
                      <li key={k.codigoPai}>
                        🧩 Kit de {k.multiplicador} — {k.disponivel} {k.disponivel === 1 ? 'disponível' : 'disponíveis'}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Calculado a partir do saldo deste produto. Os kits não têm estoque próprio.
                  </p>
                </div>
              )}
            </TabsContent>
            <TabsContent value="movimentos">
              <MovimentosEstoque
                codigoPai={produto.codigoPai}
                ativo={aberto}
                variacoes={(variacoes ?? []).map((v) => ({ codigo: v.codigo, cor: v.cor, nome: v.nome, tamanho: v.tamanho }))}
              />
            </TabsContent>
          </Tabs>
        </div>
      )}
    </div>
  );
}
