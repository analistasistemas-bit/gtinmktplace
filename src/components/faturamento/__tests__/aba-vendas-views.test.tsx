// ADR-0219 F5: aba Vendas com facetas, Exibição e views (prefixo `v`), montada pelo Faturamento de verdade.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Faturamento from '@/pages/Faturamento';
import type { Venda } from '@/lib/faturamento';
import type { ReportData } from '@/lib/export/tipos';
import { REGISTRO_VENDAS } from '@/lib/vendas-colunas';
import type { ViewSalva } from '@/lib/views';

const venda = (over: Partial<Venda>): Venda => ({
  id: 'x', order_id: 1, pack_id: null, status: 'paid', status_detail: null,
  date_closed: '2026-06-20T00:00:00Z', date_created: '2026-06-20T00:00:00Z',
  comprador_id: null, comprador_nick: null, comprador_nome: null, total_amount: 100, paid_amount: null,
  sale_fee_total: 0, frete_vendedor: null, liquido: 80, estorno: null, money_release_date: null,
  sacado_em: null, sacado_por: null,
  currency: 'BRL', shipping_id: null, shipping_status: 'delivered', shipping_substatus: null,
  shipping_logistic: null, tracking_number: null, is_publiai: false, tem_devolucao: false,
  uf: null, cidade: null, itens: [], atualizado_em: '2026-06-20T00:00:00Z', ...over,
});
const VENDAS: Venda[] = [
  venda({ id: 'a', order_id: 1, is_publiai: true, comprador_nome: 'Ana Lima', shipping_status: 'shipped' }),
  venda({ id: 'b', order_id: 2, is_publiai: false, comprador_nome: 'Bia Souza', tem_devolucao: true }),
  venda({ id: 'c', order_id: 3, is_publiai: true, comprador_nome: 'Caio Reis' }),
];

const estado = vi.hoisted(() => ({
  vendas: [] as Venda[],
  origens: [] as unknown[],
  views: {} as Record<string, ViewSalva[]>,
  relatorio: null as ReportData | null,
}));
vi.mock('@/hooks/useVendas', () => ({
  useVendas: (_j: unknown, origem: unknown) => (estado.origens.push(origem), { data: estado.vendas, isFetching: false, refetch: vi.fn() }),
}));
vi.mock('@/hooks/useCustos', () => ({ useCustos: () => ({ data: undefined }) }));
vi.mock('@/hooks/useFotosProduto', () => ({ useFotosProduto: () => ({ data: undefined }) }));
vi.mock('@/hooks/useCoresProduto', () => ({ useCoresProduto: () => ({ data: undefined }) }));
vi.mock('@/hooks/useAnuncioCanonico', () => ({ useAnuncioCanonico: () => ({ data: undefined }) }));
vi.mock('@/hooks/useConfiguracoes', () => ({ useAliquotas: () => ({ data: undefined, isError: false }) }));
vi.mock('@/components/faturamento/detalhe-pedido-itens', () => ({ DetalhePedidoItens: () => <div>detalhe do pedido</div> }));
vi.mock('@/components/faturamento/pilha-thumbs', () => ({ PilhaThumbs: () => <span>thumbs</span> }));
vi.mock('@/components/export/botao-exportar', () => ({
  BotaoExportar: ({ montarReport }: { montarReport: (c: unknown) => ReportData }) => (
    <button type="button" onClick={() => { estado.relatorio = montarReport({ formato: 'csv', expandido: false, incluirKpis: true }); }}>Exportar</button>
  ),
}));
const mut = () => ({ mutate: vi.fn(), isPending: false, mutateAsync: vi.fn() });
vi.mock('@/hooks/useViews', () => ({
  useViews: (tela: string) => ({ data: estado.views[tela] ?? [], isSuccess: true }),
  useMutacoesViews: () => ({ criar: mut(), atualizar: mut(), apagar: mut(), favoritar: mut() }),
  erroView: (e: unknown) => e,
}));
vi.mock('@/hooks/useCanaisHabilitados', () => ({ useCanaisHabilitados: () => ({ data: ['mercado_livre'] }) }));
vi.mock('@/hooks/usePerguntas', () => ({ usePerguntasNaoRespondidas: () => ({ count: 0, isError: false }) }));
vi.mock('@/hooks/usePosvenda', () => ({ usePosvendaBadge: () => 0 }));
vi.mock('@/hooks/useEnvios', () => ({ useEnviosBadge: () => 0 }));
vi.mock('@/components/faturamento/aba-vendas-sku', () => ({ AbaVendasSku: () => <div>aba sku</div> }));
vi.mock('@/components/faturamento/aba-perguntas', () => ({ AbaPerguntas: () => null }));
vi.mock('@/components/faturamento/aba-geografia', () => ({ AbaGeografia: () => null }));
vi.mock('@/components/faturamento/envios/aba-envios', () => ({ AbaEnvios: () => null }));
vi.mock('@/components/faturamento/posvenda/aba-posvenda', () => ({ AbaPosvenda: () => null, SUB_ABAS: ['reclamacoes'] }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(), info: vi.fn(), warning: vi.fn() } }));

function Url() {
  const l = useLocation();
  return <output data-testid="url">{l.search}</output>;
}
const url = () => new URLSearchParams(screen.getByTestId('url').textContent!.replace(/^\?/, ''));
const montar = (search = '') => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={[`/faturamento${search}`]}>
      <Url />
      <Routes><Route path="/faturamento" element={<Faturamento />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);
const tabela = () => within(screen.getByRole('table'));
const compradores = () => tabela().queryAllByRole('row').slice(1).map((r) => r.textContent ?? '');
const view = (id: string, q: string, extra: Partial<ViewSalva> = {}): ViewSalva => ({
  id, nome: id, favorita: false, config: { v: 1, q, exibicao: REGISTRO_VENDAS.padrao }, ...extra,
});

beforeEach(() => {
  estado.vendas = VENDAS;
  estado.origens = [];
  estado.views = {};
  estado.relatorio = null;
  sessionStorage.clear();
});

describe('Aba Vendas (ADR-0219 F5)', () => {
  it('busca sempre todas as origens; faceta Origem filtra no cliente e vai para `vorigem`', () => {
    montar();
    expect(new Set(estado.origens)).toEqual(new Set(['todos']));
    fireEvent.click(screen.getByRole('button', { name: /Filtrar por origem/ }));
    fireEvent.click(screen.getByRole('option', { name: /PubliAI/ }));
    expect(url().getAll('vorigem')).toEqual(['publiai']);
    expect(compradores().some((t) => t.includes('Bia'))).toBe(false);
    expect(compradores()).toHaveLength(2);
    expect(screen.getByText(/2 de 3 pedidos/)).toBeInTheDocument();
  });

  it('card de envio é atalho: clique filtra (é), o card mantém as outras contagens, clicar de novo limpa', () => {
    montar();
    fireEvent.click(screen.getByRole('button', { name: 'Entregue' }));
    expect(url().getAll('venvio')).toEqual(['entregue']);
    expect(compradores()).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Enviado' })).toHaveTextContent('1');
    fireEvent.click(screen.getByRole('button', { name: 'Entregue' }));
    expect(url().has('venvio')).toBe(false);
  });

  it('KPIs e export seguem o recorte final (origem + envio + busca)', () => {
    montar('?vorigem=publiai&vq=caio');
    expect(compradores()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Exportar' }));
    expect(estado.relatorio!.linhas).toHaveLength(1);
    expect(estado.relatorio!.filtros).toEqual(['Origem: PubliAI', 'Busca: caio']);
    expect(estado.relatorio!.kpis!.find((k) => k.label === 'Pedidos')!.valor).toBe('1');
  });

  it('Exibição: ocultar Origem tira a coluna, mantém o selo Devolução e o detalhe ocupa a linha toda', () => {
    montar();
    fireEvent.click(screen.getByRole('button', { name: /Exibição/ }));
    fireEvent.click(screen.getByRole('switch', { name: 'Mostrar coluna Origem' }));
    expect(tabela().queryByRole('columnheader', { name: /Origem/ })).toBeNull();
    expect(tabela().getByText('Devolução')).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(tabela().getByText(/Bia/));
    const celula = screen.getByText('detalhe do pedido').closest('td')!;
    expect(celula.getAttribute('colspan')).toBe(String(tabela().getAllByRole('columnheader').length));
  });

  it('views da aba usam `vview`: abrir mantém `view` da SKU, buscas e aba; Limpar mantém a view', () => {
    estado.views = { 'faturamento-vendas': [view('vv1', 'vorigem=fora')] };
    montar('?view=sku1&q=x&vq=bia&origem=importado');
    fireEvent.click(screen.getByRole('tab', { name: 'vv1' }));
    expect(url().get('vview')).toBe('vv1');
    expect(url().getAll('vorigem')).toEqual(['fora']);
    expect([url().get('view'), url().get('q'), url().get('vq'), url().get('origem')]).toEqual(['sku1', 'x', 'bia', 'importado']);
    fireEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(url().has('vorigem')).toBe(false);
    expect(url().has('vq')).toBe(false);
    expect(url().get('vview')).toBe('vv1');
    expect(url().get('view')).toBe('sku1');
  });

  it('favorita da aba abre sem estado próprio, mesmo com `view` da SKU na URL', () => {
    estado.views = { 'faturamento-vendas': [view('fav', 'vorigem=publiai', { favorita: true })] };
    montar('?view=sku1');
    expect(url().get('vview')).toBe('fav');
    expect(url().get('view')).toBe('sku1');
  });

  it('"Novo": faceta não marca nada; venda nova no refetch marca', () => {
    const { rerender } = montar();
    fireEvent.click(screen.getByRole('button', { name: /Filtrar por origem/ }));
    fireEvent.click(screen.getByRole('option', { name: /Fora/ }));
    fireEvent.click(screen.getByRole('option', { name: /Fora/ }));
    expect(screen.queryByText('Novo')).toBeNull();
    estado.vendas = [...VENDAS, venda({ id: 'd', order_id: 4, comprador_nome: 'Duda Melo' })];
    act(() => rerender(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/faturamento']}>
          <Url />
          <Routes><Route path="/faturamento" element={<Faturamento />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ));
    expect(screen.getAllByText('Novo')).toHaveLength(1);
  });

  it('trocar de período não marca os pedidos da nova janela como Novo', () => {
    montar();
    estado.vendas = [venda({ id: 'z', order_id: 99, comprador_nome: 'Zeca' })];
    fireEvent.click(screen.getByRole('button', { name: '7 dias' }));
    expect(screen.getByText(/Zeca/)).toBeInTheDocument();
    expect(screen.queryByText('Novo')).toBeNull();
  });
});
