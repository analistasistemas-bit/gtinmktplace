import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ROTULO_GRADE, ROTULO_GENERO } from '@/lib/tamanhos';
import { abrirSelect, escolherNoSelect as escolherNoSelectBase } from '@/test/select';
import userEvent from '@testing-library/user-event';
import { supabase } from '@/lib/supabase';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { DialogCadastroGrade } from '../dialog-cadastro-grade';

// ADR-0187: consulta oficial de NCM. Padrão: todo código existe e vigora, menos 75937727 (inexistente).
vi.mock('@/hooks/useConfiguracoes', async (orig) => ({ ...(await orig<object>()), usePisoPlanilha: () => ({ data: 'liquido' }) }));
function rpcNcmPadrao(fn: string, args: { p_codigos: string[] }) {
  if (fn !== 'ncm_consultar') return Promise.resolve({ data: null, error: null });
  return Promise.resolve({
    data: args.p_codigos.filter((c) => c !== '75937727').map((c) => ({ codigo: c, descricao: 'Descrição oficial', vigente: true })),
    error: null,
  });
}

const cadastrarProdutoMock = vi.fn();
const toastMock = vi.hoisted(() => ({ warning: vi.fn(), error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), toastMock) }));
vi.mock('@/lib/produtos-saldo', () => ({
  cadastrarProduto: (...a: unknown[]) => cadastrarProdutoMock(...a),
  uploadFotoProduto: vi.fn().mockResolvedValue(undefined),
  ProdutoJaExisteError: class extends Error {},
  CadastroResultadoAmbiguoError: class extends Error {},
}));
// Emenda D-7 do ADR-0197: a existência do CEST tem teste próprio (etapa-fiscal-form); aqui todo CEST existe.
vi.mock('@/hooks/useCestOficial', async (orig) => ({
  ...(await orig<typeof import('@/hooks/useCestOficial')>()),
  useCestExiste: (cest: string) => (/^\d{7}$/.test(cest) ? 'ok' : 'vazio'),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: 'user-1' } } }) },
    rpc: vi.fn(),
    functions: { invoke: vi.fn().mockResolvedValue({ data: null, error: null }) },
  },
}));
vi.mock('@/stores/support-store', () => ({
  effectiveOrgId: () => 'org-1', canWrite: () => true,
  useSupportStore: { getState: () => ({ context: null }) },
}));
vi.mock('@/hooks/useUploadLote', () => ({ storageOwnerForUpload: () => 'owner-1' }));
const modulosMock = vi.fn(() => ({ data: [] as string[], isLoading: false }));
vi.mock('@/hooks/useModulosHabilitados', () => ({ useModulosHabilitados: () => modulosMock() }));
const tiposProdutoMock = vi.fn(() => ({ data: ['roupa'] as string[] }));
vi.mock('@/hooks/useTiposProdutoHabilitados', () => ({
  useTiposProdutoHabilitados: () => tiposProdutoMock(),
}));

// ADR-0188: marca própria da org (padrão: sem marca própria).
const marcaOrgMock = vi.fn(() => ({ data: undefined as { marca_propria: boolean; marca_padrao: string | null } | undefined }));
vi.mock('@/hooks/useMarcaOrg', () => ({ useMarcaOrg: () => marcaOrgMock() }));
vi.mock('@/hooks/useFornecedoresOrg', () => ({ useFornecedoresOrg: () => ({ data: [] }) }));

function renderGrade(onFechar = () => {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter><DialogCadastroGrade aberto onFechar={onFechar} /></MemoryRouter>
    </QueryClientProvider>,
  );
}

const ROTULOS: Record<string, string> = { ...ROTULO_GRADE, ...ROTULO_GENERO };
const escolherNoSelect = (user: ReturnType<typeof userEvent.setup>, rotulo: RegExp, valor: string) =>
  escolherNoSelectBase(user, rotulo, valor, ROTULOS);

// Trava de 2026-10-19: peso e medidas da embalagem são obrigatórios no cadastro manual.
async function preencherEmbalagem(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Peso'), '250');
  await user.type(screen.getByLabelText('Altura'), '4');
  await user.type(screen.getByLabelText('Largura'), '20');
  await user.type(screen.getByLabelText('Comprimento'), '30');
}

async function escolherGrade(user: ReturnType<typeof userEvent.setup>, grade: string) {
  await escolherNoSelect(user, /^Grade de tamanhos/i, grade);
}

afterEach(() => { cleanup(); vi.clearAllMocks(); marcaOrgMock.mockReturnValue({ data: undefined }); tiposProdutoMock.mockReturnValue({ data: ['roupa'] }); });

describe('DialogCadastroGrade — passo 0 (escolha do tipo)', () => {
  it('org com 1 tipo pula o passo 0 e já mostra o cabeçalho', () => {
    renderGrade();
    expect(screen.queryByRole('button', { name: 'Calçado' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nome')).toBeInTheDocument();
  });

  // O dialog fica MONTADO permanentemente em Estoque.tsx e `useTiposProdutoHabilitados` é
  // react-query: o primeiro render acontece com `data === undefined`. Um `useState` inicializado
  // de `tipos[0]` congelaria `null` e a org de 1 tipo ficaria num passo 0 vazio pra sempre. Os
  // outros testes deste arquivo NÃO pegam isso — o mock devolve dado síncrono (mesmo padrão do
  // incidente ADR-0129, "mock não basta"). Este é o único que reproduz a query chegando depois.
  it('tipo que chega DEPOIS do primeiro render ainda pula o passo 0', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // FUNÇÃO, não constante: `rerender` com o MESMO objeto de elemento aciona o bail-out do
    // React e o componente nem reexecuta — o teste passaria sem provar nada.
    const arvore = () => (
      <QueryClientProvider client={qc}>
        <MemoryRouter><DialogCadastroGrade aberto onFechar={() => {}} /></MemoryRouter>
      </QueryClientProvider>
    );
    tiposProdutoMock.mockReturnValue({ data: undefined as unknown as string[] });
    const { rerender } = render(arvore());
    expect(screen.queryByLabelText('Nome')).not.toBeInTheDocument();
    // A query resolve. Com o tipo DERIVADO o passo 0 some sozinho; com `useState(tipos[0])`
    // o state continua `null` e a tela fica presa num passo 0 sem botão nenhum.
    tiposProdutoMock.mockReturnValue({ data: ['roupa'] });
    rerender(arvore());
    expect(screen.getByLabelText('Nome')).toBeInTheDocument();
  });

  it('org com os 2 tipos escolhe entre Roupa e Calçado antes de tudo', async () => {
    tiposProdutoMock.mockReturnValue({ data: ['roupa', 'calcado'] });
    const user = userEvent.setup();
    renderGrade();
    expect(screen.queryByLabelText('Nome')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Calçado' }));
    expect(screen.getByLabelText('Nome')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '42' })).toBeInTheDocument();
  });

  it('trocar o tipo com linhas já geradas pede confirmação e reseta a seleção', async () => {
    tiposProdutoMock.mockReturnValue({ data: ['roupa', 'calcado'] });
    const user = userEvent.setup();
    renderGrade();
    await user.click(screen.getByRole('button', { name: 'Roupa' }));
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('button', { name: 'GTIN' }));
    await user.type(screen.getByLabelText('GTIN de Preto · P'), '789');

    await user.click(screen.getByRole('button', { name: 'Trocar tipo' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Trocar mesmo assim/i }));
    await user.click(screen.getByRole('button', { name: 'Calçado' }));
    // A troca de tipo reseta a matriz para o modo padrão (Estoque) junto com as linhas.
    expect(screen.queryByLabelText('Estoque inicial de Preto · P')).not.toBeInTheDocument();
  });
});

describe('DialogCadastroGrade — passo 2 (seleção) reconcilia a grade', () => {
  it('marcar cor e tamanho gera as linhas na hora, sem botão "Gerar"', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    // `/·/` sozinho NÃO serve: o título do dialog é `Cadastrar … · etapa N de M` (mesmo padrão
    // de `dialog-cadastro-produto.tsx:447-450`), então o seletor casaria com o título e o teste
    // falharia por um motivo que não tem nada a ver com a grade. Ancorar na cor real.
    // só cor ainda não gera linha
    expect(screen.queryByLabelText(/^Estoque inicial de Preto · /)).not.toBeInTheDocument();
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('checkbox', { name: 'M' }));
    expect(screen.getByLabelText('Estoque inicial de Preto · P')).toBeInTheDocument();
    expect(screen.getByLabelText('Estoque inicial de Preto · M')).toBeInTheDocument();
  });

  it('marcar mais uma cor ACRESCENTA linhas sem apagar o que já foi digitado', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('button', { name: 'GTIN' }));
    await user.type(screen.getByLabelText('GTIN de Preto · P'), '7891234');
    await user.click(screen.getByRole('checkbox', { name: 'Branco' }));
    expect(screen.getByLabelText('GTIN de Preto · P')).toHaveValue('7891234');
    expect(screen.getByLabelText('GTIN de Branco · P')).toBeInTheDocument();
  });

  it('desmarcar cor de linha AINDA VAZIA remove direto, sem confirmação', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Estoque inicial de Preto · P')).not.toBeInTheDocument();
  });

  it('desmarcar cor com dado digitado pede confirmação antes de apagar', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.type(screen.getByLabelText('Estoque inicial de Preto · P'), '3');
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByLabelText('Estoque inicial de Preto · P')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Remover mesmo assim/i }));
    expect(screen.queryByLabelText('Estoque inicial de Preto · P')).not.toBeInTheDocument();
  });

  it('remover linha na mão mantém a grade parcial — não volta sozinha', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('checkbox', { name: 'M' }));
    await user.click(screen.getByRole('button', { name: 'Remover Preto · P' }));
    await user.click(screen.getByRole('checkbox', { name: 'Branco' }));
    expect(screen.queryByLabelText('Estoque inicial de Preto · P')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Estoque inicial de Branco · P')).toBeInTheDocument();
  });

  // Ciclo completo: remover, ver o "+", reincluir. A reinclusão limpa a chave de `removidas`, e
  // o efeito de reconciliação recria a linha — com GTIN/estoque em branco, porque é uma linha
  // nova, não a antiga ressuscitada.
  it('reincluir pelo "+" devolve a combinação removida', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('checkbox', { name: 'M' }));
    await user.click(screen.getByRole('button', { name: 'Remover Preto · P' }));
    expect(screen.queryByLabelText('Estoque inicial de Preto · P')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reincluir Preto · P' }));
    expect(screen.getByLabelText('Estoque inicial de Preto · P')).toBeInTheDocument();
    expect(screen.getByLabelText('Estoque inicial de Preto · P')).toHaveValue('');
  });

  it('desmarcar a cor inteira e remarcar LIMPA a exclusão manual', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('checkbox', { name: 'M' }));
    await user.click(screen.getByRole('button', { name: 'Remover Preto · P' }));
    await user.click(screen.getByRole('checkbox', { name: 'Preto' })); // desmarca o eixo inteiro
    await user.click(screen.getByRole('checkbox', { name: 'Preto' })); // remarca
    expect(screen.getByLabelText('Estoque inicial de Preto · P')).toBeInTheDocument();
  });

  it('chip que estouraria 60 fica desabilitado em vez de falhar depois', async () => {
    const user = userEvent.setup();
    renderGrade();
    // Consultas ESCOPADAS ao seletor de cor/tamanho, só neste teste — mesmos papéis e mesmos
    // nomes acessíveis dos outros, só que sem varrer o documento inteiro. Este é o único teste
    // que leva a grade ao teto de 60 linhas (~1.500 nós), e o custo de uma consulta de
    // testing-library cresce com o TAMANHO DO CONTAINER, não com o número de alvos: medido no
    // `screen`, o mesmo `getByRole('checkbox')` custa 6ms com a grade vazia e 2,5s com 60 linhas
    // (~20s só de consulta no teste inteiro, acima do timeout padrão de 5s — e o estouro ainda
    // vazava para o teste seguinte, porque as interações pendentes continuam rodando depois do
    // `cleanup()`). O clique em si é plano (~35ms) o tempo todo: não é lentidão do componente.
    const seletor = within(screen.getByText('Cores e tamanhos').parentElement!);
    await escolherGrade(user, 'letras');
    for (const t of ['P', 'M', 'G', 'GG']) await user.click(seletor.getByRole('checkbox', { name: t }));
    for (const c of ['Preto', 'Branco', 'Cinza', 'Azul Marinho', 'Azul Royal',
      'Vermelho', 'Verde Bandeira', 'Amarelo', 'Rosa', 'Roxo', 'Marrom', 'Bege']) {
      await user.click(seletor.getByRole('checkbox', { name: c }));
    }
    // 12 cores × 4 tamanhos = 48. Três cores a mais levam a 15 × 4 = 60, exatamente no teto.
    await user.type(seletor.getByLabelText('Nova cor'), 'Verde Musgo{Enter}');
    await user.type(seletor.getByLabelText('Nova cor'), 'Vinho{Enter}');
    await user.type(seletor.getByLabelText('Nova cor'), 'Laranja{Enter}');
    // Escopo na matriz pelo MESMO motivo do `seletor` acima: com 60 células, uma consulta medida
    // no `screen` varre o documento inteiro. `getByLabelText` não varre papéis (ao contrário de
    // `getByRole('table')`/`rowheader`, que custaram 2,5s por chamada neste teste).
    const grade = within(screen.getByText('Grade').parentElement!.parentElement!);
    expect(grade.getByLabelText('Estoque inicial de Laranja · GG')).toBeInTheDocument();
    // A 16ª cor estouraria (64). O botão trava MESMO com texto válido digitado — sem o texto
    // ele já estaria desabilitado por `!novaCor.trim()` e o teste não provaria nada.
    await user.type(seletor.getByLabelText('Nova cor'), 'Caqui');
    expect(seletor.getByRole('button', { name: 'Adicionar cor' })).toBeDisabled();
  });

  it('Enter no campo de nova cor não passa por cima do teto de 60 (achado da revisão final)', async () => {
    const user = userEvent.setup();
    renderGrade();
    const seletor = within(screen.getByText('Cores e tamanhos').parentElement!);
    await escolherGrade(user, 'letras');
    for (const t of ['P', 'M', 'G', 'GG']) await user.click(seletor.getByRole('checkbox', { name: t }));
    for (const c of ['Preto', 'Branco', 'Cinza', 'Azul Marinho', 'Azul Royal',
      'Vermelho', 'Verde Bandeira', 'Amarelo', 'Rosa', 'Roxo', 'Marrom', 'Bege']) {
      await user.click(seletor.getByRole('checkbox', { name: c }));
    }
    // 12 cores × 4 tamanhos = 48. Três a mais leva a 15 × 4 = 60, exatamente no teto.
    await user.type(seletor.getByLabelText('Nova cor'), 'Verde Musgo{Enter}');
    await user.type(seletor.getByLabelText('Nova cor'), 'Vinho{Enter}');
    await user.type(seletor.getByLabelText('Nova cor'), 'Laranja{Enter}');
    const grade = within(screen.getByText('Grade').parentElement!.parentElement!);
    expect(grade.getByLabelText('Estoque inicial de Laranja · GG')).toBeInTheDocument();
    // A 16ª cor pelo ENTER (não pelo clique no botão) é o caminho que o achado Important aponta
    // como buraco: `adicionarCorPersonalizada` era chamada direto no `onKeyDown`, sem checar
    // `bloquearNovaCor`. Precisa continuar recusada mesmo por este caminho.
    await user.type(seletor.getByLabelText('Nova cor'), 'Caqui{Enter}');
    expect(screen.queryByLabelText(/de Caqui · /)).not.toBeInTheDocument();
    // Mantida como `queryByText`: ela cobre o CHIP no seletor (falha diferente de "não existe
    // célula na matriz"), e a matriz não emite "Caqui" como texto em lugar nenhum.
    expect(screen.queryByText(/Caqui/)).not.toBeInTheDocument();
  });

  // Achado Important #2 da revisão final: `reincluirLinha` era o ÚNICO caminho que aumenta a
  // contagem de linhas sem consultar o teto. Com a grade exatamente em 60 (16 cores × 4 tamanhos
  // menos 4 células removidas na mão), o "+" de uma célula removida levava a 61.
  it('o "+" não passa por cima do teto de 60', async () => {
    const user = userEvent.setup();
    renderGrade();
    const seletor = within(screen.getByText('Cores e tamanhos').parentElement!);
    await escolherGrade(user, 'letras');
    for (const t of ['P', 'M', 'G', 'GG']) await user.click(seletor.getByRole('checkbox', { name: t }));
    for (const c of ['Preto', 'Branco', 'Cinza', 'Azul Marinho', 'Azul Royal',
      'Vermelho', 'Verde Bandeira', 'Amarelo', 'Rosa', 'Roxo', 'Marrom', 'Bege']) {
      await user.click(seletor.getByRole('checkbox', { name: c }));
    }
    // 15 cores × 4 = 60, no teto. Escopo idêntico ao dos outros testes de teto: com 60 células,
    // uma consulta medida no `screen` varre o documento inteiro (2,5s por chamada).
    await user.type(seletor.getByLabelText('Nova cor'), 'Verde Musgo{Enter}');
    await user.type(seletor.getByLabelText('Nova cor'), 'Vinho{Enter}');
    await user.type(seletor.getByLabelText('Nova cor'), 'Laranja{Enter}');
    const grade = () => within(screen.getByText('Grade').parentElement!.parentElement!);
    // Removendo 4 células a grade cai para 56 e abre espaço para a 16ª cor — é ASSIM que se chega
    // a 60 linhas COM exclusão pendente. Em qualquer outra ordem o chip da 16ª cor já bloqueia.
    for (const t of ['P', 'M', 'G', 'GG']) {
      await user.click(grade().getByRole('button', { name: `Remover Preto · ${t}` }));
    }
    await user.type(seletor.getByLabelText('Nova cor'), 'Caqui{Enter}');
    expect(grade().getByLabelText('Estoque inicial de Caqui · GG')).toBeInTheDocument();
    // 60 linhas + a reinclusão = 61. O "+" tem que recusar.
    await user.click(grade().getByRole('button', { name: 'Reincluir Preto · P' }));
    expect(grade().queryByLabelText('Estoque inicial de Preto · P')).not.toBeInTheDocument();
    expect(grade().getByRole('button', { name: 'Reincluir Preto · P' })).toBeInTheDocument();
  }, 40000);

  it('bloco "Foto por cor" lista cores em ordem alfabética (pt-BR), não na ordem de clique', async () => {
    const user = userEvent.setup();
    renderGrade();
    // Ordem de clique propositalmente NÃO alfabética.
    for (const cor of ['Vermelho', 'Branco', 'Preto']) {
      await user.click(screen.getByRole('checkbox', { name: cor }));
    }
    const bloco = within(screen.getByText('Foto por cor').parentElement!);
    const coresExibidas = bloco.getAllByLabelText(/^Foto da cor /).map((el) =>
      el.getAttribute('aria-label')!.replace(/^Foto da cor /, ''),
    );
    const esperado = [...coresExibidas].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    expect(coresExibidas).toEqual(esperado);
    expect(coresExibidas).toEqual(['Branco', 'Preto', 'Vermelho']);
  });

  it('matriz lista cores em ordem alfabética (pt-BR), não na ordem de clique', async () => {
    const user = userEvent.setup();
    renderGrade();
    for (const cor of ['Vermelho', 'Branco', 'Preto']) {
      await user.click(screen.getByRole('checkbox', { name: cor }));
    }
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    const grade = within(screen.getByText('Grade').parentElement!.parentElement!);
    const coresNaMatriz = grade.getAllByRole('rowheader')
      .map((e) => e.textContent)
      .filter((t) => t !== 'Total');
    expect(coresNaMatriz).toEqual(['Branco', 'Preto', 'Vermelho']);
  });

  // Ordem de CLIQUE nos TAMANHOS não pode virar ordem de COLUNA: `Set` preserva inserção, e sem
  // `ordenarEixos` marcar G antes de P produzia coluna G antes de P.
  it('ordem de clique nos tamanhos não decide colunas — a ordem canônica decide', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'G' }));
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    expect(screen.getAllByRole('columnheader').map((e) => e.textContent))
      .toEqual(['Cor', 'P', 'G', 'Total']);
  });
});

describe('DialogCadastroGrade — herança de campo', () => {
  it('preço do cabeçalho aparece resumido em toda linha sem override', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('button', { name: 'Preço' }));
    expect(screen.getByLabelText('Preço mínimo (líquido) de Preto · P')).toHaveValue('99,90');
  });

  it('mudar o cabeçalho propaga sozinho para quem não destravou', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.clear(screen.getByLabelText('Preço mínimo (líquido)'));
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '150');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('button', { name: 'Preço' }));
    expect(screen.getByLabelText('Preço mínimo (líquido) de Preto · P')).toHaveValue('150');
  });

  // Regra explícita do spec: apagar a célula até vazio NÃO volta a herdar — vira override ''.
  // Voltar a herdar é só por ação explícita. Sem este teste, "célula vazia herda de novo" seria
  // uma mudança de comportamento que a suíte inteira aprovaria em silêncio.
  it('esvaziar a célula vira override vazio, não volta a herdar', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('button', { name: 'Preço' }));
    const celula = screen.getByLabelText('Preço mínimo (líquido) de Preto · P');
    await user.clear(celula);
    expect(celula).toHaveValue('');
    // O botão de voltar ao herdado existe justamente porque o vazio NÃO volta sozinho.
    expect(screen.getByRole('button', {
      name: 'Voltar a herdar Preço mínimo (líquido) de Preto · P',
    })).toBeInTheDocument();
    await user.click(screen.getByRole('button', {
      name: 'Voltar a herdar Preço mínimo (líquido) de Preto · P',
    }));
    expect(screen.getByLabelText('Preço mínimo (líquido) de Preto · P')).toHaveValue('99,90');
  });
});

describe('DialogCadastroGrade — aviso de numeração não publicável', () => {
  beforeEach(() => tiposProdutoMock.mockReturnValue({ data: ['calcado'] }));

  it('aparece e some conforme o Gênero do cabeçalho', async () => {
    const user = userEvent.setup();
    renderGrade();
    await escolherNoSelect(user, /^Gênero/i, 'feminino');
    expect(screen.getAllByText(/não publica no Mercado Livre/).length).toBeGreaterThan(0);
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    // 45/46 publicam no masculino; só os pares continuam avisando.
    expect(screen.getAllByText(/não publica no Mercado Livre/)).toHaveLength(7);
  });
});

describe('DialogCadastroGrade — resumo antes de salvar', () => {
  it('conta SKUs, unidades, linhas sem foto e SKUs sem GTIN', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('checkbox', { name: 'M' }));
    await user.type(screen.getByLabelText('Estoque inicial de Preto · P'), '4');
    await user.click(screen.getByRole('button', { name: 'GTIN' }));
    await user.type(screen.getByLabelText('GTIN de Preto · P'), '7891234567895');
    expect(screen.getByText(/2 SKUs/)).toBeInTheDocument();
    expect(screen.getByText(/4 unidades/)).toBeInTheDocument();
    expect(screen.getByText(/2 sem foto/)).toBeInTheDocument();
    // Alimenta a decisão do operador ANTES de salvar: SKU sem GTIN é o que trava a publicação
    // depois, em categoria que o exige.
    expect(screen.getByText(/1 sem GTIN/)).toBeInTheDocument();
  });
});

// Desde 2026-11-15 o botão da etapa da grade nunca trava (Diego): com pendência, o clique leva
// ao primeiro campo faltante na ordem da tela, marca o campo e avisa por toast. Nada é salvo.
describe('DialogCadastroGrade — Avançar/Cadastrar sempre clicável leva ao campo pendente', () => {
  it('nome vazio: clique foca o Nome, avisa e não salva', async () => {
    const user = userEvent.setup();
    renderGrade();
    const botao = screen.getByRole('button', { name: 'Cadastrar' });
    expect(botao).toBeEnabled();
    await user.click(botao);
    expect(screen.getByLabelText('Nome')).toHaveFocus();
    expect(screen.getByLabelText('Nome')).toHaveAttribute('aria-invalid', 'true');
    expect(toastMock.warning).toHaveBeenCalledWith('Preencha o nome do produto.', { position: 'top-center' });
    expect(cadastrarProdutoMock).not.toHaveBeenCalled();
  });

  it('só o preço vazio: clique foca o Preço mínimo e mostra o erro ao lado', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    const preco = screen.getByLabelText('Preço mínimo (líquido)');
    expect(preco).toHaveFocus();
    expect(preco).toHaveAttribute('aria-invalid', 'true');
    expect(toastMock.warning).toHaveBeenCalledWith(expect.stringMatching(/^Preço mínimo \(líquido\) é obrigatório/), expect.anything());
    expect(cadastrarProdutoMock).not.toHaveBeenCalled();
  });

  // Trava de 2026-10-19: produto cadastrado sem peso/medidas não tinha tela para completar depois.
  it('sem peso e medidas da embalagem, explica em texto visível e o clique foca o Peso', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    expect(screen.getByText(/Preencha peso e medidas da embalagem — obrigatório em toda a grade/, { selector: 'span' }))
      .toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    expect(screen.getByLabelText('Peso')).toHaveFocus();
    expect(toastMock.warning).toHaveBeenCalledWith(expect.stringMatching(/^Peso: Obrigatório/), expect.anything());
  });

  // Com o cabeçalho vazio o motivo é o cabeçalho: texto genérico, sem listar os SKUs (listar os
  // 60 seria o muro vermelho de volta, em forma de texto).
  it('cabeçalho de preço vazio explica o bloqueio em texto visível, sem listar SKU', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    expect(screen.getByText(/obrigatório em toda a grade/i, { selector: 'span' }))
      .toBeInTheDocument();
    expect(screen.queryByText(/Preto · P/, { selector: 'span' })).not.toBeInTheDocument();
  });

  // Cabeçalho preenchido, o operador esvazia UMA célula: o aviso tem que NOMEAR o SKU e o foco
  // vai para a grade (a célula está numa aba da matriz).
  it('célula de preço esvaziada: aviso nomeia o SKU e o foco vai para a grade', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('checkbox', { name: 'M' }));
    await user.click(screen.getByRole('button', { name: 'Preço' }));
    await user.clear(screen.getByLabelText('Preço mínimo (líquido) de Preto · P'));
    // `selector: 'span'`: com regex, todo ancestral que CONTÉM o texto também casa.
    const motivo = screen.getByText(/Preto · P/, { selector: 'span' });
    expect(motivo.textContent).not.toMatch(/Preto · M/);
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    expect(toastMock.warning).toHaveBeenCalledWith(expect.stringMatching(/Preto · P/), expect.anything());
    expect(document.activeElement?.id).toBe('grade-matriz');
    expect(cadastrarProdutoMock).not.toHaveBeenCalled();
  });

  it('tudo preenchido: clique segue sem aviso', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    cadastrarProdutoMock.mockResolvedValueOnce(new Promise(() => {}));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    expect(toastMock.warning).not.toHaveBeenCalled();
    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalled());
  });
});

// Os testes abaixo buscam os campos do CABEÇALHO por `getByLabelText('Preço mínimo (líquido)')`
// e `getByLabelText('Peso')` — rótulo puro, sem sufixo de unidade e sem "de <cor> · <tamanho>".
// É a regra da Task 8 (`ROTULOS[campo].rotulo`): copiar o `aria-label` da linha aqui quebraria.
describe('DialogCadastroGrade — etapa fiscal (ADR-0135 D-9)', () => {
  beforeEach(() => {
    modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
    vi.mocked(supabase.rpc).mockImplementation(rpcNcmPadrao as never);
  });
  afterEach(() => modulosMock.mockReturnValue({ data: [], isLoading: false }));

  it('NCM inexistente mostra o erro e trava o Cadastrar; NCM oficial mostra a descrição', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '50');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('button', { name: 'Avançar' }));
    await escolherNoSelectBase(user, 'Origem fiscal (NF-e)', '0');
    await escolherNoSelectBase(user, 'CSOSN', '102');

    await user.type(screen.getByLabelText('NCM'), '75937727');
    expect(await screen.findByText('NCM 75937727 não existe na tabela oficial')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();

    await user.clear(screen.getByLabelText('NCM'));
    await user.type(screen.getByLabelText('NCM'), '62034900');
    expect(await screen.findByText(/^6203\.49\.00 — /)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();
  });

  it('falha na consulta do NCM: avisa e trava o Cadastrar', async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: null, error: { message: 'boom' } } as never);
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '50');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('button', { name: 'Avançar' }));
    await escolherNoSelectBase(user, 'Origem fiscal (NF-e)', '0');
    await escolherNoSelectBase(user, 'CSOSN', '102');
    await user.type(screen.getByLabelText('NCM'), '62034900');
    expect(await screen.findByText('Não foi possível verificar o NCM')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
  });

  it('com o módulo fiscal, o passo fiscal existe e a numeração de etapas cresce', async () => {
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '50');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('button', { name: 'Avançar' }));
    expect(screen.getByLabelText('NCM')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
  });

  // Sem ESTE teste, trocar `fiscalAtivo ? fiscal : undefined` por `undefined` deixaria a suíte
  // inteira verde e o bloco fiscal simplesmente não chegaria na edge — a forma exata do incidente
  // do ORIGEM dropado pelo ingest-lote (duas semanas verde, tudo nacional).
  it('o bloco fiscal preenchido chega ao payload', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000001' }],
    });
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '50');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('button', { name: 'Avançar' }));

    await user.type(screen.getByLabelText('NCM'), '61091000');
    // Origem fiscal 0 (nacional) de propósito: não está em ORIGENS_COM_FCI, então não abre o
    // campo FCI obrigatório.
    await escolherNoSelectBase(user, 'Origem fiscal (NF-e)', '0');
    await escolherNoSelectBase(user, 'CSOSN', '102');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    // `origemNfe` é NÚMERO no payload (montarPayload faz `Number(...)`) — string aqui passaria
    // pelo form e seria recusada pela edge.
    expect(cadastrarProdutoMock.mock.calls[0][0].fiscal).toMatchObject({
      ncm: '61091000', origemNfe: 0, tributacaoIcms: '102',
    });
  });
});

describe('DialogCadastroGrade — salvar', () => {
  // jsdom não implementa URL.createObjectURL/revokeObjectURL, e escolher a foto de uma cor
  // renderiza a miniatura. Mesmo mock de dialog-cadastro-produto.test.tsx.
  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true, value: vi.fn((f: File) => `blob:${f.name}`),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  });

  // cleanup() explícito ANTES de remover o mock: o cleanup automático do RTL roda num afterEach
  // de escopo mais externo, que só executa DEPOIS deste — sem isto o unmount chama
  // revokeObjectURL já sem o mock e o teste quebra por um motivo que não é o dele.
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(URL, 'createObjectURL');
    Reflect.deleteProperty(URL, 'revokeObjectURL');
  });

  it('payload tem 1 variação por combinação, com os herdados já resolvidos', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000001' }, { id: 'v2', codigo: '00000002' }],
    });
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.clear(screen.getByLabelText('Peso'));
    await user.type(screen.getByLabelText('Peso'), '300');
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('checkbox', { name: 'M' }));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    const p = cadastrarProdutoMock.mock.calls[0][0];
    expect(p.genero).toBe('masculino');
    expect(p.variacoes).toHaveLength(2);
    expect(p.variacoes[0]).toMatchObject({ nome: 'Preto', tamanho: 'P', preco: 99.9, pesoGramas: 300 });
    expect(p.variacoes[1]).toMatchObject({ nome: 'Preto', tamanho: 'M', preco: 99.9, pesoGramas: 300 });
  });

  it('override de uma linha vence o cabeçalho no payload', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000001' }],
    });
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('button', { name: 'Preço' }));
    const celula = screen.getByLabelText('Preço mínimo (líquido) de Preto · P');
    await user.clear(celula);
    await user.type(celula, '129,90');
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    expect(cadastrarProdutoMock.mock.calls[0][0].variacoes[0].preco).toBe(129.9);
  });

  // A etapa de fotos parecia "terminou" enquanto o upload ainda rodava. Agora: tudo certo → Revisão
  // direto; algo falhou → a etapa de fotos continua sendo o caminho de correção.
  function OndeEstou() {
    return <span data-testid="rota">{useLocation().pathname}</span>;
  }
  async function cadastrarPretoPComFoto(onFechar: () => void) {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000001' }],
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/estoque']}>
          <OndeEstou />
          <DialogCadastroGrade aberto onFechar={onFechar} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.upload(screen.getByLabelText('Foto da cor Preto'), new File(['x'], 'preto.jpg', { type: 'image/jpeg' }));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
  }

  it('sem pendência, fecha e abre a Revisão sem parar na etapa de fotos', async () => {
    const { uploadFotoProduto } = await import('@/lib/produtos-saldo');
    let terminarUpload: () => void = () => {};
    vi.mocked(uploadFotoProduto).mockImplementationOnce(() => new Promise<void>((r) => { terminarUpload = r; }));
    const onFechar = vi.fn();
    await cadastrarPretoPComFoto(onFechar);

    // Durante o upload: ainda na grade, congelada, com o progresso no botão — não na etapa de fotos.
    expect(await screen.findByRole('button', { name: 'Enviando fotos (0/1)…' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Branco' })).toBeDisabled();
    expect(screen.queryByText(/revise a foto de cada SKU/)).not.toBeInTheDocument();

    terminarUpload();
    await waitFor(() => expect(screen.getByTestId('rota')).toHaveTextContent('/revisao/l1'));
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it('com foto que falhou, para na etapa de fotos e não navega', async () => {
    const { uploadFotoProduto } = await import('@/lib/produtos-saldo');
    vi.mocked(uploadFotoProduto).mockRejectedValueOnce(new Error('falhou'));
    const onFechar = vi.fn();
    await cadastrarPretoPComFoto(onFechar);
    expect(await screen.findByText(/Falha ao enviar a foto de/)).toBeInTheDocument();
    expect(screen.getByTestId('rota')).toHaveTextContent('/estoque');
    expect(onFechar).not.toHaveBeenCalled();
  });

  it('a foto da COR vai para TODA linha daquela cor, uma por SKU', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000001' }, { id: 'v2', codigo: '00000002' }],
    });
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('checkbox', { name: 'M' }));
    await user.upload(screen.getByLabelText('Foto da cor Preto'), new File(['x'], 'preto.jpg', { type: 'image/jpeg' }));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    const { uploadFotoProduto } = await import('@/lib/produtos-saldo');
    await waitFor(() => expect(uploadFotoProduto).toHaveBeenCalledTimes(2));
    expect(vi.mocked(uploadFotoProduto).mock.calls[0][3]).toEqual({ tipo: 'variacao', variacaoId: 'v1' });
    expect(vi.mocked(uploadFotoProduto).mock.calls[1][3]).toEqual({ tipo: 'variacao', variacaoId: 'v2' });
  });

  it('durante o salvamento a grade fica congelada (casamento posicional)', async () => {
    let liberar: (v: unknown) => void = () => {};
    cadastrarProdutoMock.mockReturnValueOnce(new Promise((res) => { liberar = res; }));
    // 2 tipos de propósito: é o que faz "Trocar tipo" existir na tela. Ele apaga as linhas — com
    // 1 tipo só o botão nem renderiza e o congelamento dele ficaria sem teste.
    tiposProdutoMock.mockReturnValue({ data: ['roupa', 'calcado'] });
    const user = userEvent.setup();
    renderGrade();
    await user.click(screen.getByRole('button', { name: 'Roupa' }));
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    expect(screen.getByRole('checkbox', { name: 'Branco' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remover Preto · P' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Trocar tipo' })).toBeDisabled();
    // Soltar a promise e ESPERAR a etapa 2 aparecer: sem isso o `setState` do resultado cai
    // fora do `act` e vaza para o teste seguinte.
    liberar({ loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [], variacoes: [{ id: 'v1', codigo: '00000001' }] });
    await waitFor(() => expect(screen.getByText('Foto por variação')).toBeInTheDocument());
  });

  // O fluxo que o Diego descreveu: preço diferente só no GG, resto continua herdando. A prova é
  // o PAYLOAD, não o valor do input — só ele mostra que o override chegou a `resolverLinha`.
  it('preço em massa no tamanho GG não contamina os outros tamanhos', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000001' }, { id: 'v2', codigo: '00000002' }],
    });
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '49,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('checkbox', { name: 'GG' }));

    await user.click(screen.getByRole('button', { name: 'Preencher em massa no tamanho GG' }));
    await escolherNoSelectBase(user, 'Campo', 'Preço mínimo (líquido)');
    await user.type(screen.getByLabelText('Valor'), '64,90');
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    const variacoes = cadastrarProdutoMock.mock.calls[0][0].variacoes;
    expect(variacoes).toHaveLength(2);
    expect(variacoes[0]).toMatchObject({ tamanho: 'P', preco: 49.9 });
    expect(variacoes[1]).toMatchObject({ tamanho: 'GG', preco: 64.9 });
  });

  it('preencher em massa não altera a contagem nem a ordem das linhas', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000001' }, { id: 'v2', codigo: '00000002' },
        { id: 'v3', codigo: '00000003' }, { id: 'v4', codigo: '00000004' }],
    });
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '49,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await user.click(screen.getByRole('checkbox', { name: 'Branco' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('checkbox', { name: 'M' }));

    await user.click(screen.getByRole('button', { name: 'Preencher em massa na cor Preto' }));
    await user.type(screen.getByLabelText('Valor'), '4');
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    const variacoes = cadastrarProdutoMock.mock.calls[0][0].variacoes;
    expect(variacoes.map((v: { nome: string; tamanho: string }) => `${v.nome}/${v.tamanho}`))
      .toEqual(['Branco/P', 'Branco/M', 'Preto/P', 'Preto/M']);
    // `null`, não `0`: `montarPayload` passa por `numOuNull` (use-cadastro-produto.ts:33-36) e
    // `parseNum('')` devolve `null`, que não é `typeof 'number'`. Estoque em branco chega à edge
    // como `null`. `montarPayload` está FORA do escopo desta entrega — não ajustar a função.
    expect(variacoes.map((v: { estoqueInicial: number | null }) => v.estoqueInicial))
      .toEqual([null, null, 4, 4]);
  });

  // Prova o RETURN de `aplicarMassa`, não o `disabled` do gatilho.
  //
  // `fireEvent.click` num `<button disabled>` NÃO serve: o React consulta
  // `shouldPreventMouseEvent` e simplesmente não chama o `onClick` de elemento interativo
  // desabilitado — o teste passaria com a guarda apagada. A única rota que chega ao handler com
  // `salvando === true` é o popover JÁ ABERTO antes do save: o `desabilitado` gate só o
  // `PopoverTrigger`, e o botão "Aplicar" lá dentro nunca recebe `disabled`.
  it('preencher em massa com o popover aberto não altera nada durante o salvamento', async () => {
    let liberar: (v: unknown) => void = () => {};
    cadastrarProdutoMock.mockReturnValueOnce(new Promise((res) => { liberar = res; }));
    const user = userEvent.setup();
    renderGrade();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('checkbox', { name: 'M' }));

    await user.click(screen.getByRole('button', { name: 'Preencher em massa na cor Preto' }));
    await user.type(screen.getByLabelText('Valor'), '4');
    // `fireEvent.click`, NÃO `user.click`: o `user.click` dispara `pointerdown` FORA do
    // `PopoverContent`, e o DismissableLayer do Radix (react-dismissable-layer, index.mjs:166)
    // fecha o popover ali mesmo — o "Aplicar" deixaria de existir antes de ser clicado.
    // `fireEvent.click` manda só o `click`, que o Radix só escuta depois de um `pointerdown` de
    // toque (index.mjs:156, `{ once: true }`), então não dismissa. E "Cadastrar" ainda NÃO está
    // `disabled` neste ponto, então o React entrega o `onClick` normalmente.
    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar' })); // salvando = true

    const antes = screen.getAllByLabelText(/^Estoque inicial de /)
      .map((e) => (e as HTMLInputElement).value);
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(screen.getAllByLabelText(/^Estoque inicial de /)
      .map((e) => (e as HTMLInputElement).value)).toEqual(antes);

    liberar({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000001' }, { id: 'v2', codigo: '00000002' }],
    });
    await waitFor(() => expect(screen.getByText('Foto por variação')).toBeInTheDocument());
  });
});

// ADR-0181 D-4/D-10: grade aberta pela importação de nota de compra.
describe('DialogCadastroGrade — origemNota (ADR-0181)', () => {
  function Rota() {
    return <span data-testid="rota">{useLocation().pathname}</span>;
  }
  it('origem vazia com selo, sem aba de estoque, payload sem estoque e sem navegar', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', codigoPai: '00000020', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000021' }],
    });
    const onCadastrado = vi.fn();
    const onFechar = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/estoque']}>
          <Rota />
          <DialogCadastroGrade
            aberto onFechar={onFechar} origemNota onCadastrado={onCadastrado}
            inicial={{ nomePai: 'Short masculino', fornecedor: 'FORNECEDOR TESTE LTDA', custo: 10,
              origemSugerida: 'importado', sugestaoDaNota: true, marca: 'Marca Teste', fiscal: { tributacaoIcms: '' }, refNota: `nfe:${'1'.repeat(44)}:2` }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    expect(screen.getByLabelText('Nome')).toHaveValue('Short masculino');
    expect(screen.getByLabelText('Custo')).toHaveValue('10');
    expect(screen.getByRole('radio', { name: 'Nacional' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Importado' })).not.toBeChecked();
    expect(screen.getByText(/Sugestão da nota: Importado — escolha para confirmar/)).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Importado' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    expect(screen.getByRole('button', { name: 'GTIN', pressed: true })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Estoque' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    const payload = cadastrarProdutoMock.mock.calls[0][0];
    expect(payload.origemNota).toBe(true);
    expect(payload.marca).toBe('Marca Teste');
    expect(payload.refNota).toBe(`nfe:${'1'.repeat(44)}:2`);
    expect(payload.variacoes[0]).not.toHaveProperty('estoqueInicial');
    expect(payload.variacoes[0].custo).toBe(10);
    await waitFor(() => expect(onFechar).toHaveBeenCalledTimes(1));
    expect(onCadastrado).toHaveBeenCalledWith({ codigoPai: '00000020' });
    expect(screen.getByTestId('rota')).toHaveTextContent('/estoque');
  });

  it('com módulo fiscal: origem pré-selecionada pela nota; sem módulo fiscal nasce vazia', async () => {
    modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
    onTestFinished(() => { modulosMock.mockReturnValue({ data: [], isLoading: false }); });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DialogCadastroGrade aberto onFechar={() => {}} origemNota
            inicial={{ nomePai: 'Short', sugestaoDaNota: true, marca: 'Marca Teste', origemSugerida: 'importado', fiscal: { ncm: '62034900', origemNfe: 2, tributacaoIcms: '' } }} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Importado' })).toBeChecked());
    expect(screen.getByText(/Veio da nota: Importado — confira/)).toBeInTheDocument();
    unmount();
    modulosMock.mockReturnValue({ data: [], isLoading: false });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DialogCadastroGrade aberto onFechar={() => {}} origemNota
            inicial={{ nomePai: 'Short', sugestaoDaNota: true, marca: 'Marca Teste', origemSugerida: 'importado' }} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByRole('radio', { name: 'Importado' })).not.toBeChecked();
    expect(screen.getByText(/Sugestão da nota: Importado — escolha para confirmar/)).toBeInTheDocument();
  });

  it('etapa fiscal da nota: "Conferi" libera; digitar CEST dispensa o checkbox; trocar CSOSN desmarca', async () => {
    modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
    onTestFinished(() => { modulosMock.mockReturnValue({ data: [], isLoading: false }); });
    vi.mocked(supabase.rpc).mockImplementation(rpcNcmPadrao as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DialogCadastroGrade aberto onFechar={() => {}} origemNota
            inicial={{ nomePai: 'Short', custo: 10, sugestaoDaNota: true, marca: 'Marca Teste', origemSugerida: 'nacional',
              fiscal: { ncm: '62034900', origemNfe: 0, tributacaoIcms: '102' },
              avisosNota: { classe: 'sem_st', codigoFornecedor: '102', interestadual: false, semPadrao: false },
              refNota: `nfe:${'1'.repeat(44)}:2` }} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Nacional' })).toBeChecked());
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('button', { name: 'Avançar' }));

    await user.click(await screen.findByRole('checkbox', { name: /^Conferi os dados fiscais/ }));
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /^Este produto não se enquadra em CEST/ }));
    expect(await screen.findByText(/^6203\.49\.00 — /)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();
    await escolherNoSelectBase(user, 'CSOSN', '500');
    expect(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ })).not.toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ }));
    await user.type(screen.getByLabelText('CEST'), '2805900');
    expect(screen.queryByRole('checkbox', { name: /^Este produto não se enquadra em CEST/ })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ })).not.toBeChecked();
  });

  it('ADR-0197: candidato único preenche o CEST pela tabela e o "Conferi" segue obrigatório', async () => {
    modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
    onTestFinished(() => { modulosMock.mockReturnValue({ data: [], isLoading: false }); });
    vi.mocked(supabase.rpc).mockImplementation(((fn: string, args: { p_codigos: string[] }) => (fn === 'cest_candidatos'
      ? Promise.resolve({ data: [{ cest: '2001400', ncm_prefixo: '62034900', descricao: 'Descrição do convênio', exato: true }], error: null })
      : rpcNcmPadrao(fn, args))) as never);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DialogCadastroGrade aberto onFechar={() => {}} origemNota
            inicial={{ nomePai: 'Short', custo: 10, sugestaoDaNota: true, marca: 'Marca Teste', origemSugerida: 'nacional',
              fiscal: { ncm: '62034900', origemNfe: 0, tributacaoIcms: '102' },
              avisosNota: { classe: 'sem_st', codigoFornecedor: '102', interestadual: false, semPadrao: false },
              refNota: `nfe:${'1'.repeat(44)}:2` }} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Nacional' })).toBeChecked());
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('button', { name: 'Avançar' }));

    await waitFor(() => expect(screen.getByLabelText('CEST')).toHaveValue('2001400'));
    expect(screen.getByText(/Sugerido pela tabela oficial — confira/)).toBeInTheDocument();
    expect(screen.getByText('Descrição do convênio')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ }));
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();
  });

  const novoQcG = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function elementoGrade(aberto: boolean, inicial: object, qc: QueryClient) {
    return (
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DialogCadastroGrade aberto={aberto} onFechar={() => {}} origemNota inicial={inicial} />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }
  const inicialG = {
    nomePai: 'Short', custo: 10, sugestaoDaNota: true, marca: 'Marca Teste', origemSugerida: 'nacional' as const,
    fiscal: { ncm: '62034900', origemNfe: 5, tributacaoIcms: '500', cest: '2805900', fci: 'B01F70AF-10BF-4B1F-848C-65FF57F616FE' },
    avisosNota: { classe: 'st' as const, codigoFornecedor: '60', interestadual: false, semPadrao: false },
    refNota: `nfe:${'1'.repeat(44)}:2`,
  };
  const prepararFiscalG = () => {
    modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
    onTestFinished(() => { modulosMock.mockReturnValue({ data: [], isLoading: false }); });
    vi.mocked(supabase.rpc).mockImplementation(rpcNcmPadrao as never);
  };
  async function irParaFiscalG(user: ReturnType<typeof userEvent.setup>) {
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Nacional' })).toBeChecked());
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('button', { name: 'Avançar' }));
  }

  it('aplicar a sugestão de NCM da IA desmarca "Conferi os dados fiscais"', async () => {
    prepararFiscalG();
    vi.mocked(supabase.functions.invoke).mockResolvedValueOnce({ data: { ncm: '61091000', justificativa: 'camiseta' }, error: null } as never);
    const user = userEvent.setup();
    render(elementoGrade(true, inicialG, novoQcG()));
    await irParaFiscalG(user);
    await user.click(await screen.findByRole('checkbox', { name: /^Conferi os dados fiscais/ }));
    expect(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ })).toBeChecked();
    await user.click(await screen.findByRole('button', { name: /61091000/ }));
    expect(screen.getByLabelText('NCM')).toHaveValue('61091000');
    expect(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ })).not.toBeChecked();
  });

  it('módulo fiscal chega DEPOIS da abertura: pré-seleciona; escolha manual não é sobrescrita', async () => {
    modulosMock.mockReturnValue({ data: [], isLoading: false });
    onTestFinished(() => { modulosMock.mockReturnValue({ data: [], isLoading: false }); });
    const qc = novoQcG();
    const user = userEvent.setup();
    const a = render(elementoGrade(true, inicialG, qc));
    expect(screen.getByRole('radio', { name: 'Nacional' })).not.toBeChecked();
    modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
    a.rerender(elementoGrade(true, inicialG, qc));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Nacional' })).toBeChecked());
    a.unmount();

    modulosMock.mockReturnValue({ data: [], isLoading: false });
    const b = render(elementoGrade(true, inicialG, qc));
    await user.click(screen.getByRole('radio', { name: 'Importado' }));
    modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
    b.rerender(elementoGrade(true, inicialG, qc));
    expect(screen.getByRole('radio', { name: 'Importado' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Nacional' })).not.toBeChecked();
  });

  it('fechar e reabrir zera as confirmações ("Conferi" desmarcado)', async () => {
    prepararFiscalG();
    const qc = novoQcG();
    const user = userEvent.setup();
    const { rerender } = render(elementoGrade(true, inicialG, qc));
    await irParaFiscalG(user);
    await user.click(await screen.findByRole('checkbox', { name: /^Conferi os dados fiscais/ }));
    expect(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ })).toBeChecked();

    rerender(elementoGrade(false, inicialG, qc));
    rerender(elementoGrade(true, inicialG, qc));
    await irParaFiscalG(user);
    expect(await screen.findByRole('checkbox', { name: /^Conferi os dados fiscais/ })).not.toBeChecked();
  });

  it('o payload leva CEST, FCI e CSOSN pré-preenchidos pela nota (origem NF-e 5)', async () => {
    prepararFiscalG();
    cadastrarProdutoMock.mockClear();
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', codigoPai: '00000020', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000021' }],
    });
    const user = userEvent.setup();
    render(elementoGrade(true, inicialG, novoQcG()));
    await irParaFiscalG(user);
    await user.click(await screen.findByRole('checkbox', { name: /^Conferi os dados fiscais/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    expect(cadastrarProdutoMock.mock.calls[0][0].fiscal).toMatchObject({
      ncm: '62034900', origemNfe: 5, tributacaoIcms: '500', cest: '2805900', fci: 'B01F70AF-10BF-4B1F-848C-65FF57F616FE',
    });
  });

  it('aba "Quantidade da nota" (sem "Estoque"), contador X de Q e payload com quantidadeNota, nunca estoqueInicial', async () => {
    const sugestaoDistribuicao = { fator: 1, linhas: [{ codigo: '00000021', quantidade: 2 }] };
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', codigoPai: '00000020', filaOk: true, falhasEstoque: [], sugestaoDistribuicao,
      variacoes: [{ id: 'v1', codigo: '00000021' }, { id: 'v2', codigo: '00000022' }],
    });
    const onCadastrado = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DialogCadastroGrade
            aberto onFechar={() => {}} origemNota onCadastrado={onCadastrado}
            inicial={{ nomePai: 'Short', custo: 10, sugestaoDaNota: true, marca: 'Marca Teste', fiscal: { tributacaoIcms: '' },
              refNota: `nfe:${'1'.repeat(44)}:2`, quantidadeNota: 3, fatorNota: 1 }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('checkbox', { name: 'M' }));
    expect(screen.getByRole('button', { name: 'Quantidade da nota', pressed: true })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Estoque' })).not.toBeInTheDocument();
    expect(screen.getByText('0 de 3 · faltam 3')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Quantidade da nota de Preto · P'), '2');
    expect(screen.getByText('2 de 3 · faltam 1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    const payload = cadastrarProdutoMock.mock.calls[0][0];
    expect(payload.fatorNota).toBe(1);
    expect(payload.variacoes.map((v: { quantidadeNota?: number }) => v.quantidadeNota)).toEqual([2, 0]);
    expect(payload.variacoes.some((v: object) => 'estoqueInicial' in v)).toBe(false);
    // onCadastrado roda depois do `await cadastrarProduto`; sob carga não dá para checar de forma síncrona.
    await waitFor(() => expect(onCadastrado).toHaveBeenCalledWith({ codigoPai: '00000020', sugestaoDistribuicao }));
  });

  it('foto que falhou: etapa de fotos sem "Ir para a Revisão"', async () => {
    // jsdom sem URL.createObjectURL — mesmo mock do describe "salvar".
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn((f: File) => `blob:${f.name}`) });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    onTestFinished(() => {
      cleanup();
      Reflect.deleteProperty(URL, 'createObjectURL');
      Reflect.deleteProperty(URL, 'revokeObjectURL');
    });
    const { uploadFotoProduto } = await import('@/lib/produtos-saldo');
    vi.mocked(uploadFotoProduto).mockRejectedValueOnce(new Error('falhou'));
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', codigoPai: '00000020', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000021' }],
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><DialogCadastroGrade aberto onFechar={() => {}} origemNota inicial={{ sugestaoDaNota: true, marca: 'Marca Teste' }} /></MemoryRouter>
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.upload(screen.getByLabelText('Foto da cor Preto'), new File(['x'], 'preto.jpg', { type: 'image/jpeg' }));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    expect(await screen.findByText(/Falha ao enviar a foto de/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fechar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ir para a Revisão' })).not.toBeInTheDocument();
  });
});

describe('DialogCadastroGrade — seletor de grade (ADR-0182)', () => {
  it('Infantil mostra 2..16 e só os gêneros infantis; submeter envia gradeTamanho', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000001' }],
    });
    const user = userEvent.setup();
    renderGrade();
    await escolherGrade(user, 'infantil');
    expect(screen.getByRole('checkbox', { name: '2' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '16' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'P' })).not.toBeInTheDocument();
    await abrirSelect(user, /^Gênero/i);
    expect(await screen.findByRole('option', { name: 'Meninos' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Sem gênero infantil' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Masculino' })).not.toBeInTheDocument();
    (screen.getByRole('option', { name: 'Meninos' })).focus();
    await user.keyboard('{Enter}');

    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '49,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await user.click(screen.getByRole('checkbox', { name: '4' }));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    expect(cadastrarProdutoMock.mock.calls[0][0]).toMatchObject({ gradeTamanho: 'infantil', genero: 'meninos' });
  });

  it('sem escolher a grade, Cadastrar leva à Grade de tamanhos e não há checkbox de tamanho', async () => {
    const user = userEvent.setup();
    renderGrade();
    expect(screen.queryByRole('checkbox', { name: 'P' })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '49,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    expect(screen.queryByLabelText(/^Estoque inicial de/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    expect(screen.getByRole('combobox', { name: /^Grade de tamanhos/i })).toHaveFocus();
    expect(cadastrarProdutoMock).not.toHaveBeenCalled();
  });

  it('com linhas geradas, trocar Infantil→Calça pede confirmação, limpa as linhas e zera o gênero', async () => {
    const user = userEvent.setup();
    renderGrade();
    await escolherGrade(user, 'infantil');
    await escolherNoSelect(user, /^Gênero/i, 'meninos');
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await user.click(screen.getByRole('checkbox', { name: '4' }));
    expect(screen.getByLabelText('Estoque inicial de Preto · 4')).toBeInTheDocument();

    await escolherGrade(user, 'calca');
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(
      'As 1 linha(s) da grade serão apagadas — os tamanhos das grades não são os mesmos.',
    );
    await user.click(screen.getByRole('button', { name: /Trocar mesmo assim/i }));
    expect(screen.queryByLabelText('Estoque inicial de Preto · 4')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '34' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /^Gênero/i })).toHaveTextContent('Selecione…');
  });

  it('Infantil + meninos -> Trocar tipo -> Calçado: gênero zera e o botão leva ao Gênero até escolher gênero adulto', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000001' }],
    });
    tiposProdutoMock.mockReturnValue({ data: ['roupa', 'calcado'] });
    const user = userEvent.setup();
    renderGrade();
    await user.click(screen.getByRole('button', { name: 'Roupa' }));
    await escolherGrade(user, 'infantil');
    await escolherNoSelect(user, /^Gênero/i, 'meninos');
    await user.click(screen.getByRole('button', { name: 'Trocar tipo' }));
    await user.click(screen.getByRole('button', { name: 'Calçado' }));
    expect(screen.getByRole('combobox', { name: /^Gênero/i })).toHaveTextContent('Selecione…');
    await user.type(screen.getByLabelText('Nome'), 'Tênis');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await user.click(screen.getByRole('checkbox', { name: '42' }));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    expect(screen.getByRole('combobox', { name: /^Gênero/i })).toHaveFocus();
    expect(cadastrarProdutoMock).not.toHaveBeenCalled();
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    expect(cadastrarProdutoMock.mock.calls[0][0]).toMatchObject({ gradeTamanho: 'calcado', genero: 'masculino' });
  });
});

describe('DialogCadastroGrade — marca própria (ADR-0188)', () => {
  it('sem marca própria: campo opcional e vazio', () => {
    marcaOrgMock.mockReturnValue({ data: { marca_propria: false, marca_padrao: null } });
    renderGrade();
    expect(screen.getByLabelText(/^Marca/)).toHaveValue('');
    expect(screen.queryByText('Informe a marca.')).not.toBeInTheDocument();
  });

  // Emenda 2026-11-07: na nota o emitente é revendedor — marca obrigatória e nasce vazia.
  it('na nota sem marca: pede a marca', () => {
    marcaOrgMock.mockReturnValue({ data: { marca_propria: false, marca_padrao: null } });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><DialogCadastroGrade aberto onFechar={() => {}} origemNota inicial={{ nomePai: 'Short', sugestaoDaNota: true }} /></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByLabelText(/^Marca/)).toHaveValue('');
    expect(screen.getByText('Informe a marca.')).toBeInTheDocument();
  });

  it('com marca própria: pré-preenchida, obrigatória e enviada no payload', async () => {
    marcaOrgMock.mockReturnValue({ data: { marca_propria: true, marca_padrao: 'Zaven' } });
    cadastrarProdutoMock.mockRejectedValue(new Error('falhou'));
    const user = userEvent.setup();
    renderGrade();
    const campo = screen.getByLabelText(/^Marca/);
    expect(campo).toHaveValue('Zaven');
    await user.clear(campo);
    await user.type(screen.getByLabelText('Nome'), 'Camiseta');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await escolherNoSelect(user, /^Gênero/i, 'masculino');
    await user.type(screen.getByLabelText('Preço mínimo (líquido)'), '99,90');
    await preencherEmbalagem(user);
    await user.click(screen.getByRole('checkbox', { name: 'Preto' }));
    await escolherGrade(user, 'letras');
    await user.click(screen.getByRole('checkbox', { name: 'P' }));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    expect(campo).toHaveFocus();
    expect(cadastrarProdutoMock).not.toHaveBeenCalled();
    expect(screen.getByText('Informe a marca.')).toBeInTheDocument();
    await user.type(campo, 'Lacoste');
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalled());
    expect(cadastrarProdutoMock.mock.calls[0][0].marca).toBe('Lacoste');
  });
});
