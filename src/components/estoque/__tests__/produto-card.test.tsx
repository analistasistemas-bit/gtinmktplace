import { describe, expect, it, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { estiloGridProduto } from '@/lib/estoque-colunas';
import { ProdutoCard, CabecalhoProdutos, GRID_LINHA_PRODUTO, VARIACOES_VIRTUAL_THRESHOLD, VARIACAO_ROW_ESTIMATE_PX } from '../produto-card';
import { QK } from '@/lib/queries';
import type { ProdutoEstoqueResumo, VariacaoComSaldo } from '@/lib/produtos-saldo';
import type { DivergenciaEstoque } from '@/lib/queries';
import * as produtosSaldo from '@/lib/produtos-saldo';

vi.mock('@/hooks/useImageUrl', () => ({ useImageUrl: () => ({ data: null, isError: false }) }));

/** Status ao vivo dos anúncios — mutável por teste (o hook real chama a edge status-publicados). */
let statusItens: Array<{ ml_item_id: string; preco: number | null }> = [];
vi.mock('@/hooks/useStatusPublicados', () => ({
  useStatusPublicados: () => ({ data: { itens: statusItens } }),
}));
vi.mock('@/components/movimentos-estoque', () => ({
  MovimentosEstoque: () => <div>Movimentos de estoque</div>,
}));

// ADR-0188: marca por produto — hooks/lib mutáveis por teste.
const marcaOrgMock = vi.fn(() => ({ data: undefined as { marca_propria: boolean; marca_padrao: string | null } | undefined }));
vi.mock('@/hooks/useOrgEfetivaId', () => ({ useOrgEfetivaId: () => 'org-teste' }));
vi.mock('@/hooks/useMarcaOrg', () => ({ useMarcaOrg: () => marcaOrgMock() }));
let souAdmin = true;
vi.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ isAdmin: souAdmin }) }));
const fetchMarcaProdutoMock = vi.fn();
const atualizarMarcaFamiliaMock = vi.fn();
vi.mock('@/lib/marca-produto', () => ({
  fetchMarcaProduto: (...a: unknown[]) => fetchMarcaProdutoMock(...a),
  atualizarMarcaFamilia: (...a: unknown[]) => atualizarMarcaFamiliaMock(...a),
}));

const fetchVariacoesProdutoMock = vi.fn<typeof produtosSaldo.fetchVariacoesProduto>();
vi.mock('@/lib/produtos-saldo', async (orig) => ({
  ...(await orig<typeof import('@/lib/produtos-saldo')>()),
  fetchVariacoesProduto: (...args: Parameters<typeof produtosSaldo.fetchVariacoesProduto>) =>
    fetchVariacoesProdutoMock(...args),
}));

/** Gera N variações mock para testes de virtualização. */
function mockVariacoes(n: number, codigoBase = 1001): VariacaoComSaldo[] {
  return Array.from({ length: n }, (_, i) => ({
    codigo: `0000${String(codigoBase + i).padStart(4, '0')}`,
    nome: `Var ${i + 1}`,
    cor: 'incolor',
    gtin: `40058002419${String(i).padStart(2, '0')}`,
    estoque: i,
    custo: 10 + i,
    preco: 20 + i,
    pesoGramas: 100,
    alturaCm: 10,
    larguraCm: 10,
    comprimentoCm: 10,
    imagemPath: null,
    mlPictureId: null,
    mlItemId: null,
    kits: [],
    tamanho: null,
  }));
}

beforeEach(() => {
  fetchVariacoesProdutoMock.mockReset();
  fetchVariacoesProdutoMock.mockResolvedValue([]);
  statusItens = [];
  marcaOrgMock.mockReturnValue({ data: undefined });
  souAdmin = true;
  fetchMarcaProdutoMock.mockReset().mockResolvedValue({ marca: null, status: null, erro: null });
  atualizarMarcaFamiliaMock.mockReset().mockResolvedValue({ ok: true, publicado: true, status: 'pendente' });
});

const produtoMono: ProdutoEstoqueResumo = {
  codigoPai: '00000004', nomePai: 'Protetor Solar', descricaoPai: 'Descrição longa.',
  capaStoragePath: null, capaMlPictureId: null, fornecedor: 'Eucerin', unidade: 'UN', origem: 'nacional',
  mlItemId: null, criadoEm: '2026-08-01T10:00:00Z', saldoTotal: 20, qtdSkus: 1, skuUnico: '00000005',
  gtins: ['4005800241901'], codigos: ['00000005'], cores: ['incolor'], nomes: [], temTamanho: false,
};

const produto: ProdutoEstoqueResumo = {
  codigoPai: '00000004', nomePai: 'Protetor Solar', descricaoPai: 'Descrição longa.',
  capaStoragePath: null, capaMlPictureId: null, fornecedor: 'Eucerin', unidade: 'UN', origem: 'nacional',
  mlItemId: null, criadoEm: '2026-08-01T10:00:00Z', saldoTotal: 40, qtdSkus: 2, skuUnico: null,
  gtins: ['4005800241901', '4005800241902'], codigos: ['00000005', '00000006'], cores: ['incolor', 'branco'],
  nomes: [], temTamanho: false,
};

function renderCard(produtoFixture = produto, onDarEntrada = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ProdutoCard
        produto={produtoFixture} canais={[]}
        onDarEntrada={onDarEntrada}
      />
    </QueryClientProvider>,
  );
  return onDarEntrada;
}

/** O botão de entrada é rotulado com o produto (no mobile ele é só um ícone). */
const BOTAO_ENTRADA = /Dar entrada em Protetor Solar/;

describe('ProdutoCard', () => {
  it('foto da capa amplia sem abrir o card (nem ao fechar) e fica fora do botão do card', async () => {
    const user = userEvent.setup();
    renderCard({ ...produto, capaMlPictureId: '123-MLB9' });
    const card = screen.getByRole('button', { name: /^Protetor Solar/ });
    const lupa = screen.getByRole('button', { name: /ampliar foto de protetor solar/i });
    expect(card.contains(lupa)).toBe(false);

    await user.click(lupa);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect([...document.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toContain('https://http2.mlstatic.com/D_123-MLB9-O.jpg');
    await user.click(screen.getByRole('button', { name: /close|fechar/i }));
    expect(card).toHaveAttribute('aria-expanded', 'false');
  });

  it('sem foto: sem botão de ampliar', () => {
    renderCard();
    expect(screen.queryByRole('button', { name: /ampliar foto/i })).toBeNull();
  });

  it('expande por teclado e expõe aria-expanded', async () => {
    const user = userEvent.setup();
    renderCard();
    const botao = screen.getByRole('button', { name: /^Protetor Solar/ });
    expect(botao).toHaveAttribute('aria-expanded', 'false');
    botao.focus();
    await user.keyboard('{Enter}');
    expect(botao).toHaveAttribute('aria-expanded', 'true');
  });

  // O card sempre abre a entrada pelo PRODUTO: o diálogo lista as cores dele (produto de uma cor
  // vira uma lista de uma linha). Antes ele pré-selecionava o SKU só na monovariação — três
  // estados para uma regra só, e no multi-cor o diálogo recebia o código PAI como filtro de
  // texto e não achava nada (relato do Diego 03/09/2026).
  it('entrada é sempre pelo produto, sem pré-selecionar SKU', async () => {
    const user = userEvent.setup();
    const onDarEntrada = renderCard(produtoMono);
    await user.click(screen.getByRole('button', { name: BOTAO_ENTRADA }));
    expect(onDarEntrada).toHaveBeenCalledWith({ codigoPai: '00000004' });
  });

  // Guarda de regressão do defeito que originou o redesenho: tabela aninhada estoura a largura.
  it('o painel expandido não contém nenhuma <table>', async () => {
    const user = userEvent.setup();
    const { container } = render(<div />);
    renderCard();
    await user.click(screen.getByRole('button', { name: /^Protetor Solar/ }));
    expect(document.querySelectorAll('table')).toHaveLength(0);
    expect(container).toBeDefined();
  });

  it('produto multivariação não pré-seleciona SKU ao dar entrada', async () => {
    const user = userEvent.setup();
    const onDarEntrada = renderCard();
    await user.click(screen.getByRole('button', { name: BOTAO_ENTRADA }));
    expect(onDarEntrada).toHaveBeenCalledWith({ codigoPai: '00000004' });
  });

  // Remoção deliberada: `descricao_pai` é copy de marketing do anúncio (3 linhas por produto),
  // não informação de estoque. Era o maior bloco do painel e não respondia nenhuma pergunta
  // que o operador faz aqui. Se voltar a ser desejada, é um link para a Revisão, não um dump.
  it('o painel expandido não exibe a descrição de marketing do produto', async () => {
    const user = userEvent.setup();
    renderCard();
    await user.click(screen.getByRole('button', { name: /^Protetor Solar/ }));
    expect(screen.queryByText('Descrição longa.')).not.toBeInTheDocument();
  });

  // Cabeçalho e linha usam o MESMO template de grid: se um mudar sem o outro, os rótulos
  // deixam de bater com as colunas e o alinhamento (o ponto do redesenho) se perde.
  it('cabeçalho de colunas usa o mesmo template de grid da linha', () => {
    const { container } = render(<CabecalhoProdutos />);
    expect(container.firstElementChild!.className).toContain(GRID_LINHA_PRODUTO);
    expect((container.firstElementChild as HTMLElement).style.getPropertyValue('--grid-md'))
      .toBe('minmax(0,1fr) 3.5rem 5.5rem 8rem 8rem 21rem');
  });

  // ADR-0219 F2: Exibição — cabeçalho e card desenham as mesmas colunas, na ordem do operador.
  it('colunas reordenadas/ocultas: cabeçalho, card e tracks na mesma ordem; Saldo oculto some do celular', () => {
    const cols = ['canais', 'skus'] as const;
    const { container } = render(<CabecalhoProdutos colunas={cols} />);
    const cab = container.firstElementChild as HTMLElement;
    expect([...cab.children].map((c) => c.textContent)).toEqual(['Produto', 'Canais', 'SKUs', '']);
    expect(cab.style.getPropertyValue('--grid-md')).toBe('minmax(0,1fr) 8rem 3.5rem 21rem');
    expect(cab.style.getPropertyValue('--grid-sm')).toBe('minmax(0,1fr) 5.5rem');
    expect(estiloGridProduto(['saldo'])).toMatchObject({ '--grid-sm': 'minmax(0,1fr) 3.25rem 5.5rem' });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={['mercado_livre']} onDarEntrada={vi.fn()} colunas={cols} />
      </QueryClientProvider>,
    );
    const linha = document.querySelectorAll<HTMLElement>(`[class*="${GRID_LINHA_PRODUTO.split(' ')[0]}"][style]`)[1];
    expect(linha.style.getPropertyValue('--grid-md')).toBe(cab.style.getPropertyValue('--grid-md'));
    expect(linha.children).toHaveLength(4); // produto · canais · skus · ações (sem saldo)
    expect(linha.children[1].textContent).toMatch(/Mercado Livre/);
    expect(linha.children[2].textContent).toBe(String(produto.qtdSkus));
  });

  // `sr-only` é `position:absolute`: um item assim não ocupa track e desliza todos os rótulos
  // seguintes uma coluna. A célula vazia da coluna de ação precisa continuar no fluxo.
  it('nenhuma célula do cabeçalho é sr-only (sairia do fluxo do grid)', () => {
    const { container } = render(<CabecalhoProdutos />);
    for (const celula of Array.from(container.firstElementChild!.children)) {
      expect(celula.className.split(/\s+/)).not.toContain('sr-only');
    }
  });

  // M-3: garante que o card exibe o badge quando a prop `canais` inclui o canal — a correção
  // real (incluir 'mercado_livre' por ml_item_id mesmo sem espelho) mora em `canaisEfetivos`
  // (produtos-saldo-filtro.ts), que decide essa prop; aqui só confirma que o card a respeita.
  it('mostra o badge do canal recebido via prop', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={['mercado_livre']} onDarEntrada={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(screen.getByText('Mercado Livre')).toBeInTheDocument();
  });

  // M-5: saldo positivo não podia sumir inteiro em telas estreitas — só o pill (que só
  // aparece com saldo <= 0) sobrava no mobile, escondendo o número atrás de `hidden sm:block`.
  // O menor breakpoint do Tailwind (sm, 640px) já é maior que 375px: qualquer `hidden` na
  // cadeia de ancestrais — mesmo com `sm:block` — esconde o saldo no celular.
  it('saldo positivo não fica dentro de container escondido no mobile', () => {
    renderCard();
    for (let el: HTMLElement | null = screen.getByText('40'); el; el = el.parentElement) {
      expect(el.className.split(/\s+/)).not.toContain('hidden');
    }
  });

  // ADR-0113: excluir é admin-only. A página não passa `onExcluir` para não-admin, e sem ele o
  // menu ⋮ não existe — é a única ação que mora lá dentro.
  it('menu de mais ações só aparece com onExcluir', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(screen.queryByLabelText(/Mais ações/)).not.toBeInTheDocument();

    const onExcluir = vi.fn();
    rerender(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} onExcluir={onExcluir} />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByLabelText(/Mais ações/));
    await userEvent.click(await screen.findByText('Excluir produto'));
    expect(onExcluir).toHaveBeenCalledWith(produto);
  });

  // Medido em 375px: abrir espaço para um 3º botão derruba o texto do nome de 81px para 49px
  // ("Crem…"). O menu só existe de `md` para cima, e a track MOBILE do grid fica em 5.5rem.
  // jsdom não aplica media query — sem estas asserções a regra volta a quebrar em silêncio.
  it('menu de ações não aparece no mobile e a track mobile não cresce', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} onExcluir={vi.fn()} />
      </QueryClientProvider>,
    );
    const classes = screen.getByLabelText(/Mais ações/).className.split(/\s+/);
    expect(classes).toContain('hidden');
    expect(classes).toContain('md:flex');
    expect(estiloGridProduto(['skus', 'saldo', 'disponibilidade', 'canais'])).toMatchObject({ '--grid-sm': 'minmax(0,1fr) 3.25rem 5.5rem' });
  });

  // Atalho pedido pelo Diego — leva direto ao anúncio no Mercado Livre a partir do card, sem
  // precisar abrir a tela Publicados. Ícone só (sem rótulo): ver comentário em produto-card.tsx.
  it('mostra o atalho "ML" apontando para o anúncio quando o produto está publicado', () => {
    const publicado = { ...produto, mlItemId: 'MLB123456789' };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={publicado} canais={[]} onDarEntrada={vi.fn()} />
      </QueryClientProvider>,
    );
    const link = screen.getByRole('link', { name: /Ver Protetor Solar no Mercado Livre/ });
    expect(link).toHaveAttribute('href', 'https://produto.mercadolivre.com.br/MLB-123456789');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('não mostra o atalho "ML" quando o produto ainda não foi publicado', () => {
    renderCard(); // fixture padrão tem mlItemId: null
    expect(screen.queryByRole('link', { name: /no Mercado Livre/ })).not.toBeInTheDocument();
  });

  it('produto publicado tem o item de excluir desabilitado', async () => {
    const publicado = { ...produto, mlItemId: 'MLB123' };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onExcluir = vi.fn();
    render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={publicado} canais={['mercado_livre']} onDarEntrada={vi.fn()} onExcluir={onExcluir} />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByLabelText(/Mais ações/));
    expect(await screen.findByText('Excluir produto')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(/remova pela tela Publicados/i)).toBeInTheDocument();
  });

  // ADR-0135 D-9 (fix round 1, I1): `fiscalPendente` é prop da página (`produtoFiscalPendente`,
  // depende do regime tributário), não campo do resumo — ação "Preencher fiscal" só aparece com
  // fiscalPendente E familiaId E a prop onPreencherFiscal, as três precisam bater.
  it('ação "Preencher fiscal" só aparece quando fiscalPendente, familiaId e a prop estão presentes', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onPreencherFiscal = vi.fn();
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} onPreencherFiscal={onPreencherFiscal} />
      </QueryClientProvider>,
    );
    // produto fixture não tem familiaId, e fiscalPendente não foi passado — botão não aparece.
    expect(screen.queryByLabelText(/Preencher fiscal/)).not.toBeInTheDocument();

    const pendente = { ...produto, familiaId: 'fam-1' };
    rerender(
      <QueryClientProvider client={qc}>
        <ProdutoCard
          produto={pendente} canais={[]} onDarEntrada={vi.fn()}
          onPreencherFiscal={onPreencherFiscal} fiscalPendente
        />
      </QueryClientProvider>,
    );
    expect(screen.getByLabelText(/Preencher fiscal/)).toBeInTheDocument();

    // Sem a prop onPreencherFiscal, mesmo pendente, o botão não aparece.
    rerender(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={pendente} canais={[]} onDarEntrada={vi.fn()} fiscalPendente />
      </QueryClientProvider>,
    );
    expect(screen.queryByLabelText(/Preencher fiscal/)).not.toBeInTheDocument();
  });

  it('clicar em "Preencher fiscal" chama a prop com o produto', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onPreencherFiscal = vi.fn();
    const pendente = { ...produto, familiaId: 'fam-1' };
    render(
      <QueryClientProvider client={qc}>
        <ProdutoCard
          produto={pendente} canais={[]} onDarEntrada={vi.fn()}
          onPreencherFiscal={onPreencherFiscal} fiscalPendente
        />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByLabelText(/Preencher fiscal/));
    expect(onPreencherFiscal).toHaveBeenCalledWith(pendente);
  });

  it('virtualiza a lista quando há mais variações que o limiar', async () => {
    const n = VARIACOES_VIRTUAL_THRESHOLD + 1;
    const variacoes = mockVariacoes(n);
    fetchVariacoesProdutoMock.mockResolvedValue(variacoes);

    const user = userEvent.setup();
    const produtoMany = { ...produto, qtdSkus: n };
    renderCard(produtoMany);
    await user.click(screen.getByRole('button', { name: /^Protetor Solar/ }));

    await waitFor(() => {
      expect(screen.getByTestId('variacoes-virtual-scroll')).toBeInTheDocument();
    });

    const inner = screen.getByTestId('variacoes-virtual-inner');
    expect(Number.parseInt(inner.style.height, 10)).toBe(n * VARIACAO_ROW_ESTIMATE_PX);

    // jsdom não layouta o scroller — o virtualizer pode montar 0 linhas aqui, mas NUNCA monta
    // as N de um map completo (contraste com o teste de 50 abaixo). Em browser real monta ~17.
    const codigosNoDom = variacoes.filter((v) => screen.queryByText(v.codigo));
    expect(codigosNoDom.length).toBeLessThan(n);

    expect(screen.getByRole('region', { name: 'Variações de Protetor Solar' })).toHaveAttribute('tabindex', '0');
  });

  it('não virtualiza no limiar exato (50 variações) — todas no DOM', async () => {
    const variacoes = mockVariacoes(VARIACOES_VIRTUAL_THRESHOLD);
    fetchVariacoesProdutoMock.mockResolvedValue(variacoes);

    const user = userEvent.setup();
    renderCard({ ...produto, qtdSkus: VARIACOES_VIRTUAL_THRESHOLD });
    await user.click(screen.getByRole('button', { name: /^Protetor Solar/ }));

    await waitFor(() => {
      expect(screen.getByText(variacoes[0]!.codigo)).toBeInTheDocument();
    });
    expect(screen.queryByTestId('variacoes-virtual-scroll')).not.toBeInTheDocument();
    expect(variacoes.filter((v) => screen.queryByText(v.codigo)).length).toBe(VARIACOES_VIRTUAL_THRESHOLD);
  });

  it('não virtualiza quando há poucas variações — todas visíveis no DOM', async () => {
    const variacoes = mockVariacoes(5);
    fetchVariacoesProdutoMock.mockResolvedValue(variacoes);

    const user = userEvent.setup();
    const produtoFew = { ...produto, qtdSkus: 5 };
    renderCard(produtoFew);
    await user.click(screen.getByRole('button', { name: /^Protetor Solar/ }));

    await waitFor(() => {
      for (const v of variacoes) {
        expect(screen.getByText(v.codigo)).toBeInTheDocument();
      }
    });

    expect(screen.queryByTestId('variacoes-virtual-scroll')).not.toBeInTheDocument();
  });

  // Fiação do preço vivo: cada SKU casa com o SEU anúncio (User Products e split têm um item ML
  // por SKU), não com o item da família. Sem isso, todas as cores exibiriam o mesmo preço.
  it('cada variação mostra o preço vivo do anúncio que vende aquele SKU', async () => {
    fetchVariacoesProdutoMock.mockResolvedValue([
      { ...mockVariacoes(1)[0]!, codigo: '00000005', preco: 28.99, mlItemId: 'MLB1' },
      { ...mockVariacoes(1)[0]!, codigo: '00000006', preco: 28.99, mlItemId: 'MLB2' },
    ]);
    statusItens = [
      { ml_item_id: 'MLB1', preco: 39.9 },
      { ml_item_id: 'MLB2', preco: 44.5 },
    ];

    const user = userEvent.setup();
    renderCard();
    await user.click(screen.getByRole('button', { name: /^Protetor Solar/ }));

    await waitFor(() => expect(screen.getAllByText(/R\$\s?39,90/).length).toBeGreaterThan(0));
    expect(screen.getAllByText(/R\$\s?44,50/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/local R\$\s?28,99/).length).toBe(4); // 2 linhas × (coluna + mobile)
  });

  // Promoção: o status ao vivo devolve o preço de venda (/sale_price) — o Estoque mostra o que o
  // comprador paga e o local fica como referência.
  it('em promoção: mostra o preço promocional do anúncio', async () => {
    fetchVariacoesProdutoMock.mockResolvedValue([
      { ...mockVariacoes(1)[0]!, codigo: '00000005', preco: 29.9, mlItemId: 'MLB1' },
    ]);
    statusItens = [{ ml_item_id: 'MLB1', preco: 19, precoOriginal: 29.9 } as (typeof statusItens)[number]];

    const user = userEvent.setup();
    renderCard();
    await user.click(screen.getByRole('button', { name: /^Protetor Solar/ }));

    await waitFor(() => expect(screen.getAllByText(/R\$\s?19,00/).length).toBeGreaterThan(0));
    expect(screen.getAllByText(/local R\$\s?29,90/).length).toBeGreaterThan(0);
  });

  // SKU sem anúncio (ou status ainda não carregado) mantém o preço local — nunca vazio.
  // ADR-0129 D-7: item novo do menu "⋮" — aparece SÓ com onAdicionarVariacao (a página só passa
  // a prop para admin), independente de onExcluir estar presente ou não.
  it('item Adicionar variação só aparece com onAdicionarVariacao definido', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(screen.queryByLabelText(/Mais ações/)).not.toBeInTheDocument();

    const onAdicionarVariacao = vi.fn();
    rerender(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} onAdicionarVariacao={onAdicionarVariacao} />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByLabelText(/Mais ações/));
    const publicado = { ...produto, mlItemId: 'MLB1' };
    rerender(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={publicado} canais={[]} onDarEntrada={vi.fn()} onAdicionarVariacao={onAdicionarVariacao} />
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByText('Adicionar variação'));
    expect(onAdicionarVariacao).toHaveBeenCalledWith(publicado);
  });

  it('item Adicionar variação fica desabilitado quando mlItemId é null (não publicado)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} onAdicionarVariacao={vi.fn()} />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByLabelText(/Mais ações/));
    expect(await screen.findByText('Adicionar variação')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(/Disponível após publicar no ML/i)).toBeInTheDocument();
  });

  it('badge "Atualizando…" aparece sob o código com statusUpdate=atualizando', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} statusUpdate="atualizando" />
      </QueryClientProvider>,
    );
    expect(screen.getByText('Atualizando…')).toBeInTheDocument();
  });

  it('badge "Erro na última atualização" aparece sob o código com statusUpdate=erro', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} statusUpdate="erro" />
      </QueryClientProvider>,
    );
    expect(screen.getByText('Erro na última atualização')).toBeInTheDocument();
  });

  it('com statusUpdate=erro e lote, mostra botão "Revisar" apontando para a Revisão do lote', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter>
        <QueryClientProvider client={qc}>
          <ProdutoCard
            produto={produto}
            canais={[]}
            onDarEntrada={vi.fn()}
            statusUpdate="erro"
            loteRevisaoId="lote-1"
          />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: /Revisar/ })).toHaveAttribute('href', '/revisao/lote-1');
  });

  it('statusUpdate=atualizando não mostra "Revisar" mesmo com lote', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter>
        <QueryClientProvider client={qc}>
          <ProdutoCard
            produto={produto}
            canais={[]}
            onDarEntrada={vi.fn()}
            statusUpdate="atualizando"
            loteRevisaoId="lote-1"
          />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByText('Revisar')).not.toBeInTheDocument();
  });

  // Relato do Diego (2026-09-03): a família aparecia em erro mas nenhuma cor era apontada — o
  // marcador em memória some no F5. A pílula agora vem de `coresSemVinculo` (dado persistido).
  it('statusUpdate="erro" + cor sem vínculo no canal → pílula "Erro" só naquela linha', async () => {
    fetchVariacoesProdutoMock.mockResolvedValue([mockVariacoes(1, 5)[0]!, mockVariacoes(1, 6)[0]!]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter>
        <QueryClientProvider client={qc}>
          <ProdutoCard
            produto={produto} canais={[]} onDarEntrada={vi.fn()}
            statusUpdate="erro" coresSemVinculo={new Set(['00000006'])}
          />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Protetor Solar/ }));
    // Sem depender do marcador em memória: nada foi posto em QK.variacoesRecemAdicionadas.
    await waitFor(() => expect(screen.getByText('Erro')).toBeInTheDocument());
    expect(screen.getAllByText('Erro')).toHaveLength(1);
  });

  it('coresSemVinculo sem statusUpdate=erro não marca nada (família não falhou)', async () => {
    fetchVariacoesProdutoMock.mockResolvedValue([mockVariacoes(1, 6)[0]!]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter>
        <QueryClientProvider client={qc}>
          <ProdutoCard
            produto={produto} canais={[]} onDarEntrada={vi.fn()}
            coresSemVinculo={new Set(['00000006'])}
          />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Protetor Solar/ }));
    await waitFor(() => expect(screen.getByText('00000006')).toBeInTheDocument());
    expect(screen.queryByText('Erro')).not.toBeInTheDocument();
  });

  // Pedido do Diego (03/09/2026): ele deu entrada em 3 cores, olhou o ML e não viu nada — o push
  // levou 11s e a vitrine mais alguns minutos. A badge só sai quando o CANAL devolve o mesmo
  // saldo; "push enfileirado" não prova nada.
  it('SKU marcado após entrada mostra "atualizando no ML…" e vira "✓ no ML" quando o canal bate', async () => {
    fetchVariacoesProdutoMock.mockResolvedValue([
      { ...mockVariacoes(1, 6)[0]!, estoque: 40, mlItemId: 'MLB-A' },
    ]);
    statusItens = [{ ml_item_id: 'MLB-A', preco: null }];   // canal ainda com o saldo antigo
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(QK.skusAguardandoMl(produto.codigoPai), {
      porSku: { '00000006': 'aguardando' }, desde: new Date().toISOString(),
    });
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Protetor Solar/ }));
    await waitFor(() => expect(screen.getByText('atualizando no ML…')).toBeInTheDocument());

    // O canal passa a devolver 40 — a badge confirma.
    statusItens = [{ ml_item_id: 'MLB-A', preco: null, estoque: 40 }] as never;
    qc.setQueryData(QK.statusPublicados, { itens: statusItens });
    rerender(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByText('✓ no ML')).toBeInTheDocument());
    expect(screen.queryByText('atualizando no ML…')).not.toBeInTheDocument();
  });

  // setQueryData(key, undefined) é no-op no React Query v5: o descarte do marcador vencido
  // não acontecia e a badge ficava acesa (com poll de 15 s) até recarregar a página.
  it('marcador além do teto de espera é descartado: a badge some', async () => {
    fetchVariacoesProdutoMock.mockResolvedValue([
      { ...mockVariacoes(1, 6)[0]!, estoque: 40, mlItemId: 'MLB-A' },
    ]);
    statusItens = [{ ml_item_id: 'MLB-A', preco: null }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(QK.skusAguardandoMl(produto.codigoPai), {
      porSku: { '00000006': 'aguardando' }, desde: '2020-01-01T00:00:00Z',
    });
    render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Protetor Solar/ }));
    await waitFor(() => expect(screen.getByText('00000006')).toBeInTheDocument());
    await waitFor(() => expect(qc.getQueryData(QK.skusAguardandoMl(produto.codigoPai))).toBeNull());
    expect(screen.queryByText('atualizando no ML…')).not.toBeInTheDocument();
  });

  // Card fora da lista (filtro/busca) fica sem observer: com o gcTime padrão (5 min) o marcador
  // era descartado antes do teto de espera e a badge sumia ao voltar o card.
  it('marcador sobrevive ao card sair da tela por mais de 5 min', async () => {
    fetchVariacoesProdutoMock.mockResolvedValue([mockVariacoes(1, 6)[0]!]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const marcador = { porSku: { '00000006': 'aguardando' as const }, desde: new Date().toISOString() };
    qc.setQueryData(QK.skusAguardandoMl(produto.codigoPai), marcador);
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} />
      </QueryClientProvider>,
    );
    vi.useFakeTimers();
    try {
      unmount();
      vi.advanceTimersByTime(6 * 60_000);
      expect(qc.getQueryData(QK.skusAguardandoMl(produto.codigoPai))).toEqual(marcador);
    } finally {
      vi.useRealTimers();
    }
  });

  it('sem marcador, nenhuma badge de sincronização aparece', async () => {
    fetchVariacoesProdutoMock.mockResolvedValue([mockVariacoes(1, 6)[0]!]);
    renderCard();
    await userEvent.click(screen.getByRole('button', { name: /^Protetor Solar/ }));
    await waitFor(() => expect(screen.getByText('00000006')).toBeInTheDocument());
    expect(screen.queryByText('atualizando no ML…')).not.toBeInTheDocument();
    expect(screen.queryByText('✓ no ML')).not.toBeInTheDocument();
  });

  it('sem statusUpdate, nenhum badge de atualização aparece', () => {
    renderCard();
    expect(screen.queryByText('Atualizando…')).not.toBeInTheDocument();
    expect(screen.queryByText('Erro na última atualização')).not.toBeInTheDocument();
  });

  // Pedido do Diego (2026-08-21): badge por linha nas variações recém-adicionadas — a linha
  // '00000006' está marcada, '00000005' não; só a marcada pode ganhar badge.
  it('linha marcada em QK.variacoesRecemAdicionadas mostra "Publicado" quando não há statusUpdate', async () => {
    fetchVariacoesProdutoMock.mockResolvedValue([
      mockVariacoes(1, 5)[0]!, mockVariacoes(1, 6)[0]!,
    ]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(QK.variacoesRecemAdicionadas(produto.codigoPai), ['00000006']);
    render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Protetor Solar/ }));

    await waitFor(() => expect(screen.getByText('Publicado')).toBeInTheDocument());
    expect(screen.getAllByText('Publicado')).toHaveLength(1);
  });

  it('linha marcada + statusUpdate="atualizando" mostra "Publicando…"', async () => {
    fetchVariacoesProdutoMock.mockResolvedValue([mockVariacoes(1, 6)[0]!]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(QK.variacoesRecemAdicionadas(produto.codigoPai), ['00000006']);
    render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} statusUpdate="atualizando" />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Protetor Solar/ }));

    await waitFor(() => expect(screen.getByText('Publicando…')).toBeInTheDocument());
  });

  it('linha marcada + statusUpdate="erro" mostra "Erro" na linha', async () => {
    fetchVariacoesProdutoMock.mockResolvedValue([mockVariacoes(1, 6)[0]!]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(QK.variacoesRecemAdicionadas(produto.codigoPai), ['00000006']);
    render(
      <QueryClientProvider client={qc}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} statusUpdate="erro" />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Protetor Solar/ }));

    // Badge da LINHA ("Erro", exato) — diferente do badge do produto ("Erro na última
    // atualização", já coberto no teste acima), então não colide com `getByText`.
    await waitFor(() => expect(screen.getByText('Erro')).toBeInTheDocument());
  });

  it('variação sem anúncio no mapa segue mostrando o preço local', async () => {
    fetchVariacoesProdutoMock.mockResolvedValue([
      { ...mockVariacoes(1)[0]!, codigo: '00000005', preco: 28.99, mlItemId: null },
    ]);
    statusItens = [{ ml_item_id: 'MLB1', preco: 39.9 }];

    const user = userEvent.setup();
    renderCard();
    await user.click(screen.getByRole('button', { name: /^Protetor Solar/ }));

    await waitFor(() => expect(screen.getAllByText(/R\$\s?28,99/).length).toBeGreaterThan(0));
    expect(screen.queryByText(/R\$\s?39,90/)).not.toBeInTheDocument();
    expect(screen.queryByText(/local R\$/)).not.toBeInTheDocument();
  });

  // ADR-0151 D-13: kit vinculado nunca é linha própria — aparece sob o produto-base.
  describe('kits vinculados', () => {
    it('produto sem kit não mostra a seção', async () => {
      fetchVariacoesProdutoMock.mockResolvedValue([mockVariacoes(1)[0]!]);
      renderCard();
      await userEvent.click(screen.getByRole('button', { name: /^Protetor Solar/ }));

      await waitFor(() => expect(screen.getByText('00001001')).toBeInTheDocument());
      expect(screen.queryByText('Kits vinculados')).not.toBeInTheDocument();
    });

    it('produto com kit mostra "Kit de N — X disponíveis" por kit vinculado', async () => {
      fetchVariacoesProdutoMock.mockResolvedValue([{
        ...mockVariacoes(1)[0]!,
        kits: [
          { codigoPai: '99999901', multiplicador: 2, disponivel: 3 },
          { codigoPai: '99999902', multiplicador: 3, disponivel: 2 },
        ],
      }]);
      renderCard();
      await userEvent.click(screen.getByRole('button', { name: /^Protetor Solar/ }));

      expect(await screen.findByText('Kits vinculados')).toBeInTheDocument();
      expect(screen.getByText(/Kit de 2 — 3 disponíveis/)).toBeInTheDocument();
      expect(screen.getByText(/Kit de 3 — 2 disponíveis/)).toBeInTheDocument();
      expect(screen.getByText(/Os kits não têm estoque próprio/)).toBeInTheDocument();
    });
  });
});

describe('ProdutoCard — marca por produto (ADR-0188)', () => {
  const publicado = { ...produto, mlItemId: 'MLB123' };
  const ORG_MARCA = { data: { marca_propria: true, marca_padrao: 'Zaven' } };

  async function abrirMenu() {
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Mais ações para Protetor Solar/ }));
    return user;
  }

  it('"Editar marca" só aparece com marca própria', async () => {
    marcaOrgMock.mockReturnValue({ data: { marca_propria: false, marca_padrao: null } });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} onExcluir={vi.fn()} />
      </QueryClientProvider>,
    );
    await abrirMenu();
    expect(screen.queryByRole('menuitem', { name: /Editar marca/ })).not.toBeInTheDocument();
  });

  it('com marca própria e admin: item "Editar marca" abre o diálogo', async () => {
    marcaOrgMock.mockReturnValue(ORG_MARCA);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} onExcluir={vi.fn()} />
      </QueryClientProvider>,
    );
    const user = await abrirMenu();
    await user.click(screen.getByRole('menuitem', { name: /Editar marca/ }));
    expect(await screen.findByRole('dialog', { name: 'Editar marca' })).toBeInTheDocument();
  });

  it('não-admin não vê "Editar marca"', () => {
    marcaOrgMock.mockReturnValue(ORG_MARCA);
    souAdmin = false;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(screen.queryByRole('button', { name: /Mais ações/ })).not.toBeInTheDocument();
  });

  it('status pendente mostra "Enviando marca ao Mercado Livre…"', async () => {
    marcaOrgMock.mockReturnValue(ORG_MARCA);
    fetchMarcaProdutoMock.mockResolvedValue({ marca: 'Lacoste', status: 'pendente', erro: null });
    renderCard(publicado);
    expect(await screen.findByText('Enviando marca ao Mercado Livre…')).toBeInTheDocument();
  });

  it('status erro mostra a mensagem e "Reenviar" chama a edge com a marca atual', async () => {
    marcaOrgMock.mockReturnValue(ORG_MARCA);
    fetchMarcaProdutoMock.mockResolvedValue({ marca: 'Lacoste', status: 'erro', erro: 'ML recusou a marca' });
    renderCard(publicado);
    expect(await screen.findByText(/ML recusou a marca/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: /Reenviar marca/ }));
    await waitFor(() => expect(atualizarMarcaFamiliaMock).toHaveBeenCalledWith('00000004', 'Lacoste'));
  });

  it('sem marca própria não consulta o estado da marca', () => {
    renderCard(publicado);
    expect(fetchMarcaProdutoMock).not.toHaveBeenCalled();
  });
});

describe('ProdutoCard — selo de urgência da Reposição (ADR-0207)', () => {
  function renderComSelo(urgencia?: 'ruptura' | 'vai_faltar' | 'pedir_agora' | 'em_dia' | null) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} urgencia={urgencia} /></MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('selo leva à Reposição com o produto expandido; no celular desce para baixo do nome', () => {
    renderComSelo('vai_faltar');
    const [desktop, celular] = screen.getAllByRole('link', { name: /Vai faltar/ });
    for (const selo of [desktop!, celular!]) {
      expect(selo).toHaveAttribute('href', '/reposicao?produto=00000004');
      expect(selo.className).toMatch(/min-h-11/);
    }
    expect(desktop!.className).toMatch(/hidden sm:flex/);
    expect(celular!.className).toMatch(/sm:hidden/);
  });

  it('sem urgência (sem o módulo) ou em dia: sem selo', () => {
    renderComSelo(undefined);
    expect(screen.queryByRole('link', { name: /Ruptura|Vai faltar|Pedir agora/ })).not.toBeInTheDocument();
    cleanup();
    renderComSelo('em_dia');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('ProdutoCard — fora de linha (ADR-0207, emenda 23–24)', () => {
  const info = (p: { familiaId?: string | null; cores?: { cor: string; corHex: string | null; marcaId: string | null }[] } = {}) => ({
    familiaId: p.familiaId ?? null, cores: p.cores ?? [], rascunho: () => ({ unidades: 0, rascunhos: 0 }),
  });
  function renderFora(foraDeLinha?: ReturnType<typeof info>) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter><ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} foraDeLinha={foraDeLinha} /></MemoryRouter>
      </QueryClientProvider>,
    );
  }
  const cores = [{ cor: 'Preto', corHex: null, marcaId: 'm1' }, { cor: 'Azul', corHex: null, marcaId: 'm2' }, { cor: 'Verde', corHex: null, marcaId: null }];

  it('sem a prop: sem selo e sem menu', () => {
    renderFora(undefined);
    expect(screen.queryByText(/fora de linha/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mais ações/ })).not.toBeInTheDocument();
  });

  it('marca de família: selo "Fora de linha"; só cores marcadas: "N cores fora de linha"; sem marca: nada', () => {
    renderFora(info({ familiaId: 'f1', cores }));
    expect(screen.getAllByText('Fora de linha').length).toBeGreaterThan(0);
    cleanup();
    renderFora(info({ cores }));
    expect(screen.getAllByText('2 cores fora de linha').length).toBeGreaterThan(0);
    cleanup();
    renderFora(info({ cores: [cores[0]!] }));
    expect(screen.getAllByText('1 cor fora de linha').length).toBeGreaterThan(0);
    cleanup();
    renderFora(info({ cores: [cores[2]!] }));
    expect(screen.queryByText(/fora de linha/i)).not.toBeInTheDocument();
  });

  it('selo em linha própria, na coluna do nome (não ao lado da pílula de urgência)', () => {
    renderFora(info({ familiaId: 'f1', cores }));
    const selo = screen.getByText('Fora de linha');
    expect(selo.closest('button')).toHaveTextContent('Protetor Solar');
    expect(screen.getAllByText('Fora de linha')).toHaveLength(1);
  });

  it('celular: o ⋯ segue hidden md:flex; o botão "Fora de linha…" mora no painel expandido, só com a prop', async () => {
    fetchVariacoesProdutoMock.mockResolvedValue([]);
    renderFora(info({ cores }));
    expect(screen.getByLabelText(/Mais ações/).className).toContain('hidden');
    expect(screen.queryByRole('button', { name: 'Fora de linha…' })).not.toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { expanded: false })[0]!);
    const btn = await screen.findByRole('button', { name: 'Fora de linha…' });
    expect(btn.className).toMatch(/h-11/);
    expect(btn.className).toMatch(/md:hidden/);
    await userEvent.click(btn);
    expect(await screen.findByRole('dialog', { name: /Fora de linha · / })).toBeInTheDocument();
    cleanup();
    renderFora(undefined);
    await userEvent.click(screen.getAllByRole('button', { expanded: false })[0]!);
    await screen.findByRole('tab', { name: /Variações/ });
    expect(screen.queryByRole('button', { name: 'Fora de linha…' })).not.toBeInTheDocument();
  });

  it('item "Fora de linha…" do menu ⋯ abre o diálogo', async () => {
    renderFora(info({ cores }));
    await userEvent.click(screen.getByRole('button', { name: /Mais ações/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Fora de linha…/ }));
    expect(await screen.findByRole('dialog', { name: /Fora de linha · / })).toBeInTheDocument();
  });
});

describe('ProdutoCard — estoque diferente do ML (ADR-0234)', () => {
  const produto: ProdutoEstoqueResumo = {
    codigoPai: '00000900', nomePai: 'Produto Teste', descricaoPai: null, capaStoragePath: null, capaMlPictureId: null,
    fornecedor: null, unidade: 'UN', origem: 'nacional', mlItemId: null, criadoEm: '2026-08-01T10:00:00Z',
    saldoTotal: 99, qtdSkus: 1, skuUnico: '00000901', gtins: [], codigos: ['00000901'], cores: [], nomes: [], temTamanho: false,
  };
  // 02:05Z de 30/12 ainda é 29/12 em Brasília.
  const caso = (o: Partial<DivergenciaEstoque> = {}): DivergenciaEstoque => ({
    codigo: '00000901', itemId: 'ITEM-1', saldoLocal: 99, saldoMl: 0, conferidaEm: '2026-12-30T02:05:00Z', ...o,
  });
  const render1 = (divergencias?: DivergenciaEstoque[]) => render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ProdutoCard produto={produto} canais={[]} onDarEntrada={vi.fn()} divergencias={divergencias} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  it('um SKU: selo, saldos e horário da conferência em Brasília no título', () => {
    render1([caso()]);
    expect(screen.getByText('Diferente do ML')).toBeInTheDocument();
    const saldos = screen.getByText('PubliAI 99 · ML 0');
    expect(saldos.closest('[title]')?.getAttribute('title')).toContain('Conferido em 29/12 às 23:05');
  });

  it('mais de um SKU: conta SKUs e detalha cada um no título', () => {
    render1([caso(), caso({ codigo: '00000902', itemId: 'ITEM-2', saldoLocal: 3, saldoMl: 7 })]);
    const selo = screen.getByText('2 SKUs diferentes');
    const titulo = selo.closest('[title]')?.getAttribute('title');
    expect(titulo).toContain('00000901: PubliAI 99 · ML 0');
    expect(titulo).toContain('00000902: PubliAI 3 · ML 7');
    expect(screen.queryByText('Diferente do ML')).not.toBeInTheDocument();
  });

  it('um SKU em dois anúncios conta 1 e mostra os saldos do ML distintos', () => {
    render1([caso(), caso({ itemId: 'ITEM-2', saldoMl: 5 })]);
    expect(screen.getByText('Diferente do ML')).toBeInTheDocument();
    const saldos = screen.getByText('PubliAI 99 · ML 0 e 5');
    const titulo = saldos.closest('[title]')?.getAttribute('title');
    expect(titulo).toContain('ITEM-1');
    expect(titulo).toContain('ITEM-2');
  });

  it('sem casos, nada aparece', () => {
    render1(undefined);
    expect(screen.queryByText(/Diferente do ML|SKUs diferentes|PubliAI \d/)).not.toBeInTheDocument();
  });

  const abrirCard = async () => {
    await userEvent.setup().click(screen.getByRole('button', { expanded: false, name: /^Produto Teste/ }));
  };

  it('card aberto com 2+ SKUs: uma linha por caso e o horário da conferência no painel', async () => {
    render1([caso({ codigo: '00000001', saldoLocal: 30, saldoMl: 12 }), caso({ codigo: '00000002', itemId: 'ITEM-2', saldoLocal: 3, saldoMl: 7 })]);
    expect(screen.queryByText('00000001 · PubliAI 30 · ML 12')).not.toBeInTheDocument();
    await abrirCard();
    expect(screen.getByText('00000001 · PubliAI 30 · ML 12')).toBeInTheDocument();
    expect(screen.getByText('00000002 · PubliAI 3 · ML 7')).toBeInTheDocument();
    expect(screen.getByText('Conferido em 29/12 às 23:05')).toBeInTheDocument();
  });

  it('card aberto com um SKU (mesmo em dois anúncios): só o horário, sem lista', async () => {
    render1([caso(), caso({ itemId: 'ITEM-2', saldoMl: 5 })]);
    await abrirCard();
    expect(screen.getByText('Conferido em 29/12 às 23:05')).toBeInTheDocument();
    expect(screen.queryByText(/· PubliAI \d+ · ML/)).not.toBeInTheDocument();
  });
});
