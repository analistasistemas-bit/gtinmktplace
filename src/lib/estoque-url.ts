// ADR-0219 F2: estado da tela Estoque na URL (Situação, Fornecedor, ordenação). Busca (`q`) fica fora da view.
// Plano: docs/superpowers/plans/2026-12-06-telas-views-f2-estoque.md.
import { casaFaceta, escreverFacetas, lerFaceta, type DefFacetaUrl, type FiltroValores } from '@/lib/faceta';
import { normalizarParaBusca } from '@/lib/texto';
import { produtoFiscalPendente, produtoPublicado } from '@/lib/produtos-saldo-filtro';
import type { ProdutoEstoqueResumo } from '@/lib/produtos-saldo';
import type { Exibicao } from '@/lib/colunas';
import type { ConfigView } from '@/lib/views';
import { REGISTRO_ESTOQUE, type ColunaEstoque } from '@/lib/estoque-colunas';

export type SituacaoEstoque = 'sem-estoque' | 'nao-publicado' | 'fiscal-pendente' | 'diferente-ml';
export type FacetaEstoque = 'situacao' | 'fornecedor';
/** Colunas ordenáveis pelo cabeçalho. `campo` = crescente, `-campo` = decrescente. */
export type CampoOrdemEstoque = 'nome' | 'skus' | 'saldo' | 'canais';
export type OrdemEstoque = CampoOrdemEstoque | `-${CampoOrdemEstoque}` | 'recente';

export interface EstadoEstoque {
  filtros: Partial<Record<FacetaEstoque, FiltroValores | null>>;
  ord: OrdemEstoque;
}

/** Dados de que a Situação depende. `canais`/`regimeOrg`/`divergentes` `undefined` = ainda não carregou ou falhou. */
export interface CtxEstoque {
  canais: Map<string, string[]> | undefined;
  regimeOrg: 'simples' | 'normal' | undefined;
  /** Org com o módulo fiscal. */
  fiscal: boolean;
  /** `codigo_pai` com estoque diferente do ML (ADR-0234). */
  divergentes: Set<string> | undefined;
}

export const SITUACOES: readonly SituacaoEstoque[] = ['sem-estoque', 'nao-publicado', 'fiscal-pendente', 'diferente-ml'];
export const ROTULO_SITUACAO: Record<SituacaoEstoque, string> = {
  'sem-estoque': 'Sem estoque', 'nao-publicado': 'Não publicado', 'fiscal-pendente': 'Fiscal pendente',
  'diferente-ml': 'Diferente do ML',
};
const CAMPOS_ORDEM: readonly CampoOrdemEstoque[] = ['nome', 'skus', 'saldo', 'canais'];
const ORDENS: readonly OrdemEstoque[] = [...CAMPOS_ORDEM, ...CAMPOS_ORDEM.map((c) => `-${c}` as const), 'recente'];
export const FACETAS_ESTOQUE: readonly DefFacetaUrl<FacetaEstoque>[] = [
  { faceta: 'situacao', param: 'situacao', validos: SITUACOES },
  { faceta: 'fornecedor', param: 'fornecedor' },
];
/** O que uma view controla (inclui `view`); `q` fica. */
export const PARAMS_DE_ESTADO_ESTOQUE = ['situacao', 'fornecedor', 'nao', 'ord', 'view'] as const;

export function lerEstadoEstoque(sp: URLSearchParams): EstadoEstoque {
  const bruto = sp.get('ord');
  const ord = bruto === 'saldo-asc' ? 'saldo' : bruto; // valor antigo, ainda em views salvas e links
  return {
    filtros: Object.fromEntries(FACETAS_ESTOQUE.map((d) => [d.faceta, lerFaceta(sp, d)])),
    ord: ORDENS.includes(ord as OrdemEstoque) ? (ord as OrdemEstoque) : 'nome',
  };
}

/** Troca só os parâmetros de estado em `atual` (`view` e `q` ficam). Padrões são omitidos. */
export function escreverEstadoEstoque(atual: URLSearchParams, e: EstadoEstoque): URLSearchParams {
  const p = new URLSearchParams(atual);
  PARAMS_DE_ESTADO_ESTOQUE.forEach((k) => { if (k !== 'view') p.delete(k); });
  escreverFacetas(p, e.filtros, FACETAS_ESTOQUE);
  if (e.ord !== 'nome') p.set('ord', e.ord);
  return p;
}

/** `nao-publicado` sem canais, `diferente-ml` sem as divergências e `fiscal-pendente` sem módulo/regime não podem ser avaliados agora. */
export function situacaoDisponivel(v: SituacaoEstoque, ctx: CtxEstoque): boolean {
  if (v === 'nao-publicado') return ctx.canais !== undefined;
  if (v === 'fiscal-pendente') return ctx.fiscal && ctx.regimeOrg !== undefined;
  if (v === 'diferente-ml') return ctx.divergentes !== undefined;
  return true;
}

/** Situação que vale no filtro: tira os valores indisponíveis ANTES do casaFaceta (sem valores = faceta inativa;
 *  nunca "casa = false", que esvaziaria o "é" e liberaria tudo no "não é"). A URL continua com eles. */
export function situacaoEfetiva(f: FiltroValores | null | undefined, ctx: CtxEstoque): FiltroValores | null {
  if (!f) return null;
  const valores = f.valores.filter((v) => situacaoDisponivel(v as SituacaoEstoque, ctx));
  return valores.length ? { ...f, valores } : null;
}

function casaSituacao(p: ProdutoEstoqueResumo, v: SituacaoEstoque, ctx: CtxEstoque): boolean {
  // <= 0, não === 0: saldo negativo é sintoma de bug de ledger e precisa ser ENCONTRÁVEL.
  if (v === 'sem-estoque') return p.saldoTotal <= 0;
  if (v === 'nao-publicado') return !produtoPublicado(p, ctx.canais);
  if (v === 'diferente-ml') return !!ctx.divergentes?.has(p.codigoPai);
  return produtoFiscalPendente(p, ctx.regimeOrg);
}

/** Busca: `q` já normalizado. Uma vez por produto, antes das facetas (normalizar os alvos é o caro). */
export function casaBuscaEstoque(p: ProdutoEstoqueResumo, q: string): boolean {
  if (!q) return true;
  const alvos = [p.nomePai, p.codigoPai, p.fornecedor ?? '', ...p.gtins, ...p.codigos, ...p.cores, ...p.nomes];
  return alvos.some((a) => normalizarParaBusca(a).includes(q));
}

/** Predicado único da lista e das contagens (busca à parte). `exceto` = faceta ignorada (contagem dela mesma). */
export function casaProdutoEstoque(p: ProdutoEstoqueResumo, e: EstadoEstoque, ctx: CtxEstoque, exceto?: FacetaEstoque): boolean {
  if (exceto !== 'situacao'
    && !casaFaceta(situacaoEfetiva(e.filtros.situacao, ctx), (v) => casaSituacao(p, v as SituacaoEstoque, ctx))) return false;
  if (exceto !== 'fornecedor' && !casaFaceta(e.filtros.fornecedor, (v) => p.fornecedor === v)) return false;
  return true;
}

/** Por faceta: valor → produtos que passam pelos outros filtros. Situação indisponível não é contada. */
export function contagensEstoque(produtos: ProdutoEstoqueResumo[], e: EstadoEstoque, ctx: CtxEstoque): Record<FacetaEstoque, Map<string, number>> {
  const situacao = new Map<string, number>();
  const fornecedor = new Map<string, number>();
  for (const p of produtos) {
    if (casaProdutoEstoque(p, e, ctx, 'situacao')) {
      for (const v of SITUACOES) {
        if (situacaoDisponivel(v, ctx) && casaSituacao(p, v, ctx)) situacao.set(v, (situacao.get(v) ?? 0) + 1);
      }
    }
    if (p.fornecedor && casaProdutoEstoque(p, e, ctx, 'fornecedor')) fornecedor.set(p.fornecedor, (fornecedor.get(p.fornecedor) ?? 0) + 1);
  }
  return { situacao, fornecedor };
}

/** Clique no cabeçalho: mesma coluna inverte a direção; coluna nova começa crescente. */
export function alternarOrdem(atual: OrdemEstoque, campo: CampoOrdemEstoque): OrdemEstoque {
  return atual === campo ? `-${campo}` : campo;
}

/** Campo e direção de uma ordem de coluna; `recente` não é coluna. */
export function campoDaOrdem(ord: OrdemEstoque): { campo: CampoOrdemEstoque; desc: boolean } | null {
  if (ord === 'recente') return null;
  const desc = ord.startsWith('-');
  return { campo: (desc ? ord.slice(1) : ord) as CampoOrdemEstoque, desc };
}

/** `canaisDe` = os canais que a linha mostra (a coluna Canais ordena pela quantidade). Empate cai no nome. */
export function ordenarProdutos(
  lista: ProdutoEstoqueResumo[], ord: OrdemEstoque, canaisDe: (p: ProdutoEstoqueResumo) => string[] = () => [],
): ProdutoEstoqueResumo[] {
  const porNome = (a: ProdutoEstoqueResumo, b: ProdutoEstoqueResumo) => a.nomePai.localeCompare(b.nomePai, 'pt-BR');
  if (ord === 'recente') return [...lista].sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));
  const { campo, desc } = campoDaOrdem(ord)!;
  const chave: Record<Exclude<CampoOrdemEstoque, 'nome'>, (p: ProdutoEstoqueResumo) => number> = {
    skus: (p) => p.qtdSkus, saldo: (p) => p.saldoTotal, canais: (p) => canaisDe(p).length,
  };
  const sinal = desc ? -1 : 1;
  return [...lista].sort((a, b) => campo === 'nome'
    ? sinal * porNome(a, b)
    : sinal * (chave[campo](a) - chave[campo](b)) || porNome(a, b));
}

// Views (telas_views, tela 'estoque'): q = estado no formato da URL (sem `view`), exibição normalizada.
export const TELA_ESTOQUE = 'estoque';
const qDoEstado = (e: EstadoEstoque) => escreverEstadoEstoque(new URLSearchParams(), e).toString();

export function configDoEstadoEstoque(e: EstadoEstoque, exibicao: Exibicao<ColunaEstoque>): ConfigView<ColunaEstoque> {
  return { v: 1, q: qDoEstado(e), exibicao: REGISTRO_ESTOQUE.normalizar(exibicao) };
}

/** Leitura tolerante: JSON estranho vira a Padrão; valor inválido some na leitura da URL. */
export function normalizarConfigEstoque(raw: unknown): ConfigView<ColunaEstoque> {
  const r = (raw ?? {}) as Partial<ConfigView>;
  const q = typeof r.q === 'string' ? qDoEstado(lerEstadoEstoque(new URLSearchParams(r.q))) : '';
  return { v: 1, q, exibicao: REGISTRO_ESTOQUE.normalizar(r.exibicao) };
}

export const CONFIG_PADRAO_ESTOQUE: ConfigView<ColunaEstoque> = { v: 1, q: '', exibicao: REGISTRO_ESTOQUE.padrao };

/** Chave do "modificada": valores da faceta como conjunto, parâmetros ordenados, exibição normalizada. */
export function chaveConfigEstoque(c: ConfigView<ColunaEstoque>): string {
  const e = lerEstadoEstoque(new URLSearchParams(c.q));
  for (const { faceta } of FACETAS_ESTOQUE) {
    const f = e.filtros[faceta];
    if (f) e.filtros[faceta] = { ...f, valores: [...f.valores].sort() };
  }
  const params = [...escreverEstadoEstoque(new URLSearchParams(), e).entries()]
    .sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y));
  return JSON.stringify([params, REGISTRO_ESTOQUE.normalizar(c.exibicao)]);
}
