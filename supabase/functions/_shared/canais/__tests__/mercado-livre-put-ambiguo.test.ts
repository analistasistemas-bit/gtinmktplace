// Incidente 17/12/2026 (revisão Fable): o PUT de estoque é absoluto. Depois que o gancho liberou o PUT, o conector
// tem que dizer se ele pode ter saído (`putSaiu`), para o worker nunca devolver retry e repetir a escrita.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mercadoLivreConnector } from '../mercado-livre';
import type { AtualizacaoCanonica } from '../contrato';

const globalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = globalFetch; });
const ctx = { getToken: () => Promise.resolve('tok') };

const comVariacoes = {
  id: 'MLB1', status: 'active', sub_status: [], tags: [], pictures: [{ id: 'F0' }],
  variations: [{ id: 1, seller_custom_field: 'A1', available_quantity: 9, price: 25, picture_ids: [], attribute_combinations: [{ id: 'COLOR', value_name: 'Azul' }] }],
};
const plano = { id: 'MLB1', status: 'active', sub_status: [], tags: [], pictures: [{ id: 'F1' }], variations: [], available_quantity: 3, price: 10 };
const base = (extra: Partial<AtualizacaoCanonica> = {}): AtualizacaoCanonica => ({
  itemExternoId: 'MLB1', existentes: [{ sku: 'A1', estoque: 9, cor: 'Azul' }], novas: [],
  capaFotoId: null, capa2FotoId: null, capa3FotoId: null, categoriaId: null, marca: null, dimensoes: null,
  precoFamilia: 30, antesDoPut: async () => true, ...extra,
});
const novaCor = { sku: 'N1', cor: 'Rosa', estoque: 4, preco: 30, gtin: null, fotoId: 'PN' };

type Resp = () => Promise<Response>;
const json = (body: unknown, status = 200): Resp => () => Promise.resolve(new Response(JSON.stringify(body), { status }));
const rede: Resp = () => Promise.reject(new TypeError('fetch failed'));

/** GETs em ordem (o último se repete); PUT com a resposta dada. Conta os PUTs. */
function stub(gets: Resp[], put: Resp) {
  const n = { put: 0, get: 0 };
  globalThis.fetch = ((_url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') { n.put++; return put(); }
    const r = gets[Math.min(n.get, gets.length - 1)];
    n.get++;
    return r();
  }) as typeof fetch;
  return n;
}

describe('atualizarAnuncio — PUT ambíguo e releitura (incidente 17/12)', () => {
  it('cor nova: PUT ok e a releitura falha (5xx) → ok com o vínculo do eco do PUT, 1 PUT', async () => {
    const eco = { variations: [...comVariacoes.variations, { id: 2, seller_custom_field: 'N1' }] };
    const n = stub([json(comVariacoes), json({ message: 'boom' }, 500)], json(eco));
    const res = await mercadoLivreConnector.atualizarAnuncio(ctx, base({ novas: [novaCor] }));
    expect(n.put).toBe(1);
    expect(res.ok).toBe(true);
    expect(res.valor!.variacoesExternas).toMatchObject({ A1: '1', N1: '2' });
  });

  it('cor nova: PUT ok, eco sem seller_custom_field e releitura por rede falha → ok sem o vínculo (o worker cobra "confira")', async () => {
    const n = stub([json(comVariacoes), rede], json({ variations: [{ id: 1 }, { id: 2 }] }));
    const res = await mercadoLivreConnector.atualizarAnuncio(ctx, base({ novas: [novaCor] }));
    expect(n.put).toBe(1);
    expect(res.ok).toBe(true);
    expect(res.valor!.variacoesExternas.N1).toBeUndefined();
  });

  it.each([
    ['5xx', json({ message: 'boom' }, 500)],
    ['408', json({ message: 'timeout' }, 408)],
    ['rede/timeout', rede],
  ])('PUT com resposta ambígua (%s) → erro com putSaiu', async (_n, put) => {
    const n = stub([json(comVariacoes)], put);
    const res = await mercadoLivreConnector.atualizarAnuncio(ctx, base());
    expect(n.put).toBe(1);
    expect(res.ok).toBe(false);
    expect(res.erro!.putSaiu).toBe(true);
    expect(res.erro!.retentavel).toBe(false);
  });

  it('PUT do item plano com 5xx → putSaiu', async () => {
    stub([json(plano)], json({ message: 'boom' }, 502));
    const res = await mercadoLivreConnector.atualizarAnuncio(ctx, base());
    expect(res.erro!.putSaiu).toBe(true);
  });

  it('PUT recusado com 4xx de validação → sem putSaiu (o ML não escreveu)', async () => {
    stub([json(comVariacoes)], json({ message: 'invalid', cause: [] }, 400));
    const res = await mercadoLivreConnector.atualizarAnuncio(ctx, base());
    expect(res.ok).toBe(false);
    expect(res.erro!.putSaiu).toBeUndefined();
  });

  it('PUT recusado com 429 respondido → sem putSaiu e retentável (o ML não escreveu)', async () => {
    const n = stub([json(comVariacoes)], json({ message: 'too many requests' }, 429));
    const res = await mercadoLivreConnector.atualizarAnuncio(ctx, base());
    expect(n.put).toBe(1);
    expect(res.erro!.putSaiu).toBeUndefined();
    expect(res.erro!.retentavel).toBe(true);
  });

  it('GET antes do PUT falha → nenhum PUT e sem putSaiu', async () => {
    const n = stub([json({ message: 'boom' }, 500)], json({}));
    const res = await mercadoLivreConnector.atualizarAnuncio(ctx, base());
    expect(n.put).toBe(0);
    expect(res.erro!.putSaiu).toBeUndefined();
  });
});

// Push de estoque (sincronizar-estoque): leitura que falha antes do PUT nunca descarta o push. Exceção decidida (rodada
// 3, 17/12): o push é convergente (relê o saldo do banco a cada tentativa), então PUT ambíguo volta a ser retentável.
describe('atualizarEstoque — GET e PUT sem resposta (revisão 17/12)', () => {
  const estoques = [{ sku: 'A1', estoque: 3 }];
  it('GET estoura o prazo (sem status) antes do PUT → retentável, nenhum PUT', async () => {
    const n = stub([() => Promise.reject(Object.assign(new Error('signal timed out'), { name: 'TimeoutError' }))], json({}));
    const res = await mercadoLivreConnector.atualizarEstoque(ctx, 'MLB1', estoques);
    expect(n.put).toBe(0);
    expect(res.erro!.retentavel).toBe(true);
  });

  // Rodada 5 (17/12): 408 no GET é o mesmo que timeout sem status — nada foi escrito.
  it('GET 408 antes do PUT → retentável, nenhum PUT', async () => {
    const n = stub([json({ message: 'timeout' }, 408)], json({}));
    const res = await mercadoLivreConnector.atualizarEstoque(ctx, 'MLB1', estoques);
    expect(n.put).toBe(0);
    expect(res.erro!.retentavel).toBe(true);
  });

  it.each([
    ['5xx', json({ message: 'boom' }, 503)],
    ['408', json({ message: 'timeout' }, 408)],
    ['timeout/rede', rede],
  ])('PUT com resposta ambígua (%s) → retentável, sem putSaiu, com log (a reentrega relê o saldo)', async (_n, put) => {
    const erroLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const n = stub([json(comVariacoes)], put);
    const res = await mercadoLivreConnector.atualizarEstoque(ctx, 'MLB1', estoques);
    expect(n.put).toBe(1);
    expect(res.erro!.retentavel).toBe(true);
    expect(res.erro!.putSaiu).toBeUndefined();
    expect(erroLog).toHaveBeenCalled();
    erroLog.mockRestore();
  });

  it('PUT com 429 respondido → retentável (o ML recusou)', async () => {
    stub([json(comVariacoes)], json({ message: 'too many requests' }, 429));
    const res = await mercadoLivreConnector.atualizarEstoque(ctx, 'MLB1', estoques);
    expect(res.erro!.retentavel).toBe(true);
    expect(res.erro!.putSaiu).toBeUndefined();
  });
});

// Rodada 5 (17/12): no split, criar a partição seguinte não pode passar do prazo — a consulta de schema tem teto e o
// gancho `antesDoPost` roda imediatamente antes do POST (depois do schema).
describe('criarAnuncio — schema com prazo e antesDoPost', () => {
  const anuncio = {
    titulo: 'T', descricao: null, categoriaId: 'MLB123', atributos: [], capaFotoId: null, capa2FotoId: null, capa3FotoId: null,
    dimensoes: null, variacoes: [{ sku: 'A1', cor: 'Azul', estoque: 2, preco: 10, gtin: null, fotoId: null }],
  };
  function rotas(schema: Resp) {
    const n = { post: 0 };
    globalThis.fetch = ((url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && String(url).includes('/items')) {
        n.post++;
        return Promise.resolve(new Response(JSON.stringify({ id: 'MLBN', permalink: 'p', variations: [] }), { status: 201 }));
      }
      if (String(url).includes('/attributes')) return schema();
      return Promise.reject(new TypeError('redis fora'));
    }) as typeof fetch;
    return n;
  }

  it('antesDoPost recusa depois do schema → nenhum POST, erro sem postar', async () => {
    const eventos: string[] = [];
    const n = rotas(() => { eventos.push('schema'); return Promise.resolve(new Response('[]', { status: 200 })); });
    const res = await mercadoLivreConnector.criarAnuncio(ctx, { ...anuncio, antesDoPost: () => { eventos.push('antesDoPost'); return false; } });
    expect(n.post).toBe(0);
    expect(res.ok).toBe(false);
    expect(eventos).toEqual(['schema', 'antesDoPost']);
  });

  it('schema que nunca responde → desiste em 20 s e segue para o POST', async () => {
    vi.useFakeTimers();
    try {
      const n = rotas(() => new Promise<Response>(() => {}));
      const p = mercadoLivreConnector.criarAnuncio(ctx, anuncio);
      await vi.advanceTimersByTimeAsync(20_001);
      const res = await p;
      expect(res.ok).toBe(true);
      expect(n.post).toBe(1);
    } finally { vi.useRealTimers(); }
  });
});
