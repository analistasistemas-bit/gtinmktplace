// Predicados de produto do Estoque (publicado, fiscal pendente, canais). Filtro, busca e ordenação da tela:
// `estoque-url.ts` (ADR-0219 F2).
import type { ProdutoEstoqueResumo } from '@/lib/produtos-saldo';
import { fiscalIncompleto } from '@/lib/fiscal';

/**
 * Publicado = tem `ml_item_id` (fonte canônica, a mesma de `fetchPublicados`) OU aparece no
 * espelho `anuncios_externos` com algum canal. O espelho sozinho não serve: seu upsert falha
 * apenas com console.error (`_shared/anuncios/espelhar.ts:117`) sem desfazer a publicação, então
 * produto publicado de verdade pode não ter linha lá.
 */
function publicadoNoMlPorIdCanonico(p: ProdutoEstoqueResumo): boolean {
  return p.mlItemId != null;
}

export function produtoPublicado(p: ProdutoEstoqueResumo, canais: Map<string, string[]> | undefined): boolean {
  if (publicadoNoMlPorIdCanonico(p)) return true;
  if (canais === undefined) return true; // Dados incompletos: assume publicado (safe default para não esconder catálogo inteiro)
  return (canais.get(p.codigoPai)?.length ?? 0) > 0;
}

/**
 * Fonte única de "pendente fiscal" — espelha o gate real (`camposFiscaisFaltantes` na edge, via
 * `fiscalIncompleto`), não só os 4 campos óbvios null. Ruling do controller (fix round 1):
 * o filtro anterior era mais frouxo que o gate (não via unidade inválida, incoerência
 * origem×origem_nfe, fci faltante, formatos, regime divergente) — deixava "pendente" sumir do
 * filtro mesmo travado na publicação.
 */
export function produtoFiscalPendente(p: ProdutoEstoqueResumo, regimeOrg: 'simples' | 'normal' | undefined): boolean {
  if (!regimeOrg) return false;
  if (p.canInvoice === false) return true;
  if (p.ncmVigente === false) return true; // ADR-0187: NCM inexistente/vencido (SQL decide)
  return fiscalIncompleto({
    ncm: p.ncm, cest: p.cest, origemNfe: p.origemNfe, fci: p.fci,
    tributacaoIcms: p.tributacaoIcms, tributacaoIcmsRegime: p.tributacaoIcmsRegime,
    unidade: p.unidade, origem: p.origem as 'nacional' | 'importado',
  }, regimeOrg);
}

/**
 * Canais para o badge da listagem: o espelho `anuncios_externos`, mais 'mercado_livre' se o
 * produto tiver `ml_item_id` e o espelho não tiver essa linha — mesmo furo que `produtoPublicado`
 * trata (upsert best-effort do espelho, ver `_shared/anuncios/espelhar.ts:117`).
 */
export function canaisEfetivos(p: ProdutoEstoqueResumo, canais: Map<string, string[]> | undefined): string[] {
  const lista = canais?.get(p.codigoPai) ?? [];
  if (publicadoNoMlPorIdCanonico(p) && !lista.includes('mercado_livre')) return [...lista, 'mercado_livre'];
  return lista;
}
