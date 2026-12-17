import { describe, it, expect, vi, beforeEach } from 'vitest';

// O estoque vigente só escolhe a cor do link /up/ (linkPaginaUP): família Legacy não precisa dele, e a
// leitura `variacoes(codigo, estoque)` de todo o lote pesava no polling (incidente 17/12/2026).
const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { from: mockFrom } }));

const { fetchFamiliasResumo } = await import('../queries');

type Chamada = { tabela: string; select: string; in: unknown[] };
let chamadas: Chamada[] = [];

function fakeChain(tabela: string, resultado: (c: Chamada) => unknown) {
  const c: Chamada = { tabela, select: '', in: [] };
  chamadas.push(c);
  const chain: any = {
    select: (s: string) => { c.select = s; return chain; },
    in: (_col: string, v: unknown[]) => { c.in = v; return chain; },
    eq: () => chain, not: () => chain, order: () => chain, range: () => chain,
    then: (resolve: any) => Promise.resolve(resultado(c)).then(resolve),
  };
  return chain;
}

const fam = (codigo_pai: string) => ({
  id: `f-${codigo_pai}`, codigo_pai, titulo_ml: 'X', nome_pai: null, status: 'publicado', erro_mensagem: null, ml_permalink: `https://legacy/${codigo_pai}`,
});

function mockBanco(itensUp: { anuncio_externo_id: string; sku: string; item_externo_id: string; user_product_id: string | null }[]) {
  mockFrom.mockImplementation((tabela: string) => fakeChain(tabela, (c) => {
    if (tabela === 'familias' && c.select.startsWith('id,')) return { data: [fam('LEG'), fam('UP1')], error: null };
    if (tabela === 'familias') return { data: [{ codigo_pai: 'UP1', variacoes: [{ codigo: 'UP1-B', estoque: 3 }] }], error: null };
    if (tabela === 'anuncios_externos' && c.select === 'id, codigo_pai') return { data: [{ id: 'R1', codigo_pai: 'UP1' }], error: null };
    if (tabela === 'anuncios_externos_itens') return { data: itensUp, error: null };
    return { data: [], error: null };
  }));
}
const leiturasDeEstoque = () => chamadas.filter((c) => c.tabela === 'familias' && c.select.includes('estoque'));

describe('fetchFamiliasResumo — estoque vigente só de família UP', () => {
  beforeEach(() => { chamadas = []; mockFrom.mockReset(); });

  it('lote Legacy (sem item UP) não consulta variacoes(codigo, estoque)', async () => {
    mockBanco([{ anuncio_externo_id: 'R1', sku: 'UP1-A', item_externo_id: 'MLB1', user_product_id: null }]);
    const r = await fetchFamiliasResumo('lote-1');
    expect(leiturasDeEstoque()).toHaveLength(0);
    expect(r.map((f) => f.mlPermalink)).toEqual(['https://legacy/LEG', 'https://legacy/UP1']);
  });

  it('família UP: lê o estoque só dos códigos UP e o link aponta para a cor com estoque', async () => {
    mockBanco([
      { anuncio_externo_id: 'R1', sku: 'UP1-A', item_externo_id: 'MLB1', user_product_id: 'UPA' },
      { anuncio_externo_id: 'R1', sku: 'UP1-B', item_externo_id: 'MLB2', user_product_id: 'UPB' },
    ]);
    const r = await fetchFamiliasResumo('lote-1');
    expect(leiturasDeEstoque().map((c) => c.in)).toEqual([['UP1']]);
    expect(r.find((f) => f.codigoPai === 'UP1')?.mlPermalink).toBe('https://www.mercadolivre.com.br/up/UPB');
  });
});
