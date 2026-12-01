import { describe, expect, it } from 'vitest';
import { tituloKitValido } from '../titulo-kit-virtual.ts';

describe('tituloKitValido', () => {
  it('aceita título que começa com "Kit " e cabe no teto', () => {
    expect(tituloKitValido('Kit Shampoo + Máscara Tanox')).toBe(true);
    expect(tituloKitValido('kit shampoo')).toBe(true);
  });
  it('recusa título sem o prefixo "Kit "', () => {
    expect(tituloKitValido('Shampoo e Máscara')).toBe(false);
    expect(tituloKitValido('Kitchen Shampoo')).toBe(false);
  });
  it('recusa vazio e acima de 120 caracteres (teto do Kit Virtual)', () => {
    expect(tituloKitValido('   ')).toBe(false);
    expect(tituloKitValido(`Kit ${'a'.repeat(117)}`)).toBe(false); // 121
    expect(tituloKitValido(`Kit ${'a'.repeat(116)}`)).toBe(true); // 120
  });
});
