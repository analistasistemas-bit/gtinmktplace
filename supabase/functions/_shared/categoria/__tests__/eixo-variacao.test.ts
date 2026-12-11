import { describe, it, expect } from 'vitest';
import { eixoVariacaoSemColor } from '../eixo-variacao.ts';
import type { AtributoSchema } from '../schema.ts';

const attr = (id: string, tags: string[] = []): AtributoSchema => ({
  id, nome: id, required: false, conditionalRequired: false, valueType: 'string', valores: [], allowedUnits: [], tags,
});

// ADR-0221: o seletor da página UP sai do atributo allow_variations da categoria.
describe('eixoVariacaoSemColor', () => {
  it('categoria com COLOR: null (fluxo de sempre)', () => {
    expect(eixoVariacaoSemColor([attr('COLOR', ['allow_variations']), attr('SIZE', ['allow_variations'])])).toBeNull();
  });

  it('Kits de Costura (MLB277581): THREADS_COLOR', () => {
    expect(eixoVariacaoSemColor([
      attr('MODEL', ['required']), attr('THREADS_COLOR', ['allow_variations', 'defines_picture']),
      attr('GTIN', ['variation_attribute']), attr('SELLER_SKU', ['variation_attribute']),
    ])).toBe('THREADS_COLOR');
  });

  it('ignora os atributos de tamanho', () => {
    expect(eixoVariacaoSemColor([attr('SIZE', ['allow_variations']), attr('PATTERN', ['allow_variations'])])).toBe('PATTERN');
  });

  it('nenhum ou mais de um eixo: null', () => {
    expect(eixoVariacaoSemColor([attr('SIZE', ['allow_variations'])])).toBeNull();
    expect(eixoVariacaoSemColor([attr('A', ['allow_variations']), attr('B', ['allow_variations'])])).toBeNull();
    expect(eixoVariacaoSemColor([])).toBeNull();
  });
});
