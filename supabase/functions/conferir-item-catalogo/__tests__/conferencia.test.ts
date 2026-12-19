import { describe, it, expect } from 'vitest';
import { principaisDaCopia, familiasPorPrincipais } from '../conferencia';

describe('principaisDaCopia (ADR-0229)', () => {
  const COPIA = { id: 'MLB7218306284', seller_id: 1003820507, catalog_listing: true, item_relations: [{ id: 'MLB7159171892', variation_id: 197583283378 }] };

  it('cópia de catálogo do próprio vendedor → anúncios principais', () => {
    expect(principaisDaCopia(COPIA, '1003820507')).toEqual(['MLB7159171892']);
  });
  it('anúncio comum (não catálogo) → nada', () => {
    expect(principaisDaCopia({ ...COPIA, catalog_listing: false }, '1003820507')).toEqual([]);
  });
  it('cópia de outro vendedor → nada', () => {
    expect(principaisDaCopia(COPIA, '999')).toEqual([]);
  });
  it('sem relação ou relação sem id → nada', () => {
    expect(principaisDaCopia({ ...COPIA, item_relations: [] }, '1003820507')).toEqual([]);
    expect(principaisDaCopia({ ...COPIA, item_relations: [{}] }, '1003820507')).toEqual([]);
  });
});

// Fake mínimo do supabase: select/eq/in encadeáveis, resolve com as linhas filtradas.
function fakeAdmin(tabelas: Record<string, Record<string, unknown>[]>, erro?: string) {
  return {
    from: (t: string) => {
      const filtros: Array<(r: Record<string, unknown>) => boolean> = [];
      const api: Record<string, unknown> = {
        select: () => api,
        eq: (c: string, v: unknown) => { filtros.push((r) => r[c] === v); return api; },
        in: (c: string, v: unknown[]) => { filtros.push((r) => v.includes(r[c])); return api; },
        not: (c: string, _op: string, _v: unknown) => { filtros.push((r) => r[c] != null); return api; },
        then: (ok: (x: unknown) => unknown) => Promise.resolve(erro
          ? { data: null, error: { message: erro } }
          : { data: (tabelas[t] ?? []).filter((r) => filtros.every((f) => f(r))), error: null }).then(ok),
      };
      return api;
    },
  } as never;
}

describe('familiasPorPrincipais (ADR-0229)', () => {
  const ORG = 'org-1';
  const base = {
    familias: [
      { id: 'fam-legacy', org_id: ORG, codigo_pai: '00841625', ml_item_id: 'MLB7159171892' },
      { id: 'fam-up', org_id: ORG, codigo_pai: '00999', ml_item_id: 'MLB-UP-REP' },
      { id: 'fam-outra-org', org_id: 'org-2', codigo_pai: '00841625', ml_item_id: 'MLB7159171892' },
    ],
    anuncios_externos: [
      { id: 'ae-up', org_id: ORG, codigo_pai: '00999', canal: 'mercado_livre', item_externo_id: null },
      { id: 'ae-part1', org_id: ORG, codigo_pai: '00841625', canal: 'mercado_livre', item_externo_id: 'MLB-PART-1' },
    ],
    anuncios_externos_itens: [{ id: 'i1', anuncio_externo_id: 'ae-up', item_externo_id: 'MLB-UP-COR-2' }],
  };

  it('Legacy pelo ml_item_id da família, só da org', async () => {
    expect(await familiasPorPrincipais(fakeAdmin(base), ORG, ['MLB7159171892'])).toEqual(['fam-legacy']);
  });
  it('UP pelo item filho → raiz → família', async () => {
    expect(await familiasPorPrincipais(fakeAdmin(base), ORG, ['MLB-UP-COR-2'])).toEqual(['fam-up']);
  });
  it('partição Legacy pelo item da raiz → família', async () => {
    expect(await familiasPorPrincipais(fakeAdmin(base), ORG, ['MLB-PART-1'])).toEqual(['fam-legacy']);
  });
  it('anúncio desconhecido → nenhuma família', async () => {
    expect(await familiasPorPrincipais(fakeAdmin(base), ORG, ['MLB0'])).toEqual([]);
  });
  it('erro de banco propaga (retry), nunca vira "sem família"', async () => {
    await expect(familiasPorPrincipais(fakeAdmin(base, 'timeout'), ORG, ['MLB7159171892'])).rejects.toThrow(/timeout/);
  });
});
