import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// ADR-0227: Progresso e Relatório só usam a completa (`familias + variacoes(*)`) com o trânsito encerrado
// (gate/redirect e zerados). Durante o trânsito recarrega só o resumo; a completa, uma vez no fim.
const { fetchFamilias, fetchFamiliasResumo, fetchStatusFamilias, lote } = vi.hoisted(() => ({
  fetchFamilias: vi.fn(),
  fetchFamiliasResumo: vi.fn(),
  fetchStatusFamilias: vi.fn(),
  lote: { atual: {} as Record<string, unknown> },
}));
vi.mock('@/hooks/useLoteRealtime', () => ({ useLoteRealtime: vi.fn() }));
vi.mock('@/hooks/useLotes', () => ({ useLote: () => ({ data: lote.atual }) }));
vi.mock('@/components/lotes/resumo-confirmacao-ml', () => ({ ResumoConfirmacaoMl: () => null }));
vi.mock('@/lib/queries', async (orig) => ({
  ...(await orig<typeof import('@/lib/queries')>()),
  fetchFamilias: (id: string) => fetchFamilias(id),
  fetchFamiliasResumo: (id: string) => fetchFamiliasResumo(id),
  fetchStatusFamilias: (id: string) => fetchStatusFamilias(id),
}));

import Progresso from '@/pages/Progresso';
import Relatorio from '@/pages/Relatorio';

const passar = async (ms: number) => {
  for (let t = 0; t < ms; t += 1_000) await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
};

function montar(rota: string, el: JSX.Element) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/${rota}/lote-1`]}>
        <Routes><Route path={`/${rota}/:loteId`} element={el} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe.each([
  ['Progresso', 'progresso', <Progresso />, 'revisao', 'pronto'],
  ['Relatório', 'relatorio', <Relatorio />, 'concluido', 'publicado'],
] as const)('%s — completa fora do trânsito', (_n, rota, el, loteStatus, final) => {
  afterEach(() => {
    vi.useRealTimers();
    for (const f of [fetchFamilias, fetchFamiliasResumo, fetchStatusFamilias]) f.mockReset();
  });

  it('60 s de trânsito com contagem mudando → 0 cargas da completa, resumo recarrega; fim → 1 carga', async () => {
    vi.useFakeTimers();
    lote.atual = { id: 'lote-1', numero: 7, status: loteStatus, totalFamilias: 40, anomalias: { codigos_duplicados: [], filhos_orfaos: [], familias_sem_filho: [] } };
    let n = 0;
    let fim = false;
    const emCurso = rota === 'progresso' ? 'pendente' : 'publicando';
    fetchStatusFamilias.mockImplementation(async () => fim
      ? [{ status: final }]
      : [...Array(++n)].map((): { status: string } => ({ status: final })).concat([{ status: emCurso }]));
    fetchFamilias.mockResolvedValue([]);
    fetchFamiliasResumo.mockResolvedValue([]);
    montar(rota, el);

    await passar(2_000);
    fetchFamilias.mockClear(); fetchFamiliasResumo.mockClear();
    await passar(60_000);
    expect(fetchFamilias).not.toHaveBeenCalled();
    expect(fetchFamiliasResumo.mock.calls.length).toBeGreaterThanOrEqual(1);

    fim = true;
    await passar(5_000);
    expect(fetchFamilias).toHaveBeenCalledTimes(1);
    await passar(30_000);
    expect(fetchFamilias).toHaveBeenCalledTimes(1);
  });
});

describe('Progresso — barra e contagem pelo status vivo', () => {
  afterEach(() => {
    vi.useRealTimers();
    for (const f of [fetchFamilias, fetchFamiliasResumo, fetchStatusFamilias]) f.mockReset();
  });

  it('contagem vem do status (leve), não do resumo', async () => {
    lote.atual = { id: 'lote-1', numero: 7, status: 'processando', totalFamilias: 4, anomalias: { codigos_duplicados: [], filhos_orfaos: [], familias_sem_filho: [] } };
    fetchStatusFamilias.mockResolvedValue([
      { status: 'pronto' }, { status: 'pronto' }, { status: 'erro' }, { status: 'pendente' },
    ]);
    fetchFamilias.mockResolvedValue([]);
    fetchFamiliasResumo.mockResolvedValue([]); // resumo velho: nada pronto
    montar('progresso', <Progresso />);
    expect(await screen.findByText(/2 de 4 prontas · 1 com erro/)).toBeInTheDocument();
    const barra = document.querySelector('[data-slot="progress-indicator"]') as HTMLElement;
    expect(barra.style.transform).toBe('translateX(-50%)');
  });
});
