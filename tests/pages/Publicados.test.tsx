import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Publicados from '@/pages/Publicados';
import { useSupportStore } from '@/stores/support-store';
import type { PublicadoItem } from '@/lib/publicados';
import type { Familia } from '@/lib/tipos-dominio';
import type { MovimentoEstoque } from '@/lib/movimentos-estoque';

// Ações secundárias da linha moram no menu "Mais ações" (Radix): Enter no gatilho abre, item = menuitem.
function abrirMenuAcoes() {
  if (screen.queryByRole('menu')) return;
  const gatilho = screen.queryAllByRole('button', { name: 'Mais ações' })[0];
  if (gatilho) fireEvent.keyDown(gatilho, { key: 'Enter' });
}
const acao = (name: string) => { abrirMenuAcoes(); return screen.getByRole('menuitem', { name }); };
const acaoOuNull = (name: string) => { abrirMenuAcoes(); return screen.queryByRole('menuitem', { name }); };

const usePublicadosMock = vi.fn();
const useStatusPublicadosMock = vi.fn();
const useRemoverPublicadoMock = vi.fn();
const usePrepararRepublicacaoMock = vi.fn();
const usePausarReativarPublicadoMock = vi.fn();
const useMigrarPrecoPorVariacaoMock = vi.fn();
const useRetentarCatalogoMock = vi.fn();
const useResumoFinanceiroMock = vi.fn();
const useVendasMock = vi.fn();
const useCustosMock = vi.fn();
const useCanaisHabilitadosMock = vi.fn();
const useAnuncioCanonicoMock = vi.fn();
const useFamiliaMock = vi.fn();
const fetchMovimentosEstoqueMock = vi.fn();
const useModulosHabilitadosMock = vi.fn();
const useKitsDoProdutoMock = vi.fn();
const useEncerrarKitVirtualMock = vi.fn();

// Seleção em massa (ADR-0174): a página acompanha a operação via react-query; sem QueryClient no harness, mock.
// ADR-0218 F3: views salvas fora do escopo destes testes (sem QueryClient).
vi.mock('@/hooks/usePublicadosViews', () => ({
  usePublicadosViews: () => ({ data: [], isSuccess: true }),
  useMutacoesViews: () => {
    const m = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };
    return { criar: m, atualizar: m, apagar: m, favoritar: m };
  },
}));

vi.mock('@/hooks/useOperacoes', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/useOperacoes')>();
  return { ...actual, useAcompanharOperacao: () => undefined };
});

vi.mock('@/hooks/useImageUrl', () => ({ useImageUrl: () => ({ data: null }) }));
vi.mock('@/hooks/usePublicados', () => ({
  usePublicados: () => usePublicadosMock(),
}));

vi.mock('@/hooks/useVendas', () => ({
  useVendas: () => useVendasMock(),
}));

vi.mock('@/hooks/useCustos', () => ({
  useCustos: () => useCustosMock(),
}));

// Mapa listing de catálogo → anúncio dono (ADR-0021). Sem mock, useResumoVendas bateria no supabase.
vi.mock('@/hooks/useAnuncioCanonico', () => ({
  useAnuncioCanonico: () => useAnuncioCanonicoMock(),
}));

// CanalTabs (D2/D3): sem QueryClient no teste, mockamos o hook de canais habilitados.
vi.mock('@/hooks/useCanaisHabilitados', () => ({
  useCanaisHabilitados: () => useCanaisHabilitadosMock(),
}));
vi.mock('@/hooks/useConfiguracoes', () => ({
  useAliquotas: () => ({ data: { nacional: 8, importado: 16 } }),
}));

vi.mock('@/hooks/useStatusPublicados', () => ({
  useStatusPublicados: () => useStatusPublicadosMock(),
}));

// Card "Catálogo em risco" (spec 2026-08-12): a página consulta o hook de verdade, que usaria
// useQuery sem QueryClientProvider neste harness. Lista vazia = card não renderiza.
vi.mock('@/hooks/useCatalogoEmRisco', () => ({
  useCatalogoEmRisco: () => ({ data: [] }),
}));

vi.mock('@/hooks/useRemoverPublicado', () => ({
  useRemoverPublicado: () => useRemoverPublicadoMock(),
  usePrepararRepublicacao: () => usePrepararRepublicacaoMock(),
}));

vi.mock('@/hooks/usePausarReativarPublicado', () => ({
  usePausarReativarPublicado: () => usePausarReativarPublicadoMock(),
}));

vi.mock('@/hooks/useMigrarPrecoPorVariacao', () => ({
  useMigrarPrecoPorVariacao: () => useMigrarPrecoPorVariacaoMock(),
}));

vi.mock('@/hooks/useRetentarCatalogo', () => ({
  useRetentarCatalogo: () => useRetentarCatalogoMock(),
}));

const useProfileMock = vi.fn();
vi.mock('@/hooks/useProfile', () => ({
  useProfile: () => useProfileMock(),
}));

vi.mock('@/hooks/useResumoFinanceiro', () => ({
  useResumoFinanceiro: () => useResumoFinanceiroMock(),
}));

// Expandir item carrega a família via react-query; sem QueryClient no teste, mockamos o hook.
vi.mock('@/hooks/useFamilia', () => ({
  useFamilia: (...args: unknown[]) => useFamiliaMock(...args),
}));

// ADR-0151: kits vinculados existentes (botão "Criar kit" + lista sob o card do produto-base).
vi.mock('@/hooks/useKitsDoProduto', () => ({
  useKitsDoProduto: () => useKitsDoProdutoMock(),
}));

// ADR-0154: mutation de "Refazer kit" (encerrar-kit-virtual).
vi.mock('@/hooks/useEncerrarKitVirtual', () => ({
  useEncerrarKitVirtual: () => useEncerrarKitVirtualMock(),
}));

// ADR-0154 D-8: `carregarKitVirtualParaRefazer` consulta o supabase de verdade (fora do escopo
// deste teste de página) — mockada; `prefillAposEncerrarKitVirtual` fica REAL (é a peça que
// garante a ordem "só carrega depois do encerrar ter sucesso", o que este arquivo testa).
const carregarKitVirtualParaRefazerMock = vi.fn();
vi.mock('@/lib/kit-virtual', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/kit-virtual')>();
  return {
    ...actual,
    carregarKitVirtualParaRefazer: (kitId: string) => carregarKitVirtualParaRefazerMock(kitId),
  };
});

// O diálogo real usa vários hooks/queries próprios, fora do escopo deste teste de página — um
// stub que expõe `open`/`onOpenChange` basta para provar que o botão/ação certos o abrem.
const dialogCriarKitBaseMock = vi.fn();
vi.mock('@/components/kit/dialog-criar-kit', () => ({
  DialogCriarKit: ({ base }: { base: { preco: number } }) => {
    dialogCriarKitBaseMock(base);
    return <div data-testid="dialog-criar-kit" />;
  },
}));

vi.mock('@/components/kit-virtual/DialogCriarKitVirtual', () => ({
  DialogCriarKitVirtual: ({ open }: { open: boolean; onOpenChange: (v: boolean) => void }) =>
    open ? <div data-testid="dialog-criar-kit-virtual" /> : null,
}));

// MovimentosEstoque (dentro do painel expandido) usa useQuery de verdade — só a busca é mockada.
vi.mock('@/lib/movimentos-estoque', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/movimentos-estoque')>();
  return {
    ...actual,
    fetchMovimentosEstoque: (...args: Parameters<typeof actual.fetchMovimentosEstoque>) =>
      fetchMovimentosEstoqueMock(...args),
  };
});

// Gate do módulo fiscal (ADR-0135 D-13) — mockado no nível do módulo porque viabilidade-linha.tsx
// (dentro do painel expandido) também chama o hook.
// ADR-0200: kits com variação (só lidos com o módulo `kit_variacao`).
const useKitsVinculadosOrgMock = vi.fn((): { data: unknown[] | undefined; isError: boolean } => ({ data: [], isError: false }));
vi.mock('@/hooks/useKitsVinculadosOrg', () => ({
  useKitsVinculadosOrg: () => useKitsVinculadosOrgMock(),
}));
const useKitsVariacaoMock = vi.fn((): { data: unknown[] } => ({ data: [] }));
vi.mock('@/hooks/useKitsVariacao', () => ({
  useKitsVariacao: () => useKitsVariacaoMock(),
  useDetalheKitVariacao: () => ({ data: undefined, isLoading: true, isError: false }),
  QK_KITS_VARIACAO: ['kits-variacao'],
}));

const useGaleriaPendentesMock = vi.fn();
vi.mock('@/hooks/useGaleriaPendentes', () => ({
  useGaleriaPendentes: (...a: unknown[]) => useGaleriaPendentesMock(...a),
}));
vi.mock('@/hooks/useModulosHabilitados', () => ({
  useModulosHabilitados: () => useModulosHabilitadosMock(),
}));
// ADR-0214 — "Pedidos de agentes" tem teste próprio; aqui só não pode exigir QueryClient.
vi.mock('@/hooks/usePedidosAgente', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/usePedidosAgente')>()),
  usePedidosAgente: () => ({ data: [] }),
  usePreviewPedido: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAprovarPedido: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRecusarPedido: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
// Base do kit com variação: a família canônica do PAI (a mais recente), não a da linha (dedupe mantém a mais antiga).
const fetchBaseCanonicaIdMock = vi.fn(async (_codigoPai: string) => 'f-canonica');
vi.mock('@/lib/kit-variacao-edge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/kit-variacao-edge')>()),
  fetchBaseCanonicaId: (codigoPai: string) => fetchBaseCanonicaIdMock(codigoPai),
}));
vi.mock('@/components/kit-variacao/dialog-criar-kit-variacao', () => ({
  DialogCriarKitVariacao: ({ familiaBaseId }: { familiaBaseId: string }) => <div role="dialog" aria-label="Criar kit com variação">base {familiaBaseId}</div>,
}));

// DialogFiscalProduto (T13) busca dados fiscais direto no supabase — fora do escopo deste teste
// de página. Um stub que expõe `familiaId` basta para provar que o clique dispara o handler certo.
vi.mock('@/components/estoque/dialog-fiscal-produto', () => ({
  DialogFiscalProduto: ({ familiaId }: { familiaId: string | null }) =>
    familiaId ? <div data-testid="dialog-fiscal-produto">{familiaId}</div> : null,
}));

function itemBase(over: Partial<PublicadoItem> = {}): PublicadoItem {
  return {
    familiaId: 'f1',
    codigoPai: '01829149',
    titulo: 'COLA LIQUIDA SILICONE 250ML',
    fornecedor: 'BUFALO',
    tipo: 'cola',
    categoria: null,
    precoPublicacao: 24.1,
    descricao: 'descricao',
    mlItemId: 'MLB1',
    mlPermalink: 'https://example.com/mlb1',
    publicadoEm: '2026-06-12T12:36:04.408Z',
    status: 'ativo',
    estoque: 87,
    precoAtual: 24.1,
    motivo: null,
    ...over,
  };
}

// Defaults compartilhados: Publicados consome estes hooks incondicionalmente (sem depender de
// dado/estado), então qualquer describe que renderize <Publicados /> precisa deles configurados —
// não só o describe que os exercita diretamente. Reaproveitado pelo describe de movimentos abaixo.
function mockHooksPadrao() {
  usePublicadosMock.mockReturnValue({
    data: [itemBase()],
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
  useStatusPublicadosMock.mockReturnValue({
    data: { itens: [] },
    isFetching: false,
    refetch: vi.fn(),
  });
  useRemoverPublicadoMock.mockReturnValue({
    mutate: vi.fn(),
    mutateAsync: vi.fn().mockResolvedValue(undefined),
    isPending: false,
    error: null,
  });
  usePrepararRepublicacaoMock.mockReturnValue({
    mutate: vi.fn(),
    mutateAsync: vi.fn().mockResolvedValue(undefined),
    isPending: false,
    error: null,
  });
  usePausarReativarPublicadoMock.mockReturnValue({
    mutate: vi.fn(),
    mutateAsync: vi.fn().mockResolvedValue(undefined),
    isPending: false,
    error: null,
  });
  useMigrarPrecoPorVariacaoMock.mockReturnValue({
    mutate: vi.fn(),
    mutateAsync: vi.fn().mockResolvedValue(undefined),
    isPending: false,
    error: null,
  });
  useRetentarCatalogoMock.mockReturnValue({
    mutate: vi.fn(),
    isPending: false,
    error: null,
  });
  useResumoFinanceiroMock.mockReturnValue({
    data: { semCredencialMP: true },
    isFetching: false,
    refetch: vi.fn(),
  });
  useVendasMock.mockReturnValue({
    data: [],
    isFetching: false,
    error: null,
    refetch: vi.fn(),
  });
  useCustosMock.mockReturnValue({ data: undefined });
  useCanaisHabilitadosMock.mockReturnValue({ data: ['mercado_livre'] });
  // isSuccess importa: as colunas de venda por anúncio só preenchem com o mapa assentado
  // (useResumoVendas.canonicoPronto) — senão a linha mostraria a fatia própria e depois saltaria.
  useAnuncioCanonicoMock.mockReturnValue({ data: { listings: {} }, isSuccess: true, isError: false });
  useFamiliaMock.mockReturnValue({ data: undefined, isLoading: false, isError: false });
  fetchMovimentosEstoqueMock.mockResolvedValue({ itens: [], total: 0 });
  // Default: org sem o módulo fiscal — a coluna "Fiscal" não existe (ver describe dedicado abaixo).
  useModulosHabilitadosMock.mockReturnValue({ data: [] });
  useKitsDoProdutoMock.mockReturnValue({ data: [] });
  useProfileMock.mockReturnValue({ isAdmin: true });
  useEncerrarKitVirtualMock.mockReturnValue({
    mutate: vi.fn(),
    mutateAsync: vi.fn().mockResolvedValue(undefined),
    isPending: false,
  });
  carregarKitVirtualParaRefazerMock.mockClear();
  carregarKitVirtualParaRefazerMock.mockResolvedValue({ ok: false, motivo: 'sem_componentes_suficientes' });
}

describe('Publicados', () => {
  beforeEach(() => {
    sessionStorage.clear(); // expansão da linha agora persiste em sessionStorage; isolar entre casos
    HTMLElement.prototype.scrollIntoView = vi.fn();
    mockHooksPadrao();
    useGaleriaPendentesMock.mockReturnValue({ data: [] });
  });

  it('abre com "Mês atual" selecionado', () => {
    render(
      <MemoryRouter>
        <Publicados />
      </MemoryRouter>,
    );

    expect(screen.getByRole('button', { name: 'Mês atual' })).toHaveAttribute('data-variant', 'default');
    expect(screen.getByRole('button', { name: '30 dias' })).toHaveAttribute('data-variant', 'outline');
  });

  it('oferece Cola no filtro de tipos', () => {
    render(
      <MemoryRouter>
        <Publicados />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Filtrar por tipo' }));

    expect(screen.getByRole('option', { name: /^Cola/ })).toBeInTheDocument();
  });

  it('mostra a ponte de líquido linkando para o Financeiro quando há dados', () => {
    // A ponte deriva de calcularResumo(vendas) (ADR-0038): líquido = soma de ml_vendas.liquido.
    useVendasMock.mockReturnValue({
      data: [{
        id: 'v1', order_id: 1, status: 'paid', total_amount: 606.8, liquido: 364.46,
        estorno: null, pack_id: null, shipping_id: null, frete_vendedor: null, itens: [],
      }],
      isFetching: false,
      error: null,
      refetch: vi.fn(),
    });
    render(
      <MemoryRouter>
        <Publicados />
      </MemoryRouter>,
    );
    const ponte = screen.getByRole('link', { name: /Líquido das vendas/i });
    expect(ponte).toHaveAttribute('href', '/financeiro');
    expect(ponte).toHaveTextContent('R$ 364,46');
  });

  // Regressão (incidente 2026-08-07): o protetor solar mostrava 38 unidades aqui e 59 no
  // Faturamento. Causa: a tela chamava calcularResumo direto, sem o mapa canônico — as vendas que
  // entram pelo anúncio de CATÁLOGO (MLB próprio, ADR-0021) ficavam presas naquele MLB, que
  // Publicados não lista. Ver src/lib/anuncio-canonico.ts.
  it('soma na linha do anúncio dono as vendas que entraram pelo anúncio de catálogo', () => {
    const item = (mlItemId: string, quantity: number) => ({
      id: `i-${mlItemId}`, ml_item_id: mlItemId, variation_id: null, titulo: 'COLA LIQUIDA SILICONE 250ML',
      codigo: '01829149', cor: null, ean: null, quantity, unit_price: 24.1, sale_fee: 0, is_publiai: true,
    });
    useVendasMock.mockReturnValue({
      data: [
        { id: 'v1', order_id: 1, status: 'paid', total_amount: 916.7, liquido: 916.7, estorno: null, pack_id: null, shipping_id: null, frete_vendedor: null, itens: [item('MLB1', 38)] },
        { id: 'v2', order_id: 2, status: 'paid', total_amount: 506.1, liquido: 506.1, estorno: null, pack_id: null, shipping_id: null, frete_vendedor: null, itens: [item('MLB-CATALOGO', 21)] },
      ],
      isFetching: false, error: null, refetch: vi.fn(),
    });
    useAnuncioCanonicoMock.mockReturnValue({ data: { listings: { 'MLB-CATALOGO': 'MLB1' } }, isSuccess: true, isError: false });

    render(
      <MemoryRouter>
        <Publicados />
      </MemoryRouter>,
    );

    const linha = screen.getAllByText('Cola Liquida Silicone 250ML')
      .map((el) => el.closest('tr'))
      .find((tr): tr is HTMLTableRowElement => tr != null)!;
    // getByText (não toHaveTextContent): a célula tem que ser exatamente 59, senão qualquer valor
    // da linha que contenha "59" — um R$ 1.590,00 futuro — passaria por acidente.
    expect(within(linha).getByText('59')).toBeInTheDocument();
  });

  // Regressão (incidente 2026-08-17): o mesmo produto vendia no ML por VÁRIOS anúncios (um MLB por
  // cor, padrão legado) e só um deles estava vinculado no app. Sem vínculo de catálogo, o critério
  // é o GTIN — o mesmo que o backend já usa no ingest (ADR-0045). A tela mostrava 7 un onde o
  // produto vendera 49 em 90 dias.
  it('soma na linha do anúncio dono as vendas que entraram por anúncio irmão (GTIN)', () => {
    const item = (mlItemId: string, quantity: number, ean: string) => ({
      id: `i-${mlItemId}`, ml_item_id: mlItemId, variation_id: null, titulo: 'COLA LIQUIDA SILICONE 250ML',
      codigo: '01829149', cor: null, ean, quantity, unit_price: 24.1, sale_fee: 0, is_publiai: true,
    });
    useVendasMock.mockReturnValue({
      data: [
        { id: 'v1', order_id: 1, status: 'paid', total_amount: 168.7, liquido: 168.7, estorno: null, pack_id: null, shipping_id: null, frete_vendedor: null, itens: [item('MLB1', 7, '111')] },
        { id: 'v2', order_id: 2, status: 'paid', total_amount: 1012.2, liquido: 1012.2, estorno: null, pack_id: null, shipping_id: null, frete_vendedor: null, itens: [item('MLB-IRMAO', 42, '222')] },
      ],
      isFetching: false, error: null, refetch: vi.fn(),
    });
    useAnuncioCanonicoMock.mockReturnValue({
      data: { listings: {}, gtins: { '111': 'MLB1', '222': 'MLB1' }, conhecidos: new Set(['MLB1']) },
      isSuccess: true, isError: false,
    });

    render(
      <MemoryRouter>
        <Publicados />
      </MemoryRouter>,
    );

    const linha = screen.getAllByText('Cola Liquida Silicone 250ML')
      .map((el) => el.closest('tr'))
      .find((tr): tr is HTMLTableRowElement => tr != null)!;
    expect(within(linha).getByText('49')).toBeInTheDocument();
  });

  // O mapa canônico chega numa query separada das vendas. Se a coluna renderizar antes dele, mostra
  // a fatia própria (38) e depois salta para 59 — foi o que o operador viu como "a coluna demora só
  // nesse produto". Enquanto o mapa não assenta, a linha fica em "—" e vai direto ao número final.
  it('mapa canônico ainda carregando: não mostra o parcial na coluna de vendas', () => {
    const item = (mlItemId: string, quantity: number) => ({
      id: `i-${mlItemId}`, ml_item_id: mlItemId, variation_id: null, titulo: 'COLA LIQUIDA SILICONE 250ML',
      codigo: '01829149', cor: null, ean: null, quantity, unit_price: 24.1, sale_fee: 0, is_publiai: true,
    });
    useVendasMock.mockReturnValue({
      data: [
        { id: 'v1', order_id: 1, status: 'paid', total_amount: 916.7, liquido: 916.7, estorno: null, pack_id: null, shipping_id: null, frete_vendedor: null, itens: [item('MLB1', 38)] },
        { id: 'v2', order_id: 2, status: 'paid', total_amount: 506.1, liquido: 506.1, estorno: null, pack_id: null, shipping_id: null, frete_vendedor: null, itens: [item('MLB-CATALOGO', 21)] },
      ],
      isFetching: false, error: null, refetch: vi.fn(),
    });
    useAnuncioCanonicoMock.mockReturnValue({ data: undefined, isSuccess: false, isError: false });

    render(
      <MemoryRouter>
        <Publicados />
      </MemoryRouter>,
    );

    const linha = screen.getAllByText('Cola Liquida Silicone 250ML')
      .map((el) => el.closest('tr'))
      .find((tr): tr is HTMLTableRowElement => tr != null)!;
    expect(within(linha).queryByText('38')).not.toBeInTheDocument();
    // A ponte de líquido no topo (KPI agregado) NÃO depende do mapa: segue exibindo.
    expect(screen.getByRole('link', { name: /Líquido das vendas/i })).toHaveTextContent('R$ 1.422,80');
  });

  it('exibe o selo do modo (Premium) vindo do status ao vivo', () => {
    useStatusPublicadosMock.mockReturnValue({
      data: { itens: [{ ml_item_id: 'MLB1', status: 'ativo', motivo: null, estoque: 87, preco: 24.1, listingType: 'premium' }] },
      isFetching: false,
      refetch: vi.fn(),
    });
    render(
      <MemoryRouter>
        <Publicados />
      </MemoryRouter>,
    );
    expect(screen.getByText('Premium')).toBeInTheDocument();
  });

  describe('preço promocional (/sale_price)', () => {
    const comStatus = (s: Record<string, unknown>, isFetching = false) =>
      useStatusPublicadosMock.mockReturnValue({
        data: { itens: [{ ml_item_id: 'MLB1', status: 'ativo', motivo: null, estoque: 87, ...s }] },
        isFetching,
        refetch: vi.fn(),
      });
    const renderTela = () => render(<MemoryRouter><Publicados /></MemoryRouter>);

    it('em promoção: preço promocional, preço "de" riscado e badge', () => {
      comStatus({ preco: 19, precoOriginal: 29.9 });
      renderTela();
      expect(screen.getByText('R$ 19,00')).toBeInTheDocument();
      expect(screen.getByText('R$ 29,90')).toHaveClass('line-through');
      expect(screen.getByText('Em promoção')).toBeInTheDocument();
    });

    it('sem promoção: sem badge', () => {
      comStatus({ preco: 24.1 });
      renderTela();
      expect(screen.queryByText('Em promoção')).not.toBeInTheDocument();
    });

    it('UP: precoOriginal do principal sobrevive à agregação dos filhos', () => {
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ mlItemIdsUP: ['MLB1', 'MLB2'] })], isLoading: false, error: null, refetch: vi.fn(),
      });
      useStatusPublicadosMock.mockReturnValue({
        data: { itens: [
          { ml_item_id: 'MLB1', status: 'ativo', motivo: null, estoque: 3, preco: 19, precoOriginal: 29.9 },
          { ml_item_id: 'MLB2', status: 'ativo', motivo: null, estoque: 4, preco: 29.9 },
        ] },
        isFetching: false,
        refetch: vi.fn(),
      });
      renderTela();
      expect(screen.getByText('Em promoção · 1 de 2 variações')).toBeInTheDocument();
    });

    // Zaven 03/11: os SKUs de fora estavam pausados sem estoque — o selo diz por quê.
    it('UP: SKUs fora da promoção sem estoque aparecem no selo', () => {
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ mlItemIdsUP: ['MLB1', 'MLB2', 'MLB3'] })], isLoading: false, error: null, refetch: vi.fn(),
      });
      useStatusPublicadosMock.mockReturnValue({
        data: { itens: [
          { ml_item_id: 'MLB1', status: 'ativo', motivo: null, estoque: 3, preco: 43.9, precoOriginal: 73.25 },
          { ml_item_id: 'MLB2', status: 'pausado', motivo: null, estoque: 0, preco: 73.25 },
          { ml_item_id: 'MLB3', status: 'ativo', motivo: null, estoque: 2, preco: 73.25 },
        ] },
        isFetching: false,
        refetch: vi.fn(),
      });
      renderTela();
      expect(screen.getByText('Em promoção · 1 de 3 variações · 1 sem estoque')).toBeInTheDocument();
    });

    // Avil 02/11 (Tecido Ponge): só um irmão na campanha, principal fora → antes não mostrava nada.
    // Zaven 16/11: com o principal fora, "Preço atual" mostra o menor preço promocional dos irmãos (com o "de" riscado).
    it('UP: irmão em promoção com o principal fora → selo com a fração e preço promocional do irmão', () => {
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ mlItemIdsUP: ['MLB1', 'MLB2'] })], isLoading: false, error: null, refetch: vi.fn(),
      });
      useStatusPublicadosMock.mockReturnValue({
        data: { itens: [
          { ml_item_id: 'MLB1', status: 'ativo', motivo: null, estoque: 3, preco: 69.9 },
          { ml_item_id: 'MLB2', status: 'ativo', motivo: null, estoque: 4, preco: 66.4, precoOriginal: 69.9 },
        ] },
        isFetching: false,
        refetch: vi.fn(),
      });
      renderTela();
      expect(screen.getByText('Em promoção · 1 de 2 variações')).toBeInTheDocument();
      expect(document.querySelector('.line-through')?.textContent).toMatch(/69,90/);
      expect(screen.getByText(/66,40/)).toBeInTheDocument();
    });

    it('primeira carga do status: logo pulsando no lugar da tabela', async () => {
      useStatusPublicadosMock.mockReturnValue({ data: undefined, isFetching: true, refetch: vi.fn() });
      renderTela();
      expect(await screen.findByRole('status', { name: 'Carregando' })).toBeInTheDocument();
      expect(screen.queryByRole('columnheader', { name: /Preço atual/ })).not.toBeInTheDocument();
    });

    it('refetch com dados: tabela continua visível', () => {
      comStatus({ preco: 24.1 }, true);
      renderTela();
      expect(screen.getByRole('columnheader', { name: /Preço atual/ })).toBeInTheDocument();
      expect(screen.queryByRole('status', { name: 'Carregando' })).not.toBeInTheDocument();
    });

    it('Criar kit em promoção parte do preço sem promoção', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['estoque'] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 1, kitBaseCodigoPai: null })], isLoading: false, error: null, refetch: vi.fn(),
      });
      useFamiliaMock.mockReturnValue({ data: familiaCarregada(), isLoading: false, isError: false });
      comStatus({ preco: 19, precoOriginal: 29.9 });
      renderTela();
      fireEvent.click(acao('Criar kit'));
      expect(dialogCriarKitBaseMock).toHaveBeenLastCalledWith(expect.objectContaining({ preco: 29.9 }));
    });
  });

  it('expandir a linha abre a área de análise (aria-expanded)', () => {
    render(
      <MemoryRouter>
        <Publicados />
      </MemoryRouter>,
    );
    const toggle = screen.getByRole('button', { name: 'Expandir análise' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Recolher análise' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('clicar em qualquer lugar da linha também expande', () => {
    render(
      <MemoryRouter>
        <Publicados />
      </MemoryRouter>,
    );
    // clica no título do produto (fora da seta) → a linha inteira é clicável
    fireEvent.click(screen.getByText('Cola Liquida Silicone 250ML'));
    expect(screen.getByRole('button', { name: 'Recolher análise' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('recorta a lista pelo canal ativo (?canal=): ML aparece, Shopee some; "todos" mostra os dois', () => {
    // parseCanalAtivo só aceita canal operável (habilitado E ativo no registry) — hoje só
    // 'mercado_livre' é 'ativo', então o item shopee nunca vira canal ativo válido, apenas
    // o que deve sumir do recorte quando o filtro é 'mercado_livre'.
    usePublicadosMock.mockReturnValue({
      data: [
        itemBase(),
        itemBase({
          familiaId: 'f2',
          codigoPai: '02000000',
          titulo: 'TESOURA INOX SHOPEE',
          mlItemId: 'MLB2',
          canal: 'shopee',
        }),
      ],
      isLoading: false,
      error: null,
    });

    const comFiltro = render(
      <MemoryRouter initialEntries={['/publicados?canal=mercado_livre']}>
        <Publicados />
      </MemoryRouter>,
    );
    expect(screen.getByText('Cola Liquida Silicone 250ML')).toBeInTheDocument();
    expect(screen.queryByText('Tesoura Inox Shopee')).not.toBeInTheDocument();
    comFiltro.unmount();

    render(
      <MemoryRouter initialEntries={['/publicados']}>
        <Publicados />
      </MemoryRouter>,
    );
    expect(screen.getByText('Cola Liquida Silicone 250ML')).toBeInTheDocument();
    expect(screen.getByText('Tesoura Inox Shopee')).toBeInTheDocument();
  });

  it('admin + catalogRetentavel: botão retentar catálogo visível e dispara mutation', () => {
    const mutate = vi.fn();
    useRetentarCatalogoMock.mockReturnValue({ mutate, isPending: false, error: null });
    usePublicadosMock.mockReturnValue({
      data: [itemBase({ catalogRetentavel: true })],
      isLoading: false,
      error: null,
    });

    render(
      <MemoryRouter>
        <Publicados />
      </MemoryRouter>,
    );

    const btn = acao('Tentar catálogo de novo');
    fireEvent.click(btn);
    expect(mutate).toHaveBeenCalledWith('f1', expect.any(Object));
  });

  it('catalogRetentavel false: botão retentar catálogo ausente', () => {
    usePublicadosMock.mockReturnValue({
      data: [itemBase({ catalogRetentavel: false })],
      isLoading: false,
      error: null,
    });

    render(
      <MemoryRouter>
        <Publicados />
      </MemoryRouter>,
    );

    expect(acaoOuNull('Tentar catálogo de novo')).not.toBeInTheDocument();
  });

  // Partição >0 de produto dividido herda o familiaId da partição 0: retentar ali agiria no anúncio errado.
  it('partição de produto dividido: botão retentar catálogo ausente', () => {
    usePublicadosMock.mockReturnValue({
      data: [itemBase({ catalogRetentavel: true, particaoSplit: true })],
      isLoading: false,
      error: null,
    });
    render(
      <MemoryRouter>
        <Publicados />
      </MemoryRouter>,
    );
    expect(acaoOuNull('Tentar catálogo de novo')).not.toBeInTheDocument();
  });

  describe('permissões em sessão de suporte (mesmo predicado das edges)', () => {
    const sessao = (scope: 'read' | 'full') => useSupportStore.setState({
      context: { requestId: 'r1', orgId: 'org-1', orgName: 'Zaven', scope, expiresAt: '2099-01-01T00:00:00Z' },
    });
    afterEach(() => { useSupportStore.setState({ context: null }); });
    const renderAtivo = () => {
      useStatusPublicadosMock.mockReturnValue({
        data: { itens: [{ ml_item_id: 'MLB1', status: 'ativo', motivo: null, estoque: 5, preco: 24.1 }] },
        isFetching: false,
        refetch: vi.fn(),
      });
      usePublicadosMock.mockReturnValue({ data: [itemBase()], isLoading: false, error: null });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
    };

    it('suporte full libera as ações de admin mesmo com is_admin=false no perfil', () => {
      useProfileMock.mockReturnValue({ isAdmin: false });
      sessao('full');
      renderAtivo();
      expect(screen.getByRole('button', { name: 'Pausar' })).toBeEnabled();
    });

    it('suporte read: Pausar e Remover desabilitados mesmo com is_admin=true', () => {
      useProfileMock.mockReturnValue({ isAdmin: true });
      sessao('read');
      renderAtivo();
      expect(screen.getByRole('button', { name: 'Pausar' })).toBeDisabled();
      expect(acao('Remover')).toHaveAttribute('aria-disabled', 'true');
    });

    it('suporte read: Remover publicação incompleta também desabilitado', () => {
      useProfileMock.mockReturnValue({ isAdmin: true });
      sessao('read');
      usePublicadosMock.mockReturnValue({ data: [itemBase({ publicacaoIncompleta: true })], isLoading: false, error: null });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(screen.getByRole('button', { name: 'Remover publicação incompleta' })).toBeDisabled();
    });
  });

  // ADR-0200: kit com variação (Task 13).
  describe('kit com variação (ADR-0200)', () => {
    const kit = {
      id: 'K1', codigoPaiBase: 'OUTRO', codigoPaiKit: itemBase({}).codigoPai, pecasPorKit: 2, soEmKit: false,
      reposicaoAuto: false, meta: 0, versao: 1, status: 'publicado',
    };
    afterEach(() => useKitsVariacaoMock.mockReturnValue({ data: [] }));

    it('produto UP com cores ganha "Criar kit com variação" com o módulo', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['kit_variacao'] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 4, userProducts: true })], isLoading: false, error: null,
      });
      render(<MemoryRouter><Publicados /></MemoryRouter>);
      expect(acao('Criar kit com variação')).not.toHaveAttribute('aria-disabled');
      expect(acaoOuNull('Gerenciar kit')).toBeNull();
    });

    it('abre o diálogo com a família canônica do PAI, não com a família (antiga) da linha', async () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['kit_variacao'] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ familiaId: 'f-antiga', qtdVariacoesFamilia: 4, userProducts: true })], isLoading: false, error: null,
      });
      render(<MemoryRouter><Publicados /></MemoryRouter>);
      fireEvent.click(acao('Criar kit com variação'));
      expect(await screen.findByRole('dialog', { name: 'Criar kit com variação' })).toHaveTextContent('base f-canonica');
      expect(fetchBaseCanonicaIdMock).toHaveBeenCalledWith('01829149');
    });

    it('resposta atrasada de um clique anterior não troca a base nem reabre o diálogo', async () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['kit_variacao'] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ familiaId: 'f-antiga', qtdVariacoesFamilia: 4, userProducts: true })], isLoading: false, error: null,
      });
      let liberarLento: (id: string) => void = () => {};
      fetchBaseCanonicaIdMock
        .mockImplementationOnce(() => new Promise((ok) => { liberarLento = ok; }))
        .mockImplementationOnce(async () => 'f-rapido');
      render(<MemoryRouter><Publicados /></MemoryRouter>);
      // Clique duplo: o menu fecha no 1º select, então o 2º reabre o menu.
      fireEvent.click(acao('Criar kit com variação'));
      fireEvent.click(acao('Criar kit com variação'));
      expect(await screen.findByRole('dialog', { name: 'Criar kit com variação' })).toHaveTextContent('base f-rapido');
      liberarLento('f-lento');
      await new Promise((r) => setTimeout(r, 0));
      expect(screen.getByRole('dialog', { name: 'Criar kit com variação' })).toHaveTextContent('base f-rapido');
    });

    it('sem o módulo não aparece', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['estoque'] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 4, userProducts: true })], isLoading: false, error: null,
      });
      render(<MemoryRouter><Publicados /></MemoryRouter>);
      expect(acaoOuNull('Criar kit com variação')).toBeNull();
    });

    it('a linha do próprio kit ganha "Gerenciar kit" e não vira base de outro kit', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['kit_variacao', 'estoque'] });
      useKitsVariacaoMock.mockReturnValue({ data: [kit] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 1, userProducts: true, kitBaseCodigoPai: null })], isLoading: false, error: null,
      });
      render(<MemoryRouter><Publicados /></MemoryRouter>);
      expect(acao('Gerenciar kit')).toBeInTheDocument();
      expect(acaoOuNull('Criar kit com variação')).toBeNull();
      expect(acao('Criar kit')).toHaveAttribute('title', 'Este anúncio já é um kit com variação.');
    });

    it('Encerrar kit: kit encerrado some de Publicados (encerrando ainda aparece)', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['kit_variacao', 'estoque'] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 1, userProducts: true, kitBaseCodigoPai: null })], isLoading: false, error: null,
      });
      useKitsVariacaoMock.mockReturnValue({ data: [{ ...kit, status: 'encerrando' }] });
      const { unmount } = render(<MemoryRouter><Publicados /></MemoryRouter>);
      expect(acao('Gerenciar kit')).toBeInTheDocument();
      unmount();
      useKitsVariacaoMock.mockReturnValue({ data: [{ ...kit, status: 'encerrado' }] });
      render(<MemoryRouter><Publicados /></MemoryRouter>);
      expect(acaoOuNull('Gerenciar kit')).toBeNull();
    });
  });

  // Badges de kit na linha e filtro por kits.
  describe('badges e filtro de kits', () => {
    const base = itemBase({ codigoPai: 'BASE1', titulo: 'PRODUTO BASE', mlItemId: 'MLB10' });
    const kitV = itemBase({ codigoPai: 'KIT1', titulo: 'PRODUTO KIT', mlItemId: 'MLB11', familiaId: 'f2', kitBaseCodigoPai: 'BASE1' });
    const solto = itemBase({ codigoPai: 'SOLTO1', titulo: 'PRODUTO SOLTO', mlItemId: 'MLB12', familiaId: 'f3' });
    const vinculado = [{ codigoPai: 'KIT1', kitBaseCodigoPai: 'BASE1', multiplicador: 2, status: 'pronto', mlItemId: 'MLB11', criadoEm: '2026-01-01' }];
    const abrir = (url = '/') => render(<MemoryRouter initialEntries={[url]}><Publicados /></MemoryRouter>);
    beforeEach(() => {
      useModulosHabilitadosMock.mockReturnValue({ data: [] });
      usePublicadosMock.mockReturnValue({ data: [base, kitV, solto], isLoading: false, error: null });
    });
    afterEach(() => useKitsVinculadosOrgMock.mockReturnValue({ data: [], isError: false }));

    it('a base mostra "Tem kit vinculado" e o kit mostra "Kit ×2", cada um na própria linha', () => {
      useKitsVinculadosOrgMock.mockReturnValue({ data: vinculado, isError: false });
      abrir();
      const linhaDe = (titulo: string) => screen.getByText(titulo).closest('tr') as HTMLElement;
      expect(within(linhaDe('Produto Base')).getByRole('button', { name: 'Tem kit vinculado' })).toBeInTheDocument();
      expect(within(linhaDe('Produto Kit')).getByRole('button', { name: 'Kit ×2' })).toBeInTheDocument();
      expect(within(linhaDe('Produto Solto')).queryByRole('button', { name: /^(Tem kit|Kit ×)/ })).toBeNull();
    });

    it('?comkit=1 antigo com o módulo kit_variacao desligado não filtra a lista', () => {
      abrir('/?comkit=1');
      expect(screen.getByText('Produto Base')).toBeInTheDocument();
      expect(screen.getByText('Produto Kit')).toBeInTheDocument();
      expect(screen.getByText('Produto Solto')).toBeInTheDocument();
    });

    it('com a leitura de kits em erro e comkit=sem, todas as linhas aparecem e há aviso', () => {
      useKitsVinculadosOrgMock.mockReturnValue({ data: undefined, isError: true });
      abrir('/?comkit=sem');
      expect(screen.getByText('Produto Base')).toBeInTheDocument();
      expect(screen.getByText('Produto Kit')).toBeInTheDocument();
      expect(screen.getByText('Produto Solto')).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Não foi possível ler os kits');
    });

    // Módulos `undefined` é "não sei" (ADR-0153 D5): sem saber se a org tem kit com variação, o índice não fecha.
    it('com a leitura de módulos em erro e comkit=sem, todas as linhas aparecem, sem badges e com aviso', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: undefined, isError: true });
      useKitsVinculadosOrgMock.mockReturnValue({ data: vinculado, isError: false });
      abrir('/?comkit=sem');
      expect(screen.getByText('Produto Base')).toBeInTheDocument();
      expect(screen.getByText('Produto Kit')).toBeInTheDocument();
      expect(screen.getByText('Produto Solto')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Tem kit vinculado' })).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Não foi possível ler os kits');
    });

    it('?comkit=sem sobrevive à primeira renderização e filtra com o índice pronto', async () => {
      useKitsVinculadosOrgMock.mockReturnValue({ data: vinculado, isError: false });
      abrir('/?comkit=sem');
      await new Promise((r) => setTimeout(r, 0));
      expect(screen.getByText('Produto Solto')).toBeInTheDocument();
      expect(screen.queryByText('Produto Base')).toBeNull();
      expect(screen.getByText('Sem kit')).toBeInTheDocument();
    });

    it('escolher "Kit vinculado" na faceta Kits deixa só a base e o kit', async () => {
      useKitsVinculadosOrgMock.mockReturnValue({ data: vinculado, isError: false });
      abrir();
      fireEvent.click(screen.getByRole('button', { name: 'Filtrar por kits' }));
      fireEvent.click(await screen.findByRole('option', { name: /^Kit vinculado/ }));
      expect(screen.getByText('Produto Base')).toBeInTheDocument();
      expect(screen.getByText('Produto Kit')).toBeInTheDocument();
      expect(screen.queryByText('Produto Solto')).toBeNull();
    });
  });

  // ADR-0151 D-2/D-10/D-12: gatilho "Criar kit" — desabilitado + tooltip, nunca escondido.
  describe('botão Criar kit (ADR-0151)', () => {
    it('habilitado: admin, módulo Estoque, produto sem variação de cor e ainda não é kit', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['estoque'] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 1, kitBaseCodigoPai: null })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(acao('Criar kit')).not.toHaveAttribute('aria-disabled');
    });

    // ADR-0185 D-3: o preview (e o familia_base_id) saem da família vigente, não da mais antiga.
    it('carrega a família vigente para o preview do kit', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['estoque'] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 1, kitBaseCodigoPai: null, familiaIdVigente: 'f-nova' })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      fireEvent.click(acao('Criar kit'));
      expect(useFamiliaMock).toHaveBeenCalledWith('f-nova', true);
    });

    it('desabilitado sem o módulo Estoque', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: [] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 1, kitBaseCodigoPai: null })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      const btn = acao('Criar kit');
      expect(btn).toHaveAttribute('aria-disabled', 'true');
      expect(btn).toHaveAttribute('title', 'Kit vinculado exige o módulo Estoque habilitado.');
    });

    it('desabilitado para produto com mais de uma variação (cor)', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['estoque'] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 2, kitBaseCodigoPai: null })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      const btn = acao('Criar kit');
      expect(btn).toHaveAttribute('aria-disabled', 'true');
      expect(btn).toHaveAttribute('title', 'Kit vinculado só existe para produto sem variação de cor.');
    });

    // A edge (`criar-kit-vinculado/processar.ts`) conta TODAS as linhas de `variacoes` da
    // família, sem filtrar `excluida_da_publicacao` — o gating tem que usar o mesmo sinal
    // (`qtdVariacoesFamilia`), não `qtdVariacoes` (só as publicadas no ML). Regressão: uma
    // variação excluída da publicação não pode "esconder" a multi-variação do gating.
    it('desabilitado quando há variação excluída da publicação (ML mostra 1, família tem 2)', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['estoque'] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoes: 1, qtdVariacoesFamilia: 2, kitBaseCodigoPai: null })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      const btn = acao('Criar kit');
      expect(btn).toHaveAttribute('aria-disabled', 'true');
      expect(btn).toHaveAttribute('title', 'Kit vinculado só existe para produto sem variação de cor.');
    });

    it('desabilitado quando o próprio anúncio já é um kit vinculado', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['estoque'] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 1, kitBaseCodigoPai: '01829149' })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      const btn = acao('Criar kit');
      expect(btn).toHaveAttribute('aria-disabled', 'true');
      expect(btn).toHaveAttribute('title', 'Este anúncio já é um kit vinculado.');
    });
  });

  // ADR-0135 D-10: badge de prontidão fiscal — só existe pra org com o módulo.
  describe('coluna Fiscal (ADR-0135 D-10)', () => {
    it('sem o módulo fiscal: a coluna nem aparece', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: [] });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(screen.queryByText('Fiscal')).not.toBeInTheDocument();
      expect(screen.queryByText('OK')).not.toBeInTheDocument();
    });

    it('canInvoice=true: pill "OK"', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['fiscal'] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ canInvoice: true })],
        isLoading: false,
        error: null,
        refetch: vi.fn(),
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(screen.getByText('Fiscal')).toBeInTheDocument(); // header
      expect(screen.getByText('OK')).toBeInTheDocument();
    });

    it('canInvoice=null: pill neutra "Fiscal —"', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['fiscal'] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ canInvoice: null })],
        isLoading: false,
        error: null,
        refetch: vi.fn(),
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(screen.getByText('Fiscal —')).toBeInTheDocument();
    });

    it('canInvoice=false: pill "Pendente" e o clique abre o dialog sem expandir a linha', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['fiscal'] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ canInvoice: false })],
        isLoading: false,
        error: null,
        refetch: vi.fn(),
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      const pill = screen.getByText('Pendente');
      expect(pill.closest('[data-tone="danger"]')).toBeInTheDocument();

      fireEvent.click(pill);

      expect(screen.getByTestId('dialog-fiscal-produto')).toHaveTextContent('f1');
      // O clique não deve também expandir a linha (stopPropagation) — sem isso, além do
      // dialog, useFamilia('f1') dispararia à toa.
      expect(screen.getByRole('button', { name: 'Expandir análise' })).toHaveAttribute('aria-expanded', 'false');
    });

    // ADR-0135 D-10: "nunca somem em silêncio". `fetchPublicados` ainda descarta anúncios externos
    // sem família representativa (`if (!rep) continue`), então este caso não é alcançável hoje por
    // nenhum dado real — o teste garante só que, se um dia chegar um item assim, a UI não finge que
    // ele tem cadastro fiscal.
    it('item sem familiaId: pill neutra "Sem cadastro fiscal"', () => {
      useModulosHabilitadosMock.mockReturnValue({ data: ['fiscal'] });
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ familiaId: '', canInvoice: null })],
        isLoading: false,
        error: null,
        refetch: vi.fn(),
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(screen.getByText('Sem cadastro fiscal — vincular a produto')).toBeInTheDocument();
    });
  });

  // ADR-0154: kit virtual na tela Publicados — linha própria, sem os botões de produto.
  describe('Kit Virtual (ADR-0154)', () => {
    function kitItemBase(over: Partial<PublicadoItem> = {}): PublicadoItem {
      return {
        familiaId: '',
        codigoPai: 'kit-virtual:k1',
        titulo: 'Kit Aventura: 1 Motosserra + 1 Canivete',
        fornecedor: null,
        tipo: null,
        categoria: null,
        precoPublicacao: 0,
        descricao: null,
        mlItemId: 'MLB-KIT1',
        mlPermalink: 'https://example.com/kit1',
        publicadoEm: '2026-09-06T00:00:00.000Z',
        status: 'ativo',
        estoque: 4,
        precoAtual: 199.9,
        motivo: null,
        ehKitVirtual: true,
        kitVirtualId: 'k1',
        ...over,
      };
    }

    it('renderiza badge, título, link do ML e "Refazer kit" — sem Pausar/Reativar/Remover/Republicar', () => {
      usePublicadosMock.mockReturnValue({ data: [kitItemBase()], isLoading: false, error: null });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(screen.getByText('Kit Virtual')).toBeInTheDocument();
      expect(screen.getByText('Kit Aventura: 1 Motosserra + 1 Canivete')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /ML/ })).toHaveAttribute('href', 'https://example.com/kit1');
      expect(screen.getByRole('button', { name: 'Refazer kit' })).toBeInTheDocument();

      expect(screen.queryByRole('button', { name: 'Pausar' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Reativar' })).not.toBeInTheDocument();
      expect(acaoOuNull('Remover')).not.toBeInTheDocument();
      expect(acaoOuNull('Corrigir e republicar')).not.toBeInTheDocument();
      expect(acaoOuNull('Criar kit')).not.toBeInTheDocument();
    });

    it('produtos comuns continuam idênticos quando misturados com um kit (armadilha do codigoPai)', () => {
      usePublicadosMock.mockReturnValue({
        data: [itemBase(), kitItemBase()],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      // Produto normal: continua com todos os botões de sempre (Pausar/Republicar/Remover) e
      // sem nada herdado do kit (fornecedor/codigoPai não colidem).
      expect(screen.getByText('Cola Liquida Silicone 250ML')).toBeInTheDocument();
      expect(screen.getByText('01829149')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Pausar' })).toBeInTheDocument();
      expect(acao('Remover')).toBeInTheDocument();
      expect(acao('Corrigir e republicar')).toBeInTheDocument();
      // Kit: linha própria, badge presente.
      expect(screen.getByText('Kit Virtual')).toBeInTheDocument();
    });

    it('botão "Criar kit virtual" visível só para admin', () => {
      const comAdmin = render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(screen.getByRole('button', { name: 'Criar kit virtual' })).toBeInTheDocument();
      comAdmin.unmount();

      useProfileMock.mockReturnValue({ isAdmin: false });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(screen.queryByRole('button', { name: 'Criar kit virtual' })).not.toBeInTheDocument();
    });

    it('clicar em "Criar kit virtual" abre o diálogo', () => {
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(screen.queryByTestId('dialog-criar-kit-virtual')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Criar kit virtual' }));
      expect(screen.getByTestId('dialog-criar-kit-virtual')).toBeInTheDocument();
    });

    it('"Refazer kit": confirma no alert dialog, chama a mutation com o kitId e reabre o diálogo ao suceder', async () => {
      const mutateAsync = vi.fn().mockResolvedValue({ ok: true, kitId: 'k1', jaEncerrado: false });
      useEncerrarKitVirtualMock.mockReturnValue({ mutate: vi.fn(), mutateAsync, isPending: false });
      usePublicadosMock.mockReturnValue({ data: [kitItemBase()], isLoading: false, error: null });

      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Refazer kit' }));
      fireEvent.click(screen.getByRole('button', { name: 'Encerrar e refazer' }));

      expect(mutateAsync).toHaveBeenCalledWith('k1');
      // O diálogo só reabre DEPOIS do carregamento do prefill (prefillAposEncerrarKitVirtual
      // aguarda `carregarKitVirtualParaRefazer` — ADR-0154 "cuide da ordem").
      await waitFor(() => expect(carregarKitVirtualParaRefazerMock).toHaveBeenCalledWith('k1'));
      await waitFor(() => expect(screen.getByTestId('dialog-criar-kit-virtual')).toBeInTheDocument());
    });

    it('"Refazer kit": encerrar SEM sucesso nunca chama carregarKitVirtualParaRefazer nem reabre o diálogo', async () => {
      const mutateAsync = vi.fn().mockResolvedValue({ ok: false, motivo: 'ml_recusou', mensagem: 'ML recusou' });
      useEncerrarKitVirtualMock.mockReturnValue({ mutate: vi.fn(), mutateAsync, isPending: false });
      usePublicadosMock.mockReturnValue({ data: [kitItemBase()], isLoading: false, error: null });

      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Refazer kit' }));
      fireEvent.click(screen.getByRole('button', { name: 'Encerrar e refazer' }));

      await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith('k1'));
      expect(carregarKitVirtualParaRefazerMock).not.toHaveBeenCalled();
      expect(screen.queryByTestId('dialog-criar-kit-virtual')).not.toBeInTheDocument();
    });

    // Fix round 1 (revisão da Task 5): encerrar tem sucesso no ML, mas a releitura dos
    // componentes antigos (carregarKitVirtualParaRefazer, dentro de prefillAposEncerrarKitVirtual)
    // lança. O kit já foi encerrado — o diálogo ainda reabre (em branco, para montar do zero), e
    // o handler não pode rejeitar (Task 6 depende disso).
    it('"Refazer kit": encerrar com sucesso mas falha ao carregar prefill reabre o diálogo em branco sem rejeitar', async () => {
      const mutateAsync = vi.fn().mockResolvedValue({ ok: true, kitId: 'k1', jaEncerrado: false });
      useEncerrarKitVirtualMock.mockReturnValue({ mutate: vi.fn(), mutateAsync, isPending: false });
      usePublicadosMock.mockReturnValue({ data: [kitItemBase()], isLoading: false, error: null });
      carregarKitVirtualParaRefazerMock.mockRejectedValueOnce(new Error('falha de rede'));

      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Refazer kit' }));
      fireEvent.click(screen.getByRole('button', { name: 'Encerrar e refazer' }));

      await waitFor(() => expect(carregarKitVirtualParaRefazerMock).toHaveBeenCalledWith('k1'));
      // Mesmo com a releitura falhando, o kit foi encerrado no ML — o diálogo reabre (em branco)
      // em vez de deixar o operador travado, e nenhuma exceção escapa do handler.
      await waitFor(() => expect(screen.getByTestId('dialog-criar-kit-virtual')).toBeInTheDocument());
    });
  });

  // Zaven 18/10: Pausar no short UP mandava só o MLB principal — 1 de 32 SKUs pausava e a linha
  // seguia "Ativo". Agora vão todos os SKUs da família.
  it('Pausar em User Products manda todos os SKUs da família', async () => {
    const mutateAsync = vi.fn().mockResolvedValue({ total: 3, falhas: [] });
    usePausarReativarPublicadoMock.mockReturnValue({ mutate: vi.fn(), mutateAsync, isPending: false, error: null });
    useStatusPublicadosMock.mockReturnValue({
      data: { itens: ['MLB1', 'MLB2', 'MLB3'].map((id) => ({ ml_item_id: id, status: 'ativo', motivo: null, estoque: 5, preco: 24.1 })) },
      isFetching: false,
      refetch: vi.fn(),
    });
    usePublicadosMock.mockReturnValue({
      data: [itemBase({ userProducts: true, mlItemIdsUP: ['MLB1', 'MLB2', 'MLB3'] })],
      isLoading: false,
      error: null,
    });
    render(
      <MemoryRouter>
        <Publicados />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: /^Pausar$/ }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({ mlItemIds: ['MLB1', 'MLB2', 'MLB3'], status: 'pausado' }));
  });

  describe('botão Migrar para preço por variação', () => {
    const BOTAO = 'Migrar para preço por variação';

    // O status exibido na linha vem do merge com o status ao vivo (useStatusPublicados), não de
    // `item.status` puro — sem uma entrada casando por ml_item_id o merge força 'indisponivel'
    // (Publicados.tsx ~L947), o que esconderia o botão em qualquer teste que precise de
    // ativo/pausado. `itemBase().status` continua útil só para os testes de status "recusado".
    function comStatusAoVivo(mlItemId: string, status: 'ativo' | 'pausado') {
      useStatusPublicadosMock.mockReturnValue({
        data: { itens: [{ ml_item_id: mlItemId, status, motivo: null, estoque: 87, preco: 24.1 }] },
        isFetching: false,
        refetch: vi.fn(),
      });
    }

    it('não aparece para não-admin', () => {
      useProfileMock.mockReturnValue({ isAdmin: false });
      comStatusAoVivo('MLB1', 'ativo');
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 2 })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(acaoOuNull(BOTAO)).not.toBeInTheDocument();
    });

    it('não aparece com uma variação só', () => {
      comStatusAoVivo('MLB1', 'ativo');
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 1 })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(acaoOuNull(BOTAO)).not.toBeInTheDocument();
    });

    // ADR-0161 (J10): produto publicado como VÁRIOS anúncios (split por faixa de preço) não pode
    // migrar — a adoção zeraria o vínculo das cores que vivem nas outras partições, e o UPDATE
    // seguinte duplicaria variações num anúncio real. A edge function recusa; a tela nem oferece.
    it('não aparece em produto dividido em vários anúncios', () => {
      comStatusAoVivo('MLB1', 'ativo');
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 2, produtoDividido: true })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(acaoOuNull(BOTAO)).not.toBeInTheDocument();
    });

    it('não aparece em User Products (já é um MLB por SKU)', () => {
      comStatusAoVivo('MLB1', 'ativo');
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 2, userProducts: true })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(acaoOuNull(BOTAO)).not.toBeInTheDocument();
    });

    it.each(['encerrado', 'moderado'] as const)('não aparece com status %s', (status) => {
      // Sem entrada em statusData p/ este ml_item_id o merge cai em 'indisponivel' de qualquer
      // forma — o que já cobre o gating. Não precisa de comStatusAoVivo aqui.
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 2, status })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(acaoOuNull(BOTAO)).not.toBeInTheDocument();
    });

    it('aparece para admin com mais de uma variação e status ativo/pausado', () => {
      comStatusAoVivo('MLB1', 'ativo');
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 2 })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(acao(BOTAO)).not.toHaveAttribute('aria-disabled');
    });

    it('migracaoEmAndamento desabilita Migrar, Pausar e Remover', () => {
      comStatusAoVivo('MLB1', 'ativo');
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 2, migracaoEmAndamento: true })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      const btnMigrar = acao(BOTAO);
      expect(btnMigrar).toHaveAttribute('aria-disabled', 'true');
      expect(btnMigrar).toHaveAttribute('title', 'Migração em andamento');
      expect(screen.getByRole('button', { name: 'Pausar' })).toBeDisabled();
      expect(acao('Remover')).toHaveAttribute('aria-disabled', 'true');
    });

    it('migracaoEmAndamento desabilita Reativar (status pausado)', () => {
      comStatusAoVivo('MLB1', 'pausado');
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 2, migracaoEmAndamento: true })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );
      expect(screen.getByRole('button', { name: 'Reativar' })).toBeDisabled();
    });

    it('confirmar chama a mutation com o familia_id certo', () => {
      const mutateAsync = vi.fn().mockResolvedValue(undefined);
      useMigrarPrecoPorVariacaoMock.mockReturnValue({ mutate: vi.fn(), mutateAsync, isPending: false, error: null });
      comStatusAoVivo('MLB1', 'ativo');
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 2, familiaId: 'f-migrar' })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );

      fireEvent.click(acao(BOTAO));
      fireEvent.click(screen.getByRole('button', { name: 'Migrar anúncio' }));

      expect(mutateAsync).toHaveBeenCalledWith('f-migrar');
    });

    it('cancelar não chama a mutation', () => {
      const mutateAsync = vi.fn().mockResolvedValue(undefined);
      useMigrarPrecoPorVariacaoMock.mockReturnValue({ mutate: vi.fn(), mutateAsync, isPending: false, error: null });
      comStatusAoVivo('MLB1', 'ativo');
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 2 })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );

      fireEvent.click(acao(BOTAO));
      fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

      expect(mutateAsync).not.toHaveBeenCalled();
    });

    it('o texto do diálogo avisa que não pode ser desfeito e que os pedidos ficam no anúncio antigo', () => {
      comStatusAoVivo('MLB1', 'ativo');
      usePublicadosMock.mockReturnValue({
        data: [itemBase({ qtdVariacoesFamilia: 2 })],
        isLoading: false,
        error: null,
      });
      render(
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>,
      );

      fireEvent.click(acao(BOTAO));

      expect(screen.getByText(/não pode ser desfeita/i)).toBeInTheDocument();
      expect(screen.getByText(/pedidos já feitos continuam no anúncio encerrado/i)).toBeInTheDocument();
      expect(screen.getByText(/% OFF/)).toBeInTheDocument();
    });
  });
});

// Fixture mínima, mesma forma usada em tests/components/painel-analise.test.tsx.
function familiaCarregada(over: Partial<Familia> = {}): Familia {
  return {
    id: 'f1', loteId: 'l1', codigoPai: '01829149',
    titulo: 'COLA LIQUIDA SILICONE 250ML', descricao: '', operacao: 'CREATE',
    estrategiaPreco: 'PROPRIO', estrategiaMotivo: 'nosso preço já é mais competitivo que o mercado',
    precoReancoradoLider: false,
    concorrencia: 'sem', concorrenciaVendedores: 0, concorrenciaPrecoMin: null,
    tipoAviamento: null, categoriaMlId: null,
    precoMin: 24.1, precoMax: 24.1, precoAbaixo20pc: false,
    capaStoragePath: null, variacoes: [], status: 'pronto',
    tokensInput: null, tokensOutput: null, custoCentavos: null,
    tituloEditadoPeloOperador: false, descricaoEditadaPeloOperador: false,
    variacoesSemCor: 0,
    analiseMercado: null,
    concorrenciaCategoriaId: null,
    ...over,
  } as Familia;
}

function movimentoBase(over: Partial<MovimentoEstoque> = {}): MovimentoEstoque {
  return {
    id: 'm1', codigo: '00000005', motivo: 'entrada', quantidade: 10,
    quantidade_pedida: null, estoque_resultante: 10, estoque_anterior: 0,
    criado_em: '2026-08-01T05:11:00Z', canal_origem: null, documento: 'NF 1234',
    ...over,
  };
}

describe('Publicados — trilha de movimentos no painel expandido', () => {
  beforeEach(() => {
    // Publicados consome ~8 hooks incondicionalmente (useStatusPublicados, useVendas, etc.) —
    // mockHooksPadrao() garante que este describe não dependa do describe irmão ter rodado antes
    // para deixá-los num estado utilizável (a suíte deve passar mesmo isolada com `-t`).
    mockHooksPadrao();
    useFamiliaMock.mockReturnValue({ data: familiaCarregada(), isLoading: false, isError: false });
    fetchMovimentosEstoqueMock.mockResolvedValue({ itens: [movimentoBase()], total: 1 });
  });

  function renderPublicados() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <Publicados />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('exibe os movimentos sem usar <table>', async () => {
    renderPublicados();
    fireEvent.click(screen.getByRole('button', { name: 'Expandir análise' }));

    expect(await screen.findByText('00000005')).toBeInTheDocument();
    expect(screen.getByText(/NF 1234/)).toBeInTheDocument();
    const painel = screen.getByText('Movimentos de estoque').closest('div')!;
    expect(painel.querySelector('table')).toBeNull();
  });
});
