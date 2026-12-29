import { afterEach, describe, expect, it, vi } from 'vitest';
import { lerEstoqueItens } from '../ler-estoque-itens';

afterEach(() => { vi.unstubAllGlobals(); });

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

describe('lerEstoqueItens (ADR-0195)', () => {
  it('lê total e variações pelo bulk, casando por variação', async () => {
    const fetchSpy = vi.fn(async (_url: string, _init?: RequestInit) => resposta([
      { status_code: 200, body: { id: 'MLB1', status: 'active', available_quantity: 5, variations: [{ id: 11, available_quantity: 2 }, { id: 12, available_quantity: 3 }] } },
      { status_code: 200, body: { id: 'MLB2', status: 'paused', sub_status: ['waiting_for_patch'], available_quantity: 7, variations: [] } },
    ]));
    vi.stubGlobal('fetch', fetchSpy);
    const r = await lerEstoqueItens('tok', ['MLB1', 'MLB2']);
    expect(r).toEqual({
      MLB1: { total: 5, porVariacao: { 11: 2, 12: 3 }, full: false, status: 'ativo' },
      MLB2: { total: 7, porVariacao: {}, full: false, status: 'moderado' },
    });
    expect(fetchSpy.mock.calls[0][0]).toContain('/items/bulk?ids=MLB1,MLB2');
    expect(fetchSpy.mock.calls[0][0]).toContain('body.available_quantity');
    expect(fetchSpy.mock.calls[0][0]).toContain('body.status,body.sub_status');
    expect(fetchSpy.mock.calls[0][1]?.method).toBeUndefined();
  });

  it('marca full', async () => {
    const fetchSpy = vi.fn(async (_url: string) => resposta([
      { status_code: 200, body: { id: 'MLB1', available_quantity: 5, variations: [], shipping: { logistic_type: 'fulfillment' } } },
      { status_code: 200, body: { id: 'MLB2', available_quantity: 7, variations: [], shipping: { logistic_type: 'cross_docking' } } },
    ]));
    vi.stubGlobal('fetch', fetchSpy);
    const r = await lerEstoqueItens('tok', ['MLB1', 'MLB2']);
    expect(r.MLB1).toMatchObject({ full: true });
    expect(r.MLB2).toMatchObject({ full: false });
    expect(fetchSpy.mock.calls[0][0]).toContain('body.shipping');
  });

  it('divide em blocos de 20', async () => {
    const fetchSpy = vi.fn(async (_url: string) => resposta([]));
    vi.stubGlobal('fetch', fetchSpy);
    await lerEstoqueItens('tok', Array.from({ length: 21 }, (_, i) => `MLB${i}`));
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('HTTP não-ok do bloco marca os itens como erro', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => resposta({ message: 'rate' }, 429)));
    expect(await lerEstoqueItens('tok', ['MLB1'])).toEqual({ MLB1: 'erro' });
  });

  it('exceção de rede marca os itens como erro', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('rede'); }));
    expect(await lerEstoqueItens('tok', ['MLB1'])).toEqual({ MLB1: 'erro' });
  });

  it('status_code diferente de 200 marca só aquele item', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => resposta([
      { status_code: 200, body: { id: 'MLB1', available_quantity: 1, variations: [] } },
      { status_code: 404 },
    ])));
    expect(await lerEstoqueItens('tok', ['MLB1', 'MLB2'])).toEqual({
      MLB1: { total: 1, porVariacao: {}, full: false, status: 'indisponivel' }, MLB2: 'erro',
    });
  });

  it('item ausente da resposta é erro, nunca saldo zero', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => resposta([])));
    expect(await lerEstoqueItens('tok', ['MLB1'])).toEqual({ MLB1: 'erro' });
  });
});
