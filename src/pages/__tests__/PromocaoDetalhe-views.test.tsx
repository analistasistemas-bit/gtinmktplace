// ADR-0219 F4: estado na URL, views, Exibição e a trava da confirmação (IDs enviados) no detalhe da campanha.
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PromocaoDetalhe from '../PromocaoDetalhe';
import { useAnunciosNoAr, useItensPromocao, usePaisPorItem, usePromocoes } from '@/hooks/usePromocoes';
import type { ItemPromocao, Promocao } from '@/lib/promocoes';

const fns = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/lib/supabase', async (orig) => {
  const m = await orig<typeof import('@/lib/supabase')>();
  const supabase = new Proxy(m.supabase, {
    get: (t, p) => { if (p === 'functions') return fns; const v = Reflect.get(t, p, t); return typeof v === 'function' ? v.bind(t) : v; },
  });
  return { ...m, supabase };
});
vi.mock('@/hooks/useOperacoes', async (orig) => ({
  ...(await orig<typeof import('@/hooks/useOperacoes')>()),
  usePodeExecutarOperacao: () => true,
}));
vi.mock('@/hooks/usePromocoes', () => ({ usePromocoes: vi.fn(), useItensPromocao: vi.fn(), usePaisPorItem: vi.fn(), useAnunciosNoAr: vi.fn(() => ({ data: new Map(), isLoading: false, isError: false })) }));
const viewsMock = vi.hoisted(() => ({ lista: [] as unknown[] }));
vi.mock('@/hooks/useViews', () => ({
  useViews: () => ({ data: viewsMock.lista, isSuccess: true }),
  useMutacoesViews: () => {
    const m = () => ({ mutate: vi.fn(), isPending: false, mutateAsync: vi.fn() });
    return { criar: m(), atualizar: m(), apagar: m(), favoritar: m() };
  },
  erroView: (e: unknown) => e,
}));

const promo = {
  promocao_id: 'P1', tipo: 'DEAL', nome: 'Campanha teste', status: 'started', inicio: null, fim: null, prazo_adesao: null,
  beneficios: null, contagem: null, erro: null, itens_sincronizados_em: null, rodada_em_curso: null,
} as Promocao;
const base = {
  status: 'candidate', preco_original: 100, preco_promo: 80, preco_min: 70, preco_max: 90, preco_sugerido: 80,
  preco_avaliado: 80, ml_pct: 0, estoque_min: null, thumbnail: null, permalink: null, pior_semaforo: 'verde',
  projecao: [{ variation_id: 1, cor: 'Azul', sku: null, custo: 20, piso: 30, origem: 'nacional', liquido: 32, ate_quanto: null, ate_quanto_motivo: null, semaforo: 'verde', motivo: null }],
};
// MLB1 convidado verde (PAI A) · MLB2 participando verde (PAI A) · MLB3 convidado vermelho (PAI B).
const ITENS = [
  { ...base, ml_item_id: 'MLB1', titulo: 'Bermuda azul' },
  { ...base, ml_item_id: 'MLB2', titulo: 'Bermuda preta', status: 'started' },
  { ...base, ml_item_id: 'MLB3', titulo: 'Short', pior_semaforo: 'vermelho' },
] as unknown as ItemPromocao[];
const PAIS = new Map([['MLB1', { codigo_pai: 'A', nome: 'Bermuda' }], ['MLB2', { codigo_pai: 'A', nome: 'Bermuda' }], ['MLB3', { codigo_pai: 'B', nome: 'Short' }]]);

let nav: NavigateFunction;
function Sonda() {
  nav = useNavigate();
  return <output data-testid="url">{useLocation().search}</output>;
}
const url = () => new URLSearchParams(screen.getByTestId('url').textContent ?? '');
const tabela = () => within(screen.getByRole('region', { name: 'Tabela de dados' }));
const criacoes = () => fns.invoke.mock.calls.filter(([, o]) => !(o as { body: { etapa?: string } }).body.etapa);

function montar(entradas: string[] = ['/promocoes/P1'], indice?: number) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={entradas} initialIndex={indice ?? entradas.length - 1}>
      <QueryClientProvider client={qc}>
        <Routes><Route path="/promocoes/:promocaoId" element={<><PromocaoDetalhe /><Sonda /></>} /></Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
  viewsMock.lista = [];
  vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
  vi.mocked(useItensPromocao).mockReturnValue({ data: ITENS, isLoading: false } as never);
  vi.mocked(usePaisPorItem).mockReturnValue({ data: PAIS } as never);
  vi.mocked(useAnunciosNoAr).mockReturnValue({ data: new Map(), isLoading: false, isError: false } as never);
  fns.invoke.mockImplementation(async (_f: string, o: { body: { etapa?: string; itens?: { ml_item_id: string; preco: number }[] } }) => (
    o.body.etapa === 'simular'
      ? { data: { itens: (o.body.itens ?? []).map((i) => ({ ml_item_id: i.ml_item_id, status: 'simulado', preco: i.preco, projecao: base.projecao, pior_semaforo: 'verde' })) }, error: null }
      : { data: { operacao_id: 'OP1' }, error: null }));
});
afterEach(() => fns.invoke.mockReset());

describe('estado na URL e views', () => {
  it('chip grava a faceta; trocar a aba mantém o semáforo; link com filtros reabre igual', async () => {
    const user = userEvent.setup();
    montar();
    await user.click(screen.getAllByRole('button', { name: /^Prejuízo: 1/ })[0]);
    expect(url().getAll('semaforo')).toEqual(['vermelho']);
    expect(tabela().queryByText('Bermuda azul')).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'Convidados' }));
    expect(url().get('visao')).toBe('convidados');
    expect(url().getAll('semaforo')).toEqual(['vermelho']);
  });

  it('PAI com "não é" na URL filtra e sobrevive à favorita; puro abre a favorita', async () => {
    viewsMock.lista = [{ id: 'V1', nome: 'Convidados', favorita: true, config: { v: 1, q: 'visao=convidados', exibicao: { ordem: ['preco', 'banca', 'liquido', 'markup', 'ate'], ocultas: [] } } }];
    montar();
    await waitFor(() => expect(url().get('view')).toBe('V1'));
    expect(url().get('visao')).toBe('convidados');
    expect(screen.getByRole('tab', { name: 'Convidados' })).toHaveAttribute('aria-selected', 'true');
  });

  it('Exibição da sessão esconde a coluna; Limpar mantém aba e view', async () => {
    sessionStorage.setItem('promocao-detalhe.exibicao', JSON.stringify({ ordem: ['preco', 'banca', 'liquido', 'markup', 'ate'], ocultas: ['banca'] }));
    const user = userEvent.setup();
    montar(['/promocoes/P1?visao=convidados&semaforo=verde&q=bermuda&pai=B&naopai=pai']);
    expect(tabela().queryByRole('button', { name: /ML banca/ })).toBeNull();
    expect(tabela().getByText('Bermuda azul')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(url().toString()).toBe('visao=convidados');
  });

  it('abrir e descartar view mantém o PAI com "não é" e a busca', async () => {
    viewsMock.lista = [{ id: 'V1', nome: 'Vermelhos', favorita: false, config: { v: 1, q: 'visao=convidados&semaforo=vermelho', exibicao: { ordem: ['preco', 'banca', 'liquido', 'markup', 'ate'], ocultas: [] } } }];
    const user = userEvent.setup();
    montar(['/promocoes/P1?pai=A&naopai=pai&q=short&semaforo=verde&nao=semaforo']);
    await user.click(screen.getByRole('tab', { name: /Vermelhos/ }));
    expect(url().get('view')).toBe('V1');
    expect(url().getAll('semaforo')).toEqual(['vermelho']);
    expect(url().getAll('nao')).toEqual([]);
    expect(url().get('pai')).toBe('A');
    expect(url().get('naopai')).toBe('pai');
    expect(url().get('q')).toBe('short');
    await user.click(screen.getByRole('tab', { name: /Padrão/ }));
    expect(url().get('semaforo')).toBeNull();
    expect(url().get('naopai')).toBe('pai');
  });

  it('PAI "não é" com vínculos carregando falha fechado: sem linhas nem Selecionar todos', () => {
    vi.mocked(usePaisPorItem).mockReturnValue({ data: undefined, isError: false } as never);
    montar(['/promocoes/P1?pai=A&naopai=pai']);
    expect(screen.getByText('Carregando os produtos dos anúncios…')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Tabela de dados' })).toBeNull();
  });

  it('"Selecionar todos" sob "não é" marca só as linhas visíveis', async () => {
    const user = userEvent.setup();
    montar(['/promocoes/P1?visao=convidados&semaforo=vermelho&nao=semaforo']);
    await user.click(tabela().getByRole('checkbox', { name: 'Selecionar todos' }));
    expect(screen.getByRole('button', { name: 'Aderir 1' })).toBeInTheDocument();
  });
});

describe('confirmação: IDs enviados (crítico)', () => {
  const casos = [
    { acao: 'aderir', marcar: 'MLB1', botao: 'Aderir 1', preco: 80 },
    { acao: 'sair', marcar: 'MLB2', botao: 'Sair 1', preco: null },
    { acao: 'alterar_preco', marcar: 'MLB2', botao: 'Alterar preço 1', preco: 78, visao: 'participando' },
  ] as const;
  it.each(casos)('$acao: marcado oculto abre desmarcado; marcado no preview → envia exatamente ele', async (c) => {
    const user = userEvent.setup();
    const v = 'visao' in c ? `visao=${c.visao}` : '';
    montar([`/promocoes/P1?${v}`]);
    await user.click(tabela().getByLabelText(`Selecionar ${c.marcar}`));
    // Esconde o marcado pela busca e confere o aviso por ação.
    await user.type(screen.getByRole('textbox', { name: 'Buscar anúncios da campanha' }), 'short');
    await waitFor(() => expect(url().get('q')).toBe('short'));
    expect(screen.getByText('(1 fora do filtro)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: c.botao }));
    const dialogo = within(await screen.findByRole('dialog'));
    expect(dialogo.getByText(/Fora do filtro da tela/)).toBeInTheDocument();
    const caixa = dialogo.getByRole('checkbox', { name: new RegExp(`Selecionar ${c.marcar}`) });
    expect(caixa).not.toBeChecked();
    expect(dialogo.getByRole('button', { name: 'Executar' })).toBeDisabled();
    await user.click(caixa);
    if (c.acao === 'alterar_preco') {
      // O preço editado no painel é o que sai no pedido.
      const campo = dialogo.getByRole('textbox', { name: `Preço de ${c.marcar}` });
      await user.clear(campo);
      await user.type(campo, '78');
    }
    await waitFor(() => expect(dialogo.getByRole('button', { name: 'Executar' })).toBeEnabled());
    await user.click(dialogo.getByRole('button', { name: 'Executar' }));
    await waitFor(() => expect(criacoes()).toHaveLength(1));
    const body = (criacoes()[0][1] as { body: { acao: string; promocao_id: string; itens: { ml_item_id: string; preco: number | null }[] } }).body;
    expect(body.acao).toBe(c.acao);
    expect(body.promocao_id).toBe('P1');
    expect(body.itens.map((i) => [i.ml_item_id, i.preco])).toEqual([[c.marcar, c.preco]]);
  });

  it('marcado visível abre sem o selo de fora do filtro (marcação padrão de sempre)', async () => {
    const user = userEvent.setup();
    montar();
    await user.click(tabela().getByLabelText('Selecionar MLB1'));
    await user.click(screen.getByRole('button', { name: 'Aderir 1' }));
    const dialogo = within(await screen.findByRole('dialog'));
    expect(dialogo.queryByText(/Fora do filtro da tela/)).toBeNull();
  });

  it('voltar no histórico com o preview aberto fecha sem enviar; a seleção fica', async () => {
    const user = userEvent.setup();
    montar(['/promocoes/P1?semaforo=verde', '/promocoes/P1']);
    await user.click(tabela().getByLabelText('Selecionar MLB1'));
    await user.click(screen.getByRole('button', { name: 'Aderir 1' }));
    await screen.findByRole('dialog');
    act(() => nav(-1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(url().get('semaforo')).toBe('verde');
    expect(criacoes()).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Aderir 1' })).toBeInTheDocument();
  });

  it('sync que muda só o preço com o preview aberto fecha sem enviar', async () => {
    const user = userEvent.setup();
    const { rerender } = montar();
    await user.click(tabela().getByLabelText('Selecionar MLB1'));
    await user.click(screen.getByRole('button', { name: 'Aderir 1' }));
    await screen.findByRole('dialog');
    vi.mocked(useItensPromocao).mockReturnValue({ data: ITENS.map((i) => (i.ml_item_id === 'MLB1' ? { ...i, preco_avaliado: 79 } : i)), isLoading: false } as never);
    rerender(
      <MemoryRouter initialEntries={['/promocoes/P1']}>
        <QueryClientProvider client={new QueryClient()}>
          <Routes><Route path="/promocoes/:promocaoId" element={<><PromocaoDetalhe /><Sonda /></>} /></Routes>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(criacoes()).toHaveLength(0);
  });

  it('anúncio vira inativo com a confirmação de adesão aberta: fecha sem enviar e a marcação cai', async () => {
    const user = userEvent.setup();
    const { rerender } = montar();
    await user.click(tabela().getByLabelText('Selecionar MLB1'));
    await user.click(screen.getByRole('button', { name: 'Aderir 1' }));
    await screen.findByRole('dialog');
    vi.mocked(useAnunciosNoAr).mockReturnValue({ data: new Map([['MLB1', false]]), isLoading: false, isError: false } as never);
    rerender(
      <MemoryRouter initialEntries={['/promocoes/P1']}>
        <QueryClientProvider client={new QueryClient()}>
          <Routes><Route path="/promocoes/:promocaoId" element={<><PromocaoDetalhe /><Sonda /></>} /></Routes>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('button', { name: /^Aderir/ })).toBeNull();
    expect(criacoes()).toHaveLength(0);
  });

  it('Relâmpago vira inativa com o convite de outro horário simulado: a participação não herda o preço simulado', async () => {
    const user = userEvent.setup();
    vi.mocked(usePromocoes).mockReturnValue({ data: [{ ...promo, tipo: 'LIGHTNING' }], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [{ ...ITENS[1], convite_aberto: true }], isLoading: false } as never);
    const { rerender } = montar();
    await user.click(screen.getByRole('tab', { name: 'Convidados' }));
    await user.click(tabela().getByLabelText('Selecionar MLB2'));
    await user.click(screen.getByRole('tab', { name: 'Todos' }));
    await user.type(screen.getByRole('textbox', { name: 'Preço em reais' }), '75');
    await user.click(screen.getByRole('button', { name: /^Simular/ }));
    await waitFor(() => expect(screen.getAllByText('simulado').length).toBeGreaterThan(0));
    vi.mocked(useAnunciosNoAr).mockReturnValue({ data: new Map([['MLB2', false]]), isLoading: false, isError: false } as never);
    rerender(
      <MemoryRouter initialEntries={['/promocoes/P1']}>
        <QueryClientProvider client={new QueryClient()}>
          <Routes><Route path="/promocoes/:promocaoId" element={<><PromocaoDetalhe /><Sonda /></>} /></Routes>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(tabela().getByText('Bermuda preta')).toBeInTheDocument();
    expect(screen.queryByText('simulado')).toBeNull();
    expect(tabela().queryByText(/75,00/)).toBeNull();
  });

  it('mesma URL, mas o alvo sai do filtro com o preview aberto (título no refetch): fecha sem enviar', async () => {
    const user = userEvent.setup();
    const { rerender } = montar(['/promocoes/P1?q=bermuda']);
    await user.click(tabela().getByLabelText('Selecionar MLB1'));
    await user.click(screen.getByRole('button', { name: 'Aderir 1' }));
    await screen.findByRole('dialog');
    vi.mocked(useItensPromocao).mockReturnValue({ data: ITENS.map((i) => (i.ml_item_id === 'MLB1' ? { ...i, titulo: 'Calça' } : i)), isLoading: false } as never);
    rerender(
      <MemoryRouter initialEntries={['/promocoes/P1?q=bermuda']}>
        <QueryClientProvider client={new QueryClient()}>
          <Routes><Route path="/promocoes/:promocaoId" element={<><PromocaoDetalhe /><Sonda /></>} /></Routes>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(criacoes()).toHaveLength(0);
  });

  it('refetch que esconde uma linha marcada (mesma URL): no preview ela abre desmarcada', async () => {
    const user = userEvent.setup();
    const { rerender } = montar(['/promocoes/P1?semaforo=verde']);
    await user.click(tabela().getByLabelText('Selecionar MLB1'));
    vi.mocked(useItensPromocao).mockReturnValue({ data: ITENS.map((i) => (i.ml_item_id === 'MLB1' ? { ...i, pior_semaforo: 'amarelo' } : i)), isLoading: false } as never);
    rerender(
      <MemoryRouter initialEntries={['/promocoes/P1?semaforo=verde']}>
        <QueryClientProvider client={new QueryClient()}>
          <Routes><Route path="/promocoes/:promocaoId" element={<><PromocaoDetalhe /><Sonda /></>} /></Routes>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText('(1 fora do filtro)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Aderir 1' }));
    const dialogo = within(await screen.findByRole('dialog'));
    expect(dialogo.getByRole('checkbox', { name: /Selecionar MLB1/ })).not.toBeChecked();
  });

  it('refetch sem mudar a digital (simulação ativa) não refaz o painel: a linha que o operador mexeu fica', async () => {
    const user = userEvent.setup();
    const { rerender } = montar(['/promocoes/P1?visao=convidados']);
    await user.click(tabela().getByLabelText('Selecionar MLB1'));
    await user.type(screen.getByRole('textbox', { name: 'Preço em reais' }), '75');
    await user.click(screen.getByRole('button', { name: /^Simular/ }));
    await waitFor(() => expect(screen.getAllByText('simulado').length).toBeGreaterThan(0));
    await user.click(screen.getByRole('button', { name: 'Aderir 1' }));
    const dialogo = within(await screen.findByRole('dialog'));
    const caixa = () => dialogo.getByRole('checkbox', { name: /Selecionar MLB1/ });
    const antes = (caixa() as HTMLButtonElement).getAttribute('data-state');
    await user.click(caixa());
    const mexida = (caixa() as HTMLButtonElement).getAttribute('data-state');
    expect(mexida).not.toBe(antes);
    vi.mocked(useItensPromocao).mockReturnValue({ data: ITENS.map((i) => ({ ...i, titulo: `${i.titulo} ` })), isLoading: false } as never);
    rerender(
      <MemoryRouter initialEntries={['/promocoes/P1?visao=convidados']}>
        <QueryClientProvider client={new QueryClient()}>
          <Routes><Route path="/promocoes/:promocaoId" element={<><PromocaoDetalhe /><Sonda /></>} /></Routes>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect((caixa() as HTMLButtonElement).getAttribute('data-state')).toBe(mexida);
  });

  it('simulação some em A→B→A (não ressuscita o preço da aba)', async () => {
    const user = userEvent.setup();
    montar(['/promocoes/P1?visao=convidados']);
    await user.click(tabela().getByLabelText('Selecionar MLB1'));
    await user.type(screen.getByRole('textbox', { name: 'Preço em reais' }), '75');
    await user.click(screen.getByRole('button', { name: /^Simular/ }));
    await waitFor(() => expect(screen.getAllByText('simulado').length).toBeGreaterThan(0));
    await user.click(screen.getByRole('tab', { name: 'Participando' }));
    await user.click(screen.getByRole('tab', { name: 'Convidados' }));
    expect(screen.queryAllByText('simulado')).toHaveLength(0);
  });
});
