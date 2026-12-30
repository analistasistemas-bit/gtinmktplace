import { describe, expect, it, vi } from 'vitest';
import {
  buscarItensML, criarGetJson, lerOfertaRelampago, lerPromocao, listarAtivosPagina, listarItensPromocao, listarPromocoes, normalizarItemML,
  normalizarItemPromocao, normalizarPromocao, promocoesDoAnuncio, SemAcessoPromocoes,
} from '../ml.ts';
import type { PromocaoML } from '../tipos.ts';
import promocoesUsuario from './fixtures/promocoes-usuario.json';
import itensDeal from './fixtures/itens-deal-p1.json';
import multiget from './fixtures/multiget.json';
import bulkPromo from '../../ml/__tests__/fixtures/bulk-promocoes-bulk.json' with { type: 'json' };
import antigoPromo from '../../ml/__tests__/fixtures/bulk-promocoes-antigo.json' with { type: 'json' };
import idsPromo from '../../ml/__tests__/fixtures/bulk-promocoes-ids.json' with { type: 'json' };

describe('normalizadores', () => {
  it('promoção: campos do v2; sem id (PRICE_DISCOUNT) → null', () => {
    expect(normalizarPromocao({ id: 'P-MLB1', type: 'DEAL', name: '10.10', status: 'pending',
      start_date: '2026-10-10T00:00:00Z', finish_date: '2026-10-11T00:00:00Z', deadline_date: '2026-10-08T21:00:00Z',
      benefits: { meli_percent: 30 } })).toMatchObject({
      id: 'P-MLB1', tipo: 'DEAL', nome: '10.10', status: 'pending', prazo_adesao: '2026-10-08T21:00:00Z',
      beneficios: { meli_percent: 30 },
    });
    expect(normalizarPromocao({ type: 'PRICE_DISCOUNT' })).toBeNull();
  });

  it('item da promoção: preços, co-participação e estoque do relâmpago', () => {
    expect(normalizarItemPromocao({ id: 'MLB7', status: 'candidate', price: 45, original_price: 59.9,
      min_discounted_price: 40, max_discounted_price: 55, suggested_discounted_price: 49.9,
      meli_percentage: 30, seller_percentage: 70, stock: { min: 5, max: 50 } })).toEqual({
      ml_item_id: 'MLB7', status: 'candidate', preco_original: 59.9, preco_promo: 45, preco_min: 40, preco_max: 55,
      preco_sugerido: 49.9, ml_pct: 30, vendedor_pct: 70, estoque_min: 5, estoque_max: 50,
    });
  });

  it('item do ML: cor e SKU por variação; UP sem variações', () => {
    const legacy = normalizarItemML({ id: 'MLB1', title: 'Toalha', secure_thumbnail: 'https://x/t.jpg',
      permalink: 'https://p', listing_type_id: 'gold_special', category_id: 'MLB123',
      attributes: [{ id: 'GTIN', value_name: '789' }],
      variations: [{ id: 11, seller_custom_field: 'SKU-A',
        attribute_combinations: [{ id: 'COLOR', value_name: 'Azul' }], attributes: [{ id: 'GTIN', value_name: '0789' }] }] });
    expect(legacy.variacoes).toEqual([{ variation_id: 11, cor: 'Azul', sku: 'SKU-A', gtin: '0789', unidades: null, user_product_id: null }]);
    expect(legacy).toMatchObject({ categoria: 'MLB123', listing_type_id: 'gold_special', thumbnail: 'https://x/t.jpg', gtin: '789', criado_em: null });
    expect(normalizarItemML({ id: 'MLB9', date_created: '2026-10-21T23:11:38.634Z' }).criado_em).toBe('2026-10-21T23:11:38.634Z');
    // catálogo do Kit Virtual é achado pelo User Product (emenda ADR-0154 2026-12-16)
    expect(normalizarItemML({ id: 'MLB9', user_product_id: 'MLBU1' }).user_product_id).toBe('MLBU1');
    expect(normalizarItemML({ id: 'MLB9', variations: [{ id: 5, user_product_id: 'MLBU2' }] }).variacoes[0].user_product_id).toBe('MLBU2');
    expect(normalizarItemML({ id: 'MLB9' }).user_product_id).toBeNull();
    const up = normalizarItemML({ id: 'MLB2', attributes: [{ id: 'SELLER_SKU', value_name: '00123' }] });
    expect(up).toMatchObject({ sku: '00123', variacoes: [], unidades: null });
  });

  it('kit: UNITS_PER_PACK vira unidades; valor inválido vira null', () => {
    expect(normalizarItemML({ id: 'K', attributes: [{ id: 'SALE_FORMAT', value_name: 'Kit' }, { id: 'UNITS_PER_PACK', value_name: '2' }] }).unidades).toBe(2);
    expect(normalizarItemML({ id: 'K', attributes: [{ id: 'UNITS_PER_PACK', value_name: 'dois' }] }).unidades).toBeNull();
    expect(normalizarItemML({ id: 'K', attributes: [{ id: 'UNITS_PER_PACK', value_name: '0' }] }).unidades).toBeNull();
    expect(normalizarItemML({ id: 'K', attributes: [{ id: 'SALE_FORMAT', value_name: 'Kit' }] }).formato_kit).toBe(true);
    expect(normalizarItemML({ id: 'K', attributes: [{ id: 'SALE_FORMAT', value_name: 'Unidade' }] }).formato_kit).toBe(false);
    const porVar = normalizarItemML({ id: 'K', attributes: [{ id: 'UNITS_PER_PACK', value_name: '2' }],
      variations: [{ id: 1, attributes: [{ id: 'UNITS_PER_PACK', value_name: '3' }] }, { id: 2 }] });
    expect(porVar.variacoes.map((v) => v.unidades)).toEqual([3, null]);
  });

  // Hairfly 05/10/2026: MLB5322348511 (normal) ↔ MLB7736509406 (catálogo), mesmo User Product.
  it('par UP/catálogo: catalog_listing e relacionados sem variação (relação por variação não conta)', () => {
    const cat = normalizarItemML({ id: 'MLB7736509406', catalog_listing: true,
      item_relations: [{ id: 'MLB5322348511', variation_id: null, stock_relation: 1 }] });
    expect(cat).toMatchObject({ catalogo: true, relacionados: ['MLB5322348511'] });
    const legacy = normalizarItemML({ id: 'MLB1', item_relations: [{ id: 'MLB2', variation_id: 123 }] });
    expect(legacy).toMatchObject({ catalogo: false, relacionados: [], relacoesVariacao: [{ id: 'MLB2', variation_id: 123 }] });
    expect(cat.relacoesVariacao).toEqual([]);
    expect(normalizarItemML({ id: 'MLB3' })).toMatchObject({ catalogo: false, relacionados: [], relacoesVariacao: [] });
  });
});

describe('paginação', () => {
  it('itens: segue o cursor searchAfter até acabar', async () => {
    const get = vi.fn()
      .mockResolvedValueOnce({ results: [{ id: 'A', status: 'candidate' }], paging: { searchAfter: 'c1' } })
      .mockResolvedValueOnce({ results: [{ id: 'B', status: 'started' }], paging: {} });
    const p = { id: 'P-1', tipo: 'DEAL' } as PromocaoML;
    const itens = await listarItensPromocao(get, p);
    expect(itens.map((i) => i.ml_item_id)).toEqual(['A', 'B']);
    expect(get.mock.calls[0][0]).toBe('/seller-promotions/promotions/P-1/items?promotion_type=DEAL&app_version=v2&limit=50');
    expect(get.mock.calls[1][0]).toContain('&search_after=c1');
  });

  it('itens: cursor repetido não vira laço infinito', async () => {
    const get = vi.fn().mockResolvedValue({ results: [{ id: 'A', status: 'candidate' }], paging: { searchAfter: 'c1' } });
    await listarItensPromocao(get, { id: 'P', tipo: 'DEAL' } as PromocaoML);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('promoções: pagina por offset', async () => {
    const pagina = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `P${i}`, type: 'SMART', status: 'started' }));
    const get = vi.fn().mockResolvedValueOnce({ results: pagina(50) }).mockResolvedValueOnce({ results: pagina(3) });
    expect((await listarPromocoes(get, '99')).length).toBe(53);
    expect(get.mock.calls[1][0]).toBe('/seller-promotions/users/99?app_version=v2&limit=50&offset=50');
  });

  it('promoções: paging.total maior que o lido falha LOUD', async () => {
    const pagina = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `P${i}`, type: 'SMART', status: 'started' }));
    const get = vi.fn()
      .mockResolvedValueOnce({ results: pagina(50), paging: { total: 60 } })
      .mockResolvedValueOnce({ results: pagina(3), paging: { total: 60 } });
    await expect(listarPromocoes(get, '99')).rejects.toThrow(/53.*60/);
  });

  it('promoções: laço esgotado falha LOUD', async () => {
    const cheia = Array.from({ length: 50 }, (_, i) => ({ id: `P${i}`, type: 'SMART', status: 'started' }));
    const get = vi.fn().mockResolvedValue({ results: cheia });
    await expect(listarPromocoes(get, '99')).rejects.toThrow(/não terminou/);
  });

  it('multiget: blocos de 20 e ignora code ≠ 200', async () => {
    const ids = Array.from({ length: 45 }, (_, i) => `MLB${i}`);
    const get = vi.fn(async (path: string) => {
      const lote = decodeURIComponent(path.split('ids=')[1].split('&')[0]).split(',');
      return lote.map((id) => (id === 'MLB3' ? { code: 404, body: {} } : { code: 200, body: { id } }));
    });
    const m = await buscarItensML(get, ids);
    expect(get).toHaveBeenCalledTimes(3);
    expect(m.size).toBe(44);
    expect(m.has('MLB3')).toBe(false);
    expect(get.mock.calls[0][0]).toMatch(/^\/items\/bulk\?ids=[^&]+&attributes=status_code,body\.id,body\.title,body\.thumbnail,body\.secure_thumbnail,body\.permalink,body\.listing_type_id,body\.category_id,body\.seller_custom_field,body\.attributes,body\.variations,body\.catalog_listing,body\.item_relations,body\.date_created,body\.user_product_id&include_attributes=all$/);
  });

  // ADR-0177: par real antigo × bulk (mesmos ids) normaliza igual; o 404 sem body fica fora.
  it('multiget real: bulk e antigo dão o mesmo Map de itens', async () => {
    const ids = idsPromo as string[];
    const viaBulk = await buscarItensML(vi.fn(async () => bulkPromo), ids);
    const viaAntigo = await buscarItensML(vi.fn(async () => antigoPromo), ids);
    expect(viaBulk).toEqual(viaAntigo);
    expect(viaBulk.size).toBe(ids.length - 1);
  });
});

describe('criarGetJson', () => {
  it('401/403 viram SemAcessoPromocoes; outros erros viram Error', async () => {
    const f403 = vi.fn(async () => new Response('{}', { status: 403 }));
    await expect(criarGetJson('t', f403 as unknown as typeof fetch)('/x')).rejects.toBeInstanceOf(SemAcessoPromocoes);
    const f500 = vi.fn(async () => new Response('{}', { status: 500 }));
    await expect(criarGetJson('t', f500 as unknown as typeof fetch, async () => {})('/x')).rejects.toThrow('ML 500');
    expect(f500).toHaveBeenCalledTimes(3);
    const f400 = vi.fn(async () => new Response('{}', { status: 400 }));
    await expect(criarGetJson('t', f400 as unknown as typeof fetch, async () => {})('/x')).rejects.toThrow('ML 400');
    expect(f400).toHaveBeenCalledTimes(1);
  });
  // 01/12/2026 (LGH-MLB1000, Avil): 409 "internal capacity constraints" na visão por item deixou convites sem faixa.
  it('409/429/5xx transitório: retenta e devolve o sucesso', async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(new Response('"capacity"', { status: 409 }))
      .mockResolvedValueOnce(new Response('{}', { status: 429 }))
      .mockResolvedValueOnce(new Response('{"ok":1}', { status: 200 }));
    await expect(criarGetJson('t', f as unknown as typeof fetch, async () => {})('/x')).resolves.toEqual({ ok: 1 });
    expect(f).toHaveBeenCalledTimes(3);
  });
  it('só GET, com Bearer', async () => {
    const f = vi.fn(async () => new Response('{"ok":1}', { status: 200 }));
    await criarGetJson('tok', f as unknown as typeof fetch)('/y');
    expect(f).toHaveBeenCalledWith('https://api.mercadolibre.com/y', { method: 'GET', headers: { Authorization: 'Bearer tok' } });
  });
});

describe('fixtures reais (Task 0)', () => {
  it('todas as promoções com id normalizam com tipo e status', () => {
    const ps = (promocoesUsuario as { results: Record<string, unknown>[] }).results
      .map(normalizarPromocao).filter((p) => p != null);
    expect(ps.length).toBeGreaterThan(0);
    for (const p of ps) { expect(p!.tipo).not.toBe('DESCONHECIDO'); expect(p!.status).not.toBe('desconhecido'); }
  });
  it('itens de DEAL trazem faixa e sugerido', () => {
    const it0 = normalizarItemPromocao((itensDeal as { results: Record<string, unknown>[] }).results[0])!;
    expect(it0.preco_min).not.toBeNull();
    expect(it0.preco_max).not.toBeNull();
    expect(it0.preco_sugerido).not.toBeNull();
  });
  it('multiget: item Legacy multi-cor tem cor por variação', () => {
    const itens = (multiget as { code: number; body: Record<string, unknown> }[]).map((x) => normalizarItemML(x.body));
    expect(itens.some((i) => i.variacoes.length > 1 && i.variacoes.every((v) => v.cor))).toBe(true);
    for (const i of itens) expect(i.thumbnail).toMatch(/^https:\/\//);
  });
});

describe('lerOfertaRelampago', () => {
  it('filtra id+type na visão por item; ausente → null', async () => {
    const get = vi.fn(async () => [
      { id: 'LGH-MLB1000', type: 'DEAL', min_discounted_price: 1, max_discounted_price: 2, suggested_discounted_price: 1.5 },
      { id: 'OUTRA', type: 'LIGHTNING', min_discounted_price: 3, max_discounted_price: 4, suggested_discounted_price: 3.5 },
      { id: 'LGH-MLB1000', type: 'LIGHTNING', min_discounted_price: 5.8, max_discounted_price: 26.1, suggested_discounted_price: 24.65 },
    ]);
    expect(await lerOfertaRelampago(get, 'LGH-MLB1000', 'MLB5244990621')).toEqual({ preco_min: 5.8, preco_max: 26.1, preco_sugerido: 24.65 });
    expect(get).toHaveBeenCalledWith('/seller-promotions/items/MLB5244990621?app_version=v2');
    expect(await lerOfertaRelampago(get, 'LGH-OUTRA', 'MLB5244990621')).toBeNull();
    expect(await lerOfertaRelampago(vi.fn(async () => ({ erro: 1 })), 'LGH-MLB1000', 'MLB1')).toBeNull();
  });

  it('anúncio participando em um horário e convidado em outro: lê o convite (emenda 2026-11-08 (2))', async () => {
    const get = vi.fn(async () => [
      { id: 'LGH-MLB1000', type: 'LIGHTNING', status: 'pending', price: 24.45 },
      { id: 'LGH-MLB1000', type: 'LIGHTNING', status: 'candidate', min_discounted_price: 5.7, max_discounted_price: 25.65, suggested_discounted_price: 24.23 },
    ]);
    expect(await lerOfertaRelampago(get, 'LGH-MLB1000', 'MLB5322348511')).toEqual({ preco_min: 5.7, preco_max: 25.65, preco_sugerido: 24.23 });
  });
});

describe('descoberta pela visão por anúncio (emenda 2026-11-22)', () => {
  it('listarAtivosPagina: 1ª página sem scroll_id; seguinte com scroll_id codificado; vazia encerra', async () => {
    const get = vi.fn(async () => ({ scroll_id: 'a+b/c=', results: ['MLB1', 'MLB2'], paging: { limit: 100, total: 2 } }));
    expect(await listarAtivosPagina(get, '77', null)).toEqual({ ids: ['MLB1', 'MLB2'], scrollId: 'a+b/c=' });
    expect(get).toHaveBeenCalledWith('/users/77/items/search?status=active&search_type=scan&limit=100');
    await listarAtivosPagina(get, '77', 'a+b/c=');
    expect(get).toHaveBeenLastCalledWith('/users/77/items/search?status=active&search_type=scan&limit=100&scroll_id=a%2Bb%2Fc%3D');
    expect(await listarAtivosPagina(vi.fn(async () => ({ scroll_id: 'x', results: [] })), '77', 'x')).toEqual({ ids: [], scrollId: null });
  });

  it('promocoesDoAnuncio: só com id+type, sem cupom, só candidate/pending/started', async () => {
    const get = vi.fn(async () => [
      { id: 'P-MLB18211016', type: 'SMART', status: 'candidate', name: 'Novembro Feminino' },
      { type: 'PRICE_DISCOUNT', status: 'candidate' },
      { id: 'C-MLB6616773', type: 'SELLER_COUPON_CAMPAIGN', status: 'candidate' },
      { id: 'P-FIM', type: 'DEAL', status: 'finished' },
      { id: 'P-PEND', type: 'DEAL', status: 'pending' },
      { id: 'P-ON', type: 'DEAL', status: 'started' },
    ]);
    expect(await promocoesDoAnuncio(get, 'MLB5419367521')).toEqual([
      { id: 'P-MLB18211016', tipo: 'SMART' }, { id: 'P-PEND', tipo: 'DEAL' }, { id: 'P-ON', tipo: 'DEAL' },
    ]);
    expect(get).toHaveBeenCalledWith('/seller-promotions/items/MLB5419367521?app_version=v2');
    expect(await promocoesDoAnuncio(vi.fn(async () => ({ erro: 1 })), 'MLB1')).toEqual([]);
  });

  it('lerPromocao: metadados normalizados; resposta sem id → null', async () => {
    const get = vi.fn(async () => ({ id: 'P-MLB18211016', type: 'SMART', status: 'started', name: 'Novembro Feminino',
      start_date: '2026-11-01T03:00:00Z', finish_date: '2026-12-01T02:00:00Z', deadline_date: '2026-12-01T02:00:00Z' }));
    expect(await lerPromocao(get, 'P-MLB18211016', 'SMART')).toMatchObject({ id: 'P-MLB18211016', tipo: 'SMART', status: 'started', fim: '2026-12-01T02:00:00Z' });
    expect(get).toHaveBeenCalledWith('/seller-promotions/promotions/P-MLB18211016?promotion_type=SMART&app_version=v2');
    expect(await lerPromocao(vi.fn(async () => ({})), 'P-X', 'SMART')).toBeNull();
  });
});
