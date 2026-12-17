import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const fetchStatusFamilias = vi.fn();
vi.mock('@/lib/queries', async (orig) => ({
  ...(await orig<typeof import('@/lib/queries')>()),
  fetchStatusFamilias: (id: string) => fetchStatusFamilias(id),
}));

import { QK } from '@/lib/queries';
import { useStatusFamilias } from '../useStatusFamilias';

// Um act por segundo: dentro de um act só, o React só renderiza no fim (o navegador renderiza a cada leitura).
const passar = async (ms: number) => {
  for (let t = 0; t < ms; t += 1_000) await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
};
// Teto: entre duas tentativas da pesada, no mínimo `min` ms.
const espacadas = (tempos: number[], min: number) =>
  tempos.slice(1).forEach((t, i) => expect(t - tempos[i]).toBeGreaterThanOrEqual(min));
const emIA = (s: { status: string }[]) => s.some((f) => f.status === 'pendente' || f.status === 'processando');

describe('useStatusFamilias — polling leve, pesada recarrega com idade mínima', () => {
  afterEach(() => { vi.useRealTimers(); fetchStatusFamilias.mockReset(); });

  it('60 s de IA com contagem mudando a cada poll → no máx. 3 cargas da pesada; fim do trânsito → +1', async () => {
    vi.useFakeTimers();
    let n = 0;
    let fim = false;
    // A cada leitura uma família a mais fica pronta: a contagem muda em todo poll.
    fetchStatusFamilias.mockImplementation(async () => fim
      ? [{ status: 'pronto' }, { status: 'pronto' }]
      : [...Array(++n)].map(() => ({ status: 'pronto' })).concat([{ status: 'pendente' }]));
    const tempos: number[] = [];
    const pesada = vi.fn(async () => { tempos.push(Date.now()); return []; });
    const qc = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    renderHook(() => {
      useQuery({ queryKey: QK.familias('lote-1'), queryFn: pesada });
      useStatusFamilias('lote-1', {
        emTransito: emIA, intervaloMs: 4_000, idadeMinMs: 20_000, pesadas: [QK.familias('lote-1')],
      });
    }, { wrapper });

    await passar(60_000);
    expect(n).toBeGreaterThanOrEqual(14);
    expect(pesada.mock.calls.length).toBeLessThanOrEqual(4); // inicial + 1 a cada 20 s
    espacadas(tempos, 20_000);
    const antes = pesada.mock.calls.length;

    fim = true;
    await passar(5_000); // próxima leitura (≤ 4 s) + a recarga
    expect(pesada).toHaveBeenCalledTimes(antes + 1);

    // Fora de trânsito o polling para.
    const leituras = fetchStatusFamilias.mock.calls.length;
    await passar(30_000);
    expect(fetchStatusFamilias).toHaveBeenCalledTimes(leituras);
    expect(pesada).toHaveBeenCalledTimes(antes + 1);
  });

  it('trânsito acaba com a pesada em voo → recarrega de novo depois (não aceita o resultado anterior)', async () => {
    vi.useFakeTimers();
    let fim = false;
    let leitura = 0;
    fetchStatusFamilias.mockImplementation(async () => fim
      ? [{ status: 'pronto' }, { status: 'pronto' }]
      : [{ status: ++leitura % 2 ? 'pronto' : 'erro' }, { status: 'pendente' }]);
    // Pesada lenta (5 s), como `familias + variacoes(*)` num lote grande.
    const pesada = vi.fn(() => new Promise((r) => setTimeout(() => r([]), 5_000)));
    const qc = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    renderHook(() => {
      useQuery({ queryKey: QK.familias('lote-1'), queryFn: pesada });
      useStatusFamilias('lote-1', {
        emTransito: emIA, intervaloMs: 4_000, idadeMinMs: 20_000, pesadas: [QK.familias('lote-1')],
      });
    }, { wrapper });

    // Carga inicial termina em 5 s; a de idade começa no 1º poll após 25 s (t=28) e vai até t=33.
    await passar(29_000);
    expect(pesada).toHaveBeenCalledTimes(2);
    fim = true; // próxima leitura (t=32) vê o fim com a carga de t=28 ainda em voo
    await passar(15_000);
    expect(pesada).toHaveBeenCalledTimes(3);
  });

  it('pesada FALHANDO com contagem mudando a cada 3 s por 60 s → no máx. 3 tentativas (teto pela tentativa)', async () => {
    vi.useFakeTimers();
    let n = 0;
    fetchStatusFamilias.mockImplementation(async () =>
      [...Array(++n)].map((): { status: string } => ({ status: 'pronto' })).concat([{ status: 'pendente' }]));
    const tempos: number[] = [];
    const pesada = vi.fn(async () => { tempos.push(Date.now()); throw new Error('statement timeout'); });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    renderHook(() => {
      useQuery({ queryKey: QK.familias('lote-1'), queryFn: pesada });
      useStatusFamilias('lote-1', {
        emTransito: emIA, intervaloMs: 3_000, idadeMinMs: 20_000, pesadas: [QK.familias('lote-1')],
      });
    }, { wrapper });
    await passar(60_000);
    expect(n).toBeGreaterThanOrEqual(18);
    expect(pesada.mock.calls.length).toBeLessThanOrEqual(4); // inicial + 1 a cada 20 s
    espacadas(tempos, 20_000);
  });

  it('recarga do fim falha → 1 nova tentativa ~5 s depois, e só uma', async () => {
    vi.useFakeTimers();
    let fim = false;
    fetchStatusFamilias.mockImplementation(async () => fim ? [{ status: 'pronto' }] : [{ status: 'pendente' }]);
    const pesada = vi.fn().mockResolvedValue([]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    renderHook(() => {
      useQuery({ queryKey: QK.familias('lote-1'), queryFn: pesada });
      useStatusFamilias('lote-1', {
        emTransito: emIA, intervaloMs: 4_000, idadeMinMs: 20_000, pesadas: [], soNoFim: [QK.familias('lote-1')],
      });
    }, { wrapper });
    await passar(2_000);
    expect(pesada).toHaveBeenCalledTimes(1);
    pesada.mockRejectedValue(new Error('statement timeout'));
    fim = true;
    await passar(4_000); // leitura vê o fim → recarga final (falha)
    expect(pesada).toHaveBeenCalledTimes(2);
    pesada.mockResolvedValue([]);
    await passar(6_000);
    expect(pesada).toHaveBeenCalledTimes(3);
    expect(qc.getQueryState(QK.familias('lote-1'))?.status).toBe('success');
    await passar(30_000);
    expect(pesada).toHaveBeenCalledTimes(3);
  });

  it('mudança aos 4 s com a pesada nova e contagem estável depois → exatamente 1 recarga, por volta dos 20 s', async () => {
    vi.useFakeTimers();
    let mudou = false;
    fetchStatusFamilias.mockImplementation(async () => mudou
      ? [{ status: 'pronto' }, { status: 'pendente' }]
      : [{ status: 'pendente' }, { status: 'pendente' }]);
    const pesada = vi.fn().mockResolvedValue([]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { unmount } = renderHook(() => {
      useQuery({ queryKey: QK.familias('lote-1'), queryFn: pesada });
      useStatusFamilias('lote-1', {
        emTransito: emIA, intervaloMs: 4_000, idadeMinMs: 20_000, pesadas: [QK.familias('lote-1')],
      });
    }, { wrapper });
    await passar(2_000);
    expect(pesada).toHaveBeenCalledTimes(1);
    mudou = true; // a leitura de t=4 s vê a mudança; a pesada tem ~4 s → pula e agenda
    await passar(16_000); // t=18 s
    expect(pesada).toHaveBeenCalledTimes(1);
    await passar(4_000); // t=22 s
    expect(pesada).toHaveBeenCalledTimes(2);
    await passar(40_000);
    expect(pesada).toHaveBeenCalledTimes(2);
    unmount();
  });

  it('desmontar com recarga agendada cancela o timer', async () => {
    vi.useFakeTimers();
    let mudou = false;
    fetchStatusFamilias.mockImplementation(async () => mudou
      ? [{ status: 'pronto' }, { status: 'pendente' }]
      : [{ status: 'pendente' }, { status: 'pendente' }]);
    const pesada = vi.fn().mockResolvedValue([]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { unmount } = renderHook(() => {
      useQuery({ queryKey: QK.familias('lote-1'), queryFn: pesada });
      useStatusFamilias('lote-1', {
        emTransito: emIA, intervaloMs: 4_000, idadeMinMs: 20_000, pesadas: [QK.familias('lote-1')],
      });
    }, { wrapper });
    await passar(2_000);
    mudou = true;
    await passar(4_000);
    unmount();
    const n = spy.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(spy).toHaveBeenCalledTimes(n);
  });

  it.each([
    ['diverge (pesada com pendente, 1ª leitura leve já pronto) → exatamente 1 recarga', 'pendente', 2],
    ['contagens iguais → 0 recargas', 'pronto', 1],
  ] as const)('1ª leitura leve comparada com a pesada em cache: %s', async (_n, naPesada, cargas) => {
    vi.useFakeTimers();
    // A leve chega depois da pesada: o trânsito acabou entre as duas.
    fetchStatusFamilias.mockImplementation(() => new Promise((r) => setTimeout(() => r([{ status: 'pronto' }]), 500)));
    const pesada = vi.fn().mockResolvedValueOnce([{ status: naPesada }]).mockResolvedValue([{ status: 'pronto' }]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    renderHook(() => {
      useQuery({ queryKey: QK.familias('lote-1'), queryFn: pesada });
      useStatusFamilias('lote-1', {
        emTransito: emIA, intervaloMs: 4_000, idadeMinMs: 20_000, pesadas: [QK.familias('lote-1')],
      });
    }, { wrapper });
    await passar(30_000);
    expect(pesada).toHaveBeenCalledTimes(cargas);
    expect(fetchStatusFamilias).toHaveBeenCalledTimes(1); // terminal: sem polling
  });
});
