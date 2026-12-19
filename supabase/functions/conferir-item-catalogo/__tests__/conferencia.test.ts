import { describe, it, expect } from 'vitest';
import { relacaoDaCopia, resolverAlvo, escritaDivergente, ehAnuncioLocal, type AlvoConferencia } from '../conferencia';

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
  it('anúncio comum, outro vendedor ou várias relações → nao_copia', () => {
    expect(relacaoDaCopia({ ...COPIA, catalog_listing: false }, '1003820507')).toBe('nao_copia');
    expect(relacaoDaCopia(COPIA, '999')).toBe('nao_copia');
    expect(relacaoDaCopia({ ...COPIA, item_relations: [{ id: 'A' }, { id: 'B' }] }, '1003820507')).toBe('nao_copia');
  });
  it('cópia do vendedor ainda sem ficha ou sem relação → incompleta (tentar de novo, nunca concluir)', () => {
    expect(relacaoDaCopia({ ...COPIA, catalog_product_id: null }, '1003820507')).toBe('incompleta');
    expect(relacaoDaCopia({ ...COPIA, item_relations: [] }, '1003820507')).toBe('incompleta');
  });
});

function fakeAdmin(tabelas: Record<string, Record<string, unknown>[]>, erro?: string) {
  return {
    from: (t: string) => {
      const filtros: Array<(r: Record<string, unknown>) => boolean> = [];
      let ordem: string | null = null;
      const exec = () => {
        if (erro) return { data: null, error: { message: erro } };
        const linhas = (tabelas[t] ?? []).filter((r) => filtros.every((f) => f(r)));
        if (ordem) linhas.sort((a, b) => String(b[ordem!]).localeCompare(String(a[ordem!]))); // desc
        return { data: linhas, error: null };
      };
      const api: Record<string, unknown> = {
        select: () => api,
        eq: (c: string, v: unknown) => { filtros.push((r) => r[c] === v); return api; },
        in: (c: string, v: unknown[]) => { filtros.push((r) => v.includes(r[c])); return api; },
        not: (c: string) => { filtros.push((r) => r[c] != null); return api; },
        order: (c: string) => { ordem = c; return api; },
        limit: () => api,
        // Como o PostgREST: mais de uma linha no maybeSingle é erro.
        maybeSingle: () => {
          const r = exec();
          if (r.error) return Promise.resolve(r);
          if (r.data!.length > 1) return Promise.resolve({ data: null, error: { message: 'multiple rows' } });
          return Promise.resolve({ data: r.data![0] ?? null, error: null });
        },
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
    anuncios_externos_itens: [{ id: 'it-1', org_id: ORG, item_externo_id: 'MLB-UP-1', sku: 'SKU-UP', variacao_id: 'v-up', anuncio_externo_id: 'ae-1', catalog_status: null, catalog_erro: null }],
  };

  it('Legacy: variação pelo ml_variation_id da relação, na org', async () => {
    const a = await resolverAlvo(fakeAdmin(base), ORG, { principal: 'MLB7159171892', variationId: '197583283378', cpid: 'X' });
    expect(a).toMatchObject({ tabela: 'variacoes', id: 'v-hortela', cor: 'Hortelã 5807', gtin: '7891113566360', familiaId: 'fam-1' });
  });
  it('reingest: mesma ml_variation_id em duas famílias → a da família publicada mais recente', async () => {
    const reingest = {
      ...base,
      variacoes: [...base.variacoes, { ...base.variacoes[0], id: 'v-hortela-nova', familia_id: 'fam-1b', cor: 'Hortelã 5807 nova' }],
      familias: [
        { id: 'fam-1', org_id: ORG, publicado_em: '2026-10-01T00:00:00Z' },
        { id: 'fam-1b', org_id: ORG, publicado_em: '2026-12-01T00:00:00Z' },
      ],
    };
    const a = await resolverAlvo(fakeAdmin(reingest), ORG, { principal: 'MLB7159171892', variationId: '197583283378', cpid: 'X' });
    expect(a).toMatchObject({ id: 'v-hortela-nova', familiaId: 'fam-1b' });
  });
  it('Legacy de outra org → null', async () => {
    expect(await resolverAlvo(fakeAdmin(base), ORG, { principal: 'MLB9', variationId: '555', cpid: 'X' })).toBeNull();
  });
  it('UP: item filho → variação dele', async () => {
    const a = await resolverAlvo(fakeAdmin(base), ORG, { principal: 'MLB-UP-1', variationId: null, cpid: 'X' });
    expect(a).toMatchObject({ tabela: 'anuncios_externos_itens', id: 'it-1', sku: 'SKU-UP', cor: 'Rosa', gtin: '222', familiaId: 'fam-up' });
  });
  it('mesmo MLB numa linha antiga de outra org não atrapalha (filtro de org antes do maybeSingle)', async () => {
    const comOutra = { ...base, anuncios_externos_itens: [...base.anuncios_externos_itens, { id: 'it-x', org_id: 'org-2', item_externo_id: 'MLB-UP-1', sku: 'Z', variacao_id: null, anuncio_externo_id: 'ae-x' }] };
    expect((await resolverAlvo(fakeAdmin(comOutra), ORG, { principal: 'MLB-UP-1', variationId: null, cpid: 'X' }))?.id).toBe('it-1');
  });
  it('UP de outra org → null', async () => {
    expect(await resolverAlvo(fakeAdmin(base), 'org-2', { principal: 'MLB-UP-1', variationId: null, cpid: 'X' })).toBeNull();
  });
  it('erro de banco lança (retry), nunca vira "não é nosso"', async () => {
    await expect(resolverAlvo(fakeAdmin(base, 'timeout'), ORG, { principal: 'MLB1', variationId: '1', cpid: 'X' })).rejects.toThrow(/timeout/);
  });
});

describe('escritaDivergente (ADR-0229)', () => {
  it('grava ficha_divergente com a ficha da cópia', () => {
    const alvo: AlvoConferencia = { tabela: 'variacoes', id: 'v', sku: 's', cor: 'Hortelã 5807', gtin: 'g', familiaId: 'f', catalog_status: 'vinculado', catalog_erro: null };
    const e = escritaDivergente(alvo, { cpid: 'MLB70092587', motivo: 'cor_x', corFicha: '2676 - VERDE CANDY', incerta: false });
    expect(e).toMatchObject({ catalog_status: 'ficha_divergente', catalog_product_id: 'MLB70092587' });
    expect(e.catalog_erro.length).toBeGreaterThan(0);
  });
});

describe('revisão Fable r4 (ADR-0229)', () => {
  it('cópia encerrada → encerrada (sem alerta, sem regravar)', () => {
    expect(relacaoDaCopia({ ...COPIA, status: 'closed' }, '1003820507')).toBe('encerrada');
  });
  it('item que já nasce de catálogo é anúncio local → o vincular-catalogo confere', async () => {
    const adm = fakeAdmin({ familias: [{ id: 'f', org_id: 'org-1', ml_item_id: 'MLB5322386919' }] });
    expect(await ehAnuncioLocal(adm, 'org-1', 'MLB5322386919')).toBe(true);
    expect(await ehAnuncioLocal(adm, 'org-2', 'MLB5322386919')).toBe(false);
    expect(await ehAnuncioLocal(adm, 'org-1', 'MLB0')).toBe(false);
  });
  it('erro de banco no teste de anúncio local lança', async () => {
    await expect(ehAnuncioLocal(fakeAdmin({}, 'timeout'), 'org-1', 'MLB1')).rejects.toThrow(/timeout/);
  });
});
