// ADR-0219 F1: Vendas SKU com estado na URL, facetas, Exibição e views, montada pelo Faturamento de verdade.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Faturamento from '@/pages/Faturamento';
import SkuDossie from '@/pages/SkuDossie';
import { metricas, somarAcumuladores, type LinhaSku, type VendasSku } from '@/lib/vendas-sku';
import { REGISTRO_SKU } from '@/lib/vendas-sku-colunas';
import type { ViewSalva } from '@/lib/views';

function linha(codigo: string, familia: string, fornecedor: string | null): LinhaSku {
  const acc = somarAcumuladores([]);
  acc.bruto = 100; acc.unidades = 2; acc.pedidos = 2; acc.liquido = 80;
  acc.itensComCusto = 1; acc.unidadesComCusto = 2; acc.custo = 50; acc.liquidoComCusto = 80; acc.brutoComCusto = 100; acc.brutoCustoReal = 100;
  return { codigo, titulo: `Produto ${codigo}`, imagemPath: null, codigoPai: familia, nomeFamilia: familia,
    fornecedor, origem: 'nacional', ehKit: false, estoque: 1, primeiraVenda: null, acc, m: metricas(acc), pedidoChaves: ['1'] };
}
const kz = { bruto: 0, lucro: null, markup: null, margemSVenda: null, unidades: 0, skusComVenda: 0, skusVendaUnica: 0, concentracaoTop5: null, pctBrutoCustoReal: null, prejuizo: 0 };
const base: VendasSku = {
  linhas: [linha('A', 'Blusa', 'F1'), linha('B', 'Saia', 'F2')], linhasAnterior: [], kpis: kz, kpisAnterior: kz,
  tendencias: new Map(), coberturas: new Map(), alertas: new Map(), variacoes: [], insights: [], parados: 0,
  devolucoesNaoAtribuidas: 0, historicoDesde: null,
};
const estado = vi.hoisted(() => ({
  dados: null as unknown as VendasSku,
  views: [] as ViewSalva[],
  carregadas: true,
  criar: null as null | ((v: string) => void),
}));
const periodosVistos = vi.hoisted(() => new Set<unknown>());
vi.mock('@/hooks/useVendasSku', () => ({
  useVendasSku: (p: unknown) => (periodosVistos.add(p), { dados: estado.dados, baseFiscal: null, isLoading: false, isFetching: false, refetch: vi.fn() }),
}));
const mut = () => ({ mutate: vi.fn(), isPending: false, mutateAsync: vi.fn() });
const mutacoes = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock('@/hooks/useViews', () => ({
  useViews: () => ({ data: estado.views, isSuccess: estado.carregadas }),
  useMutacoesViews: () => mutacoes.atual,
  erroView: (e: unknown) => e,
}));
vi.mock('@/hooks/useCanaisHabilitados', () => ({ useCanaisHabilitados: () => ({ data: ['mercado_livre'] }) }));
vi.mock('@/hooks/usePerguntas', () => ({ usePerguntasNaoRespondidas: () => ({ count: 0, isError: false }) }));
vi.mock('@/hooks/usePosvenda', () => ({ usePosvendaBadge: () => 0 }));
vi.mock('@/hooks/useEnvios', () => ({ useEnviosBadge: () => 0 }));
vi.mock('@/components/faturamento/aba-vendas', () => ({ AbaVendas: () => <div>aba vendas</div> }));
vi.mock('@/components/faturamento/aba-perguntas', () => ({ AbaPerguntas: () => null }));
vi.mock('@/components/faturamento/aba-geografia', () => ({ AbaGeografia: () => null }));
vi.mock('@/components/faturamento/envios/aba-envios', () => ({ AbaEnvios: () => null }));
vi.mock('@/components/faturamento/posvenda/aba-posvenda', () => ({
  AbaPosvenda: ({ onSub }: { onSub: (s: string) => void }) => <button type="button" onClick={() => onSub('devolucoes')}>sub devoluções</button>,
  SUB_ABAS: ['reclamacoes', 'devolucoes'],
}));
vi.mock('@/hooks/useSkuDossie', () => ({
  useSkuDossie: () => ({ estado: 'nao_encontrado', dados: null, ads: null, refetch: vi.fn(), refetchTrafego: vi.fn(), refetchAds: vi.fn() }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let nav: ReturnType<typeof useNavigate>;
// Toda URL que a tela chegou a renderizar (prova que uma escrita indevida não passou nem por um instante).
let historico: string[] = [];
function Url() {
  const l = useLocation();
  nav = useNavigate();
  if (historico.at(-1) !== l.search) historico.push(l.search);
  return <output data-testid="url">{l.pathname}{l.search}</output>;
}
const url = () => new URLSearchParams(screen.getByTestId('url').textContent!.split('?')[1] ?? '');
const montar = (entrada: string | { pathname: string; search: string; state: unknown }) => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={[entrada]}>
      <Url />
      <Routes>
        <Route path="/faturamento" element={<Faturamento />} />
        <Route path="/faturamento/sku/:codigo" element={<SkuDossie />} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);
const view = (id: string, q: string, favorita = false): ViewSalva<string> => ({
  id, nome: id, favorita, config: { v: 1, q, exibicao: REGISTRO_SKU.padrao },
});
const abrirFaceta = (rotulo: RegExp) => fireEvent.click(screen.getByRole('button', { name: rotulo }));

beforeEach(() => {
  estado.dados = base;
  estado.views = [];
  estado.carregadas = true;
  historico = [];
  mutacoes.atual = { criar: mut(), atualizar: mut(), apagar: mut(), favoritar: mut() };
  sessionStorage.clear();
});

describe('Vendas SKU (ADR-0219 F1)', () => {
  it('faceta da URL fora do período aparece marcada com 0 e desmarca', () => {
    montar('/faturamento?aba=sku&familia=Vestido');
    expect(screen.getByText('Nenhum SKU com esses filtros.')).toBeInTheDocument();
    abrirFaceta(/^Família: Vestido/);
    const opcao = screen.getByRole('option', { name: /Vestido/ });
    expect(opcao).toHaveTextContent('0');
    fireEvent.click(opcao);
    expect(url().has('familia')).toBe(false);
    expect(url().get('aba')).toBe('sku');
  });

  it('base da ABC grava abc e ord juntos; Limpar mantém agrupar, ABC, ordem, view, período e aba', () => {
    estado.views = [view('v1', 'agrupar=1')];
    montar('/faturamento?aba=sku&dias=30&view=v1&agrupar=1&fornecedor=F1&q=blusa&semcusto=1');
    fireEvent.click(screen.getByRole('button', { name: 'faturamento' }));
    expect(url().get('abc')).toBe('bruto');
    expect(url().get('ord')).toBe('bruto');
    fireEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(url().toString()).toBe('aba=sku&dias=30&view=v1&agrupar=1&abc=bruto&ord=bruto');
  });

  it('mudar faceta com view aberta mantém a view e marca modificada; período mantém filtros', () => {
    estado.views = [view('v1', '')];
    montar('/faturamento?aba=sku&view=v1');
    expect(screen.queryByText('modificada')).toBeNull();
    abrirFaceta(/Filtrar por fornecedor/);
    fireEvent.click(screen.getByRole('option', { name: /F1/ }));
    expect(url().get('view')).toBe('v1');
    expect(url().getAll('fornecedor')).toEqual(['F1']);
    expect(screen.getByText('modificada')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '7 dias' }));
    expect(url().get('dias')).toBe('7');
    expect(url().getAll('fornecedor')).toEqual(['F1']);
  });

  it('mudar filtro não troca o período (janela relativa não recarrega os dados)', () => {
    montar('/faturamento?aba=sku&dias=90');
    periodosVistos.clear();
    abrirFaceta(/Filtrar por fornecedor/);
    fireEvent.click(screen.getByRole('option', { name: /F1/ }));
    fireEvent.change(screen.getByLabelText('Buscar SKU'), { target: { value: 'produto' } });
    expect(periodosVistos.size).toBe(1);
  });

  it('abrir view troca só o estado: q, período e aba ficam', () => {
    estado.views = [view('v1', 'origem=importado&ord=unidades')];
    montar('/faturamento?aba=sku&dias=30&q=x&fornecedor=F1');
    fireEvent.click(screen.getByRole('tab', { name: /v1/ }));
    expect(url().toString()).toBe('aba=sku&dias=30&q=x&origem=importado&ord=unidades&view=v1');
  });

  it('ocultar coluna tira cabeçalho e célula; colSpan acompanha; reordenar move cabeçalho e valor juntos', () => {
    sessionStorage.setItem('vendas-sku.exibicao', JSON.stringify({ ordem: [...REGISTRO_SKU.padrao.ordem.filter((c) => c !== 'unidades'), 'unidades'], ocultas: ['tendencia'] }));
    montar('/faturamento?aba=sku&familia=Vestido');
    const tabela = screen.getByRole('region', { name: 'Ranking de SKUs' });
    const cabecalhos = within(tabela).getAllByRole('columnheader');
    expect(cabecalhos).toHaveLength(10);
    expect(cabecalhos.at(-1)).toHaveTextContent('Unidades');
    expect(within(tabela).getByText('Nenhum SKU com esses filtros.').closest('td')).toHaveAttribute('colspan', '10');
    act(() => nav('/faturamento?aba=sku', { replace: true }));
    const linhaA = within(tabela).getAllByRole('row').find((r) => r.textContent?.includes('Produto A'))!;
    const celulas = within(linhaA).getAllByRole('cell');
    expect(celulas).toHaveLength(10);
    expect(celulas.at(-1)).toHaveTextContent('2'); // unidades no fim, junto do cabeçalho
    fireEvent.click(within(linhaA).getByRole('button', { name: /Ver a conta de/ }));
    const conta = screen.getByText('Comissão + frete').closest('td');
    expect(conta).toHaveAttribute('colspan', '9');
  });

  it('favorita abre na 1ª entrada na aba e não reabre ao ir a Vendas e voltar', () => {
    estado.views = [view('fav', 'origem=nacional', true)];
    montar('/faturamento?aba=sku');
    expect(url().get('view')).toBe('fav');
    act(() => nav('/faturamento?aba=sku', { replace: true })); // Padrão
    fireEvent.mouseDown(screen.getByRole('tab', { name: /^Vendas$/ }));
    expect(screen.getByText('aba vendas')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Vendas SKU/ }));
    expect(url().get('view')).toBeNull();
  });

  it('canal da sessão escrito na montagem não apaga a favorita (escritor único da página)', () => {
    sessionStorage.setItem('publiai:canal-ativo', 'mercado_livre');
    estado.views = [view('fav', 'origem=nacional', true)];
    montar('/faturamento?aba=sku');
    expect(url().get('canal')).toBe('mercado_livre');
    expect(url().get('view')).toBe('fav');
    expect(url().getAll('origem')).toEqual(['nacional']);
  });

  it('volta do dossiê na Padrão: trocar o período antes das views carregarem não abre a favorita', () => {
    estado.views = [view('fav', 'origem=nacional', true)];
    estado.carregadas = false;
    montar({ pathname: '/faturamento', search: '?aba=sku&dias=30', state: { voltou: true } });
    fireEvent.click(screen.getByRole('button', { name: '7 dias' })); // escrita da URL perde o state
    estado.carregadas = true;
    fireEvent.click(screen.getByRole('button', { name: '30 dias' })); // re-render com as views carregadas
    expect(url().get('view')).toBeNull();
    expect(url().get('dias')).toBe('30');
  });

  it('sem a marca da volta, a mesma entrada abre a favorita (controle do teste acima)', () => {
    estado.views = [view('fav', 'origem=nacional', true)];
    estado.carregadas = false;
    montar('/faturamento?aba=sku&dias=30');
    fireEvent.click(screen.getByRole('button', { name: '7 dias' }));
    estado.carregadas = true;
    fireEvent.click(screen.getByRole('button', { name: '30 dias' }));
    expect(url().get('view')).toBe('fav');
  });

  it('ida e volta real pelo dossiê: a favorita não reabre por cima da Padrão', () => {
    estado.views = [view('fav', 'origem=nacional', true)];
    montar('/faturamento?aba=sku');
    expect(url().get('view')).toBe('fav');
    act(() => nav('/faturamento?aba=sku&dias=90', { replace: true })); // Padrão
    fireEvent.click(screen.getAllByTestId('sku-titulo')[0].closest('a')!);
    expect(screen.getByTestId('url').textContent).toMatch(/^\/faturamento\/sku\//);
    fireEvent.click(screen.getAllByRole('link', { name: 'Voltar para Vendas por SKU' })[0]);
    expect(url().get('aba')).toBe('sku');
    expect(url().get('dias')).toBe('90');
    expect(url().get('view')).toBeNull();
  });

  it('busca: apagar e redigitar antes do render e clicar Limpar esvazia o campo', () => {
    montar('/faturamento?aba=sku&q=produto');
    const campo = screen.getByLabelText('Buscar SKU') as HTMLInputElement;
    act(() => {
      fireEvent.change(campo, { target: { value: '' } });
      fireEvent.change(campo, { target: { value: 'produto' } });
      fireEvent.click(screen.getByRole('button', { name: /^Limpar$/ }));
    });
    expect(url().has('q')).toBe(false);
    expect(campo.value).toBe('');
  });

  it('setSub logo depois de trocar o canal: as duas escritas ficam', () => {
    montar('/faturamento?aba=posvenda');
    act(() => {
      fireEvent.mouseDown(screen.getByRole('tab', { name: /Mercado Livre/ }));
      fireEvent.click(screen.getByRole('button', { name: 'sub devoluções' }));
    });
    expect(url().get('canal')).toBe('mercado_livre');
    expect(url().get('sub')).toBe('devolucoes');
  });

  it('setSub preserva os parâmetros que a aba SKU escreveu', () => {
    montar('/faturamento?aba=sku&fornecedor=F1');
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Pós-venda/ }));
    fireEvent.click(screen.getByRole('button', { name: 'sub devoluções' }));
    expect(url().get('aba')).toBe('posvenda');
    expect(url().get('sub')).toBe('devolucoes');
    expect(url().getAll('fornecedor')).toEqual(['F1']);
  });

  it('link do dossiê leva filtros, busca, view e aba em state.de', () => {
    estado.views = [view('x', 'fornecedor=F1')];
    let estadoDe: unknown;
    function Dossie() { estadoDe = (useLocation().state as { de?: unknown } | null)?.de; return null; }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/faturamento?aba=sku&fornecedor=F1&q=produto&view=x']}>
          <Routes>
            <Route path="/faturamento" element={<Faturamento />} />
            <Route path="/faturamento/sku/:codigo" element={<Dossie />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getAllByTestId('sku-titulo')[0].closest('a')!);
    expect(estadoDe).toBe('/faturamento?aba=sku&fornecedor=F1&q=produto&view=x');
  });

  it('salvar como pendente e trocar para Vendas antes da conclusão: fica em Vendas, sem view', async () => {
    let concluir!: (id: string) => void;
    (mutacoes.atual as { criar: { mutateAsync: unknown } }).criar.mutateAsync = vi.fn(() => new Promise<string>((r) => { concluir = r; }));
    montar('/faturamento?aba=sku&fornecedor=F1');
    fireEvent.click(screen.getByRole('button', { name: 'Nova view com o estado atual' }));
    fireEvent.change(screen.getByLabelText('Nome da view'), { target: { value: 'Minha' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Salvar' }));
    // Troca de aba e conclusão no mesmo ciclo, antes do próximo render (a aba SKU ainda está montada):
    // quem barra é o podeEscrever lendo a URL viva compartilhada, não o desmonte.
    await act(async () => {
      fireEvent.mouseDown(screen.getByRole('tab', { name: /^Vendas$/, hidden: true }));
      concluir('nova');
      await Promise.resolve();
    });
    expect(url().has('view')).toBe(false);
    expect(historico.some((s) => s.includes('view=') || s.includes('aba=sku&fornecedor=F1&view'))).toBe(false);
    expect(historico.at(-1)).toBe('?fornecedor=F1');
    expect(url().has('aba')).toBe(false);
    expect(screen.getByText('aba vendas')).toBeInTheDocument();
  });

  it('salvar como concluído antes de trocar de aba: setAba mantém a view gravada', async () => {
    // Como o useViews real: o id só volta depois do refetch, com a view nova na lista.
    (mutacoes.atual as { criar: { mutateAsync: unknown } }).criar.mutateAsync = vi.fn(async () => {
      estado.views = [...estado.views, view('nova', 'fornecedor=F1')];
      return 'nova';
    });
    montar('/faturamento?aba=sku&fornecedor=F1');
    fireEvent.click(screen.getByRole('button', { name: 'Nova view com o estado atual' }));
    fireEvent.change(screen.getByLabelText('Nome da view'), { target: { value: 'Minha' } });
    await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Salvar' })); });
    expect((mutacoes.atual as { criar: { mutateAsync: ReturnType<typeof vi.fn> } }).criar.mutateAsync).toHaveBeenCalled();
    expect(url().get('view')).toBe('nova');
    fireEvent.mouseDown(screen.getByRole('tab', { name: /^Vendas$/ }));
    expect(url().get('view')).toBe('nova');
    expect(url().getAll('fornecedor')).toEqual(['F1']);
  });

  it('período sem vendas: faceta salva continua visível e desmarca; Ir para Vendas troca a aba', () => {
    estado.dados = { ...base, linhas: [] };
    montar('/faturamento?aba=sku&dias=90&fornecedor=F9');
    abrirFaceta(/^Fornecedor: F9/);
    fireEvent.click(screen.getByRole('option', { name: /F9/ }));
    expect(url().has('fornecedor')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Ir para Vendas' }));
    expect(url().has('aba')).toBe(false);
    expect(screen.getByText('aba vendas')).toBeInTheDocument();
  });
});
