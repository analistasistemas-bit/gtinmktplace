import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { RefreshCw, ExternalLink, Trash2, Pause, Play, PackageOpen, PackagePlus, ArrowUp, ArrowDown, ChevronsUpDown, Wallet, ChevronRight, AlertTriangle, RotateCcw, XCircle, Boxes, Package, Split, Loader2, Layers, Settings2, MoreHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { CarregandoMarca } from '@/components/ui/carregando-marca';
import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';
import { fmtBRL } from '@/lib/formato';
import { formatarNomeProduto } from '@/lib/texto';
import { contarFaceta, filtrarPublicados, filtroAtivo, filtroKitEfetivo, STATUS_PROBLEMA, indiceKitsDaTela, ordenarPublicados, rotuloTipo, fiscalPendente, agregarStatusUP, alvosStatus, resumirVariacoesPorCor, vendasDoAnuncio, kitsVirtuaisDoProduto, componentesDoKitVirtual, dadosDoComponente, kitsVinculadosDaBase, kitsVariacaoDaBase, PALAVRA_ESTADO_KIT, type DadosAoVivo } from '@/lib/publicados';
import { urlAnuncioML } from '@/lib/ml-status';
import { PopoverKitVirtual, type LinhaPopoverKit } from '@/components/kit-virtual/popover-kit-virtual';
import { CanalTabs } from '@/components/canal-tabs';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ListaOperacoes } from '@/components/operacoes/lista-operacoes';
import { ListaPendentesGaleria } from '@/components/galeria/lista-pendentes';
import { useGaleriaPendentes } from '@/hooks/useGaleriaPendentes';
import { CanalBadge } from '@/components/canal-badge';
import { ThumbAmpliavel } from '@/components/faturamento/pilha-thumbs';
import { BadgesKit } from '@/components/badge-kit';
import { useKitsVinculadosOrg } from '@/hooks/useKitsVinculadosOrg';
import type { EstadoKit, FiltroAtacado, FiltroKit, MarcaKit } from '@/lib/publicados';
import { MovimentosEstoque } from '@/components/movimentos-estoque';
import { CatalogoEmRisco } from '@/components/catalogo-em-risco';
import { agruparCatalogoRisco, filtrarCatalogForewarning } from '@/lib/catalogo-risco';
import { useCatalogoEmRisco } from '@/hooks/useCatalogoEmRisco';
import { useCanalAtivo } from '@/hooks/useCanalAtivo';
import { traduzirMotivoModeracao } from '@/lib/moderacao';
import type { PublicadoItem, StatusPublicado, FiltroPublicados, FiltroValores, ColunaOrdenavel, OrdenacaoPublicados } from '@/lib/publicados';
import { MES_ATUAL, resolverJanela, type Periodo } from '@/lib/metricas';
import { DashboardPublicados } from '@/components/dashboard-publicados';
import { PainelAnalise } from '@/components/painel-analise';
import { fetchFamiliaComCustoRecente } from '@/lib/queries';
import type { Familia } from '@/lib/tipos-dominio';
import type { BaseParaKit } from '@/lib/kit';
import { DialogCriarKit } from '@/components/kit/dialog-criar-kit';
import { useKitsDoProduto } from '@/hooks/useKitsDoProduto';
import { resumoViabilidade, type ResumoViabilidade } from '@/lib/analise-viabilidade';
import { BotaoExportar } from '@/components/export/botao-exportar';
import { buildPublicadosReport } from '@/lib/export/adapters';
import type { ExportConfig, ReportData } from '@/lib/export';
import { useSessionState } from '@/hooks/useSessionState';
import { useFamilia } from '@/hooks/useFamilia';
import { usePublicados } from '@/hooks/usePublicados';
import { useModulosHabilitados } from '@/hooks/useModulosHabilitados';
import { DialogFiscalProduto } from '@/components/estoque/dialog-fiscal-produto';
import { useStatusPublicados } from '@/hooks/useStatusPublicados';
import { useResumoVendas } from '@/hooks/useResumoVendas';
import { usePrepararRepublicacao, useRemoverPublicado } from '@/hooks/useRemoverPublicado';
import { usePausarReativarPublicado } from '@/hooks/usePausarReativarPublicado';
import { useMigrarPrecoPorVariacao } from '@/hooks/useMigrarPrecoPorVariacao';
import { useRetentarCatalogo } from '@/hooks/useRetentarCatalogo';
import { useEncerrarKitVirtual } from '@/hooks/useEncerrarKitVirtual';
import {
  carregarKitVirtualParaRefazer, prefillAposEncerrarKitVirtual, type KitVirtualParaRefazer,
} from '@/lib/kit-virtual';
import { useSupportStore } from '@/stores/support-store';
import { useFocoKitStore } from '@/stores/foco-kit-store';
import { AuraTransferencia, EtapaTransferencia } from '@/components/kit-variacao/transferencia-andamento';
import { DialogCriarKitVirtual } from '@/components/kit-virtual/DialogCriarKitVirtual';
import { DialogCriarKitVariacao } from '@/components/kit-variacao/dialog-criar-kit-variacao';
import { DialogGerenciarKit } from '@/components/kit-variacao/dialog-gerenciar-kit';
import { BotaoGaleria } from '@/components/galeria/botao-galeria';
import { restaurarRolagem } from '@/lib/galeria/retorno';
import { useKitsVariacao } from '@/hooks/useKitsVariacao';
import { fetchBaseCanonicaId, type KitVariacaoResumo, type LinkCombinacaoKit } from '@/lib/kit-variacao-edge';
import { AnunciosOrfaos } from '@/components/anuncios-orfaos';
import { paginar } from '@/lib/paginacao';
import { paramsParaEstado, estadoParaParams, type EstadoPublicados } from '@/lib/publicados-url';
import { FiltroFacetado } from '@/components/filtro-facetado';
import { ExibicaoColunas } from '@/components/exibicao-colunas';
import { AbasViews } from '@/components/abas-views';
import { useMutacoesViews, usePublicadosViews } from '@/hooks/usePublicadosViews';
import {
  chaveConfig, CONFIG_PADRAO, configDoEstado, nomeDeCopia, paramsComView, semEstadoDeView, type ConfigView,
} from '@/lib/publicados-views';
import { colunasVisiveis, defColuna, normalizarExibicao, type ColunaId, type Exibicao } from '@/lib/publicados-colunas';
import { Pagination } from '@/components/ui/pagination';
import { motivoNaoSelecionavel, separarSelecao, type AcaoStatus } from '@/lib/operacoes';
import { useAcompanharOperacao, usePodeExecutarOperacao } from '@/hooks/useOperacoes';
import { BarraSelecaoPublicados } from '@/components/operacoes/barra-selecao-publicados';
import { PreviewStatus } from '@/components/operacoes/preview-status';
import { DialogReajuste } from '@/components/operacoes/dialog-reajuste';
import { BotaoPedidosAgentes } from '@/components/operacoes/pedidos-agente';
import { PreviewReajuste } from '@/components/operacoes/preview-reajuste';
import { DialogAtacado } from '@/components/operacoes/dialog-atacado';
import { SeloAtacadoBadge } from '@/components/selo-atacado';
import { planejarAtacado } from '@/lib/atacado-publicados';
import type { PedidoPreviewReajuste } from '@/hooks/useOperacoes';

// ============================================================================
// Badge de status
// ============================================================================

const STATUS_LABEL: Record<StatusPublicado, string> = {
  ativo: 'Ativo',
  pausado: 'Pausado',
  encerrado: 'Encerrado',
  moderado: 'Moderado',
  inativo: 'Inativo',
  indisponivel: 'Indisponível',
};

const STATUS_TONE: Record<StatusPublicado, StatusTone> = {
  ativo: 'success',
  pausado: 'neutral',
  encerrado: 'neutral',
  moderado: 'warning',
  inativo: 'danger',
  indisponivel: 'neutral',
};

// Alvo de "Ver na lista" (popover do Kit Virtual): mesmo idioma do destaque de "Kits com variação".
const CLASSE_DESTAQUE = 'bg-primary/25! ring-[3px] ring-inset ring-primary'; // ! vence o hover:bg-muted da linha

/** Linha de apoio do popover do Kit Virtual: MLB · Clássico · R$ · estoque (o que houver). */
function detalheKitVirtual(mlb: string | null, d: DadosAoVivo | null): string[] {
  return [
    mlb,
    d?.listingType ? (d.listingType === 'premium' ? 'Premium' : 'Clássico') : null,
    d?.precoAtual != null ? fmtBRL(d.precoAtual) : null,
    d?.estoque != null ? `${d.estoque} em estoque` : null,
  ].filter((s): s is string => !!s);
}

/** No popover, "Ativo" é o normal e fica quieto; os outros status aparecem. */
function statusForaDoNormal(status: StatusPublicado | undefined): ReactNode {
  return status && status !== 'ativo' ? <StatusPill tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</StatusPill> : undefined;
}

function BadgeStatus({ status, motivo }: { status: StatusPublicado; motivo?: string | null }) {
  return (
    <span className="flex flex-col gap-0.5">
      <StatusPill tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</StatusPill>
      {status === 'moderado' && motivo && (
        <span className="text-xs text-warning">{traduzirMotivoModeracao(motivo)}</span>
      )}
    </span>
  );
}

// Pill de prontidão fiscal compartilhada pelo produto (BadgeFiscal) e pelo Kit Virtual (A8).
// `causa` (M3) explica a pendência no hover — antes o operador só via "Pendente".
function PillFiscal({ canInvoice, causa }: { canInvoice: boolean | null | undefined; causa?: string | null }) {
  if (canInvoice === true) return <StatusPill tone="success">OK</StatusPill>;
  if (fiscalPendente({ canInvoice })) return <StatusPill tone="danger" title={causa ?? undefined}>Pendente</StatusPill>;
  return <StatusPill tone="neutral" title="Prontidão ainda não verificada pelo ML.">Fiscal —</StatusPill>;
}

// Prontidão de emissão do ML (ADR-0135 D-10). Anúncio externo/migrado sem família (D-10:
// "nunca some em silêncio") não tem de onde herdar cadastro fiscal — pill neutra explícita.
function BadgeFiscal({ familiaId, canInvoice, causa, onPreencher }: {
  familiaId: string;
  canInvoice: boolean | null | undefined;
  causa?: string | null;
  onPreencher: () => void;
}) {
  if (!familiaId) {
    return <StatusPill tone="neutral">Sem cadastro fiscal — vincular a produto</StatusPill>;
  }
  if (fiscalPendente({ canInvoice })) {
    return (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onPreencher(); }}
        className="text-left"
        title={causa
          ? `O ML não consegue emitir a nota deste anúncio: ${causa}`
          : 'O ML ainda não consegue emitir a nota deste anúncio — complete o cadastro fiscal.'}
      >
        <StatusPill tone="danger">Pendente</StatusPill>
      </button>
    );
  }
  return <PillFiscal canInvoice={canInvoice} />;
}

// ============================================================================
// Helpers
// ============================================================================

function fmtData(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('pt-BR');
}

// ADR-0151: adapta a família (só usada quando o operador abre "Criar kit") para o formato de
// pré-preenchimento do preview. Kit vinculado só existe para produto de UMA variação (D-10).
function baseParaKit(f: Familia, precoAtual: number): BaseParaKit {
  const v = f.variacoes[0];
  return {
    codigoPai: f.codigoPai,
    titulo: f.titulo,
    descricao: f.descricao,
    // `v.preco` é o mínimo LÍQUIDO (linha-variacao-form.tsx:55) — o preço de venda real é o
    // publicado no anúncio (o mesmo número da coluna "Preço atual"/"Preço publicado" na tela).
    preco: precoAtual > 0 ? precoAtual : (v?.precoPublicacao ?? v?.preco ?? 0),
    precoMinimo: v?.preco ?? null,
    custo: v?.custo ?? null,
    pesoGramas: v?.pesoGramas ?? null,
    alturaCm: v?.alturaCm ?? null,
    larguraCm: v?.larguraCm ?? null,
    comprimentoCm: v?.comprimentoCm ?? null,
    // A edge grava este path tanto em `familias.capa_storage_path` quanto em
    // `variacoes.imagem_path` do kit — a capa da família é a fonte certa (o publish sobe
    // dali); a foto da variação é só o fallback quando a família não tem capa própria.
    fotoPath: f.capaStoragePath ?? v?.fotoPath ?? null,
    estoque: v?.estoque ?? null,
    categoriaMlId: f.categoriaMlId,
    categoriaNome: f.categoriaNome,
    origem: f.origem ?? null,
  };
}

/** Lista, sob o card do produto-base, os kits vinculados já criados (ADR-0151).
 *  Polla enquanto expandido para o operador acompanhar o CREATE assíncrono no ML. */
function KitsVinculados({ codigoPai, ativo }: { codigoPai: string; ativo: boolean }) {
  const { data: kits } = useKitsDoProduto(codigoPai, ativo, true);
  if (!kits || kits.length === 0) return null;
  return (
    <div className="rounded-md border bg-background px-3 py-2 text-xs">
      <span className="font-medium">Kits vinculados:</span>{' '}
      {kits.map((k) => {
        if (k.mlPermalink) {
          return (
            <a key={k.familiaId} href={k.mlPermalink} target="_blank" rel="noreferrer" className="mr-2 underline">
              Kit {k.multiplicador}
            </a>
          );
        }
        if (k.status === 'erro') {
          return (
            <span key={k.familiaId} className="mr-2 inline-flex items-center gap-1 text-destructive">
              <AlertTriangle className="h-3 w-3 shrink-0" />Kit {k.multiplicador} (falhou{k.erroMensagem ? `: ${k.erroMensagem}` : ''})
            </span>
          );
        }
        if (k.status === 'publicando') {
          return (
            <span key={k.familiaId} className="mr-2 inline-flex items-center gap-1 text-info">
              <Loader2 className="h-3 w-3 shrink-0 animate-spin" />Kit {k.multiplicador} (processando…)
            </span>
          );
        }
        // 'pronto' sem ml_item_id é repouso, não trânsito (D-2 em KitVinculado.mlItemId,
        // queries.ts): aguardando a base publicar ou aguardando reenvio manual após falha.
        return (
          <span key={k.familiaId} className="mr-2 text-muted-foreground">
            Kit {k.multiplicador} (aguardando publicação)
          </span>
        );
      })}
    </div>
  );
}

/** Estado do kit no bloco da base. Encerrado continua listado (histórico), sem ação de montar. */
const SUFIXO_KIT: Record<string, string> = {
  erro: ' (com erro)', publicando: ' (montando…)', encerrando: ' (encerrando…)', encerrado: ' · Encerrado',
};

/** Um link por anúncio do kit (combinação × tamanho): o ML só junta no seletor depois de minutos e o link único
 *  levava a uma combinação só. */
function LinksCombinacoes({ links }: { links: LinkCombinacaoKit[] }) {
  const porCombinacao = new Map<string, LinkCombinacaoKit[]>();
  for (const l of links) porCombinacao.set(l.rotulo, [...(porCombinacao.get(l.rotulo) ?? []), l]);
  return (
    <ul className="grid w-full gap-1" aria-label="Anúncios do kit no ML">
      {[...porCombinacao].map(([rotulo, ls]) => (
        <li key={rotulo} className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-muted-foreground">{rotulo}:</span>
          {ls.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer" title={`Ver ${rotulo} ${l.tamanho} no ML`}
              className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-primary hover:bg-muted">
              <ExternalLink className="h-3 w-3" aria-hidden />{l.tamanho}
            </a>
          ))}
        </li>
      ))}
    </ul>
  );
}

/** ADR-0200: kits com variação feitos a partir do produto. Mostra também o kit ainda montando ou com erro, que
 *  pode nem ter linha própria na tabela. Transferência aberta (adendo 08/11): etapa ao vivo com aura + raio; travada
 *  em vermelho; sem transferência, o link do anúncio. `foco`: veio de criar/montar/desmontar, rola até aqui e destaca. */
function KitsComVariacao({ kits, onGerenciar, foco }: {
  kits: KitVariacaoResumo[]; onGerenciar: (k: KitVariacaoResumo) => void; foco?: number | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [destaque, setDestaque] = useState(false);
  // Kit recém-criado pode chegar depois do foco (releitura em voo): o foco só é consumido com o bloco na tela.
  const consumido = useRef<number | null>(null);
  const temKits = kits.length > 0;
  useEffect(() => {
    if (!foco || !temKits || consumido.current === foco) return;
    consumido.current = foco;
    const reduzido = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    ref.current?.scrollIntoView({ block: 'center', behavior: reduzido ? 'auto' : 'smooth' });
    setDestaque(true);
  }, [foco, temKits]);
  useEffect(() => {
    if (!destaque) return;
    const id = setTimeout(() => setDestaque(false), 2500);
    return () => clearTimeout(id);
  }, [destaque]);
  // Kit encerrado é só histórico: fica recolhido até o operador pedir.
  const [verEncerrados, setVerEncerrados] = useState(false);
  if (!temKits) return null;
  const encerrados = kits.filter((k) => k.status === 'encerrado').length;
  const visiveis = verEncerrados ? kits : kits.filter((k) => k.status !== 'encerrado');
  return (
    <div
      ref={ref}
      data-destaque={destaque || undefined}
      aria-label="Kits com variação"
      className={cn(
        'space-y-2 rounded-md border bg-background px-3 py-2 text-xs motion-safe:transition-shadow motion-safe:duration-(--motion-duration-state)',
        destaque && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
      )}
    >
      <span className="font-medium">Kits com variação:</span>
      <ul className="grid gap-2">
        {visiveis.map((k) => {
          const t = k.transferencia ?? null;
          return (
            <li key={k.id}>
              <AuraTransferencia
                estado={t?.estado}
                className={cn('flex flex-wrap items-center gap-x-3 gap-y-1', t ? 'px-2 py-1.5' : 'border-transparent')}
              >
                <button
                  type="button"
                  onClick={() => onGerenciar(k)}
                  className="inline-flex items-center gap-1 rounded border bg-background px-1.5 py-0.5 hover:bg-muted"
                  title="Gerenciar kit"
                >
                  {!t && k.status === 'erro' && <AlertTriangle className="h-3 w-3 text-danger" />}
                  {!t && (k.status === 'publicando' || k.status === 'encerrando') && <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" />}
                  Kit {k.pecasPorKit} · {k.codigoPaiKit}
                  {!t && (SUFIXO_KIT[k.status] ?? '')}
                </button>
                {t ? (
                  <EtapaTransferencia t={t} />
                ) : k.status === 'publicado' && (k.links?.length ?? 0) > 0 ? (
                  <LinksCombinacoes links={k.links!} />
                ) : k.permalink && k.status === 'publicado' ? (
                  <a href={k.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline">
                    <ExternalLink className="h-3 w-3" aria-hidden />Ver anúncio no ML
                  </a>
                ) : null}
              </AuraTransferencia>
            </li>
          );
        })}
      </ul>
      {encerrados > 0 && (
        <button
          type="button"
          onClick={() => setVerEncerrados((v) => !v)}
          aria-expanded={verEncerrados}
          className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          {verEncerrados ? 'Ocultar encerrados' : `Ver encerrados (${encerrados})`}
        </button>
      )}
    </div>
  );
}

// ============================================================================
// Linha da tabela
// ============================================================================

interface LinhaProps {
  item: PublicadoItem;
  onRemover: (familiaId: string) => Promise<void>;
  removendo: boolean;
  onRepublicar: (familiaId: string) => Promise<void>;
  republicando: boolean;
  onPausarReativar: (item: PublicadoItem, novoStatus: 'ativo' | 'pausado') => Promise<void>;
  pausando: boolean;
  onRetentarCatalogo: (familiaId: string) => void;
  retentandoCatalogo: boolean;
  isAdmin: boolean;
  /** Colunas configuráveis visíveis, na ordem do usuário (ADR-0218 F2). */
  colunas: ColunaId[];
  onPreencherFiscal: (familiaId: string) => void;
  temModuloEstoque: boolean;
  onCriarKit: (item: PublicadoItem) => void;
  /** ADR-0200: módulo `kit_variacao` ligado. */
  temKitVariacao: boolean;
  /** Kit com variação cujo anúncio é esta linha (null = não é kit). */
  kitVariacao: KitVariacaoResumo | null;
  /** ADR-0201: módulo `imagem_ia` ligado; o botão "Galeria IA" abre o diálogo desta linha. */
  temImagemIA: boolean;
  /** Kits com variação feitos a partir deste produto. */
  kitsVariacaoDaBase: KitVariacaoResumo[];
  /** Marcas de kit do produto (badges na coluna do produto). */
  marcasKit: MarcaKit[];
  /** Recebe o PAI: a base do kit é a família canônica dele, não a família da linha. */
  onCriarKitVariacao: (codigoPai: string) => void;
  onGerenciarKit: (kit: KitVariacaoResumo) => void;
  /** Foco pedido depois de criar/montar/desmontar (seq): expande a linha e destaca "Kits com variação". */
  focoKit?: number | null;
  onMigrarPrecoPorVariacao: (familiaId: string) => Promise<void>;
  migrando: boolean;
  selecionado: boolean;
  onSelecionar: (v: boolean) => void;
  motivoNaoSelecionavel: string | null;
  /** ADR-0196 emenda 2026-11-15: abre o editor de atacado só deste produto. */
  onEditarAtacado: (item: PublicadoItem) => void;
  /** Popover por marca de kit (lista dos kits do produto, ou o produto-base no kit); null = tooltip. */
  popoverKit?: (m: MarcaKit) => ((gatilho: ReactElement) => ReactNode) | null;
  /** Alvo de "Ver na lista": destaque passageiro. */
  destacada?: boolean;
}

const CONTEUDO_ML = (
  <>
    <ExternalLink className="mr-1 h-3 w-3" />
    ML
  </>
);

/** Item do menu "Mais ações". Item desabilitado não mostra tooltip, então o motivo também vai em texto. */
function ItemAcao({ icone: Icone, rotulo, motivo, ...props }: {
  icone: ComponentType;
  rotulo: string;
  motivo?: string | null;
} & ComponentProps<typeof DropdownMenuItem>) {
  return (
    <DropdownMenuItem aria-label={rotulo} title={motivo ?? undefined} {...props}>
      <Icone />
      <span className="flex flex-col">
        <span>{rotulo}</span>
        {motivo && <span className="text-xs text-muted-foreground">{motivo}</span>}
      </span>
    </DropdownMenuItem>
  );
}

const SELO_MODO: Record<'classico' | 'premium', { label: string; cls: string }> = {
  classico: { label: 'Clássico', cls: 'border-border bg-muted text-muted-foreground' },
  premium: { label: 'Premium', cls: 'border-primary/30 bg-primary/10 text-primary' },
};

function SeloModo({ listingType }: { listingType?: 'classico' | 'premium' | null }) {
  if (!listingType) return null;
  const s = SELO_MODO[listingType];
  return (
    <span className={cn('inline-flex w-fit items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold', s.cls)}>
      {s.label}
    </span>
  );
}

function LinhaTabela({
  item, onRemover, removendo, onRepublicar, republicando, onPausarReativar, pausando,
  onRetentarCatalogo, retentandoCatalogo, isAdmin, colunas, onPreencherFiscal,
  temModuloEstoque, onCriarKit, onMigrarPrecoPorVariacao, migrando,
  temKitVariacao, kitVariacao, kitsVariacaoDaBase, marcasKit, onCriarKitVariacao, onGerenciarKit, focoKit,
  temImagemIA,
  selecionado, onSelecionar, motivoNaoSelecionavel: motivoSelecao, onEditarAtacado,
  popoverKit, destacada,
}: LinhaProps) {
  // Expansão persistida (sobrevive a ordenar/filtrar/paginar, que remonta a linha), como o sort.
  // Chave por anúncio (mlItemId): familiaId é compartilhado entre anúncios split (ADR-0048).
  const [aberto, setAberto] = useSessionState(`expand:publicados:${item.mlItemId}`, false);
  useEffect(() => { if (focoKit) setAberto(true); }, [focoKit, setAberto]);
  const { data: familia, isLoading: carregandoFamilia, isError: erroFamilia } = useFamilia(item.familiaId, aberto, true);

  // Toggle só faz sentido entre ativo⇄pausado (ADR-0060). Moderado/encerrado/etc. ficam desabilitados.
  const podeAlternar = item.status === 'ativo' || item.status === 'pausado';
  const motivoDesabilitado = !isAdmin
    ? 'Somente administradores podem pausar/reativar anúncios'
    : !podeAlternar
      ? 'Não é possível alternar o status deste anúncio'
      : undefined;

  // ADR-0151 D-2/D-10/D-12: kit vinculado só existe para produto sem variação de cor, com o
  // módulo Estoque habilitado, e não pode ser criado a partir de um anúncio que já é kit.
  const ehKitVinculado = !!item.kitBaseCodigoPai;
  // `qtdVariacoesFamilia` (TODAS as linhas de `variacoes`, sem filtrar excluída_da_publicacao) —
  // não `qtdVariacoes` (só as publicadas no ML): a edge (`base_multivariacao`) conta a família
  // inteira, e um gating mais permissivo deixaria o operador passar pelo diálogo à toa.
  const temVariacaoDeCor = (item.qtdVariacoesFamilia ?? 0) > 1;
  const motivoCriarKitDesabilitado = !isAdmin
    ? 'Somente administradores podem criar kits.'
    : !temModuloEstoque
      ? 'Kit vinculado exige o módulo Estoque habilitado.'
      : ehKitVinculado
        ? 'Este anúncio já é um kit vinculado.'
        : kitVariacao
          ? 'Este anúncio já é um kit com variação.'
        : temVariacaoDeCor
          ? 'Kit vinculado só existe para produto sem variação de cor.'
          : undefined;
  // ADR-0200: kit com variação nasce de anúncio User Products com grade de cor; o próprio kit não vira base.
  const motivoKitVariacaoDesabilitado = !isAdmin
    ? 'Somente administradores podem criar kits.'
    : !item.userProducts
      ? 'Kit com variação só sai de anúncio User Products.'
      : undefined;

  // Migração ML "preço por variação" (irreversível): só faz sentido pra quem tem mais de uma
  // cor e está ativo/pausado — status já encerrado/moderado não tem o que migrar.
  const migracaoAtiva = migrando || !!item.migracaoEmAndamento;

  // Confirmações controladas: o modal segura aberto mostrando o sinal até a resposta chegar
  // (em vez de fechar no clique e devolver o operador à tabela sem saber o que aconteceu).
  const [migrarAberto, setMigrarAberto] = useState(false);
  const [pausarAberto, setPausarAberto] = useState(false);
  const [reativarAberto, setReativarAberto] = useState(false);
  const [republicarAberto, setRepublicarAberto] = useState(false);
  const [removerAberto, setRemoverAberto] = useState(false);
  // Suporte só-leitura: a edge recusa (403) qualquer escrita.
  const somenteLeitura = useSupportStore((s) => s.context?.scope === 'read');

  return (
    <>
    <TableRow
      onClick={() => setAberto((a) => !a)}
      data-ml-item-id={item.mlItemId}
      tabIndex={-1}
      className={cn('cursor-pointer outline-none', aberto && 'border-b-0 bg-muted/20', destacada && CLASSE_DESTAQUE)}
    >
      <TableCell onClick={(e) => e.stopPropagation()}>
        <Checkbox
          checked={selecionado}
          disabled={!!motivoSelecao}
          title={motivoSelecao ?? undefined}
          aria-label={`Selecionar ${item.titulo}`}
          onCheckedChange={(v) => onSelecionar(v === true)}
        />
      </TableCell>
      <TableCell className="whitespace-normal sticky left-0 z-10 bg-background sm:static sm:z-auto sm:bg-transparent">
        <div className="flex items-start gap-2">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setAberto((a) => !a); }}
            aria-expanded={aberto}
            aria-label={aberto ? 'Recolher análise' : 'Expandir análise'}
            className="mt-0.5 rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ChevronRight className={cn('h-4 w-4 motion-safe:transition-transform duration-(--motion-duration-state) ease-reversible', aberto && 'rotate-90')} />
          </button>
          <ThumbAmpliavel path={item.capaPath} mlPictureId={item.capaMlPictureId} titulo={item.titulo} />
          <div className="max-w-[260px]">
            <p className="text-sm font-medium break-words">{formatarNomeProduto(item.titulo)}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{item.codigoPai}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <CanalBadge canal={item.canal ?? 'mercado_livre'} />
              <BadgesKit marcas={marcasKit} popover={popoverKit} />
              {item.atacado && (
                <SeloAtacadoBadge
                  selo={item.atacado} ehKit={!!item.kitBaseCodigoPai}
                  precoBase={item.precoOriginal ?? item.precoAtual ?? (item.precoPublicacao || null)}
                  onEditar={() => onEditarAtacado(item)}
                />
              )}
            </div>
          </div>
        </div>
      </TableCell>
      <CelulasColunas colunas={colunas} celulas={{
        ...celulasComuns(item),
        // ADR-0160: com preço por variação a família tem uma FAIXA, não um número. Mostrar só o
        // menor anunciava "R$ 19,90" para um produto cuja cor mais cara sai por R$ 34,50.
        precoPublicacao: (
            <TableCell className="text-sm tabular-nums">
              {item.precoPublicacao > 0
                ? (item.precoPublicacaoMax > item.precoPublicacao
                  ? `${fmtBRL(item.precoPublicacao)} – ${fmtBRL(item.precoPublicacaoMax)}`
                  : fmtBRL(item.precoPublicacao))
                : '—'}
            </TableCell>
        ),
        // `precoAtual` vem do ML por `ml_item_id`, que numa família User Products aponta para UM
        // filho (ADR-0088 §5) — é o preço daquela cor, não da família. Enquanto a leitura ao vivo
        // não cobrir todos os filhos, o rótulo diz de quem é o número em vez de fingir que é o
        // preço do produto inteiro.
        precoAtual: (
            <TableCell className="text-sm tabular-nums">
              {item.precoAtual != null
                ? (
                  <span title={item.precoPublicacaoMax > item.precoPublicacao ? 'Preço ao vivo da cor principal do anúncio' : undefined}>
                    {fmtBRL(item.precoAtual)}
                    {item.precoPublicacaoMax > item.precoPublicacao && <span className="ml-1 text-xs text-muted-foreground">(1ª cor)</span>}
                    {(item.precoOriginal != null || item.variacoesEmPromocao) && (
                      <span className="mt-1 flex flex-col items-start gap-1">
                        {item.precoOriginal != null && <span className="text-xs text-muted-foreground line-through">{fmtBRL(item.precoOriginal)}</span>}
                        {/* Detalhe longo ("17 de 20 variações · 3 sem estoque") quebra linha em vez de alargar a coluna. */}
                        <StatusPill tone="success" className="block max-w-44 whitespace-normal">
                          Em&nbsp;promoção
                          {item.variacoesEmPromocao && item.variacoesEmPromocao.em < item.variacoesEmPromocao.total
                            && ` · ${item.variacoesEmPromocao.em} de ${item.variacoesEmPromocao.total} variações`
                              + (item.variacoesEmPromocao.semEstoque > 0 ? ` · ${item.variacoesEmPromocao.semEstoque} sem estoque` : '')}
                        </StatusPill>
                      </span>
                    )}
                  </span>
                )
                : '—'}
            </TableCell>
        ),
        fiscal: (
              <TableCell>
                <BadgeFiscal
                  familiaId={item.familiaId}
                  canInvoice={item.canInvoice}
                  causa={item.canInvoiceCausa}
                  onPreencher={() => onPreencherFiscal(item.familiaId)}
                />
              </TableCell>
        ),
      }} />
      <TableCell className="relative">
        <div className="absolute right-2 top-0">
          <SeloModo listingType={item.listingType} />
        </div>
        <div className="flex flex-nowrap items-center gap-1 pt-4">
          <Button
            asChild
            variant="ghost"
            size="sm"
            disabled={!item.mlPermalink}
            className="h-7 px-2 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            {item.mlPermalink ? (
              <a href={item.mlPermalink} target="_blank" rel="noreferrer">{CONTEUDO_ML}</a>
            ) : (
              <span>{CONTEUDO_ML}</span>
            )}
          </Button>


          <BotaoGaleria temImagemIA={temImagemIA} mlItemId={item.mlItemId} />



          {/* `!item.produtoDividido` (ADR-0161 J10): produto publicado como vários anúncios não pode
              migrar — a adoção zeraria o vínculo das cores que vivem nas outras partições. A edge
              function recusa de qualquer forma; esconder evita oferecer o que será negado. */}
          {/* UP (ADR-0088) já tem um MLB por SKU — não há o que migrar e a edge recusaria. */}
          {isAdmin && temVariacaoDeCor && podeAlternar && !item.produtoDividido && !item.userProducts && (
            <AlertDialog open={migrarAberto} onOpenChange={setMigrarAberto}>
              <AlertDialogContent processando={migrando} destrutivo rotuloProcessando="Migrando anúncio" onClick={(e) => e.stopPropagation()}>
                <AlertDialogHeader>
                  <AlertDialogTitle>Migrar para preço por variação?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Esta ação não pode ser desfeita. O anúncio atual será encerrado no Mercado
                    Livre e cada cor vira um anúncio novo. Os pedidos já feitos continuam no
                    anúncio encerrado, e o histórico de vendas deste produto nesta tela
                    recomeça. O selo &quot;% OFF&quot; deixa de aparecer nos anúncios novos.
                    O app avisa pelo sino quando a migração terminar — não clique de novo
                    enquanto isso.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={migrando}>Cancelar</AlertDialogCancel>
                  {/* preventDefault impede o Radix de fechar no clique: o modal precisa continuar
                      de pé mostrando o sinal até a resposta do Mercado Livre chegar. O `finally`
                      garante o fechamento mesmo se o handler rejeitar. */}
                  <AlertDialogAction
                    disabled={migrando}
                    onClick={async (e) => {
                      e.preventDefault();
                      try {
                        await onMigrarPrecoPorVariacao(item.familiaId);
                      } finally {
                        setMigrarAberto(false);
                      }
                    }}
                  >
                    Migrar anúncio
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}

          {item.status === 'pausado' ? (
            <AlertDialog open={reativarAberto} onOpenChange={setReativarAberto}>
              <AlertDialogTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Reativar"
                  title={motivoDesabilitado ?? 'Reativar'}
                  className="h-7 px-2 text-xs"
                  disabled={!isAdmin || !podeAlternar || pausando || migracaoAtiva}
                  onClick={(e) => e.stopPropagation()}
                >
                  <Play className="h-3 w-3" />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent processando={pausando} rotuloProcessando="Reativando anúncio" onClick={(e) => e.stopPropagation()}>
                <AlertDialogHeader>
                  <AlertDialogTitle>Reativar anúncio?</AlertDialogTitle>
                  <AlertDialogDescription>
                    O anúncio volta a aparecer na busca e pode ser comprado no Mercado Livre.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={pausando}>Cancelar</AlertDialogCancel>
                  {/* Mesmo contrato do Pausar: segura o modal com o sinal até o ML responder. */}
                  <AlertDialogAction
                    disabled={pausando}
                    onClick={async (e) => {
                      e.preventDefault();
                      try {
                        await onPausarReativar(item, 'ativo');
                      } finally {
                        setReativarAberto(false);
                      }
                    }}
                  >
                    Reativar
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : (
            <AlertDialog open={pausarAberto} onOpenChange={setPausarAberto}>
              <AlertDialogTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Pausar"
                  title={motivoDesabilitado ?? 'Pausar'}
                  className="h-7 px-2 text-xs"
                  disabled={!isAdmin || !podeAlternar || pausando || migracaoAtiva}
                  onClick={(e) => e.stopPropagation()}
                >
                  <Pause className="h-3 w-3" />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent processando={pausando} rotuloProcessando="Pausando anúncio" onClick={(e) => e.stopPropagation()}>
                <AlertDialogHeader>
                  <AlertDialogTitle>Pausar anúncio?</AlertDialogTitle>
                  <AlertDialogDescription>
                    O anúncio deixa de aparecer na busca e não pode mais ser comprado no
                    Mercado Livre até você reativar. Ele continua nesta tela — o vínculo
                    local de UPDATE não é afetado.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={pausando}>Cancelar</AlertDialogCancel>
                  {/* preventDefault impede o Radix de fechar no clique: o modal precisa continuar
                      de pé mostrando o sinal até a resposta do Mercado Livre chegar. O `finally`
                      garante o fechamento mesmo se o handler rejeitar. */}
                  <AlertDialogAction
                    disabled={pausando}
                    onClick={async (e) => {
                      e.preventDefault();
                      try {
                        await onPausarReativar(item, 'pausado');
                      } finally {
                        setPausarAberto(false);
                      }
                    }}
                  >
                    Pausar
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}

          {/* Ações secundárias no menu "⋯" (overflow-menu): a linha não estoura a largura da tela.
              Os diálogos de confirmação desta célula são controlados pelo estado; o menu só os abre. */}
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Mais ações"
                title="Mais ações"
                className="h-7 px-2 text-xs"
                onClick={(e) => e.stopPropagation()}
              >
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64" onClick={(e) => e.stopPropagation()}>
              <ItemAcao icone={PackagePlus} rotulo="Criar kit" motivo={motivoCriarKitDesabilitado}
                disabled={!!motivoCriarKitDesabilitado} onSelect={() => onCriarKit(item)} />
              {temKitVariacao && !kitVariacao && temVariacaoDeCor && (
                <ItemAcao icone={Layers} rotulo="Criar kit com variação" motivo={motivoKitVariacaoDesabilitado}
                  disabled={!!motivoKitVariacaoDesabilitado} onSelect={() => onCriarKitVariacao(item.codigoPai)} />
              )}
              {kitVariacao && (
                <ItemAcao icone={Settings2} rotulo="Gerenciar kit" onSelect={() => onGerenciarKit(kitVariacao)} />
              )}
              {/* Mesma condição do diálogo Migrar acima (ADR-0161 J10, ADR-0088). */}
              {isAdmin && temVariacaoDeCor && podeAlternar && !item.produtoDividido && !item.userProducts && (
                <ItemAcao icone={Split} rotulo="Migrar para preço por variação" motivo={migracaoAtiva ? 'Migração em andamento' : undefined}
                  disabled={migracaoAtiva} onSelect={() => setMigrarAberto(true)} />
              )}
              {/* Partição >0: o worker de catálogo só opera a partição 0 (TODO de opt-in por partição em
                  publicar-split-ml) — o clique retentaria o anúncio errado. */}
              {item.catalogRetentavel && !item.particaoSplit && (
                <ItemAcao icone={RefreshCw} rotulo="Tentar catálogo de novo"
                  motivo={!isAdmin ? 'Somente administradores podem retentar o vínculo de catálogo' : undefined}
                  disabled={!isAdmin || retentandoCatalogo} onSelect={() => onRetentarCatalogo(item.familiaId)} />
              )}
              <ItemAcao icone={RotateCcw} rotulo="Corrigir e republicar"
                disabled={!isAdmin || republicando || migracaoAtiva} onSelect={() => setRepublicarAberto(true)} />
              <DropdownMenuSeparator />
              <ItemAcao icone={Trash2} rotulo="Remover" variant="destructive"
                disabled={removendo || migracaoAtiva || somenteLeitura} onSelect={() => setRemoverAberto(true)} />
            </DropdownMenuContent>
          </DropdownMenu>

          <AlertDialog open={republicarAberto} onOpenChange={setRepublicarAberto}>
            <AlertDialogContent processando={republicando} rotuloProcessando="Republicando anúncio" onClick={(e) => e.stopPropagation()}>
              <AlertDialogHeader>
                <AlertDialogTitle>Corrigir e republicar?</AlertDialogTitle>
                <AlertDialogDescription>
                  Todos os itens desta família serão pausados no Mercado Livre. Os dados,
                  variações e imagens serão preservados e o produto voltará para a Revisão.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={republicando}>Cancelar</AlertDialogCancel>
                {/* preventDefault impede o Radix de fechar no clique: o modal precisa continuar
                    de pé mostrando o sinal até a resposta do Mercado Livre chegar. O `finally`
                    garante o fechamento mesmo se o handler rejeitar. */}
                <AlertDialogAction
                  disabled={republicando}
                  onClick={async (e) => {
                    e.preventDefault();
                    try {
                      await onRepublicar(item.familiaId);
                    } finally {
                      setRepublicarAberto(false);
                    }
                  }}
                >
                  Pausar e voltar à Revisão
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <AlertDialog open={removerAberto} onOpenChange={setRemoverAberto}>
            <AlertDialogContent processando={removendo} destrutivo rotuloProcessando="Removendo anúncio" onClick={(e) => e.stopPropagation()}>
              <AlertDialogHeader>
                <AlertDialogTitle>Remover do sistema?</AlertDialogTitle>
                <AlertDialogDescription>
                  Você perde o vínculo de UPDATE para <strong>TODAS</strong> as futuras planilhas
                  com o código <code className="rounded bg-muted px-1">{item.codigoPai}</code>,
                  não só deste lote. Se o anúncio <strong>não teve venda no Mercado Livre</strong>,
                  ele será encerrado e apagado lá também. Se já teve venda, a remoção será recusada
                  nos dois lados — nada será alterado.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={removendo}>Cancelar</AlertDialogCancel>
                {/* preventDefault impede o Radix de fechar no clique: o modal precisa continuar
                    de pé mostrando o sinal até a resposta do Mercado Livre chegar. O `finally`
                    garante o fechamento mesmo se o handler rejeitar. */}
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  disabled={removendo}
                  onClick={async (e) => {
                    e.preventDefault();
                    try {
                      await onRemover(item.familiaId);
                    } finally {
                      setRemoverAberto(false);
                    }
                  }}
                >
                  Remover
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </TableCell>
    </TableRow>
    {aberto && (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={colunas.length + 3} className="whitespace-normal bg-muted/30 p-3">
          {/* Fora da análise: o andamento do kit não espera (nem depende de) carregar a família da linha. */}
          <div className={cn(kitsVariacaoDaBase.length > 0 && 'mb-3')}>
            <KitsComVariacao kits={kitsVariacaoDaBase} onGerenciar={onGerenciarKit} foco={focoKit} />
          </div>
          {carregandoFamilia ? (
            <p className="text-xs text-muted-foreground">carregando análise…</p>
          ) : erroFamilia || !familia ? (
            <p className="text-xs text-muted-foreground">não foi possível carregar a análise deste item.</p>
          ) : (
            <div className="space-y-3">
              {familia.variacoes.length > 1 && (
                <div className="rounded-md border bg-background px-3 py-2 text-xs">
                  <span className="font-medium">Variações publicadas:</span>{' '}
                  {resumirVariacoesPorCor(familia.variacoes)}
                </div>
              )}
              {!ehKitVinculado && <KitsVinculados codigoPai={item.codigoPai} ativo={aberto} />}
              <PainelAnalise
                familia={familia}
                precoOverride={item.precoAtual ?? item.precoPublicacao}
                listingTypeReal={item.listingType ?? null}
              />
              <MovimentosEstoque
                codigoPai={item.codigoPai}
                ativo={aberto}
                variacoes={familia.variacoes.map((v) => ({ codigo: v.codigo, cor: v.cor }))}
              />
            </div>
          )}
        </TableCell>
      </TableRow>
    )}
    </>
  );
}

// ============================================================================
// Linha de Kit Virtual (ADR-0154)
// ============================================================================

// Kit Virtual não é produto: sem família, sem análise, sem Pausar/Reativar/Remover/Republicar
// (D-2/D-14 — a doc do ML não lista `status` como editável em kit, e isso não foi testado).
// Componente próprio em vez de ramificar LinhaTabela: evita que `familiaId`/`codigoPai`
// sentinelas cheguem a useFamilia/KitsVinculados/MovimentosEstoque ou aos diálogos de
// remover/republicar, que são inteiramente `familias`-shaped.
interface LinhaIncompletaProps {
  item: PublicadoItem;
  /** Colunas configuráveis visíveis, na ordem do usuário (ADR-0218 F2). */
  colunas: ColunaId[];
  onRemover: (familiaId: string) => Promise<void>;
  removendo: boolean;
}

/**
 * Publicação incompleta: o anúncio EXISTE no ML, mas o app não concluiu a publicação (incidente
 * 2026-09-10, adendo do ADR-0088). Linha própria, em vermelho, porque é pendência a resolver — não um
 * anúncio saudável. Só "Remover" (que pausa no ML antes de desvincular): republicar daqui criaria um
 * anúncio DUPLICADO, já que a adoção do item existente pela saga UP só vale por ~1h, e as demais ações
 * (pausar, migrar preço por variação, catálogo, fiscal) pressupõem publicação concluída.
 */
function LinhaIncompleta({ item, colunas, onRemover, removendo }: LinhaIncompletaProps) {
  // Confirmação controlada: segura aberta mostrando o sinal até a resposta do ML chegar.
  const [removerAberto, setRemoverAberto] = useState(false);
  // Suporte só-leitura: a edge recusa (403) qualquer escrita.
  const somenteLeitura = useSupportStore((s) => s.context?.scope === 'read');
  return (
    <TableRow className="bg-destructive/5 hover:bg-destructive/10">
      <TableCell />
      <TableCell className="whitespace-normal sticky left-0 z-10 bg-background sm:static sm:z-auto sm:bg-transparent">
        {/* pl-7 = seta ▸ (20px) + gap-2 da linha normal: as miniaturas ficam na mesma coluna. */}
        <div className="flex items-start gap-2 pl-7">
          <ThumbAmpliavel path={item.capaPath} mlPictureId={item.capaMlPictureId} titulo={item.titulo} />
          <div className="max-w-[260px]">
            <StatusPill tone="danger" className="mb-1 w-fit">
              <AlertTriangle className="h-3 w-3" />
              Publicação incompleta
            </StatusPill>
            <p className="text-sm font-medium break-words">{formatarNomeProduto(item.titulo)}</p>
            <p className="mt-0.5 text-xs text-destructive">
              O anúncio está no Mercado Livre, mas o app não concluiu a publicação — remova para encerrá-lo lá (se não teve venda) e refazer.
            </p>
          </div>
        </div>
      </TableCell>
      <CelulasColunas colunas={colunas} celulas={celulasComuns(item)} />
      <TableCell>
        <div className="flex items-center gap-1">
          <Button asChild variant="ghost" size="sm" disabled={!item.mlPermalink} className="h-7 px-2 text-xs">
            {item.mlPermalink ? (
              <a href={item.mlPermalink} target="_blank" rel="noreferrer">{CONTEUDO_ML}</a>
            ) : (
              <span>{CONTEUDO_ML}</span>
            )}
          </Button>
          <AlertDialog open={removerAberto} onOpenChange={setRemoverAberto}>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                aria-label="Remover publicação incompleta"
                title="Encerra no Mercado Livre (sem venda) e remove o vínculo"
                disabled={removendo || somenteLeitura}
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent processando={removendo} destrutivo rotuloProcessando="Removendo publicação">
              <AlertDialogHeader>
                <AlertDialogTitle>Remover esta publicação incompleta?</AlertDialogTitle>
                <AlertDialogDescription>
                  O anúncio <code className="rounded bg-muted px-1">{item.mlItemId}</code> será
                  <strong> encerrado e apagado no Mercado Livre</strong> se não teve venda, e o
                  vínculo no PubliAI será removido. Se já teve venda, a remoção será recusada nos
                  dois lados — nada será alterado.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={removendo}>Cancelar</AlertDialogCancel>
                {/* preventDefault impede o Radix de fechar no clique: o modal precisa continuar
                    de pé mostrando o sinal até a resposta do Mercado Livre chegar. O `finally`
                    garante o fechamento mesmo se o handler rejeitar. */}
                <AlertDialogAction
                  disabled={removendo || somenteLeitura}
                  onClick={async (e) => {
                    e.preventDefault();
                    try {
                      await onRemover(item.familiaId);
                    } finally {
                      setRemoverAberto(false);
                    }
                  }}
                >
                  Remover
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </TableCell>
    </TableRow>
  );
}

interface LinhaKitVirtualProps {
  item: PublicadoItem;
  isAdmin: boolean;
  /** Colunas configuráveis visíveis, na ordem do usuário (ADR-0218 F2). */
  colunas: ColunaId[];
  onRefazer: (kitId: string) => Promise<void>;
  onEncerrar: (kitId: string) => Promise<void>;
  refazendo: boolean;
  /** Popover da pill "Kit Virtual" (produtos do kit): recebe o botão-gatilho. */
  popoverComponentes: (gatilho: ReactElement) => ReactNode;
  destacada?: boolean;
}

function LinhaKitVirtual({ item, isAdmin, colunas, onRefazer, onEncerrar, refazendo, popoverComponentes, destacada }: LinhaKitVirtualProps) {
  // Confirmação controlada: segura aberta mostrando o sinal até a resposta do ML chegar.
  const [refazerAberto, setRefazerAberto] = useState(false);
  const [encerrarAberto, setEncerrarAberto] = useState(false);
  return (
    <TableRow data-ml-item-id={item.mlItemId} tabIndex={-1} className={cn('outline-none', destacada && CLASSE_DESTAQUE)}>
      <TableCell />
      <TableCell className="whitespace-normal sticky left-0 z-10 bg-background sm:static sm:z-auto sm:bg-transparent">
        <div className="flex items-start gap-2 pl-7">
          <ThumbAmpliavel path={item.capaPath} mlPictureId={item.capaMlPictureId} titulo={item.titulo} />
          <div className="max-w-[260px]">
            {popoverComponentes(
              <button
                type="button"
                className="mb-1 inline-flex w-fit cursor-pointer items-center gap-1 rounded-full border border-info/20 bg-info/10 px-2 py-0.5 text-xs font-medium text-info outline-none hover:bg-info/20 focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <Package aria-hidden className="h-3 w-3" />
                Kit Virtual
                <ChevronRight aria-hidden className="-mr-0.5 h-3 w-3" />
              </button>,
            )}
            <p className="text-sm font-medium break-words">{formatarNomeProduto(item.titulo)}</p>
          </div>
        </div>
      </TableCell>
      <CelulasColunas colunas={colunas} celulas={{
        ...celulasComuns(item),
        precoPublicacao: <TableCell className="text-sm tabular-nums">—</TableCell>,
        codigo: <TableCell className="text-sm">—</TableCell>,
        fiscal: (
              <TableCell>
                {/* A8: sem cadastro próprio — o semáforo é o pior caso dos componentes (cada um fatura o seu). */}
                <PillFiscal canInvoice={item.canInvoice} causa={item.canInvoiceCausa} />
              </TableCell>
        ),
      }} />
      <TableCell>
        <div className="flex items-center gap-1">
          <Button
            asChild
            variant="ghost"
            size="sm"
            disabled={!item.mlPermalink}
            className="h-7 px-2 text-xs"
          >
            {item.mlPermalink ? (
              <a href={item.mlPermalink} target="_blank" rel="noreferrer">{CONTEUDO_ML}</a>
            ) : (
              <span>{CONTEUDO_ML}</span>
            )}
          </Button>

          <AlertDialog open={refazerAberto} onOpenChange={setRefazerAberto}>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Refazer kit"
                title={!isAdmin ? 'Somente administradores podem refazer o kit' : 'Refazer kit'}
                className="h-7 px-2 text-xs"
                disabled={!isAdmin || refazendo}
              >
                <RotateCcw className="h-3 w-3" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent processando={refazendo} destrutivo rotuloProcessando="Refazendo kit">
              <AlertDialogHeader>
                <AlertDialogTitle>Refazer kit?</AlertDialogTitle>
                <AlertDialogDescription>
                  A composição de um Kit Virtual é imutável no Mercado Livre (ADR-0154). O kit
                  atual será encerrado por lá e o diálogo de criação abre em seguida para você
                  montar o novo kit.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={refazendo}>Cancelar</AlertDialogCancel>
                {/* preventDefault impede o Radix de fechar no clique: o modal precisa continuar
                    de pé mostrando o sinal até a resposta do Mercado Livre chegar. O `finally`
                    garante o fechamento mesmo se o handler rejeitar. */}
                <AlertDialogAction
                  disabled={refazendo}
                  onClick={async (e) => {
                    e.preventDefault();
                    try {
                      await onRefazer(item.kitVirtualId!);
                    } finally {
                      setRefazerAberto(false);
                    }
                  }}
                >
                  Encerrar e refazer
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <AlertDialog open={encerrarAberto} onOpenChange={setEncerrarAberto}>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Encerrar kit"
                title={!isAdmin ? 'Somente administradores podem encerrar o kit' : 'Encerrar kit'}
                className="h-7 px-2 text-xs"
                disabled={!isAdmin || refazendo}
              >
                <XCircle className="h-3 w-3" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent processando={refazendo} destrutivo rotuloProcessando="Encerrando kit">
              <AlertDialogHeader>
                <AlertDialogTitle>Encerrar kit?</AlertDialogTitle>
                <AlertDialogDescription>
                  O kit sai do ar no Mercado Livre de forma definitiva. Os produtos dele continuam
                  à venda normalmente. Depois de encerrado, dá para criar um kit igual de novo.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={refazendo}>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  disabled={refazendo}
                  onClick={async (e) => {
                    e.preventDefault();
                    try {
                      await onEncerrar(item.kitVirtualId!);
                    } finally {
                      setEncerrarAberto(false);
                    }
                  }}
                >
                  Encerrar kit
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </TableCell>
    </TableRow>
  );
}

// ============================================================================
// Cabeçalho ordenável
// ============================================================================

interface ThOrdenavelProps {
  coluna: ColunaOrdenavel;
  label: string;
  ord: OrdenacaoPublicados | null;
  onOrdenar: (coluna: ColunaOrdenavel) => void;
  className?: string;
}

/** Células comuns às 3 variantes de linha (ADR-0218 F2); cada variante sobrescreve as que diferem. */
function celulasComuns(item: PublicadoItem): Record<ColunaId, ReactNode> {
  const num = 'text-sm tabular-nums';
  return {
    precoPublicacao: <TableCell className={num}>{fmtBRL(item.precoPublicacao)}</TableCell>,
    estoque: <TableCell className={num}>{item.estoque != null ? item.estoque : '—'}</TableCell>,
    precoAtual: <TableCell className={num}>{item.precoAtual != null ? fmtBRL(item.precoAtual) : '—'}</TableCell>,
    unidadesVendidas: <TableCell className={num}>{item.unidadesVendidas != null ? item.unidadesVendidas : '—'}</TableCell>,
    valorVendido: (
      <TableCell className={num}>{item.valorVendido != null && item.valorVendido > 0 ? fmtBRL(item.valorVendido) : '—'}</TableCell>
    ),
    status: <TableCell><BadgeStatus status={item.status ?? 'indisponivel'} motivo={item.motivo} /></TableCell>,
    fiscal: <TableCell><span className="text-xs text-muted-foreground">—</span></TableCell>,
    publicadoEm: <TableCell className="text-sm">{fmtData(item.publicadoEm)}</TableCell>,
    codigo: <TableCell className={num}>{item.codigoPai}</TableCell>,
    fornecedor: <TableCell className="text-sm">{item.fornecedor ?? '—'}</TableCell>,
    tipo: <TableCell className="whitespace-normal text-sm">{rotuloTipo(item)}</TableCell>,
    tipoAnuncio: (
      <TableCell className="text-sm">
        {item.listingType === 'premium' ? 'Premium' : item.listingType === 'classico' ? 'Clássico' : '—'}
      </TableCell>
    ),
    variacoes: <TableCell className={num}>{item.qtdVariacoes ?? '—'}</TableCell>,
  };
}

function CelulasColunas({ colunas, celulas }: { colunas: ColunaId[]; celulas: Record<ColunaId, ReactNode> }) {
  return <>{colunas.map((id) => <Fragment key={id}>{celulas[id]}</Fragment>)}</>;
}

const CHAVE_EXIBICAO = 'publicados.exibicao';

const OPCOES_STATUS: { valor: StatusPublicado; rotulo: string }[] = [
  { valor: 'ativo', rotulo: 'Ativo' }, { valor: 'pausado', rotulo: 'Pausado' }, { valor: 'encerrado', rotulo: 'Encerrado' },
  { valor: 'moderado', rotulo: 'Moderado' }, { valor: 'inativo', rotulo: 'Inativo' }, { valor: 'indisponivel', rotulo: 'Indisponível' },
];
const OPCOES_KIT: { valor: FiltroKit; rotulo: string }[] = [
  { valor: 'qualquer', rotulo: 'Com qualquer kit' }, { valor: 'vinculado', rotulo: 'Kit vinculado' },
  { valor: 'variacao', rotulo: 'Kit com variação' }, { valor: 'virtual', rotulo: 'Kit virtual' },
  { valor: 'compoe_virtual', rotulo: 'Compõe kit virtual' }, { valor: 'sem', rotulo: 'Sem kit' },
];
const OPCOES_ATACADO: { valor: FiltroAtacado; rotulo: string }[] = [
  { valor: 'com', rotulo: 'Com atacado' }, { valor: 'sem', rotulo: 'Sem atacado' },
];

function ThOrdenavel({ coluna, label, ord, onOrdenar, className }: ThOrdenavelProps) {
  const ativo = ord?.coluna === coluna;
  return (
    // Rótulo quebra em 2 linhas: libera largura p/ a coluna Ações (grid 4×2) sem rolagem lateral.
    <TableHead className={cn('whitespace-normal', className)}>
      <button
        type="button"
        onClick={() => onOrdenar(coluna)}
        className={cn(
          'flex items-center gap-1 text-left transition-colors hover:text-foreground',
          ativo && 'text-foreground',
        )}
        aria-label={`Ordenar por ${label}`}
      >
        {label}
        {!ativo ? (
          <ChevronsUpDown className="h-3 w-3 opacity-40" />
        ) : ord!.dir === 'asc' ? (
          <ArrowUp className="h-3 w-3" />
        ) : (
          <ArrowDown className="h-3 w-3" />
        )}
      </button>
    </TableHead>
  );
}

// ============================================================================
// Página principal
// ============================================================================

// Operações em massa de Publicados (pausar/reativar, reajuste) vivem numa aba aqui, não num menu
// próprio: a aba vive na URL (?aba=operacoes), como em Promoções. /operacoes redireciona para cá.
export default function Publicados() {
  const [searchParams, setSearchParams] = useSearchParams();
  // Aba "Imagens IA" (galeria da cor): só com o módulo `imagem_ia`; mostra o que está pronto e ainda não foi aplicado.
  const { data: modulos } = useModulosHabilitados();
  const temImagemIA = !!modulos?.includes('imagem_ia');
  const pendentes = useGaleriaPendentes(temImagemIA);
  const prontas = (pendentes.data ?? []).reduce((s, p) => s + p.prontas, 0);
  const param = searchParams.get('aba');
  const aba = param === 'operacoes' ? 'operacoes' : param === 'imagens' && temImagemIA ? 'imagens' : 'anuncios';
  const setAba = (v: string) => setSearchParams((prev) => {
    const p = new URLSearchParams(prev);
    if (v === 'operacoes' || v === 'imagens') p.set('aba', v); else p.delete('aba');
    return p;
  }, { replace: true });
  const abas = (
    <Tabs value={aba} onValueChange={setAba} className="mb-4">
      <TabsList>
        <TabsTrigger value="anuncios">Anúncios</TabsTrigger>
        <TabsTrigger value="operacoes">Operações</TabsTrigger>
        {temImagemIA && (
          <TabsTrigger value="imagens">
            Imagens IA{prontas > 0 && <span className="ml-1.5 rounded-full bg-primary/15 px-1.5 text-xs tabular-nums text-primary">{prontas}</span>}
          </TabsTrigger>
        )}
      </TabsList>
    </Tabs>
  );
  if (aba === 'imagens') {
    return (
      <div className="p-4 sm:p-6">
        <PageHeader title="Publicados" />
        {abas}
        <ListaPendentesGaleria />
      </div>
    );
  }
  if (aba === 'operacoes') {
    return (
      <div className="p-4 sm:p-6">
        <PageHeader title="Publicados" />
        {abas}
        <ListaOperacoes filtro="publicados" />
      </div>
    );
  }
  return <AbaAnuncios abas={abas} />;
}

function AbaAnuncios({ abas }: { abas: ReactNode }) {
  const navigate = useNavigate();
  const { data: publicadosTodos = [], isLoading: loadingPublicados, error: erroPublicados, refetch: refetchPublicados } = usePublicados();
  // Volta da Galeria IA (página própria): a rolagem do <main> volta depois que as linhas existem.
  useEffect(() => { if (!loadingPublicados) restaurarRolagem(); }, [loadingPublicados]);
  const { data: statusData, isFetching: fetchingStatus, refetch: refetchStatus } = useStatusPublicados();
  const { data: familiasRisco } = useCatalogoEmRisco();
  // Fase 3 (2026-08-13): só os anúncios com a tag catalog_forewarning do ML entram no card — o
  // status ao vivo já chega por useStatusPublicados, sem query nova.
  const comForewarning = useMemo(
    () => new Set((statusData?.itens ?? []).filter((s) => s.catalogForewarning).map((s) => s.ml_item_id)),
    [statusData],
  );
  const itensRisco = useMemo(
    () => filtrarCatalogForewarning(agruparCatalogoRisco(familiasRisco ?? []), comForewarning),
    [familiasRisco, comForewarning],
  );
  const { mutateAsync: removerAsync, isPending: removendo, error: erroRemover } = useRemoverPublicado();
  const { mutateAsync: prepararRepublicarAsync, isPending: preparandoRepublicar } = usePrepararRepublicacao();
  const { mutateAsync: pausarReativarAsync, isPending: pausandoOuReativando, error: erroPausar } = usePausarReativarPublicado();
  const { mutate: retentarCatalogoMut, isPending: retentandoCatalogo } = useRetentarCatalogo();
  const { mutateAsync: migrarPrecoPorVariacaoMutAsync, isPending: migrando } = useMigrarPrecoPorVariacao();
  const { mutateAsync: refazerKitMutAsync, isPending: refazendoKit } = useEncerrarKitVirtual();
  // Mesmo predicado das edges (auth-org): em sessão de suporte vale o escopo `full`; fora dela, admin.
  const isAdmin = usePodeExecutarOperacao();
  const { canal: canalAtivo, setCanal, habilitados } = useCanalAtivo();
  const { data: modulos, isError: modulosErro } = useModulosHabilitados();
  const temFiscal = !!modulos?.includes('fiscal');
  // Exibição de colunas (ADR-0218 F2): vale na sessão do navegador; a F3 a guarda nas views salvas.
  // Lido antes do efeito que grava: a sessão já tinha colunas próprias? (link de view não as sobrescreve)
  const exibicaoNaSessao = useRef(((): boolean => { try { return sessionStorage.getItem(CHAVE_EXIBICAO) !== null; } catch { return false; } })());
  const [exibicao, setExibicao] = useState<Exibicao>(() => {
    try { return normalizarExibicao(JSON.parse(sessionStorage.getItem(CHAVE_EXIBICAO) ?? 'null')); } catch { return normalizarExibicao(null); }
  });
  useEffect(() => {
    // Sessão cheia/bloqueada não derruba a tela: a exibição segue valendo em memória.
    try { sessionStorage.setItem(CHAVE_EXIBICAO, JSON.stringify(exibicao)); } catch { /* sem persistência */ }
  }, [exibicao]);
  const colunaDisponivel = useCallback((id: ColunaId) => id !== 'fiscal' || temFiscal, [temFiscal]);
  const colunas = useMemo(() => colunasVisiveis(exibicao, colunaDisponivel), [exibicao, colunaDisponivel]);
  const temModuloEstoque = !!modulos?.includes('estoque');
  // ADR-0200: kit com variação. Sem o módulo as tabelas nem são lidas.
  const temKitVariacao = !!modulos?.includes('kit_variacao');
  const temImagemIA = !!modulos?.includes('imagem_ia');
  const { data: kitsVariacao, isError: kitsVariacaoErro } = useKitsVariacao(temKitVariacao);
  const { data: kitsVinculados, isError: kitsVinculadosErro } = useKitsVinculadosOrg();
  const kitPorCodigo = useMemo(() => new Map((kitsVariacao ?? []).map((k) => [k.codigoPaiKit, k])), [kitsVariacao]);
  // Kit com variação encerrado sai de Publicados (itens fechados no ML); segue no bloco "Kits com variação" da base.
  const publicados = useMemo(
    () => publicadosTodos.filter((p) => kitPorCodigo.get(p.codigoPai)?.status !== 'encerrado'),
    [publicadosTodos, kitPorCodigo],
  );
  const [criarKitVariacaoDe, setCriarKitVariacaoDe] = useState<string | null>(null);
  // A linha guarda a família mais antiga do anúncio (dedupe): cores incluídas depois só existem na canônica, que é
  // também a única que a edge aceita como base (`base_desatualizada`).
  // Só a resposta do último clique vale (fechar também invalida): uma leitura atrasada não troca a base nem reabre.
  const pedidoKitVariacao = useRef(0);
  async function abrirKitVariacao(codigoPai: string) {
    const pedido = ++pedidoKitVariacao.current;
    try {
      const id = await fetchBaseCanonicaId(codigoPai);
      if (pedido === pedidoKitVariacao.current) setCriarKitVariacaoDe(id);
    } catch (e) {
      if (pedido === pedidoKitVariacao.current) toast.error('Não foi possível abrir o kit', { description: (e as Error).message });
    }
  }
  const [kitGerenciado, setKitGerenciado] = useState<KitVariacaoResumo | null>(null);
  // id da família aberta no DialogFiscalProduto (T13) — null = fechado. Fila vazia: edição
  // single a partir do badge, sem "salvar e próximo" (isso é o fluxo em lote do Estoque).
  const [fiscalAberto, setFiscalAberto] = useState<string | null>(null);

  // Produto-alvo do diálogo "Criar kit" (ADR-0151) — null = fechado. A família completa (com
  // custo/peso/dimensões/foto/estoque, que PublicadoItem não carrega) é buscada sob demanda.
  const [kitAlvo, setKitAlvo] = useState<{ familiaId: string; codigoPai: string; precoAtual: number } | null>(null);
  const { data: familiaKitAlvo } = useFamilia(kitAlvo?.familiaId ?? '', !!kitAlvo);

  // Diálogo de criação de Kit Virtual (ADR-0154) — aberto pelo botão da página (refazerDeKit
  // null, diálogo em branco) ou por "Refazer kit" (encerra o kit atual e reabre este mesmo
  // diálogo pré-preenchido com os componentes/título/descrição/desconto/foto antigos, D-8).
  const [criarKitVirtualAberto, setCriarKitVirtualAberto] = useState(false);
  const [refazendoKitId, setRefazendoKitId] = useState<string | null>(null);
  const [refazerDeKit, setRefazerDeKit] = useState<KitVirtualParaRefazer | null>(null);

  const [periodo, setPeriodo] = useState<Periodo>(MES_ATUAL);
  const janela = useMemo(() => resolverJanela(periodo), [periodo]);
  // Fonte única dos KPIs: tabela ml_vendas (ADR-0038) — mesmo número que Faturamento e Financeiro.
  // Via useResumoVendas (não calcularResumo direto): é ele que passa o mapa canônico, sem o qual as
  // vendas do anúncio de catálogo somem da linha do anúncio dono (ver anuncio-canonico.ts).
  const { resumo, isFetching: fetchingMetricas, erroMensagem, refetch: refetchMetricas, canonicoPronto } = useResumoVendas(janela, canalAtivo);
  const markupPct = resumo.markup;

  // Estado da tela (filtro/ordenação/página/tamanho) vive na URL: ao abrir um
  // detalhe e voltar (back), o navegador restaura tudo. Setters usam replace para
  // não empilhar histórico a cada tecla. Mudar filtro/ordenação volta à página 1.
  const [searchParams, setSearchParams] = useSearchParams();
  const { filtro, ord, pagina, tamanho, view: viewId } = useMemo(() => paramsParaEstado(searchParams), [searchParams]);
  // Preserva filtros/ordem/página na URL: voltar para Anúncios só apaga `aba` (revisão Grok).
  const irParaOperacoes = () => setSearchParams((prev) => { const p = new URLSearchParams(prev); p.set('aba', 'operacoes'); return p; }, { replace: true });
  const [removendoId, setRemovendoId] = useState<string | null>(null);
  const [republicandoId, setRepublicandoId] = useState<string | null>(null);
  const [pausandoId, setPausandoId] = useState<string | null>(null);
  const [retentandoCatalogoId, setRetentandoCatalogoId] = useState<string | null>(null);
  const [migrandoId, setMigrandoId] = useState<string | null>(null);

  const aplicar = useCallback(
    (mudanca: (atual: EstadoPublicados) => Partial<EstadoPublicados>) => {
      setSearchParams(
        (prev) => {
          const atual = paramsParaEstado(prev);
          return estadoParaParams({ ...atual, ...mudanca(atual) });
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const setFiltro = useCallback(
    (updater: (f: FiltroPublicados) => FiltroPublicados) =>
      aplicar((a) => ({ filtro: updater(a.filtro), pagina: 1 })),
    [aplicar],
  );

  // Clicar na coluna alterna só entre A→Z e Z→A. Coluna nova começa em asc (A→Z).
  const ordenarPor = (coluna: ColunaOrdenavel) =>
    aplicar((a) => ({
      ord:
        a.ord?.coluna === coluna
          ? { coluna, dir: a.ord.dir === 'asc' ? 'desc' : 'asc' }
          : { coluna, dir: 'asc' },
      pagina: 1,
    }));

  // Desabilita só a linha em remoção (não todas).
  const handleRemover = async (familiaId: string) => {
    setRemovendoId(familiaId);
    try {
      await removerAsync(familiaId);
      toast.success('Removido do PubliAI e encerrado no Mercado Livre');
    } catch (err) {
      toast.error('Falha ao remover', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setRemovendoId((s) => (s === familiaId ? null : s));
    }
  };

  const handleRepublicar = async (familiaId: string) => {
    setRepublicandoId(familiaId);
    try {
      const { lote_id } = await prepararRepublicarAsync(familiaId);
      toast.success('Itens pausados; família pronta para republicar');
      navigate(`/revisao/${lote_id}`);
    } catch (err) {
      toast.error('Falha ao preparar republicação', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setRepublicandoId((s) => (s === familiaId ? null : s));
    }
  };

  // Desabilita só a linha em pausa/reativação (não todas).
  const handlePausarReativar = async (item: PublicadoItem, novoStatus: 'ativo' | 'pausado') => {
    const { mlItemId } = item;
    setPausandoId(mlItemId);
    try {
      const { total, falhas } = await pausarReativarAsync({ mlItemIds: alvosStatus(item), status: novoStatus });
      if (falhas.length === 0) {
        toast.success(novoStatus === 'pausado' ? 'Anúncio pausado' : 'Anúncio reativado');
      } else {
        const verbo = novoStatus === 'pausado' ? 'pausados' : 'reativados';
        toast.error(`${total - falhas.length} de ${total} SKUs ${verbo}`, {
          description: [...new Set(falhas.map((f) => f.erro))].join(' · '),
        });
      }
    } catch (err) {
      toast.error(novoStatus === 'pausado' ? 'Falha ao pausar' : 'Falha ao reativar', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setPausandoId((s) => (s === mlItemId ? null : s));
    }
  };

  const handleRetentarCatalogo = (familiaId: string) => {
    setRetentandoCatalogoId(familiaId);
    retentarCatalogoMut(familiaId, {
      // "recarregue" não é gentileza: a invalidação do react-query acontece AGORA e o worker só roda
      // 60s depois, então a tela não reflete o resultado sozinha (sem polling, e o botão Atualizar
      // não refaz esta query). Sem essa frase o operador fica sem retorno nenhum — a retentativa
      // manual também não manda Telegram, de propósito.
      onSuccess: () => toast.success('Vínculo de catálogo re-enfileirado', {
        description: 'Resultado em ~1 minuto — recarregue a tela para ver.',
      }),
      onError: (err) =>
        toast.error('Falha ao retentar catálogo', {
          description: err instanceof Error ? err.message : String(err),
        }),
      onSettled: () => setRetentandoCatalogoId(null),
    });
  };

  // Migração "preço por variação" é irreversível no ML — erro 400 (recusa com motivo) ou 502
  // (pode ter começado) chegam ambos como err.message (chamarEdge lê json.erro em qualquer
  // status não-2xx), e o texto de ambos já é feito pra ir direto pro operador.
  const handleMigrarPrecoPorVariacao = async (familiaId: string) => {
    setMigrandoId(familiaId);
    try {
      await migrarPrecoPorVariacaoMutAsync(familiaId);
      toast.success('Migração pedida ao Mercado Livre. Você será avisado quando terminar.');
    } catch (err) {
      toast.error('Falha ao migrar', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setMigrandoId((s) => (s === familiaId ? null : s));
    }
  };

  // ADR-0154 D-8: encerra o kit no ML e reabre o diálogo de criação PRÉ-PREENCHIDO com os
  // componentes/título/descrição/desconto/foto do kit antigo — nunca chama
  // `carregarKitVirtualParaRefazer` antes do encerrar ter sucesso (prefillAposEncerrarKitVirtual
  // garante essa ordem: kit velho encerrado no ML antes de o novo poder ser publicado).
  const handleRefazerKit = async (kitId: string) => {
    setRefazendoKitId(kitId);
    try {
      const r = await refazerKitMutAsync(kitId);
      if (!r.ok) {
        toast.error('Falha ao encerrar kit', { description: r.mensagem ?? r.motivo ?? 'Motivo não informado.' });
        return;
      }
      // O kit JÁ foi encerrado no ML neste ponto (r.ok true) — uma falha daqui em diante é só na
      // releitura dos componentes antigos, não desfaz o encerramento. Catch próprio para não
      // reaproveitar a mensagem "Falha ao encerrar kit" (que diria o oposto do que aconteceu).
      let prefill: Awaited<ReturnType<typeof prefillAposEncerrarKitVirtual>>;
      try {
        prefill = await prefillAposEncerrarKitVirtual(kitId, r, carregarKitVirtualParaRefazer);
      } catch (err) {
        toast.warning('Kit encerrado no Mercado Livre — falha ao carregar os dados para refazer, monte do zero', {
          description: err instanceof Error ? err.message : String(err),
        });
        setRefazerDeKit(null);
        setCriarKitVirtualAberto(true);
        return;
      }
      if (prefill?.dadosParaPrefill) {
        const total = prefill.dadosParaPrefill.componentes.length + prefill.componentesNaoRecuperados;
        if (prefill.componentesNaoRecuperados > 0) {
          toast.warning(
            `Kit encerrado — recuperamos ${prefill.dadosParaPrefill.componentes.length} de ${total} componentes antigos`,
            { description: 'Confira a composição antes de publicar.' },
          );
        } else {
          toast.success('Kit encerrado — kit anterior carregado, ajuste e publique');
        }
      } else {
        toast.warning('Kit encerrado — não foi possível recuperar o kit anterior, monte do zero', {
          description: prefill?.mensagemCarregarFalhou,
        });
      }
      setRefazerDeKit(prefill?.dadosParaPrefill ?? null);
      setCriarKitVirtualAberto(true);
    } catch (err) {
      toast.error('Falha ao encerrar kit', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setRefazendoKitId((s) => (s === kitId ? null : s));
    }
  };

  // Só encerra no ML — sem reabrir o diálogo de criação (isso é o Refazer).
  const handleEncerrarKit = async (kitId: string) => {
    setRefazendoKitId(kitId);
    try {
      const r = await refazerKitMutAsync(kitId);
      if (r.ok) toast.success('Kit encerrado no Mercado Livre');
      else toast.error('Falha ao encerrar kit', { description: r.mensagem ?? r.motivo ?? 'Motivo não informado.' });
    } catch (err) {
      toast.error('Falha ao encerrar kit', { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setRefazendoKitId((s) => (s === kitId ? null : s));
    }
  };

  const handleCriarKit = (item: PublicadoItem) =>
    setKitAlvo({
      // ADR-0185 D-3: a vigente — preview e `familia_base_id` saem da mesma família.
      familiaId: item.familiaIdVigente ?? item.familiaId,
      codigoPai: item.codigoPai,
      // Preço de venda real (o mesmo da coluna "Preço atual"/"Preço publicado"), não o mínimo
      // líquido de `variacoes.preco` — ver baseParaKit. Em promoção, o preço "de": o kit não
      // herda um desconto temporário do anúncio (Diego, 15/11).
      precoAtual: item.precoOriginal ?? item.precoAtual ?? item.precoPublicacao,
    });

  const { data: kitsExistentesRows } = useKitsDoProduto(kitAlvo?.codigoPai ?? '', !!kitAlvo);

  // Merge status ao vivo (memoizado: só recomputa quando publicados/statusData mudam,
  // não a cada tecla na busca).
  const merged: PublicadoItem[] = useMemo(() => {
    const statusMap = new Map((statusData?.itens ?? []).map((s) => [s.ml_item_id, s]));
    const vendasPorItem = resumo.porItem;
    return publicados.map((item) => {
      const s = agregarStatusUP(
        statusMap.get(item.mlItemId),
        (item.mlItemIdsUP ?? []).flatMap((id) => statusMap.get(id) ?? []),
      );
      const v = vendasDoAnuncio(vendasPorItem, item.mlItemId, item.mlItemIdsUP);
      // Sem o mapa canônico assentado, as vendas do anúncio de catálogo ainda estão na chave do
      // MLB de catálogo: a linha do anúncio dono mostraria só a fatia própria e depois saltaria
      // (ex.: 45 → 82 unid). Segura em "—" até o mapa resolver — vale só para as colunas por
      // anúncio; os KPIs do topo não dependem do mapa e seguem aparecendo.
      const comVendas = canonicoPronto
        ? { unidadesVendidas: v?.unidades ?? null, valorVendido: v?.valor ?? null }
        : { unidadesVendidas: null, valorVendido: null };
      return s
        ? { ...item, canal: s.canal ?? 'mercado_livre', status: s.status, estoque: s.estoque, precoAtual: s.preco, precoOriginal: s.precoOriginal ?? null, variacoesEmPromocao: s.variacoesEmPromocao, motivo: s.motivo, listingType: s.listingType ?? null, ...comVendas }
        : { ...item, status: 'indisponivel' as StatusPublicado, ...comVendas };
    });
  }, [publicados, statusData, resumo, canonicoPronto]);

  // Recorte da tela pelo canal global (D2/D3). Contadores por canal para as tabs.
  const contadoresCanal = useMemo(() => {
    const m: Record<string, number> = {};
    for (const i of merged) {
      const c = i.canal ?? 'mercado_livre';
      m[c] = (m[c] ?? 0) + 1;
    }
    return m;
  }, [merged]);
  const doCanal = useMemo(
    () => (canalAtivo === 'todos' ? merged : merged.filter((i) => (i.canal ?? 'mercado_livre') === canalAtivo)),
    [merged, canalAtivo],
  );

  const totalModerados = useMemo(
    () => doCanal.filter((i) => i.status === 'moderado').length,
    [doCanal],
  );
  // Publicação incompleta conta sobre `doCanal` (mesma base do banner de moderados): o filtro de
  // canal já se aplica, e o contador tem que bater com o que a lista mostra ao clicar.
  const totalIncompletos = useMemo(
    () => doCanal.filter((i) => i.publicacaoIncompleta).length,
    [doCanal],
  );

  const totalSemCatalogo = useMemo(
    () => doCanal.filter((i) => i.catalogRetentavel).length,
    [doCanal],
  );

  // Índice de kits: undefined enquanto carrega ou falhou (filtro não esconde nada, sem badges).
  const indiceDeKits = useMemo(
    () => indiceKitsDaTela(doCanal, kitsVinculados, kitsVariacao, modulos ? temKitVariacao : undefined),
    [doCanal, kitsVinculados, kitsVariacao, modulos, temKitVariacao],
  );
  // Módulos ainda carregando: não descarta ?comkit=1 (o índice undefined já impede esconder linhas).
  // `filtro` é recriado a cada mudança de URL (página/ordem também): a chave estável evita refiltrar e
  // recontar as facetas ao paginar, ordenar ou a cada render (revisão Codex F1).
  const chaveFiltroTela = JSON.stringify(filtro);
  const kitEfetivoChave = modulos ? temKitVariacao : true;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const filtroKit = useMemo(() => filtroKitEfetivo(filtro.kit, kitEfetivoChave), [chaveFiltroTela, kitEfetivoChave]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const filtroDaTela = useMemo(() => ({ ...filtro, kit: filtroKit }), [chaveFiltroTela, filtroKit]);
  // Views salvas (ADR-0218 F3): aba ativa vem de `view=<id>`; "modificada" compara a chave canônica.
  const { data: views = [], isSuccess: viewsCarregadas } = usePublicadosViews();
  const mutViews = useMutacoesViews();
  const somenteLeituraSuporte = useSupportStore((s) => s.context?.scope === 'read');
  const viewAtiva = views.find((v) => v.id === viewId) ?? null;
  const configAtual = configDoEstado({ filtro, ord, pagina, tamanho }, exibicao);
  const viewModificada = chaveConfig(configAtual, kitEfetivoChave, colunaDisponivel)
    !== chaveConfig(viewAtiva?.config ?? CONFIG_PADRAO, kitEfetivoChave, colunaDisponivel);
  // URL viva para callbacks assíncronos (duplicar/criar/apagar): o `prev` do setSearchParams é o da
  // renderização em que o callback nasceu e restauraria uma busca digitada durante a gravação.
  const urlViva = useRef(searchParams);
  useEffect(() => { urlViva.current = searchParams; }, [searchParams]);
  // Troca só os parâmetros de estado: busca, aba e deep links (kit=) ficam.
  // Atualiza urlViva já na escrita: dois escritores no mesmo ciclo (limpeza + volta ao Padrão) não se desfazem.
  const navegar = useCallback((next: URLSearchParams) => {
    urlViva.current = next;
    setSearchParams(next, { replace: true });
  }, [setSearchParams]);
  const aplicarConfig = useCallback((cfg: ConfigView, id: string | null) => {
    navegar(paramsComView(urlViva.current, cfg, id));
    setExibicao(cfg.exibicao);
  }, [navegar]);
  const marcarView = useCallback((id: string | null) => {
    const n = new URLSearchParams(urlViva.current);
    if (id) n.set('view', id); else n.delete('view');
    navegar(n);
  }, [navegar]);
  const abrirView = useCallback((id: string | null) => {
    const cfg = id ? views.find((v) => v.id === id)?.config : CONFIG_PADRAO;
    if (cfg) aplicarConfig(cfg, id);
  }, [views, aplicarConfig]);
  // View apagada (ou de outra org) na URL: tira só o `view`, o resto da tela fica.
  useEffect(() => {
    if (viewsCarregadas && viewId && !viewAtiva) marcarView(null);
  }, [viewsCarregadas, viewId, viewAtiva, marcarView]);
  // Na montagem, uma vez. A URL é a verdade dos filtros (view limpa até o padrão fica só `view=<id>` e
  // não pode voltar a filtrar no reload): link de view só traz as colunas, se a sessão não tem as suas.
  // Sem nenhum estado, abre a favorita — exceto com deep link `kit=`, cujo efeito também mexe na URL.
  const urlInicial = useRef(searchParams);
  const montagemDecidida = useRef(false);
  useEffect(() => {
    if (montagemDecidida.current || !viewsCarregadas) return;
    montagemDecidida.current = true;
    const sp = urlInicial.current;
    const idUrl = sp.get('view');
    if (idUrl) {
      const v = views.find((x) => x.id === idUrl);
      if (v && !exibicaoNaSessao.current) setExibicao(v.config.exibicao);
      return;
    }
    const fav = views.find((v) => v.favorita);
    if (fav && !sp.has('kit') && semEstadoDeView(sp) && semEstadoDeView(searchParams)) abrirView(fav.id);
  }, [viewsCarregadas, views, abrirView, searchParams]);
  const avisarErro = (e: unknown) => toast.error((e as Error).message);
  const salvarView = () => {
    if (!viewAtiva) return;
    mutViews.atualizar.mutate({ id: viewAtiva.id, config: configAtual }, {
      onSuccess: () => toast.success(`View “${viewAtiva.nome}” salva.`), onError: avisarErro,
    });
  };
  const salvarViewComo = async (nome: string) => {
    const id = await mutViews.criar.mutateAsync({ nome, config: configAtual });
    marcarView(id);
    toast.success(`View “${nome}” criada.`);
  };
  const duplicarView = (id: string) => {
    const v = views.find((x) => x.id === id);
    if (!v) return;
    mutViews.criar.mutate({ nome: nomeDeCopia(v.nome, views.map((x) => x.nome)), config: v.config }, {
      onSuccess: (novo) => aplicarConfig(v.config, novo), onError: avisarErro,
    });
  };
  const apagarView = (id: string) => {
    const eraAtiva = id === viewId;
    // Decide na conclusão: se o operador já abriu outra view, ela fica. Sem `view` na URL = o refetch já
    // tirou o id apagado (efeito de limpeza), e a tela ainda tem os filtros dele: volta para a Padrão.
    mutViews.apagar.mutate(id, {
      onSuccess: () => {
        const naUrl = urlViva.current.get('view');
        if (naUrl === id || (eraAtiva && naUrl === null)) abrirView(null);
      },
      onError: avisarErro,
    });
  };
  const soModerado = filtro.status?.valores.length === 1 && filtro.status.valores[0] === 'moderado' && !filtro.status.negar;
  // Módulos em erro também deixa o índice sem fechar ("não sei", ADR-0153 D5): avisa em vez de mostrar tudo calado.
  const kitsFalhou = !indiceDeKits && (kitsVinculadosErro || (temKitVariacao && kitsVariacaoErro) || (modulos === undefined && modulosErro));
  const itensExibidos = useMemo(
    () => ordenarPublicados(filtrarPublicados(doCanal, filtroDaTela, indiceDeKits), ord),
    [doCanal, filtroDaTela, ord, indiceDeKits],
  );
  const pag = useMemo(() => paginar(itensExibidos, pagina, tamanho), [itensExibidos, pagina, tamanho]);

  // ADR-0200 (adendo 08/11): depois de criar, montar mais ou desmontar, leva à linha da base: na página atual,
  // em outra página do mesmo filtro, pela busca do código, ou (base fora da lista) abre o Gerenciar kit.
  const focoPedido = useFocoKitStore((st) => st.alvo);
  const limparFoco = useFocoKitStore((st) => st.limpar);
  const [focoLinha, setFocoLinha] = useState<{ mlItemId: string; seq: number } | null>(null);
  useEffect(() => {
    if (!focoPedido || loadingPublicados) return;
    const ehBase = (i: PublicadoItem) => i.codigoPai === focoPedido.codigoPaiBase && !i.publicacaoIncompleta && !i.ehKitVirtual;
    const naPagina = pag.itensPagina.find(ehBase);
    if (naPagina) {
      setFocoLinha({ mlItemId: naPagina.mlItemId, seq: focoPedido.seq });
      limparFoco();
      return;
    }
    const idx = itensExibidos.findIndex(ehBase);
    if (idx >= 0) { aplicar(() => ({ pagina: Math.floor(idx / tamanho) + 1 })); return; }
    if (doCanal.some(ehBase) && filtro.busca !== focoPedido.codigoPaiBase) {
      aplicar((a) => ({ filtro: { busca: focoPedido.codigoPaiBase, fornecedor: null, status: null, tipo: null, kit: null }, ord: a.ord, pagina: 1 }));
      return;
    }
    const kit = (kitsVariacao ?? []).find((k) => k.id === focoPedido.kitId)
      ?? [...(kitsVariacao ?? [])].reverse().find((k) => k.codigoPaiBase === focoPedido.codigoPaiBase);
    if (kit) setKitGerenciado(kit);
    limparFoco();
  }, [focoPedido, loadingPublicados, pag.itensPagina, itensExibidos, doCanal, filtro.busca, tamanho, aplicar, kitsVariacao, limparFoco]);
  useEffect(() => {
    if (!focoLinha) return;
    // Prazo para o bloco montar (kit recém-criado chegando na releitura); o destaque em si dura 2,5 s no bloco.
    const id = setTimeout(() => setFocoLinha(null), 15_000);
    return () => clearTimeout(id);
  }, [focoLinha]);

  // Popover do Kit Virtual — "Ver na lista": leva à linha do MLB (página → troca de página → filtro trocado
  // pela busca do MLB, como o foco do kit com variação), rola, foca e destaca 5 s (Diego, 01/12: forte o bastante no tema escuro). Estado próprio: não
  // disputa o `focoPedido`. Desiste em 8 s (linha que nunca monta).
  const [alvoLinha, setAlvoLinha] = useState<{ mlItemId: string; desde: number } | null>(null);
  const [linhaDestacada, setLinhaDestacada] = useState<string | null>(null);
  useEffect(() => {
    if (!alvoLinha || loadingPublicados) return;
    const id = alvoLinha.mlItemId;
    if (Date.now() - alvoLinha.desde > 8_000) {
      toast.info('Não foi possível chegar a esse anúncio na lista.');
      setAlvoLinha(null);
      return;
    }
    const casa = (i: PublicadoItem) => i.mlItemId === id;
    if (pag.itensPagina.some(casa)) {
      const el = document.querySelector<HTMLElement>(`tr[data-ml-item-id="${CSS.escape(id)}"]`);
      if (!el) {
        const t = setTimeout(() => setAlvoLinha((a) => (a ? { ...a } : a)), 150);
        return () => clearTimeout(t);
      }
      const reduzido = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block: 'center', behavior: reduzido ? 'auto' : 'smooth' });
      el.focus({ preventScroll: true });
      setLinhaDestacada(id);
      setAlvoLinha(null);
      return;
    }
    const idx = itensExibidos.findIndex(casa);
    if (idx >= 0) { aplicar(() => ({ pagina: Math.floor(idx / tamanho) + 1 })); return; }
    if (doCanal.some(casa) && filtro.busca !== id) {
      aplicar(() => ({ filtro: { busca: id }, pagina: 1 }));
      return;
    }
    toast.info('Esse anúncio não aparece na lista deste canal.');
    setAlvoLinha(null);
  }, [alvoLinha, loadingPublicados, pag.itensPagina, itensExibidos, doCanal, filtro.busca, tamanho, aplicar]);
  useEffect(() => {
    if (!linhaDestacada) return;
    const t = setTimeout(() => setLinhaDestacada(null), 5_000);
    return () => clearTimeout(t);
  }, [linhaDestacada]);
  const verNaLista = useCallback((mlItemId: string) => setAlvoLinha({ mlItemId, desde: Date.now() }), []);

  const aoVivoPorMlb = useMemo(
    () => new Map<string, DadosAoVivo>((statusData?.itens ?? []).map((s) => [
      s.ml_item_id, { status: s.status, estoque: s.estoque, precoAtual: s.preco, listingType: s.listingType ?? null },
    ])),
    [statusData],
  );
  // Linha do popover para um anúncio da tabela (kit ou produto): MLB · tipo · preço · estoque, ML e Ver na lista.
  const linhaDoAnuncio = (row: PublicadoItem, extra: Partial<LinhaPopoverKit> = {}): LinhaPopoverKit => ({
    chave: row.mlItemId,
    titulo: formatarNomeProduto(row.titulo),
    detalhe: detalheKitVirtual(row.mlItemId, row.status ? {
      status: row.status, estoque: row.estoque ?? null, precoAtual: row.precoAtual ?? null, listingType: row.listingType ?? null,
    } : null),
    status: statusForaDoNormal(row.status),
    linkMl: row.mlPermalink ?? urlAnuncioML(row.mlItemId),
    mlItemIdDestino: row.mlItemId,
    ...extra,
  });
  // Anúncio do ML (não kit virtual, concluído) de cada código pai — destino dos popovers de kit vinculado/variação.
  const anuncioPorCodigo = useMemo(() => {
    const m = new Map<string, PublicadoItem>();
    for (const i of merged) {
      if (i.ehKitVirtual || i.publicacaoIncompleta || (i.canal ?? 'mercado_livre') !== 'mercado_livre') continue;
      if (!m.has(i.codigoPai)) m.set(i.codigoPai, i);
    }
    return m;
  }, [merged]);
  const pillEstado = (estado: EstadoKit): ReactNode => (estado === 'normal' ? undefined : (
    <StatusPill tone={estado === 'falha' ? 'danger' : 'warning'}>{PALAVRA_ESTADO_KIT[estado].replace(/^./, (c) => c.toUpperCase())}</StatusPill>
  ));
  const linhaDoKit = (codigoKit: string, quantidade: number, estado: EstadoKit, rotulo: string, link: string | null): LinhaPopoverKit => {
    const row = anuncioPorCodigo.get(codigoKit);
    if (row) return linhaDoAnuncio(row, { chave: codigoKit, quantidade, ...(estado !== 'normal' && { status: pillEstado(estado) }), linkMl: link ?? row.mlPermalink ?? urlAnuncioML(row.mlItemId) });
    return { chave: codigoKit, quantidade, titulo: rotulo, detalhe: [codigoKit, 'ainda sem anúncio na lista'], status: pillEstado(estado), linkMl: link, semAnuncio: true };
  };
  const linhaDaBase = (codigoBase: string | null | undefined): LinhaPopoverKit[] => {
    if (!codigoBase) return [];
    const row = anuncioPorCodigo.get(codigoBase);
    return [row ? linhaDoAnuncio(row) : { chave: codigoBase, titulo: `Código ${codigoBase}`, detalhe: ['produto-base fora da lista'], semAnuncio: true }];
  };
  const popover = (titulo: string, linhas: LinhaPopoverKit[]) => (gatilho: ReactElement) => (
    <PopoverKitVirtual titulo={titulo} onVerNaLista={verNaLista} linhas={linhas}>{gatilho}</PopoverKitVirtual>
  );
  /** Badges de kit da linha do produto: cada marca abre a lista dos seus kits (ou do produto-base, no kit). */
  const popoverDaMarca = (item: PublicadoItem) => (m: MarcaKit): ((gatilho: ReactElement) => ReactNode) | null => {
    if (m.tipo === 'virtual' && m.papel === 'tem') {
      return popover('Kits virtuais com este produto', kitsVirtuaisDoProduto(merged, item.codigoPai).map(({ kit, quantidade }) => linhaDoAnuncio(kit, { quantidade })));
    }
    if (m.tipo === 'vinculado' && m.papel === 'tem') {
      return popover('Kits vinculados deste produto', kitsVinculadosDaBase(kitsVinculados ?? [], item.codigoPai).map(({ kit, estado }) =>
        linhaDoKit(kit.codigoPai, kit.multiplicador, estado, `Kit ${kit.multiplicador} unidades`, kit.mlPermalink)));
    }
    if (m.tipo === 'variacao' && m.papel === 'tem') {
      return popover('Kits com variação deste produto', kitsVariacaoDaBase(kitsVariacao ?? [], item.codigoPai).map(({ kit, estado }) =>
        linhaDoKit(kit.codigoPaiKit, kit.pecasPorKit, estado, `Kit ${kit.pecasPorKit} peças`, kit.permalink ?? null)));
    }
    if (m.tipo === 'vinculado' && m.papel === 'e') return popover('Produto-base deste kit', linhaDaBase(item.kitBaseCodigoPai));
    if (m.tipo === 'variacao' && m.papel === 'e') return popover('Produto-base deste kit', linhaDaBase(kitPorCodigo.get(item.codigoPai)?.codigoPaiBase));
    return null;
  };
  const popoverDoKit = (kit: PublicadoItem) => (gatilho: ReactElement) => (
    <PopoverKitVirtual
      titulo="Produtos deste kit"
      onVerNaLista={verNaLista}
      linhas={componentesDoKitVirtual(merged, kit).map(({ chave, componente: c, destino }) => {
        const dados = dadosDoComponente(c, destino, aoVivoPorMlb);
        const mlb = c.itemExternoId ?? destino?.mlItemId ?? null;
        return {
          chave,
          quantidade: c.quantidade,
          titulo: destino ? formatarNomeProduto(destino.titulo) : `Código ${c.codigo ?? c.codigoPai ?? '—'}`,
          detalhe: destino
            ? [...detalheKitVirtual(mlb, dados).slice(0, 1), ...(c.codigo ? [`SKU ${c.codigo}`] : []), ...detalheKitVirtual(null, dados)]
            : [...(mlb ? [mlb] : []), 'sem anúncio no PubliAI'],
          status: statusForaDoNormal(dados?.status),
          linkMl: c.itemExternoId ? urlAnuncioML(c.itemExternoId)
            : c.userProductId ? `https://www.mercadolivre.com.br/up/${c.userProductId}`
            : destino?.mlPermalink ?? null,
          mlItemIdDestino: destino?.mlItemId ?? null,
          semAnuncio: !destino,
        };
      })}
    >
      {gatilho}
    </PopoverKitVirtual>
  );

  // Link do aviso de transferência travada (`?kit=<id>`): abre o Gerenciar kit direto e tira o parâmetro.
  const kitDoLink = searchParams.get('kit');
  useEffect(() => {
    if (!kitDoLink || !kitsVariacao) return;
    const kit = kitsVariacao.find((k) => k.id === kitDoLink);
    if (kit) setKitGerenciado(kit);
    setSearchParams((prev) => { const p = new URLSearchParams(prev); p.delete('kit'); return p; }, { replace: true });
  }, [kitDoLink, kitsVariacao, setSearchParams]);

  // ADR-0174 emenda: seleção em massa (pausar/reativar). Sobrevive a paginar/ordenar; zera só quando o
  // FILTRO muda. `filtro` é recriado a cada mudança de searchParams (inclusive página/ordem), então a
  // dependência é a representação estável.
  const [selecao, setSelecao] = useState<Set<string>>(new Set());
  const [previewAcao, setPreviewAcao] = useState<AcaoStatus | null>(null);
  const [acompanhando, setAcompanhando] = useState<string | null>(null);
  useAcompanharOperacao(acompanhando);
  const chaveFiltro = JSON.stringify(filtro);
  useEffect(() => { setSelecao(new Set()); }, [chaveFiltro]);
  const selecionaveis = useMemo(() => itensExibidos.filter((i) => !motivoNaoSelecionavel(i)), [itensExibidos]);
  const itensSelecionados = useMemo(() => itensExibidos.filter((i) => selecao.has(i.mlItemId)), [itensExibidos, selecao]);
  const { ativos, pausados } = separarSelecao(itensSelecionados);
  // I5: reajuste vale para ativos e pausados. UP manda a FAMÍLIA (o servidor expande em todos os SKUs);
  // Legacy manda o MLB (a família expandiria partições do split que não foram selecionadas).
  const [reajuste, setReajuste] = useState<{ pedido: PedidoPreviewReajuste | null } | null>(null);
  // ADR-0196 emenda 2026-11-15: linhas do "Atacado (N)" (seleção) ou do clique no selo (uma linha).
  const [atacadoAlvo, setAtacadoAlvo] = useState<PublicadoItem[] | null>(null);
  const planoSelecaoAtacado = useMemo(() => planejarAtacado(itensSelecionados, merged), [itensSelecionados, merged]);
  const planoAtacado = useMemo(() => (atacadoAlvo ? planejarAtacado(atacadoAlvo, merged) : null), [atacadoAlvo, merged]);
  const pedidoReajuste = (): Omit<PedidoPreviewReajuste, 'ajuste'> => {
    const alvo = itensSelecionados.filter((i) => i.status === 'ativo' || i.status === 'pausado');
    return {
      familias: [...new Set(alvo.filter((i) => i.userProducts).map((i) => i.familiaId))],
      ml_item_ids: alvo.filter((i) => !i.userProducts).map((i) => i.mlItemId),
    };
  };
  const topoRef = useRef<HTMLDivElement>(null);

  const irPara = (p: number) => {
    aplicar(() => ({ pagina: p }));
    topoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const setTamanho = (n: number) => aplicar(() => ({ tamanho: n, pagina: 1 }));

  const limparFiltros = () =>
    aplicar((a) => ({ filtro: {}, pagina: 1, ord: a.ord, tamanho: a.tamanho }));

  // Opções das facetas (ADR-0218): valores existentes ∪ valores já marcados (link antigo/view salva
  // com fornecedor que sumiu continua visível no popover, com contagem 0, para poder desmarcar).
  const opcoesTexto = (existentes: string[], marcados: string[] | undefined) =>
    Array.from(new Set([...existentes, ...(marcados ?? [])]))
      .sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }))
      .map((v) => ({ valor: v, rotulo: v }));
  const fornecedores = useMemo(
    () => opcoesTexto(publicados.map((i) => i.fornecedor).filter(Boolean) as string[], filtro.fornecedor?.valores),
    [publicados, filtro.fornecedor],
  );
  // Tipo = rótulo exibido (categoria real do ML, ou "Outro").
  const tipos = useMemo(
    () => opcoesTexto(publicados.map(rotuloTipo), filtro.tipo?.valores),
    [publicados, filtro.tipo],
  );
  // Contagem por opção sobre a mesma base da tabela (doCanal), sem a própria faceta.
  const contagens = useMemo(() => ({
    fornecedor: contarFaceta(doCanal, filtroDaTela, 'fornecedor', indiceDeKits),
    status: contarFaceta(doCanal, filtroDaTela, 'status', indiceDeKits),
    tipo: contarFaceta(doCanal, filtroDaTela, 'tipo', indiceDeKits),
    // Sem índice de kits não há número confiável: a faceta Kits fica sem contagem.
    kit: indiceDeKits ? contarFaceta(doCanal, filtroDaTela, 'kit', indiceDeKits) : undefined,
    atacado: contarFaceta(doCanal, filtroDaTela, 'atacado', indiceDeKits),
  }), [doCanal, filtroDaTela, indiceDeKits]);
  const temFiltro = !!filtro.busca?.trim() || !!filtro.somenteEncalhados || !!filtro.somenteIncompletos
    || !!filtro.somenteSemCatalogo || (['fornecedor', 'status', 'tipo', 'kit', 'atacado'] as const).some((k) => filtroAtivo(filtro[k]));

  // Exportação: monta o relatório do estado atual (filtrado/ordenado). Quando o
  // usuário pede "linhas expandidas", busca as famílias dos itens exibidos para
  // incluir o resumo de viabilidade (preço de publicação, custo, markup, concorrência).
  const montarRelatorio = async (config: ExportConfig): Promise<ReportData> => {
    let viabilidades: Map<string, ResumoViabilidade> | undefined;
    if (config.expandido) {
      viabilidades = new Map();
      await Promise.all(
        itensExibidos.map(async (it) => {
          try {
            const familia = await fetchFamiliaComCustoRecente(it.familiaId);
            viabilidades!.set(it.familiaId, resumoViabilidade(familia, it.precoAtual ?? it.precoPublicacao));
          } catch {
            // item sem família acessível → fica sem sublinha de viabilidade
          }
        }),
      );
    }
    return buildPublicadosReport({
      itens: itensExibidos,
      todosItens: doCanal,
      totais: { faturamento: resumo.bruto, unidades: resumo.unidades, pedidos: resumo.pedidos },
      liquido: resumo.liquido,
      markupPct,
      lucro: resumo.lucro,
      filtro,
      periodo,
      config,
      viabilidades,
    });
  };

  // 1ª carga espera o status ao vivo: sem ele o "Preço atual" mostraria o cheio e depois saltaria
  // para o promocional. Refetch ("Atualizar") mantém a tabela com o spinner do botão.
  if (loadingPublicados || (!statusData && fetchingStatus)) {
    return (
      <div className="p-4 sm:p-6">
        {abas}
        <CarregandoMarca rotulo="Carregando" mensagem="Lendo preços e status no Mercado Livre…" />
      </div>
    );
  }

  if (erroPublicados) {
    return (
      <div className="p-4 sm:p-6">
        {abas}
        <div className="text-sm text-destructive">Erro ao carregar: {(erroPublicados as Error).message}</div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title="Publicados"
        actions={
          <div className="flex items-center gap-2">
            {publicados.length > 0 && (
              <BotaoExportar temExpansao temKpis montarReport={montarRelatorio} />
            )}
            <BotaoPedidosAgentes
              onAprovado={(id) => {
                setAcompanhando(id);
                toast.success('Alteração de preço iniciada', { action: { label: 'Ver em Operações', onClick: () => irParaOperacoes() } });
              }}
            />
            {isAdmin && (
              <Button variant="outline" size="sm" onClick={() => setCriarKitVirtualAberto(true)}>
                <Boxes className="mr-1.5 h-4 w-4" />
                Criar kit virtual
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => { refetchStatus(); refetchMetricas(); }}
              disabled={fetchingStatus || fetchingMetricas}
            >
              <RefreshCw className={cn('mr-1.5 h-4 w-4', (fetchingStatus || fetchingMetricas) && 'animate-spin')} />
              {fetchingStatus || fetchingMetricas ? 'Atualizando…' : 'Atualizar'}
            </Button>
          </div>
        }
      />

      {abas}

      <CanalTabs
        canal={canalAtivo}
        onCanal={setCanal}
        habilitados={habilitados}
        contadores={contadoresCanal}
        className="mb-4"
      />

      {/* Banner sem credencial ML */}
      {statusData?.semCredencialML && (
        <div className="mb-4 rounded-md border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-enter">
          Conecte sua conta ML nas Configurações para ver o status ao vivo.
        </div>
      )}

      {/* Publicação incompleta (incidente 2026-09-10): anúncio vivo no ML que o app não concluiu.
          Vermelho e acima do banner de moderados — é risco de venda sem baixa de estoque, não aviso. */}
      {totalIncompletos > 0 && (
        <button
          type="button"
          onClick={() => setFiltro((f) => ({ ...f, somenteIncompletos: !f.somenteIncompletos }))}
          aria-pressed={!!filtro.somenteIncompletos}
          className={cn(
            'mb-4 flex w-full items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-left text-sm text-destructive transition-colors hover:bg-destructive/20 motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-enter',
            filtro.somenteIncompletos && 'ring-2 ring-destructive/50',
          )}
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            {totalIncompletos === 1
              ? '1 publicação incompleta — o anúncio existe no Mercado Livre, mas o app não concluiu. Clique para ver.'
              : `${totalIncompletos} publicações incompletas — os anúncios existem no Mercado Livre, mas o app não concluiu. Clique para ver.`}
          </span>
          {filtro.somenteIncompletos && <span className="font-medium">• filtrando</span>}
        </button>
      )}

      {/* Banner de anúncios moderados pelo ML — clicável, filtra a lista por "Moderado" */}
      {totalModerados > 0 && (
        <button
          type="button"
          onClick={() => setFiltro((f) => ({ ...f, status: soModerado ? null : { valores: ['moderado'] } }))}
          aria-pressed={soModerado}
          className={cn(
            'mb-4 flex w-full items-center gap-2 rounded-md border border-warning/30 bg-warning/10 px-4 py-3 text-left text-sm text-warning transition-colors hover:bg-warning/20 motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-enter',
            soModerado && 'ring-2 ring-warning/50',
          )}
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            {totalModerados === 1
              ? '1 anúncio moderado pelo Mercado Livre — clique para ver.'
              : `${totalModerados} anúncios moderados pelo Mercado Livre — clique para ver.`}
          </span>
          {soModerado && <span className="font-medium">• filtrando</span>}
        </button>
      )}

      {/* Catálogo pendente (ADR-0021, adendo 2026-09-11): os que exibem "Tentar catálogo de novo" no menu ⋯ da linha. Tom
          `info`, abaixo dos outros dois: não é risco de venda perdida nem moderação — é vínculo que
          dá para tentar de novo. Sem este atalho o botão só era achado varrendo a lista linha a
          linha, e foi assim que o Centrum ficou um mês em `sem_produto` com o catálogo já ativo no
          ML. Aparece para todos; o botão em si continua restrito a admin. */}
      {totalSemCatalogo > 0 && (
        <button
          type="button"
          onClick={() => setFiltro((f) => ({ ...f, somenteSemCatalogo: !f.somenteSemCatalogo }))}
          aria-pressed={!!filtro.somenteSemCatalogo}
          className={cn(
            'mb-4 flex w-full items-center gap-2 rounded-md border border-info/30 bg-info/10 px-4 py-3 text-left text-sm text-info transition-colors hover:bg-info/20 motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-enter',
            filtro.somenteSemCatalogo && 'ring-2 ring-info/50',
          )}
        >
          <RefreshCw className="h-4 w-4 shrink-0" />
          <span>
            {/* O texto muda para não-admin: o item do menu ⋯ fica desabilitado para ele, então
                prometer "tente de novo" seria frustração desenhada. Saber que existe algo a pedir
                continua valendo — por isso o banner aparece para todos. */}
            {totalSemCatalogo === 1
              ? `1 anúncio sem vínculo de catálogo — ${isAdmin ? 'dá para tentar de novo (menu ⋯ da linha)' : 'peça a um administrador para tentar de novo'}. Clique para ver.`
              : `${totalSemCatalogo} anúncios sem vínculo de catálogo — ${isAdmin ? 'dá para tentar de novo (menu ⋯ da linha)' : 'peça a um administrador para tentar de novo'}. Clique para ver.`}
          </span>
          {filtro.somenteSemCatalogo && <span className="font-medium">• filtrando</span>}
        </button>
      )}

      {/* Anúncios fora do app (incidente 2026-09-10): confere a conta do ML contra o banco. Sob
          demanda — é ele que acha os órfãos anteriores ao guard de exclusão. Admin só: a varredura
          gasta chamadas de API e a leitura é da conta inteira, não de um produto. */}
      {isAdmin && <AnunciosOrfaos />}

      {/* Catálogo em risco (spec 2026-08-12): variações publicadas sem ficha — ML pode pausar */}
      <CatalogoEmRisco itens={itensRisco} />

      {/* Erro de remoção */}
      {erroRemover && (
        <div className="mb-4 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-enter">
          {(erroRemover as Error).message}
        </div>
      )}

      {/* Erro de pausar/reativar */}
      {erroPausar && (
        <div className="mb-4 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive motion-safe:animate-in fade-in-0 duration-(--motion-duration-state) ease-enter">
          {(erroPausar as Error).message}
        </div>
      )}

      {/* Estado vazio */}
      {publicados.length === 0 ? (
        <EmptyState
          icon={PackageOpen}
          title="Nenhum anúncio publicado ainda"
          description="Publique um lote para ver seus anúncios aqui, com status ao vivo do Mercado Livre."
          action={
            <Button asChild>
              <Link to="/lotes">Novo lote</Link>
            </Button>
          }
        />
      ) : (
        <>
          {/* Ponte para o Financeiro: líquido recebido no período (clicável) */}
          {resumo.pedidos > 0 && (
            <Link
              to="/financeiro"
              className="group mb-3 block cursor-pointer rounded-lg border bg-[image:var(--brand-gradient-soft)] px-4 py-3 shadow-sm outline-none ring-offset-background transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-ring"
            >
              {/* Empilhado como o card do Financeiro: numa linha só, o rótulo quebrava em 3 no celular. */}
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 text-success">
                  <Wallet className="h-4 w-4 shrink-0" /> Líquido das vendas<span className="hidden sm:inline"> (você recebe)</span>
                </span>
                <span className="flex shrink-0 items-center gap-0.5 text-muted-foreground">
                  Ver financeiro <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-success">{fmtBRL(resumo.liquido)}</div>
            </Link>
          )}

          {/* Dashboard de KPIs de venda */}
          <DashboardPublicados
            itens={doCanal}
            totais={{ faturamento: resumo.bruto, unidades: resumo.unidades, pedidos: resumo.pedidos }}
            periodo={periodo}
            onPeriodo={setPeriodo}
            carregando={fetchingMetricas}
            aviso={erroMensagem ? `${erroMensagem} Tente Atualizar.` : null}
            markupPct={markupPct}
            lucro={resumo.lucro}
            somenteEncalhados={filtro.somenteEncalhados}
            onToggleEncalhados={() => setFiltro((f) => ({ ...f, somenteEncalhados: !f.somenteEncalhados }))}
          />

          <AbasViews
            views={views}
            ativaId={viewAtiva?.id ?? null}
            modificada={viewModificada}
            somenteLeitura={somenteLeituraSuporte}
            salvando={mutViews.criar.isPending || mutViews.atualizar.isPending}
            onAbrir={abrirView}
            onSalvar={salvarView}
            onDescartar={() => abrirView(viewAtiva?.id ?? null)}
            onSalvarComo={salvarViewComo}
            onRenomear={async (id, nome) => { await mutViews.atualizar.mutateAsync({ id, nome }); }}
            onDuplicar={duplicarView}
            onApagar={apagarView}
            onFavoritar={(id) => mutViews.favoritar.mutate(id, { onError: avisarErro })}
          />

          {/* Filtros */}
          <div className="mb-3 flex flex-wrap gap-2">
            <Input
              placeholder="Buscar por título, código, fornecedor…"
              value={filtro.busca ?? ''}
              onChange={(e) => setFiltro((f) => ({ ...f, busca: e.target.value }))}
              className="h-8 w-full min-w-0 text-sm sm:w-[200px]"
            />

            <FiltroFacetado titulo="Fornecedor" opcoes={fornecedores} filtro={filtro.fornecedor} contagens={contagens.fornecedor}
              onChange={(v) => setFiltro((f) => ({ ...f, fornecedor: v }))} />
            <FiltroFacetado titulo="Status" opcoes={OPCOES_STATUS} filtro={filtro.status} contagens={contagens.status}
              atalhos={[{ rotulo: 'Com problema', valores: [...STATUS_PROBLEMA] }]}
              onChange={(v) => setFiltro((f) => ({ ...f, status: v as FiltroValores<StatusPublicado> | null }))} />
            <FiltroFacetado titulo="Tipo" opcoes={tipos} filtro={filtro.tipo} contagens={contagens.tipo}
              onChange={(v) => setFiltro((f) => ({ ...f, tipo: v }))} />
            <FiltroFacetado titulo="Kits" opcoes={temKitVariacao ? OPCOES_KIT : OPCOES_KIT.filter((o) => o.valor !== 'variacao')}
              filtro={filtroKit} contagens={contagens.kit}
              onChange={(v) => setFiltro((f) => ({ ...f, kit: v as FiltroValores<FiltroKit> | null }))} />
            <FiltroFacetado titulo="Atacado" opcoes={OPCOES_ATACADO} filtro={filtro.atacado} contagens={contagens.atacado}
              onChange={(v) => setFiltro((f) => ({ ...f, atacado: v as FiltroValores<FiltroAtacado> | null }))} />
            {temFiltro && (
              <Button variant="ghost" size="sm" className="h-8 px-2 text-sm text-muted-foreground" onClick={limparFiltros}>
                Limpar <X className="size-3.5" />
              </Button>
            )}
            <div className="ml-auto">
              <ExibicaoColunas
                exibicao={exibicao}
                disponivel={colunaDisponivel}
                // Edição do operador vence as colunas de um link de view que ainda está carregando.
                onChange={(e) => { exibicaoNaSessao.current = true; setExibicao(e); }}
              />
            </div>
          </div>

          {filtroKit && kitsFalhou && (
            <p role="status" className="text-xs text-muted-foreground">
              Não foi possível ler os kits. A lista está sem o filtro de kits.
            </p>
          )}

          {/* Tabela */}
          <div ref={topoRef} className="scroll-mt-6 rounded-md border">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 text-xs text-muted-foreground hover:bg-muted/50">
                  <TableHead className="w-8">
                    <Checkbox
                      aria-label={`Selecionar todos do filtro (${selecionaveis.length})`}
                      checked={selecionaveis.length > 0 && selecionaveis.every((i) => selecao.has(i.mlItemId))}
                      onCheckedChange={(v) => setSelecao(v ? new Set(selecionaveis.map((i) => i.mlItemId)) : new Set())}
                    />
                  </TableHead>
                  <ThOrdenavel coluna="titulo" label="Título" ord={ord} onOrdenar={ordenarPor} className="sticky left-0 z-10 bg-muted/50 sm:static sm:z-auto sm:bg-transparent" />
                  {colunas.map((id) => {
                    const def = defColuna(id);
                    return def.ordenavel
                      ? <ThOrdenavel key={id} coluna={def.ordenavel} label={def.rotulo} ord={ord} onOrdenar={ordenarPor} />
                      : <TableHead key={id}>{def.rotulo}</TableHead>;
                  })}
                  <TableHead>Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {itensExibidos.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={colunas.length + 3} className="py-6 text-center text-sm text-muted-foreground">
                      Nenhum resultado para os filtros aplicados.
                    </TableCell>
                  </TableRow>
                ) : (
                  pag.itensPagina.map((item) => (
                    item.publicacaoIncompleta ? (
                      <LinhaIncompleta
                        key={item.mlItemId}
                        item={item}
                        colunas={colunas}
                        onRemover={handleRemover}
                        removendo={removendo && removendoId === item.familiaId}
                      />
                    ) : item.ehKitVirtual ? (
                      <LinhaKitVirtual
                        key={item.mlItemId}
                        item={item}
                        isAdmin={isAdmin}
                        colunas={colunas}
                        onRefazer={handleRefazerKit}
                        onEncerrar={handleEncerrarKit}
                        refazendo={refazendoKit && refazendoKitId === item.kitVirtualId}
                        popoverComponentes={popoverDoKit(item)}
                        destacada={linhaDestacada === item.mlItemId}
                      />
                    ) : (
                      <LinhaTabela
                        // 1 linha = 1 anúncio. familiaId repete entre anúncios split (ADR-0048),
                        // e key duplicada deixa linhas fantasmas no DOM ao filtrar.
                        key={item.mlItemId}
                        item={item}
                        onRemover={handleRemover}
                        removendo={removendo && removendoId === item.familiaId}
                        onRepublicar={handleRepublicar}
                        republicando={preparandoRepublicar && republicandoId === item.familiaId}
                        onPausarReativar={handlePausarReativar}
                        pausando={pausandoOuReativando && pausandoId === item.mlItemId}
                        onRetentarCatalogo={handleRetentarCatalogo}
                        retentandoCatalogo={retentandoCatalogo && retentandoCatalogoId === item.familiaId}
                        isAdmin={isAdmin}
                        colunas={colunas}
                        onPreencherFiscal={setFiscalAberto}
                        temModuloEstoque={temModuloEstoque}
                        onCriarKit={handleCriarKit}
                        temKitVariacao={temKitVariacao}
                        kitVariacao={kitPorCodigo.get(item.codigoPai) ?? null}
                        kitsVariacaoDaBase={(kitsVariacao ?? []).filter((k) => k.codigoPaiBase === item.codigoPai)}
                        marcasKit={indiceDeKits?.get(item.codigoPai) ?? []}
                        onCriarKitVariacao={abrirKitVariacao}
                        onGerenciarKit={setKitGerenciado}
                        focoKit={focoLinha?.mlItemId === item.mlItemId ? focoLinha.seq : null}
                        temImagemIA={temImagemIA}
                        onMigrarPrecoPorVariacao={handleMigrarPrecoPorVariacao}
                        migrando={migrando && migrandoId === item.familiaId}
                        selecionado={selecao.has(item.mlItemId)}
                        onSelecionar={(v) => setSelecao((s) => { const n = new Set(s); if (v) n.add(item.mlItemId); else n.delete(item.mlItemId); return n; })}
                        motivoNaoSelecionavel={motivoNaoSelecionavel(item)}
                        onEditarAtacado={(i) => setAtacadoAlvo([i])}
                        popoverKit={popoverDaMarca(item)}
                        destacada={linhaDestacada === item.mlItemId}
                      />
                    )
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <BarraSelecaoPublicados
            ativos={ativos.length}
            pausados={pausados.length}
            onPausar={() => setPreviewAcao('pausar')}
            onReativar={() => setPreviewAcao('reativar')}
            onReajustar={() => setReajuste({ pedido: null })}
            produtosAtacado={planoSelecaoAtacado.produtos.length}
            onAtacado={() => setAtacadoAlvo(itensSelecionados)}
            onLimpar={() => setSelecao(new Set())}
          />

          {previewAcao && (
            <PreviewStatus
              acao={previewAcao}
              itens={itensSelecionados
                .filter((x) => x.status === (previewAcao === 'pausar' ? 'ativo' : 'pausado'))
                .flatMap((x) => alvosStatus(x).map((id) => ({ ml_item_id: id, titulo: x.titulo })))}
              foraDoLote={[{
                motivo: previewAcao === 'pausar' ? 'já pausados' : 'já ativos',
                quantidade: (previewAcao === 'pausar' ? pausados : ativos).length,
              }].filter((f) => f.quantidade > 0)}
              origemId={null}
              aberto
              onFechar={() => setPreviewAcao(null)}
              onCriada={(id) => {
                setPreviewAcao(null);
                setSelecao(new Set());
                setAcompanhando(id);
                toast.success('Operação iniciada', { action: { label: 'Ver em Operações', onClick: () => irParaOperacoes() } });
              }}
            />
          )}

          {reajuste && !reajuste.pedido && (
            <DialogReajuste
              quantidade={ativos.length + pausados.length}
              onFechar={() => setReajuste(null)}
              onVerPreview={(ajuste) => setReajuste({ pedido: { ...pedidoReajuste(), ajuste } })}
            />
          )}
          {planoAtacado && (
            <DialogAtacado
              plano={planoAtacado}
              precoBase={atacadoAlvo?.length === 1 ? (atacadoAlvo[0].precoOriginal ?? atacadoAlvo[0].precoAtual ?? null) : null}
              onFechar={() => setAtacadoAlvo(null)}
              onVerPreview={(faixas) => {
                setReajuste({ pedido: { familias: [], ml_item_ids: [], ajuste: null, atacado: Object.fromEntries(planoAtacado.familias.map((f) => [f, faixas])) } });
                setAtacadoAlvo(null);
              }}
            />
          )}
          {reajuste?.pedido && (
            <PreviewReajuste
              pedido={reajuste.pedido}
              familiaPorPai={Object.fromEntries(itensSelecionados.map((i) => [i.codigoPai, i.familiaId]))}
              onFechar={() => setReajuste(null)}
              onCriada={(id) => {
                setReajuste(null);
                setSelecao(new Set());
                setAcompanhando(id);
                toast.success(reajuste.pedido?.atacado && !reajuste.pedido.ajuste ? 'Atacado em execução' : 'Alteração de preço iniciada', { action: { label: 'Ver em Operações', onClick: () => irParaOperacoes() } });
              }}
            />
          )}

          <Pagination
            rotuloItem="anúncio"
            className="mt-2"
            paginaAtual={pag.paginaAtual}
            totalPaginas={pag.totalPaginas}
            inicio={pag.inicio}
            fim={pag.fim}
            total={pag.total}
            tamanho={tamanho}
            onIrPara={irPara}
            onTamanho={setTamanho}
          />
        </>
      )}

      {temFiscal && (
        <DialogFiscalProduto
          familiaId={fiscalAberto}
          fila={[]}
          onFechar={() => setFiscalAberto(null)}
          onAvancar={setFiscalAberto}
          onSalvo={() => refetchPublicados()}
        />
      )}

      {kitAlvo && familiaKitAlvo && (
        <DialogCriarKit
          familiaBaseId={kitAlvo.familiaId}
          base={baseParaKit(familiaKitAlvo, kitAlvo.precoAtual)}
          kitsExistentes={kitsExistentesRows ?? []}
          open
          baseNoMl
          onOpenChange={(v) => { if (!v) setKitAlvo(null); }}
        />
      )}

      {criarKitVariacaoDe && (
        <DialogCriarKitVariacao
          familiaBaseId={criarKitVariacaoDe}
          open
          onOpenChange={(v) => { if (!v) { pedidoKitVariacao.current++; setCriarKitVariacaoDe(null); } }}
          isAdmin={isAdmin}
        />
      )}

      {kitGerenciado && (
        <DialogGerenciarKit
          // Versão e status ao vivo: a lista relida substitui o retrato do clique.
          kit={(kitsVariacao ?? []).find((k) => k.id === kitGerenciado.id) ?? kitGerenciado}
          open
          onOpenChange={(v) => { if (!v) setKitGerenciado(null); }}
          isAdmin={isAdmin}
        />
      )}

      <DialogCriarKitVirtual
        open={criarKitVirtualAberto}
        onOpenChange={(v) => { setCriarKitVirtualAberto(v); if (!v) setRefazerDeKit(null); }}
        refazerDe={refazerDeKit ?? undefined}
      />
    </div>
  );
}
