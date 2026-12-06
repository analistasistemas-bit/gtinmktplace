// ADR-0218/0219: filtro facetado genérico (qualquer tela). OU entre os valores de um filtro, E entre filtros,
// operador "é / não é". Na URL: valor repetido (`fornecedor=A&fornecedor=B`) e `nao=<faceta>` para "não é".

/** Lista vazia = inativo; `negar` = "não é" (nenhum dos valores). */
export interface FiltroValores<T extends string = string> {
  valores: T[];
  negar?: boolean;
}

/** Filtro com pelo menos um valor marcado. */
export const filtroAtivo = (f: FiltroValores | null | undefined): f is FiltroValores => !!f && f.valores.length > 0;

/** Faceta inativa → passa; "é" → algum valor casa; "não é" → nenhum casa. */
export function casaFaceta<T extends string>(f: FiltroValores<T> | null | undefined, casa: (v: T) => boolean): boolean {
  if (!filtroAtivo(f)) return true;
  return f.valores.some(casa) !== !!f.negar;
}

/** "A, B" ou "≠ A, B" — rótulo de uma faceta para relatório/botão. */
export function textoFaceta(f: FiltroValores, rotulo: (v: string) => string = (v) => v): string {
  const lista = f.valores.map(rotulo).join(', ');
  return f.negar ? `≠ ${lista}` : lista;
}

/** Faceta na URL: nome lógico (vai no `nao=`), parâmetro e, se o domínio é fechado, os valores válidos. */
export interface DefFacetaUrl<F extends string = string> {
  faceta: F;
  param: string;
  validos?: readonly string[];
  /** Parâmetro do "não é" (padrão `nao`). Faceta fora da view usa um próprio: abrir view troca `nao` inteiro. */
  paramNao?: string;
}

/** Escreve as facetas ativas em `p` (valores repetidos + `nao=<faceta>`). */
export function escreverFacetas<F extends string>(
  p: URLSearchParams,
  filtros: Partial<Record<F, FiltroValores | null | undefined>>,
  defs: readonly DefFacetaUrl<F>[],
): void {
  for (const { faceta, param, paramNao = 'nao' } of defs) {
    const f = filtros[faceta];
    if (!f?.valores.length) continue;
    for (const v of f.valores) p.append(param, v);
    if (f.negar) p.append(paramNao, faceta);
  }
}

/** Lê uma faceta da URL: valores únicos, só os válidos; nenhum valor → null. Links antigos se convertem antes. */
export function lerFaceta<T extends string>(p: URLSearchParams, def: DefFacetaUrl): FiltroValores<T> | null {
  const valores = [...new Set(p.getAll(def.param).filter((v) => v && (!def.validos || def.validos.includes(v))))] as T[];
  if (valores.length === 0) return null;
  return p.getAll(def.paramNao ?? 'nao').includes(def.faceta) ? { valores, negar: true } : { valores };
}
