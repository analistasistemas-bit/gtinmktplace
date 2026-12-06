import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { queryClient as qc } from '@/lib/query-client';
import { useJanela } from '../useJanela';
import type { Periodo } from '@/lib/metricas';

const oculta = (v: boolean) => Object.defineProperty(document, 'hidden', { configurable: true, get: () => v });

beforeEach(() => {
  qc.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-06T10:00:00-03:00'));
  oculta(false);
});
afterEach(() => { vi.useRealTimers(); oculta(false); });

describe('useJanela — corte que anda com a tela aberta', () => {
  const hoje: Periodo = { tipo: 'hoje' };

  it('o fim anda a cada 60 s e o dia vira junto', () => {
    const { result } = renderHook(() => useJanela(hoje));
    const t0 = result.current.janela.ate;
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(Date.parse(result.current.janela.ate)).toBe(Date.parse(t0) + 60_000);
    act(() => { vi.setSystemTime(new Date('2026-12-07T00:01:00-03:00')); vi.advanceTimersByTime(60_000); });
    expect(result.current.janela.desde).toBe(new Date('2026-12-07T00:00:00-03:00').toISOString());
  });

  it('aba oculta não anda; ao voltar, acerta na hora', () => {
    const { result } = renderHook(() => useJanela(hoje));
    const t0 = result.current.janela.ate;
    oculta(true);
    act(() => { vi.advanceTimersByTime(180_000); });
    expect(result.current.janela.ate).toBe(t0);
    oculta(false);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(Date.parse(result.current.janela.ate)).toBe(Date.parse(t0) + 180_000);
  });

  it('avancar() acerta sem esperar o tick e marca as vendas como velhas (a chave nova do dia busca de novo)', () => {
    qc.setQueryData(['vendas', 'chave-do-dia-novo'], []);
    qc.setQueryData(['outra'], []);
    const { result } = renderHook(() => useJanela(hoje));
    const t0 = result.current.janela.ate;
    vi.setSystemTime(new Date('2026-12-06T10:00:30-03:00'));
    act(() => { result.current.avancar(); });
    expect(Date.parse(result.current.janela.ate)).toBe(Date.parse(t0) + 30_000);
    expect(qc.getQueryState(['vendas', 'chave-do-dia-novo'])!.isInvalidated).toBe(true);
    expect(qc.getQueryState(['outra'])!.isInvalidated).toBe(false);
  });

  it('range não depende do relógio: mesma referência entre ticks; `agora` continua andando', () => {
    const range: Periodo = { tipo: 'range', desde: '2026-12-01', ate: '2026-12-03' };
    const { result } = renderHook(() => useJanela(range));
    const j = result.current.janela;
    const a0 = result.current.agora;
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(result.current.janela).toBe(j);
    expect(result.current.agora).toBe(a0 + 60_000);
  });
});
