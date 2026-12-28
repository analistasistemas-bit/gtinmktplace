import { expect, it, vi } from 'vitest';

const paginas = vi.hoisted(() => vi.fn());
vi.mock('@/lib/paginacao-supabase', () => ({ buscarTodasPaginas: paginas }));
vi.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ in: async () => ({ data: [{ order_id: 10, pack_id: null, estorno: 50 }], error: null }) }) }) },
}));
import { buscarDevolucoes } from '@/lib/devolucoes';

it('claim repetido entre páginas (chegou um novo no meio da leitura) conta uma vez', async () => {
  paginas.mockResolvedValue([{ claim_id: 1, order_id: 10 }, { claim_id: 2, order_id: 10 }, { claim_id: 2, order_id: 10 }]);
  const ds = await buscarDevolucoes();
  expect(ds.map((d) => d.claim_id)).toEqual([1, 2]);
  expect(ds[0].valor_estornado).toBe(50);
});
