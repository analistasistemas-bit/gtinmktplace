// ADR-0230 (Emenda 1): venda antiga que a varredura de 2.000 não alcança tem a data lida por pedido.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { completarLiberacoes, montarMapaLiquido } from '../enriquecimento.ts';
import type { PagamentoMP } from '../../mercadopago/financeiro.ts';

const CONTA = 7;
const pag = (id: number, order: number, libera: string) =>
  ({ id, status: 'approved', collector_id: CONTA, order: { id: order }, money_release_date: libera }) as unknown as PagamentoMP;
const CEDO = '2026-12-20T00:00:00Z';
const TARDE = '2026-12-28T00:00:00Z';
const noMP: Record<string, PagamentoMP> = { 1: pag(1, 100, TARDE), 2: pag(2, 100, CEDO), 3: pag(3, 200, CEDO) };

describe('completarLiberacoes', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const p = noMP[String(url).split('/').pop()!];
      return p ? Response.json(p) : new Response('fora', { status: 500 });
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('lê só a venda não coberta; já coberta não gera requisição', async () => {
    const r = await completarLiberacoes('t', CONTA, montarMapaLiquido([noMP[1], noMP[2]], CONTA), [
      { order_id: 100, pagamentos: [{ id: 1, status: 'approved' }, { id: 2, status: 'approved' }, { id: 9, status: 'rejected' }, null] },
      { order_id: 200, pagamentos: [{ id: 3, status: 'approved' }] },
      { order_id: 300, pagamentos: null },
    ], Date.now() + 60_000);
    expect(r).toMatchObject({ lidas: 1, falhas: 0 });
    expect([...r.porOrder]).toEqual([['100', TARDE], ['200', CEDO]]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('pedido com um pagamento na varredura e outro fora: vale a maior data', async () => {
    const r = await completarLiberacoes('t', CONTA, montarMapaLiquido([noMP[2]], CONTA), [
      { order_id: 100, pagamentos: [{ id: 1, status: 'approved' }, { id: 2, status: 'approved' }] },
    ], Date.now() + 60_000);
    expect(r.porOrder.get('100')).toBe(TARDE);
  });

  it('leitura falhou: o pedido sai do mapa, em vez de gravar a data incompleta', async () => {
    const r = await completarLiberacoes('t', CONTA, montarMapaLiquido([noMP[2], noMP[3]], CONTA), [
      { order_id: 100, pagamentos: [{ id: 2, status: 'approved' }, { id: 8, status: 'approved' }] },
    ], Date.now() + 60_000);
    expect([...r.porOrder]).toEqual([['200', CEDO]]);
    expect(r.falhas).toBe(1);
  });

  it('por id o MP omite o pedido: a data mais tardia ainda conta', async () => {
    vi.mocked(fetch).mockImplementation(async (url) => {
      const p = noMP[String(url).split('/').pop()!];
      return Response.json(p === noMP[1] ? { ...p, order: undefined } : p);
    });
    const r = await completarLiberacoes('t', CONTA, montarMapaLiquido([noMP[2]], CONTA), [
      { order_id: 100, pagamentos: [{ id: 1, status: 'approved' }, { id: 2, status: 'approved' }] },
    ], Date.now() + 60_000);
    expect(r.porOrder.get('100')).toBe(TARDE);
  });

  it('prazo esgotado: não consulta e não grava o pedido incompleto', async () => {
    const r = await completarLiberacoes('t', CONTA, montarMapaLiquido([noMP[2]], CONTA), [
      { order_id: 100, pagamentos: [{ id: 1, status: 'approved' }, { id: 2, status: 'approved' }] },
    ], Date.now() - 1);
    expect(fetch).not.toHaveBeenCalled();
    expect(r).toMatchObject({ lidas: 0, falhas: 1 });
    expect(r.porOrder.size).toBe(0);
  });
});
