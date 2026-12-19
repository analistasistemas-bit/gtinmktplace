import { describe, it, expect } from 'vitest';
import { relacaoDaCopia, resolverAlvo, escritaDivergente, type AlvoConferencia } from '../conferencia';

const COPIA = {
  id: 'MLB7218306284', seller_id: 1003820507, catalog_listing: true, catalog_product_id: 'MLB70092587',
  item_relations: [{ id: 'MLB7159171892', variation_id: 197583283378 }],
};

describe('relacaoDaCopia (ADR-0229)', () => {
  it('cópia do próprio vendedor → principal, variação e ficha', () => {
    expect(relacaoDaCopia(COPIA, '1003820507')).toEqual({ principal: 'MLB7159171892', variationId: '197583283378', cpid: 'MLB70092587' });
  });
  it('item plano (relação sem variação) → variationId null', () => {
    expect(relacaoDaCopia({ ...COPIA, item_relations: [{ id: 'MLB1' }] }, '1003820507')?.variationId).toBeNull();
  });
  it('anúncio comum, outro vendedor, sem ficha, sem ou com várias relações → null', () => {
    expect(relacaoDaCopia({ ...COPIA, catalog_listing: false }, '1003820507')).toBeNull();
    expect(relacaoDaCopia(COPIA, '999')).toBeNull();
    expect(relacaoDaCopia({ ...COPIA, catalog_product_id: null }, '1003820507')).toBeNull();
    expect(relacaoDaCopia({ ...COPIA, item_relations: [] }, '1003820507')).toBeNull();
    expect(relacaoDaCopia({ ...COPIA, item_relations: [{ id: 'A' }, { id: 'B' }] }, '1003820507')).toBeNull();
  });
});

function fakeAdmin(tabelas: Record<string, Record<string, unknown>[]>, erro?: string) {
  return {
    from: (t: string) => {
      const filtros: Array<(r: Record<string, unknown>) => boolean> = [];
      const exec = () => erro
        ? { data: null, error: { message: erro } }
        : { data: (tabelas[t] ?? []).filter((r) => filtros.every((f) => f(r))), error: null };
      const api: Record<string, unknown> = {
        select: () => api,
        eq: (c: string, v: unknown) => { filtros.push((r) => r[c] === v); return api; },
        maybeSingle: () => { const r = exec(); return Promise.resolve(r.error ? r : { data: r.data![0] ?? null, error: null }); },
        then: (ok: (x: unknown) => unknown) => Promise.resolve(exec()).then(ok),
      };
      return api;
    },
  } as never;
}

describe('resolverAlvo (ADR-0229)', () => {
  const ORG = 'org-1';
  const base = {
    variacoes: [
      { id: 'v-hortela', org_id: ORG, codigo: '00844993', familia_id: 'fam-1', gtin: '7891113566360', cor: 'Hortelã 5807', ml_variation_id: '197583283378', excluida_da_publicacao: false, catalog_status: 'vinculado', catalog_erro: null },
      { id: 'v-outra-org', org_id: 'org-2', codigo: 'X', familia_id: 'fam-2', gtin: '1', cor: 'Azul', ml_variation_id: '555', excluida_da_publicacao: false },
      { id: 'v-up', org_id: ORG, codigo: 'SKU-UP', familia_id: 'fam-up', gtin: '222', cor: 'Rosa' },
    ],
    anuncios_externos: [{ id: 'ae-1', org_id: ORG, codigo_pai: '00999' }],
    anuncios_externos_itens: [{ id: 'it-1', item_externo_id: 'MLB-UP-1', sku: 'SKU-UP', variacao_id: 'v-up', anuncio_externo_id: 'ae-1', catalog_status: null, catalog_erro: null }],
  };

  it('Legacy: variação pelo ml_variation_id da relação, na org', async () => {
    const a = await resolverAlvo(fakeAdmin(base), ORG, { principal: 'MLB7159171892', variationId: '197583283378', cpid: 'X' });
    expect(a).toMatchObject({ tabela: 'variacoes', id: 'v-hortela', cor: 'Hortelã 5807', gtin: '7891113566360', familiaId: 'fam-1' });
  });
  it('Legacy de outra org → null', async () => {
    expect(await resolverAlvo(fakeAdmin(base), ORG, { principal: 'MLB9', variationId: '555', cpid: 'X' })).toBeNull();
  });
  it('UP: item filho → variação dele', async () => {
    const a = await resolverAlvo(fakeAdmin(base), ORG, { principal: 'MLB-UP-1', variationId: null, cpid: 'X' });
    expect(a).toMatchObject({ tabela: 'anuncios_externos_itens', id: 'it-1', sku: 'SKU-UP', cor: 'Rosa', gtin: '222', familiaId: 'fam-up' });
  });
  it('UP de outra org → null', async () => {
    expect(await resolverAlvo(fakeAdmin(base), 'org-2', { principal: 'MLB-UP-1', variationId: null, cpid: 'X' })).toBeNull();
  });
  it('erro de banco lança (retry), nunca vira "não é nosso"', async () => {
    await expect(resolverAlvo(fakeAdmin(base, 'timeout'), ORG, { principal: 'MLB1', variationId: '1', cpid: 'X' })).rejects.toThrow(/timeout/);
  });
});

describe('escritaDivergente (ADR-0229)', () => {
  const alvo: AlvoConferencia = { tabela: 'variacoes', id: 'v', sku: 's', cor: 'Hortelã 5807', gtin: 'g', familiaId: 'f', catalog_status: 'vinculado', catalog_erro: null };
  const c = { cpid: 'MLB70092587', motivo: 'cor_x', corFicha: '2676 - VERDE CANDY', incerta: false };
  it('primeira vez → grava ficha_divergente e alerta', () => {
    const e = escritaDivergente(alvo, c);
    expect(e.values).toMatchObject({ catalog_status: 'ficha_divergente', catalog_product_id: 'MLB70092587' });
    expect(e.novo).toBe(true);
  });
  it('já gravada com a mesma mensagem → não realerta', () => {
    const e1 = escritaDivergente(alvo, c);
    expect(escritaDivergente({ ...alvo, catalog_status: 'ficha_divergente', catalog_erro: e1.values.catalog_erro }, c).novo).toBe(false);
  });
});
