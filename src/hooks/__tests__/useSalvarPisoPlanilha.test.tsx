import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

const upsert = vi.fn();
const invoke = vi.fn();
vi.mock('@/lib/queries', async (orig) => ({ ...(await orig<object>()), upsertPisoPlanilha: (m: string) => upsert(m) }));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock('sonner', () => ({ toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() } }));
import { toast } from 'sonner';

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

  // Revisão final (achado 2): o resync não pode prender o salvar, e falha dele não fica em silêncio.
  it('resync pendente (nunca responde): o salvar termina e o resync foi pedido', async () => {
    upsert.mockResolvedValue(undefined);
    invoke.mockReturnValue(new Promise(() => {}));
    const { result } = setup();
    await act(async () => { result.current.mutate('preco_venda'); });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(invoke).toHaveBeenCalledWith('sincronizar-promocoes', { body: {} });
  });

  it('resync 429 → aviso de recalcular na próxima atualização; outro erro → aviso de erro', async () => {
    upsert.mockResolvedValue(undefined);
    invoke.mockResolvedValue({ data: null, error: { context: { status: 429, json: async () => ({ erro: 'x' }) } } });
    const a = setup();
    await act(async () => { a.result.current.mutate('preco_venda'); });
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith(
      'As promoções serão recalculadas na próxima atualização (aguarde 2 min e clique em Atualizar)'));
    invoke.mockResolvedValue({ data: null, error: { context: { status: 500, json: async () => ({ erro: 'x' }) } } });
    const b = setup();
    await act(async () => { b.result.current.mutate('liquido'); });
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(b.result.current.isSuccess).toBe(true);
  });

  it('falha ao gravar: erro e sem resync', async () => {
    upsert.mockRejectedValue(new Error('negado'));
    const { result } = setup();
    await act(async () => { result.current.mutate('liquido'); });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(invoke).not.toHaveBeenCalled();
  });
});
