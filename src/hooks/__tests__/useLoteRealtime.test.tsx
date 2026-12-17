import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { QK } from '@/lib/queries';

const { fetchStatusFamilias } = vi.hoisted(() => ({ fetchStatusFamilias: vi.fn() }));
vi.mock('@/lib/queries', async (orig) => ({
  ...(await orig<typeof import('@/lib/queries')>()),
  fetchStatusFamilias: (id: string) => fetchStatusFamilias(id),
}));

type Payload = { new?: { status?: string } };
const handlers: Array<(p: Payload) => void> = [];
const tabelas: string[] = [];
vi.mock('@/lib/supabase', () => {
  const channel = {
    on: (_t: string, f: { table: string }, cb: (p: Payload) => void) => {
      tabelas.push(f.table); handlers.push(cb); return channel;
    },
    subscribe: () => channel,
  };
  return { supabase: { channel: () => channel, removeChannel: vi.fn() } };
});

import { useLoteRealtime } from '../useLoteRealtime';
import { useStatusFamilias } from '../useStatusFamilias';

const evento = (status: string): Payload => ({ new: { status } });

function montar(qc: QueryClient) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return renderHook(() => useLoteRealtime('lote-1'), { wrapper });
}

describe('useLoteRealtime — só lotes; pesadas nunca recarregam por evento', () => {
  afterEach(() => { handlers.length = 0; tabelas.length = 0; vi.useRealTimers(); });

  it('assina só a tabela lotes', () => {
    montar(new QueryClient());
    expect(tabelas).toEqual(['lotes']);
  });

  it('171 eventos → 0 cargas de familias/resumo; publicando→concluido → o realtime sozinho também não recarrega', async () => {
    vi.useFakeTimers();
    const qc = new QueryClient();
    const fetchFamilias = vi.fn().mockResolvedValue([]);
    const fetchResumo = vi.fn().mockResolvedValue([]);
    const fetchLote = vi.fn().mockResolvedValue({ status: 'publicando' });
    const fetchStatus = vi.fn().mockResolvedValue([]);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    renderHook(() => {
      useQuery({ queryKey: QK.familias('lote-1'), queryFn: fetchFamilias });
      useQuery({ queryKey: QK.familiasResumo('lote-1'), queryFn: fetchResumo });
      useQuery({ queryKey: QK.lote('lote-1'), queryFn: fetchLote });
      useQuery({ queryKey: QK.statusFamilias('lote-1'), queryFn: fetchStatus });
      useLoteRealtime('lote-1');
    }, { wrapper });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    for (const f of [fetchFamilias, fetchResumo, fetchLote, fetchStatus]) f.mockClear();

    const [onLote] = handlers;
    await act(async () => {
      for (let i = 0; i < 171; i++) onLote(evento('publicando'));
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(fetchFamilias).not.toHaveBeenCalled();
    expect(fetchResumo).not.toHaveBeenCalled();
    expect(fetchLote).toHaveBeenCalledTimes(1);
    expect(fetchStatus).toHaveBeenCalledTimes(1);
    expect(qc.getQueryState(QK.familias('lote-1'))?.isInvalidated).toBe(true);

    // A recarga do fim é de useStatusFamilias (teste abaixo): aqui só lote + status.
    await act(async () => {
      onLote(evento('concluido'));
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(fetchFamilias).not.toHaveBeenCalled();
    expect(fetchResumo).not.toHaveBeenCalled();
    expect(fetchLote).toHaveBeenCalledTimes(2);
    expect(fetchStatus).toHaveBeenCalledTimes(2);
  });

  it('com useStatusFamilias: fim avisado pelo realtime → exatamente 1 carga de cada pesada', async () => {
    vi.useFakeTimers();
    const qc = new QueryClient();
    let fim = false;
    const fetchFamilias = vi.fn().mockResolvedValue([]);
    const fetchResumo = vi.fn().mockResolvedValue([]);
    const fetchLote = vi.fn(async () => ({ status: fim ? 'concluido' : 'publicando' }));
    fetchStatusFamilias.mockImplementation(async () => [{ status: fim ? 'publicado' : 'publicando' }]);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    renderHook(() => {
      useQuery({ queryKey: QK.familias('lote-1'), queryFn: fetchFamilias });
      useQuery({ queryKey: QK.familiasResumo('lote-1'), queryFn: fetchResumo });
      const { data: lote } = useQuery({ queryKey: QK.lote('lote-1'), queryFn: fetchLote });
      useLoteRealtime('lote-1');
      // Mesma configuração do Relatório; intervalo longo para o fim chegar pelo realtime, não pelo polling.
      useStatusFamilias('lote-1', {
        emTransito: (st) => lote?.status === 'publicando' || st.some((f) => f.status === 'publicando'),
        intervaloMs: 60_000, idadeMinMs: 15_000,
        pesadas: [QK.familiasResumo('lote-1')], soNoFim: [QK.familias('lote-1')],
      });
    }, { wrapper });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    fetchFamilias.mockClear(); fetchResumo.mockClear();

    fim = true;
    await act(async () => { handlers[0](evento('concluido')); });
    for (let t = 0; t < 10; t++) await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(fetchFamilias).toHaveBeenCalledTimes(1);
    expect(fetchResumo).toHaveBeenCalledTimes(1);
  });

  it('consulta em voo: espera terminar e só então recarrega (não aceita o resultado antigo)', () => {
    vi.useFakeTimers();
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();
    let emVoo = 1;
    vi.spyOn(qc, 'isFetching').mockImplementation(() => emVoo);
    montar(qc);

    act(() => { handlers[0](evento('revisao')); vi.advanceTimersByTime(1_000); });
    const comRefetch = () => spy.mock.calls.filter(([f]) => f?.refetchType !== 'none');
    expect(comRefetch()).toHaveLength(0);

    emVoo = 0;
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(comRefetch()).toHaveLength(2); // lote + status das famílias
  });

  it('sair da tela com evento pendente marca como velho sem buscar', () => {
    vi.useFakeTimers();
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();
    const { unmount } = montar(qc);

    act(() => { handlers[0](evento('revisao')); });
    unmount();
    expect(spy.mock.calls.every(([f]) => f?.refetchType === 'none')).toBe(true);
    const n = spy.mock.calls.length;
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(spy).toHaveBeenCalledTimes(n);
  });
});
