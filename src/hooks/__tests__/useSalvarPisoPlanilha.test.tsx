import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

const upsert = vi.fn();
const invoke = vi.fn();
vi.mock('@/lib/queries', async (orig) => ({ ...(await orig<object>()), upsertPisoPlanilha: (m: string) => upsert(m) }));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));

import { useSalvarPisoPlanilha } from '../useConfiguracoes';

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const spy = vi.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return { ...renderHook(() => useSalvarPisoPlanilha(), { wrapper }), spy };
}

describe('useSalvarPisoPlanilha', () => {
  beforeEach(() => { upsert.mockReset(); invoke.mockReset(); });

  it('grava, invalida a chave e dispara o resync; resync com 429 não derruba o salvar', async () => {
    upsert.mockResolvedValue(undefined);
    invoke.mockResolvedValue({ data: null, error: { context: { json: async () => ({ erro: 'atualizado há menos de 2 min' }) } } });
    const { result, spy } = setup();
    await act(async () => { result.current.mutate('preco_venda'); });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(upsert).toHaveBeenCalledWith('preco_venda');
    expect(spy).toHaveBeenCalledWith({ queryKey: ['configuracoes', 'piso_planilha'] });
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('sincronizar-promocoes', { body: {} }));
    expect(result.current.isError).toBe(false);
  });

  it('falha ao gravar: erro e sem resync', async () => {
    upsert.mockRejectedValue(new Error('negado'));
    const { result } = setup();
    await act(async () => { result.current.mutate('liquido'); });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(invoke).not.toHaveBeenCalled();
  });
});
