import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const handlers: Array<() => void> = [];
vi.mock('@/lib/supabase', () => {
  const channel = {
    on: (_t: string, _f: unknown, cb: () => void) => { handlers.push(cb); return channel; },
    subscribe: () => channel,
  };
  return { supabase: { channel: () => channel, removeChannel: vi.fn() } };
});

import { useLoteRealtime } from '../useLoteRealtime';

describe('useLoteRealtime — rajada de eventos vira uma recarga só', () => {
  afterEach(() => { handlers.length = 0; vi.useRealTimers(); });

  it('152 mudanças de família seguidas → cada consulta é recarregada uma vez, sem cancelar a em voo', () => {
    vi.useFakeTimers();
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    renderHook(() => useLoteRealtime('lote-1'), { wrapper });
    const [onFamilia, onLote] = handlers;

    act(() => { for (let i = 0; i < 152; i++) onFamilia(); onLote(); });
    expect(spy).not.toHaveBeenCalled();

    act(() => { vi.advanceTimersByTime(1_000); });
    expect(spy).toHaveBeenCalledTimes(3);
    for (const [, opcoes] of spy.mock.calls) expect(opcoes).toEqual({ cancelRefetch: false });
  });

  it('consulta em voo: espera terminar e só então recarrega (não aceita o resultado antigo)', () => {
    vi.useFakeTimers();
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();
    let emVoo = 1;
    vi.spyOn(qc, 'isFetching').mockImplementation(() => emVoo);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    renderHook(() => useLoteRealtime('lote-1'), { wrapper });

    act(() => { handlers[1](); vi.advanceTimersByTime(1_000); });
    expect(spy).not.toHaveBeenCalled();

    emVoo = 0;
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('sair da tela com evento pendente marca como velho sem buscar', () => {
    vi.useFakeTimers();
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { unmount } = renderHook(() => useLoteRealtime('lote-1'), { wrapper });

    act(() => { handlers[1](); });
    unmount();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toMatchObject({ refetchType: 'none' });
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
