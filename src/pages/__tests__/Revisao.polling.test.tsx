import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/components/theme-provider';

// Bug 2026-10-18: o cadastro de produto navega direto para a Revisão com a família ainda
// 'pendente'. Se o evento do realtime se perde, a tela congela no estado pré-IA — daí o polling.
// 17/12/2026 (ADR-0227): o polling é do status (leve); a lista completa (`familias + variacoes(*)`)
// recarrega no máx. a cada 20 s e uma vez no fim da IA.
type Opts = { refetchInterval?: (q: { state: { data: unknown } }) => number | false | undefined };
const loteOpts: { atual?: Opts } = {};
const { fetchFamilias, fetchStatusFamilias } = vi.hoisted(() => ({
  fetchFamilias: vi.fn(),
  fetchStatusFamilias: vi.fn(),
}));

vi.mock('@/hooks/useLoteRealtime', () => ({ useLoteRealtime: vi.fn() }));
vi.mock('@/hooks/useLotes', () => ({
  useLote: (_id: string, o?: Opts) => {
    loteOpts.atual = o;
    return { data: { id: 'lote-42', status: 'revisao' }, isLoading: false, error: null };
  },
}));
vi.mock('@/lib/queries', async (orig) => ({
  ...(await orig<typeof import('@/lib/queries')>()),
  fetchFamilias: (id: string) => fetchFamilias(id),
  fetchStatusFamilias: (id: string) => fetchStatusFamilias(id),
  fetchConexoes: async () => [],
  fetchKitsDosProdutos: async () => [],
}));
vi.mock('@/hooks/useCanaisHabilitados', () => ({
  useCanaisHabilitados: () => ({ data: ['mercado_livre'], isLoading: false }),
}));
vi.mock('@/hooks/useFamiliaMutations', () => ({
  useToggleDescontoLote: () => ({ mutate: vi.fn(), isPending: false }),
  useReprocessar: () => ({ mutate: vi.fn(), isPending: false }),
  useSetAtacadoLote: () => ({ mutate: vi.fn(), isPending: false }),
}));

import Revisao from '@/pages/Revisao';

const intervalo = (o: Opts | undefined, data: unknown) => o?.refetchInterval?.({ state: { data } });
const passar = async (ms: number) => {
  for (let t = 0; t < ms; t += 1_000) await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
};

describe('Revisao — polling de fallback do realtime', () => {
  afterEach(() => { vi.useRealTimers(); fetchFamilias.mockReset(); fetchStatusFamilias.mockReset(); });

  it('60 s de IA → no máx. 3 cargas da completa; fim da IA → 1 recarga e o polling para', async () => {
    vi.useFakeTimers();
    let prontas = 0;
    let fim = false;
    // Uma família fica pronta a cada leitura: a contagem por status muda em todo poll.
    fetchStatusFamilias.mockImplementation(async () => fim
      ? [{ status: 'pronto' }]
      : [...Array(++prontas)].map(() => ({ status: 'pronto' })).concat([{ status: 'pendente' }]));
    const tempos: number[] = [];
    fetchFamilias.mockImplementation(async () => { tempos.push(Date.now()); return []; });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/revisao/lote-42']}>
            <Routes>
              <Route path="/revisao/:loteId" element={<Revisao />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>
    );

    await passar(60_000);
    expect(fetchStatusFamilias.mock.calls.length).toBeGreaterThanOrEqual(14);
    expect(fetchFamilias.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(fetchFamilias.mock.calls.length).toBeLessThanOrEqual(4); // inicial + 1 a cada 20 s
    tempos.slice(1).forEach((t, i) => expect(t - tempos[i]).toBeGreaterThanOrEqual(20_000));
    const cargas = fetchFamilias.mock.calls.length;

    fim = true;
    await passar(5_000);
    expect(fetchFamilias).toHaveBeenCalledTimes(cargas + 1);
    const leituras = fetchStatusFamilias.mock.calls.length;
    await passar(30_000);
    expect(fetchStatusFamilias).toHaveBeenCalledTimes(leituras);
    expect(fetchFamilias).toHaveBeenCalledTimes(cargas + 1);

    expect(intervalo(loteOpts.atual, { status: 'processando' })).toBeGreaterThan(0);
    expect(intervalo(loteOpts.atual, { status: 'importando' })).toBeGreaterThan(0);
    expect(intervalo(loteOpts.atual, { status: 'revisao' })).toBeFalsy();
  });

  it("família em 'publicando' (kit reenviado / volta durante a publicação) → polla e recarrega 1 vez no fim", async () => {
    vi.useFakeTimers();
    let fim = false;
    fetchStatusFamilias.mockImplementation(async () => [{ status: fim ? 'publicado' : 'publicando' }]);
    fetchFamilias.mockResolvedValue([]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/revisao/lote-42']}>
            <Routes>
              <Route path="/revisao/:loteId" element={<Revisao />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>
    );
    await passar(30_000);
    expect(fetchStatusFamilias.mock.calls.length).toBeGreaterThanOrEqual(6);
    // Contagem parada: depois da carga inicial (e da correção da 1ª leitura — o mock da pesada vem vazio),
    // nenhuma recarga até o fim.
    const cargas = fetchFamilias.mock.calls.length;
    expect(cargas).toBeLessThanOrEqual(2);
    await passar(30_000);
    expect(fetchFamilias).toHaveBeenCalledTimes(cargas);
    fim = true;
    await passar(5_000);
    expect(fetchFamilias).toHaveBeenCalledTimes(cargas + 1);
  });
});
