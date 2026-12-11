import type { Familia } from './tipos-dominio';

// ADR-0198: conferência determinística do título na Revisão. A IA pode omitir o nome comercial
// mesmo com o prompt certo, então o aviso não depende dela. Avisa, não bloqueia.

const IGNORADAS = new Set([
  'com', 'sem', 'para', 'por', 'das', 'dos', 'nas', 'nos', 'que', 'und', 'unidade', 'unidades', 'cor', 'cores',
]);

const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const tokens = (s: string) => normalizar(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Palavras do nome da planilha que não chegaram ao título, na ordem do nome. */
export function palavrasForaDoTitulo(nomePai: string | null | undefined, titulo: string): string[] {
  const noTitulo = new Set(tokens(titulo));
  const relevantes = tokens(nomePai ?? '').filter(
    (t) => t.length >= 3 && /^\p{L}+$/u.test(t) && !IGNORADAS.has(t) && !noTitulo.has(t),
  );
  return [...new Set(relevantes)];
}

/** Ids de famílias novas do lote com título igual: o ML derruba a segunda por duplicado (ADR-0044). */
export function titulosRepetidos(familias: Familia[]): Set<string> {
  const porTitulo = new Map<string, string[]>();
  for (const f of familias) {
    if (f.operacao !== 'CREATE' || f.status === 'publicado' || f.status === 'publicando') continue;
    const chave = normalizar(f.titulo);
    porTitulo.set(chave, [...(porTitulo.get(chave) ?? []), f.id]);
  }
  return new Set([...porTitulo.values()].filter((ids) => ids.length > 1).flat());
}

/** `Outra` é o veredito do Vision, não uma cor: em produto simples o campo fica vazio. */
export function corExibida(cor: string | null | undefined, exigeCor: boolean): string {
  return !exigeCor && cor === 'Outra' ? '' : cor ?? '';
}

// "C/20MT", "20 METROS", "(9,14 M)", "1.000 METROS". "MM"/"CM" colados não casam (letra depois);
// "M²" e medida seguida de "DE LARGURA" ficam de fora: não são comprimento.
// Milhar só com 1º grupo sem zero à esquerda ("1.000"), senão "0.500" é decimal.
const NUM = String.raw`[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?(?![.\d])|\d+(?:[.,]\d+)?`;
// Lado de dimensão ("1,40 M X 50 M") não é comprimento a comparar.
const ANTES = String.raw`(?<![\p{L}\d.,])(?<!X\s*)`;
const RE_METRAGEM = new RegExp(String.raw`${ANTES}(${NUM})\s*(?:MTS|MT|METROS|METRO|M)(?![\p{L}²])(?!\s+DE\s+LARGURA)(?!\s*X\s*\d)`, 'giu');
const RE_CM_COMPRIMENTO = new RegExp(String.raw`${ANTES}(${NUM})\s*CM\s+DE\s+COMPRIMENTO`, 'giu');
const MILHAR = /^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/;
const numero = (s: string) => Number(MILHAR.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(',', '.'));
const metragens = (s: string | null | undefined) => [
  ...[...(s ?? '').matchAll(RE_METRAGEM)].map((m) => numero(m[1])),
  ...[...(s ?? '').matchAll(RE_CM_COMPRIMENTO)].map((m) => Math.round(numero(m[1]) * 100) / 10000),
];

/**
 * Metragem que diverge entre nome do PAI, nomes das variações e descrição do fornecedor. O título
 * tira a metragem do nome do PAI: com "10 metros" na descrição e "C/20MT" no nome, publica 20m sem
 * ninguém ver. Avisa, não bloqueia — quem confere é o operador, no rolo.
 */
export function metragemDivergente(familia: Familia): string | null {
  const valores = new Set([
    ...metragens(familia.nomePai),
    ...(familia.variacoes ?? []).flatMap((v) => metragens(v.nome)),
    ...metragens(familia.descricaoPai),
  ]);
  if (valores.size < 2) return null;
  const lista = [...valores].sort((a, b) => a - b).map((n) => `${String(n).replace('.', ',')}m`).join(', ');
  return `Metragem diverge entre nome, variações e descrição: ${lista}. Confira no rolo antes de publicar.`;
}
