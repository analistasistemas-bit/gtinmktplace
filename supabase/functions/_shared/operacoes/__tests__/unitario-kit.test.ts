import { describe, expect, it } from 'vitest';
import { lerUnitario, MAX_UNITARIO, unitariosDosKits, type DepsUnitario } from '../unitario-kit.ts';

const deps = (o: Partial<DepsUnitario> = {}): DepsUnitario => ({
  baseDoKit: async (id) => (id === 'KIT' ? { item_id: 'BASE', unidades: 6 } : null),
  precoAtual: async () => ({ preco: 25, precoRegular: null }),
  ...o,
});
const pedido = { itens: [{ ml_item_id: 'KIT' }] };

describe('lerUnitario', () => {
  it('aceita só o id', () => {
    expect(lerUnitario({ itens: [{ ml_item_id: 'KIT' }] })).toEqual({ itens: [{ ml_item_id: 'KIT' }] });
  });
  it.each([
    [{ itens: [{ ml_item_id: 'KIT', preco: 73.08, preco_original: 84 }] }], // formato antigo (bundle de antes de 01/12)
    [{ itens: [] }],
    [{ itens: [{ ml_item_id: '' }] }],
    [{ itens: [{}] }],
    [{ itens: Array.from({ length: MAX_UNITARIO + 1 }, () => ({ ml_item_id: 'K' })) }],
  ])('recusa pedido inválido %#', (b) => expect(lerUnitario(b)).toBeNull());
});

describe('unitariosDosKits', () => {
  it('sem promoção → preço cheio, regular null', async () => {
    expect(await unitariosDosKits(pedido, deps()))
      .toEqual([{ ml_item_id: 'KIT', base_item_id: 'BASE', unidades: 6, preco_atual: 25, preco_regular: null }]);
  });
  it('em promoção → preço da promoção e o "de"', async () => {
    const r = await unitariosDosKits(pedido, deps({ precoAtual: async () => ({ preco: 20, precoRegular: 25 }) }));
    expect(r[0]).toMatchObject({ preco_atual: 20, preco_regular: 25 });
  });
  it('regular ≤ atual (lixo do ML) → sem promoção', async () => {
    const r = await unitariosDosKits(pedido, deps({ precoAtual: async () => ({ preco: 25, precoRegular: 25 }) }));
    expect(r[0].preco_regular).toBeNull();
  });
  it('não é kit, sem leitura, preço zero ou erro → fora da resposta (nunca lança)', async () => {
    expect(await unitariosDosKits({ itens: [{ ml_item_id: 'AVULSO' }] }, deps())).toEqual([]);
    expect(await unitariosDosKits(pedido, deps({ precoAtual: async () => null }))).toEqual([]);
    expect(await unitariosDosKits(pedido, deps({ precoAtual: async () => ({ preco: 0, precoRegular: null }) }))).toEqual([]);
    expect(await unitariosDosKits(pedido, deps({ precoAtual: async () => { throw new Error('ML 500'); } }))).toEqual([]);
  });
});
