import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

vi.mock('@/lib/queries', async (orig) => ({
  ...(await orig<typeof import('@/lib/queries')>()),
  updateVariacaoPreco: vi.fn(async (id: string) => {
    if (id === 'v-erro') throw new Error('falhou');
  }),
}));

import { QK, updateVariacaoPreco } from '@/lib/queries';
import { useUpdateVariacaoPreco } from '../useFamiliaMutations';

// 18/12/2026: "aplicar às demais" numa família de 101 variações mandou 101 PATCH e cada um invalidou
// `familias + variacoes(*)` (~5 s no lote) — 97 cópias no Postgres em 10 s, API em 504 por ~2 min.
describe('useUpdateVariacaoPreco em massa', () => {
  it('grava todas as variações e recarrega a lista uma vez só, com o resultado de cada uma', async () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const { result } = renderHook(() => useUpdateVariacaoPreco('lote-1'), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
    });
    const ids = [...Array.from({ length: 99 }, (_, i) => `v${i}`), 'v-erro'];

    let resultados: PromiseSettledResult<void>[] = [];
    await act(async () => { resultados = await result.current.mutateAsync({ ids, preco: 49.9 }); });

    expect(updateVariacaoPreco).toHaveBeenCalledTimes(100);
    expect(resultados.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(resultados[99].status).toBe('rejected');
    const daLista = spy.mock.calls.filter(([f]) => JSON.stringify(f?.queryKey) === JSON.stringify(QK.familias('lote-1')));
    expect(daLista).toHaveLength(1);
  });
});
