// ADR-0212, rodada 2 (R3): a Central mostra a projeção como gravada; o modo da org (aqui ainda não lido) não filtra
// nada no front — a régua de cada cor é o `modo_piso` gravado nela, e quem corrige a troca de modo é o back.
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { CorProjetada, ItemPromocao } from '@/lib/promocoes';

vi.mock('@/hooks/useConfiguracoes', () => ({ usePisoPlanilha: () => ({ data: undefined, isPending: true }) }));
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

describe('itens da Central com o modo da org ainda não lido', () => {
  it('org em líquido: itens e participações saem como gravados (cor, líquido e "até quanto")', async () => {
    const itens = renderHook(() => useItensPromocao('P1'), { wrapper }).result;
    const parts = renderHook(() => useParticipacoes(), { wrapper }).result;
    await waitFor(() => expect(itens.current.data && parts.current.data).toBeTruthy());
    for (const it of [itens.current.data![0], parts.current.data![0]]) {
      expect(it.pior_semaforo).toBe('verde');
      expect(it.projecao[0]).toMatchObject({ ate_quanto: 30, liquido: 41, semaforo: 'verde' });
    }
  });
});
