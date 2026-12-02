// ADR-0212 E5/E10 (revisão final, achado 2): a Central e as participações só mostram cor da projeção gravada no
// modo atual da org; outro modo, ou o modo ainda não lido, falha fechado (⚪, sem "até quanto").
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { CorProjetada, ItemPromocao } from '@/lib/promocoes';

const modoOrg = vi.hoisted(() => ({ data: undefined as 'liquido' | 'preco_venda' | undefined }));
vi.mock('@/hooks/useConfiguracoes', () => ({ usePisoPlanilha: () => ({ data: modoOrg.data }) }));
vi.mock('@/hooks/useModulosHabilitados', () => ({ useModulosHabilitados: () => ({ data: ['promocoes'], isError: false }) }));
const cor: CorProjetada = {
  variation_id: 1, cor: 'Azul', sku: null, custo: 10, piso: 20, origem: 'nacional', comissao_pct: 10, comissao_fixa: 0, frete: 0,
  aliquota_pct: 8, liquido: 41, ate_quanto: 30, ate_quanto_motivo: null, semaforo: 'verde', motivo: null,
};
const linha = { ml_item_id: 'MLB1', status: 'candidate', projecao: [cor], pior_semaforo: 'verde' } as unknown as ItemPromocao;
vi.mock('@/lib/promocoes', async (orig) => ({
  ...(await orig<object>()),
  fetchItensPromocao: async () => [linha],
  fetchParticipacoes: async () => [{ ...linha, promocao_id: 'P1', status: 'started' }],
}));

const { useItensPromocao, useParticipacoes } = await import('../usePromocoes');

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe('itens da Central × modo da org', () => {
  it('mesmo modo: a linha como gravada', async () => {
    modoOrg.data = 'liquido';
    const { result } = renderHook(() => useItensPromocao('P1'), { wrapper });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data![0].pior_semaforo).toBe('verde');
  });

  it('outro modo ou modo não lido: ⚪ e sem "até quanto" (Central e participações)', async () => {
    for (const modo of ['preco_venda', undefined] as const) {
      modoOrg.data = modo;
      const itens = renderHook(() => useItensPromocao('P1'), { wrapper }).result;
      const parts = renderHook(() => useParticipacoes(), { wrapper }).result;
      await waitFor(() => expect(itens.current.data && parts.current.data).toBeTruthy());
      for (const it of [itens.current.data![0], parts.current.data![0]]) {
        expect(it.pior_semaforo).toBe('indisponivel');
        expect(it.projecao[0]).toMatchObject({ ate_quanto: null, liquido: null, semaforo: 'indisponivel' });
      }
    }
  });
});
