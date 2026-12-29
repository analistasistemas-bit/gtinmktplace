import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import Estoque from '../Estoque';
import { QK, type DivergenciaEstoque } from '@/lib/queries';
import type { ProdutoEstoqueResumo, ResumoEstoqueRpc } from '@/lib/produtos-saldo';
import type { FamiliaStatusRow } from '@/lib/estoque-update-status';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

const produto: ProdutoEstoqueResumo = {
  codigoPai: '00000004', nomePai: 'Protetor Solar', descricaoPai: null,
  capaStoragePath: null, capaMlPictureId: null, fornecedor: 'Eucerin', unidade: 'UN', origem: 'nacional',
  mlItemId: null, criadoEm: '2026-08-01T10:00:00Z', saldoTotal: 20, qtdSkus: 1, skuUnico: '00000005',
  gtins: ['4005800241901'], codigos: ['00000005'], cores: ['incolor'], nomes: [], temTamanho: false,
};

const resumoMock: ResumoEstoqueRpc = {
  kpis: { produtos: 1, skus: 1, unidades: 20, skusSemEstoque: 0, valorEmEstoque: 240, skusSemCusto: 0 },
  produtos: [produto],
};

// vi.fn() (não Promise inline): o teste de canais em erro precisa rejeitar só nesse caso,
// sem afetar os demais testes deste arquivo.
const fetchCanaisPorProdutoMock = vi.fn(() => Promise.resolve(new Map<string, string[]>()));

const fetchDivergenciasMock = vi.fn(() => Promise.resolve(new Map<string, DivergenciaEstoque[]>()));
vi.mock('@/lib/queries', async (orig) => ({
  ...(await orig<typeof import('@/lib/queries')>()),
  fetchDivergenciasEstoque: () => fetchDivergenciasMock(),
}));

const modulosMock = vi.fn(() => ({ data: ['estoque'], isLoading: false }));
vi.mock('@/hooks/useModulosHabilitados', () => ({
  useModulosHabilitados: () => modulosMock(),
}));
// ADR-0207 (Task 8): uma leitura da Reposição para a página inteira, só com o módulo `reposicao`.
const reposicaoEnabled: (boolean | undefined)[] = [];
const reposicaoStale: (number | undefined)[] = [];
let reposicaoNaoRepor: unknown[] = [];
vi.mock('@/hooks/useReposicao', async (orig) => ({
  ...(await orig<typeof import('@/hooks/useReposicao')>()),
  useReposicao: (o: { enabled?: boolean; staleTime?: number } = {}) => {
    reposicaoEnabled.push(o.enabled);
    reposicaoStale.push(o.staleTime);
    return {
      data: o.enabled ? { resultado: { familias: [{ codigoPai: '00000004', urgencia: 'ruptura' }] }, familias: [{ codigoPai: '00000004' }], skus: [], naoRepor: reposicaoNaoRepor, rascunhos: [] } : undefined,
      encerrarSaldo: vi.fn(),
    };
  },
}));
// O botão "Cadastrar com grade" depende do tipo de produto habilitado (ADR-0166). Sem mock,
// `useTiposProdutoHabilitados` iria à rede real (supabase.rpc). Default = org SEM tipo, que é
// o Estoque de hoje: o resto da suíte continua vendo só "Cadastrar produto".
const tiposProdutoMock = vi.fn(() => ({ data: [] as string[] }));
vi.mock('@/hooks/useTiposProdutoHabilitados', () => ({
  useTiposProdutoHabilitados: () => tiposProdutoMock(),
}));
// ADR-0181 D-13 (emenda 20/10): pacote do contador só em org PJ. Default PJ mantém o resto da
// suíte como antes; os testes do pacote trocam o retorno.
const tipoPessoaMock = vi.fn<() => { data: string | null | undefined }>(() => ({ data: 'pj' }));
vi.mock('@/hooks/useTipoPessoaOrg', () => ({
  useTipoPessoaOrg: () => tipoPessoaMock(),
}));
vi.mock('@/hooks/useImageUrl', () => ({ useImageUrl: () => ({ data: null, isError: false }) }));
// ADR-0129 D-11: query de status por produto (badge no card) — sem mock, bateria na rede real
// a cada render desta suíte. statusUpdatePorProduto continua o de verdade (função pura).
// famRowsMock controlável (não fixo em []): o teste do sinal de conclusão precisa simular um
// segundo tick do poll de 15s com um snapshot diferente do primeiro.
const famRowsMock = vi.fn<() => FamiliaStatusRow[]>(() => []);
vi.mock('@/lib/estoque-update-status', async (orig) => ({
  ...(await orig<typeof import('@/lib/estoque-update-status')>()),
  fetchFamiliasNaoPublicadas: () => Promise.resolve(famRowsMock()),
}));
vi.mock('@/lib/produtos-saldo', async (orig) => ({
  ...(await orig<typeof import('@/lib/produtos-saldo')>()),
  fetchProdutosEstoqueResumo: () => Promise.resolve(resumoMock),
  fetchCanaisPorProduto: () => fetchCanaisPorProdutoMock(),
}));

// ADR-0219 F2: views da tela (useViewsDaTela) sem rede.
const viewsMock = vi.hoisted(() => ({ lista: [] as unknown[] }));
vi.mock('@/hooks/useViews', () => ({
  useViews: () => ({ data: viewsMock.lista, isSuccess: true }),
  useMutacoesViews: () => {
    const m = () => ({ mutate: vi.fn(), isPending: false, mutateAsync: vi.fn() });
    return { criar: m(), atualizar: m(), apagar: m(), favoritar: m() };
  },
  erroView: (e: unknown) => e,
}));
const empresaFiscalMock = vi.hoisted(() => ({ data: undefined as unknown }));
const filaFiscal = vi.hoisted(() => ({ atual: [] as string[] }));
vi.mock('@/components/estoque/dialog-fiscal-produto', () => ({
  DialogFiscalProduto: ({ fila }: { fila: string[] }) => { filaFiscal.atual = fila; return null; },
}));
vi.mock('@/hooks/useConfiguracoes', async (orig) => ({
  ...(await orig<typeof import('@/hooks/useConfiguracoes')>()),
  useEmpresaFiscal: () => ({ data: empresaFiscalMock.data }),
}));

function UrlAtual() {
  const l = useLocation();
  return <output data-testid="url">{l.search}</output>;
}
const urlAtual = () => new URLSearchParams(screen.getByTestId('url').textContent ?? '');
function renderEstoque(rota = '/estoque', qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[rota]}><Estoque /><UrlAtual /></MemoryRouter>
    </QueryClientProvider>,
  );
  return qc;
}
const abrirFaceta = async (user: ReturnType<typeof userEvent.setup>, titulo: RegExp) => user.click(screen.getByRole('button', { name: titulo }));

describe('Estoque', () => {
  afterEach(() => {
    fetchCanaisPorProdutoMock.mockReset();
    fetchCanaisPorProdutoMock.mockImplementation(() => Promise.resolve(new Map()));
    famRowsMock.mockReset();
    famRowsMock.mockReturnValue([]);
    vi.mocked(toast.success).mockReset();
  });

  it('divergência aberta vira selo no card e opção "Diferente do ML", e o filtro tira quem não tem', async () => {
    const user = userEvent.setup();
    const original = resumoMock.produtos;
    resumoMock.produtos = [produto, { ...produto, codigoPai: '00000009', nomePai: 'Sem Diferenca' }];
    fetchDivergenciasMock.mockResolvedValueOnce(new Map([['00000004', [
      { codigo: '00000005', itemId: 'ITEM-1', saldoLocal: 20, saldoMl: 0, conferidaEm: '2026-12-29T12:00:00Z' },
    ]]]));
    try {
      renderEstoque('/estoque?situacao=diferente-ml');
      expect(await screen.findByText('PubliAI 20 · ML 0')).toBeInTheDocument();
      expect(screen.getByText('Protetor Solar')).toBeInTheDocument();
      expect(screen.queryByText('Sem Diferenca')).not.toBeInTheDocument();
      expect(screen.queryByText(/filtro “Diferente do ML” está suspenso/)).not.toBeInTheDocument();
      await abrirFaceta(user, /Situação: Diferente do ML/);
      const opcao = screen.getByRole('option', { name: /Diferente do ML/ });
      expect(opcao.textContent).not.toMatch(/suspenso/);
      expect(opcao.textContent).toMatch(/Diferente do ML\D*1$/);
    } finally { resumoMock.produtos = original; }
  });

  it('RPC de divergências falhando sem o filtro escolhido: sem aviso', async () => {
    fetchDivergenciasMock.mockRejectedValueOnce(new Error('falhou'));
    const qc = renderEstoque();
    await screen.findByText('Protetor Solar');
    await waitFor(() => expect(qc.getQueryState(QK.divergenciasEstoque)?.status).toBe('error'));
    expect(screen.queryByText(/filtro “Diferente do ML” está suspenso/)).not.toBeInTheDocument();
  });

  it('RPC de divergências falhando (migration fora de produção): lista normal, faceta suspensa, sem toast', async () => {
    const user = userEvent.setup();
    vi.mocked(toast.error).mockReset();
    fetchDivergenciasMock.mockRejectedValueOnce(new Error('função não existe'));
    renderEstoque('/estoque?situacao=diferente-ml');
    expect(await screen.findByText('Protetor Solar')).toBeInTheDocument();
    expect(await screen.findByText(/filtro “Diferente do ML” está suspenso/)).toBeInTheDocument();
    await abrirFaceta(user, /Situação/);
    expect(await screen.findByRole('option', { name: /Diferente do ML \(suspenso\)/ })).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('busca por GTIN encontra o produto', async () => {
    const user = userEvent.setup();
    renderEstoque();
    await screen.findByText('Protetor Solar');
    await user.type(screen.getByPlaceholderText(/Buscar por nome/), '4005800241901');
    expect(screen.getByText('Protetor Solar')).toBeInTheDocument();
  });

  it('busca que não casa mostra a mensagem de vazio com o termo', async () => {
    const user = userEvent.setup();
    renderEstoque();
    await screen.findByText('Protetor Solar');
    await user.type(screen.getByPlaceholderText(/Buscar por nome/), 'zzzz');
    expect(screen.getByText(/Nenhum produto bate com/)).toBeInTheDocument();
  });

  // Achado 1 (revisão final): a mensagem antiga citava o termo mesmo quando o vazio veio do
  // filtro, sem busca nenhuma — "Nenhum produto bate com "".", que não diz nada ao operador.
  it('filtro sem resultado (sem busca) mostra mensagem sobre o filtro, não sobre um termo vazio', async () => {
    const user = userEvent.setup();
    renderEstoque();
    await screen.findByText('Protetor Solar');
    // O único produto do mock tem saldo 20 — "Sem estoque" zera a lista sem envolver a busca.
    await abrirFaceta(user, /Filtrar por situação/);
    await user.click(screen.getByRole('option', { name: /Sem estoque/ }));
    expect(urlAtual().getAll('situacao')).toEqual(['sem-estoque']);
    expect(screen.getByText('Nenhum produto encontrado com o filtro selecionado.')).toBeInTheDocument();
    expect(screen.queryByText(/bate com/)).not.toBeInTheDocument();
  });

  it('não renderiza nenhuma <table>', async () => {
    renderEstoque();
    await screen.findByText('Protetor Solar');
    expect(document.querySelectorAll('table')).toHaveLength(0);
  });

  // ADR-0219 F2: canais em erro com "Não publicado" escolhido — a escolha fica na URL (view não se perde), sai do
  // filtro (lista inteira, nunca vazia por falta de dado), a opção perde o número e o aviso inline explica.
  it('canais em erro: "não publicado" fica na URL, suspenso (lista inteira), sem contagem e com aviso', async () => {
    const user = userEvent.setup();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(QK.canaisPorProduto, new Map());
    renderEstoque('/estoque', qc);
    await screen.findByText('Protetor Solar');
    await abrirFaceta(user, /Filtrar por situação/);
    await user.click(screen.getByRole('option', { name: /Não publicado/ }));
    await user.keyboard('{Escape}');
    expect(screen.getByText('Protetor Solar')).toBeInTheDocument(); // não publicado de fato

    fetchCanaisPorProdutoMock.mockRejectedValueOnce(new Error('falhou ao carregar canais'));
    await qc.refetchQueries({ queryKey: QK.canaisPorProduto });
    await waitFor(() => expect(screen.getByText(/não foi possível carregar os canais/i)).toBeInTheDocument());
    expect(urlAtual().getAll('situacao')).toEqual(['nao-publicado']);
    expect(screen.getByText('Protetor Solar')).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
    await abrirFaceta(user, /Situação: Não publicado/);
    expect(screen.getByRole('option', { name: /Não publicado/ }).textContent).not.toMatch(/\d/);
    expect(screen.getByRole('option', { name: /Sem estoque/ }).textContent).toMatch(/0/);
  });

  it('canais carregando → prontos: o filtro passa a valer sem mexer na URL', async () => {
    let resolver!: (m: Map<string, string[]>) => void;
    fetchCanaisPorProdutoMock.mockImplementationOnce(() => new Promise((r) => { resolver = r; }));
    renderEstoque('/estoque?situacao=nao-publicado');
    await screen.findByText('Protetor Solar'); // suspenso enquanto carrega
    resolver(new Map([['00000004', ['mercado_livre']]]));
    await waitFor(() => expect(screen.getByText('Nenhum produto encontrado com o filtro selecionado.')).toBeInTheDocument());
    expect(urlAtual().toString()).toBe('situacao=nao-publicado');
  });

  // Achado 2026-08-21: o badge "Atualizando…" só sumia — sem toast nem invalidação da lista
  // expandida do card, o operador ficava sem saber se tinha dado certo (relato do Diego).
  it('família sai de "atualizando" sem virar erro: toast de sucesso + invalida a lista de variações do card', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    famRowsMock.mockReturnValue([{
      codigo_pai: '00000004', status: 'publicando', operacao: 'UPDATE', criado_em: '2026-08-21T10:00:00Z',
    }]);
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><Estoque /></MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('Atualizando…');

    // Simula o próximo tick do poll de 15s: a família já não está mais na lista de não-publicadas.
    famRowsMock.mockReturnValue([]);
    await qc.refetchQueries({ queryKey: QK.familiasNaoPublicadas });

    await waitFor(() => expect(screen.queryByText('Atualizando…')).not.toBeInTheDocument());
    expect(toast.success).toHaveBeenCalledWith('✓ "Protetor Solar" atualizado no Mercado Livre');
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: QK.variacoesEstoque('00000004') });
  });

  it('família sai de "atualizando" virando "erro": sem toast de sucesso (já tem o badge vermelho próprio)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    famRowsMock.mockReturnValue([{
      codigo_pai: '00000004', status: 'publicando', operacao: 'UPDATE', criado_em: '2026-08-21T10:00:00Z',
    }]);
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><Estoque /></MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('Atualizando…');

    // Data RELATIVA de propósito: `statusUpdatePorProduto` só marca 'erro' dentro de uma janela de
    // 7 dias (`SETE_DIAS_MS`, estoque-update-status.ts). Um timestamp cravado aqui é bomba-relógio —
    // o valor anterior ('2026-08-21T10:05:00Z') venceu em 28/08/2026 às 10:05 UTC e passou a
    // reprovar o CI de toda branch, sem ninguém ter mexido no Estoque.
    famRowsMock.mockReturnValue([{
      codigo_pai: '00000004', status: 'erro', operacao: 'UPDATE',
      criado_em: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    }]);
    await qc.refetchQueries({ queryKey: QK.familiasNaoPublicadas });

    await screen.findByText('Erro na última atualização');
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe('Estoque — filtros na URL, Exibição e views (ADR-0219 F2)', () => {
  afterEach(() => { viewsMock.lista = []; modulosMock.mockReturnValue({ data: ['estoque'], isLoading: false }); empresaFiscalMock.data = undefined; sessionStorage.clear(); });

  it('ordenação da URL reordena a lista; a fila do Fiscal segue a lista filtrada e ordenada', async () => {
    modulosMock.mockReturnValue({ data: ['estoque', 'fiscal'], isLoading: false });
    empresaFiscalMock.data = { regime_tributario: 'simples' };
    const original = resumoMock.produtos;
    const p = (codigoPai: string, nomePai: string, saldoTotal: number, fornecedor: string) =>
      ({ ...produto, codigoPai, nomePai, saldoTotal, fornecedor, familiaId: `fam-${codigoPai}`, ncm: null });
    resumoMock.produtos = [p('A', 'Alfa', 9, 'X'), p('B', 'Beta', 1, 'Y'), p('C', 'Gama', 3, 'X')];
    try {
      renderEstoque('/estoque?ord=saldo-asc&fornecedor=X');
      await screen.findByText('Gama');
      const nomes = screen.getAllByText(/^(Alfa|Beta|Gama)$/).map((e) => e.textContent);
      expect(nomes).toEqual(['Gama', 'Alfa']); // Beta (Y) fora; menor saldo primeiro
      expect(filaFiscal.atual).toEqual(['fam-C', 'fam-A']);
    } finally { resumoMock.produtos = original; }
  });

  it('clicar no título da coluna ordena; clicar de novo inverte (direção no nome do botão)', async () => {
    const user = userEvent.setup();
    const original = resumoMock.produtos;
    const p = (codigoPai: string, nomePai: string, saldoTotal: number) => ({ ...produto, codigoPai, nomePai, saldoTotal });
    resumoMock.produtos = [p('A', 'Alfa', 9), p('B', 'Beta', 1), p('C', 'Gama', 3)];
    try {
      renderEstoque();
      await screen.findByText('Gama');
      const nomes = () => screen.getAllByText(/^(Alfa|Beta|Gama)$/).map((e) => e.textContent);
      expect(nomes()).toEqual(['Alfa', 'Beta', 'Gama']);
      expect(screen.getByRole('button', { name: 'Produto, ordem crescente' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Disponibilidade/ })).toBeNull(); // mesma ordem do Saldo
      await user.click(screen.getByRole('button', { name: 'Saldo' }));
      expect(nomes()).toEqual(['Beta', 'Gama', 'Alfa']);
      await user.click(screen.getByRole('button', { name: 'Saldo, ordem crescente' }));
      expect(nomes()).toEqual(['Alfa', 'Gama', 'Beta']);
      await user.click(screen.getByRole('button', { name: 'Produto' }));
      await user.click(screen.getByRole('button', { name: 'Produto, ordem crescente' }));
      expect(nomes()).toEqual(['Gama', 'Beta', 'Alfa']);
    } finally { resumoMock.produtos = original; }
  });

  it('canais em erro com produto publicado: ele volta à lista (filtro suspenso), URL intacta', async () => {
    const original = resumoMock.produtos;
    resumoMock.produtos = [produto, { ...produto, codigoPai: '00000009', nomePai: 'Publicado X', mlItemId: 'MLB9' }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(QK.canaisPorProduto, new Map());
    try {
      renderEstoque('/estoque?situacao=nao-publicado', qc);
      await screen.findByText('Protetor Solar');
      expect(screen.queryByText('Publicado X')).toBeNull();
      fetchCanaisPorProdutoMock.mockRejectedValueOnce(new Error('falhou'));
      await qc.refetchQueries({ queryKey: QK.canaisPorProduto });
      await screen.findByText('Publicado X');
      expect(urlAtual().toString()).toBe('situacao=nao-publicado');
      expect(screen.queryByRole('button', { name: /^Limpar$/ })).toBeNull(); // suspenso não é filtro ativo
      expect(screen.getByRole('button', { name: /Situação: Não publicado \(suspenso\)/ })).toBeInTheDocument();
    } finally { resumoMock.produtos = original; }
  });

  it('fiscal sem o módulo: esvaziar as visíveis ou trocar o operador não apaga o valor oculto', async () => {
    const user = userEvent.setup();
    renderEstoque('/estoque?situacao=fiscal-pendente&situacao=sem-estoque');
    await screen.findByText(/Nenhum produto encontrado/);
    await abrirFaceta(user, /Situação: Sem estoque/);
    await user.click(screen.getByRole('option', { name: /Sem estoque/ }));
    expect(urlAtual().getAll('situacao')).toEqual(['fiscal-pendente']);
    await user.click(screen.getByRole('button', { name: 'não é' }));
    expect(urlAtual().getAll('situacao')).toEqual(['fiscal-pendente']);
  });

  it('fiscal sem o módulo: opção oculta e valor da URL preservado ao marcar outra situação', async () => {
    const user = userEvent.setup();
    renderEstoque('/estoque?situacao=fiscal-pendente');
    await screen.findByText('Protetor Solar'); // ignorado: lista inteira
    await abrirFaceta(user, /Filtrar por situação/);
    expect(screen.queryByRole('option', { name: /Fiscal pendente/ })).toBeNull();
    await user.click(screen.getByRole('option', { name: /Sem estoque/ }));
    expect(urlAtual().getAll('situacao').sort()).toEqual(['fiscal-pendente', 'sem-estoque']);
  });

  it('fiscal com regime carregando: opção marcada sem número e filtro suspenso', async () => {
    const user = userEvent.setup();
    modulosMock.mockReturnValue({ data: ['estoque', 'fiscal'], isLoading: false });
    renderEstoque('/estoque?situacao=fiscal-pendente');
    await screen.findByText('Protetor Solar');
    await abrirFaceta(user, /Situação: Fiscal pendente/);
    const op = screen.getByRole('option', { name: /Fiscal pendente/ });
    expect(op).toHaveAttribute('aria-checked', 'true');
    expect(op.textContent).not.toMatch(/\d/);
  });

  it('fornecedor facetado com contagem; Limpar apaga busca e facetas e mantém ordenação e view', async () => {
    const user = userEvent.setup();
    viewsMock.lista = [{ id: 'v1', nome: 'Minha', favorita: false, config: { v: 1, q: 'ord=recente', exibicao: { ordem: ['skus', 'saldo', 'disponibilidade', 'canais'], ocultas: [] } } }];
    renderEstoque('/estoque?view=v1&ord=recente&q=protetor');
    await screen.findByText('Protetor Solar');
    await abrirFaceta(user, /Filtrar por fornecedor/);
    expect(screen.getByRole('option', { name: /Eucerin/ }).textContent).toMatch(/1/);
    await user.click(screen.getByRole('option', { name: /Eucerin/ }));
    await user.keyboard('{Escape}');
    expect(urlAtual().getAll('fornecedor')).toEqual(['Eucerin']);
    await user.click(screen.getByRole('button', { name: /^Limpar$/ }));
    expect(urlAtual().toString()).toBe('view=v1&ord=recente');
    expect(screen.getByPlaceholderText(/Buscar por nome/)).toHaveValue('');
  });

  it('/estoque puro abre a favorita; q fica fora da view', async () => {
    viewsMock.lista = [{ id: 'fav', nome: 'Sem estoque', favorita: true, config: { v: 1, q: 'situacao=sem-estoque', exibicao: { ordem: ['skus', 'saldo', 'disponibilidade', 'canais'], ocultas: [] } } }];
    renderEstoque('/estoque?q=protetor');
    await waitFor(() => expect(urlAtual().get('view')).toBe('fav'));
    expect(urlAtual().getAll('situacao')).toEqual(['sem-estoque']);
    expect(urlAtual().get('q')).toBe('protetor');
  });

  it('Exibição: ocultar Canais tira a coluna do cabeçalho', async () => {
    const user = userEvent.setup();
    renderEstoque();
    await screen.findByText('Protetor Solar');
    expect(screen.getByText('Canais')).toBeInTheDocument();
    expect(screen.getByText('Disponibilidade')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Exibição/ }));
    await user.click(screen.getByRole('switch', { name: 'Mostrar coluna Canais' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByText('Canais')).toBeNull();
  });
});

describe('Estoque — "Cadastrar com grade" no menu do Cadastrar produto (spec 2026-09-19 §1)', () => {
  afterEach(() => tiposProdutoMock.mockReturnValue({ data: [] }));

  it('org SEM tipo de produto habilitado não vê o menu de grade', () => {
    tiposProdutoMock.mockReturnValue({ data: [] });
    renderEstoque();
    expect(screen.getByRole('button', { name: /Cadastrar produto/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mais formas de cadastrar/ })).not.toBeInTheDocument();
  });

  it('org COM roupa habilitado vê o Cadastrar produto e a seta do menu', () => {
    tiposProdutoMock.mockReturnValue({ data: ['roupa'] });
    renderEstoque();
    expect(screen.getByRole('button', { name: /^Cadastrar produto$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Mais formas de cadastrar/ })).toBeInTheDocument();
  });

  it('escolher "Cadastrar com grade" no menu abre o dialog de grade', async () => {
    tiposProdutoMock.mockReturnValue({ data: ['roupa'] });
    const user = userEvent.setup();
    renderEstoque();
    await user.click(screen.getByRole('button', { name: /Mais formas de cadastrar/ }));
    await user.click(await screen.findByRole('menuitem', { name: /Cadastrar com grade/ }));
    expect(screen.getByRole('dialog')).toHaveTextContent(/grade/i);
  });
});

describe('Estoque — pacote do contador por tipo de pessoa', () => {
  afterEach(() => { tipoPessoaMock.mockReset(); tipoPessoaMock.mockReturnValue({ data: 'pj' }); });

  it('org PJ vê o pacote do contador', async () => {
    renderEstoque();
    await screen.findByText('Protetor Solar');
    expect(screen.getByText('Pacote do contador')).toBeInTheDocument();
  });

  it('org PF não vê o pacote do contador', async () => {
    tipoPessoaMock.mockReturnValue({ data: 'pf' });
    renderEstoque();
    await screen.findByText('Protetor Solar');
    expect(screen.queryByText('Pacote do contador')).not.toBeInTheDocument();
  });

  it('tipo de pessoa ainda desconhecido não mostra o pacote', async () => {
    tipoPessoaMock.mockReturnValue({ data: undefined });
    renderEstoque();
    await screen.findByText('Protetor Solar');
    expect(screen.queryByText('Pacote do contador')).not.toBeInTheDocument();
  });
});

describe('Estoque — portas de entrada da Reposição (ADR-0207)', () => {
  afterEach(() => { modulosMock.mockReturnValue({ data: ['estoque'], isLoading: false }); reposicaoEnabled.length = 0; reposicaoNaoRepor = []; });

  it('sem o módulo: nem botão, nem selo, nem leitura da Reposição', async () => {
    renderEstoque();
    await screen.findByText('Protetor Solar');
    expect(screen.queryByRole('link', { name: /Reposição/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Ruptura/ })).not.toBeInTheDocument();
    expect(reposicaoEnabled.some(Boolean)).toBe(false);
  });

  it('com o módulo: botão "Reposição" no cabeçalho e selo que leva a ?produto=', async () => {
    modulosMock.mockReturnValue({ data: ['estoque', 'reposicao'], isLoading: false });
    renderEstoque();
    await screen.findByText('Protetor Solar');
    expect(screen.getByRole('link', { name: 'Reposição' })).toHaveAttribute('href', '/reposicao');
    // Dois selos: um por faixa de largura (celular embaixo do nome; o outro some via CSS).
    const selos = screen.getAllByRole('link', { name: /Ruptura/ });
    expect(selos).toHaveLength(2);
    for (const selo of selos) expect(selo).toHaveAttribute('href', '/reposicao?produto=00000004');
    // Selo é indicativo: cache de 5 min no Estoque, sem refazer o cálculo a cada minuto.
    expect(reposicaoStale).toContain(5 * 60_000);
  });

  it('produto com marca de produto (fora de linha): sem pílula de urgência; só com marca de cor, a pílula fica', async () => {
    modulosMock.mockReturnValue({ data: ['estoque', 'reposicao'], isLoading: false });
    reposicaoNaoRepor = [{ id: 'nr-f', escopo: 'familia', codigoPai: '00000004', codigo: null, cor: null }];
    renderEstoque();
    await screen.findByText('Protetor Solar');
    expect(screen.queryByRole('link', { name: /Ruptura/ })).not.toBeInTheDocument();
    expect(screen.getAllByText('Fora de linha').length).toBeGreaterThan(0);
    cleanup();
    reposicaoNaoRepor = [{ id: 'nr-c', escopo: 'cor', codigoPai: '00000004', codigo: null, cor: 'Azul' }];
    renderEstoque();
    await screen.findByText('Protetor Solar');
    expect(screen.getAllByRole('link', { name: /Ruptura/ })).toHaveLength(2);
  });

  it('saldo recarregado (entrada, ajuste, nota…) invalida a Reposição: selo de Ruptura não fica velho', async () => {
    modulosMock.mockReturnValue({ data: ['estoque', 'reposicao'], isLoading: false });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><Estoque /></MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('Protetor Solar');
    // 1ª carga não invalida (a Reposição já está buscando junto).
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ['reposicao'] });

    // O que o DialogEntrada faz no onSuccess.
    await qc.invalidateQueries({ queryKey: QK.produtosEstoqueResumo });
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['reposicao'] }));
  });
});
