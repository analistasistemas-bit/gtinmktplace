// ADR-0233: cópia de catálogo no Full trava o produto; cópia ilegível nunca vira "fora".
import { describe, expect, it, vi } from 'vitest';
import { lerLogisticasComCatalogo } from '../logistica-catalogo';

type Item = { lt?: string | null; rel?: string[]; code?: number };
const ml = (itens: Record<string, Item>) => vi.fn((url: string) => {
  const ids = Object.keys(itens).filter((id) => new RegExp(`\\b${id}\\b`).test(decodeURIComponent(url)));
  return Promise.resolve(new Response(JSON.stringify(ids.map((id) => ({
    code: itens[id].code ?? 200, body: { id, shipping: { logistic_type: itens[id].lt ?? null }, item_relations: (itens[id].rel ?? []).map((r) => ({ id: r })) },
  }))), { status: 200 }));
});
const ler = (itens: Record<string, Item>, ids: string[], apagados = new Set<string>()) =>
  lerLogisticasComCatalogo(ml(itens) as never, () => Promise.resolve('t'), ids, apagados);

describe('lerLogisticasComCatalogo', () => {
  it('cópia no Full conta como Full; ilegível vira erro; apagada não prende', async () => {
    const r = await ler({
      MLB1: { lt: 'xd_drop_off', rel: ['MLB91'] }, MLB2: { lt: 'xd_drop_off', rel: ['MLB92'] }, MLB3: { lt: 'xd_drop_off', rel: ['MLB93'] },
      MLB4: { lt: 'fulfillment' }, MLB5: { lt: 'cross_docking' },
      MLB91: { lt: 'fulfillment' }, MLB92: { code: 500 }, MLB93: { code: 404 },
    }, ['MLB1', 'MLB2', 'MLB3', 'MLB4', 'MLB5']);
    expect(r).toEqual({ MLB1: 'fulfillment', MLB2: 'erro', MLB3: 'xd_drop_off', MLB4: 'fulfillment', MLB5: 'cross_docking' });
  });
  it('item apagado é informado; token recusado deixa tudo em erro', async () => {
    const apagados = new Set<string>();
    expect(await ler({ MLB1: { code: 404 } }, ['MLB1'], apagados)).toEqual({ MLB1: 'erro' });
    expect([...apagados]).toEqual(['MLB1']);
    const f = ml({});
    expect(await lerLogisticasComCatalogo(f as never, () => Promise.reject(new Error('x')), ['MLB1'], new Set())).toEqual({ MLB1: 'erro' });
    expect(f).not.toHaveBeenCalled();
  });
});
