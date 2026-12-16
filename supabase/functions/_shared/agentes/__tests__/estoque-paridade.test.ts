import { describe, expect, it } from 'vitest';
import { estoqueAcabando } from '../estoque.ts';
import type { LinhaSaldo } from '../estoque-io.ts';
import { coberturaDias, LIMITES } from '../../../../../src/lib/vendas-sku';

const L = (codigo: string, saldo: number): LinhaSaldo => ({
  codigo, codigoPai: 'P', nome: 'N', cor: null, tamanho: null, saldo, custo: 1, tipo: 'simples', base: null, baseCodigoPai: null, multiplicador: null, mlbs: [],
});
const AGORA = new Date('2026-12-16T15:00:00.000Z');

describe('paridade com a tela de Vendas por SKU (coberturaDias)', () => {
  it('mesmo corte e mesmos dias, saldo > 0', () => {
    const casos: [number, number][] = [[10, 30], [14, 30], [15, 30], [7, 17], [100, 3], [1, 1], [44, 100], [5, 1]];
    const linhas = casos.map(([s], i) => L(`s${i}`, s));
    const u = new Map(casos.map(([, v], i) => [`s${i}`, v]));
    const r = estoqueAcabando(linhas, u, null, { orgId: 'o', agora: AGORA });
    if (r.estado !== 'ok') throw new Error('ok esperado');
    const esperado = new Map<string, number>();
    casos.forEach(([s, v], i) => {
      const d = coberturaDias(s, v, false);
      if (typeof d === 'number' && d < LIMITES.coberturaMinDias) esperado.set(`s${i}`, d);
    });
    expect(new Map(r.itens.map((i) => [i.codigo, i.dias_restantes]))).toEqual(esperado);
    expect(esperado.size).toBeGreaterThan(0);
  });

  it('janela = fim − janelaTendenciaDias × 24 h, exatamente como montarVendasSku', () => {
    const r = estoqueAcabando([L('a', 1)], new Map([['a', 9]]), null, { orgId: 'o', agora: AGORA });
    if (r.estado !== 'ok') throw new Error('ok esperado');
    expect(r.janela.inicio).toBe(new Date(AGORA.getTime() - LIMITES.janelaTendenciaDias * 86_400_000).toISOString());
    expect(r.janela.fim).toBe(AGORA.toISOString());
  });

  it('divergência deliberada: saldo <= 0 com venda vale 0 dias (a tela não calcula)', () => {
    const r = estoqueAcabando([L('z', 0), L('n', -3)], new Map([['z', 9], ['n', 9]]), null, { orgId: 'o', agora: AGORA });
    if (r.estado !== 'ok') throw new Error('ok esperado');
    expect(r.itens.map((i) => i.dias_restantes)).toEqual([0, 0]);
    expect(coberturaDias(0, 9, false)).toBe(0); // 0/(9/30)
    expect(coberturaDias(-3, 9, false)).toBeLessThan(0); // a tela daria negativo
  });
});
