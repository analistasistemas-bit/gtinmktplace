// ADR-0228 — incidente 18/12/2026: anúncio de catálogo da Hortelã 5807 ligado à ficha "Verde Candy 2676"
// vendeu cor que o vendedor não tinha. Pares de cor reais tirados da conta afetada.
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  corCompativel,
  fichasComGtin,
  fichaEquivalente,
  decidirAcaoCatalogo,
  vincularVariacoesCatalogo,
  vincularItensCatalogoUP,
  buscarEsperadoDoItem,
  conferirFicha,
  type VarCatalogoRow,
  type ItemCatalogoRow,
} from '../catalogo';

describe('corCompativel — cor da ficha × cor da nossa variação', () => {
  it.each([
    ['Hortela 5807', '2676 - VERDE CANDY'],
    ['Preto 219', 'Bege 236'],
    ['Prata 084', 'Branco'],
    ['Azul-marinho', 'Vinho'],
  ])('reprova o par do incidente %s × %s', (nossa, ficha) => {
    expect(corCompativel(nossa, ficha, false)).toBe(false);
  });

  it('códigos diferentes reprovam mesmo com GTIN provado', () => {
    expect(corCompativel('Cinza 1222', 'CHOCOLATE 971', true)).toBe(false);
  });

  it.each([
    ['Amarelo Ouro38', '0038 - Amarelo Ouro'],
    ['Rosa Claro 206', '0206 - Rosa Claro'],
    ['Hortela 5807', '5807 - Hortelã'],
    ['Champagne 311', 'Champanhe'],
    ['Turqueza 2194', 'Azul-turquesa'],
    ['Bco 201', 'Branco'],
  ])('aceita grafias da mesma cor %s × %s', (nossa, ficha) => {
    expect(corCompativel(nossa, ficha, false)).toBe(true);
  });

  it('sem código e com GTIN provado: sinônimo passa (o GTIN é a identidade)', () => {
    expect(corCompativel('Rosa', 'Goiaba', true)).toBe(true);
    expect(corCompativel('Rosa', 'Goiaba', false)).toBe(false);
  });

  it('cor sem sinal ("Outra", "única") ou ausente não reprova', () => {
    expect(corCompativel('Outra', 'Parque', false)).toBe(true);
    expect(corCompativel('Verde Suave 2015', 'única', false)).toBe(true);
    expect(corCompativel(null, 'Vinho', false)).toBe(true);
    expect(corCompativel('Vinho', null, false)).toBe(true);
  });
});

describe('fichasComGtin — só aceita ficha que carrega o NOSSO GTIN', () => {
  const resp = {
    results: [
      { id: 'MLB-OUTRO', attributes: [{ id: 'GTIN', value_name: '7891521360000' }, { id: 'COLOR', value_name: 'Vinho' }] },
      { id: 'MLB-SEM-GTIN', attributes: [{ id: 'COLOR', value_name: 'Verde Candy' }] },
      { id: 'MLB-NOSSA', attributes: [{ id: 'GTIN', value_name: '07891113566360' }, { id: 'COLOR', value_name: '5807 - Hortelã' }] },
    ],
  };

  it('primeiro resultado com outro GTIN não vira candidata; a do nosso GTIN, mais atrás, sim', () => {
    const f = fichasComGtin(resp, '7891113566360');
    expect(f.map((x) => x.id)).toEqual(['MLB-NOSSA']);
    expect(f[0].cor).toBe('5807 - Hortelã');
    expect(f[0].gtinProvado).toBe(true);
  });

  it('nenhuma ficha com o GTIN → lista vazia', () => {
    expect(fichasComGtin(resp, '7891113565905')).toEqual([]);
    expect(fichasComGtin({ results: [] }, '7891113565905')).toEqual([]);
  });

  it('GTIN em lista de valores (values[]) também conta', () => {
    const r = { results: [{ id: 'MLB-V', attributes: [{ id: 'GTIN', value_name: null, values: [{ name: '111' }, { name: '7891113566360' }] }] }] };
    expect(fichasComGtin(r, '7891113566360').map((x) => x.id)).toEqual(['MLB-V']);
  });
});

describe('fichaEquivalente — cor entra na trava', () => {
  it('cor divergente reprova com motivo de cor', () => {
    const eq = fichaEquivalente(
      { id: 'MLB70092587', saleFormat: null, unitsPerPack: null, lengthM: null, cor: '2676 - VERDE CANDY' },
      { lengthM: null, cor: 'Hortela 5807' },
    );
    expect(eq.ok).toBe(false);
    expect(eq.motivo).toMatch(/^cor_/);
  });

  it('sem cor do nosso lado (produto único) não compara cor', () => {
    const eq = fichaEquivalente(
      { id: 'MLB1', saleFormat: null, unitsPerPack: null, lengthM: null, cor: 'Vinho' },
      { lengthM: null },
    );
    expect(eq.ok).toBe(true);
  });
});

describe('decidirAcaoCatalogo — equivalência ausente nunca autoriza opt-in', () => {
  it('READY + id salvo mas sem avaliação → sem_produto', () => {
    expect(decidirAcaoCatalogo(
      { catalogListingId: null, catalogProductId: 'MLB-SALVO' },
      { id: 1, status: 'READY_FOR_OPTIN', buy_box_eligible: true },
    )).toBe('sem_produto');
  });
});

// ── orquestradores (rede simulada) ──
function fakeAdmin() {
  const writes: Array<{ id: unknown; values: Record<string, unknown> }> = [];
  const admin = {
    from: (_t: string) => ({
      update: (values: Record<string, unknown>) => ({
        eq: (_c: string, id: unknown) => { writes.push({ id, values }); return Promise.resolve({ error: null }); },
      }),
    }),
  };
  return { admin: admin as never, writes };
}

type Rota = [RegExp, unknown, number?];
function stub(rotas: Rota[]) {
  const calls: Array<{ url: string; method: string }> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? 'GET' });
    for (const [re, body, status] of rotas) {
      if (re.test(url)) return new Response(JSON.stringify(body), { status: status ?? 200 });
    }
    return new Response('{"attributes":[]}', { status: 200 }); // item lido sem atributos relevantes
  }));
  return calls;
}

const varRow = (over: Partial<VarCatalogoRow> = {}): VarCatalogoRow => ({
  id: 'v-hortela', codigo: '00844993', gtin: '7891113566360', ml_variation_id: '197583283378',
  catalog_product_id: null, catalog_listing_id: null, cor: 'Hortela 5807', ...over,
});

describe('vincularVariacoesCatalogo — opt-in exige ficha com o nosso GTIN', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('busca devolve só ficha de outra cor sem o nosso GTIN → sem POST, sem_produto, limpa id salvo', async () => {
    const calls = stub([
      [/catalog_listing_eligibility/, { variations: [{ id: 197583283378, status: 'READY_FOR_OPTIN', buy_box_eligible: true }] }],
      [/products\/search/, { results: [{ id: 'MLB70092587', attributes: [{ id: 'COLOR', value_name: '2676 - VERDE CANDY' }] }] }],
    ]);
    const { admin, writes } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow({ catalog_product_id: 'MLB70092587' })]);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    expect(r.sem_produto).toBe(1);
    expect(writes.some((w) => w.values.catalog_product_id === null)).toBe(true);
    expect(writes.at(-1)?.values.catalog_status).toBe('sem_produto');
  });

  it('ficha com o nosso GTIN mas cor com outro código → ficha_divergente, sem POST', async () => {
    const calls = stub([
      [/catalog_listing_eligibility/, { variations: [{ id: 197583283378, status: 'READY_FOR_OPTIN', buy_box_eligible: true }] }],
      [/products\/search/, { results: [{ id: 'MLB-X', attributes: [{ id: 'GTIN', value_name: '7891113566360' }, { id: 'COLOR', value_name: '2676 - Verde Candy' }] }] }],
    ]);
    const { admin } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow()]);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    expect(r.ficha_divergente).toBe(1);
  });

  it('ficha com o nosso GTIN e mesma cor → opt-in nela', async () => {
    const calls = stub([
      [/catalog_listing_eligibility/, { variations: [{ id: 197583283378, status: 'READY_FOR_OPTIN', buy_box_eligible: true }] }],
      [/products\/search/, { results: [{ id: 'MLB34176162', attributes: [{ id: 'GTIN', value_name: '7891113566360' }, { id: 'COLOR', value_name: '5807 - Hortelã' }] }] }],
      [/items\/catalog_listings/, { id: 'MLB-COPIA' }],
    ]);
    const { admin } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow()]);
    const post = calls.find((c) => c.method === 'POST');
    expect(post).toBeTruthy();
    expect(r.vinculado).toBe(1);
  });
});

describe('vincularVariacoesCatalogo — ALREADY_OPTED_IN confere a ficha ligada', () => {
  afterEach(() => vi.unstubAllGlobals());
  const elig = { variations: [{ id: 197583283378, status: 'ALREADY_OPTED_IN', buy_box_eligible: false, user_product_id: 'MLBU4312306692' }] };

  it('ficha ligada de outra cor (incidente) → ficha_divergente, não vinculado', async () => {
    stub([
      [/catalog_listing_eligibility/, elig],
      [/user-products\/MLBU4312306692/, { id: 'MLBU4312306692', catalog_product_id: 'MLB70092587' }],
      [/products\/MLB70092587/, { id: 'MLB70092587', attributes: [{ id: 'COLOR', value_name: '2676 - VERDE CANDY' }] }],
    ]);
    const { admin, writes } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow()]);
    expect(r.vinculado).toBe(0);
    expect(r.vinculos_divergentes?.length).toBe(1);
    const w = writes.find((x) => x.values.catalog_status === 'ficha_divergente');
    expect(w?.values.catalog_product_id).toBe('MLB70092587');
    expect(String(w?.values.catalog_erro)).toMatch(/VERDE CANDY/i);
  });

  it('ficha ligada da mesma cor → vinculado', async () => {
    stub([
      [/catalog_listing_eligibility/, elig],
      [/user-products\/MLBU4312306692/, { id: 'MLBU4312306692', catalog_product_id: 'MLB34176162' }],
      [/products\/MLB34176162/, { id: 'MLB34176162', attributes: [{ id: 'COLOR', value_name: '5807 - Hortelã' }] }],
    ]);
    const { admin } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow()]);
    expect(r.vinculado).toBe(1);
  });

  it('sinônimo sem código passa quando a busca prova o GTIN na ficha ligada', async () => {
    stub([
      [/catalog_listing_eligibility/, elig],
      [/user-products\//, { catalog_product_id: 'MLB-GOIABA' }],
      [/products\/search/, { results: [{ id: 'MLB-GOIABA', attributes: [{ id: 'GTIN', value_name: '7891521370597' }, { id: 'COLOR', value_name: 'Goiaba' }] }] }],
      [/products\/MLB-GOIABA/, { id: 'MLB-GOIABA', attributes: [{ id: 'COLOR', value_name: 'Goiaba' }] }],
    ]);
    const { admin } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow({ gtin: '7891521370597', cor: 'Rosa' })]);
    expect(r.vinculado).toBe(1);
  });

  it('leitura da ficha ligada falha → pendente (retentável), nunca vinculado às cegas', async () => {
    stub([
      [/catalog_listing_eligibility/, elig],
      [/user-products\//, { message: 'boom' }, 500],
    ]);
    const { admin } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow()]);
    expect(r.vinculado).toBe(0);
    expect(r.pendente).toBe(1);
  });
});

describe('vincularItensCatalogoUP — cor no catálogo automático e no ALREADY_OPTED_IN', () => {
  afterEach(() => vi.unstubAllGlobals());
  const filho = (over: Partial<ItemCatalogoRow> = {}): ItemCatalogoRow => ({
    id: 'it-1', item_externo_id: 'MLB-UP-1', gtin: '7891113566360', catalog_product_id: null, catalog_listing_id: null,
    cor: 'Hortela 5807', ...over,
  });

  it('catálogo automático do ML com ficha de outra cor → ficha_divergente com aviso de cor', async () => {
    stub([
      [/items\/MLB-UP-1\?include_attributes/, { id: 'MLB-UP-1', catalog_listing: true, catalog_product_id: 'MLB70092587', attributes: [] }],
      [/products\/MLB70092587/, { id: 'MLB70092587', attributes: [{ id: 'COLOR', value_name: '2676 - VERDE CANDY' }] }],
    ]);
    const { admin, writes } = fakeAdmin();
    const r = await vincularItensCatalogoUP('tok', admin, [filho()]);
    expect(r.vinculado).toBe(0);
    expect(r.auto_divergentes?.length).toBe(1);
    expect(String(writes.at(-1)?.values.catalog_erro)).toMatch(/cor/i);
  });

  it('ALREADY_OPTED_IN com ficha de outra cor → ficha_divergente', async () => {
    stub([
      [/items\/MLB-UP-1\?include_attributes/, { id: 'MLB-UP-1', catalog_listing: false, attributes: [] }],
      [/catalog_listing_eligibility/, { status: 'ALREADY_OPTED_IN', buy_box_eligible: false, user_product_id: 'MLBU-1' }],
      [/user-products\/MLBU-1/, { catalog_product_id: 'MLB70092587' }],
      [/products\/MLB70092587/, { id: 'MLB70092587', attributes: [{ id: 'COLOR', value_name: '2676 - VERDE CANDY' }] }],
    ]);
    const { admin } = fakeAdmin();
    const r = await vincularItensCatalogoUP('tok', admin, [filho()]);
    expect(r.vinculado).toBe(0);
    expect(r.vinculos_divergentes?.length).toBe(1);
  });
});

// ── revisão Codex r1 ──
describe('revisão r1 — regras puras', () => {
  it('número em comum que não é o código da cor não libera ("linha 100")', () => {
    expect(corCompativel('Hortelã 5807 (linha 100)', 'Verde Candy 2676 (linha 100)', true)).toBe(false);
    expect(corCompativel('Hortelã 5807 (linha 100)', 'Hortelã 5807 (linha 100)', false)).toBe(true);
  });

  it('GTIN com espaços na ficha ainda prova', () => {
    const r = { results: [{ id: 'MLB-ESP', attributes: [{ id: 'GTIN', value_name: '789 111 356 6360' }] }] };
    expect(fichasComGtin(r, '7891113566360').map((x) => x.id)).toEqual(['MLB-ESP']);
  });
});

describe('revisão r1 — leituras que falham viram pendente', () => {
  afterEach(() => vi.unstubAllGlobals());
  const elig = { variations: [{ id: 197583283378, status: 'READY_FOR_OPTIN', buy_box_eligible: true }] };

  it('busca por GTIN com 503 → pendente, não limpa o id salvo, sem POST', async () => {
    const calls = stub([
      [/catalog_listing_eligibility/, elig],
      [/products\/search/, { message: 'unavailable' }, 503],
    ]);
    const { admin, writes } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow({ catalog_product_id: 'MLB34176162' })]);
    expect(r.pendente).toBe(1);
    expect(r.sem_produto).toBe(0);
    expect(writes.length).toBe(0);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('busca por GTIN lança timeout → pendente, não erro terminal', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes('catalog_listing_eligibility')) return new Response(JSON.stringify(elig), { status: 200 });
      if (url.includes('products/search')) throw new Error('timeout');
      return new Response('{}', { status: 200 });
    }));
    const { admin } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow()]);
    expect(r.pendente).toBe(1);
    expect(r.erro).toBe(0);
  });

  it('UP: item já é catálogo mas a ficha não lê (503) → pendente, nunca vinculado às cegas', async () => {
    stub([
      [/items\/MLB-UP-1\?include_attributes/, { id: 'MLB-UP-1', catalog_listing: true, catalog_product_id: 'MLB70092587', attributes: [] }],
      [/products\/MLB70092587/, { message: 'x' }, 503],
      [/catalog_listing_eligibility/, { status: 'FLEX_PRODUCT', buy_box_eligible: false }],
    ]);
    const { admin, writes } = fakeAdmin();
    const r = await vincularItensCatalogoUP('tok', admin, [{ id: 'it-1', item_externo_id: 'MLB-UP-1', gtin: '7891113566360', catalog_product_id: null, catalog_listing_id: null, cor: 'Hortela 5807' }]);
    expect(r.vinculado).toBe(0);
    expect(r.pendente).toBe(1);
    expect(writes.length).toBe(0);
  });

  it('UP: leitura do item falha (503) → pendente', async () => {
    stub([[/items\/MLB-UP-1\?include_attributes/, { message: 'x' }, 503]]);
    const { admin } = fakeAdmin();
    const r = await vincularItensCatalogoUP('tok', admin, [{ id: 'it-1', item_externo_id: 'MLB-UP-1', gtin: '7891113566360', catalog_product_id: null, catalog_listing_id: null, cor: 'Hortela 5807' }]);
    expect(r.pendente).toBe(1);
    expect(r.vinculado).toBe(0);
  });
});

describe('revisão r1 — cópia já gravada é conferida', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('Legacy com catalog_listing_id de ficha de outra cor → ficha_divergente, sem POST', async () => {
    const calls = stub([
      [/catalog_listing_eligibility/, { variations: [] }],
      [/items\/MLB7218306284\?attributes=id,status,catalog_product_id/, { id: 'MLB7218306284', catalog_product_id: 'MLB70092587', item_relations: [{ id: 'MLB-PAI', variation_id: 197583283378 }] }],
      [/products\/MLB70092587/, { id: 'MLB70092587', attributes: [{ id: 'COLOR', value_name: '2676 - VERDE CANDY' }] }],
    ]);
    const { admin, writes } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow({ catalog_listing_id: 'MLB7218306284' })]);
    expect(r.vinculos_divergentes?.length).toBe(1);
    expect(r.pulou).toBe(0);
    expect(writes.at(-1)?.values.catalog_status).toBe('ficha_divergente');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('Legacy com catalog_listing_id de ficha certa → pula', async () => {
    stub([
      [/catalog_listing_eligibility/, { variations: [] }],
      [/items\/MLB-COPIA\?attributes=id,status,catalog_product_id/, { id: 'MLB-COPIA', catalog_product_id: 'MLB34176162', item_relations: [{ id: 'MLB-PAI', variation_id: 197583283378 }] }],
      [/products\/MLB34176162/, { id: 'MLB34176162', attributes: [{ id: 'COLOR', value_name: '5807 - Hortelã' }] }],
    ]);
    const { admin, writes } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow({ catalog_listing_id: 'MLB-COPIA', catalog_product_id: 'MLB34176162', catalog_status: 'vinculado' })]);
    expect(r.pulou).toBe(1);
    expect(writes.length).toBe(0);
  });
});

describe('revisão r1 — cópia relacionada casada pela variação', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('ALREADY_OPTED_IN grava a cópia da NOSSA variação, não item_relations[0]', async () => {
    stub([
      [/catalog_listing_eligibility/, { variations: [{ id: 197583283378, status: 'ALREADY_OPTED_IN', buy_box_eligible: false, user_product_id: 'MLBU-H' }] }],
      [/user-products\/MLBU-H/, { catalog_product_id: 'MLB34176162' }],
      [/products\/MLB34176162/, { id: 'MLB34176162', attributes: [{ id: 'COLOR', value_name: '5807 - Hortelã' }] }],
      [/items\/MLB-PAI\?attributes=id,item_relations/, { id: 'MLB-PAI', item_relations: [{ id: 'MLB-COPIA-OUTRA' }, { id: 'MLB-COPIA-HORTELA' }] }],
      [/items\/MLB-COPIA-OUTRA\?attributes=id,item_relations/, { item_relations: [{ id: 'MLB-PAI', variation_id: 111 }] }],
      [/items\/MLB-COPIA-HORTELA\?attributes=id,item_relations/, { item_relations: [{ id: 'MLB-PAI', variation_id: 197583283378 }] }],
    ]);
    const { admin, writes } = fakeAdmin();
    await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow()]);
    expect(writes.find((w) => w.values.catalog_status === 'vinculado')?.values.catalog_listing_id).toBe('MLB-COPIA-HORTELA');
  });
});

// ── revisão Codex r2 ──
describe('revisão r2', () => {
  afterEach(() => vi.unstubAllGlobals());
  const READY = { variations: [{ id: 197583283378, status: 'READY_FOR_OPTIN', buy_box_eligible: true }] };

  it('Legacy: leitura dos atributos do anúncio falha (503) → pendente, sem POST', async () => {
    const calls = stub([
      [/catalog_listing_eligibility/, READY],
      [/items\/MLB-PAI\?include_attributes/, { message: 'x' }, 503],
      [/products\/search/, { results: [{ id: 'MLB34176162', attributes: [{ id: 'GTIN', value_name: '7891113566360' }, { id: 'COLOR', value_name: '5807 - Hortelã' }] }] }],
    ]);
    const { admin, writes } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow()]);
    expect(r.pendente).toBe(1);
    expect(writes.length).toBe(0);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('UP: timeout ao ler a ficha do catálogo automático → pendente, não erro', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes('/items/MLB-UP-1?include_attributes')) return new Response(JSON.stringify({ id: 'MLB-UP-1', catalog_listing: true, catalog_product_id: 'MLB70092587', attributes: [] }));
      if (url.includes('/products/MLB70092587')) throw new Error('timeout');
      return new Response('{}');
    }));
    const { admin, writes } = fakeAdmin();
    const r = await vincularItensCatalogoUP('tok', admin, [{ id: 'it-1', item_externo_id: 'MLB-UP-1', gtin: '7891113566360', catalog_product_id: null, catalog_listing_id: null, cor: 'Hortela 5807' }]);
    expect(r.pendente).toBe(1);
    expect(r.erro).toBe(0);
    expect(writes.length).toBe(0);
  });

  it('códigos de cor diferentes reprovam sem depender da busca por GTIN (busca 503 não esconde)', async () => {
    const calls = stub([
      [/catalog_listing_eligibility/, { variations: [] }],
      [/items\/MLB7218306284\?attributes=id,status,catalog_product_id/, { catalog_product_id: 'MLB70092587', item_relations: [{ id: 'MLB-PAI', variation_id: 197583283378 }] }],
      [/products\/MLB70092587/, { id: 'MLB70092587', attributes: [{ id: 'COLOR', value_name: '2676 - VERDE CANDY' }] }],
      [/products\/search/, { message: 'x' }, 503],
    ]);
    const { admin } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow({ catalog_listing_id: 'MLB7218306284' })]);
    expect(r.vinculos_divergentes?.[0]).toMatchObject({ sku: '00844993', catalogo: 'MLB70092587', copia: 'MLB7218306284' });
    expect(calls.some((c) => c.url.includes('products/search'))).toBe(false);
  });

  it('cópia marcada ficha_divergente que agora confere → volta a vinculado e limpa o erro', async () => {
    stub([
      [/catalog_listing_eligibility/, { variations: [] }],
      [/items\/MLB-COPIA\?attributes=id,status,catalog_product_id/, { catalog_product_id: 'MLB34176162', item_relations: [{ id: 'MLB-PAI', variation_id: 197583283378 }] }],
      [/products\/MLB34176162/, { id: 'MLB34176162', attributes: [{ id: 'COLOR', value_name: '5807 - Hortelã' }] }],
    ]);
    const { admin, writes } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow({ catalog_listing_id: 'MLB-COPIA', catalog_product_id: 'MLB70092587', catalog_status: 'ficha_divergente' })]);
    expect(r.pulou).toBe(1);
    expect(writes).toEqual([{ id: 'v-hortela', values: { catalog_status: 'vinculado', catalog_product_id: 'MLB34176162', catalog_erro: null } }]);
  });
});

// ── revisão Codex r3 ──
describe('revisão r3', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('cópia gravada que é de OUTRA variação → limpa o id e não alerta encerrar anúncio legítimo', async () => {
    stub([
      [/catalog_listing_eligibility/, { variations: [] }],
      [/items\/MLB-COPIA-VERDE\?attributes=id,status,catalog_product_id/, { catalog_product_id: 'MLB34106381', item_relations: [{ id: 'MLB-PAI', variation_id: 111 }] }],
      [/products\/MLB34106381/, { id: 'MLB34106381', attributes: [{ id: 'COLOR', value_name: '2676 - VERDE CANDY' }] }],
    ]);
    const { admin, writes } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow({ catalog_listing_id: 'MLB-COPIA-VERDE' })]);
    expect(r.vinculos_divergentes ?? []).toEqual([]);
    expect(writes[0]).toEqual({ id: 'v-hortela', values: { catalog_listing_id: null } });
  });

  it('kit divergente reprova mesmo com a busca por GTIN fora do ar (cor não mascara quantidade)', async () => {
    stub([
      [/catalog_listing_eligibility/, { variations: [] }],
      [/items\/MLB-COPIA\?attributes=id,status,catalog_product_id/, { catalog_product_id: 'MLB-KIT', item_relations: [{ id: 'MLB-PAI', variation_id: 197583283378 }] }],
      [/products\/MLB-KIT/, { id: 'MLB-KIT', attributes: [{ id: 'COLOR', value_name: 'Vinho' }, { id: 'UNITS_PER_PACK', value_name: '10' }] }],
      [/products\/search/, { message: 'x' }, 503],
    ]);
    const { admin } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow({ catalog_listing_id: 'MLB-COPIA', cor: 'Azul' })]);
    expect(r.vinculos_divergentes?.[0].motivo).toMatch(/^ficha_kit_10un/);
  });

  it('ALREADY_OPTED_IN divergente com timeout ao achar a cópia → divergência preservada (copia null)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      const r = (j: unknown) => new Response(JSON.stringify(j));
      if (url.includes('catalog_listing_eligibility')) return r({ variations: [{ id: 197583283378, status: 'ALREADY_OPTED_IN', buy_box_eligible: false, user_product_id: 'MLBU-H' }] });
      if (url.includes('/user-products/MLBU-H')) return r({ catalog_product_id: 'MLB70092587' });
      if (url.includes('/products/MLB70092587')) return r({ id: 'MLB70092587', attributes: [{ id: 'COLOR', value_name: '2676 - VERDE CANDY' }] });
      if (url.includes('attributes=id,item_relations')) throw new Error('timeout');
      return r({ attributes: [] });
    }));
    const { admin } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow()]);
    expect(r.erro).toBe(0);
    expect(r.vinculos_divergentes?.[0]).toMatchObject({ copia: null, novo: true });
  });

  it('divergência já gravada na mesma ficha não realerta (novo=false)', async () => {
    stub([
      [/catalog_listing_eligibility/, { variations: [] }],
      [/items\/MLB7218306284\?attributes=id,status,catalog_product_id/, { catalog_product_id: 'MLB70092587', item_relations: [{ id: 'MLB-PAI', variation_id: 197583283378 }] }],
      [/products\/MLB70092587/, { id: 'MLB70092587', attributes: [{ id: 'COLOR', value_name: '2676 - VERDE CANDY' }] }],
    ]);
    const { admin } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow({ catalog_listing_id: 'MLB7218306284', catalog_status: 'ficha_divergente', catalog_product_id: 'MLB70092587', catalog_erro: 'ficha MLB70092587 ligada no ML é da cor "2676 - VERDE CANDY", a variação é "Hortela 5807"' })]);
    expect(r.vinculos_divergentes?.[0].novo).toBe(false);
  });

  it('UP sem variação local → pendente, sem ler nada do ML', async () => {
    const calls = stub([]);
    const { admin } = fakeAdmin();
    const r = await vincularItensCatalogoUP('tok', admin, [{ id: 'it-1', item_externo_id: 'MLB-UP-1', gtin: null, catalog_product_id: null, catalog_listing_id: null, cor: null, sem_variacao_local: true }]);
    expect(r.pendente).toBe(1);
    expect(calls.length).toBe(0);
  });

  it('UP: catálogo automático com id gravado e ficha agora divergente → alerta de corrigir o anúncio, não de encerrar cópia', async () => {
    stub([
      [/items\/MLB-UP-1\?include_attributes/, { id: 'MLB-UP-1', catalog_listing: true, catalog_product_id: 'MLB70092587', attributes: [] }],
      [/products\/MLB70092587/, { id: 'MLB70092587', attributes: [{ id: 'COLOR', value_name: '2676 - VERDE CANDY' }] }],
    ]);
    const { admin } = fakeAdmin();
    const r = await vincularItensCatalogoUP('tok', admin, [{ id: 'it-1', item_externo_id: 'MLB-UP-1', gtin: '7891113566360', catalog_product_id: 'MLB70092587', catalog_listing_id: 'MLB-UP-1', cor: 'Hortela 5807', catalog_status: 'vinculado' }]);
    expect(r.vinculos_divergentes ?? []).toEqual([]);
    expect(r.auto_divergentes?.[0].item).toBe('MLB-UP-1');
  });
});

// ── revisão Fable r4 ──
describe('revisão r4', () => {
  afterEach(() => vi.unstubAllGlobals());
  const REL = [{ id: 'MLB-PAI', variation_id: 197583283378 }];

  it('recusa de opt-in gravada (mesma ficha) não silencia a cópia criada depois nela', async () => {
    stub([
      [/catalog_listing_eligibility/, { variations: [] }],
      [/items\/MLB-NOVA\?attributes=id,status,catalog_product_id/, { status: 'active', catalog_product_id: 'MLB70092587', item_relations: REL }],
      [/products\/MLB70092587/, { id: 'MLB70092587', attributes: [{ id: 'COLOR', value_name: '2676 - VERDE CANDY' }] }],
    ]);
    const { admin } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow({
      catalog_listing_id: 'MLB-NOVA', catalog_status: 'ficha_divergente', catalog_product_id: 'MLB70092587', catalog_erro: 'cor_2676 - VERDE CANDY_vs_Hortela 5807',
    })]);
    expect(r.vinculos_divergentes?.[0].novo).toBe(true);
  });

  it('cor só por grafia sem prova de GTIN → divergente "incerta" com texto de conferir', async () => {
    stub([
      [/catalog_listing_eligibility/, { variations: [] }],
      [/items\/MLB-COPIA\?attributes=id,status,catalog_product_id/, { status: 'active', catalog_product_id: 'MLB-GOIABA', item_relations: REL }],
      [/products\/MLB-GOIABA/, { id: 'MLB-GOIABA', attributes: [{ id: 'COLOR', value_name: 'Goiaba' }] }],
      [/products\/search/, { results: [] }],
    ]);
    const { admin, writes } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow({ catalog_listing_id: 'MLB-COPIA', cor: 'Rosa' })]);
    expect(r.vinculos_divergentes?.[0].incerta).toBe(true);
    expect(String(writes.at(-1)?.values.catalog_erro)).toContain('confira a ficha');
  });

  it('código de cor em conflito nunca é "incerta"', async () => {
    stub([
      [/catalog_listing_eligibility/, { variations: [] }],
      [/items\/MLB-COPIA\?attributes=id,status,catalog_product_id/, { status: 'active', catalog_product_id: 'MLB70092587', item_relations: REL }],
      [/products\/MLB70092587/, { id: 'MLB70092587', attributes: [{ id: 'COLOR', value_name: '2676 - VERDE CANDY' }] }],
    ]);
    const { admin } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow({ catalog_listing_id: 'MLB-COPIA' })]);
    expect(r.vinculos_divergentes?.[0].incerta).toBe(false);
  });

  it('cor que é tamanho ("TAM M") não é comparada', () => {
    expect(corCompativel('TAM M', 'Preto', false)).toBe(true);
  });

  it('cópia encerrada pelo operador → limpa o id e volta ao fluxo normal (opt-in na ficha certa)', async () => {
    const calls = stub([
      [/catalog_listing_eligibility/, { variations: [{ id: 197583283378, status: 'READY_FOR_OPTIN', buy_box_eligible: true }] }],
      [/items\/MLB-PAI\?include_attributes/, { id: 'MLB-PAI', attributes: [] }],
      [/items\/MLB7218306284\?attributes=id,status,catalog_product_id/, { status: 'closed', catalog_product_id: 'MLB70092587', item_relations: REL }],
      [/products\/search/, { results: [{ id: 'MLB34176162', attributes: [{ id: 'GTIN', value_name: '7891113566360' }, { id: 'COLOR', value_name: '5807 - Hortelã' }] }] }],
      [/items\/catalog_listings|catalog_listings/, { id: 'MLB-NOVA-CERTA' }],
    ]);
    const { admin, writes } = fakeAdmin();
    await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow({ catalog_listing_id: 'MLB7218306284', catalog_status: 'ficha_divergente', catalog_product_id: 'MLB70092587' })]);
    expect(writes[0].values).toEqual({ catalog_listing_id: null });
    expect(calls.some((c) => c.method === 'POST')).toBe(true);
  });

  it('cópia com item_relations vazio não é descartada: segue para a conferência', async () => {
    stub([
      [/catalog_listing_eligibility/, { variations: [] }],
      [/items\/MLB-COPIA\?attributes=id,status,catalog_product_id/, { status: 'active', catalog_product_id: 'MLB34176162', item_relations: [] }],
      [/products\/MLB34176162/, { id: 'MLB34176162', attributes: [{ id: 'COLOR', value_name: '5807 - Hortelã' }] }],
    ]);
    const { admin, writes } = fakeAdmin();
    const r = await vincularVariacoesCatalogo('tok', admin, 'MLB-PAI', [varRow({ catalog_listing_id: 'MLB-COPIA', catalog_product_id: 'MLB34176162', catalog_status: 'vinculado' })]);
    expect(r.pulou).toBe(1);
    expect(writes.length).toBe(0);
  });
});

describe('leitura incompleta (ADR-0229, Codex r3)', () => {
  it('item principal 200 sem lista de atributos → lança (nunca "item sem metragem")', async () => {
    stub([[/items\/MLB-X\?include_attributes/, { id: 'MLB-X' }]]);
    await expect(buscarEsperadoDoItem('t', 'MLB-X')).rejects.toThrow(/sem atributos/);
  });
  it('ficha 200 sem lista de atributos → sem_leitura', async () => {
    stub([[/products\/MLB70092587/, { id: 'MLB70092587' }]]);
    expect(await conferirFicha('t', 'MLB70092587', { lengthM: 100, unitsPerPack: null, saleFormat: null, domainId: null, cor: 'Hortelã 5807' }, '7891113566360'))
      .toEqual({ status: 'sem_leitura' });
  });
});
