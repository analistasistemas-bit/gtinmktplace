import { describe, it, expect, vi, beforeEach } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { fetchDivergenciasEstoque } from '@/lib/queries';

const ordens: string[] = [];
function responde(data: unknown[] | null, error: { message: string } | null = null) {
  const q = {
    order: (c: string) => { ordens.push(c); return q; },
    range: () => Promise.resolve({ data, error }),
  };
  rpc.mockReturnValue(q);
}
const linha = (codigo_pai: string, codigo: string, item: string) =>
  ({ codigo_pai, codigo, item_externo_id: item, saldo_local: 30, saldo_ml: 12, conferida_em: '2026-12-29T12:00:00Z' });

beforeEach(() => { rpc.mockReset(); ordens.length = 0; });

describe('fetchDivergenciasEstoque (ADR-0234)', () => {
  it('chama por GET com ordem única, agrupa por codigo_pai e mapeia os campos', async () => {
    responde([linha('A', '1', 'ITEM-1'), linha('B', '3', 'ITEM-2'), linha('A', '2', 'ITEM-3')]);
    const r = await fetchDivergenciasEstoque();
    expect(rpc).toHaveBeenCalledWith('estoque_divergencias_abertas', undefined, { get: true });
    expect(ordens).toEqual(['item_externo_id', 'codigo']);
    expect([...r.keys()]).toEqual(['A', 'B']);
    expect(r.get('A')!.map((c) => c.codigo)).toEqual(['1', '2']);
    expect(r.get('B')).toEqual([
      { codigo: '3', itemId: 'ITEM-2', saldoLocal: 30, saldoMl: 12, conferidaEm: '2026-12-29T12:00:00Z' },
    ]);
  });

  it('erro da RPC vira exceção', async () => {
    responde(null, { message: 'boom' });
    await expect(fetchDivergenciasEstoque()).rejects.toThrow('boom');
  });
});
