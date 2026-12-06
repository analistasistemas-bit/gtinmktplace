// ADR-0219 F1: estado da aba Vendas SKU na URL (filtros, atalhos, ABC e ordenação). Busca (`q`), período e
// `aba` ficam fora da view; ver docs/superpowers/plans/2026-12-06-telas-views-f1-vendas-sku.md.
import { casaFaceta, escreverFacetas, lerFaceta, type DefFacetaUrl, type FiltroValores } from '@/lib/faceta';
import { normalizarParaBusca } from '@/lib/texto';
import type { LinhaSku } from '@/lib/vendas-sku';
import type { Exibicao } from '@/lib/colunas';
import type { ConfigView } from '@/lib/views';
import { REGISTRO_SKU, type ColunaSku } from '@/lib/vendas-sku-colunas';

export type FacetaSku = 'familia' | 'fornecedor' | 'origem';
export type OrdemSku = 'lucro' | 'lucroPorUnidade' | 'bruto' | 'unidades';
export type BaseAbc = 'lucro' | 'bruto';

export interface EstadoSku {
  filtros: Partial<Record<FacetaSku, FiltroValores | null>>;
  semCusto: boolean;
  agrupar: boolean;
  abc: BaseAbc;
  ord: OrdemSku;
}

export const ORIGENS = ['nacional', 'importado'] as const;
const ORDENS: readonly OrdemSku[] = ['lucro', 'lucroPorUnidade', 'bruto', 'unidades'];
export const FACETAS_SKU: readonly DefFacetaUrl<FacetaSku>[] = [
  { faceta: 'familia', param: 'familia' },
  { faceta: 'fornecedor', param: 'fornecedor' },
  { faceta: 'origem', param: 'origem', validos: ORIGENS },
];
/** O que uma view controla (inclui `view`); período, `aba`, `sub` e `q` ficam. */
export const PARAMS_DE_ESTADO_SKU = ['familia', 'fornecedor', 'origem', 'nao', 'semcusto', 'agrupar', 'abc', 'ord', 'view'] as const;

export function lerEstadoSku(sp: URLSearchParams): EstadoSku {
  const abc = sp.get('abc') === 'bruto' ? 'bruto' : 'lucro';
  const ord = sp.get('ord');
  return {
    filtros: Object.fromEntries(FACETAS_SKU.map((d) => [d.faceta, lerFaceta(sp, d)])),
    semCusto: sp.get('semcusto') === '1',
    agrupar: sp.get('agrupar') === '1',
    abc,
    ord: ORDENS.includes(ord as OrdemSku) ? (ord as OrdemSku) : 'lucro',
  };
}

/** Troca só os parâmetros de filtro em `atual` (`view`, período, `aba`, `q` ficam). Padrões são omitidos. */
export function escreverEstadoSku(atual: URLSearchParams, e: EstadoSku): URLSearchParams {
  const p = new URLSearchParams(atual);
  PARAMS_DE_ESTADO_SKU.forEach((k) => { if (k !== 'view') p.delete(k); });
  escreverFacetas(p, e.filtros, FACETAS_SKU);
  if (e.semCusto) p.set('semcusto', '1');
  if (e.agrupar) p.set('agrupar', '1');
  if (e.abc !== 'lucro') p.set('abc', e.abc);
  if (e.ord !== 'lucro') p.set('ord', e.ord);
  return p;
}

const valorDaFaceta = (l: LinhaSku, f: FacetaSku): string | null =>
  f === 'familia' ? l.nomeFamilia : f === 'fornecedor' ? l.fornecedor : l.origem;

/** Predicado único da tabela e das contagens. `exceto` = faceta ignorada (contagem dela mesma).
 *  `q` já normalizado (`normalizarParaBusca`), uma vez por render, não por linha. */
export function casaLinhaSku(l: LinhaSku, e: EstadoSku, q: string, exceto?: FacetaSku): boolean {
  if (q && !normalizarParaBusca(`${l.codigo} ${l.titulo ?? ''} ${l.nomeFamilia ?? ''}`).includes(q)) return false;
  if (e.semCusto && l.m.fonteCusto !== 'sem_custo' && l.m.fonteCusto !== 'parcial') return false;
  return FACETAS_SKU.every(({ faceta }) => faceta === exceto
    || casaFaceta(e.filtros[faceta], (v) => valorDaFaceta(l, faceta) === v));
}

/** Por faceta: valor → SKUs (linhas) que passam por todos os outros filtros. */
export function contagensSku(linhas: LinhaSku[], e: EstadoSku, busca: string): Record<FacetaSku, Map<string, number>> {
  const q = normalizarParaBusca(busca);
  const out = { familia: new Map(), fornecedor: new Map(), origem: new Map() } as Record<FacetaSku, Map<string, number>>;
  for (const { faceta } of FACETAS_SKU) {
    for (const l of linhas) {
      const v = valorDaFaceta(l, faceta);
      if (v && casaLinhaSku(l, e, q, faceta)) out[faceta].set(v, (out[faceta].get(v) ?? 0) + 1);
    }
  }
  return out;
}

// Views (telas_views, tela 'vendas-sku'): q = estado no formato da URL (sem `view`), exibição normalizada.
export const TELA_VENDAS_SKU = 'vendas-sku';
const qDoEstado = (e: EstadoSku) => escreverEstadoSku(new URLSearchParams(), e).toString();

export function configDoEstadoSku(e: EstadoSku, exibicao: Exibicao<ColunaSku>): ConfigView<ColunaSku> {
  return { v: 1, q: qDoEstado(e), exibicao: REGISTRO_SKU.normalizar(exibicao) };
}

/** Leitura tolerante: JSON estranho vira a Padrão; valor inválido some na leitura da URL. */
export function normalizarConfigSku(raw: unknown): ConfigView<ColunaSku> {
  const r = (raw ?? {}) as Partial<ConfigView>;
  const q = typeof r.q === 'string' ? qDoEstado(lerEstadoSku(new URLSearchParams(r.q))) : '';
  return { v: 1, q, exibicao: REGISTRO_SKU.normalizar(r.exibicao) };
}

export const CONFIG_PADRAO_SKU: ConfigView<ColunaSku> = { v: 1, q: '', exibicao: REGISTRO_SKU.padrao };

/** Chave do "modificada": valores da faceta como conjunto, parâmetros ordenados, exibição normalizada. */
export function chaveConfigSku(c: ConfigView<ColunaSku>): string {
  const e = lerEstadoSku(new URLSearchParams(c.q));
  for (const { faceta } of FACETAS_SKU) {
    const f = e.filtros[faceta];
    if (f) e.filtros[faceta] = { ...f, valores: [...f.valores].sort() };
  }
  const params = [...escreverEstadoSku(new URLSearchParams(), e).entries()]
    .sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y));
  return JSON.stringify([params, REGISTRO_SKU.normalizar(c.exibicao)]);
}
