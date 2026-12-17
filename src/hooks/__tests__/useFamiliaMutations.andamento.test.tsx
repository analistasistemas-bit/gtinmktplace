import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

type Wrapper = (p: { children: ReactNode }) => JSX.Element;

vi.mock('@/lib/reprocessar', () => ({ reprocessarFamilia: vi.fn().mockResolvedValue({}) }));
vi.mock('@/lib/ai-copy', () => ({ regenerarCopyFamilia: vi.fn().mockResolvedValue({ titulo: '', descricao: '' }) }));

import { QK } from '@/lib/queries';
import { useRegenerarCopy, useReprocessar } from '../useFamiliaMutations';

// ADR-0227: o andamento vem do polling de status, que só começa se o status for relido. Se o evento do
// lote se perder, invalidar só a lista deixava a tela em "pendente".
describe('mutations que mudam o status da família invalidam o status e o lote', () => {
  it.each([
    ['useReprocessar', async (w: Wrapper) => {
      const { result } = renderHook(() => useReprocessar('lote-1'), { wrapper: w });
      await act(async () => { await result.current.mutateAsync({ familiaId: 'f1' }); });
    }],
    ['useRegenerarCopy', async (w: Wrapper) => {
      const { result } = renderHook(() => useRegenerarCopy('lote-1'), { wrapper: w });
      await act(async () => { await result.current.mutateAsync('f1'); });
    }],
  ] as const)('%s', async (_n, rodar) => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    await rodar(({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>);
    const chaves = spy.mock.calls.map(([f]) => f?.queryKey);
    expect(chaves).toEqual(expect.arrayContaining([QK.familias('lote-1'), QK.statusFamilias('lote-1'), QK.lote('lote-1')]));
  });
});
