// ADR-0221: o ML monta o seletor da página UP pelo atributo `allow_variations` da categoria.
// Em categoria sem COLOR (ex.: MLB277581 Kits de Costura → THREADS_COLOR), a variação que só vai em
// COLOR fica sem seletor. Este é o eixo a usar nesses casos.
import type { AtributoSchema } from './schema.ts';

const TAMANHO = new Set(['SIZE', 'FILTRABLE_SIZE', 'SIZE_GRID_ID', 'SIZE_GRID_ROW_ID', 'CLOTHING_LOT_SIZE']);

/** Id do eixo de variação da categoria sem COLOR; null com COLOR, ou com 0 ou 2+ candidatos. */
export function eixoVariacaoSemColor(schema: AtributoSchema[]): string | null {
  if (schema.some((a) => a.id === 'COLOR')) return null;
  const eixos = schema.filter((a) => a.tags.includes('allow_variations') && !TAMANHO.has(a.id));
  return eixos.length === 1 ? eixos[0].id : null;
}
