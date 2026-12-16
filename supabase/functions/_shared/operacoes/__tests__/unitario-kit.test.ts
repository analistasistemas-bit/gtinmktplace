import { describe, expect, it } from 'vitest';
import { lerUnitario, MAX_UNITARIO, unitariosDosKits, type DepsUnitario } from '../unitario-kit.ts';

const deps = (o: Partial<DepsUnitario> = {}): DepsUnitario => ({
  baseDoKit: async (id) => (id === 'KIT' ? { item_id: 'BASE', unidades: 6 } : null),
  componentesDoKitVirtual: async () => null,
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

describe('unitariosDosKits — kit virtual', () => {
  const comps = async (id: string) => (id === 'KV'
    ? [{ item_id: 'A', quantidade: 2, codigo: '001' }, { item_id: 'B', quantidade: 1, codigo: null }] : null);
  const precos: Record<string, { preco: number; precoRegular: number | null } | null> = {
    A: { preco: 30, precoRegular: 40 }, B: { preco: 50, precoRegular: null }, BASE: { preco: 25, precoRegular: null },
  };
  const d = (o: Partial<DepsUnitario> = {}) => deps({ componentesDoKitVirtual: comps, precoAtual: async (i) => precos[i] ?? null, ...o });

  it('cada peça com quantidade, preço de hoje e o "de"; sem preco_atual no topo (aba antiga esconde o bloco)', async () => {
    const r = await unitariosDosKits({ itens: [{ ml_item_id: 'KV' }] }, d());
    expect(r).toEqual([{ ml_item_id: 'KV', pecas: [
      { item_id: 'A', codigo: '001', quantidade: 2, preco_atual: 30, preco_regular: 40 },
      { item_id: 'B', codigo: null, quantidade: 1, preco_atual: 50, preco_regular: null },
    ] }]);
    expect(r[0]).not.toHaveProperty('preco_atual');
  });
  it('peça sem leitura ou com erro → preco_atual null (a tela não soma)', async () => {
    const r = await unitariosDosKits({ itens: [{ ml_item_id: 'KV' }] },
      d({ precoAtual: async (i) => { if (i === 'B') throw new Error('ML 500'); return null; } }));
    expect(r[0]).toMatchObject({ pecas: [{ item_id: 'A', preco_atual: null }, { item_id: 'B', preco_atual: null }] });
  });
  it('kit vinculado tem prioridade; o virtual nem é consultado', async () => {
    let chamou = false;
    const r = await unitariosDosKits(pedido, d({ componentesDoKitVirtual: async () => { chamou = true; return null; } }));
    expect(r[0]).toMatchObject({ base_item_id: 'BASE' });
    expect(chamou).toBe(false);
  });
});
