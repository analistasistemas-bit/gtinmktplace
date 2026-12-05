// Linha de variação (SKU) do painel expandido da tela Estoque. Mesma regra da linha de produto:
// nenhuma <table> e nenhuma largura dirigida por conteúdo — tracks fixos de CSS Grid, todo texto
// com `truncate` dentro de `min-w-0`. GTIN e dimensões são exatamente os campos que estouravam.
import { FotoCapaFamilia } from '@/components/foto-capa-familia';
import { FotoAmpliavel } from '@/components/foto-ampliavel';
import { StatusPill } from '@/components/ui/status-pill';
import { useImageUrl } from '@/hooks/useImageUrl';
import { cn } from '@/lib/utils';
import { fmtBRL } from '@/lib/formato';
import { urlFotoMl, type VariacaoComSaldo } from '@/lib/produtos-saldo';
import { rotuloVariacao } from '@/lib/rotulo-variacao';

/** "200g · 10×20×30cm", só as partes informadas. "—" se nada foi preenchido. */
function rotuloDimensoes(v: VariacaoComSaldo): string {
  const partes: string[] = [];
  if (v.pesoGramas != null) partes.push(`${v.pesoGramas}g`);
  const { alturaCm: a, larguraCm: l, comprimentoCm: c } = v;
  if (a != null || l != null || c != null) partes.push(`${a ?? '—'}×${l ?? '—'}×${c ?? '—'}cm`);
  return partes.length > 0 ? partes.join(' · ') : '—';
}

export function PillSaldo({ saldo }: { saldo: number }) {
  if (saldo > 0) return null;
  return saldo < 0
    ? <StatusPill tone="danger">saldo inconsistente</StatusPill>
    : <StatusPill tone="warning">sem estoque</StatusPill>;
}

/** Pedido do Diego (2026-08-21): badge por linha nas variações da última submissão de
 *  "Adicionar variação" — `undefined` = não faz parte dela (nenhum badge). */
export type StatusPublicacaoLinha = 'atualizando' | 'erro' | 'publicado' | undefined;

/** Sincronização do saldo com o canal (pedido do Diego 03/09/2026). Separada da pílula de
 *  publicação de propósito: uma fala do anúncio, esta fala do estoque. */
export function PillSyncMl({ estado }: { estado: 'aguardando' | 'ok' | undefined }) {
  if (!estado) return null;
  if (estado === 'aguardando') {
    return <StatusPill tone="warning" title="Saldo enviado ao Mercado Livre — aguardando o canal confirmar.">atualizando no ML…</StatusPill>;
  }
  return <StatusPill tone="success" title="O Mercado Livre já devolve este saldo.">✓ no ML</StatusPill>;
}

export function PillPublicacao({ status }: { status: StatusPublicacaoLinha }) {
  if (!status) return null;
  if (status === 'atualizando') return <StatusPill tone="warning">Publicando…</StatusPill>;
  if (status === 'erro') return <StatusPill tone="danger">Erro</StatusPill>;
  return <StatusPill tone="success">Publicado</StatusPill>;
}

/**
 * Ordem no DOM: foto · SKU/cor · GTIN · dimensões · custo · preço · saldo.
 * Abaixo de `lg` as quatro células do meio ficam `hidden` (sobram 3 itens para 3 tracks) e
 * custo/preço reaparecem como linha secundária dentro da célula de identidade.
 */
const GRID_LINHA_VARIACAO =
  'grid items-center gap-x-3 grid-cols-[2.5rem_minmax(0,1fr)_4rem] lg:grid-cols-[2.5rem_minmax(0,1fr)_8.5rem_9rem_5.5rem_5.5rem_4rem]';

const CELULA_LG = 'hidden lg:block';

export function CabecalhoVariacoes() {
  return (
    <div
      className={cn(
        GRID_LINHA_VARIACAO,
        'border-b bg-muted/50 px-3 py-1.5 text-[0.6875rem] font-medium uppercase tracking-wider text-muted-foreground',
      )}
    >
      {/* Célula vazia da coluna da foto. NÃO usar `sr-only` aqui: ele é `position:absolute`, o
          que tira o item do fluxo do grid e desloca TODOS os rótulos uma coluna à esquerda. */}
      <span aria-hidden />
      <span>SKU</span>
      <span className={CELULA_LG}>GTIN</span>
      <span className={CELULA_LG}>Peso e dimensões</span>
      <span className={cn(CELULA_LG, 'text-right')}>Custo</span>
      <span className={cn(CELULA_LG, 'text-right')}>Preço</span>
      <span className="text-right">Saldo</span>
    </div>
  );
}

/**
 * `precoMl` é o preço VIVO do anúncio que vende este SKU (multiget do canal, via
 * `status-publicados`). Ele vence `v.preco` porque `variacoes.preco` é o preço local da
 * planilha/markup e nunca é reconciliado com o canal — na org DSA em 16/08/2026 a tela mostrava
 * R$ 28,99 num SKU anunciado a R$ 39,90. O local não some: vira nota, porque é ele que alimenta
 * markup e o próximo push (ADR-0055), e a divergência entre os dois é informação, não ruído.
 */
export function VariacaoEstoqueLinha({ variacao: v, precoMl, statusPublicacao, syncMl }: {
  variacao: VariacaoComSaldo;
  precoMl?: number | null;
  statusPublicacao?: StatusPublicacaoLinha;
  syncMl?: 'aguardando' | 'ok';
}) {
  const { data: url } = useImageUrl(v.imagemPath);
  // Mesma cadeia do card do produto: Storage primeiro, foto do anúncio no ML depois.
  const foto = url ?? urlFotoMl(v.mlPictureId);
  const custo = v.custo != null ? fmtBRL(Number(v.custo)) : '—';
  const precoLocal = fmtBRL(Number(v.preco));
  // Sem preço vivo (SKU não publicado, status ainda carregando, org sem credencial) a coluna
  // segue no local: preço em branco seria pior que preço defasado.
  const divergente = precoMl != null && Number(precoMl) !== Number(v.preco);
  const preco = precoMl != null ? fmtBRL(Number(precoMl)) : precoLocal;

  return (
    <div className={cn(GRID_LINHA_VARIACAO, 'border-b px-3 py-2 hover:bg-muted/40')}>
      <FotoAmpliavel temFoto={!!v.imagemPath || !!v.mlPictureId} urlGrande={url ?? urlFotoMl(v.mlPictureId, 'O')} urlReserva={foto} nome={v.codigo}>
        <FotoCapaFamilia capaUrl={foto} tamanho="small" />
      </FotoAmpliavel>

      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-mono text-xs font-medium">{v.codigo}</span>
          <PillSaldo saldo={v.estoque} />
          <PillPublicacao status={statusPublicacao} />
          <PillSyncMl estado={syncMl} />
        </div>
        <div className="truncate text-xs text-muted-foreground">{rotuloVariacao(v) ?? '—'}</div>
        {/* Abaixo de lg as colunas somem: custo/preço voltam aqui para não sumir do mobile. */}
        <div className="truncate text-xs tabular-nums text-muted-foreground lg:hidden">
          custo {custo} · preço {preco}{divergente && ` · local ${precoLocal}`}
        </div>
      </div>

      <div className={cn(CELULA_LG, 'truncate font-mono text-xs tabular-nums text-muted-foreground')}>
        {v.gtin ?? '—'}
      </div>
      <div className={cn(CELULA_LG, 'truncate text-xs tabular-nums text-muted-foreground')}>
        {rotuloDimensoes(v)}
      </div>
      <div className={cn(CELULA_LG, 'truncate text-right text-xs tabular-nums text-muted-foreground')}>
        {custo}
      </div>
      <div className={cn(CELULA_LG, 'min-w-0 text-right text-xs tabular-nums')}>
        <div className="truncate font-medium" title={precoMl != null ? 'Preço vigente no anúncio' : undefined}>
          {preco}
        </div>
        {divergente && (
          <div className="truncate text-[0.625rem] leading-tight text-muted-foreground">
            local {precoLocal}
          </div>
        )}
      </div>

      <div className="text-right text-sm font-semibold tabular-nums tracking-tight">{v.estoque}</div>
    </div>
  );
}
