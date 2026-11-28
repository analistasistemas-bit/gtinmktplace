import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { toast } from 'sonner';
import Estoque from '../Estoque';
import { QK } from '@/lib/queries';
import type { ProdutoEstoqueResumo, ResumoEstoqueRpc } from '@/lib/produtos-saldo';
import type { FamiliaStatusRow } from '@/lib/estoque-update-status';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

// `typeof import(...)` em vez de `import type { filtrarProdutos as X }`: importar um VALOR sob
// `import type` não produz um tipo utilizável em `Parameters<X>`/`ReturnType<X>` — TS recusa com
// "refers to a value, but is being used as a type" (pedindo `typeof X`, que aqui já nasce certo).
type FiltrarProdutosFn = (typeof import('@/lib/produtos-saldo-filtro'))['filtrarProdutos'];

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

// Achado 3 (revisão de baixas): spy que delega pro real `filtrarProdutos`, mas grava os
// argumentos de CADA chamada — inclusive a do render que acontece ANTES do useEffect de reset
// rodar. É essa história de chamadas, não o DOM num instante específico, que prova
// deterministicamente se o `filtro` usado nesse render já veio corrigido (sem depender de
// vencer a corrida contra o efeito, que o React já roda em lote nos testes).
// `vi.hoisted` guarda o mock isolado da variável interna do módulo mockado: o factory pega o
// `filtrarProdutos` ORIGINAL de `orig()` (não do módulo já mockado, senão a implementação
// chamaria a si mesma e estouraria a pilha).
const { filtrarProdutosMock } = vi.hoisted(() => ({
  filtrarProdutosMock: vi.fn<FiltrarProdutosFn>(),
}));
vi.mock('@/lib/produtos-saldo-filtro', async (orig) => {
  const mod = await orig<typeof import('@/lib/produtos-saldo-filtro')>();
  filtrarProdutosMock.mockImplementation((...args: Parameters<typeof mod.filtrarProdutos>) => mod.filtrarProdutos(...args));
  return { ...mod, filtrarProdutos: filtrarProdutosMock };
});

function renderEstoque() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter><Estoque /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Estoque', () => {
  afterEach(() => {
    fetchCanaisPorProdutoMock.mockReset();
    fetchCanaisPorProdutoMock.mockImplementation(() => Promise.resolve(new Map()));
    famRowsMock.mockReset();
    famRowsMock.mockReturnValue([]);
    vi.mocked(toast.success).mockReset();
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
    await user.click(screen.getByRole('button', { name: 'Sem estoque' }));
    expect(screen.getByText('Nenhum produto encontrado com o filtro selecionado.')).toBeInTheDocument();
    expect(screen.queryByText(/bate com/)).not.toBeInTheDocument();
  });

  it('não renderiza nenhuma <table>', async () => {
    renderEstoque();
    await screen.findByText('Protetor Solar');
    expect(document.querySelectorAll('table')).toHaveLength(0);
  });

  // Achado 2 (revisão final, guarda que a spec §7 já exigia): isLoading e isError da query de
  // canais eram colapsados num único booleano — a UI mostrava a mensagem de ERRO durante o
  // estado transitório de loading, o que é factualmente falso.
  it('canais em erro: opção "não publicado" fica desabilitada, o erro aparece, e uma seleção prévia cai para "todos" com aviso', async () => {
    const user = userEvent.setup();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // Semeia a query já resolvida, para poder selecionar "não publicado" antes de forçar o erro
    // — a opção fica desabilitada durante loading/erro, então só dá pra clicar nela com sucesso.
    qc.setQueryData(QK.canaisPorProduto, new Map());
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><Estoque /></MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('Protetor Solar');

    await user.click(screen.getByRole('button', { name: 'Não publicado' }));
    expect(screen.getByRole('button', { name: 'Não publicado' })).toHaveAttribute('data-variant', 'secondary');

    fetchCanaisPorProdutoMock.mockRejectedValueOnce(new Error('falhou ao carregar canais'));
    await qc.refetchQueries({ queryKey: QK.canaisPorProduto });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Não publicado' })).toBeDisabled();
    });
    expect(screen.getByText(/não foi possível carregar os canais/i)).toBeInTheDocument();
    // Caiu de volta para "todos" — a seleção anterior não sobrevive a um filtro que a UI sabe
    // que responderia errado.
    expect(screen.getByRole('button', { name: 'Todos' })).toHaveAttribute('data-variant', 'secondary');
  });

  // Achado 3 (revisão de baixas): o useEffect que reseta `filtro` para 'todos' quando os canais
  // ficam indisponíveis só se aplica no PRÓXIMO render — sem um `filtroEfetivo` calculado no
  // render atual, a MESMA chamada de `filtrarProdutos` que dispara logo que a query de canais
  // erra ainda usaria `filtro: 'nao-publicado'` com `canaisPorProduto: undefined`, e a lista
  // apareceria vazia por um frame (mesmo havendo produtos) até o efeito corrigir o state.
  //
  // Testar Library com act()/waitFor não prova ausência de flash de forma confiável: o React
  // já lida com passive effects em lote nos testes, então checar o DOM depois de um `waitFor`
  // não garante que a checagem aconteceu ANTES do efeito rodar. Em vez de correr essa corrida,
  // o teste inspeciona o HISTÓRICO de chamadas de `filtrarProdutos` (spy que delega pro real) —
  // nenhuma delas, nem a que roda no exato render em que a query vira erro, pode combinar
  // `filtro: 'nao-publicado'` com `canaisPorProduto: undefined`. Essa combinação é precisamente
  // a que produz lista vazia (ver `produtoPublicado`, que assume "publicado" com canais
  // indisponíveis).
  it('canais falham com "não publicado" selecionado: nenhuma chamada de filtrarProdutos combina o filtro velho com canais indisponíveis (sem flash de lista vazia)', async () => {
    const user = userEvent.setup();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(QK.canaisPorProduto, new Map());
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><Estoque /></MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('Protetor Solar');
    await user.click(screen.getByRole('button', { name: 'Não publicado' }));

    filtrarProdutosMock.mockClear();
    fetchCanaisPorProdutoMock.mockRejectedValueOnce(new Error('falhou ao carregar canais'));
    await qc.refetchQueries({ queryKey: QK.canaisPorProduto });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Não publicado' })).toBeDisabled();
    });

    const chamadasComCanaisIndisponiveis = filtrarProdutosMock.mock.calls.filter(
      ([, opts]) => opts.canaisPorProduto === undefined,
    );
    expect(chamadasComCanaisIndisponiveis.length).toBeGreaterThan(0);
    for (const [, opts] of chamadasComCanaisIndisponiveis) {
      expect(opts.filtro).not.toBe('nao-publicado');
    }
    // E a lista de fato não fica vazia no estado final.
    expect(screen.getByText('Protetor Solar')).toBeInTheDocument();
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

describe('Estoque — botão "Cadastrar com grade" (spec 2026-09-19 §1)', () => {
  afterEach(() => tiposProdutoMock.mockReturnValue({ data: [] }));

  it('org SEM tipo de produto habilitado não vê o botão', () => {
    tiposProdutoMock.mockReturnValue({ data: [] });
    renderEstoque();
    expect(screen.getByRole('button', { name: /Cadastrar produto/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cadastrar com grade/ })).not.toBeInTheDocument();
  });

  it('org COM roupa habilitado vê os dois botões, lado a lado', () => {
    tiposProdutoMock.mockReturnValue({ data: ['roupa'] });
    renderEstoque();
    expect(screen.getByRole('button', { name: /Cadastrar produto/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cadastrar com grade/ })).toBeInTheDocument();
  });

  it('clicar abre o dialog de grade, não o de cadastro normal', async () => {
    tiposProdutoMock.mockReturnValue({ data: ['roupa'] });
    const user = userEvent.setup();
    renderEstoque();
    await user.click(screen.getByRole('button', { name: /Cadastrar com grade/ }));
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
