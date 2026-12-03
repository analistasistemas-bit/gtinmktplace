// Task 5, fix round 1, Achado 3: o ciclo de vida de `chaveCadastro` é a propriedade que
// sustenta a idempotência das Tasks 4/4b (guard de divergência, comparação de custo). Se
// alguém trocar a chave a cada submit (ex.: "limpar" o formulário no clique), nenhum teste
// da edge acusa — só um teste deste diálogo protege essa invariante.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { escolherNoSelect } from '@/test/select';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { DialogCadastroProduto, fiscalDoInicial, type CadastroInicial } from '../dialog-cadastro-produto';
import { QK } from '@/lib/queries';
import { ProdutoJaExisteError, CadastroResultadoAmbiguoError } from '@/lib/produtos-saldo';
import { supabase } from '@/lib/supabase';

// ADR-0187: consulta oficial de NCM. Padrão: todo código existe e vigora, menos 75937727 (inexistente).
vi.mock('@/hooks/useConfiguracoes', async (orig) => ({ ...(await orig<object>()), usePisoPlanilha: () => ({ data: 'liquido' }) }));
function rpcNcmPadrao(fn: string, args: { p_codigos: string[] }) {
  if (fn !== 'ncm_consultar') return Promise.resolve({ data: null, error: null });
  return Promise.resolve({
    data: args.p_codigos.filter((c) => c !== '75937727').map((c) => ({ codigo: c, descricao: 'Descrição oficial', vigente: true })),
    error: null,
  });
}

const cadastrarProdutoMock = vi.fn().mockRejectedValue(new Error('falhou'));
// Hoisted (não `vi.fn()` inline na factory) para o teste do lote de fotos poder inspecionar
// COM QUE argumentos `uploadFotoProduto` foi chamado — é isso que prova o casamento posicional
// e o fix de `loteId` (ver comentário em `subirFoto`, dialog-cadastro-produto.tsx).
const uploadFotoProdutoMock = vi.fn().mockResolvedValue(undefined);

vi.mock('@/lib/produtos-saldo', () => ({
  cadastrarProduto: (...args: unknown[]) => cadastrarProdutoMock(...args),
  uploadFotoProduto: (...args: unknown[]) => uploadFotoProdutoMock(...args),
  ProdutoJaExisteError: class ProdutoJaExisteError extends Error {
    constructor(mensagem: string, readonly familiaId: string, readonly loteId: string) {
      super(mensagem);
    }
  },
  // Fallback ambíguo (rede, ou erro que não é 409/validação) — ver cadastrarProduto em
  // produtos-saldo.ts. `class extends Error` basta: o dialog só faz `instanceof`.
  CadastroResultadoAmbiguoError: class CadastroResultadoAmbiguoError extends Error {},
}));

// subirFoto (dialog-cadastro-produto.tsx) chama estes três diretamente antes de delegar a
// uploadFotoProduto — sem mocká-los o teste do lote bateria na rede real.
// Emenda D-7 do ADR-0197: a existência do CEST tem teste próprio (etapa-fiscal-form); aqui todo CEST existe.
vi.mock('@/hooks/useCestOficial', async (orig) => ({
  ...(await orig<typeof import('@/hooks/useCestOficial')>()),
  useCestExiste: (cest: string) => (/^\d{7}$/.test(cest) ? 'ok' : 'vazio'),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: 'user-1' } } }) },
    rpc: vi.fn(),
    functions: { invoke: vi.fn() },
  },
}));
vi.mock('@/stores/support-store', () => ({
  effectiveOrgId: () => 'org-1',
  canWrite: () => true,
  useSupportStore: { getState: () => ({ context: null }) },
}));
vi.mock('@/hooks/useUploadLote', () => ({
  storageOwnerForUpload: () => 'owner-1',
}));
// `modulosMock` controla o retorno de useModulosHabilitados por teste — a suíte inteira roda
// sem o módulo fiscal (ADR-0135) por padrão, mesmo padrão de Estoque.test.tsx e
// viabilidade-linha-cadastrar.test.tsx. O describe da etapa fiscal, mais abaixo, troca para
// `['fiscal']` a cada teste seu.
const modulosMock = vi.fn(() => ({ data: [] as string[], isLoading: false }));
vi.mock('@/hooks/useModulosHabilitados', () => ({
  useModulosHabilitados: () => modulosMock(),
}));
// ADR-0166: sem mock, `useTiposProdutoHabilitados` cairia na rede real (supabase.rpc, que o
// mock de '@/lib/supabase' acima nem define). A suíte inteira roda sem tipo habilitado por
// padrão — igual ao Estoque de hoje, sem eixo de tamanho — só o describe do R3 (abaixo)
// sobrescreve para org de roupa, mesmo padrão de `modulosMock`.
const tiposProdutoMock = vi.fn(() => ({ data: [] as string[] }));
vi.mock('@/hooks/useTiposProdutoHabilitados', () => ({
  useTiposProdutoHabilitados: () => tiposProdutoMock(),
}));

// ADR-0188: marca própria da org — `marcaOrgMock` controla useMarcaOrg por teste (padrão: sem marca própria).
const marcaOrgMock = vi.fn(() => ({ data: undefined as { marca_propria: boolean; marca_padrao: string | null } | undefined }));
vi.mock('@/hooks/useMarcaOrg', () => ({ useMarcaOrg: () => marcaOrgMock() }));
vi.mock('@/hooks/useFornecedoresOrg', () => ({ useFornecedoresOrg: () => ({ data: [] }) }));

function renderDialogCom(
  props: Partial<{ onFechar: () => void; inicial: CadastroInicial; onCadastrado: () => void }> = {},
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <DialogCadastroProduto
          aberto
          onFechar={props.onFechar ?? (() => {})}
          inicial={props.inicial}
          onCadastrado={props.onCadastrado}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function renderDialog() {
  return renderDialogCom();
}

// Item 2 da auditoria: "Function components cannot be given refs" aparecia toda vez que o
// Dialog (ou o AlertDialog de confirmação) abria, porque DialogOverlay/AlertDialogOverlay
// (src/components/ui/dialog.tsx, alert-dialog.tsx) eram function components simples — o
// Presence/Slot do Radix tenta anexar um ref a eles para observar o fim da animação.
describe('DialogCadastroProduto — sem warning de ref do React ao abrir', () => {
  it('abrir o diálogo não emite "Function components cannot be given refs"', async () => {
    const erroSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderDialog();
    // Espera o Dialog (Radix) terminar de montar/animar antes de checar os avisos — sem isto,
    // o efeito de Presence/DismissableLayer dispara DEPOIS do teste já ter restaurado o spy.
    await screen.findByRole('button', { name: 'Cadastrar' });
    const avisosDeRef = erroSpy.mock.calls.filter(
      (args) => typeof args[0] === 'string' && args[0].includes('cannot be given refs'),
    );
    expect(avisosDeRef).toEqual([]);
    erroSpy.mockRestore();
  });
});

// Controla `aberto` de fora (fechar/reabrir sem desmontar `DialogCadastroProduto`) — é o que
// dispara o useEffect de reset que decide se `chaveCadastro` regenera ou não.
function renderDialogControlado() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper({ aberto, inicial }: { aberto: boolean; inicial?: CadastroInicial }) {
    return (
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DialogCadastroProduto aberto={aberto} onFechar={() => {}} inicial={inicial} />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }
  const utils = render(<Wrapper aberto />);
  return {
    fechar: () => utils.rerender(<Wrapper aberto={false} />),
    reabrir: (inicial?: CadastroInicial) => utils.rerender(<Wrapper aberto inicial={inicial} />),
  };
}

// Trava de 2026-10-19: peso e medidas da embalagem são obrigatórios no cadastro manual.
async function preencherEmbalagem(user: ReturnType<typeof userEvent.setup>, n: number) {
  await user.type(screen.getByLabelText(`Peso (g) da variação ${n}`), '250');
  await user.type(screen.getByLabelText(`Altura (cm) da variação ${n}`), '4');
  await user.type(screen.getByLabelText(`Largura (cm) da variação ${n}`), '20');
  await user.type(screen.getByLabelText(`Comprimento (cm) da variação ${n}`), '30');
}

async function preencherEEnviar(user: ReturnType<typeof userEvent.setup>, nome: string) {
  await user.type(screen.getByLabelText('Nome'), nome);
  await user.click(screen.getByRole('radio', { name: 'Nacional' }));
  await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '10');
  await preencherEmbalagem(user, 1);
  await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
}

describe('DialogCadastroProduto — ciclo de vida da chaveCadastro', () => {
  // afterEach (não beforeEach): limpar ANTES do próximo teste começar, depois que as
  // promises do teste atual já settled — mockClear() num beforeEach corrompe o rastreamento
  // interno do Vitest de rejeicoes tratadas quando a promise ainda esta em voo.
  afterEach(() => cadastrarProdutoMock.mockClear());

  it('submit que falha e resubmit reenviam a MESMA chaveCadastro', async () => {
    const user = userEvent.setup();
    renderDialog();

    // DialogContent (Radix) faz portal pro document.body — fora do container do render, por
    // isso a busca é em `document`, não em `container`.
    await user.type(screen.getByLabelText('Nome'), 'Produto Teste');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    const precoInput = screen.getByLabelText('Preço mínimo (líquido) da variação 1');
    await user.type(precoInput, '10');
    await preencherEmbalagem(user, 1);

    const botao = screen.getByRole('button', { name: 'Cadastrar' });
    await user.click(botao);
    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));

    await user.click(botao);
    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(2));

    const chave1 = cadastrarProdutoMock.mock.calls[0][0].chaveCadastro;
    const chave2 = cadastrarProdutoMock.mock.calls[1][0].chaveCadastro;
    expect(chave1).toBeTruthy();
    expect(chave2).toBe(chave1);
  });

  // Achado do fix: resultado AMBÍGUO (rede caiu, ou erro que não é 409/validação) não prova
  // que a edge não gravou. Fechar e reabrir o diálogo regenerando a chave faria o próximo
  // submit ser tratado como um cadastro NOVO pela idempotência da edge — duplicando o produto.
  it('resultado ambíguo: fechar e reabrir preserva a MESMA chaveCadastro (retry idempotente)', async () => {
    cadastrarProdutoMock.mockRejectedValueOnce(new CadastroResultadoAmbiguoError('falha de rede'));
    const user = userEvent.setup();
    const { fechar, reabrir } = renderDialogControlado();

    await preencherEEnviar(user, 'Produto Teste');
    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    const chave1 = cadastrarProdutoMock.mock.calls[0][0].chaveCadastro;

    fechar();
    reabrir();

    await preencherEEnviar(user, 'Produto Teste');
    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(2));
    const chave2 = cadastrarProdutoMock.mock.calls[1][0].chaveCadastro;

    expect(chave1).toBeTruthy();
    expect(chave2).toBe(chave1);
  });

  // Regressão: um 409 CONHECIDO (a edge confirmou que já existe — caso resolvido, não
  // ambíguo) continua liberando a chave pra regenerar ao fechar, como já fazia antes do fix.
  it('409 conhecido: fechar e reabrir troca a chaveCadastro normalmente', async () => {
    cadastrarProdutoMock.mockRejectedValueOnce(
      new ProdutoJaExisteError('Produto já existe.', 'fam-1', 'lote-1'),
    );
    const user = userEvent.setup();
    const { fechar, reabrir } = renderDialogControlado();

    await preencherEEnviar(user, 'Produto Teste');
    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    const chave1 = cadastrarProdutoMock.mock.calls[0][0].chaveCadastro;

    fechar();
    reabrir();

    await preencherEEnviar(user, 'Produto Teste');
    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(2));
    const chave2 = cadastrarProdutoMock.mock.calls[1][0].chaveCadastro;

    expect(chave1).toBeTruthy();
    expect(chave2).not.toBe(chave1);
  });
});

describe('DialogCadastroProduto — formulário em cards', () => {
  // jsdom não implementa URL.createObjectURL/revokeObjectURL — mock devolve a URL a partir do
  // nome do arquivo, o que permite o teste abaixo confirmar qual File está em qual variação.
  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((f: File) => `blob:${f.name}`),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  });

  afterEach(() => {
    // cleanup() explícito ANTES de remover o mock: o cleanup automático do RTL roda num
    // afterEach de escopo mais externo (registrado no import do módulo), que só executa
    // DEPOIS deste afterEach local — sem isto, o unmount dispara o cleanup do `useEffect`
    // (revokeObjectURL) já sem o mock, e o teste quebra por um motivo que não é o dele.
    cleanup();
    Reflect.deleteProperty(URL, 'createObjectURL');
    Reflect.deleteProperty(URL, 'revokeObjectURL');
  });

  // Produto sem variação era a dúvida recorrente: a tela só mostra "Variação 1" e nada dizia que
  // deixá-la sem cor é o caminho certo. A dica sai de cena na 2ª linha (aí há variação de fato).
  it('dica de produto sem variação aparece com 1 linha e some ao adicionar a 2ª', async () => {
    const user = userEvent.setup();
    renderDialog();
    expect(screen.getByText(/Produto sem variação\?/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Adicionar variação/ }));
    expect(screen.queryByText(/Produto sem variação\?/)).not.toBeInTheDocument();
  });

  it('remover a variação do meio preserva os dados das outras', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole('button', { name: /Adicionar variação/ }));
    await user.click(screen.getByRole('button', { name: /Adicionar variação/ }));

    await user.type(screen.getByLabelText('Cor / nome da variação 1'), 'azul');
    await user.type(screen.getByLabelText('Cor / nome da variação 2'), 'verde');
    await user.type(screen.getByLabelText('Cor / nome da variação 3'), 'preto');

    await user.click(screen.getByRole('button', { name: 'Remover variação 2' }));

    expect(screen.getByLabelText('Cor / nome da variação 1')).toHaveValue('azul');
    expect(screen.getByLabelText('Cor / nome da variação 2')).toHaveValue('preto');
  });

  // Achado 4 (revisão final): a mensagem de erro não pode aparecer no formulário virgem — a
  // spec (§5.4) exige que ela só apareça depois do primeiro blur do campo (ou de uma tentativa
  // de salvar). O teste anterior documentava o comportamento errado como intencional.
  it('preço vazio: sem mensagem no formulário virgem; aparece só depois do blur', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.type(screen.getByLabelText('Nome'), 'Produto Teste');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    expect(screen.queryByText('Preço mínimo (líquido) é obrigatório e deve ser maior que zero.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();

    await user.click(screen.getByLabelText('Preço mínimo (líquido) da variação 1'));
    await user.tab();
    expect(screen.getByText('Preço mínimo (líquido) é obrigatório e deve ser maior que zero.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
  });

  it('estoque fracionário é recusado inline', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.type(screen.getByLabelText('Estoque inicial da variação 1'), '2,5');
    await user.tab();
    expect(screen.getByText('Estoque inicial deve ser um número inteiro.')).toBeInTheDocument();
  });

  it('estoque inicial negativo é recusado inline', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.type(screen.getByLabelText('Estoque inicial da variação 1'), '-5');
    await user.tab();
    expect(screen.getByText('Estoque inicial não pode ser negativo.')).toBeInTheDocument();
  });

  it('texto não numérico no custo é recusado em vez de virar campo vazio', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.type(screen.getByLabelText('Custo da variação 1'), 'abc');
    await user.tab();
    expect(screen.getByText('Valor inválido.')).toBeInTheDocument();
  });

  // Regressão (achado via snapshot de acessibilidade, Playwright ao vivo): ao mover o rótulo
  // completo pro aria-label (item 3), a unidade de MEDIDA FÍSICA (g/cm) foi perdida — sobrou
  // só como sufixo visual decorativo, que quem usa leitor de tela não percebe.
  it('aria-label dos campos de logística preserva a unidade física (g/cm)', () => {
    renderDialog();
    expect(screen.getByLabelText('Peso (g) da variação 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Altura (cm) da variação 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Largura (cm) da variação 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Comprimento (cm) da variação 1')).toBeInTheDocument();
    // Preço/Custo: R$ é decorativo — "Preço mínimo (líquido) da variação 1" já é natural em português, e é o
    // texto que os testes/scripts existentes já buscam.
    expect(screen.getByLabelText('Preço mínimo (líquido) da variação 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Custo da variação 1')).toBeInTheDocument();
  });

  it('custo inválido em qualquer linha trava o botão, não só preço', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.type(screen.getByLabelText('Nome'), 'Produto Teste');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '10');
    await preencherEmbalagem(user, 1);
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();

    await user.type(screen.getByLabelText('Custo da variação 1'), 'abc');
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
  });

  it('sem peso e medidas da embalagem, "Cadastrar" fica travado', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.type(screen.getByLabelText('Nome'), 'Produto Teste');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '10');
    await user.type(screen.getByLabelText('Peso (g) da variação 1'), '250');
    await user.type(screen.getByLabelText('Altura (cm) da variação 1'), '4');
    await user.type(screen.getByLabelText('Largura (cm) da variação 1'), '20');
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
    await user.type(screen.getByLabelText('Comprimento (cm) da variação 1'), '30');
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();
  });

  it('remover a variação do meio preserva o arquivo de foto das outras (input não-controlado)', async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole('button', { name: /Adicionar variação/ }));
    await user.click(screen.getByRole('button', { name: /Adicionar variação/ }));

    const fotoAzul = new File(['a'], 'azul.png', { type: 'image/png' });
    const fotoPreto = new File(['p'], 'preto.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText('Foto da variação 1'), fotoAzul);
    await user.upload(screen.getByLabelText('Foto da variação 3'), fotoPreto);

    await user.click(screen.getByRole('button', { name: 'Remover variação 2' }));

    // Assere no `.files` do próprio <input type="file"> — DOM não-controlado, é o que o
    // navegador guarda no elemento, não o que o state/preview React mostra. Sob key={i}
    // (bug antigo), o React reaproveitaria o NÓ DOM da posição 2: o preview (derivado do
    // state) mostraria a foto certa mesmo assim, mas o `.files` do input real ficaria
    // vazio/errado, porque o React nunca escreve de volta em `<input type="file">`
    // (é uncontrolled). Testar via preview/state não captura esse desalinhamento.
    const inputVar1 = screen.getByLabelText('Foto da variação 1') as HTMLInputElement;
    const inputVar2 = screen.getByLabelText('Foto da variação 2') as HTMLInputElement;
    expect(inputVar1.files?.[0]?.name).toBe('azul.png');
    expect(inputVar2.files?.[0]?.name).toBe('preto.png');
  });
});

describe('DialogCadastroProduto — fotos e travas', () => {
  // jsdom não implementa URL.createObjectURL/revokeObjectURL — necessário desde o item 7 da
  // auditoria (miniatura da capa na etapa 1), que passou a chamar createObjectURL sempre que
  // um arquivo de capa é escolhido (vários testes aqui fazem upload de capa).
  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((f: File) => `blob:${f.name}`),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  });

  // uploadFotoProdutoMock é compartilhado com o describe seguinte (lote de fotos), que conta
  // chamadas absolutas — sem isto, os testes daqui vazam contagem para lá.
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(URL, 'createObjectURL');
    Reflect.deleteProperty(URL, 'revokeObjectURL');
    uploadFotoProdutoMock.mockClear();
  });

  // D6: pendência de IA ou de estoque NÃO pode esconder o upload — a foto é o que o operador
  // veio fazer, e ele fica sem nenhum caminho para enviá-la.
  it('mostra os campos de foto mesmo com filaOk false', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: false, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000005' }],
    });
    const user = userEvent.setup();
    renderDialog();
    await user.type(screen.getByLabelText('Nome'), 'Produto Teste');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '10');
    await preencherEmbalagem(user, 1);
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    expect(await screen.findByText(/não foi enfileirado/)).toBeInTheDocument();
    expect(screen.getByLabelText('Capa')).toBeInTheDocument();
  });

  // Achado 3 (revisão final): `enviandoFotos` volta a `null` mesmo quando o lote termina com
  // falha — sem a trava, "Fechar" descartava os `File` pendentes sem nenhum aviso.
  it('fechar com foto pendente de reenvio exige confirmação antes de descartar', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000005' }],
    });
    uploadFotoProdutoMock.mockRejectedValueOnce(new Error('falhou'));
    const onFechar = vi.fn();
    const user = userEvent.setup();
    renderDialogCom({ onFechar });
    await user.type(screen.getByLabelText('Nome'), 'Produto Teste');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '10');
    await preencherEmbalagem(user, 1);
    await user.upload(screen.getByLabelText('Capa'), new File(['c'], 'capa.png', { type: 'image/png' }));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    expect(await screen.findByText(/Falha ao enviar a foto de/)).toBeInTheDocument();

    // "Fechar" não fecha direto: abre a confirmação, sem descartar nada ainda.
    await user.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(onFechar).not.toHaveBeenCalled();
    expect(screen.getByText('Fechar sem reenviar as fotos que falharam?')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Fechar mesmo assim' }));
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  // A mesma trava vale para "Ir para a Revisão": ele também chama `onFechar` por baixo (para
  // fechar o diálogo antes de navegar), então também descartaria o `File` pendente sem avisar.
  it('"Ir para a Revisão" com foto pendente também exige confirmação, e navega ao confirmar', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000005' }],
    });
    uploadFotoProdutoMock.mockRejectedValueOnce(new Error('falhou'));
    const onFechar = vi.fn();
    const user = userEvent.setup();
    renderDialogCom({ onFechar });
    await user.type(screen.getByLabelText('Nome'), 'Produto Teste');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '10');
    await preencherEmbalagem(user, 1);
    await user.upload(screen.getByLabelText('Capa'), new File(['c'], 'capa.png', { type: 'image/png' }));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    expect(await screen.findByText(/Falha ao enviar a foto de/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ir para a Revisão' }));
    expect(onFechar).not.toHaveBeenCalled();
    expect(screen.getByText('Fechar sem reenviar as fotos que falharam?')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Fechar mesmo assim' }));
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it('não fecha enquanto o cadastro está em voo', async () => {
    let resolver: (v: unknown) => void = () => {};
    cadastrarProdutoMock.mockImplementationOnce(() => new Promise((r) => { resolver = r; }));
    const onFechar = vi.fn();
    const user = userEvent.setup();
    renderDialogCom({ onFechar });
    await user.type(screen.getByLabelText('Nome'), 'Produto Teste');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '10');
    await preencherEmbalagem(user, 1);
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    await user.keyboard('{Escape}');
    expect(onFechar).not.toHaveBeenCalled();
    resolver({ loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [], variacoes: [] });
  });
});

// Item 1 da auditoria (o mais importante): as fotos escolhidas na etapa 1 sobem com sucesso
// dentro de subirLoteDeFotos, mas a etapa 2 voltava a mostrar inputs de arquivo VAZIOS para
// os mesmos alvos — o operador lia isso como "perdi minha foto". A etapa 2 precisa mostrar
// uma marca de "enviada" (com miniatura) para todo alvo que subiu com sucesso, e NÃO
// re-exibir o input de arquivo pra ele.
describe('DialogCadastroProduto — etapa 2 não pede de novo foto já enviada (item 1)', () => {
  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((f: File) => `blob:${f.name}`),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  });

  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(URL, 'createObjectURL');
    Reflect.deleteProperty(URL, 'revokeObjectURL');
    uploadFotoProdutoMock.mockClear();
  });

  it('após cadastro com capa e foto de variação enviadas com sucesso, etapa 2 esconde os inputs e marca "✓ enviada"', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000005' }],
    });
    const user = userEvent.setup();
    renderDialog();

    await user.type(screen.getByLabelText('Nome'), 'Produto Teste');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '10');
    await preencherEmbalagem(user, 1);
    await user.upload(screen.getByLabelText('Capa'), new File(['c'], 'capa.png', { type: 'image/png' }));
    await user.upload(screen.getByLabelText('Foto da variação 1'), new File(['a'], 'azul.png', { type: 'image/png' }));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(uploadFotoProdutoMock).toHaveBeenCalledTimes(2));

    // Não pode voltar a pedir a foto que já subiu.
    expect(screen.queryByLabelText('Capa')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('00000005')).not.toBeInTheDocument();
    // E precisa deixar claro, pro operador, que a foto já está lá.
    expect(screen.getAllByText('✓ enviada').length).toBeGreaterThanOrEqual(2);
  });
});

describe('DialogCadastroProduto — lote de fotos (casamento posicional)', () => {
  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((f: File) => `blob:${f.name}`),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  });

  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(URL, 'createObjectURL');
    Reflect.deleteProperty(URL, 'revokeObjectURL');
    uploadFotoProdutoMock.mockClear();
  });

  // Cobre a cadeia inteira que a task descreve como de maior risco: fotos escolhidas na
  // etapa 1 (capa + por variação), uma linha removida do MEIO antes do submit (reindexa
  // `linhas`), e o lote sobe cada arquivo pro id certo — usando o `loteId` que veio da
  // RESPOSTA do cadastro, não de `resultado` (que ainda está `null` no momento da chamada).
  it('sobe capa e fotos de variação casando por posição, mesmo após remover a linha do meio', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000005' }, { id: 'v2', codigo: '00000006' }],
    });
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: /Adicionar variação/ }));
    await user.click(screen.getByRole('button', { name: /Adicionar variação/ }));

    await user.type(screen.getByLabelText('Nome'), 'Produto Teste');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '10');
    await preencherEmbalagem(user, 1);
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 2'), '10');
    await preencherEmbalagem(user, 2);
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 3'), '10');
    await preencherEmbalagem(user, 3);

    const capaFile = new File(['c'], 'capa.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText('Capa'), capaFile);

    const fotoAzul = new File(['a'], 'azul.png', { type: 'image/png' });
    const fotoPreto = new File(['p'], 'preto.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText('Foto da variação 1'), fotoAzul);
    await user.upload(screen.getByLabelText('Foto da variação 3'), fotoPreto);

    // Remove a variação do meio DEPOIS de escolher os arquivos — é o cenário que quebraria
    // sob `key={indice}` (bug antigo) ou sob qualquer casamento que não seja por posição.
    await user.click(screen.getByRole('button', { name: 'Remover variação 2' }));

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(uploadFotoProdutoMock).toHaveBeenCalledTimes(3));

    expect(uploadFotoProdutoMock).toHaveBeenCalledWith(
      'owner-1', 'l1', capaFile, { tipo: 'capa', familiaId: 'f1' },
    );
    // linhas[0] (azul) ↔ variacoes[0] (v1); linhas[1] (preto, era a 3ª antes da remoção) ↔
    // variacoes[1] (v2) — prova que a remoção reindexou `linhas` e o casamento seguiu junto.
    expect(uploadFotoProdutoMock).toHaveBeenCalledWith(
      'owner-1', 'l1', fotoAzul, { tipo: 'variacao', variacaoId: 'v1' },
    );
    expect(uploadFotoProdutoMock).toHaveBeenCalledWith(
      'owner-1', 'l1', fotoPreto, { tipo: 'variacao', variacaoId: 'v2' },
    );
  });

  // Achado (revisão de baixas): o comentário em `salvar()` chama a 2ª invalidação de
  // `QK.produtosEstoqueResumo` de "OBRIGATÓRIA" — a 1ª roda antes dos uploads, e `imagem_path` /
  // `capa_storage_path` só são gravados dentro de `uploadFotoProduto`, chamado pelo lote
  // automático. Sem um teste pinando essa chamada, um refactor futuro podia removê-la
  // (parecendo redundante) e o card voltaria a ficar com placeholder mesmo com a foto já
  // enviada, sem nenhum teste acusando.
  //
  // `uploadFotoProdutoMock` REJEITA de propósito: `subirFoto` só invalida o resumo no
  // caminho de SUCESSO (antes do `toast.success`), então com sucesso ela mascararia a remoção
  // da 2ª invalidação de `salvar()` — o total continuaria >= 2 mesmo sem a linha "OBRIGATÓRIA"
  // (1ª do cadastro + a de `subirFoto`). Forçando a falha, a invalidação de `subirFoto` não
  // dispara, e o total só bate 2 se a 2ª chamada de `salvar()` (incondicional, roda depois de
  // `subirLoteDeFotos` mesmo com falha) ainda existir — é essa, especificamente, que este
  // teste prova.
  it('lote automático de fotos invalida resumo estoque pelo menos duas vezes mesmo quando o upload da foto falha', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000005' }],
    });
    uploadFotoProdutoMock.mockRejectedValueOnce(new Error('falhou'));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DialogCadastroProduto aberto onFechar={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Nome'), 'Produto Teste');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '10');
    await preencherEmbalagem(user, 1);

    const fotoAzul = new File(['a'], 'azul.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText('Foto da variação 1'), fotoAzul);

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    // Espera o lote terminar (falha reportada), não um segundo act() só pra aguardar a
    // invalidação em si.
    expect(await screen.findByText(/Falha ao enviar a foto de/)).toBeInTheDocument();

    const chamadasResumo = invalidateSpy.mock.calls.filter(
      ([arg]) => (arg as { queryKey?: unknown[] } | undefined)?.queryKey?.[0] === QK.produtosEstoqueResumo[0],
    );
    expect(chamadasResumo.length).toBeGreaterThanOrEqual(2);
  });

  // Achado real: retry idempotente pode devolver o cadastro ORIGINAL da edge, com uma
  // contagem de variações diferente do formulário atual (linhas editadas entre tentativas).
  // Casar por índice nesse caso arriscaria gravar a foto no SKU errado — o fix trava o
  // casamento de variação inteiro e avisa o operador em vez de arriscar.
  it('contagem de variações divergente: não casa foto de variação, mas a capa sobe normalmente e o operador é avisado', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000005' }], // edge devolveu só 1 variação
    });
    const user = userEvent.setup();
    renderDialog();

    // Formulário atual tem 2 linhas — diverge do retorno da edge (1 variação).
    await user.click(screen.getByRole('button', { name: /Adicionar variação/ }));

    await user.type(screen.getByLabelText('Nome'), 'Produto Teste');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '10');
    await preencherEmbalagem(user, 1);
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 2'), '10');
    await preencherEmbalagem(user, 2);

    // Capa presente neste cenário — precisa provar que a divergência de VARIAÇÃO não
    // arrasta a capa junto pro `if` de bloqueio (a capa casa por `familiaId`, não índice).
    const capaFile = new File(['c'], 'capa.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText('Capa'), capaFile);

    const fotoAzul = new File(['a'], 'azul.png', { type: 'image/png' });
    const fotoPreto = new File(['p'], 'preto.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText('Foto da variação 1'), fotoAzul);
    await user.upload(screen.getByLabelText('Foto da variação 2'), fotoPreto);

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    // O operador é avisado.
    expect(await screen.findByText(/contagem divergente/)).toBeInTheDocument();

    // Positiva: a capa sobe normalmente, mesmo com a divergência de variação.
    await waitFor(() => expect(uploadFotoProdutoMock).toHaveBeenCalledWith(
      'owner-1', 'l1', capaFile, { tipo: 'capa', familiaId: 'f1' },
    ));

    // Negativa: nenhuma foto de variação foi enviada por índice.
    expect(uploadFotoProdutoMock).not.toHaveBeenCalledWith(
      expect.anything(), expect.anything(), expect.anything(),
      expect.objectContaining({ tipo: 'variacao' }),
    );
    // Só a capa foi chamada — prova que a capa é a ÚNICA coisa que subiu.
    expect(uploadFotoProdutoMock).toHaveBeenCalledTimes(1);
  });
});

// T5 (plano 2026-08-08, botão Cadastrar na Viabilidade): a Viabilidade pré-preenche o diálogo
// com o que já sabe sobre o produto. `origem` NUNCA entra — é a trava mais importante (V-3,
// ADR-0055/0107): campo nem existe no tipo `CadastroInicial`, e o teste abaixo prova em runtime
// que o rádio continua sem seleção e o botão continua travado mesmo com `inicial` completo.
describe('DialogCadastroProduto — prop inicial (pré-preenchimento da Viabilidade)', () => {
  const INICIAL_COMPLETO: CadastroInicial = {
    nomePai: 'Cicaplast Baume B5+',
    descricaoPai: 'REPARAÇÃO INTENSIVA DE TRIPLA AÇÃO',
    variacao: {
      gtin: '7908615000244',
      preco: '70',
      custo: '67,57',
      pesoGramas: '300',
      alturaCm: '6',
      larguraCm: '11',
      comprimentoCm: '16',
    },
  };

  it('aplica inicial ao abrir: nome, descrição e campos da variação preenchidos', () => {
    renderDialogCom({ inicial: INICIAL_COMPLETO });

    expect(screen.getByLabelText('Nome')).toHaveValue('Cicaplast Baume B5+');
    expect(screen.getByLabelText('Descrição')).toHaveValue('REPARAÇÃO INTENSIVA DE TRIPLA AÇÃO');
    expect(screen.getByLabelText('GTIN da variação 1')).toHaveValue('7908615000244');
    expect(screen.getByLabelText('Preço mínimo (líquido) da variação 1')).toHaveValue('70');
    expect(screen.getByLabelText('Custo da variação 1')).toHaveValue('67,57');
    expect(screen.getByLabelText('Peso (g) da variação 1')).toHaveValue('300');
    expect(screen.getByLabelText('Altura (cm) da variação 1')).toHaveValue('6');
    expect(screen.getByLabelText('Largura (cm) da variação 1')).toHaveValue('11');
    expect(screen.getByLabelText('Comprimento (cm) da variação 1')).toHaveValue('16');
  });

  // Teste-trava da V-3: mesmo com `inicial` completo (que inclui preço, campo obrigatório para
  // destravar o botão), `origem` continua sem seleção e "Cadastrar" continua desabilitado.
  it('inicial NÃO seleciona origem: rádios desmarcados e "Cadastrar" desabilitado', () => {
    renderDialogCom({ inicial: INICIAL_COMPLETO });

    expect(screen.getByRole('radio', { name: 'Nacional' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Importado' })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
  });

  it('sem inicial, o formulário abre como hoje (Estoque intacto)', () => {
    renderDialog();

    expect(screen.getByLabelText('Nome')).toHaveValue('');
    expect(screen.getByLabelText('Descrição')).toHaveValue('');
    expect(screen.getByLabelText('GTIN da variação 1')).toHaveValue('');
    expect(screen.getByLabelText('Preço mínimo (líquido) da variação 1')).toHaveValue('');
    expect(screen.getByLabelText('Custo da variação 1')).toHaveValue('');
    expect(screen.getByLabelText('Unidade')).toHaveValue('UN');
  });

  it('fechar e reabrir com inicial novo reaplica o snapshot novo', () => {
    const { fechar, reabrir } = renderDialogControlado();
    reabrir({ nomePai: 'Produto A', variacao: { gtin: '111' } });
    expect(screen.getByLabelText('Nome')).toHaveValue('Produto A');
    expect(screen.getByLabelText('GTIN da variação 1')).toHaveValue('111');

    fechar();
    reabrir({ nomePai: 'Produto B', variacao: { gtin: '222' } });

    expect(screen.getByLabelText('Nome')).toHaveValue('Produto B');
    expect(screen.getByLabelText('GTIN da variação 1')).toHaveValue('222');
  });

  it('onCadastrado é chamado uma vez após sucesso do cadastro', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000005' }],
    });
    const onCadastrado = vi.fn();
    const user = userEvent.setup();
    renderDialogCom({ onCadastrado });

    await preencherEEnviar(user, 'Produto Teste');

    await waitFor(() => expect(onCadastrado).toHaveBeenCalledTimes(1));
  });
});

// F3(c), fix round 1: sem o módulo fiscal, `sugerir-ncm` nunca deveria ser chamada — a maioria
// dos testes deste arquivo já roda com `modulosMock` no default (`[]`), este só torna a
// asserção negativa explícita.
it('DialogCadastroProduto sem o módulo fiscal nunca invoca sugerir-ncm', async () => {
  const user = userEvent.setup();
  renderDialog();
  await preencherEEnviar(user, 'Produto Sem Fiscal');
  const chamadas = (supabase.functions.invoke as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
  expect(chamadas).not.toContain('sugerir-ncm');
});

// ADR-0135 D-9: com o módulo fiscal ativo, o cadastro ganha uma etapa no meio (dados+variações
// → fiscal → fotos). O caminho sem módulo (todo o resto deste arquivo) fica intacto — a
// etapa fiscal só existe atrás do `useModulosHabilitados` mockado abaixo.
describe('DialogCadastroProduto — etapa fiscal (ADR-0135 D-9)', () => {
  beforeEach(() => {
    modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
    (supabase.rpc as ReturnType<typeof vi.fn>).mockImplementation(rpcNcmPadrao);
    (supabase.functions.invoke as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: { ncm: '39269090', justificativa: 'plástico reciclado' }, error: null,
    });
  });
  afterEach(() => {
    modulosMock.mockReturnValue({ data: [], isLoading: false });
    cadastrarProdutoMock.mockClear();
    // mockClear (não mockReset): reset apaga a IMPLEMENTAÇÃO do mock compartilhado
    // (`supabase.functions.invoke` é uma única instância pra todo o arquivo) — quem adicionar
    // describe depois deste herdaria um `vi.fn()` sem implementação alguma. mockClear só zera
    // o histórico de chamadas; o `beforeEach` acima já ressseta a implementação a cada teste.
    (supabase.functions.invoke as ReturnType<typeof vi.fn>).mockClear();
  });

  async function avancarParaEtapaFiscal(user: ReturnType<typeof userEvent.setup>) {
    expect(screen.getByText('Cadastrar produto · etapa 1 de 3')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Nome'), 'Produto Fiscal');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '10');
    await preencherEmbalagem(user, 1);
    await user.click(screen.getByRole('button', { name: 'Avançar' }));
    expect(await screen.findByText('Cadastrar produto · etapa 2 de 3')).toBeInTheDocument();
  }

  it('Avançar leva à etapa fiscal, que busca a sugestão de NCM uma vez e só grava no clique', async () => {
    const user = userEvent.setup();
    renderDialog();
    await avancarParaEtapaFiscal(user);

    expect(supabase.functions.invoke).toHaveBeenCalledWith(
      'sugerir-ncm', { body: { nome: 'Produto Fiscal', descricao: undefined } },
    );
    await waitFor(() => expect(screen.getByRole('button', { name: /39269090/ })).toBeInTheDocument());
    expect(screen.getByLabelText('NCM')).toHaveValue('');

    await user.click(screen.getByRole('button', { name: /39269090/ }));
    expect(screen.getByLabelText('NCM')).toHaveValue('39269090');
    expect(supabase.functions.invoke).toHaveBeenCalledTimes(1);
  });

  it('NCM inexistente mostra o erro e trava o Cadastrar; NCM oficial mostra a descrição', async () => {
    const user = userEvent.setup();
    renderDialog();
    await avancarParaEtapaFiscal(user);
    await escolherNoSelect(user, /Origem fiscal/i, '0');
    await escolherNoSelect(user, 'CSOSN', '102');

    await user.type(screen.getByLabelText('NCM'), '75937727');
    expect(await screen.findByText('NCM 75937727 não existe na tabela oficial')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();

    await user.clear(screen.getByLabelText('NCM'));
    await user.type(screen.getByLabelText('NCM'), '62034900');
    expect(await screen.findByText(/^6203\.49\.00 — /)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();
  });

  it('falha na consulta do NCM: avisa e trava o Cadastrar; colar com pontos normaliza e valida', async () => {
    const user = userEvent.setup();
    renderDialog();
    await avancarParaEtapaFiscal(user);
    await escolherNoSelect(user, /Origem fiscal/i, '0');
    await escolherNoSelect(user, 'CSOSN', '102');
    (supabase.rpc as ReturnType<typeof vi.fn>).mockResolvedValue({ data: null, error: { message: 'boom' } });
    await user.type(screen.getByLabelText('NCM'), '62034900');
    expect(await screen.findByText('Não foi possível verificar o NCM')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();

    (supabase.rpc as ReturnType<typeof vi.fn>).mockImplementation(rpcNcmPadrao);
    await user.clear(screen.getByLabelText('NCM'));
    await user.click(screen.getByLabelText('NCM'));
    await user.paste('6203.49.00');
    expect(screen.getByLabelText('NCM')).toHaveValue('62034900');
    expect(await screen.findByText(/^6203\.49\.00 — /)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();
  });

  it('Voltar retorna à etapa 1 sem perder os dados já digitados', async () => {
    const user = userEvent.setup();
    renderDialog();
    await avancarParaEtapaFiscal(user);

    await user.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.getByText('Cadastrar produto · etapa 1 de 3')).toBeInTheDocument();
    expect(screen.getByLabelText('Nome')).toHaveValue('Produto Fiscal');
  });

  it('Cadastrar fica travado até NCM/origem/CSOSN completos e envia fiscal no payload', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'lote-1', familiaId: 'fam-1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000001' }],
    });
    const user = userEvent.setup();
    renderDialog();
    await avancarParaEtapaFiscal(user);

    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();

    await user.type(screen.getByLabelText('NCM'), '39269090');
    await escolherNoSelect(user, /Origem fiscal/i, '0');
    await escolherNoSelect(user, 'CSOSN', '102');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled());

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    const payload = cadastrarProdutoMock.mock.calls[0][0];
    expect(payload.fiscal).toEqual({
      ncm: '39269090', cest: null, origemNfe: 0, fci: null, exTipi: null, tributacaoIcms: '102',
      descricaoFiscal: null,
    });
  });

  // F3(a), fix round 1: Voltar não deve refazer a busca — a etapa fiscal já tem sugestão
  // (guard `sugestaoNcm` truthy em dialog-cadastro-produto.tsx).
  it('Avançar → Voltar → Avançar dispara a sugestão de NCM uma vez só', async () => {
    const user = userEvent.setup();
    renderDialog();
    await avancarParaEtapaFiscal(user);
    await waitFor(() => expect(supabase.functions.invoke).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole('button', { name: 'Voltar' }));
    await user.click(screen.getByRole('button', { name: 'Avançar' }));
    expect(await screen.findByText('Cadastrar produto · etapa 2 de 3')).toBeInTheDocument();

    expect(supabase.functions.invoke).toHaveBeenCalledTimes(1);
  });

  // F1/F3(b), fix round 1: fechar ANTES da resposta de sugerir-ncm chegar e reabrir com um
  // produto novo não pode deixar a resposta tardia do produto anterior vazar pro formulário
  // novo. Sem a flag `ignore` no cleanup do effect, este teste falhava mostrando o NCM do
  // Produto A rotulado como sugestão do Produto B.
  it('fechar antes da resposta e reabrir com produto novo re-dispara com o nome novo, sem vazar a sugestão antiga', async () => {
    const invoke = supabase.functions.invoke as ReturnType<typeof vi.fn>;
    let resolveA: (v: unknown) => void = () => {};
    invoke.mockImplementationOnce(() => new Promise((resolve) => { resolveA = resolve; }));

    const user = userEvent.setup();
    const { fechar, reabrir } = renderDialogControlado();

    await user.type(screen.getByLabelText('Nome'), 'Produto A');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '10');
    await preencherEmbalagem(user, 1);
    await user.click(screen.getByRole('button', { name: 'Avançar' }));
    expect(await screen.findByText('Cadastrar produto · etapa 2 de 3')).toBeInTheDocument();
    expect(invoke).toHaveBeenNthCalledWith(1, 'sugerir-ncm', { body: { nome: 'Produto A', descricao: undefined } });

    // Fecha ANTES da resposta de A chegar — a etapa fiscal ainda está montada neste instante.
    fechar();
    reabrir({ nomePai: 'Produto B' });

    // Resposta tardia do produto A resolve DEPOIS do fechar/reabrir.
    resolveA({ data: { ncm: '11111111', justificativa: 'produto A (stale)' }, error: null });

    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '10');
    await preencherEmbalagem(user, 1);
    await user.click(screen.getByRole('button', { name: 'Avançar' }));
    expect(await screen.findByText('Cadastrar produto · etapa 2 de 3')).toBeInTheDocument();

    // A resposta de B (mockResolvedValue do beforeEach) é a que deve aparecer — nunca a de A.
    await waitFor(() => expect(screen.getByRole('button', { name: /39269090/ })).toBeInTheDocument());
    expect(screen.queryByText(/11111111/)).not.toBeInTheDocument();
    expect(invoke).toHaveBeenNthCalledWith(2, 'sugerir-ncm', { body: { nome: 'Produto B', descricao: undefined } });
  });
});

// Revert do ADR-0166 (spec 2026-09-19 §1): o eixo Gênero/Tamanho/Cor saiu deste dialog e virou
// tela própria (dialog-cadastro-grade.tsx). Uma org COM roupa habilitada tem que ver aqui
// exatamente o que uma org sem tipo nenhum vê.
describe('DialogCadastroProduto — sem eixo de grade, mesmo com tipo habilitado', () => {
  beforeEach(() => tiposProdutoMock.mockReturnValue({ data: ['roupa'] }));
  afterEach(() => tiposProdutoMock.mockReturnValue({ data: [] as string[] }));

  it('org de roupa NÃO vê Gênero, nem Tamanho na variação, nem o gerador de variações', () => {
    renderDialogCom();
    expect(screen.queryByLabelText(/^Gênero/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tamanho da variação 1')).not.toBeInTheDocument();
    expect(screen.queryByText('Gerar variações')).not.toBeInTheDocument();
  });

  it('o botão libera sem gênero — o gate condicional de hoje não existe mais', async () => {
    const user = userEvent.setup();
    renderDialogCom();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta Básica');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Cor / nome da variação 1'), 'Azul');
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '50');
    await preencherEmbalagem(user, 1);
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();
  });

  // O payload NÃO pode perder os campos: `genero` e `tamanho` continuam existindo no contrato da
  // edge e o dialog de grade depende deles. Um "revert limpo" que os apagasse de `montarPayload`
  // quebraria a outra tela em silêncio — é o único teste que trava isso.
  it('payload continua carregando genero: null e tamanho: null', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'lote-1', familiaId: 'fam-1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000001' }],
    });
    const user = userEvent.setup();
    renderDialogCom();
    await user.type(screen.getByLabelText('Nome'), 'Camiseta Básica');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Cor / nome da variação 1'), 'Azul');
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '50');
    await preencherEmbalagem(user, 1);

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    const payload = cadastrarProdutoMock.mock.calls[0][0];
    expect(payload).toHaveProperty('genero', null);
    expect(payload.variacoes[0]).toHaveProperty('tamanho', null);
  });
});

// Estoque: o operador ficava ~15 s olhando a etapa de fotos subir sem saber se tinha terminado.
// Com `irParaRevisaoAoConcluir`, o formulário segue "processando" até abrir a Revisão.
describe('DialogCadastroProduto — irParaRevisaoAoConcluir', () => {
  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((f: File) => `blob:${f.name}`),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  });
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(URL, 'createObjectURL');
    Reflect.deleteProperty(URL, 'revokeObjectURL');
    uploadFotoProdutoMock.mockClear();
  });

  function OndeEstou() {
    return <span data-testid="rota">{useLocation().pathname}</span>;
  }
  function renderIrParaRevisao(onFechar: () => void) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/estoque']}>
          <OndeEstou />
          <DialogCadastroProduto aberto onFechar={onFechar} irParaRevisaoAoConcluir />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }
  async function preencherComCapa(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('Nome'), 'Produto Teste');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '10');
    await preencherEmbalagem(user, 1);
    await user.upload(screen.getByLabelText('Capa'), new File(['c'], 'capa.png', { type: 'image/png' }));
  }

  it('segue processando durante o upload e abre a Revisão ao terminar sem pendência', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000005' }],
    });
    let terminarUpload: () => void = () => {};
    uploadFotoProdutoMock.mockImplementationOnce(() => new Promise<void>((r) => { terminarUpload = r; }));
    const onFechar = vi.fn();
    const user = userEvent.setup();
    renderIrParaRevisao(onFechar);
    await preencherComCapa(user);
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    // Ainda no formulário, com o sinal de processando — não na etapa de fotos.
    expect(await screen.findByRole('button', { name: 'Enviando fotos (0/1)…' })).toBeDisabled();
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText(/Fotos do produto · etapa/)).not.toBeInTheDocument();
    // Formulário congelado: editar aqui não seria salvo e trocar linhas desalinharia as fotos.
    expect(screen.getByLabelText('Nome')).toBeDisabled();
    expect(screen.getByRole('button', { name: /Adicionar variação/ })).toBeDisabled();

    terminarUpload();
    await waitFor(() => expect(screen.getByTestId('rota')).toHaveTextContent('/revisao/l1'));
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it('com foto que falhou, para na etapa de fotos e não navega', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000005' }],
    });
    uploadFotoProdutoMock.mockRejectedValueOnce(new Error('falhou'));
    const onFechar = vi.fn();
    const user = userEvent.setup();
    renderIrParaRevisao(onFechar);
    await preencherComCapa(user);
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    expect(await screen.findByText(/Falha ao enviar a foto de/)).toBeInTheDocument();
    expect(screen.getByTestId('rota')).toHaveTextContent('/estoque');
    expect(onFechar).not.toHaveBeenCalled();
  });
});

// ADR-0181 D-4/D-10: cadastro aberto pela importação de nota de compra.
describe('DialogCadastroProduto — origemNota (ADR-0181)', () => {
  const inicialNota: CadastroInicial = {
    nomePai: 'Short masculino', descricaoFiscal: 'Short masculino', fornecedor: 'FORNECEDOR TESTE LTDA',
    marca: 'Marca Teste',
    custo: 10, fiscal: { ncm: '62034900', origemNfe: 0, tributacaoIcms: '' },
    origemSugerida: 'nacional', sugestaoDaNota: true, refNota: `nfe:${'1'.repeat(44)}:1`,
  };
  afterEach(() => {
    modulosMock.mockReturnValue({ data: [], isLoading: false });
    cadastrarProdutoMock.mockClear();
  });

  function renderNota(onCadastrado?: (r: { codigoPai: string }) => void, avisoSemGrade = false) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DialogCadastroProduto
            aberto onFechar={() => {}} inicial={inicialNota} origemNota onCadastrado={onCadastrado}
            avisoSemGrade={avisoSemGrade}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('origem nasce vazia com o selo, sem estoque inicial, e o payload sai sem estoque e com origemNota', async () => {
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'lote-1', familiaId: 'fam-1', codigoPai: '00000010', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000011' }],
    });
    const onCadastrado = vi.fn();
    const antes = cadastrarProdutoMock.mock.calls.length;
    const user = userEvent.setup();
    renderNota(onCadastrado);

    expect(screen.getByRole('radio', { name: 'Nacional' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Importado' })).not.toBeChecked();
    expect(screen.getByText(/Sugestão da nota: Nacional — escolha para confirmar/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Estoque inicial da variação 1')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Custo da variação 1')).toHaveValue('10');
    expect(screen.getByLabelText('Fornecedor')).toHaveValue('FORNECEDOR TESTE LTDA');

    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '25');

    await preencherEmbalagem(user, 1);
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    // Baseline, não `toHaveBeenCalledTimes(1)`: o describe anterior não limpa o histórico do mock.
    await waitFor(() => expect(cadastrarProdutoMock.mock.calls.length).toBe(antes + 1));
    const payload = cadastrarProdutoMock.mock.calls.at(-1)![0];
    expect(payload.origemNota).toBe(true);
    expect(payload.marca).toBe('Marca Teste');
    expect(payload.refNota).toBe(`nfe:${'1'.repeat(44)}:1`);
    expect(payload.origem).toBe('nacional');
    expect(payload.variacoes[0]).not.toHaveProperty('estoqueInicial');
    expect(payload.variacoes[0].custo).toBe(10);
    await waitFor(() => expect(onCadastrado).toHaveBeenCalledWith({ codigoPai: '00000010' }));
    // Etapa de fotos: só "Fechar" — "Ir para a Revisão" sairia do assistente da nota.
    expect(await screen.findByRole('button', { name: 'Fechar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ir para a Revisão' })).not.toBeInTheDocument();
  });

  // Emenda ADR-0188 (2026-11-07): o fornecedor da nota é revendedor — sem marca, o ML recebia a
  // drogaria como BRAND/MANUFACTURER. Na nota a marca é obrigatória e nasce vazia.
  it('marca vazia na nota trava o Cadastrar e pede a marca', async () => {
    const user = userEvent.setup();
    const { marca: _sem, ...semMarca } = inicialNota;
    renderNotaCom(semMarca);
    expect(screen.getByLabelText(/^Marca/)).toHaveValue('');
    expect(screen.getByText('Informe a marca.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '25');
    await preencherEmbalagem(user, 1);
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
    await user.type(screen.getByLabelText(/^Marca/), 'Eucerin');
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();
  });

  it('avisoSemGrade mostra como habilitar a grade', () => {
    renderNota(undefined, true);
    expect(screen.getByText(/Para cadastrar grade \(tamanho\), habilite roupa\/calçado em Configurações/)).toBeInTheDocument();
  });

  it('com módulo fiscal: origem pré-selecionada com selo, NCM/origem NF-e prefilled, CSOSN vazio e "Conferi" obrigatório', async () => {
    modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
    (supabase.rpc as ReturnType<typeof vi.fn>).mockImplementation(rpcNcmPadrao);
    (supabase.functions.invoke as ReturnType<typeof vi.fn>).mockResolvedValue({ data: { ncm: null }, error: null });
    const user = userEvent.setup();
    renderNota();

    expect(screen.getByRole('radio', { name: 'Nacional' })).toBeChecked();
    expect(screen.getByText(/Veio da nota: Nacional — confira/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '25');
    await preencherEmbalagem(user, 1);
    await user.click(screen.getByRole('button', { name: 'Avançar' }));

    expect(await screen.findByLabelText('NCM')).toHaveValue('62034900');
    expect(screen.getByRole('combobox', { name: /Origem fiscal/i })).toHaveTextContent('0 — Nacional');
    expect(screen.getByRole('combobox', { name: 'CSOSN' })).toHaveTextContent('Selecione…');
    expect(screen.getByLabelText('Descrição na nota fiscal')).toHaveValue('Short masculino');
    expect(screen.getAllByText(/Veio da nota do fornecedor/)).toHaveLength(2);

    await escolherNoSelect(user, 'CSOSN', '102');
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ }));
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();
  });

  function renderNotaCom(inicial: CadastroInicial) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DialogCadastroProduto aberto onFechar={() => {}} origemNota inicial={inicial} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('prefill completo: CSOSN 500 e CEST com selo; trocar o CSOSN depois do "Conferi" desmarca e trava', async () => {
    modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
    (supabase.rpc as ReturnType<typeof vi.fn>).mockImplementation(rpcNcmPadrao);
    (supabase.functions.invoke as ReturnType<typeof vi.fn>).mockResolvedValue({ data: { ncm: null }, error: null });
    const user = userEvent.setup();
    renderNotaCom({
      ...inicialNota,
      fiscal: { ncm: '62034900', origemNfe: 0, tributacaoIcms: '500', cest: '2805900' },
      avisosNota: { classe: 'st', codigoFornecedor: '60', interestadual: false, semPadrao: false },
    });
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '25');
    await preencherEmbalagem(user, 1);
    await user.click(screen.getByRole('button', { name: 'Avançar' }));

    expect(await screen.findByLabelText('CEST')).toHaveValue('2805900');
    expect(screen.getByRole('combobox', { name: 'CSOSN' })).toHaveTextContent('500');
    expect(screen.getByText(/Nota do fornecedor com ST \(60\) — CSOSN 500\./)).toBeInTheDocument();
    // O CSOSN nunca é copiado do fornecedor (D-10): o selo dele não pode dizer que veio da nota.
    expect(screen.getByText(/CSOSN de saída da empresa — confira/)).toBeInTheDocument();
    expect(screen.getAllByText(/Veio da nota do fornecedor/)).toHaveLength(3);

    await user.click(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ }));
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();
    await escolherNoSelect(user, 'CSOSN', '102');
    expect(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
  });

  it('sem CEST na nota: exige "Este produto não se enquadra em CEST"; digitar o CEST dispensa o checkbox', async () => {
    modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
    (supabase.rpc as ReturnType<typeof vi.fn>).mockImplementation(rpcNcmPadrao);
    (supabase.functions.invoke as ReturnType<typeof vi.fn>).mockResolvedValue({ data: { ncm: null }, error: null });
    const user = userEvent.setup();
    renderNotaCom({
      ...inicialNota,
      fiscal: { ncm: '62034900', origemNfe: 0, tributacaoIcms: '102' },
      avisosNota: { classe: 'sem_st', codigoFornecedor: '102', interestadual: false, semPadrao: false },
    });
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '25');
    await preencherEmbalagem(user, 1);
    await user.click(screen.getByRole('button', { name: 'Avançar' }));

    expect(await screen.findByText(/A nota não trouxe CEST/)).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ }));
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /^Este produto não se enquadra em CEST/ }));
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();
    // Digitar o CEST derruba "Conferi"; refeito, o checkbox de CEST deixou de ser exigido.
    await user.type(screen.getByLabelText('CEST'), '2805900');
    expect(screen.queryByRole('checkbox', { name: /^Este produto não se enquadra em CEST/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ }));
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();
  });

  describe('ADR-0197: CEST pela tabela oficial', () => {
    const rpcCest = (candidatos: object[]) => (fn: string, args: { p_codigos: string[] }) =>
      fn === 'cest_candidatos' ? Promise.resolve({ data: candidatos, error: null }) : rpcNcmPadrao(fn, args);
    const unico = { cest: '2001400', ncm_prefixo: '33049910', descricao: 'Cremes de beleza', exato: true };
    const solar = { cest: '2001600', ncm_prefixo: '33049990', descricao: 'Preparações solares', exato: true };
    const pele = { cest: '2001500', ncm_prefixo: '33049990', descricao: 'Cuidados da pele', exato: true };

    async function abrir(candidatos: object[], cest?: string) {
      modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
      (supabase.rpc as ReturnType<typeof vi.fn>).mockClear();
      (supabase.rpc as ReturnType<typeof vi.fn>).mockImplementation(rpcCest(candidatos));
      (supabase.functions.invoke as ReturnType<typeof vi.fn>).mockResolvedValue({ data: { ncm: null }, error: null });
      const user = userEvent.setup();
      renderNotaCom({
        ...inicialNota,
        fiscal: { ncm: '33049910', origemNfe: 0, tributacaoIcms: '102', ...(cest ? { cest } : {}) },
        avisosNota: { classe: 'sem_st', codigoFornecedor: '00', interestadual: false, semPadrao: false },
      });
      await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '25');
      await preencherEmbalagem(user, 1);
      await user.click(screen.getByRole('button', { name: 'Avançar' }));
      return user;
    }

    it('candidato único preenche com selo da tabela e descrição, e o "Conferi" segue obrigatório', async () => {
      await abrir([unico]);
      await waitFor(() => expect(screen.getByLabelText('CEST')).toHaveValue('2001400'));
      expect(screen.getByText(/Sugerido pela tabela oficial — confira/)).toBeInTheDocument();
      expect(screen.getByText('Cremes de beleza')).toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ })).not.toBeChecked();
      expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
    });

    it('vários candidatos não preenchem; o clique escolhe', async () => {
      const user = await abrir([pele, solar]);
      const botao = await screen.findByRole('button', { name: /2001600 — Preparações solares/ });
      expect(screen.getByLabelText('CEST')).toHaveValue('');
      await user.click(botao);
      expect(screen.getByLabelText('CEST')).toHaveValue('2001600');
      expect(screen.getByText(/Sugerido pela tabela oficial — confira/)).toBeInTheDocument();
    });

    it('nenhum candidato mantém a declaração obrigatória', async () => {
      const user = await abrir([]);
      expect(await screen.findByText(/não consta da tabela oficial/)).toBeInTheDocument();
      await user.click(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ }));
      expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
      await user.click(screen.getByRole('checkbox', { name: /^Este produto não se enquadra em CEST/ }));
      expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();
    });

    it('CEST do XML não consulta a tabela; digitar outro valor tira o selo "Veio da nota"', async () => {
      const user = await abrir([unico], '2805900');
      expect(await screen.findByLabelText('CEST')).toHaveValue('2805900');
      expect(vi.mocked(supabase.rpc).mock.calls.some(([fn]) => fn === 'cest_candidatos')).toBe(false);
      const selos = screen.getAllByText(/Veio da nota do fornecedor/).length;
      await user.type(screen.getByLabelText('CEST'), '{Backspace}1');
      expect(screen.getAllByText(/Veio da nota do fornecedor/)).toHaveLength(selos - 1);
    });
  });

  function elementoNota(aberto: boolean, inicial: CadastroInicial, qc: QueryClient) {
    return (
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DialogCadastroProduto aberto={aberto} onFechar={() => {}} origemNota inicial={inicial} />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }
  const novoQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const prepararFiscal = () => {
    modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
    (supabase.rpc as ReturnType<typeof vi.fn>).mockImplementation(rpcNcmPadrao);
    (supabase.functions.invoke as ReturnType<typeof vi.fn>).mockResolvedValue({ data: { ncm: null }, error: null });
  };
  async function irParaEtapaFiscal(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('Preço mínimo (líquido) da variação 1'), '25');
    await preencherEmbalagem(user, 1);
    await user.click(screen.getByRole('button', { name: 'Avançar' }));
  }

  it('módulo fiscal chega DEPOIS da abertura: a origem da nota é pré-selecionada', async () => {
    modulosMock.mockReturnValue({ data: [], isLoading: false });
    const qc = novoQc();
    const { rerender } = render(elementoNota(true, inicialNota, qc));
    expect(screen.getByRole('radio', { name: 'Nacional' })).not.toBeChecked();
    modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
    rerender(elementoNota(true, inicialNota, qc));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Nacional' })).toBeChecked());
  });

  it('módulo fiscal chega depois e o operador já escolheu a origem: a escolha não é sobrescrita', async () => {
    modulosMock.mockReturnValue({ data: [], isLoading: false });
    const qc = novoQc();
    const user = userEvent.setup();
    const { rerender } = render(elementoNota(true, inicialNota, qc));
    await user.click(screen.getByRole('radio', { name: 'Importado' }));
    modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
    rerender(elementoNota(true, inicialNota, qc));
    expect(screen.getByRole('radio', { name: 'Importado' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Nacional' })).not.toBeChecked();
  });

  it('fechar e reabrir zera as confirmações ("Conferi" desmarcado)', async () => {
    prepararFiscal();
    const qc = novoQc();
    const user = userEvent.setup();
    const { rerender } = render(elementoNota(true, inicialNota, qc));
    await irParaEtapaFiscal(user);
    await user.click(await screen.findByRole('checkbox', { name: /^Conferi os dados fiscais/ }));
    expect(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ })).toBeChecked();

    rerender(elementoNota(false, inicialNota, qc));
    rerender(elementoNota(true, inicialNota, qc));
    await irParaEtapaFiscal(user);
    expect(await screen.findByRole('checkbox', { name: /^Conferi os dados fiscais/ })).not.toBeChecked();
  });

  it('o payload leva CEST, FCI e CSOSN pré-preenchidos pela nota (origem NF-e 5)', async () => {
    prepararFiscal();
    cadastrarProdutoMock.mockResolvedValueOnce({
      loteId: 'l1', familiaId: 'f1', codigoPai: '00000010', filaOk: true, falhasEstoque: [],
      variacoes: [{ id: 'v1', codigo: '00000011' }],
    });
    const antes = cadastrarProdutoMock.mock.calls.length;
    const user = userEvent.setup();
    renderNotaCom({
      ...inicialNota,
      fiscal: { ncm: '62034900', origemNfe: 5, tributacaoIcms: '500', cest: '2805900', fci: 'B01F70AF-10BF-4B1F-848C-65FF57F616FE' },
      avisosNota: { classe: 'st', codigoFornecedor: '60', interestadual: false, semPadrao: false },
    });
    await irParaEtapaFiscal(user);
    await user.click(await screen.findByRole('checkbox', { name: /^Conferi os dados fiscais/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    await waitFor(() => expect(cadastrarProdutoMock.mock.calls.length).toBe(antes + 1));
    expect(cadastrarProdutoMock.mock.calls.at(-1)![0].fiscal).toMatchObject({
      ncm: '62034900', origemNfe: 5, tributacaoIcms: '500', cest: '2805900', fci: 'B01F70AF-10BF-4B1F-848C-65FF57F616FE',
    });
  });

  it('CEST veio da nota e o operador apaga: Cadastrar só libera com "Este produto não se enquadra em CEST"', async () => {
    prepararFiscal();
    const user = userEvent.setup();
    renderNotaCom({
      ...inicialNota,
      fiscal: { ncm: '62034900', origemNfe: 0, tributacaoIcms: '500', cest: '2805900' },
      avisosNota: { classe: 'st', codigoFornecedor: '60', interestadual: false, semPadrao: false },
    });
    await irParaEtapaFiscal(user);
    await user.clear(await screen.findByLabelText('CEST'));
    await user.click(screen.getByRole('checkbox', { name: /^Conferi os dados fiscais/ }));
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /^Este produto não se enquadra em CEST/ }));
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeEnabled();
  });

  it('Viabilidade (sem sugestaoDaNota): origemSugerida NÃO pré-seleciona a origem (V-3)', () => {
    modulosMock.mockReturnValue({ data: ['fiscal'], isLoading: false });
    renderDialogCom({ inicial: { nomePai: 'X', origemSugerida: 'nacional' } });
    expect(screen.getByRole('radio', { name: 'Nacional' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Importado' })).not.toBeChecked();
  });
});

describe('DialogCadastroProduto — marca própria (ADR-0188)', () => {
  afterEach(() => { cadastrarProdutoMock.mockClear(); marcaOrgMock.mockReturnValue({ data: undefined }); });

  it('sem marca própria: campo opcional e vazio não manda marca', async () => {
    marcaOrgMock.mockReturnValue({ data: { marca_propria: false, marca_padrao: null } });
    const user = userEvent.setup();
    renderDialog();
    expect(screen.getByLabelText(/^Marca/)).toHaveValue('');
    expect(screen.queryByText('Informe a marca.')).not.toBeInTheDocument();
    await preencherEEnviar(user, 'Produto');
    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    expect(cadastrarProdutoMock.mock.calls[0][0]).not.toHaveProperty('marca');
  });

  // Emenda 2026-11-07: a marca preenchida é a que vai ao ML (BRAND/MANUFACTURER), em qualquer org.
  it('sem marca própria: marca preenchida vai no payload', async () => {
    marcaOrgMock.mockReturnValue({ data: { marca_propria: false, marca_padrao: null } });
    const user = userEvent.setup();
    renderDialog();
    await user.type(screen.getByLabelText(/^Marca/), 'Eucerin');
    await preencherEEnviar(user, 'Produto');
    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    expect(cadastrarProdutoMock.mock.calls[0][0].marca).toBe('Eucerin');
  });

  it('com marca própria: campo pré-preenchido, editável, vai no payload', async () => {
    marcaOrgMock.mockReturnValue({ data: { marca_propria: true, marca_padrao: 'Zaven' } });
    const user = userEvent.setup();
    renderDialog();
    const campo = screen.getByLabelText(/^Marca/);
    expect(campo).toHaveValue('Zaven');
    await user.clear(campo);
    await user.type(campo, ' Lacoste ');
    await preencherEEnviar(user, 'Produto');
    await waitFor(() => expect(cadastrarProdutoMock).toHaveBeenCalledTimes(1));
    expect(cadastrarProdutoMock.mock.calls[0][0].marca).toBe('Lacoste');
  });

  it('marca vazia bloqueia o Cadastrar e pede a marca', async () => {
    marcaOrgMock.mockReturnValue({ data: { marca_propria: true, marca_padrao: 'Zaven' } });
    const user = userEvent.setup();
    renderDialog();
    await user.clear(screen.getByLabelText(/^Marca/));
    await user.type(screen.getByLabelText('Nome'), 'Produto');
    await user.click(screen.getByRole('radio', { name: 'Nacional' }));
    expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeDisabled();
    expect(screen.getByText('Informe a marca.')).toBeInTheDocument();
  });

  it('fechar e reabrir devolve a marca da org', async () => {
    marcaOrgMock.mockReturnValue({ data: { marca_propria: true, marca_padrao: 'Zaven' } });
    const user = userEvent.setup();
    const { fechar, reabrir } = renderDialogControlado();
    await user.clear(screen.getByLabelText(/^Marca/));
    await user.type(screen.getByLabelText(/^Marca/), 'Outra');
    fechar();
    reabrir();
    expect(screen.getByLabelText(/^Marca/)).toHaveValue('Zaven');
  });
});

describe('fiscalDoInicial', () => {
  it('copia CSOSN, CEST e FCI da nota', () => {
    expect(fiscalDoInicial({ fiscal: { tributacaoIcms: '500', cest: '2805900', fci: 'X' } })).toMatchObject({
      tributacaoIcms: '500', cest: '2805900', fci: 'X',
    });
  });
});
