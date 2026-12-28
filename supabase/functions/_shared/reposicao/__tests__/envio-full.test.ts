// ADR-0231: quanto enviar ao Full por SKU.
import { describe, expect, it } from 'vitest';
import { calcularEnvio, type SkuEnvio } from '../envio-full';

const sku = (codigo: string, p: Partial<SkuEnvio> = {}): SkuEnvio => ({ codigo, v: 0, casa: 0, aCaminho: 0, naoRepor: false, ...p });
const de = (r: ReturnType<typeof calcularEnvio>, codigo: string) => r.linhas.find((l) => l.codigo === codigo)!;

describe('calcularEnvio', () => {
  it('divide o giro do produto na proporção da velocidade', () => {
    const r = calcularEnvio([sku('A', { v: 0.5, casa: 100 }), sku('B', { v: 0.25, casa: 100 })], 60);
    expect([de(r, 'A').ideal, de(r, 'B').ideal]).toEqual([30, 15]);
    expect(r).toMatchObject({ ideal: 45, enviar: 45, falta: 0 });
  });

  it('o giro escolhido muda a quantidade', () => {
    const skus = [sku('A', { v: 1, casa: 500 })];
    expect([30, 60, 90, 120].map((g) => calcularEnvio(skus, g).enviar)).toEqual([30, 60, 90, 120]);
  });

  it('produto que gira pouco sobe para o mínimo de 15, sem gerar falta pelo mínimo', () => {
    const r = calcularEnvio([sku('A', { v: 0.05, casa: 5 }), sku('B', { v: 0.05, casa: 1 })], 60);
    expect(r.ideal).toBe(15);
    expect(r.enviar).toBe(6);
    // Giro pede 3 + 3: só o B não tem em casa.
    expect(r.falta).toBe(2);
    expect(de(r, 'A').falta).toBe(0);
  });

  it('sem venda: mínimo em partes iguais entre quem tem estoque, e nada a comprar', () => {
    const r = calcularEnvio([sku('A', { casa: 10 }), sku('B', { casa: 10 }), sku('C', { casa: 2 }), sku('D')], 60);
    expect(r.linhas.map((l) => l.ideal)).toEqual([5, 5, 5, 0]);
    expect(r).toMatchObject({ enviar: 12, falta: 0 });
  });

  it('grade maior que o mínimo: 1 de cada variação com estoque', () => {
    const r = calcularEnvio(Array.from({ length: 52 }, (_, i) => sku(`S${i}`, { casa: 4 })), 60);
    expect(r.linhas.every((l) => l.enviar === 1)).toBe(true);
    expect(r.enviar).toBe(52);
  });

  it('variação com estoque e sem giro leva 1, porque em casa ela para de vender', () => {
    const r = calcularEnvio([sku('A', { v: 1, casa: 100 }), sku('B', { casa: 8 })], 60);
    expect(de(r, 'B')).toEqual({ codigo: 'B', ideal: 1, enviar: 1, falta: 0 });
  });

  it('nunca passa da casa, não transfere para outra variação e desconta o que está a caminho', () => {
    const r = calcularEnvio([sku('A', { v: 0.5, casa: 1, aCaminho: 4 }), sku('B', { v: 0.5, casa: 90 })], 60);
    expect(de(r, 'A')).toEqual({ codigo: 'A', ideal: 30, enviar: 1, falta: 25 });
    expect(de(r, 'B')).toEqual({ codigo: 'B', ideal: 30, enviar: 30, falta: 0 });
  });

  it('Não repor: só o piso e nunca falta', () => {
    const r = calcularEnvio([sku('A', { v: 1, casa: 100 }), sku('B', { casa: 9, naoRepor: true }), sku('C', { naoRepor: true })], 60);
    expect(de(r, 'B')).toEqual({ codigo: 'B', ideal: 1, enviar: 1, falta: 0 });
    expect(de(r, 'C')).toEqual({ codigo: 'C', ideal: 0, enviar: 0, falta: 0 });
  });

  it('inteiros fecham com o alvo (maior resto)', () => {
    const r = calcularEnvio(['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((c) => sku(c, { v: 0.1, casa: 50 })), 60);
    expect(r.ideal).toBe(42);
    const quebrado = calcularEnvio([sku('A', { v: 0.11, casa: 50 }), sku('B', { v: 0.12, casa: 50 }), sku('C', { v: 0.13, casa: 50 })], 60);
    expect(quebrado.ideal).toBe(22); // ⌈21,6⌉
  });

  it('casa negativa conta como 0; produto vazio não quebra', () => {
    expect(calcularEnvio([sku('A', { v: 1, casa: -3 })], 60)).toMatchObject({ enviar: 0, falta: 60 });
    expect(calcularEnvio([], 60)).toEqual({ ideal: 0, enviar: 0, falta: 0, linhas: [] });
    expect(calcularEnvio([sku('A')], 60)).toMatchObject({ ideal: 0, enviar: 0, falta: 0 });
  });
});
