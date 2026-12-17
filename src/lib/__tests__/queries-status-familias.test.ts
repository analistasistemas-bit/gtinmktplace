// fetchStatusFamilias precisa paginar: o PostgREST corta em 1000 linhas sem avisar (lote grande).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const range = vi.fn();
const chamadas: string[] = [];
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (t: string) => ({
      select: (c: string) => ({
        eq: (col: string, v: string) => ({
          order: (o: string) => {
            chamadas.push(`${t}|${c}|${col}=${v}|order ${o}`);
            return { range: (de: number, ate: number) => range(de, ate) };
          },
        }),
      }),
    }),
  },
}));

import { fetchStatusFamilias } from '@/lib/queries';

beforeEach(() => { range.mockReset(); chamadas.length = 0; });

describe('fetchStatusFamilias', () => {
  it('lê todas as páginas (1000 + resto) com ordem estável por id', async () => {
    range
      .mockResolvedValueOnce({ data: Array.from({ length: 1000 }, () => ({ status: 'pronto' })), error: null })
      .mockResolvedValueOnce({ data: [{ status: 'erro' }, { status: 'pendente' }], error: null });
    const st = await fetchStatusFamilias('lote-1');
    expect(st).toHaveLength(1002);
    expect(range).toHaveBeenNthCalledWith(1, 0, 999);
    expect(range).toHaveBeenNthCalledWith(2, 1000, 1999);
    expect(chamadas[0]).toBe('familias|status|lote_id=lote-1|order id');
  });

  it('erro numa página propaga', async () => {
    range.mockResolvedValueOnce({ data: null, error: { message: 'timeout' } });
    await expect(fetchStatusFamilias('lote-1')).rejects.toThrow('timeout');
  });
});
