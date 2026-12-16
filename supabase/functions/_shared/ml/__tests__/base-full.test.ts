import { describe, it, expect, vi } from 'vitest';
import { baseTemFullML, itemNoFullML } from '../base-full.ts';

function admin(anuncios: unknown[], filhos: unknown[]) {
  return {
    from: (t: string) => {
      const api: Record<string, unknown> = {
        select: () => api, eq: () => api, in: () => api,
        then: (res: (v: unknown) => unknown) =>
          Promise.resolve({ data: t === 'anuncios_externos' ? anuncios : filhos, error: null }).then(res),
      };
      return api;
    },
  } as never;
}
const resp = (corpo: unknown) => vi.fn(async () => ({ ok: true, json: async () => corpo }) as Response);
const tok = async () => 't';

describe('baseTemFullML', () => {
  it('item fulfillment → true', async () => {
    const f = resp([{ code: 200, body: { id: 'MLB1', shipping: { logistic_type: 'fulfillment' } } }]);
    expect(await baseTemFullML(admin([{ id: 'a', item_externo_id: 'MLB1' }], []), 'o', '1', tok, f as never)).toBe(true);
  });
  it('sem Full → false', async () => {
    const f = resp([{ code: 200, body: { id: 'MLB1', shipping: { logistic_type: 'xd_drop_off' } } }]);
    expect(await baseTemFullML(admin([{ id: 'a', item_externo_id: 'MLB1' }], []), 'o', '1', tok, f as never)).toBe(false);
  });
  it('id ausente no bloco → erro', async () => {
    const f = resp([{ code: 200, body: { id: 'MLB1', shipping: { logistic_type: 'xd_drop_off' } } }, { code: 404 }]);
    const a = admin([{ id: 'a', item_externo_id: 'MLB1' }, { id: 'b', item_externo_id: 'MLB2' }], []);
    expect(await baseTemFullML(a, 'o', '1', tok, f as never)).toBe('erro');
  });
  it('raiz UP sem item_externo_id usa os filhos não retirados', async () => {
    const f = resp([{ code: 200, body: { id: 'MLBF', shipping: { logistic_type: 'fulfillment' } } }]);
    const a = admin([{ id: 'a', item_externo_id: null }],
      [{ item_externo_id: 'MLBF', retirado: false }, { item_externo_id: 'MLBX', retirado: true }]);
    expect(await baseTemFullML(a, 'o', '1', tok, f as never)).toBe(true);
    expect(String(f.mock.calls[0][0])).toContain('ids=MLBF&');
  });
});

describe('baseTemFullML — cópia de catálogo e locais do UP (ADR-0223 §5)', () => {
  const rota = (mapa: (url: string) => { ok: boolean; corpo?: unknown }) => vi.fn(async (url: string) => {
    const r = mapa(String(url));
    return { ok: r.ok, status: r.ok ? 200 : 500, json: async () => r.corpo } as Response;
  });
  const base = admin([{ id: 'a', item_externo_id: 'MLB1' }], []);
  const principal = (extra: object) => ({ ok: true, corpo: [{ code: 200, body: { id: 'MLB1', shipping: { logistic_type: 'xd_drop_off' }, ...extra } }] });

  it('cópia de catálogo (item_relations) no Full → true', async () => {
    const f = rota((u) => (u.includes('ids=MLB9') ? { ok: true, corpo: [{ code: 200, body: { id: 'MLB9', shipping: { logistic_type: 'fulfillment' } } }] }
      : principal({ item_relations: [{ id: 'MLB9' }] })));
    expect(await baseTemFullML(base, 'o', '1', tok, f as never)).toBe(true);
  });

  it('UP com local meli_facility → true', async () => {
    const f = rota((u) => (u.includes('/user-products/UP1/stock') ? { ok: true, corpo: { locations: [{ type: 'selling_address', quantity: 1 }, { type: 'meli_facility', quantity: 3 }] } }
      : principal({ user_product_id: 'UP1' })));
    expect(await baseTemFullML(base, 'o', '1', tok, f as never)).toBe(true);
  });

  it('locais do UP ilegíveis → erro', async () => {
    const f = rota((u) => (u.includes('/user-products/UP1/stock') ? { ok: false } : principal({ user_product_id: 'UP1' })));
    expect(await baseTemFullML(base, 'o', '1', tok, f as never)).toBe('erro');
  });

  it('locais do UP ilegíveis → loga stock_nao_lido com UP e HTTP e segue erro', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = rota((u) => (u.includes('/user-products/UP1/stock') ? { ok: false } : principal({ user_product_id: 'UP1' })));
    expect(await baseTemFullML(base, 'o', '1', tok, f as never)).toBe('erro');
    expect(warn).toHaveBeenCalledWith('stock_nao_lido', { up: 'UP1', http: 500 });
    warn.mockRestore();
  });

  it.each([[{ locations: [{}] }], [{ locations: [{ type: 7 }] }], [{ locations: [null] }], [{ locations: {} }],
    [{ locations: [{ type: '', quantity: 2 }] }], [{ locations: [{ type: '   ', quantity: 2 }] }]])(
    '/stock 200 com estrutura ilegível %j → erro + stock_nao_lido (N3)', async (corpo) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const f = rota((u) => (u.includes('/user-products/UP1/stock') ? { ok: true, corpo } : principal({ user_product_id: 'UP1' })));
      expect(await baseTemFullML(base, 'o', '1', tok, f as never)).toBe('erro');
      expect(warn).toHaveBeenCalledWith('stock_nao_lido', { up: 'UP1', http: 200 });
      warn.mockRestore();
    });

  it('cópia de catálogo ilegível → erro', async () => {
    const f = rota((u) => (u.includes('ids=MLB9') ? { ok: false } : principal({ item_relations: [{ id: 'MLB9' }] })));
    expect(await baseTemFullML(base, 'o', '1', tok, f as never)).toBe('erro');
  });

  it('UP só com selling_address e cópia fora do Full → false', async () => {
    const f = rota((u) => (u.includes('/user-products/UP1/stock') ? { ok: true, corpo: { locations: [{ type: 'selling_address', quantity: 1 }] } }
      : u.includes('ids=MLB9') ? { ok: true, corpo: [{ code: 200, body: { id: 'MLB9', shipping: { logistic_type: 'xd_drop_off' } } }] }
        : principal({ user_product_id: 'UP1', item_relations: [{ id: 'MLB9' }] })));
    expect(await baseTemFullML(base, 'o', '1', tok, f as never)).toBe(false);
  });
});

describe('itemNoFullML com o UP conhecido (ADR-0223 §5, R2)', () => {
  const rota = (mapa: (url: string) => { ok: boolean; corpo?: unknown }) => vi.fn(async (url: string) => {
    const r = mapa(String(url));
    return { ok: r.ok, status: r.ok ? 200 : 500, json: async () => r.corpo } as Response;
  });
  const item = (extra: object) => ({ ok: true, corpo: [{ code: 200, body: { id: 'MLB1', shipping: { logistic_type: 'xd_drop_off' }, ...extra } }] });
  const stock = (tipos: string[]) => ({ ok: true, corpo: { locations: tipos.map((type) => ({ type, quantity: 1 })) } });

  it('item sem user_product_id: lê o /stock do UP conhecido; meli_facility → Full', async () => {
    const f = rota((u) => (u.includes('/user-products/UP1/stock') ? stock(['meli_facility']) : item({})));
    expect(await itemNoFullML(['MLB1'], tok, f as never, 'MLB1', 'UP1')).toBe('UP1');
  });
  it('item sem user_product_id e /stock do UP conhecido ilegível → erro', async () => {
    const f = rota((u) => (u.includes('/user-products/UP1/stock') ? { ok: false } : item({})));
    expect(await itemNoFullML(['MLB1'], tok, f as never, 'MLB1', 'UP1')).toBe('erro');
  });
  it('UP do item diferente do conhecido → erro (reagenda), sem decidir pelo UP do item', async () => {
    const f = rota((u) => (u.includes('/stock') ? stock(['selling_address']) : item({ user_product_id: 'UP2' })));
    expect(await itemNoFullML(['MLB1'], tok, f as never, 'MLB1', 'UP1')).toBe('erro');
  });
  it('UP do item diferente do conhecido e item fulfillment → erro (reagenda), não Full', async () => {
    const f = rota((u) => (u.includes('/stock') ? stock(['selling_address'])
      : { ok: true, corpo: [{ code: 200, body: { id: 'MLB1', shipping: { logistic_type: 'fulfillment' }, user_product_id: 'UP2' } }] }));
    expect(await itemNoFullML(['MLB1'], tok, f as never, 'MLB1', 'UP1')).toBe('erro');
  });
  it('UP do item igual ao conhecido, só selling_address → null', async () => {
    const f = rota((u) => (u.includes('/user-products/UP1/stock') ? stock(['selling_address']) : item({ user_product_id: 'UP1' })));
    expect(await itemNoFullML(['MLB1'], tok, f as never, 'MLB1', 'UP1')).toBe(null);
  });
});
