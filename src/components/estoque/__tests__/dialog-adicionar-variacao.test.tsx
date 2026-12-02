// ADR-0129 (Task 6): dialog "Adicionar variação" — versão simplificada do cadastro
// (dialog-cadastro-produto.tsx) para clonar uma família publicada + N cores novas num lote de
// UPDATE. Cobre os critérios de aceite 3 (sem foto não salva) e 5 (lote em voo bloqueia), mais
// o payload que a edge `adicionar-variacoes-familia` espera.
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { DialogAdicionarVariacao } from '../dialog-adicionar-variacao';
import { QK } from '@/lib/queries';
import type { ProdutoEstoqueResumo } from '@/lib/produtos-saldo';
import type { FamiliaStatusRow } from '@/lib/estoque-update-status';

vi.mock('@/hooks/useConfiguracoes', async (orig) => ({ ...(await orig<object>()), usePisoPlanilha: () => ({ data: 'liquido' }) }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

const invokeMock = vi.fn();
const familiaPrefillDataMock = vi.fn();
const conflitoVariacoesMock = vi.fn(() => [] as Array<Record<string, unknown>>);

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: 'user-1' } } }) },
    functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
    from: (table: string) => {
      if (table === 'variacoes') {
        return { select: () => ({ in: () => Promise.resolve({ data: conflitoVariacoesMock(), error: null }) }) };
      }
      if (table !== 'familias') throw new Error(`tabela inesperada no mock: ${table}`);
      // Espelha a query real (select→eq→order→limit) só o suficiente para o dialog: sempre
      // resolve com o array que o teste armou em familiaPrefillDataMock.
      return {
        select: () => ({
          in: () => Promise.resolve({ data: [], error: null }),
          eq: () => ({
            order: () => ({
              limit: () => Promise.resolve({ data: familiaPrefillDataMock(), error: null }),
            }),
          }),
        }),
      };
    },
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
// buildStoragePath fica REAL (função pura) — só uploadFile é mockado (não bate rede real);
// devolve o próprio path recebido, o que permite o teste de payload conferir o formato completo.
vi.mock('@/lib/storage', async (orig) => ({
  ...(await orig<typeof import('@/lib/storage')>()),
  uploadFile: (_bucket: string, path: string) => Promise.resolve(path),
}));

const famRowsMock = vi.fn<() => FamiliaStatusRow[]>(() => []);
vi.mock('@/lib/estoque-update-status', async (orig) => ({
  ...(await orig<typeof import('@/lib/estoque-update-status')>()),
  fetchFamiliasNaoPublicadas: () => Promise.resolve(famRowsMock()),
}));

const produto: ProdutoEstoqueResumo = {
  codigoPai: '00000004', nomePai: 'Protetor Solar', descricaoPai: null,
  capaStoragePath: null, capaMlPictureId: null, fornecedor: 'Eucerin', unidade: 'UN', origem: 'nacional',
  mlItemId: 'MLB123', criadoEm: '2026-08-01T10:00:00Z', saldoTotal: 20, qtdSkus: 1, skuUnico: '00000005',
  gtins: ['4005800241901'], codigos: ['00000005'], cores: ['incolor'], nomes: [], temTamanho: false,
};

function renderDialog(onFechar = vi.fn(), qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  render(
    <QueryClientProvider client={qc}>
      <DialogAdicionarVariacao produto={produto} aberto onFechar={onFechar} />
    </QueryClientProvider>,
  );
  return onFechar;
}

async function preencherLinha(
  user: ReturnType<typeof userEvent.setup>,
  n: number,
  { codigo = '00000006', comFoto = true, estoqueInicial = '5' }:
    { codigo?: string; comFoto?: boolean; estoqueInicial?: string } = {},
) {
  if (codigo) await user.type(screen.getByLabelText(`Código (SKU) da variação ${n}`), codigo);
  await user.type(screen.getByLabelText(`Cor / nome da variação ${n}`), 'Azul');
  await user.type(screen.getByLabelText(`Preço mínimo (líquido) da variação ${n}`), '10');
  if (estoqueInicial) {
    await user.type(screen.getByLabelText(`Estoque inicial da variação ${n}`), estoqueInicial);
  }
  if (comFoto) {
    await user.upload(
      screen.getByLabelText(`Foto da variação ${n}`),
      new File(['a'], `azul-${n}.png`, { type: 'image/png' }),
    );
  }
}

beforeEach(() => {
  invokeMock.mockReset();
  familiaPrefillDataMock.mockReset();
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.warning).mockReset();
  vi.mocked(toast.error).mockReset();
  famRowsMock.mockReset();
  famRowsMock.mockReturnValue([]);
  // Família canônica com uma irmã de referência (peso/dimensões pro prefill, D-6).
  familiaPrefillDataMock.mockReturnValue([{
    id: 'fam-canonica-1',
    variacoes: [{
      codigo: '00000005', peso_gramas: 100, altura_cm: 5, largura_cm: 5, comprimento_cm: 5,
      excluida_da_publicacao: false,
    }],
  }]);
  // jsdom não implementa URL.createObjectURL/revokeObjectURL — CampoFoto chama isso sempre que
  // uma linha tem `arquivo` (mesmo mock de dialog-cadastro-produto.test.tsx).
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn((f: File) => `blob:${f.name}`),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
});

afterEach(() => {
  // cleanup() explícito ANTES de remover o mock — ver dialog-cadastro-produto.test.tsx.
  cleanup();
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
});

const BOTAO_SALVAR = () => screen.getByRole('button', { name: 'Salvar' });

/** Confere se o <label> do campo mostra o rótulo seguido do "*" vermelho. Não dá pra usar
 *  `getByText('X *')` puro: `getNodeText` do testing-library só olha os nós de texto DIRETOS
 *  do elemento, e o "*" mora num `<span>` filho — então comparamos `textContent` (recursivo)
 *  do próprio <label> em vez do texto que o matcher recebe. Restrito a `LABEL` porque, sem
 *  prefixo/sufixo (ex.: Estoque inicial), a div-pai tem o MESMO textContent do label — sem essa
 *  restrição a query acha 2 elementos e lança. Também não dá pra usar `getByLabelText`: o
 *  `aria-label` não leva o "*" (só o texto visível, linha-variacao-form.tsx). */
function labelMostraObrigatorio(texto: string): boolean {
  return !!screen.queryByText((_, el) => el?.tagName === 'LABEL' && el.textContent === `${texto} *`);
}

/** Mesma ideia, pro rótulo "Foto" — não é um <label> (o campo de arquivo não é um <input> nativo
 *  rotulável por ele), é um <span>; restringe pela âncora ("Foto" como texto direto) em vez do
 *  textContent completo, senão bateria também no texto "Escolher foto" do dropzone. */
function fotoMostraObrigatorio(): boolean {
  return screen.getByText('Foto', { exact: true }).textContent === 'Foto *';
}

describe('DialogAdicionarVariacao', () => {
  // Achado do Diego (16/09/2026): campos que o submit trava (nome/estoque inicial/foto, D-4 do
  // ADR-0129) não mostravam o "*" vermelho — só Preço mostrava, herdado do cadastro (ADR-0094),
  // onde nome/estoque são opcionais. Os dois formulários compartilham LinhaVariacaoForm, então
  // a obrigatoriedade tem que ser passada explicitamente por tela, não vir hard-coded no campo.
  it('marca nome, estoque inicial e foto com "*" vermelho (obrigatórios só nesta tela)', async () => {
    renderDialog();
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    expect(labelMostraObrigatorio('Cor / nome')).toBe(true);
    expect(labelMostraObrigatorio('Estoque inicial')).toBe(true);
    expect(labelMostraObrigatorio('Preço mínimo (líquido)')).toBe(true);
    expect(fotoMostraObrigatorio()).toBe(true);
    // GTIN, Custo e as dimensões continuam opcionais — não podem ganhar "*" por engano.
    expect(labelMostraObrigatorio('GTIN')).toBe(false);
    expect(labelMostraObrigatorio('Custo')).toBe(false);
  });

  it('botão travado sem foto em alguma linha', async () => {
    const user = userEvent.setup();
    renderDialog();
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await preencherLinha(user, 1, { comFoto: false });
    expect(BOTAO_SALVAR()).toBeDisabled();
  });

  it('botão travado com código duplicado entre linhas', async () => {
    const user = userEvent.setup();
    renderDialog();
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await preencherLinha(user, 1, { codigo: '00000006' });
    await user.click(screen.getByRole('button', { name: /Adicionar variação/ }));
    await preencherLinha(user, 2, { codigo: '00000006' });
    expect(BOTAO_SALVAR()).toBeDisabled();
  });

  // '123' e '00000123' são o MESMO código depois de normalizarCodigo8 (edge) — o form precisa
  // barrar essa dupla como se fossem idênticos, senão os dois passam e a edge (ou o banco)
  // rejeita depois de já ter subido as fotos.
  it('botão travado com códigos que colidem só depois do padStart (\'123\' vs \'00000123\')', async () => {
    const user = userEvent.setup();
    renderDialog();
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await preencherLinha(user, 1, { codigo: '123' });
    await user.click(screen.getByRole('button', { name: /Adicionar variação/ }));
    await preencherLinha(user, 2, { codigo: '00000123' });
    expect(BOTAO_SALVAR()).toBeDisabled();
  });

  it('botão travado com código inválido (letras)', async () => {
    const user = userEvent.setup();
    renderDialog();
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await preencherLinha(user, 1, { codigo: 'abc' });
    expect(BOTAO_SALVAR()).toBeDisabled();
  });

  it('estoque inicial 0 trava e mostra erro', async () => {
    const user = userEvent.setup();
    renderDialog();
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await preencherLinha(user, 1, { estoqueInicial: '0' });
    expect(BOTAO_SALVAR()).toBeDisabled();
    // Mensagem aparece assim que o campo é preenchido (sem gate por `tentouSalvar`): o botão
    // já está desabilitado neste estado, e um clique nele nunca dispara o handler de submit.
    expect(screen.getByText('Estoque inicial deve ser maior que zero.')).toBeInTheDocument();
  });

  it('família em voo mostra banner e trava submit', async () => {
    famRowsMock.mockReturnValue([
      { codigo_pai: '00000004', status: 'processando', operacao: 'UPDATE', criado_em: '2026-08-19T10:00:00Z' },
    ]);
    const user = userEvent.setup();
    renderDialog();
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await screen.findByText(/Já existe uma atualização em andamento/);
    await preencherLinha(user, 1);
    expect(BOTAO_SALVAR()).toBeDisabled();
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('submit sobe fotos e chama a edge com payload correto', async () => {
    invokeMock.mockResolvedValue({
      data: { loteId: 'lote-1', familiaId: 'fam-nova-1', publicacaoOk: true, falhasEstoque: [] },
      error: null,
    });
    const onFechar = vi.fn();
    const user = userEvent.setup();
    renderDialog(onFechar);
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await preencherLinha(user, 1, { codigo: '00000006' });
    await waitFor(() => expect(BOTAO_SALVAR()).not.toBeDisabled());

    await user.click(BOTAO_SALVAR());

    await waitFor(() => expect(invokeMock).toHaveBeenCalledTimes(1));
    const [nome, opts] = invokeMock.mock.calls[0] as [string, { body: Record<string, unknown> }];
    expect(nome).toBe('adicionar-variacoes-familia');
    expect(opts.body.familia_id).toBe('fam-canonica-1');
    expect(typeof opts.body.chave).toBe('string');
    const variacoes = opts.body.variacoes as Array<Record<string, unknown>>;
    expect(variacoes).toHaveLength(1);
    expect(variacoes[0]).toMatchObject({
      codigo: '00000006', nome: 'Azul', preco: 10, estoqueInicial: 5,
    });
    expect(variacoes[0]!.imagemPath).toMatch(/^owner-1\/.+\/00000006-azul-1\.png$/);
    // Task 7 (INV-1, Codex #12): o corpo INTEIRO enviado à edge — não só um subconjunto — precisa
    // continuar exatamente assim depois do roteador de grade entrar em Estoque.tsx. Nenhum campo
    // de tamanho/grade (`tamanho`, `fotoDeCodigo`) pode vazar para este fluxo simples.
    const { imagemPath: _imagemPath, ...resto } = variacoes[0]!;
    expect(resto).toEqual({
      codigo: '00000006', nome: 'Azul', gtin: null, preco: 10, custo: null, estoqueInicial: 5,
      pesoGramas: 100, alturaCm: 5, larguraCm: 5, comprimentoCm: 5,
    });

    await waitFor(() => expect(onFechar).toHaveBeenCalled());
  });

  // Extensão do D-6 (2026-08-21): custo e preço mínimo raramente mudam entre cores do mesmo
  // produto — pré-preencher da irmã evita o admin ter que ir consultar a outra variação antes
  // de digitar. Igual a peso/dimensões, continua editável.
  it('409 de SKU duplicado deixa o erro fixo no diálogo, dizendo qual produto usa o código', async () => {
    invokeMock.mockResolvedValue({
      data: null,
      error: {
        context: new Response(
          JSON.stringify({ error: 'Código já usado por outro produto nesta organização.', conflitos: ['00000006'] }),
          { status: 409 },
        ),
      },
    });
    conflitoVariacoesMock.mockReturnValue([
      { codigo: '00000006', nome: 'Tecido Oxford Natal Est.5', familia_id: 'fam-outra' },
    ]);
    const onFechar = vi.fn();
    const user = userEvent.setup();
    renderDialog(onFechar);
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await preencherLinha(user, 1, { codigo: '00000006' });
    await waitFor(() => expect(BOTAO_SALVAR()).not.toBeDisabled());

    await user.click(BOTAO_SALVAR());

    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Código já usado por outro produto nesta organização.');
    expect(alerta).toHaveTextContent('6: já é "Tecido Oxford Natal Est.5" (outro produto)');
    expect(onFechar).not.toHaveBeenCalled();
  });

  it('pré-preenche custo e preço mínimo da variação irmã', async () => {
    familiaPrefillDataMock.mockReturnValue([{
      id: 'fam-canonica-1',
      variacoes: [{
        codigo: '00000005', peso_gramas: 100, altura_cm: 5, largura_cm: 5, comprimento_cm: 5,
        custo: 12.5, preco: 29.9, excluida_da_publicacao: false,
      }],
    }]);
    invokeMock.mockResolvedValue({
      data: { loteId: 'lote-1', familiaId: 'fam-nova-1', publicacaoOk: true, falhasEstoque: [] },
      error: null,
    });
    const user = userEvent.setup();
    renderDialog();
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await waitFor(() => expect(
      screen.getByLabelText('Preço mínimo (líquido) da variação 1'),
    ).toHaveValue('29.9'));
    expect(screen.getByLabelText('Custo da variação 1')).toHaveValue('12.5');

    // Não digita preço/custo — só o resto — e confirma que o valor pré-preenchido vai no payload.
    await user.type(screen.getByLabelText('Código (SKU) da variação 1'), '00000006');
    await user.type(screen.getByLabelText('Cor / nome da variação 1'), 'Azul');
    await user.type(screen.getByLabelText('Estoque inicial da variação 1'), '5');
    await user.upload(
      screen.getByLabelText('Foto da variação 1'),
      new File(['a'], 'azul.png', { type: 'image/png' }),
    );
    await waitFor(() => expect(BOTAO_SALVAR()).not.toBeDisabled());
    await user.click(BOTAO_SALVAR());

    await waitFor(() => expect(invokeMock).toHaveBeenCalledTimes(1));
    const [, opts] = invokeMock.mock.calls[0] as [string, { body: Record<string, unknown> }];
    const variacoes = opts.body.variacoes as Array<Record<string, unknown>>;
    expect(variacoes[0]).toMatchObject({ custo: 12.5, preco: 29.9 });
  });

  // A consulta do prefill não pede ordem das variações: sem `order by` a ordem que o
  // PostgREST devolve pode mudar sozinha (vacuum, edição de linha, plano novo) e a cor nova
  // nasceria com o custo/preço de uma irmã diferente a cada vez. A escolha é por menor código.
  it('escolhe a irmã de MENOR CÓDIGO, não a primeira que o PostgREST devolver', async () => {
    familiaPrefillDataMock.mockReturnValue([{
      id: 'fam-canonica-1',
      variacoes: [
        // Devolvidas fora de ordem de propósito: é o que o Postgres pode fazer sem `order by`.
        {
          codigo: '00000009', peso_gramas: 900, altura_cm: 9, largura_cm: 9, comprimento_cm: 9,
          custo: 99.9, preco: 199.9, excluida_da_publicacao: false,
        },
        {
          codigo: '00000005', peso_gramas: 100, altura_cm: 5, largura_cm: 5, comprimento_cm: 5,
          custo: 12.5, preco: 29.9, excluida_da_publicacao: false,
        },
      ],
    }]);
    renderDialog();
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await waitFor(() => expect(
      screen.getByLabelText('Custo da variação 1'),
    ).toHaveValue('12.5'));
    expect(screen.getByLabelText('Preço mínimo (líquido) da variação 1')).toHaveValue('29.9');
    expect(screen.getByLabelText('Peso (g) da variação 1')).toHaveValue('100');
  });

  // Cor `excluida_da_publicacao` ficou de fora do anúncio por estar incompleta (sem foto ou
  // estoque 0, ADR-0016) — é onde mora custo/preço que ninguém revisou. A cor nova não deve
  // herdar dela enquanto houver uma irmã de verdade no anúncio.
  it('ignora a irmã excluída da publicação, mesmo sendo a de menor código', async () => {
    familiaPrefillDataMock.mockReturnValue([{
      id: 'fam-canonica-1',
      variacoes: [
        {
          codigo: '00000005', peso_gramas: 900, altura_cm: 9, largura_cm: 9, comprimento_cm: 9,
          custo: 99.9, preco: 199.9, excluida_da_publicacao: true,
        },
        {
          codigo: '00000007', peso_gramas: 100, altura_cm: 5, largura_cm: 5, comprimento_cm: 5,
          custo: 12.5, preco: 29.9, excluida_da_publicacao: false,
        },
      ],
    }]);
    renderDialog();
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByLabelText('Custo da variação 1')).toHaveValue('12.5'));
    expect(screen.getByLabelText('Preço mínimo (líquido) da variação 1')).toHaveValue('29.9');
    expect(screen.getByLabelText('Peso (g) da variação 1')).toHaveValue('100');
  });

  // Família recém-cadastrada pode não ter NENHUMA cor no anúncio ainda. Prefill aproximado
  // continua melhor que campo vazio: cai na de menor código.
  it('sem nenhuma irmã publicada, cai na de menor código', async () => {
    familiaPrefillDataMock.mockReturnValue([{
      id: 'fam-canonica-1',
      variacoes: [
        {
          codigo: '00000009', peso_gramas: 900, altura_cm: 9, largura_cm: 9, comprimento_cm: 9,
          custo: 99.9, preco: 199.9, excluida_da_publicacao: true,
        },
        {
          codigo: '00000005', peso_gramas: 100, altura_cm: 5, largura_cm: 5, comprimento_cm: 5,
          custo: 12.5, preco: 29.9, excluida_da_publicacao: true,
        },
      ],
    }]);
    renderDialog();
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByLabelText('Custo da variação 1')).toHaveValue('12.5'));
    expect(screen.getByLabelText('Peso (g) da variação 1')).toHaveValue('100');
  });

  // Achado 2026-08-21: a contagem do card (QK.produtosEstoqueResumo) já era invalidada, mas a
  // lista EXPANDIDA de variações (QK.variacoesEstoque, query separada — produto-card.tsx) não —
  // o operador via "(11)" no cabeçalho e só 8 linhas na tabela, sem nenhuma indicação de que
  // faltava atualizar.
  it('submit com sucesso invalida a lista de variações do produto (QK.variacoesEstoque)', async () => {
    invokeMock.mockResolvedValue({
      data: { loteId: 'lote-1', familiaId: 'fam-nova-1', publicacaoOk: true, falhasEstoque: [] },
      error: null,
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const user = userEvent.setup();
    renderDialog(vi.fn(), qc);
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await preencherLinha(user, 1, { codigo: '00000006' });
    await waitFor(() => expect(BOTAO_SALVAR()).not.toBeDisabled());

    await user.click(BOTAO_SALVAR());

    await waitFor(() => expect(invokeMock).toHaveBeenCalledTimes(1));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: QK.variacoesEstoque(produto.codigoPai) });
  });

  // Pedido do Diego (2026-08-21): badge por linha nas variações que acabaram de ser adicionadas.
  // O marcador precisa ir NORMALIZADO ('123' -> '00000123') — é o formato que a tabela mostra,
  // vindo do banco (a edge normaliza antes de gravar).
  it('submit com sucesso marca os SKUs desta submissão (normalizados) em QK.variacoesRecemAdicionadas', async () => {
    invokeMock.mockResolvedValue({
      data: { loteId: 'lote-1', familiaId: 'fam-nova-1', publicacaoOk: true, falhasEstoque: [] },
      error: null,
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup();
    renderDialog(vi.fn(), qc);
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await preencherLinha(user, 1, { codigo: '123' });
    await waitFor(() => expect(BOTAO_SALVAR()).not.toBeDisabled());

    await user.click(BOTAO_SALVAR());

    await waitFor(() => expect(invokeMock).toHaveBeenCalledTimes(1));
    expect(qc.getQueryData(QK.variacoesRecemAdicionadas(produto.codigoPai))).toEqual(['00000123']);
  });

  // Mesmo efeito de "processando" do dialog-criar-kit.tsx (ADR-0079/glow-effect-sombra): o
  // diálogo precisa avisar visualmente que o UPDATE está em voo, não só o texto do botão.
  it('aplica o efeito glow-effect-sombra e aria-busy enquanto salva', async () => {
    let resolverInvoke: (v: unknown) => void;
    invokeMock.mockReturnValue(new Promise((resolve) => { resolverInvoke = resolve; }));
    const user = userEvent.setup();
    renderDialog();
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await preencherLinha(user, 1, { codigo: '00000006' });
    await waitFor(() => expect(BOTAO_SALVAR()).not.toBeDisabled());

    await user.click(BOTAO_SALVAR());

    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(dialog).toHaveAttribute('aria-busy', 'true'));
    expect(dialog).toHaveClass('glow-effect-sombra');

    resolverInvoke!({
      data: { loteId: 'lote-1', familiaId: 'fam-nova-1', publicacaoOk: true, falhasEstoque: [] },
      error: null,
    });
    await waitFor(() => expect(dialog).toHaveAttribute('aria-busy', 'false'));
    expect(dialog).not.toHaveClass('glow-effect-sombra');
  });

  // "200 não prova canal atualizado" — mesmo racional do push de estoque no ML
  // (reference_estoque_push_ml): publicacaoOk=false e falhasEstoque não podem virar sucesso
  // silencioso só porque a chamada HTTP não deu erro.
  it('publicacaoOk=false e falhasEstoque avisam por toast, mas ainda fecham o diálogo', async () => {
    invokeMock.mockResolvedValue({
      data: {
        loteId: 'lote-1', familiaId: 'fam-nova-1', publicacaoOk: false,
        falhasEstoque: ['00000006: falha no ledger'],
      },
      error: null,
    });
    const onFechar = vi.fn();
    const user = userEvent.setup();
    renderDialog(onFechar);
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await preencherLinha(user, 1, { codigo: '00000006' });
    await waitFor(() => expect(BOTAO_SALVAR()).not.toBeDisabled());

    await user.click(BOTAO_SALVAR());

    await waitFor(() => expect(onFechar).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('Variações enviadas'));
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('publicação não foi disparada'));
    expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('00000006: falha no ledger'));
  });
});

describe('DialogAdicionarVariacao — modo nota (ADR-0181 D-8)', () => {
  const REF = 'nfe:26261011222333000181550010000010511000030324:1';
  function renderNota(onConcluido = vi.fn(), onFechar = vi.fn()) {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <DialogAdicionarVariacao produto={produto} aberto onFechar={onFechar} refNota={REF} estoqueFixo={7} onConcluido={onConcluido} />
      </QueryClientProvider>,
    );
    return { onConcluido, onFechar };
  }

  it('sem "adicionar linha", estoque fixo travado, refNota no corpo e onConcluido com o código da edge', async () => {
    const user = userEvent.setup();
    invokeMock.mockResolvedValue({
      data: { loteId: 'l', familiaId: 'f', publicacaoOk: true, falhasEstoque: ['00000006: lock'], codigos: ['00000006'] }, error: null,
    });
    const { onConcluido, onFechar } = renderNota();
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /Adicionar variação/ })).toBeNull();
    expect(screen.queryByLabelText('Estoque inicial da variação 1')).toBeNull();
    await preencherLinha(user, 1, { codigo: '6', estoqueInicial: '' });
    await user.click(BOTAO_SALVAR());
    await waitFor(() => expect(onConcluido).toHaveBeenCalledWith({ codigos: ['00000006'] }));
    const body = invokeMock.mock.calls[0][1].body;
    expect(body.refNota).toBe(REF);
    expect(body.variacoes).toHaveLength(1);
    expect(body.variacoes[0].estoqueInicial).toBe(7);
    const aviso = vi.mocked(toast.warning).mock.calls.map((c) => String(c[0])).join('\n');
    expect(aviso).toMatch(/será aplicado ao confirmar a importação da nota/);
    expect(aviso).not.toMatch(/Dar entrada/);
    expect(onFechar).toHaveBeenCalled();
  });

  it('sem refNota o corpo não ganha a chave (chamadores atuais intactos)', async () => {
    const user = userEvent.setup();
    invokeMock.mockResolvedValue({
      data: { loteId: 'l', familiaId: 'f', publicacaoOk: true, falhasEstoque: [], codigos: ['00000006'] }, error: null,
    });
    renderDialog();
    await waitFor(() => expect(familiaPrefillDataMock).toHaveBeenCalled());
    await preencherLinha(user, 1);
    await user.click(BOTAO_SALVAR());
    await waitFor(() => expect(invokeMock).toHaveBeenCalled());
    expect('refNota' in invokeMock.mock.calls[0][1].body).toBe(false);
  });
});
