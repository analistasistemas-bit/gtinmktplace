import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePromocoesPorProduto } from '../usePromocoesPorProduto';
import { usePaisPorItem, usePromocoes } from '@/hooks/usePromocoes';
import { fetchAnunciosNoAr, fetchConvites, fetchParticipacoes } from '@/lib/promocoes';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/hooks/usePromocoes', () => ({ usePromocoes: vi.fn(), usePaisPorItem: vi.fn() }));
vi.mock('@/lib/promocoes', async () => ({ ...(await vi.importActual<typeof import('@/lib/promocoes')>('@/lib/promocoes')), fetchConvites: vi.fn(), fetchParticipacoes: vi.fn(), fetchAnunciosNoAr: vi.fn() }));

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const q = (data: unknown, extra = {}) => ({ data, isLoading: false, isError: false, refetch: vi.fn(), ...extra }) as never;
const promo = (o = {}) => ({ promocao_id: 'C1', tipo: 'DEAL', status: 'started', fim: null, erro: null, itens_sincronizados_em: '2026-12-28T10:00:00Z', ...o });
const convite = { promocao_id: 'C1', ml_item_id: 'MLB1', status: 'candidate', preco_avaliado: 30, titulo: 'Fita', projecao: [], pior_semaforo: 'verde' };

describe('usePromocoesPorProduto', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.mocked(usePromocoes).mockReturnValue(q([promo(), promo({ promocao_id: 'F', status: 'finished' }), promo({ promocao_id: 'N', itens_sincronizados_em: null })]));
    vi.mocked(usePaisPorItem).mockReturnValue(q(new Map()));
    vi.mocked(fetchParticipacoes).mockResolvedValue([]);
    vi.mocked(fetchAnunciosNoAr).mockResolvedValue(new Map());
    vi.mocked(fetchConvites).mockResolvedValue([convite] as never);
  });

  it('lê convites só das campanhas vivas e conta as leituras incompletas', async () => {
    const { result } = renderHook(() => usePromocoesPorProduto(true), { wrapper });
    await waitFor(() => expect(result.current.linhas).toHaveLength(1));
    expect(fetchConvites).toHaveBeenCalledWith(['C1', 'N']);
    expect(result.current.leiturasIncompletas).toBe(1);
  });

  it('desligado não lê nada', async () => {
    const { result } = renderHook(() => usePromocoesPorProduto(false), { wrapper });
    expect(usePaisPorItem).toHaveBeenCalledWith(false);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchParticipacoes).not.toHaveBeenCalled();
    expect(result.current.linhas).toBeUndefined();
  });

  it('sync novo relê participações e convites', async () => {
    const { result, rerender } = renderHook(() => usePromocoesPorProduto(true), { wrapper });
    await waitFor(() => expect(result.current.linhas).toBeDefined());
    vi.mocked(usePromocoes).mockReturnValue(q([promo({ itens_sincronizados_em: '2026-12-29T10:00:00Z' })]));
    rerender();
    await waitFor(() => expect(fetchParticipacoes).toHaveBeenCalledTimes(2));
    expect(fetchConvites).toHaveBeenCalledTimes(2);
  });

  it('campanhas da mesma rodada (mesma marca) que terminam uma depois da outra releem a cada conclusão', async () => {
    const nova = '2026-12-29T10:00:00Z';
    vi.mocked(usePromocoes).mockReturnValue(q([promo({ itens_sincronizados_em: nova }), promo({ promocao_id: 'C2' })]));
    const { result, rerender } = renderHook(() => usePromocoesPorProduto(true), { wrapper });
    await waitFor(() => expect(result.current.linhas).toBeDefined());
    vi.mocked(usePromocoes).mockReturnValue(q([promo({ itens_sincronizados_em: nova }), promo({ promocao_id: 'C2', itens_sincronizados_em: nova })]));
    rerender();
    await waitFor(() => expect(fetchConvites).toHaveBeenCalledTimes(2));
  });

  it('falha nos convites é erro, não lista vazia', async () => {
    vi.mocked(fetchConvites).mockRejectedValue(new Error('rede'));
    const { result } = renderHook(() => usePromocoesPorProduto(true), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.linhas).toBeUndefined();
  });

  it('convite de anúncio inativo chega marcado', async () => {
    vi.mocked(fetchAnunciosNoAr).mockResolvedValue(new Map([['MLB1', false]]));
    const { result } = renderHook(() => usePromocoesPorProduto(true), { wrapper });
    await waitFor(() => expect(result.current.linhas?.[0].inativo).toBe(true));
  });

  it('falha no mapa de produtos segue por anúncio, com aviso', async () => {
    vi.mocked(usePaisPorItem).mockReturnValue(q(undefined, { isError: true }));
    const { result } = renderHook(() => usePromocoesPorProduto(true), { wrapper });
    await waitFor(() => expect(result.current.linhas).toHaveLength(1));
    expect(result.current.semMapa).toBe(true);
    expect(result.current.isError).toBe(false);
  });
});
