import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/components/theme-provider';
import { RevisaoRota } from '@/App';
import { QK } from '@/lib/queries';
import { toast } from 'sonner';
import Revisao from '@/pages/Revisao';
import type { Familia, Variacao } from '@/lib/tipos-dominio';

// ADR-0219 F9 (CRÍTICA): filtro facetado na URL e publicar só o que o operador viu ou incluiu.
const dados: { familias: Familia[]; erro?: Error } = { familias: [] };
const publicar = vi.fn();
const promo = { carregando: false };

vi.mock('@/hooks/useLoteRealtime', () => ({ useLoteRealtime: vi.fn() }));
vi.mock('@/hooks/useLotes', () => ({
  useLote: () => ({ data: { id: 'lote-1', status: 'revisao', userId: 'outro' }, isLoading: false, error: null }),
}));
vi.mock('@/hooks/useFamilias', () => ({
  useFamilias: () => ({ data: dados.familias, isLoading: false, error: dados.erro ?? null, isSuccess: true }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/useImageUrl', () => ({ useImageUrl: () => ({ data: undefined }) }));
vi.mock('@/hooks/useStatusFamilias', () => ({ useStatusFamilias: () => ({ data: [] }) }));
vi.mock('@/hooks/useCanaisHabilitados', () => ({
  useCanaisHabilitados: () => ({ data: ['mercado_livre'], isLoading: false }),
}));
vi.mock('@/hooks/usePromocoes', () => ({
  useItensUpPorCodigoPai: () => ({ data: new Map(), isFetching: false, isError: false }),
  useParticipacoesPorItem: () => ({ data: new Map(), isFetching: promo.carregando, isError: false }),
}));
vi.mock('@/hooks/useFamiliaMutations', () => ({
  useToggleDescontoLote: () => ({ mutate: vi.fn(), isPending: false }),
  useReprocessar: () => ({ mutate: vi.fn(), isPending: false }),
  useSetAtacadoLote: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateFamiliaAtacado: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/lib/queries', async (orig) => ({
  ...(await orig<typeof import('@/lib/queries')>()),
  fetchConexoes: async () => [{ canal: 'mercado_livre' }],
  fetchKitsDosProdutos: async () => [],
}));
vi.mock('@/lib/publicar', async (orig) => ({
  ...(await orig<typeof import('@/lib/publicar')>()),
  publicarFamilias: (...a: unknown[]) => publicar(...a),
}));

const vari = (o: Partial<Variacao> = {}): Variacao => ({
  codigo: 'V1', cor: 'Azul', tamanho: null, corHex: null, corOrigem: null, corEditadaPeloOperador: false,
  preco: 100, precoPublicacao: 100, precoPublicadoMl: 100, estoque: 10, gtin: null, excluidaDaPublicacao: false,
  mlVariationId: null, estoqueAnterior: null, custo: null, pesoGramas: null, alturaCm: null, larguraCm: null,
  comprimentoCm: null, atacado: null, fotoPath: 'f.jpg', ...o,
} as Variacao);
const fam = (id: string, titulo: string, o: Partial<Familia> = {}): Familia => ({
  id, loteId: 'lote-1', codigoPai: `PAI-${id}`, titulo, descricao: '', operacao: 'CREATE', status: 'pronto',
  precoAbaixo20pc: false, atributosFaltantes: null, categoriaMlId: 'MLB1', mlItemId: null, tipoAviamento: 'outro',
  variacoes: [vari()], anuncios: [], atacado: null, precoMin: 100, precoMax: 100, ...o,
} as Familia);
const criar = fam('a', 'Toalha Azul');
const atualizar = fam('b', 'Lençol Branco', {
  operacao: 'UPDATE', mlItemId: 'MLB9',
  variacoes: [vari({ codigo: 'V2', mlVariationId: 'MV2', precoPublicacao: 150, precoPublicadoMl: 100 })],
});

let local: ReturnType<typeof useLocation>;
let navegar: ReturnType<typeof useNavigate>;
function Espia() { local = useLocation(); navegar = useNavigate(); return null; }
const params = () => new URLSearchParams(local.search);

function montar(entrada = '/revisao/lote-1', entradas?: string[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={entradas ?? [entrada]} initialIndex={entradas ? entradas.length - 1 : 0}>
          <Routes><Route path="/revisao/:loteId" element={<Revisao />} /></Routes>
          <Espia />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}
const linha = (titulo: string) =>
  screen.getAllByRole('button', { name: /Expandir família|Recolher família/ }).find((b) => b.textContent?.includes(titulo))!;
const marcar = (titulo: string) => fireEvent.click(within(linha(titulo)).getByRole('checkbox', { name: 'Selecionar família' }));
const faceta = (titulo: string, opcao: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name: `Filtrar por ${titulo.toLowerCase()}` }));
  fireEvent.click(screen.getByRole('option', { name: opcao }));
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
};
const abrirPublicar = () => fireEvent.click(screen.getByRole('button', { name: /Publicar selecionada/ }));
const dialogo = () => screen.getByRole('dialog');
const confirmar = () => fireEvent.click(within(dialogo()).getByRole('button', { name: 'Confirmar publicação' }));

beforeEach(() => {
  Element.prototype.scrollTo = () => {};
  dados.familias = [criar, atualizar];
  dados.erro = undefined;
  publicar.mockReset();
  promo.carregando = false;
  publicar.mockResolvedValue({ enfileiradas: 2 });
});
afterEach(() => vi.restoreAllMocks());

describe('Revisão — falha na recarga de fundo', () => {
  it('com dados na tela, a falha mantém a lista (não troca pela tela de erro)', async () => {
    dados.erro = new Error('statement timeout');
    montar();
    expect(await screen.findByText('Toalha Azul')).toBeInTheDocument();
    expect(screen.queryByText(/Não foi possível carregar as famílias/)).toBeNull();
  });

  it('sem dados, a falha mostra a tela de erro', async () => {
    dados.familias = [];
    dados.erro = new Error('statement timeout');
    montar();
    expect(await screen.findByText(/statement timeout/)).toBeInTheDocument();
  });
});

describe('Revisão — filtro facetado na URL (F9)', () => {
  it('faceta Tipo grava na URL e filtra; Limpar volta tudo', async () => {
    montar();
    await screen.findByText('Toalha Azul');
    faceta('Tipo', /^UPDATE/);
    expect(params().getAll('tipo')).toEqual(['UPDATE']);
    expect(screen.queryByText('Toalha Azul')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(params().has('tipo')).toBe(false);
    expect(screen.getByText('Toalha Azul')).toBeInTheDocument();
  });

  it('URL inicial aplica Situação e mostra o aviso de preço só com "avisos"', async () => {
    dados.familias = [criar, fam('c', 'Fita Barata', { precoAbaixo20pc: true })];
    montar('/revisao/lote-1?situacao=avisos');
    await screen.findByText('Fita Barata');
    expect(screen.queryByText('Toalha Azul')).toBeNull();
    expect(screen.getByText('mais de 20% abaixo', { selector: 'strong' })).toBeInTheDocument();
  });

  it('"Só com cores novas" grava cores=novas em E com o Tipo', async () => {
    const corNova = fam('n', 'Meia Listrada', {
      operacao: 'UPDATE', mlItemId: 'MLB7', variacoes: [vari({ mlVariationId: 'MV1' }), vari({ codigo: 'V9', cor: 'Rosa' })],
    });
    dados.familias = [criar, atualizar, corNova];
    montar('/revisao/lote-1?tipo=UPDATE');
    await screen.findByText('Lençol Branco');
    fireEvent.click(screen.getByRole('button', { name: /Só com cores novas\s*1/ }));
    expect(params().get('cores')).toBe('novas');
    expect(params().getAll('tipo')).toEqual(['UPDATE']);
    expect(screen.queryByText('Lençol Branco')).toBeNull();
    expect(screen.getByText('Meia Listrada')).toBeInTheDocument();
  });
});

describe('Revisão — publicar só o alvo (F9, crítico)', () => {
  it('marcada oculta pelo filtro não vai sem inclusão explícita; incluída, vai', async () => {
    montar();
    await screen.findByText('Toalha Azul');
    marcar('Toalha Azul');
    marcar('Lençol Branco');
    faceta('Tipo', /^CREATE/);
    expect(screen.getByText(/1 fora do filtro/)).toBeInTheDocument();
    abrirPublicar();
    const inc = within(dialogo()).getByRole('checkbox', { name: 'Incluir PAI-b Lençol Branco' });
    expect(inc).not.toBeChecked();
    expect(dialogo()).toHaveTextContent('Vou publicar 1 família(s)');
    confirmar();
    await waitFor(() => expect(publicar).toHaveBeenCalledTimes(1));
    expect(publicar.mock.calls[0][0]).toEqual(['a']);
    expect(publicar.mock.calls[0][3]).toEqual({ somenteEstoqueGlobal: false, somenteEstoqueOverrides: [] });
  });

  it('incluir a oculta envia as duas e o texto conta o alvo', async () => {
    montar();
    await screen.findByText('Toalha Azul');
    marcar('Toalha Azul');
    marcar('Lençol Branco');
    faceta('Tipo', /^CREATE/);
    abrirPublicar();
    fireEvent.click(within(dialogo()).getByRole('checkbox', { name: 'Incluir PAI-b Lençol Branco' }));
    expect(dialogo()).toHaveTextContent('Vou publicar/atualizar 2 família(s)');
    confirmar();
    await waitFor(() => expect(publicar).toHaveBeenCalledTimes(1));
    expect(publicar.mock.calls[0][0]).toEqual(['a', 'b']);
  });

  it('publicar invalida o status das famílias (o Relatório não parte de status velho)', async () => {
    const inval = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    montar();
    await screen.findByText('Toalha Azul');
    marcar('Toalha Azul');
    abrirPublicar();
    confirmar();
    await waitFor(() => expect(publicar).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(inval).toHaveBeenCalledWith({ queryKey: QK.statusFamilias('lote-1') }));
  });

  it('exceção de "somente estoque" de família não incluída não vai no payload', async () => {
    montar();
    await screen.findByText('Toalha Azul');
    marcar('Toalha Azul');
    marcar('Lençol Branco');
    abrirPublicar();
    fireEvent.click(within(dialogo()).getByRole('checkbox', { name: 'Exceção para Lençol Branco' }));
    fireEvent.click(within(dialogo()).getByRole('button', { name: 'Cancelar' }));
    faceta('Tipo', /^CREATE/);
    abrirPublicar();
    confirmar();
    await waitFor(() => expect(publicar).toHaveBeenCalledTimes(1));
    expect(publicar.mock.calls[0][3]).toEqual({ somenteEstoqueGlobal: false, somenteEstoqueOverrides: [] });
  });

  it('payload completo: global "Somente estoque" + exceção visível da família incluída', async () => {
    montar();
    await screen.findByText('Toalha Azul');
    marcar('Toalha Azul');
    marcar('Lençol Branco');
    faceta('Tipo', /^CREATE/);
    abrirPublicar();
    fireEvent.click(within(dialogo()).getByRole('checkbox', { name: 'Incluir PAI-b Lençol Branco' }));
    fireEvent.click(within(dialogo()).getByRole('button', { name: /Somente estoque/ }));
    fireEvent.click(within(dialogo()).getByRole('checkbox', { name: 'Exceção para Lençol Branco' }));
    confirmar();
    await waitFor(() => expect(publicar).toHaveBeenCalledTimes(1));
    expect(publicar.mock.calls[0]).toEqual([
      ['a', 'b'], 'gold_special', ['mercado_livre'], { somenteEstoqueGlobal: true, somenteEstoqueOverrides: ['b'] },
    ]);
  });

  it('família que mudou entre a marcação e a abertura só vai se confirmada no diálogo', async () => {
    const v = montar();
    await screen.findByText('Toalha Azul');
    marcar('Toalha Azul');
    marcar('Lençol Branco');
    dados.familias = [{ ...criar, precoMax: 999 }, atualizar];
    v.rerender(
      <ThemeProvider><QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/revisao/lote-1']}>
          <Routes><Route path="/revisao/:loteId" element={<Revisao />} /></Routes><Espia />
        </MemoryRouter>
      </QueryClientProvider></ThemeProvider>,
    );
    await screen.findByText('Toalha Azul');
    abrirPublicar();
    expect(dialogo()).toHaveTextContent('mudou desde que você marcou');
    expect(within(dialogo()).getByRole('checkbox', { name: 'Incluir PAI-a Toalha Azul' })).not.toBeChecked();
    confirmar();
    await waitFor(() => expect(publicar).toHaveBeenCalledTimes(1));
    expect(publicar.mock.calls[0][0]).toEqual(['b']);
  });

  it('Selecionar todos não renova a versão de uma família já marcada que mudou', async () => {
    const v = montar();
    await screen.findByText('Toalha Azul');
    marcar('Toalha Azul');
    dados.familias = [{ ...criar, precoMax: 999 }, atualizar];
    v.rerender(
      <ThemeProvider><QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/revisao/lote-1']}>
          <Routes><Route path="/revisao/:loteId" element={<Revisao />} /></Routes><Espia />
        </MemoryRouter>
      </QueryClientProvider></ThemeProvider>,
    );
    await screen.findByText('Toalha Azul');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar todas as famílias publicáveis do filtro, em todas as páginas' }));
    abrirPublicar();
    expect(dialogo()).toHaveTextContent('1 selecionada(s) ficam de fora deste envio');
    expect(within(dialogo()).getByRole('checkbox', { name: 'Incluir PAI-a Toalha Azul' })).not.toBeChecked();
  });

  it('diálogo lista todas as famílias do envio com o código PAI (inclusive de outras páginas)', async () => {
    dados.familias = Array.from({ length: 12 }, (_, i) => fam(`f${i}`, `Produto ${String(i).padStart(2, '0')}`));
    montar();
    await screen.findAllByText(/Produto \d\d/);
    // Mais de uma página: o rótulo avisa que marca o filtro inteiro.
    expect(screen.getByText(/Selecionar todos \(12, em todas as páginas\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar todas as famílias publicáveis do filtro, em todas as páginas' }));
    abrirPublicar();
    const lista = within(dialogo()).getByRole('list', { name: 'Famílias do envio' });
    expect(within(lista).getAllByRole('listitem')).toHaveLength(12);
    expect(lista).toHaveTextContent('PAI-f11');
  });

  it('promoção em conferência trava o Confirmar', async () => {
    promo.carregando = true;
    montar();
    await screen.findByText('Toalha Azul');
    marcar('Lençol Branco');
    abrirPublicar();
    expect(within(dialogo()).getByRole('button', { name: 'Confirmar publicação' })).toBeDisabled();
  });

  it('todas ocultas: Confirmar desabilitado; cancelar e reabrir zera a inclusão', async () => {
    montar();
    await screen.findByText('Toalha Azul');
    marcar('Lençol Branco');
    faceta('Tipo', /^CREATE/);
    abrirPublicar();
    expect(within(dialogo()).getByRole('button', { name: 'Confirmar publicação' })).toBeDisabled();
    fireEvent.click(within(dialogo()).getByRole('checkbox', { name: 'Incluir PAI-b Lençol Branco' }));
    expect(within(dialogo()).getByRole('button', { name: 'Confirmar publicação' })).toBeEnabled();
    fireEvent.click(within(dialogo()).getByRole('button', { name: 'Cancelar' }));
    abrirPublicar();
    expect(within(dialogo()).getByRole('checkbox', { name: 'Incluir PAI-b Lençol Branco' })).not.toBeChecked();
  });

  it('voltar no histórico com o diálogo aberto fecha sem enviar', async () => {
    montar(undefined, ['/revisao/lote-1?tipo=UPDATE', '/revisao/lote-1']);
    await screen.findByText('Toalha Azul');
    marcar('Toalha Azul');
    abrirPublicar();
    expect(dialogo()).toBeInTheDocument();
    act(() => navegar(-1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(publicar).not.toHaveBeenCalled();
  });

  it('família que muda com o diálogo aberto (mesma URL) fecha sem enviar', async () => {
    const v = montar();
    await screen.findByText('Toalha Azul');
    marcar('Toalha Azul');
    abrirPublicar();
    dados.familias = [{ ...criar, titulo: 'Toalha Azul Nova' }, atualizar];
    v.rerender(
      <ThemeProvider><QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/revisao/lote-1']}>
          <Routes><Route path="/revisao/:loteId" element={<Revisao />} /></Routes><Espia />
        </MemoryRouter>
      </QueryClientProvider></ThemeProvider>,
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(publicar).not.toHaveBeenCalled();
  });

  it('marcada que deixa de ser publicável sai da seleção', async () => {
    const v = montar();
    await screen.findByText('Toalha Azul');
    marcar('Toalha Azul');
    expect(screen.getByRole('button', { name: /Publicar selecionada/ })).toBeInTheDocument();
    dados.familias = [{ ...criar, atributosFaltantes: ['MARCA'] }, atualizar];
    v.rerender(
      <ThemeProvider><QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/revisao/lote-1']}>
          <Routes><Route path="/revisao/:loteId" element={<Revisao />} /></Routes><Espia />
        </MemoryRouter>
      </QueryClientProvider></ThemeProvider>,
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: /Publicar selecionada/ })).toBeNull());
    // Voltou a ser publicável: a marcação não ressuscita sozinha (foi podada).
    dados.familias = [criar, atualizar];
    v.rerender(
      <ThemeProvider><QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/revisao/lote-1']}>
          <Routes><Route path="/revisao/:loteId" element={<Revisao />} /></Routes><Espia />
        </MemoryRouter>
      </QueryClientProvider></ThemeProvider>,
    );
    await screen.findByText('Toalha Azul');
    expect(screen.queryByRole('button', { name: /Publicar selecionada/ })).toBeNull();
  });
});

describe('Revisão — cache, toast e páginas (F9)', () => {
  it('cache já atualizado antes do render: Confirmar recusa sem enviar', async () => {
    const qc = new QueryClient();
    render(
      <ThemeProvider><QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/revisao/lote-1']}>
          <Routes><Route path="/revisao/:loteId" element={<Revisao />} /></Routes><Espia />
        </MemoryRouter>
      </QueryClientProvider></ThemeProvider>,
    );
    await screen.findByText('Toalha Azul');
    marcar('Toalha Azul');
    abrirPublicar();
    // Mock do useFamilias não lê o cache: o render segue com o dado velho, o cache tem o novo.
    qc.setQueryData(QK.familias('lote-1'), [{ ...criar, precoMin: 1 }, atualizar]);
    const erro = vi.spyOn(toast, 'error');
    confirmar();
    expect(publicar).not.toHaveBeenCalled();
    expect(erro).toHaveBeenCalledWith('A lista mudou: confira de novo antes de publicar.');
  });

  it('toast desconta as recusadas', async () => {
    publicar.mockResolvedValue({ enfileiradas: 1, recusadas: [{ familia_id: 'b', motivo: 'x' }] });
    const ok = vi.spyOn(toast, 'success');
    montar();
    await screen.findByText('Toalha Azul');
    marcar('Toalha Azul');
    marcar('Lençol Branco');
    abrirPublicar();
    confirmar();
    await waitFor(() => expect(ok).toHaveBeenCalled());
    expect(ok.mock.calls[0][0]).toBe('1 família(s) enfileirada(s) para publicação');
  });

  it('Selecionar todos marca o recorte inteiro (mais de uma página) e filtro volta à página 1', async () => {
    dados.familias = Array.from({ length: 60 }, (_, i) => fam(`f${i}`, `Produto ${String(i).padStart(2, '0')}`));
    montar();
    await screen.findAllByText(/Produto \d\d/);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar todas as famílias publicáveis do filtro, em todas as páginas' }));
    expect(screen.getByText(/^60 família\(s\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }));
    expect(screen.queryByText('Produto 00')).toBeNull();
    faceta('Tipo', /^CREATE/);
    expect(screen.getByText('Produto 00')).toBeInTheDocument();
  });

  it('"Ocultar sem estoque" não muda a lista de famílias', async () => {
    montar();
    await screen.findByText('Toalha Azul');
    fireEvent.click(screen.getByRole('switch', { name: 'Ocultar sem estoque' }));
    expect(screen.getByText('Toalha Azul')).toBeInTheDocument();
    expect(screen.getByText('Lençol Branco')).toBeInTheDocument();
  });
});

describe('Revisão — troca de lote (F9)', () => {
  it('ir para outro lote zera a seleção (RevisaoRota remonta por lote)', async () => {
    const qc = new QueryClient();
    render(
      <ThemeProvider><QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/revisao/lote-1']}>
          <Suspense fallback={null}><Routes><Route path="/revisao/:loteId" element={<RevisaoRota />} /></Routes></Suspense><Espia />
        </MemoryRouter>
      </QueryClientProvider></ThemeProvider>,
    );
    await screen.findByText('Toalha Azul');
    marcar('Toalha Azul');
    expect(screen.getByRole('button', { name: /Publicar selecionada/ })).toBeInTheDocument();
    act(() => navegar('/revisao/lote-2'));
    await screen.findByText('Toalha Azul');
    expect(screen.queryByRole('button', { name: /Publicar selecionada/ })).toBeNull();
  });
});
