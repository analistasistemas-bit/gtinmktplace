// ADR-0219 F3: Financeiro › Detalhe do líquido — Liberação facetada na URL, Exibição, views e saque só do alvo.
// Plano: docs/superpowers/plans/2026-12-06-telas-views-f3-financeiro-detalhe.md.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import DetalheFinanceiro from '../DetalheFinanceiro';
import { chaveVendas, useVendas } from '@/hooks/useVendas';
import { buildFinanceiroDetalheReport } from '@/lib/export/adapters';
import { registrarSaque, desfazerSaque, type Venda } from '@/lib/faturamento';
import { periodoFromParams, resolverJanela } from '@/lib/metricas';
import { CHAVE_EXIBICAO_FIN } from '@/lib/financeiro-detalhe-colunas';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/hooks/useVendas', async (orig) => ({
  ...(await orig<typeof import('@/hooks/useVendas')>()),
  useVendas: vi.fn(),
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
  registrarSaque: vi.fn(),
  desfazerSaque: vi.fn(),
}));
vi.mock('@/components/export/botao-exportar', () => ({
  BotaoExportar: ({ montarReport, disabled }: { montarReport: (c: { incluirKpis: boolean }) => unknown; disabled?: boolean }) => (
    <button type="button" disabled={disabled} onClick={() => montarReport({ incluirKpis: true })}>Exportar</button>
  ),
}));
vi.mock('@/lib/export/adapters', () => ({ buildFinanceiroDetalheReport: vi.fn() }));

const PERIODO = 'de=2026-08-01&ate=2026-08-31';
const LIBERADA = '2026-08-02T00:00:00Z';
const FUTURA = '2099-01-01T00:00:00Z';
const venda = (id: string, order: number, comprador: string, over: Partial<Venda> = {}): Venda => ({
  id, order_id: order, pack_id: null, status: 'paid', status_detail: null,
  date_closed: '2026-08-10T12:00:00Z', date_created: null, comprador_id: order, comprador_nick: null,
  comprador_nome: comprador, total_amount: 100, paid_amount: 100, sale_fee_total: 10, frete_vendedor: null,
  liquido: 90, estorno: null, money_release_date: LIBERADA, sacado_em: null, sacado_por: null,
  atualizado_em: '2026-08-10T12:00:00Z', currency: 'BRL', shipping_id: null, shipping_status: null,
  shipping_substatus: null, shipping_logistic: null, tracking_number: null, is_publiai: true, tem_devolucao: false,
  uf: null, cidade: null, itens: [], ...over,
});
const A = venda('vA', 1, 'Ana Lima');
const B = venda('vB', 2, 'Bruno Reis');
const C = venda('vC', 3, 'Carla Souza', { sacado_em: '2026-08-03T00:00:00Z' });
const D = venda('vD', 4, 'Davi Melo', { money_release_date: FUTURA });

let dados: Venda[];
let local: ReturnType<typeof useLocation>;
let navegar: ReturnType<typeof useNavigate>;
function Espia() { local = useLocation(); navegar = useNavigate(); return null; }
const params = () => new URLSearchParams(local.search);

function mockVendas() {
  vi.mocked(useVendas).mockImplementation(() => ({
    data: dados, isLoading: false, isFetching: false, isError: false, isSuccess: true, error: null, refetch: vi.fn(),
    dataUpdatedAt: 1,
  }) as never);
}

/** Cache do React Query na chave real do `useVendas` (a confirmação confere o cache à frente do render). */
function semear(qc: QueryClient, vs: Venda[], busca = PERIODO) {
  const sp = new URLSearchParams(busca);
  const janela = resolverJanela(periodoFromParams((k) => sp.get(k)));
  qc.setQueryData(chaveVendas(janela, 'todos', 'todos', null), vs);
}

function montar(entrada = `/financeiro/detalhe?${PERIODO}`, entradas?: string[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  semear(qc, dados);
  const arvore = () => (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={entradas ?? [entrada]} initialIndex={entradas ? entradas.length - 1 : 0}>
        <Routes><Route path="/financeiro/detalhe" element={<DetalheFinanceiro />} /></Routes>
        <Espia />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const r = render(arvore());
  /** Re-renderiza a MESMA árvore (o poll trouxe dado novo para o hook mockado). */
  const re = () => r.rerender(arvore());
  return { qc, re };
}

const marcar = (chave: string) => fireEvent.click(screen.getByRole('checkbox', { name: `Selecionar pedido ${chave}` }));
const marcado = (chave: string) => screen.getByRole('checkbox', { name: `Selecionar pedido ${chave}` }).getAttribute('data-state') === 'checked';
const faceta = (opcao: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name: 'Filtrar por liberação' }));
  fireEvent.click(screen.getByRole('option', { name: opcao }));
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
};
const buscar = (q: string) => fireEvent.change(screen.getByLabelText('Buscar pedido'), { target: { value: q } });
const dialogo = () => screen.getByRole('dialog');
const abrirRegistrar = () => fireEvent.click(screen.getByRole('button', { name: /^Registrar saque/ }));
const abrirDesfazer = () => fireEvent.click(screen.getByRole('button', { name: /^Desfazer saque/ }));
/** Clica e espera o microtask do `useMutation.mutate` (a RPC é chamada depois do clique). */
const confirmar = async () => {
  fireEvent.click(within(dialogo()).getByRole('button', { name: /^Confirmar/ }));
  await act(async () => { await Promise.resolve(); });
};

beforeEach(() => {
  sessionStorage.clear();
  dados = [A, B, C, D];
  vi.mocked(useVendas).mockClear();
  mockVendas();
  vi.mocked(registrarSaque).mockReset().mockResolvedValue(1);
  vi.mocked(desfazerSaque).mockReset().mockResolvedValue(1);
  vi.mocked(toast.error).mockClear();
  vi.mocked(buildFinanceiroDetalheReport).mockClear();
});
afterEach(() => vi.useRealTimers());

describe('Detalhe do líquido — filtros na URL (F3)', () => {
  it('faceta Liberação grava `lib` na URL e filtra; Limpar volta tudo', () => {
    montar();
    faceta(/^Sacado/);
    expect(params().getAll('lib')).toEqual(['sacado']);
    expect(screen.queryByText('Ana Lima')).toBeNull();
    expect(screen.getByText('Carla Souza')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(params().has('lib')).toBe(false);
    expect(screen.getByText('Ana Lima')).toBeInTheDocument();
  });

  it('URL inicial aplica a faceta e a busca; o período fica', () => {
    montar(`/financeiro/detalhe?${PERIODO}&lib=liberado&q=bruno`);
    expect(screen.getByText('Bruno Reis')).toBeInTheDocument();
    expect(screen.queryByText('Ana Lima')).toBeNull();
    expect(screen.queryByText('Carla Souza')).toBeNull();
    buscar('');
    expect(params().get('de')).toBe('2026-08-01');
    expect(screen.getByText('Ana Lima')).toBeInTheDocument();
  });

  it('Exibição oculta coluna no cabeçalho, na célula e no rodapé (colSpan acompanha)', () => {
    sessionStorage.setItem(CHAVE_EXIBICAO_FIN, JSON.stringify({ ordem: ['produtos', 'unidades', 'bruto', 'retido', 'liquido', 'markup'], ocultas: ['bruto', 'produtos'] }));
    montar();
    expect(screen.queryByRole('button', { name: 'Ordenar por Bruto' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Ordenar por Líquido' })).toBeInTheDocument();
    const total = screen.getByText('Total').closest('tr')!;
    // fixas (seleção, Data, Comprador, Liberação) → "Total" ocupa 4; depois Un. (vazia), Retido, Líquido, Markup
    expect(screen.getByText('Total').getAttribute('colspan')).toBe('4');
    expect(total.querySelectorAll('td')).toHaveLength(5);
  });

  it('período estável: mudar faceta e busca não troca a janela do useVendas (preset em dias)', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
    montar('/financeiro/detalhe?dias=30');
    vi.setSystemTime(new Date('2026-12-06T12:00:05Z'));
    faceta(/^Liberado/);
    vi.setSystemTime(new Date('2026-12-06T12:00:09Z'));
    buscar('ana');
    const janelas = vi.mocked(useVendas).mock.calls.map((c) => JSON.stringify(c[0]));
    expect(janelas.length).toBeGreaterThan(2);
    expect(new Set(janelas).size).toBe(1);
  });

  it('export leva o rótulo da faceta e da busca', () => {
    montar(`/financeiro/detalhe?${PERIODO}&lib=liberado&lib=sacado&q=a`);
    fireEvent.click(screen.getByRole('button', { name: 'Exportar' }));
    const args = vi.mocked(buildFinanceiroDetalheReport).mock.calls[0][0];
    expect(args.filtros).toEqual(['Liberação: Liberado, Sacado', 'Busca: a']);
  });
});

describe('Detalhe do líquido — saque só do alvo (F3, crítico)', () => {
  it('marcada escondida pelo filtro: aviso, listada desmarcada e fora do envio', async () => {
    montar();
    marcar('1');
    marcar('2');
    buscar('ana');
    expect(screen.getByText(/1 fora do filtro/)).toBeInTheDocument();
    abrirRegistrar();
    const dlg = dialogo();
    expect(within(dlg).getByText(/Registrar saque de 1 pedido/)).toBeInTheDocument();
    expect(within(dlg).getByRole('checkbox', { name: /Incluir pedido 2/ })).not.toBeChecked();
    await confirmar();
    expect(registrarSaque).toHaveBeenCalledTimes(1);
    expect(registrarSaque).toHaveBeenCalledWith(['vA']);
  });

  it('incluir a escondida uma a uma manda as duas', async () => {
    montar();
    marcar('1');
    marcar('2');
    buscar('ana');
    abrirRegistrar();
    fireEvent.click(within(dialogo()).getByRole('checkbox', { name: /Incluir pedido 2/ }));
    expect(within(dialogo()).getByText(/Registrar saque de 2 pedidos/)).toBeInTheDocument();
    await confirmar();
    expect(registrarSaque).toHaveBeenCalledWith(['vA', 'vB']);
  });

  it('pack misto manda só a venda faturável; pack parcialmente sacado manda a pendente e avisa', async () => {
    dados = [
      venda('p1', 5, 'Paula Pack', { pack_id: 50 }),
      venda('p2', 6, 'Paula Pack', { pack_id: 50, status: 'cancelled' }),
      venda('q1', 7, 'Quim Pack', { pack_id: 70, sacado_em: '2026-08-03T00:00:00Z' }),
      venda('q2', 8, 'Quim Pack', { pack_id: 70 }),
    ];
    montar();
    marcar('50');
    marcar('70');
    abrirRegistrar();
    expect(within(dialogo()).getByText(/1 pack\(s\) parcial/)).toBeInTheDocument();
    // Quais vendas vão: o número de cada uma aparece no item do pack.
    expect(within(dialogo()).getByText(/#70/).closest('li')!.textContent).toMatch(/vendas 8(?![,\d])/);
    expect(within(dialogo()).getByText(/#50/).closest('li')!.textContent).toMatch(/vendas 5(?![,\d])/);
    await confirmar();
    expect(registrarSaque).toHaveBeenCalledWith(['p1', 'q2']);
  });

  it('desfazer só manda sacadas; a liberada marcada conta como ignorada', async () => {
    montar();
    marcar('1');
    marcar('3');
    abrirDesfazer();
    expect(within(dialogo()).getByText(/1 ignorado/)).toBeInTheDocument();
    await confirmar();
    expect(desfazerSaque).toHaveBeenCalledWith(['vC']);
    expect(registrarSaque).not.toHaveBeenCalled();
  });

  it('Selecionar todos com 2ª página: o diálogo lista o alvo inteiro', async () => {
    dados = Array.from({ length: 55 }, (_, i) => venda(`v${i}`, 100 + i, `Cliente ${i}`));
    montar();
    fireEvent.click(screen.getByLabelText('Selecionar todos os pedidos do filtro'));
    abrirRegistrar();
    expect(within(dialogo()).getAllByRole('listitem')).toHaveLength(55);
    await confirmar();
    expect(vi.mocked(registrarSaque).mock.calls[0][0]).toHaveLength(55);
  });

  it('pedidos com a mesma data, comprador e valor ficam distinguíveis pelo número', async () => {
    dados = [venda('x1', 11, 'Igual Silva'), venda('x2', 12, 'Igual Silva')];
    mockVendas();
    montar();
    marcar('11');
    marcar('12');
    abrirRegistrar();
    const itens = within(dialogo()).getAllByRole('listitem').map((li) => li.textContent);
    expect(itens.some((t) => t?.includes('#11'))).toBe(true);
    expect(itens.some((t) => t?.includes('#12'))).toBe(true);
    await confirmar();
    expect(registrarSaque).toHaveBeenCalledWith(['x1', 'x2']);
  });

  it('fim do envio tira só as marcas enviadas; a pendente não incluída continua marcada', async () => {
    montar();
    marcar('1');
    marcar('2');
    buscar('ana');
    abrirRegistrar();
    await confirmar();
    expect(registrarSaque).toHaveBeenCalledWith(['vA']);
    buscar('');
    expect(marcado('1')).toBe(false);
    expect(marcado('2')).toBe(true);
  });

  it('resposta tardia do envio não apaga marcas feitas depois, em outro período', async () => {
    let terminar: (n: number) => void = () => {};
    vi.mocked(registrarSaque).mockImplementation(() => new Promise((r) => { terminar = r; }));
    montar();
    marcar('1');
    abrirRegistrar();
    await confirmar();
    act(() => { navegar('/financeiro/detalhe?de=2026-07-01&ate=2026-07-31'); });
    marcar('2');
    await act(async () => { terminar(1); await Promise.resolve(); });
    expect(marcado('2')).toBe(true);
  });

  it('export: marcada oculta pelo filtro não entra; o relatório usa o instante da tela', () => {
    montar();
    marcar('1');
    marcar('2');
    buscar('ana');
    fireEvent.click(screen.getByRole('button', { name: 'Exportar' }));
    const args = vi.mocked(buildFinanceiroDetalheReport).mock.calls[0][0];
    expect(args.pedidos.map((x) => x.chave)).toEqual(['1']);
    expect(typeof args.agora).toBe('number');
  });

  it('preset: o dia vira com o diálogo aberto → recusa e a seleção fica (corte que anda, ADR-0082)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-08-31T22:00:00-03:00'));
    const { qc } = montar('/financeiro/detalhe?dias=30');
    marcar('1');
    abrirRegistrar();
    vi.setSystemTime(new Date('2026-09-01T00:30:00-03:00'));
    semear(qc, dados, 'dias=30'); // a chave do dia novo já tem as mesmas vendas
    await confirmar();
    expect(registrarSaque).not.toHaveBeenCalled();
    expect(marcado('1')).toBe(true);
    // A recusa acerta o corte da tela na hora: reabrir já usa a chave do dia novo, sem recusar em loop.
    abrirRegistrar();
    await confirmar();
    expect(registrarSaque).toHaveBeenCalledWith(['vA']);
  });

  it('preset: pedido que sai do começo do período antes do clique não vai (mesma chave)', async () => {
    dados = [venda('x1', 11, 'Borda Lima', { date_closed: '2026-08-02T01:30:00Z' }), B]; // 01/08 22:30 BRT
    mockVendas();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-08-31T22:00:00-03:00')); // desde = 01/08 22:00
    const { qc } = montar('/financeiro/detalhe?dias=30');
    marcar('11');
    abrirRegistrar();
    vi.setSystemTime(new Date('2026-08-31T23:00:00-03:00')); // desde = 01/08 23:00: x1 saiu, a chave é a mesma
    expect(qc.getQueryData(chaveVendas(resolverJanela({ tipo: 'preset', dias: 30 }), 'todos', 'todos', null))).toBeDefined();
    await confirmar();
    expect(registrarSaque).not.toHaveBeenCalled();
  });

  it('Exportar travado enquanto as vendas da chave não chegaram', () => {
    vi.mocked(useVendas).mockImplementation(() => ({
      data: undefined, isLoading: true, isFetching: true, isError: false, isSuccess: false, error: null, refetch: vi.fn(),
      dataUpdatedAt: 0,
    }) as never);
    montar();
    expect(screen.getByRole('button', { name: 'Exportar' })).toBeDisabled();
  });

  it('duplo clique em Confirmar = uma chamada', async () => {
    montar();
    marcar('1');
    abrirRegistrar();
    const botao = within(dialogo()).getByRole('button', { name: /^Confirmar/ });
    fireEvent.click(botao);
    fireEvent.click(botao);
    await act(async () => { await Promise.resolve(); });
    expect(registrarSaque).toHaveBeenCalledTimes(1);
  });
});

describe('Detalhe do líquido — confirmação recusa quando a lista mudou (F3)', () => {
  it('Voltar no histórico com o diálogo aberto fecha sem enviar', () => {
    montar(undefined, [`/financeiro/detalhe?${PERIODO}&q=ana`, `/financeiro/detalhe?${PERIODO}`]);
    marcar('1');
    abrirRegistrar();
    act(() => { navegar(-1); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(registrarSaque).not.toHaveBeenCalled();
  });

  it('abrir uma view com o diálogo aberto (mesmo filtro) fecha sem enviar', () => {
    montar();
    marcar('1');
    abrirRegistrar();
    act(() => { navegar(`/financeiro/detalhe?${PERIODO}&view=v1`); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(registrarSaque).not.toHaveBeenCalled();
  });

  it('cache à frente do render com o pedido já sacado: recusa', async () => {
    const { qc } = montar();
    marcar('1');
    abrirRegistrar();
    semear(qc, [{ ...A, sacado_em: '2026-12-06T10:00:00Z' }, B, C, D]);
    await confirmar();
    expect(registrarSaque).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('A lista mudou: confira de novo.');
  });

  it('cache com comprador corrigido: recusa', async () => {
    const { qc } = montar();
    marcar('1');
    abrirRegistrar();
    semear(qc, [{ ...A, comprador_nome: 'Ana Corrigida' }, B, C, D]);
    await confirmar();
    expect(registrarSaque).not.toHaveBeenCalled();
  });

  it('cache em que o item mudou e o pedido saiu da busca (digital igual): recusa', async () => {
    const item = (titulo: string) => ({
      id: 'i1', ml_item_id: 'MLB1', variation_id: null, titulo, codigo: '001', cor: null, ean: null, quantity: 1,
      unit_price: 100, sale_fee: 10, is_publiai: true,
    });
    dados = [{ ...A, itens: [item('Toalha Felpuda')] as never }, B, C, D];
    mockVendas();
    const { qc } = montar(`/financeiro/detalhe?${PERIODO}&q=toalha`);
    marcar('1');
    abrirRegistrar();
    semear(qc, [{ ...A, itens: [item('Lençol Liso')] as never }, B, C, D]);
    await confirmar();
    expect(registrarSaque).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('A lista mudou: confira de novo.');
  });

  it('cache com membro novo no pack: recusa', async () => {
    dados = [venda('p1', 5, 'Paula Pack', { pack_id: 50 }), B];
    mockVendas();
    const { qc } = montar();
    marcar('50');
    abrirRegistrar();
    semear(qc, [...dados, venda('p3', 9, 'Paula Pack', { pack_id: 50, money_release_date: FUTURA })]);
    await confirmar();
    expect(registrarSaque).not.toHaveBeenCalled();
  });

  it('venda do alvo some do cache: recusa', async () => {
    const { qc } = montar();
    marcar('1');
    abrirRegistrar();
    semear(qc, [B, C, D]);
    await confirmar();
    expect(registrarSaque).not.toHaveBeenCalled();
  });

  it('alíquotas atualizadas no cache à frente do render: recusa', async () => {
    const { qc } = montar();
    marcar('1');
    abrirRegistrar();
    qc.setQueryData(['configuracoes', 'aliquotas', null], {});
    await confirmar();
    expect(registrarSaque).not.toHaveBeenCalled();
  });

  it('custos atualizados no cache à frente do render (rateio/imposto): recusa', async () => {
    const { qc } = montar();
    marcar('1');
    abrirRegistrar();
    qc.setQueryData(['custos', null], []);
    await confirmar();
    expect(registrarSaque).not.toHaveBeenCalled();
  });

  it('só pendentes: o diálogo abre e Confirmar fica travado até incluir', () => {
    montar();
    marcar('2');
    buscar('ana');
    abrirRegistrar();
    expect(within(dialogo()).getByRole('button', { name: /^Confirmar/ })).toBeDisabled();
    fireEvent.click(within(dialogo()).getByRole('checkbox', { name: /Incluir pedido 2/ }));
    expect(within(dialogo()).getByRole('button', { name: /^Confirmar/ })).toBeEnabled();
  });

  it('cache só com bump de atualizado_em: envia', async () => {
    const { qc } = montar();
    marcar('1');
    abrirRegistrar();
    semear(qc, [A, B, C, D].map((x) => ({ ...x, atualizado_em: '2026-12-06T10:00:00Z' })));
    await confirmar();
    expect(registrarSaque).toHaveBeenCalledWith(['vA']);
  });

  it('cache ausente: recusa', async () => {
    const { qc } = montar();
    marcar('1');
    abrirRegistrar();
    qc.clear();
    await confirmar();
    expect(registrarSaque).not.toHaveBeenCalled();
  });

  it('pedido do alvo sacado por outro operador com o diálogo aberto (render): fecha sem enviar', () => {
    const { re } = montar();
    marcar('1');
    abrirRegistrar();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    dados = [{ ...A, sacado_em: '2026-12-06T10:00:00Z' }, B, C, D];
    mockVendas();
    re();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toast.error).toHaveBeenCalledWith('A lista mudou: confira de novo.');
    expect(registrarSaque).not.toHaveBeenCalled();
  });

  it('mudou desde que marcou: vai para os pendentes, desmarcado', async () => {
    const { qc, re } = montar();
    marcar('1');
    marcar('2');
    dados = [A, { ...B, liquido: 50 }, C, D];
    mockVendas();
    semear(qc, dados);
    re();
    abrirRegistrar();
    expect(within(dialogo()).getByRole('checkbox', { name: /Incluir pedido 2/ })).not.toBeChecked();
    expect(within(dialogo()).getByText(/Mudou desde que você marcou/)).toBeInTheDocument();
    await confirmar();
    expect(registrarSaque).toHaveBeenCalledWith(['vA']);
  });
});

describe('Detalhe do líquido — seleção por período e poda (F3)', () => {
  it('A → B → A de período não traz a seleção de volta', () => {
    montar();
    marcar('1');
    act(() => { navegar('/financeiro/detalhe?de=2026-07-01&ate=2026-07-31'); });
    act(() => { navegar(`/financeiro/detalhe?${PERIODO}`); });
    expect(marcado('1')).toBe(false);
  });

  it('pedido some e reaparece: não volta marcado', () => {
    montar();
    marcar('1');
    dados = [B, C, D];
    mockVendas();
    buscar('x');
    buscar('');
    dados = [A, B, C, D];
    mockVendas();
    buscar('a');
    buscar('');
    expect(marcado('1')).toBe(false);
  });

  it('virada só pelo relógio: "a liberar" passa a "liberado" com a tela aberta', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
    dados = [A, venda('vE', 9, 'Eva Rocha', { money_release_date: '2026-12-06T12:00:30Z' })];
    montar(`/financeiro/detalhe?${PERIODO}&lib=liberado`);
    expect(screen.queryByText('Eva Rocha')).toBeNull();
    act(() => { vi.advanceTimersByTime(61_000); });
    expect(screen.getByText('Eva Rocha')).toBeInTheDocument();
  });
});
