import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// ADR-0227: Progresso e Relatório só usam a completa (`familias + variacoes(*)`) com o trânsito encerrado
// (gate/redirect e zerados). Durante o trânsito recarrega só o resumo; a completa, uma vez no fim.
const { fetchFamilias, fetchFamiliasResumo, fetchStatusFamilias, lote, preview } = vi.hoisted(() => ({
  fetchFamilias: vi.fn(),
  fetchFamiliasResumo: vi.fn(),
  fetchStatusFamilias: vi.fn(),
  lote: { atual: {} as Record<string, unknown> },
  preview: vi.fn(),
}));
vi.mock('@/components/operacoes/preview-reajuste', () => ({
  PreviewReajuste: ({ pedido }: { pedido: unknown }) => { preview(pedido); return null; },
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

describe('Progresso — atalho do anúncio', () => {
  afterEach(() => { for (const f of [fetchFamilias, fetchFamiliasResumo, fetchStatusFamilias]) f.mockReset(); });

  it('família publicada com permalink vira link para o anúncio (lote de cores novas termina aqui)', async () => {
    lote.atual = { id: 'lote-1', numero: 83, status: 'concluido', totalFamilias: 2, anomalias: { codigos_duplicados: [], filhos_orfaos: [], familias_sem_filho: [] } };
    fetchStatusFamilias.mockResolvedValue([{ status: 'publicado' }, { status: 'erro' }]);
    fetchFamilias.mockResolvedValue([]);
    fetchFamiliasResumo.mockResolvedValue([
      { id: 'f1', codigoPai: '00445983', titulo: 'FITA', status: 'publicado', erroMensagem: null, mlPermalink: 'https://ml/MLB1', anuncios: [] },
      { id: 'f2', codigoPai: '00000002', titulo: 'OUTRA', status: 'erro', erroMensagem: 'x', mlPermalink: 'https://ml/MLB2', anuncios: [] },
    ]);
    montar('progresso', <Progresso />);
    const link = await screen.findByRole('link', { name: /00445983/ });
    expect(link).toHaveAttribute('href', 'https://ml/MLB1');
    expect(screen.queryByRole('link', { name: /00000002/ })).toBeNull();
  });
  // Lote concluído aberto pela lista cai no Relatório: o aviso precisa estar nas duas telas.
  it.each([['progresso', <Progresso />], ['relatorio', <Relatorio />]] as const)('%s: preço editado que o ML não tem → botão abre o preview do Alterar preço com Definir R$ no produto', async (rota, el) => {
    preview.mockClear();
    lote.atual = { id: 'lote-1', numero: 84, status: 'concluido', totalFamilias: 1, anomalias: { codigos_duplicados: [], filhos_orfaos: [], familias_sem_filho: [] } };
    fetchStatusFamilias.mockResolvedValue([{ status: 'publicado' }]);
    const resumo = { id: 'f1', codigoPai: '00448583', titulo: 'LINHA', status: 'publicado', erroMensagem: null, mlPermalink: 'https://ml/MLB1', anuncios: [] };
    const vari = { codigo: 'A', excluida_da_publicacao: false, preco_editado_pelo_operador: true, preco_publicacao: '32.90', preco_publicado_ml: '30.65' };
    fetchFamiliasResumo.mockResolvedValue([resumo]);
    // Linha do banco: a completa passa por familiaFromRow.
    fetchFamilias.mockResolvedValue([{ id: 'f1', codigo_pai: '00448583', titulo: 'LINHA', status: 'publicado',
      variacoes: [vari, { ...vari, codigo: 'B', preco_editado_pelo_operador: false }] }]);
    montar(rota, el);
    expect(await screen.findByText(/ainda não foi ao Mercado Livre \(lá está R\$\s30,65\)/)).toBeInTheDocument();
    act(() => { screen.getByRole('button', { name: /Aplicar R\$\s32,90 em todas as cores/ }).click(); });
    expect(preview).toHaveBeenCalledWith({ familias: ['f1'], ml_item_ids: [], ajuste: { tipo: 'definir', sentido: '+', valor: 32.9 } });
  });
});
