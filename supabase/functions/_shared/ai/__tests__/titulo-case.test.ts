import { describe, expect, it } from 'vitest';
import { tituloCase } from '../titulo-case';

describe('tituloCase — código do desenho (lote #79)', () => {
  it.each([
    ['OURO JC-004', 'Ouro JC-004'],
    ['PRATA JC-009S', 'Prata JC-009S'],
    ['OURO 0384-1555B', 'Ouro 0384-1555B'],
    ['vermelho t-005', 'Vermelho T-005'],
    ['RENDA AS-004', 'Renda AS-004'],
    ['RENDA 12-AB-34', 'Renda 12-AB-34'],
  ])('%s → %s', (entrada, saida) => {
    expect(tituloCase(entrada, false)).toBe(saida);
  });
  it.each([['LINHA TEX-29', 'Linha Tex-29'], ['FITA 10MM-20MM', 'Fita 10mm-20mm']])('especificação não é código: %s', (e, o) => {
    expect(tituloCase(e, true)).toBe(o);
  });
  it('"3-em-1" não é código', () => {
    expect(tituloCase('CREME 3-EM-1', true)).toBe('Creme 3-em-1');
  });
});
