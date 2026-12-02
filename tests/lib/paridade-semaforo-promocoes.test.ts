import { describe, expect, it } from 'vitest';
import { calcularSemaforo } from '../../src/lib/semaforo';
import { calcularSemaforo as calcularSemaforoEdge } from '../../supabase/functions/_shared/preco/semaforo';
import { semaforo } from '../../supabase/functions/_shared/promocoes/projecao';

describe('paridade semáforo front × promoções', () => {
  const casos: [number | null, number, number | null][] = [
    [null, 10, 5], [10, 10, 5], [9, 10, 5], [4.99, 10, 5], [4.99, 10, 0], [4.99, 10, null], [-3, 10, 5], [35, 30, 59.8],
  ];
  it.each(casos)('liquido=%s piso=%s custo=%s', (l, p, c) => {
    expect(semaforo(l, p, c)).toBe(calcularSemaforo(l, p, c));
    expect(calcularSemaforoEdge(l, p, c)).toBe(calcularSemaforo(l, p, c));
  });
});

describe('semáforo com régua de preço (ADR-0212)', () => {
  type Regua = { modo: 'liquido' | 'preco_venda'; preco: number | null };
  const casos: [number | null, number, number | null, Regua, string][] = [
    [30, 18.39, 2.98, { modo: 'preco_venda', preco: 18.39 }, 'verde'],
    [30, 18.39, 2.98, { modo: 'preco_venda', preco: 18.34 }, 'amarelo'],
    [2, 18.39, 2.98, { modo: 'preco_venda', preco: 25 }, 'vermelho'],
    [30, 18.39, 2.98, { modo: 'preco_venda', preco: null }, 'indisponivel'],
    [null, 18.39, 2.98, { modo: 'preco_venda', preco: 20 }, 'indisponivel'],
    // modo líquido ignora o preço: mesmo resultado de hoje
    [30, 18.39, 2.98, { modo: 'liquido', preco: 999 }, 'verde'],
    [10, 18.39, 2.98, { modo: 'liquido', preco: 999 }, 'amarelo'],
    [2, 18.39, 2.98, { modo: 'liquido', preco: 999 }, 'vermelho'],
    [30, 18.39, 2.98, { modo: 'liquido', preco: null }, 'verde'],
  ];
  it.each(casos)('liquido=%s piso=%s custo=%s regua=%j -> %s', (l, p, c, r, esperado) => {
    expect(calcularSemaforo(l, p, c, r)).toBe(esperado);
    expect(calcularSemaforoEdge(l, p, c, r)).toBe(esperado);
    expect(semaforo(l, p, c, r)).toBe(esperado);
  });
});
