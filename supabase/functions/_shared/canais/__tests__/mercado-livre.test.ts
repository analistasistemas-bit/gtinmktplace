import { describe, it, expect, afterEach } from 'vitest';
import { mercadoLivreConnector } from '../mercado-livre';
import { MSG_FULL_OPERADOR } from '../../ml/full';
import type { AtualizacaoCanonica, AnuncioCanonico } from '../contrato';
import bulkCanais from '../../ml/__tests__/fixtures/bulk-canais-bulk.json' with { type: 'json' };
import antigoCanais from '../../ml/__tests__/fixtures/bulk-canais-antigo.json' with { type: 'json' };
import idsCanais from '../../ml/__tests__/fixtures/bulk-canais-ids.json' with { type: 'json' };

const globalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = globalFetch; });

const ctxFake = { getToken: () => Promise.resolve('tok') };

// GET (buscarItemML) devolve 1 variação viva; PUT (atualizarItemML) é capturado; 2º GET é o refetch.
function stubFetch(getBody: unknown) {
  let putBody: any = null;
  const okItem = (b: unknown) => Promise.resolve(new Response(JSON.stringify(b), { status: 200 }));
  globalThis.fetch = ((url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      putBody = JSON.parse(init.body as string);
      return okItem({ variations: [] });
    }
    return okItem(getBody);
  }) as typeof fetch;
  return () => putBody;
}

// ADR-0160 (I9) — a janela do UPtin, no nível que importa: o conector não pode chegar ao PUT.
//
// Durante a migração "preço por variação" o item original continua `active` E com `variations`
// povoado — ou seja, nenhum outro guard daqui percebe. Sem esta trava o PUT sai pelo ramo Legacy,
// o ML responde 200 e descarta: os clones das variações já tinham sido criados a partir do estado
// anterior. O app gravaria o preço como confirmado enquanto a vitrine sobe com o valor velho.
describe('UPtin em andamento bloqueia escrita (ADR-0160 I9)', () => {
  const getEmMigracao = {
    id: 'MLB1',
    status: 'active',
    sub_status: [],
    tags: ['variations_migration_pending', 'variations_migration_source'],
    variations: [{ id: 1, seller_custom_field: 'A1', available_quantity: 9, price: 25, picture_ids: [], attribute_combinations: [{ id: 'COLOR', value_name: 'Azul' }] }],
    pictures: [],
  };
  const atualizComPreco: AtualizacaoCanonica = {
    itemExternoId: 'MLB1',
    existentes: [{ sku: 'A1', estoque: 9, cor: 'Azul' }],
    novas: [],
    capaFotoId: null, capa2FotoId: null, capa3FotoId: null, categoriaId: null,
    marca: null, dimensoes: null, precoFamilia: 99,
    somenteEstoque: false,
  };

  it('atualizarAnuncio recusa sem gastar o PUT, e o erro é RETENTÁVEL', async () => {
    const getPut = stubFetch(getEmMigracao);
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, atualizComPreco);
    expect(res.ok).toBe(false);
    expect(res.erro!.codigo).toBe('MIGRACAO_EM_ANDAMENTO');
    // Retentável: a migração termina sozinha em minutos. Marcar terminal obrigaria o operador a
    // republicar à mão algo que se resolve esperando.
    expect(res.erro!.retentavel).toBe(true);
    expect(getPut()).toBeNull();
  });

  it('atualizarEstoque recusa sem gastar o PUT — é o caminho que roda sem ninguém olhando', async () => {
    const getPut = stubFetch(getEmMigracao);
    const res = await mercadoLivreConnector.atualizarEstoque(ctxFake, 'MLB1', [{ sku: 'A1', estoque: 3 }]);
    expect(res.ok).toBe(false);
    expect(res.erro!.codigo).toBe('MIGRACAO_EM_ANDAMENTO');
    expect(res.erro!.retentavel).toBe(true);
    expect(getPut()).toBeNull();
  });

  // Regressão inversa: item migrado e JÁ concluído (a tag `pending` caiu) volta a ser atualizável.
  // Sem este caso, um guard largo demais congelaria todo anúncio que passou pelo UPtin.
  it('migração concluída (sem pending) NÃO bloqueia', async () => {
    const getPut = stubFetch({ ...getEmMigracao, tags: ['variations_migration_uptin'] });
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, atualizComPreco);
    expect(res.ok).toBe(true);
    expect(getPut()).not.toBeNull();
  });
});

describe('atualizarAnuncio somenteEstoque', () => {
  const baseGet = {
    id: 'MLB1',
    variations: [{ id: 1, seller_custom_field: 'A1', available_quantity: 9, price: 25, picture_ids: [], attribute_combinations: [{ id: 'COLOR', value_name: 'Azul' }] }],
    pictures: [],
  };
  const atualiz: AtualizacaoCanonica = {
    itemExternoId: 'MLB1',
    existentes: [{ sku: 'A1', estoque: 9, cor: 'Azul' }],
    novas: [{ sku: 'N1', cor: 'Rosa', estoque: 4, preco: 30, gtin: null, fotoId: 'P' }],
    capaFotoId: null, capa2FotoId: null, capa3FotoId: null, categoriaId: null,
    marca: null, dimensoes: null, precoFamilia: null,
    somenteEstoque: true,
  };

  it('nao empurra preco na existente e da preco vivo (25) a cor nova', async () => {
    const getPut = stubFetch(baseGet);
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, atualiz);
    expect(res.ok).toBe(true);
    const putBody = getPut();
    // A existente no PUT só carrega `id` (VariacaoUpdate) — casar por id; a cor nova carrega seller_custom_field.
    expect(putBody.variations.find((v: any) => v.seller_custom_field === 'N1').price).toBe(25);
    expect(putBody.variations.find((v: any) => v.id === 1).price).toBeUndefined();
    // precoVivo do GET propagado no resultado (consumido pela Task 7).
    expect(res.valor?.precoVivo).toBe(25);
  });
});

describe('atualizarAnuncio preservarPublicadas (fluxo "Adicionar variação")', () => {
  // Caso real do MLB7157545794 (2026-09-03): o ML normaliza o nome da cor pelo dicionário de
  // COLOR ("Rosa Claro" → "Rosa-claro"), o banco guarda a grafia da planilha, e o app lia isso
  // como renomeio. Como a variação tinha venda, o ML derrubou o PUT INTEIRO com
  // "You cannot change attribute combinations if the variation has bids".
  const getComCorNormalizada = {
    id: 'MLB1',
    variations: [{
      id: 1, seller_custom_field: 'A1', available_quantity: 40, price: 76.9, picture_ids: [],
      attribute_combinations: [{ id: 'COLOR', value_name: 'Rosa-claro' }],
    }],
    pictures: [],
  };
  const base: AtualizacaoCanonica = {
    itemExternoId: 'MLB1',
    existentes: [{ sku: 'A1', estoque: 0, cor: 'Rosa Claro' }],
    novas: [{ sku: 'N1', cor: 'Preto', estoque: 40, preco: 80, gtin: null, fotoId: 'P' }],
    capaFotoId: null, capa2FotoId: null, capa3FotoId: null, categoriaId: null,
    marca: null, dimensoes: null, precoFamilia: 80,
    somenteEstoque: false,
  };

  it('a publicada vai só como no-op (id + estoque do ML): sem COLOR, sem price, sem estoque do banco', async () => {
    const getPut = stubFetch(getComCorNormalizada);
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, { ...base, preservarPublicadas: true });
    expect(res.ok).toBe(true);
    const existente = getPut().variations.find((v: any) => v.id === 1);
    expect(existente.attribute_combinations).toBeUndefined();
    expect(existente.price).toBeUndefined();
    expect(existente.picture_ids).toBeUndefined();
    expect(existente.available_quantity).toBe(40);
  });

  it('a cor nova entra no preço vivo do anúncio, não no preço da família', async () => {
    const getPut = stubFetch(getComCorNormalizada);
    await mercadoLivreConnector.atualizarAnuncio(ctxFake, { ...base, preservarPublicadas: true });
    expect(getPut().variations.find((v: any) => v.seller_custom_field === 'N1').price).toBe(76.9);
  });

  it('sem a flag, o caminho antigo continua mandando COLOR e preço (ADR-0062 intocado)', async () => {
    const getPut = stubFetch(getComCorNormalizada);
    await mercadoLivreConnector.atualizarAnuncio(ctxFake, base);
    const existente = getPut().variations.find((v: any) => v.id === 1);
    expect(existente.attribute_combinations).toEqual([{ id: 'COLOR', value_name: 'Rosa Claro' }]);
    expect(existente.price).toBe(80);
    expect(existente.available_quantity).toBe(0);
  });
});

describe('atualizarAnuncio em item plano (ADR-0084)', () => {
  it('GET sem variations + 1 existente → PUT plano direto no corpo raiz (price/available_quantity), sem variations', async () => {
    let putBody: any = null;
    globalThis.fetch = ((_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        putBody = JSON.parse(init.body as string);
        return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify({ id: 'MLB1', variations: [], pictures: [], price: 100, available_quantity: 10 }), { status: 200 }));
    }) as typeof fetch;
    const atualiz: AtualizacaoCanonica = {
      itemExternoId: 'MLB1',
      existentes: [{ sku: 'A1', estoque: 15, cor: 'Prata' }],
      novas: [],
      capaFotoId: null, capa2FotoId: null, capa3FotoId: null, categoriaId: null,
      marca: null, dimensoes: null, precoFamilia: 130,
      somenteEstoque: false,
    };
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, atualiz);
    expect(res.ok).toBe(true);
    expect(putBody).toEqual({ available_quantity: 15, price: 130 });
    expect(res.valor?.variacoesExternas).toEqual({ A1: 'MLB1' });
    expect(res.valor?.precoVivo).toBe(100);
  });
  it('somenteEstoque=true não envia price no PUT plano', async () => {
    let putBody: any = null;
    globalThis.fetch = ((_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') { putBody = JSON.parse(init.body as string); return Promise.resolve(new Response('{}', { status: 200 })); }
      return Promise.resolve(new Response(JSON.stringify({ id: 'MLB1', variations: [], pictures: [], price: 100, available_quantity: 10 }), { status: 200 }));
    }) as typeof fetch;
    const atualiz: AtualizacaoCanonica = {
      itemExternoId: 'MLB1',
      existentes: [{ sku: 'A1', estoque: 20, cor: 'Prata' }],
      novas: [],
      capaFotoId: null, capa2FotoId: null, capa3FotoId: null, categoriaId: null,
      marca: null, dimensoes: null, precoFamilia: 130,
      somenteEstoque: true,
    };
    await mercadoLivreConnector.atualizarAnuncio(ctxFake, atualiz);
    expect(putBody).toEqual({ available_quantity: 20 });
  });
  it('GET sem variations + >1 existente ou cor nova → falha alto, nunca manda PUT vazio (no-op silencioso)', async () => {
    let putChamado = false;
    globalThis.fetch = ((_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') putChamado = true;
      return Promise.resolve(new Response(JSON.stringify({ id: 'MLB1', variations: [], pictures: [] }), { status: 200 }));
    }) as typeof fetch;
    const atualiz: AtualizacaoCanonica = {
      itemExternoId: 'MLB1',
      existentes: [{ sku: 'A1', estoque: 10, cor: 'Prata' }],
      novas: [{ sku: 'N1', cor: 'Rosa', estoque: 4, preco: 30, gtin: null, fotoId: 'P' }],
      capaFotoId: null, capa2FotoId: null, capa3FotoId: null, categoriaId: null,
      marca: null, dimensoes: null, precoFamilia: null,
      somenteEstoque: false,
    };
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, atualiz);
    expect(res.ok).toBe(false);
    expect(putChamado).toBe(false);
  });

  // ADR-0200: quantidade de SKU de kit com variação só a saga escreve.
  it('SKU sem quantidade (kit com variação): PUT plano só com price; sem price, nenhum PUT', async () => {
    const puts: unknown[] = [];
    globalThis.fetch = ((_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') { puts.push(JSON.parse(init.body as string)); return Promise.resolve(new Response('{}', { status: 200 })); }
      return Promise.resolve(new Response(JSON.stringify({ id: 'MLB1', variations: [], pictures: [], price: 100, available_quantity: 10 }), { status: 200 }));
    }) as typeof fetch;
    const atualiz: AtualizacaoCanonica = {
      itemExternoId: 'MLB1', existentes: [{ sku: 'A1', estoque: 20, cor: 'Prata' }], novas: [],
      capaFotoId: null, capa2FotoId: null, capa3FotoId: null, categoriaId: null,
      marca: null, dimensoes: null, precoFamilia: 130, skusSemQuantidade: ['A1'],
    };
    const r1 = await mercadoLivreConnector.atualizarAnuncio(ctxFake, atualiz);
    expect(puts).toEqual([{ price: 130 }]);
    expect(r1.valor?.enviados).toBeUndefined();
    const r2 = await mercadoLivreConnector.atualizarAnuncio(ctxFake, { ...atualiz, somenteEstoque: true });
    expect(r2.ok).toBe(true);
    expect(puts).toHaveLength(1);
  });

  it('SKU sem quantidade em item com variações: recusa sem PUT (reenviar as variações regravaria a quantidade lida)', async () => {
    let putChamado = false;
    globalThis.fetch = ((_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') putChamado = true;
      return Promise.resolve(new Response(JSON.stringify({
        id: 'MLB1', variations: [{ id: 1, seller_custom_field: 'A1', available_quantity: 3, price: 10, picture_ids: [], attribute_combinations: [] }], pictures: [],
      }), { status: 200 }));
    }) as typeof fetch;
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, {
      itemExternoId: 'MLB1', existentes: [{ sku: 'A1', estoque: 5, cor: null }], novas: [],
      capaFotoId: null, capa2FotoId: null, capa3FotoId: null, categoriaId: null,
      marca: null, dimensoes: null, precoFamilia: null, somenteEstoque: true, skusSemQuantidade: ['A1'],
    });
    expect(res.ok).toBe(false);
    expect(res.erro?.retentavel).toBe(false);
    expect(putChamado).toBe(false);
  });
});

describe('atualizarAnuncio em item Full (ADR-0223)', () => {
  const FULL = { shipping: { logistic_type: 'fulfillment' } };
  const var1 = { id: 1, seller_custom_field: 'A1', available_quantity: 3, price: 10, picture_ids: [], attribute_combinations: [{ id: 'COLOR', value_name: 'Azul' }] };
  function stub(get: unknown) {
    const puts: any[] = [];
    globalThis.fetch = ((_u: string, init?: RequestInit) => {
      if (init?.method === 'PUT') { puts.push(JSON.parse(init.body as string)); return Promise.resolve(new Response('{"variations":[]}', { status: 200 })); }
      return Promise.resolve(new Response(JSON.stringify(get), { status: 200 }));
    }) as typeof fetch;
    return puts;
  }
  const base: AtualizacaoCanonica = {
    itemExternoId: 'MLB1', existentes: [{ sku: 'A1', estoque: 20, cor: 'Azul' }], novas: [],
    capaFotoId: null, capa2FotoId: null, capa3FotoId: null, categoriaId: null,
    marca: null, dimensoes: null, precoFamilia: 130, somenteEstoque: false,
  };
  const plano = { id: 'MLB1', variations: [], pictures: [], price: 100, available_quantity: 10, ...FULL };
  const comVar = { id: 'MLB1', variations: [var1], pictures: [], ...FULL };

  it('Full plano: PUT só com price', async () => {
    const puts = stub(plano);
    const r = await mercadoLivreConnector.atualizarAnuncio(ctxFake, base);
    expect(r.ok).toBe(true);
    expect(puts).toEqual([{ price: 130 }]);
    expect(r.valor?.enviados).toBeUndefined();
  });
  it('Full plano somenteEstoque: nenhum PUT', async () => {
    const puts = stub(plano);
    const r = await mercadoLivreConnector.atualizarAnuncio(ctxFake, { ...base, somenteEstoque: true });
    expect(r.ok).toBe(true);
    expect(puts).toHaveLength(0);
    expect(r.valor?.enviados).toBeUndefined();
  });
  it('Full variações somenteEstoque: nenhum PUT', async () => {
    const puts = stub(comVar);
    const r = await mercadoLivreConnector.atualizarAnuncio(ctxFake, { ...base, somenteEstoque: true });
    expect(r.ok).toBe(true);
    expect(puts).toHaveLength(0);
    expect(r.valor?.enviados).toBeUndefined();
    expect(r.valor?.variacoesExternas).toEqual({ A1: '1' });
    expect(r.valor?.precoVivo).toBe(10);
  });
  it('Full: o resultado diz que o estoque não foi ao canal (plano e variações)', async () => {
    stub(plano);
    expect((await mercadoLivreConnector.atualizarAnuncio(ctxFake, base)).valor?.estoqueNoFull).toBe(true);
    stub(plano);
    expect((await mercadoLivreConnector.atualizarAnuncio(ctxFake, { ...base, somenteEstoque: true })).valor?.estoqueNoFull).toBe(true);
    stub(comVar);
    expect((await mercadoLivreConnector.atualizarAnuncio(ctxFake, { ...base, somenteEstoque: true })).valor?.estoqueNoFull).toBe(true);
    stub({ ...plano, shipping: { logistic_type: 'xd_drop_off' } });
    expect((await mercadoLivreConnector.atualizarAnuncio(ctxFake, base)).valor?.estoqueNoFull).toBeUndefined();
  });
  it('Full variações com preço: NAO_SUPORTADO sem PUT', async () => {
    const puts = stub(comVar);
    const r = await mercadoLivreConnector.atualizarAnuncio(ctxFake, base);
    expect(r.ok).toBe(false);
    expect(r.erro).toMatchObject({ codigo: 'NAO_SUPORTADO', retentavel: false, status: 400, mensagemOperador: MSG_FULL_OPERADOR });
    expect(puts).toHaveLength(0);
  });
  it('Full cor nova: NAO_SUPORTADO sem PUT', async () => {
    const puts = stub(comVar);
    const r = await mercadoLivreConnector.atualizarAnuncio(ctxFake, {
      ...base, somenteEstoque: true,
      novas: [{ sku: 'N1', cor: 'Rosa', estoque: 4, preco: 30, gtin: null, fotoId: 'P' }],
    });
    expect(r.ok).toBe(false);
    expect(r.erro?.codigo).toBe('NAO_SUPORTADO');
    expect(puts).toHaveLength(0);
  });
  it('item próprio com variações: corpo do PUT idêntico ao de hoje', async () => {
    const puts = stub({ ...comVar, shipping: { logistic_type: 'xd_drop_off' } });
    const r = await mercadoLivreConnector.atualizarAnuncio(ctxFake, base);
    expect(r.ok).toBe(true);
    expect(puts).toHaveLength(1);
    expect(puts[0].variations[0]).toMatchObject({ id: 1, available_quantity: 20, price: 130 });
  });
});

describe('atualizarAnuncio devolve o que enviou (ADR-0195)', () => {
  const variacao = (id: number, sku: string, qtd: number) => ({
    id, seller_custom_field: sku, available_quantity: qtd, price: 10, picture_ids: [], attribute_combinations: [],
  });
  const get = { id: 'MLB1', status: 'active', variations: [variacao(1, 'A', 5), variacao(2, 'B', 6), variacao(3, 'C', 7)], pictures: [] };
  const base: AtualizacaoCanonica = {
    itemExternoId: 'MLB1',
    existentes: [{ sku: 'A', estoque: 90000, cor: null }, { sku: 'B', estoque: 90000, cor: null }, { sku: 'C', estoque: 10, cor: null }],
    novas: [],
    capaFotoId: null, capa2FotoId: null, capa3FotoId: null, categoriaId: null,
    marca: null, dimensoes: null, precoFamilia: null, somenteEstoque: true,
  };

  it('soma acima de 99.999: enviados traz os valores cortados e o saldo anterior do GET', async () => {
    const put = stubFetch(get);
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, base);
    expect(res.valor?.enviados).toEqual({
      A: { qtd: 49994, anterior: 5, variacao_id: '1' },
      B: { qtd: 49994, anterior: 6, variacao_id: '2' },
      C: { qtd: 10, anterior: 7, variacao_id: '3' },
    });
    expect(put().variations.map((v: { available_quantity: number }) => v.available_quantity)).toEqual([49994, 49994, 10]);
  });

  it('SKU pedido que não está no anúncio não recebeu escrita: entra sem variação, para a conferência acusar', async () => {
    stubFetch(get);
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, {
      ...base, existentes: [{ sku: 'Z', estoque: 4, cor: null }],
    });
    expect(res.valor?.enviados).toEqual({ Z: { qtd: 4, anterior: null, variacao_id: null } });
  });

  it('cor nova entra com o id casado no refetch', async () => {
    stubFetch({ ...get, variations: [...get.variations, variacao(4, 'N', 2)] });
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, {
      ...base,
      existentes: [{ sku: 'A', estoque: 1, cor: null }],
      novas: [{ sku: 'N', cor: 'Azul', estoque: 2, preco: 10, gtin: null, fotoId: null }],
      somenteEstoque: false,
    });
    expect(res.valor?.enviados?.N).toEqual({ qtd: 2, anterior: null, variacao_id: '4' });
  });

  it('item plano: enviados com o SKU único', async () => {
    stubFetch({ id: 'MLB1', status: 'active', variations: [], pictures: [], price: 100, available_quantity: 10 });
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, { ...base, existentes: [{ sku: 'A', estoque: 15, cor: null }] });
    expect(res.valor?.enviados).toEqual({ A: { qtd: 15, anterior: 10, variacao_id: null } });
  });

  it('preservarPublicadas não escreve estoque: sem enviados', async () => {
    stubFetch(get);
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, { ...base, preservarPublicadas: true });
    expect(res.ok).toBe(true);
    expect(res.valor?.enviados).toBeUndefined();
  });
});

describe('criarAnuncio: retry reativo de item plano (ADR-0087)', () => {
  const anuncioBase: AnuncioCanonico = {
    titulo: 'Kit Agulha Crochê',
    descricao: 'Desc',
    categoriaId: 'MLB999999', // fora do Set (categoria nunca vista antes, tipo "kit agulha")
    atributos: [],
    capaFotoId: null, capa2FotoId: null, capa3FotoId: null,
    dimensoes: null,
    variacoes: [{ sku: 'A1', cor: 'Único', estoque: 5, preco: 33.5, gtin: null, fotoId: null }],
  };
  const causaExata = [
    { code: 'body.required_fields', cause_id: 369, type: 'error', message: 'The body does not contains some or none of the following properties [family_name, price, available_quantity]' },
    { code: 'body.invalid_fields', cause_id: 374, type: 'error', message: 'The field variations is invalid with family name' },
  ];

  // Roteia fetch: POST /items conta/inspeciona; qualquer outra URL (ex. GET schema de
  // atributos) devolve 404 pra lerSchemaAtributos cair no fallback ([]), sem poluir o teste.
  function stubItems(respostas: Array<{ status: number; body: unknown }>) {
    const chamadas: any[] = [];
    let i = 0;
    globalThis.fetch = ((url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && String(url).includes('/items')) {
        chamadas.push(JSON.parse(init.body as string));
        const r = respostas[Math.min(i, respostas.length - 1)];
        i++;
        return Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status }));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as typeof fetch;
    return chamadas;
  }

  it('categoria já no Set (MLB271227) publica direto no formato plano — 1 único POST, sem variations', async () => {
    const chamadas = stubItems([{ status: 200, body: { id: 'MLB1', permalink: 'x', variations: [] } }]);
    const anuncio = { ...anuncioBase, categoriaId: 'MLB271227' };
    const res = await mercadoLivreConnector.criarAnuncio(ctxFake, anuncio);
    expect(res.ok).toBe(true);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].family_name).toBe('Kit Agulha Crochê');
    expect(chamadas[0].variations).toBeUndefined();
  });

  it('categoria fora do Set: 1º POST rejeitado com assinatura exata → 2º POST em formato plano → sucesso', async () => {
    const chamadas = stubItems([
      { status: 400, body: { message: 'Validation error', cause: causaExata } },
      { status: 200, body: { id: 'MLB2', permalink: 'x', variations: [] } },
    ]);
    const res = await mercadoLivreConnector.criarAnuncio(ctxFake, anuncioBase);
    expect(res.ok).toBe(true);
    expect(res.valor?.itemExternoId).toBe('MLB2');
    expect(chamadas).toHaveLength(2);
    expect(chamadas[0].variations).toBeDefined();
    expect(chamadas[0].family_name).toBeUndefined();
    expect(chamadas[1].family_name).toBe('Kit Agulha Crochê');
    expect(chamadas[1].variations).toBeUndefined();
  });

  it('1º POST rejeitado SEM a assinatura exata → nenhum retry, erro original propagado', async () => {
    const chamadas = stubItems([
      { status: 400, body: { message: 'Validation error', cause: [{ code: 'item.title.length.invalid', type: 'error', message: 'título grande' }] } },
    ]);
    const res = await mercadoLivreConnector.criarAnuncio(ctxFake, anuncioBase);
    expect(res.ok).toBe(false);
    expect(chamadas).toHaveLength(1);
  });

  it('1º rejeitado com assinatura exata, 2º TAMBÉM falha → erro do 2º propagado, sem 3ª tentativa', async () => {
    const chamadas = stubItems([
      { status: 400, body: { message: 'Validation error', cause: causaExata } },
      { status: 400, body: { message: 'Validation error', cause: [{ code: 'item.attributes.required', type: 'error', message: 'BRAND obrigatório' }] } },
    ]);
    const res = await mercadoLivreConnector.criarAnuncio(ctxFake, anuncioBase);
    expect(res.ok).toBe(false);
    expect(res.erro?.mensagemOperador).toContain('BRAND');
    expect(chamadas).toHaveLength(2);
  });

  // ADR-0151 D-5 (revisada): kit vinculado publica sem GTIN por padrão; em categoria que exige o
  // código de verdade (alimentos/MLB455708), o ML recusa e nenhum EMPTY_GTIN_REASON resolve —
  // provado por dry-run (/items/validate, 2026-09-03). O retry reenvia com o GTIN da unidade-base,
  // que é como o ML modela pack (GTIN da unidade + UNITS_PER_PACK, tag `pack_multiplier`).
  const causaGtin = [{
    cause_id: 7810,
    type: 'error',
    code: 'item.attribute.missing_conditional_required',
    message: "The attributes [GTIN] are required for category [MLB455708]. Check the attribute is present in the attributes list or in all variation's attributes_combination or attributes.",
  }];

  it('kit sem GTIN recusado por GTIN obrigatório → reenvia com o GTIN da unidade-base', async () => {
    const chamadas = stubItems([
      { status: 400, body: { message: 'Validation error', cause: causaGtin } },
      { status: 200, body: { id: 'MLB9', permalink: 'x', variations: [] } },
    ]);
    const res = await mercadoLivreConnector.criarAnuncio(ctxFake, { ...anuncioBase, gtinPackFallback: '7891000444764' });
    expect(res.ok).toBe(true);
    expect(chamadas).toHaveLength(2);
    const gtinsDoRetry = chamadas[1].variations[0].attributes;
    expect(gtinsDoRetry).toContainEqual({ id: 'GTIN', value_name: '7891000444764' });
  });

  it('recusa por GTIN SEM gtinPackFallback (produto comum) → nenhum retry, erro propagado', async () => {
    const chamadas = stubItems([
      { status: 400, body: { message: 'Validation error', cause: causaGtin } },
    ]);
    const res = await mercadoLivreConnector.criarAnuncio(ctxFake, anuncioBase);
    expect(res.ok).toBe(false);
    expect(chamadas).toHaveLength(1);
  });

  it('kit com GTIN próprio informado pelo operador não dispara o fallback', async () => {
    const chamadas = stubItems([
      { status: 200, body: { id: 'MLB10', permalink: 'x', variations: [] } },
    ]);
    const anuncio = {
      ...anuncioBase,
      gtinPackFallback: '7891000444764',
      variacoes: [{ sku: 'A1', cor: 'Único', estoque: 5, preco: 33.5, gtin: '7899999999999', fotoId: null }],
    };
    const res = await mercadoLivreConnector.criarAnuncio(ctxFake, anuncio);
    expect(res.ok).toBe(true);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].variations[0].attributes).toContainEqual({ id: 'GTIN', value_name: '7899999999999' });
  });

  // ADR-0204: a galeria do kit vinculado vai em TODAS as tentativas (1º POST, retry 'plano', retry GTIN de pack).
  it('galeriaFotoIds vai no 1º POST e no retry plano', async () => {
    const chamadas = stubItems([
      { status: 400, body: { message: 'Validation error', cause: causaExata } },
      { status: 200, body: { id: 'MLB2', permalink: 'x', variations: [] } },
    ]);
    const res = await mercadoLivreConnector.criarAnuncio(ctxFake, { ...anuncioBase, capaFotoId: 'CAPA', galeriaFotoIds: ['G1', 'G2'] });
    expect(res.ok).toBe(true);
    expect(chamadas[0].pictures).toEqual([{ id: 'CAPA' }, { id: 'G1' }, { id: 'G2' }]);
    expect(chamadas[0].variations[0].picture_ids).toEqual(['CAPA', 'G1', 'G2']);
    expect(chamadas[1].family_name).toBe('Kit Agulha Crochê');
    expect(chamadas[1].pictures).toEqual([{ id: 'CAPA' }, { id: 'G1' }, { id: 'G2' }]);
  });

  it('galeriaFotoIds vai no retry com GTIN de pack', async () => {
    const chamadas = stubItems([
      { status: 400, body: { message: 'Validation error', cause: causaGtin } },
      { status: 200, body: { id: 'MLB9', permalink: 'x', variations: [] } },
    ]);
    const res = await mercadoLivreConnector.criarAnuncio(ctxFake, {
      ...anuncioBase, capaFotoId: 'CAPA', gtinPackFallback: '7891000444764', galeriaFotoIds: ['G1'],
    });
    expect(res.ok).toBe(true);
    expect(chamadas).toHaveLength(2);
    expect(chamadas[1].pictures).toEqual([{ id: 'CAPA' }, { id: 'G1' }]);
    expect(chamadas[1].variations[0].picture_ids).toEqual(['CAPA', 'G1']);
  });

  it('sem galeriaFotoIds o POST sai idêntico ao de antes (regressão)', async () => {
    const a = stubItems([{ status: 200, body: { id: 'MLB1', permalink: 'x', variations: [] } }]);
    await mercadoLivreConnector.criarAnuncio(ctxFake, { ...anuncioBase, capaFotoId: 'CAPA' });
    const b = stubItems([{ status: 200, body: { id: 'MLB1', permalink: 'x', variations: [] } }]);
    await mercadoLivreConnector.criarAnuncio(ctxFake, { ...anuncioBase, capaFotoId: 'CAPA', galeriaFotoIds: [] });
    expect(JSON.stringify(a[0])).toMatchInlineSnapshot(`"{"title":"Kit Agulha Crochê","category_id":"MLB999999","currency_id":"BRL","buying_mode":"buy_it_now","listing_type_id":"gold_special","condition":"new","pictures":[{"id":"CAPA"}],"attributes":[],"variations":[{"attribute_combinations":[{"id":"COLOR","value_name":"Único"}],"available_quantity":5,"price":33.5,"picture_ids":["CAPA"],"seller_custom_field":"A1"}]}"`);
    expect(JSON.stringify(b[0])).toBe(JSON.stringify(a[0]));
  });

  it('família com >1 variação + assinatura exata → reconstrução lança internamente (ADR-0084), capturado sem 2º POST', async () => {
    const chamadas = stubItems([
      { status: 400, body: { message: 'Validation error', cause: causaExata } },
    ]);
    const anuncio = {
      ...anuncioBase,
      variacoes: [
        { sku: 'A1', cor: 'Azul', estoque: 5, preco: 33.5, gtin: null, fotoId: null },
        { sku: 'A2', cor: 'Verde', estoque: 3, preco: 33.5, gtin: null, fotoId: null },
      ],
    };
    const res = await mercadoLivreConnector.criarAnuncio(ctxFake, anuncio);
    expect(res.ok).toBe(false);
    expect(chamadas).toHaveLength(1); // só o 1º POST — a reconstrução lança antes de um 2º fetch
  });
});

describe('criarAnuncio: FORMATO_INCOMPATIVEL para família multi-cor em categoria UP (ADR-0088)', () => {
  const tresVariacoes = [
    { sku: 'A1', cor: 'Azul', estoque: 5, preco: 33.5, gtin: null, fotoId: null },
    { sku: 'A2', cor: 'Verde', estoque: 3, preco: 33.5, gtin: null, fotoId: null },
    { sku: 'A3', cor: 'Rosa', estoque: 2, preco: 33.5, gtin: null, fotoId: null },
  ];
  const anuncioMulti: AnuncioCanonico = {
    titulo: 'Agulha Crochê Cabo Matte 15cm',
    descricao: 'Desc',
    categoriaId: 'MLB999999',
    atributos: [],
    capaFotoId: null, capa2FotoId: null, capa3FotoId: null,
    dimensoes: null,
    variacoes: tresVariacoes,
  };
  const causaExata = [
    { code: 'body.required_fields', cause_id: 369, type: 'error', message: 'The body does not contains some or none of the following properties [family_name, price, available_quantity]' },
    { code: 'body.invalid_fields', cause_id: 374, type: 'error', message: 'The field variations is invalid with family name' },
  ];

  // Spy que conta TODA chamada de fetch (não só POST /items) — pin para a checagem estática
  // de branch (a) rodar ANTES de qualquer rede (getToken/lerSchemaAtributos incluídos).
  function stubFetchTotal(respostas: Array<{ status: number; body: unknown }>) {
    const chamadas: any[] = [];
    let i = 0;
    globalThis.fetch = ((url: string, init?: RequestInit) => {
      chamadas.push({ url: String(url), method: init?.method });
      if (init?.method === 'POST' && String(url).includes('/items')) {
        const r = respostas[Math.min(i, respostas.length - 1)];
        i++;
        return Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status }));
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as typeof fetch;
    return chamadas;
  }
  const posts = (chamadas: any[]) => chamadas.filter((c) => c.method === 'POST' && c.url.includes('/items'));

  it('categoria já conhecida estaticamente (MLB271227) + 3 variações → FORMATO_INCOMPATIVEL SEM nenhuma chamada de rede', async () => {
    const chamadas = stubFetchTotal([]);
    const anuncio = { ...anuncioMulti, categoriaId: 'MLB271227' };
    const res = await mercadoLivreConnector.criarAnuncio(ctxFake, anuncio);
    expect(res.ok).toBe(false);
    expect(res.erro?.codigo).toBe('FORMATO_INCOMPATIVEL');
    expect(chamadas).toHaveLength(0); // zero fetch: nem schema GET, nem POST desperdiçado
  });

  it('categoria nova + 3 variações → 1º POST variations rejeitado com assinatura 369+374 → FORMATO_INCOMPATIVEL, exatamente 1 POST', async () => {
    const chamadas = stubFetchTotal([
      { status: 400, body: { message: 'Validation error', cause: causaExata } },
    ]);
    const res = await mercadoLivreConnector.criarAnuncio(ctxFake, anuncioMulti);
    expect(res.ok).toBe(false);
    expect(res.erro?.codigo).toBe('FORMATO_INCOMPATIVEL');
    expect(posts(chamadas)).toHaveLength(1); // nunca reconstrói como plano com N variações
    expect(posts(chamadas)[0].method).toBe('POST');
  });

  it('categoria nova + 3 variações → 1º POST rejeitado SEM a assinatura exata → erro normal (não FORMATO_INCOMPATIVEL)', async () => {
    const chamadas = stubFetchTotal([
      { status: 400, body: { message: 'Validation error', cause: [{ code: 'item.title.length.invalid', type: 'error', message: 'título grande' }] } },
    ]);
    const res = await mercadoLivreConnector.criarAnuncio(ctxFake, anuncioMulti);
    expect(res.ok).toBe(false);
    expect(res.erro?.codigo).not.toBe('FORMATO_INCOMPATIVEL');
    expect(posts(chamadas)).toHaveLength(1);
  });
});

// ── ADR-0104 — o ML migra famílias JÁ PUBLICADAS para User Products sozinho ───────────────────
// O GET ao vivo passa a devolver `variations: []` + family_name numa família que foi publicada
// como Legacy. Antes isso lançava 400 pedindo reposição manual no painel; agora vira sinal tipado
// e a orquestração adota os irmãos por SKU (simétrico ao FORMATO_INCOMPATIVEL do CREATE).
describe('atualizarAnuncio: família migrada pelo ML para User Products (ADR-0104)', () => {
  const itemMigrado = (extra: Record<string, unknown> = {}) => ({
    id: 'MLB1', variations: [], pictures: [], price: 100, available_quantity: 10,
    family_id: 'FAM-9', family_name: 'AGULHA MATTE', seller_id: 777, ...extra,
  });
  const base = {
    itemExternoId: 'MLB1',
    capaFotoId: null, capa2FotoId: null, capa3FotoId: null, categoriaId: 'MLB419782',
    marca: null, dimensoes: null, precoFamilia: 130, somenteEstoque: false,
  };

  it('multi-cor → MIGRADO_PARA_UP com o observado no GET; NENHUM PUT emitido', async () => {
    let putChamado = false;
    globalThis.fetch = ((_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') putChamado = true;
      return Promise.resolve(new Response(JSON.stringify(itemMigrado()), { status: 200 }));
    }) as typeof fetch;
    const atualiz: AtualizacaoCanonica = {
      ...base,
      existentes: [{ sku: 'A1', estoque: 10, cor: 'Prata' }, { sku: 'A2', estoque: 3, cor: 'Rosa' }],
      novas: [],
    };
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, atualiz);
    expect(res.ok).toBe(false);
    expect(res.erro?.codigo).toBe('MIGRADO_PARA_UP');
    expect(res.erro?.retentavel).toBe(false);
    expect(res.erro?.up).toEqual({ familyId: 'FAM-9', familyName: 'AGULHA MATTE', sellerId: '777' });
    expect(putChamado).toBe(false);
  });

  it('1 cor + cor nova → MIGRADO_PARA_UP (cor nova em item plano também é o modelo N-itens)', async () => {
    globalThis.fetch = (() =>
      Promise.resolve(new Response(JSON.stringify(itemMigrado()), { status: 200 }))) as typeof fetch;
    const atualiz: AtualizacaoCanonica = {
      ...base,
      existentes: [{ sku: 'A1', estoque: 10, cor: 'Prata' }],
      novas: [{ sku: 'N1', cor: 'Rosa', estoque: 4, preco: 30, gtin: null, fotoId: 'P' }],
    };
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, atualiz);
    expect(res.erro?.codigo).toBe('MIGRADO_PARA_UP');
  });

  // Regressão inversa: o caminho de 1 cor do ADR-0084 continua repondo direto, sem adoção.
  it('1 cor SEM cor nova continua no PUT plano do ADR-0084 (não vira MIGRADO_PARA_UP)', async () => {
    let putBody: Record<string, unknown> | null = null;
    globalThis.fetch = ((_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        putBody = JSON.parse(init.body as string);
        return Promise.resolve(new Response('{}', { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify(itemMigrado()), { status: 200 }));
    }) as typeof fetch;
    const atualiz: AtualizacaoCanonica = {
      ...base, existentes: [{ sku: 'A1', estoque: 15, cor: 'Prata' }], novas: [],
    };
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, atualiz);
    expect(res.ok).toBe(true);
    expect(putBody).toEqual({ available_quantity: 15, price: 130 });
  });

  // Fail-closed: item plano multi-cor SEM family_name não é UP reconhecível — falha alto.
  it('multi-cor sem family_name → erro, nunca adivinha (não emite MIGRADO_PARA_UP)', async () => {
    globalThis.fetch = (() => Promise.resolve(
      new Response(JSON.stringify(itemMigrado({ family_name: null, family_id: null })), { status: 200 }),
    )) as typeof fetch;
    const atualiz: AtualizacaoCanonica = {
      ...base,
      existentes: [{ sku: 'A1', estoque: 10, cor: 'Prata' }, { sku: 'A2', estoque: 3, cor: 'Rosa' }],
      novas: [],
    };
    const res = await mercadoLivreConnector.atualizarAnuncio(ctxFake, atualiz);
    expect(res.ok).toBe(false);
    expect(res.erro?.codigo).not.toBe('MIGRADO_PARA_UP');
  });
});

// Fase 3 (2026-08-13): a tag catalog_forewarning do ML é a fonte real de "próximo a ser
// pausado" — lerStatus passa a pedir `tags` no lote e propagar para StatusCanal.
describe('lerStatus — catalogForewarning (E5 fase3)', () => {
  it('pede tags no attributes= da URL e preenche catalogForewarning a partir da tag catalog_forewarning', async () => {
    let urlChamada = '';
    globalThis.fetch = ((url: string) => {
      urlChamada = url;
      return Promise.resolve(new Response(JSON.stringify([
        { code: 200, body: { id: 'MLB1', status: 'active', tags: ['catalog_forewarning'] } },
        { code: 200, body: { id: 'MLB2', status: 'active', tags: ['good_quality_thumbnail'] } },
      ]), { status: 200 }));
    }) as typeof fetch;
    const out = await mercadoLivreConnector.lerStatus(ctxFake, ['MLB1', 'MLB2']);
    expect(urlChamada).toContain('tags');
    expect(out.MLB1.catalogForewarning).toBe(true);
    expect(out.MLB2.catalogForewarning).toBe(false);
  });
});

describe('lerStatus via /items/bulk (ADR-0177)', () => {
  const ctx = { getToken: async () => 't' };
  it('URL do bulk e resultado igual ao do envelope antigo nos mesmos ids', async () => {
    const urls: string[] = [];
    globalThis.fetch = ((u: string) => { urls.push(u); return Promise.resolve(new Response(JSON.stringify(bulkCanais))); }) as typeof fetch;
    const novo = await mercadoLivreConnector.lerStatus(ctx, idsCanais as string[]);
    expect(urls).toEqual([`https://api.mercadolibre.com/items/bulk?ids=${(idsCanais as string[]).join(',')}&attributes=status_code,body.id,body.status,body.sub_status,body.available_quantity,body.price,body.listing_type_id,body.tags`]);
    globalThis.fetch = (() => Promise.resolve(new Response(JSON.stringify(antigoCanais)))) as typeof fetch;
    expect(novo).toEqual(await mercadoLivreConnector.lerStatus(ctx, idsCanais as string[]));
    expect(novo['MLB0000000001'].status).toBe('indisponivel');
  });
  it('id repetido no bloco: URL sem repetição', async () => {
    const urls: string[] = [];
    globalThis.fetch = ((u: string) => { urls.push(u); return Promise.resolve(new Response('[]')); }) as typeof fetch;
    await mercadoLivreConnector.lerStatus(ctx, ['MLB1', 'MLB2', 'MLB1']);
    expect(new URL(urls[0]).searchParams.get('ids')).toBe('MLB1,MLB2');
  });
  it('mesmo id em dois blocos: 200 pausado no 1º, 404 sem body no 2º → indisponivel (igual ao antigo)', async () => {
    const ids = Array.from({ length: 20 }, (_, i) => `MLB${100 + i}`);
    globalThis.fetch = ((u: string) => {
      const q = new URL(u).searchParams.get('ids')!.split(',');
      return Promise.resolve(new Response(JSON.stringify(q.length === 20
        ? q.map((id) => ({ status_code: 200, body: { id, status: 'paused', sub_status: [] } }))
        : q.map(() => ({ status_code: 404 })))));
    }) as typeof fetch;
    const r = await mercadoLivreConnector.lerStatus(ctx, [...ids, ids[0]]);
    expect(r[ids[0]].status).toBe('indisponivel');
    expect(r[ids[1]].status).toBe('pausado');
  });
  it('pausado e preço chegam ao StatusCanal (entradas da reativação e da faixa do split)', async () => {
    globalThis.fetch = (() => Promise.resolve(new Response(JSON.stringify([
      { status_code: 200, body: { id: 'MLB1', status: 'paused', sub_status: [], price: 49.9, available_quantity: 3 } },
    ])))) as typeof fetch;
    const r = await mercadoLivreConnector.lerStatus(ctx, ['MLB1']);
    expect(r.MLB1.status).toBe('pausado');
    expect(r.MLB1.preco).toBe(49.9);
  });
  it('200 sem body no bulk → indisponivel (como {code:200} sem body no antigo)', async () => {
    globalThis.fetch = (() => Promise.resolve(new Response(JSON.stringify([{ status_code: 200 }])))) as typeof fetch;
    expect((await mercadoLivreConnector.lerStatus(ctx, ['MLB1'])).MLB1.status).toBe('indisponivel');
  });
});

// ADR-0060 (aditivo 2026-10-01): o anúncio de catálogo é OUTRO item no ML (`item_relations`,
// estoque compartilhado) e não herda o status. Pausar só o tradicional deixava o catálogo vendendo
// (Hairflay, MLB7717167310/MLB5312481169).
describe.each(['code', 'status_code'] as const)('atualizarStatus propaga para o anúncio de catálogo relacionado [%s]', (campo) => {
  type Rel = { id: string; status: string; sub_status?: string[] };
  function stubRelacionados(relacionados: Rel[], opts: { falharPutEm?: string; ilegivel?: string } = {}) {
    const puts: Array<{ id: string; status: string }> = [];
    const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }));
    globalThis.fetch = ((url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        const id = url.split('/items/')[1];
        if (id === opts.falharPutEm) return json({ message: 'boom' }, 400);
        puts.push({ id, status: JSON.parse(init.body as string).status });
        return json({});
      }
      if (url.includes('/items/MLB1?')) return json({ id: 'MLB1', item_relations: relacionados.map((r) => ({ id: r.id })) });
      if (campo === 'status_code') expect(url).toMatch(/\/items\/bulk\?ids=[^&]+&attributes=status_code,body\.id,body\.status,body\.sub_status,body\.shipping$/);
      return json(relacionados.map((r) => (r.id === opts.ilegivel
        ? (campo === 'status_code' ? { status_code: 404 } : { code: 404, body: { message: 'not found' } })
        : { [campo]: 200, body: r })));
    }) as typeof fetch;
    return puts;
  }

  it('pausar: pausa o catálogo ativo E o tradicional (catálogo primeiro)', async () => {
    const puts = stubRelacionados([{ id: 'MLB9', status: 'active' }]);
    const res = await mercadoLivreConnector.atualizarStatus(ctxFake, 'MLB1', 'pausado');
    expect(res.ok).toBe(true);
    expect(puts).toEqual([{ id: 'MLB9', status: 'paused' }, { id: 'MLB1', status: 'paused' }]);
  });

  it('reativar: reativa o catálogo pausado', async () => {
    const puts = stubRelacionados([{ id: 'MLB9', status: 'paused' }]);
    await mercadoLivreConnector.atualizarStatus(ctxFake, 'MLB1', 'ativo');
    expect(puts).toEqual([{ id: 'MLB9', status: 'active' }, { id: 'MLB1', status: 'active' }]);
  });

  it('catálogo encerrado/moderado/excluído ou já no status pedido fica intocado', async () => {
    const puts = stubRelacionados([
      { id: 'MLB5', status: 'paused', sub_status: ['forbidden'] },
      { id: 'MLB6', status: 'paused', sub_status: ['deleted'] },
      { id: 'MLB7', status: 'closed' }, { id: 'MLB8', status: 'under_review' }, { id: 'MLB9', status: 'active' },
    ]);
    await mercadoLivreConnector.atualizarStatus(ctxFake, 'MLB1', 'ativo');
    expect(puts).toEqual([{ id: 'MLB1', status: 'active' }]);
  });

  it('sem item_relations: só o PUT do próprio item', async () => {
    const puts = stubRelacionados([]);
    await mercadoLivreConnector.atualizarStatus(ctxFake, 'MLB1', 'pausado');
    expect(puts).toEqual([{ id: 'MLB1', status: 'paused' }]);
  });

  it('falha no catálogo vira erro e o tradicional NÃO é tocado (retry repete tudo)', async () => {
    const puts = stubRelacionados([{ id: 'MLB9', status: 'active' }], { falharPutEm: 'MLB9' });
    const res = await mercadoLivreConnector.atualizarStatus(ctxFake, 'MLB1', 'pausado');
    expect(res.ok).toBe(false);
    expect(puts).toEqual([]);
  });

  it('relacionado que não volta com code 200 no multiget vira erro retentável, sem PUT', async () => {
    const puts = stubRelacionados([{ id: 'MLB9', status: 'active' }], { ilegivel: 'MLB9' });
    const res = await mercadoLivreConnector.atualizarStatus(ctxFake, 'MLB1', 'pausado');
    expect(res.ok).toBe(false);
    expect(res.erro?.retentavel).toBe(true);
    expect(puts).toEqual([]);
  });

  // Caracterização do comportamento atual (Codex r2, achado 12): a leitura é toda feita antes, mas
  // o ilegível só é detectado no laço — o ativo anterior já recebeu o PUT. Sem promessa de atomicidade.
  it('mistos ao pausar: [ativo, ilegível] → PUT no ativo ANTES do 502 (comportamento atual, caracterizado)', async () => {
    const puts = stubRelacionados([{ id: 'MLB8', status: 'active' }, { id: 'MLB9', status: 'active' }], { ilegivel: 'MLB9' });
    const res = await mercadoLivreConnector.atualizarStatus(ctxFake, 'MLB1', 'pausado');
    expect(res.ok).toBe(false);
    expect(res.erro?.retentavel).toBe(true);
    expect(puts).toEqual([{ id: 'MLB8', status: 'paused' }]);
  });

  it('mistos ao reativar: [pausado, ativo] → só o pausado e o próprio item', async () => {
    const puts = stubRelacionados([{ id: 'MLB8', status: 'paused' }, { id: 'MLB9', status: 'active' }]);
    await mercadoLivreConnector.atualizarStatus(ctxFake, 'MLB1', 'ativo');
    expect(puts).toEqual([{ id: 'MLB8', status: 'active' }, { id: 'MLB1', status: 'active' }]);
  });
});

// ADR-0195 — o push passa a respeitar o teto do ML, sempre sobre o payload completo do item.
describe('atualizarEstoque com teto (ADR-0195)', () => {
  const variacao = (id: number, sku: string | null, qtd: number) => ({
    id, seller_custom_field: sku, available_quantity: qtd, price: 25, picture_ids: [],
    attribute_combinations: [{ id: 'COLOR', value_name: `Cor ${id}` }],
  });
  const item = (...variations: unknown[]) => ({ id: 'MLB1', status: 'active', variations, pictures: [] });
  const soma = (put: { variations: Array<{ available_quantity: number }> }) =>
    put.variations.reduce((t, v) => t + v.available_quantity, 0);

  it('soma acima do limite: payload total sob o teto e `capados` = variações cortadas', async () => {
    const getPut = stubFetch(item(variacao(1, 'A', 10), variacao(2, 'B', 60_000)));
    const res = await mercadoLivreConnector.atualizarEstoque(ctxFake, 'MLB1', [{ sku: 'A', estoque: 70_000 }]);
    expect(res.ok).toBe(true);
    expect(res.valor).toEqual({ capados: 2 });
    expect(soma(getPut())).toBeLessThanOrEqual(99_999);
  });

  it('variação fora do pedido também entra no teto, e a zerada segue 0', async () => {
    const getPut = stubFetch(item(variacao(1, 'A', 10), variacao(2, 'B', 90_000), variacao(3, 'C', 0)));
    await mercadoLivreConnector.atualizarEstoque(ctxFake, 'MLB1', [{ sku: 'A', estoque: 90_000 }]);
    const porId = new Map(getPut().variations.map((v: { id: number; available_quantity: number }) => [v.id, v.available_quantity]));
    expect(porId.get(2)).toBeLessThan(90_000);
    expect(porId.get(3)).toBe(0);
    expect(soma(getPut())).toBeLessThanOrEqual(99_999);
  });

  it('corte só em variação fora do pedido também conta: o aviso não some', async () => {
    stubFetch(item(variacao(1, 'A', 10), variacao(2, 'B', 150_000)));
    const res = await mercadoLivreConnector.atualizarEstoque(ctxFake, 'MLB1', [{ sku: 'A', estoque: 5 }]);
    expect(res.valor).toEqual({ capados: 1 });
  });

  it('variação sem SKU conta na soma, sem colidir chave', async () => {
    const getPut = stubFetch(item(variacao(1, 'A', 10), variacao(2, null, 60_000), variacao(3, null, 30_000)));
    const res = await mercadoLivreConnector.atualizarEstoque(ctxFake, 'MLB1', [{ sku: 'A', estoque: 40_000 }]);
    expect(res.valor).toEqual({ capados: 2 });
    expect(getPut().variations).toHaveLength(3);
    expect(soma(getPut())).toBeLessThanOrEqual(99_999);
    expect(getPut().variations.find((v: { id: number }) => v.id === 3).available_quantity).toBe(30_000);
  });

  it('soma dentro do limite: payload igual ao de hoje, sem `capados`', async () => {
    const getPut = stubFetch(item(variacao(1, 'A', 10), variacao(2, null, 60_000)));
    const res = await mercadoLivreConnector.atualizarEstoque(ctxFake, 'MLB1', [{ sku: 'A', estoque: 39_999 }]);
    expect(res).toEqual({ ok: true });
    expect(getPut().variations).toEqual([
      { id: 1, available_quantity: 39_999 }, { id: 2, available_quantity: 60_000 },
    ]);
  });

  it('item plano com 120.000 → 99.999 e `capados: 1`', async () => {
    const getPut = stubFetch(item());
    const res = await mercadoLivreConnector.atualizarEstoque(ctxFake, 'MLB1', [{ sku: 'A', estoque: 120_000 }]);
    expect(res.valor).toEqual({ capados: 1 });
    expect(getPut().available_quantity).toBe(99_999);
  });

  it('item plano dentro do limite segue sem `capados`', async () => {
    const getPut = stubFetch(item());
    const res = await mercadoLivreConnector.atualizarEstoque(ctxFake, 'MLB1', [{ sku: 'A', estoque: 99_999 }]);
    expect(res).toEqual({ ok: true });
    expect(getPut().available_quantity).toBe(99_999);
  });
});

// ADR-0223 — item Mercado Envios Full: o estoque é do ML; push e reativação automática não escrevem.
describe('item Full: push e status automático (ADR-0223)', () => {
  const itemLogistica = (logistic_type: string | null) => ({
    id: 'MLB1', status: 'paused', sub_status: [], variations: [], pictures: [],
    shipping: { logistic_type },
  });
  // Roteia por URL: PUT é capturado; GET de item_relations devolve vazio; o resto devolve o item.
  function roteador(item: unknown) {
    const puts: Array<{ url: string; body: unknown }> = [];
    globalThis.fetch = ((url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        puts.push({ url, body: JSON.parse(init.body as string) });
        return Promise.resolve(new Response('{}', { status: 200 }));
      }
      const corpo = String(url).includes('item_relations') ? { id: 'MLB1', item_relations: [] } : item;
      return Promise.resolve(new Response(JSON.stringify(corpo), { status: 200 }));
    }) as typeof fetch;
    return puts;
  }

  it('item Full: ok/full sem PUT', async () => {
    const puts = roteador(itemLogistica('fulfillment'));
    const res = await mercadoLivreConnector.atualizarEstoque(ctxFake, 'MLB1', [{ sku: 'A', estoque: 5 }]);
    expect(res).toEqual({ ok: true, valor: { full: true } });
    expect(puts).toEqual([]);
  });

  it('item que saiu do Full escreve normalmente', async () => {
    const puts = roteador({ ...itemLogistica('xd_drop_off'), status: 'active', available_quantity: 1 });
    const res = await mercadoLivreConnector.atualizarEstoque(ctxFake, 'MLB1', [{ sku: 'A', estoque: 5 }]);
    expect(res.ok).toBe(true);
    expect(res.valor?.full).toBeUndefined();
    expect(puts).toHaveLength(1);
    expect(puts[0].body).toEqual({ available_quantity: 5 });
  });

  it('atualizarStatus automático em item Full: sem PUT', async () => {
    const puts = roteador(itemLogistica('fulfillment'));
    const res = await mercadoLivreConnector.atualizarStatus(ctxFake, 'MLB1', 'ativo', { automatico: true });
    expect(res).toEqual({ ok: true, valor: { full: true } });
    expect(puts).toEqual([]);
  });

  it('atualizarStatus manual em item Full: PUT como hoje', async () => {
    const puts = roteador(itemLogistica('fulfillment'));
    const res = await mercadoLivreConnector.atualizarStatus(ctxFake, 'MLB1', 'ativo');
    expect(res.ok).toBe(true);
    expect(puts).toEqual([{ url: expect.stringContaining('/items/MLB1'), body: { status: 'active' } }]);
  });

  it('atualizarStatus automático em item fora do Full: reativa', async () => {
    const puts = roteador(itemLogistica(null));
    await mercadoLivreConnector.atualizarStatus(ctxFake, 'MLB1', 'ativo', { automatico: true });
    expect(puts).toHaveLength(1);
  });
});
