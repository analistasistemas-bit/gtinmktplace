import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { QK_PEDIDOS_AGENTE, usePedidosAgente } from '../usePedidosAgente';

const agora = Date.now();
const linha = (estado: string, expiraEmMs: number) => ({
  id: `${estado}-${expiraEmMs}`, ml_item_id: 'MLB1', preco_pedido: 10, estado, motivo: null,
  criado_em: new Date(agora).toISOString(), expira_em: new Date(agora + expiraEmMs).toISOString(), conexao_nome: null,
});

vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: {
      invoke: vi.fn(async () => ({
        data: { pedidos: [linha('pendente', 3_600_000), linha('pendente', 7_200_000), linha('cancelado', 3_600_000), linha('pendente', -1000)] },
        error: null,
      })),
    },
  },
}));

describe('usePedidosAgente', () => {
  it('a lista da edge atualiza na hora a contagem do menu (pendentes não vencidos)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData([...QK_PEDIDOS_AGENTE, 'pendentes'], 3);
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => usePedidosAgente(true), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(qc.getQueryData([...QK_PEDIDOS_AGENTE, 'pendentes'])).toBe(2);
  });
});
