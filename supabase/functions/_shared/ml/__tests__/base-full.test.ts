import { describe, it, expect, vi } from 'vitest';
import { baseTemFullML } from '../base-full.ts';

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
