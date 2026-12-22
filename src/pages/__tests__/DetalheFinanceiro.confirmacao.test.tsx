// O diálogo de confirmação de saque anuncia quantidade e valor de uma ação sobre dinheiro. Os ids
// enviados à RPC são congelados no clique e, desde a F3 do ADR-0219, o diálogo vale só para a lista que o
// operador viu: `useVendas` faz poll de 3min e refetch ao focar a aba (ADR-0081/0082); se o poll mudar um
// pedido do envio, o diálogo fecha sem enviar (antes, só o título ficava congelado).
import { render, screen } from '@testing-library/react';
import { registrarSaque } from '@/lib/faturamento';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import DetalheFinanceiro from '../DetalheFinanceiro';
import { useVendas } from '@/hooks/useVendas';
import { chavePendentes, useVendasPendentes } from '@/hooks/useVendasPendentes';
import { buildFinanceiroDetalheReport } from '@/lib/export/adapters';
import type { Venda, VendaItem } from '@/lib/faturamento';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/hooks/useVendas', async (orig) => ({
  ...(await orig<typeof import('@/hooks/useVendas')>()),
  useVendas: vi.fn(),
}));
vi.mock('@/hooks/useVendasPendentes', async (orig) => ({
  ...(await orig<typeof import('@/hooks/useVendasPendentes')>()),
  useVendasPendentes: vi.fn(() => ({ data: undefined, isFetching: false, isError: false, isSuccess: false, refetch: vi.fn() })),
}));
vi.mock('@/hooks/useViews', () => {
  const m = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  return {
    useViews: () => ({ data: [], isSuccess: true }),
    useMutacoesViews: () => ({ criar: m(), atualizar: m(), apagar: m(), favoritar: m() }),
  };
});
vi.mock('@/hooks/useDevolucoes', () => ({ useDevolucoes: () => ({ data: [], isLoading: false }) }));
vi.mock('@/hooks/useCustos', () => ({ useCustos: () => ({ data: undefined, isLoading: false }) }));
vi.mock('@/hooks/useFotosProduto', () => ({ useFotosProduto: () => ({ data: undefined, isLoading: false }) }));
vi.mock('@/hooks/useCoresProduto', () => ({ useCoresProduto: () => ({ data: undefined, isLoading: false }) }));
vi.mock('@/hooks/useNomesUsuarios', () => ({ useNomesUsuarios: () => ({ data: new Map() }) }));
vi.mock('@/hooks/useAnuncioCanonico', () => ({ useAnuncioCanonico: () => ({ data: undefined, isLoading: false }) }));
vi.mock('@/hooks/useConfiguracoes', () => ({ useAliquotas: () => ({ data: null, isLoading: false }) }));
vi.mock('@/lib/faturamento', async (orig) => ({
  ...(await orig<typeof import('@/lib/faturamento')>()),
  registrarSaque: vi.fn().mockResolvedValue(undefined),
  desfazerSaque: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/components/export/botao-exportar', () => ({
  BotaoExportar: ({ montarReport }: { montarReport: (c: { incluirKpis: boolean }) => unknown }) => (
    <button type="button" onClick={() => montarReport({ incluirKpis: true })}>Exportar</button>
  ),
}));
// Corta a cadeia jspdf/html2canvas do adapter de export: montar a página inteira só para
// abrir um diálogo não justifica ~20s de transform no worker.
vi.mock('@/lib/export/adapters', () => ({ buildFinanceiroDetalheReport: vi.fn() }));

function item(over: Partial<VendaItem> = {}): VendaItem {
  return {
    id: 'it1', ml_item_id: 'MLB1', variation_id: null, titulo: 'FITA', codigo: '001', cor: null,
    ean: '789', quantity: 1, unit_price: 10, sale_fee: 0, is_publiai: true, ...over,
  };
}

/** Venda liberada (money_release_date no passado, sem saque) — elegível a "Registrar saque". */
function venda(i: number, over: Partial<Venda> = {}): Venda {
  return {
    id: `v${i}`, order_id: i + 1, pack_id: null, status: 'paid', status_detail: null,
    date_closed: '2026-08-01T00:00:00Z', date_created: null, comprador_nick: `c${i}`,
    comprador_nome: null, comprador_id: i + 1, uf: null, cidade: null,
    total_amount: 100, paid_amount: 100, sale_fee_total: 10, frete_vendedor: null, liquido: 90,
    estorno: null, money_release_date: '2026-08-01T00:00:00Z', sacado_em: null, sacado_por: null,
    atualizado_em: '2026-08-01T00:00:00Z', currency: 'BRL', shipping_id: null,
    shipping_status: null, shipping_substatus: null, shipping_logistic: null,
    tracking_number: null, is_publiai: true, tem_devolucao: false,
    itens: [item({ id: `it${i}` })],
    ...over,
  } as unknown as Venda;
}

const vendasDe = (n: number) => Array.from({ length: n }, (_, i) => venda(i));

/** Mesmo universo, mas as `sacadas` primeiras já foram sacadas por outro operador. */
const vendasComSaque = (n: number, sacadas: number) =>
  Array.from({ length: n }, (_, i) =>
    venda(i, i < sacadas ? { sacado_em: '2026-08-02T00:00:00Z', sacado_por: 'outro' } : {}));

function mockVendas(vendas: Venda[]) {
  vi.mocked(useVendas).mockReturnValue({
    data: vendas, isLoading: false, isFetching: false, isError: false, isSuccess: true, error: null, refetch: vi.fn(),
  } as never);
}

const queryClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

function tela() {
  return (
    <MemoryRouter initialEntries={['/financeiro/detalhe?dias=30']}>
      <QueryClientProvider client={queryClient()}>
        <DetalheFinanceiro />
      </QueryClientProvider>
    </MemoryRouter>
  );
}

describe('DetalheFinanceiro — confirmação de saque em massa', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.mocked(useVendas).mockReset();
  });

  it('pedido do envio sacado por outro operador durante a confirmação: o diálogo fecha sem enviar', async () => {
    mockVendas(vendasDe(25));
    const user = userEvent.setup();
    const { rerender } = render(tela());

    await user.click(screen.getByLabelText('Selecionar todos os pedidos do filtro'));
    await user.click(screen.getByRole('button', { name: /Registrar saque/ }));

    expect(await screen.findByText(/Registrar saque de 25 pedidos\?/)).toBeInTheDocument();

    // Com o diálogo aberto, o poll de 3min traz 8 dos pedidos MARCADOS já sacados por outro
    // operador da org. O diálogo anunciava 25: não pode seguir valendo nem recalcular calado para 17.
    mockVendas(vendasComSaque(25, 8));
    rerender(tela());

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(/Registrar saque de 17 pedidos\?/)).not.toBeInTheDocument();
    expect(registrarSaque).not.toHaveBeenCalled();
  });
});

describe('DetalheFinanceiro — exportar', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.mocked(useVendas).mockReset();
    vi.mocked(buildFinanceiroDetalheReport).mockClear();
  });

  it('com pedidos marcados, exporta só os marcados (e os totais deles)', async () => {
    mockVendas(vendasDe(3));
    const user = userEvent.setup();
    render(tela());

    await user.click(screen.getAllByLabelText(/^Selecionar pedido /)[0]);
    await user.click(screen.getByRole('button', { name: 'Exportar' }));

    const args = vi.mocked(buildFinanceiroDetalheReport).mock.calls[0][0];
    expect(args.pedidos).toHaveLength(1);
    expect(args.totais.bruto).toBe(100);
  });

  it('sem seleção, exporta o filtro inteiro', async () => {
    mockVendas(vendasDe(3));
    const user = userEvent.setup();
    render(tela());

    await user.click(screen.getByRole('button', { name: 'Exportar' }));

    expect(vi.mocked(buildFinanceiroDetalheReport).mock.calls[0][0].pedidos).toHaveLength(3);
  });
});

describe('DetalheFinanceiro — fila pendente (?escopo=pendentes, ADR-0230)', () => {
  const ENVIO = { pack_id: 900, shipping_id: 77, frete_vendedor: 20, liquido: 70 };

  function abrir(vendas: Venda[], cache: Venda[] = vendas, estado = {}) {
    mockVendas([venda(99, { comprador_nick: 'do-periodo' })]);
    vi.mocked(useVendasPendentes).mockReturnValue({
      data: vendas, isFetching: false, isError: false, isSuccess: true, refetch: vi.fn(), ...estado,
    } as never);
    const qc = queryClient();
    qc.setQueryData(chavePendentes('todos', null), cache);
    return render(
      <MemoryRouter initialEntries={['/financeiro/detalhe?escopo=pendentes&lib=liberado']}>
        <QueryClientProvider client={qc}><DetalheFinanceiro /></QueryClientProvider>
      </MemoryRouter>,
    );
  }

  beforeEach(() => { sessionStorage.clear(); vi.mocked(registrarSaque).mockClear(); });

  it('lista a venda antiga com o frete rateado e envia só a pendente, sem a irmã já sacada', async () => {
    abrir([venda(1, ENVIO), venda(2, { ...ENVIO, sacado_em: '2026-08-02T00:00:00Z' })]);
    const user = userEvent.setup();
    expect(screen.queryByText(/do-periodo/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Desfazer saque/ })).toBeNull();
    await user.click(screen.getByLabelText('Selecionar todos os pedidos do filtro'));
    await user.click(screen.getByRole('button', { name: /Registrar saque/ }));
    expect(await screen.findByText(/Registrar saque de 1 pedido\?/)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveTextContent('R$ 80,00');
    await user.click(screen.getByRole('button', { name: /Confirmar registro/ }));
    expect(vi.mocked(registrarSaque).mock.calls[0][0]).toEqual(['v1']);
  });

  it('venda já sacada no cache à frente da tela: recusa sem enviar', async () => {
    abrir([venda(1)], [venda(1, { sacado_em: '2026-08-02T00:00:00Z' })]);
    const user = userEvent.setup();
    await user.click(screen.getByLabelText('Selecionar todos os pedidos do filtro'));
    await user.click(screen.getByRole('button', { name: /Registrar saque/ }));
    await user.click(await screen.findByRole('button', { name: /Confirmar registro/ }));
    expect(registrarSaque).not.toHaveBeenCalled();
  });

  it.each([['relendo', { isFetching: true }], ['releitura falhou', { isError: true }]])('%s: não deixa confirmar', async (_n, estado) => {
    abrir([venda(1)], undefined, estado);
    const user = userEvent.setup();
    await user.click(screen.getByLabelText('Selecionar todos os pedidos do filtro'));
    await user.click(screen.getByRole('button', { name: /Registrar saque/ }));
    expect(await screen.findByRole('button', { name: /Confirmar registro/ })).toBeDisabled();
  });
});
