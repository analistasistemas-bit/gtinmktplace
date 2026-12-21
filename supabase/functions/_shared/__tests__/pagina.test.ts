import { describe, expect, it } from 'vitest';
import { paginarTudo } from '../pagina.ts';

/** Banco de `total` linhas em páginas de 10; registra os offsets pedidos e o pico de leituras simultâneas. */
function banco(total: number, falhaEm?: number) {
  const pedidos: number[] = [];
  let emVoo = 0;
  const r = { pedidos, pico: 0, pagina: async (de: number, ate: number) => {
    pedidos.push(de);
    r.pico = Math.max(r.pico, ++emVoo);
    await new Promise((ok) => setTimeout(ok, (de / 10) % 2 ? 1 : 4)); // chega fora de ordem
    emVoo--;
    if (de === falhaEm) return { data: null, error: { message: 'caiu' } };
    return { data: Array.from({ length: Math.max(0, Math.min(ate + 1, total) - de) }, (_, i) => de + i), error: null };
  } };
  return r;
}
const seq = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('paginarTudo', () => {
  it('padrão: uma página por vez, para na incompleta', async () => {
    const b = banco(25);
    expect(await paginarTudo(b.pagina, 10)).toEqual(seq(25));
    expect(b.pedidos).toEqual([0, 10, 20]);
    expect(b.pico).toBe(1);
  });

  it('em ondas: todas as linhas, em ordem, sem repetir, inclusive em múltiplo exato da página', async () => {
    for (const total of [0, 9, 10, 11, 40, 41, 75, 100]) {
      expect(await paginarTudo(banco(total).pagina, 10, 3)).toEqual(seq(total));
    }
  });

  it('em ondas: conta pequena lê uma página só; a grande respeita o limite simultâneo', async () => {
    const pequena = banco(5);
    await paginarTudo(pequena.pagina, 10, 3);
    expect(pequena.pedidos).toEqual([0]);
    const grande = banco(75);
    await paginarTudo(grande.pagina, 10, 3);
    expect(grande.pico).toBe(3);
  });

  it('em ondas: erro em qualquer página lança, nunca devolve lista parcial', async () => {
    await expect(paginarTudo(banco(75, 30).pagina, 10, 3)).rejects.toThrow('página 30: caiu');
  });
});
