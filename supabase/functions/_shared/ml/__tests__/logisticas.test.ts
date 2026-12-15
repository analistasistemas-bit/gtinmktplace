import { describe, it, expect } from 'vitest';
import { lerLogisticasML } from '../logisticas.ts';

// ADR-0223 (deferred 8/9): adaptador real do multiget de logística, com fetch falso.
const tok = () => Promise.resolve('t');
const bulk = (linhas: unknown, status = 200) => new Response(JSON.stringify(linhas), { status });
const ok = (id: string, lt: unknown) => ({ status_code: 200, body: { id, shipping: { logistic_type: lt } } });

describe('lerLogisticasML', () => {
  it('lê por blocos de 20 e devolve a logística de cada id', async () => {
    const urls: string[] = [];
    const ids = Array.from({ length: 21 }, (_, i) => `MLB${i}`);
    const f = (async (u: string) => {
      urls.push(u);
      const pedidos = new URL(u).searchParams.get('ids')!.split(',');
      return bulk(pedidos.map((id) => ok(id, id === 'MLB20' ? 'fulfillment' : 'xd_drop_off')));
    }) as unknown as typeof fetch;
    const r = await lerLogisticasML(f, tok, ids);
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain('/items/bulk?ids=');
    expect(r.MLB0).toBe('xd_drop_off');
    expect(r.MLB20).toBe('fulfillment');
  });

  it('404 por item: erro (nunca "fora do Full") e marcado como apagado', async () => {
    const apagados = new Set<string>();
    const f = (async () => bulk([ok('MLB1', 'xd_drop_off'), { status_code: 404 }])) as unknown as typeof fetch;
    const r = await lerLogisticasML(f, tok, ['MLB1', 'MLB2'], apagados);
    expect(r).toEqual({ MLB1: 'xd_drop_off', MLB2: 'erro' });
    expect([...apagados]).toEqual(['MLB2']);
  });

  it('5xx no bloco: todos erro, nenhum apagado', async () => {
    const apagados = new Set<string>();
    const f = (async () => bulk({ message: 'x' }, 503)) as unknown as typeof fetch;
    expect(await lerLogisticasML(f, tok, ['MLB1', 'MLB2'], apagados)).toEqual({ MLB1: 'erro', MLB2: 'erro' });
    expect(apagados.size).toBe(0);
  });

  it('resposta parcial: id ausente fica erro, sem virar apagado', async () => {
    const apagados = new Set<string>();
    const f = (async () => bulk([ok('MLB1', null)])) as unknown as typeof fetch;
    expect(await lerLogisticasML(f, tok, ['MLB1', 'MLB2'], apagados)).toEqual({ MLB1: null, MLB2: 'erro' });
    expect(apagados.size).toBe(0);
  });

  it('erro de rede: todos erro', async () => {
    const f = (async () => { throw new Error('reset'); }) as unknown as typeof fetch;
    expect(await lerLogisticasML(f, tok, ['MLB1'])).toEqual({ MLB1: 'erro' });
  });
});
