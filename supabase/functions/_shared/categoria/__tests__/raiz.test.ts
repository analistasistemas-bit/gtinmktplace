import { describe, it, expect, vi } from 'vitest';
import { comPrazo, lerRaizCategoria } from '../raiz';

const resposta = (body: unknown, ok = true) => ({ ok, json: async () => body }) as unknown as Response;
const pendura = <T>() => new Promise<T>(() => {});

function deps(over: Partial<Parameters<typeof lerRaizCategoria>[1]> = {}) {
  const gravados: Array<[string, string]> = [];
  const fetchFn = vi.fn(async () => resposta({ path_from_root: [{ id: 'MLB1246' }, { id: 'MLB1265' }] }));
  return {
    gravados,
    fetchFn,
    d: {
      fetchFn: fetchFn as unknown as typeof fetch,
      cacheGet: vi.fn(async () => null),
      cacheSet: vi.fn(async (k: string, v: string) => { gravados.push([k, v]); }),
      timeoutMs: 200,
      ...over,
    },
  };
}

describe('lerRaizCategoria', () => {
  it('lê path_from_root[0].id e grava no cache', async () => {
    const { d, gravados, fetchFn } = deps();
    expect(await lerRaizCategoria('MLB1265', d)).toBe('MLB1246');
    expect(fetchFn).toHaveBeenCalledWith('https://api.mercadolibre.com/categories/MLB1265', expect.anything());
    expect(gravados).toEqual([['catraiz:MLB1265', 'MLB1246']]);
  });

  it('cache válido → sem fetch', async () => {
    const { d, fetchFn } = deps({ cacheGet: vi.fn(async () => 'MLB1246') });
    expect(await lerRaizCategoria('MLB1265', d)).toBe('MLB1246');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('cache com valor fora do formato é ignorado', async () => {
    const { d, fetchFn } = deps({ cacheGet: vi.fn(async () => 'Beleza e Cuidado Pessoal') });
    expect(await lerRaizCategoria('MLB1265', d)).toBe('MLB1246');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['404', resposta({}, false)],
    ['JSON inválido', { ok: true, json: async () => { throw new Error('json'); } } as unknown as Response],
    ['path vazio', resposta({ path_from_root: [] })],
    ['id fora do formato', resposta({ path_from_root: [{ id: 'Beleza' }] })],
  ])('%s → null sem gravação', async (_n, r) => {
    const { d, gravados } = deps({ fetchFn: vi.fn(async () => r) as unknown as typeof fetch });
    expect(await lerRaizCategoria('MLB1265', d)).toBeNull();
    expect(gravados).toEqual([]);
  });

  it('id de entrada inválido → null sem fetch', async () => {
    const { d, fetchFn } = deps();
    expect(await lerRaizCategoria('MLB1265/../users/me', d)).toBeNull();
    expect(await lerRaizCategoria('', d)).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('cacheGet rejeita → segue para o fetch', async () => {
    const { d } = deps({ cacheGet: vi.fn(async () => { throw new Error('redis'); }) });
    expect(await lerRaizCategoria('MLB1265', d)).toBe('MLB1246');
  });

  it('cacheGet pendura → segue para o fetch dentro do prazo', async () => {
    const { d } = deps({ cacheGet: vi.fn(() => pendura<string | null>()) });
    const t0 = Date.now();
    expect(await lerRaizCategoria('MLB1265', d)).toBe('MLB1246');
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it('cacheSet rejeita → resposta não muda', async () => {
    const { d } = deps({ cacheSet: vi.fn(async () => { throw new Error('redis'); }) });
    expect(await lerRaizCategoria('MLB1265', d)).toBe('MLB1246');
  });

  it('fetch rejeita → null', async () => {
    const { d } = deps({ fetchFn: vi.fn(async () => { throw new Error('rede'); }) as unknown as typeof fetch });
    expect(await lerRaizCategoria('MLB1265', d)).toBeNull();
  });

  it('fetch pendura → null no prazo total', async () => {
    const { d } = deps({ fetchFn: vi.fn(() => pendura<Response>()) as unknown as typeof fetch });
    const t0 = Date.now();
    expect(await lerRaizCategoria('MLB1265', d)).toBeNull();
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});

describe('comPrazo', () => {
  it('resolve com o valor quando chega antes do prazo', async () => {
    expect(await comPrazo(Promise.resolve(1), 50, 0)).toBe(1);
  });
  it('rejeição vira fallback', async () => {
    expect(await comPrazo(Promise.reject(new Error('x')), 50, 'fb')).toBe('fb');
  });
  it('pendurada vira fallback no prazo', async () => {
    expect(await comPrazo(pendura<number>(), 20, 7)).toBe(7);
  });
});
