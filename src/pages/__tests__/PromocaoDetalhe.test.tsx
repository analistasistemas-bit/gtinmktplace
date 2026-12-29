import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PromocaoDetalhe from '../PromocaoDetalhe';
import { useAnunciosNoAr, useItensPromocao, usePaisPorItem, usePromocoes } from '@/hooks/usePromocoes';
import type { ItemPromocao, Promocao } from '@/lib/promocoes';

// supabase.functions é getter (cliente novo a cada acesso): spy não pega — troca só o invoke, mantém o resto.
const fns = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/lib/supabase', async (orig) => {
  const m = await orig<typeof import('@/lib/supabase')>();
  const supabase = new Proxy(m.supabase, {
    get: (t, p) => { if (p === 'functions') return fns; const v = Reflect.get(t, p, t); return typeof v === 'function' ? v.bind(t) : v; },
  });
  return { ...m, supabase };
});

vi.mock('@/hooks/usePromocoes', () => ({
  usePromocoes: vi.fn(), useItensPromocao: vi.fn(), usePaisPorItem: vi.fn(() => ({ data: undefined })),
  useAnunciosNoAr: vi.fn(() => ({ data: new Map(), isLoading: false, isError: false })),
}));

const promo = {
  promocao_id: 'P1', tipo: 'DEAL', nome: 'Campanha teste', status: 'started',
  inicio: null, fim: null, prazo_adesao: null, beneficios: null, contagem: null,
  erro: null, itens_sincronizados_em: null, rodada_em_curso: null,
} as Promocao;

const item = {
  ml_item_id: 'MLB1', status: 'candidate',
  preco_original: 100, preco_promo: 80, preco_min: 70, preco_max: 90,
  preco_sugerido: null, preco_avaliado: 80, ml_pct: 10, estoque_min: null,
  titulo: 'Anúncio teste', thumbnail: null, permalink: null,
  pior_semaforo: 'verde',
  projecao: [{ variation_id: 1, cor: 'Azul', sku: null, custo: 20, piso: 30, origem: 'nacional', liquido: 32, ate_quanto: null, ate_quanto_motivo: null, semaforo: 'verde', motivo: null }],
} as unknown as ItemPromocao;

function renderDetalhe() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter initialEntries={['/promocoes/P1']}>
      <QueryClientProvider client={queryClient}>
        <Routes>
          <Route path="/promocoes/:promocaoId" element={<PromocaoDetalhe />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('PromocaoDetalhe', () => {
  describe('anúncio inativo no ML (ADR-0170, emenda 2026-12-29 (3))', () => {
    const ativo = { ...item, titulo: 'Convidado ativo' } as ItemPromocao;
    const pausado = { ...item, ml_item_id: 'MLB2', titulo: 'Convidado pausado' } as ItemPromocao;
    const dentro = { ...item, ml_item_id: 'MLB3', titulo: 'Participante pausado', status: 'started' } as ItemPromocao;
    const montar = (itens: ItemPromocao[], noAr: object, p = promo) => {
      vi.mocked(usePromocoes).mockReturnValue({ data: [p], isLoading: false } as never);
      vi.mocked(useItensPromocao).mockReturnValue({ data: itens, isLoading: false } as never);
      vi.mocked(useAnunciosNoAr).mockReturnValue({ data: undefined, isLoading: false, isError: false, ...noAr } as never);
      renderDetalhe();
    };
    afterEach(() => { cleanup(); vi.mocked(useAnunciosNoAr).mockReturnValue({ data: new Map(), isLoading: false, isError: false } as never); });

    it('convite some da lista, da contagem e do "Selecionar todos", com aviso; participante fica com selo', async () => {
      montar([ativo, pausado, dentro], { data: new Map([['MLB1', true], ['MLB2', false], ['MLB3', false]]) });
      expect(screen.queryByText('Convidado pausado')).toBeNull();
      expect(screen.getByText(/1 convite oculto: anúncio inativo/)).toBeInTheDocument();
      expect(screen.getAllByText('Participante pausado').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Anúncio inativo').length).toBeGreaterThan(0);
      expect(screen.getAllByRole('button', { name: /^Vale a pena: 2/ }).length).toBeGreaterThan(0);
      await userEvent.click(screen.getAllByRole('checkbox', { name: 'Selecionar todos' })[0]);
      expect(screen.getByRole('button', { name: /^Aderir.*1$/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Sair.*1$/ })).toBeInTheDocument();
    });

    it('Relâmpago inativa com convite de outro horário só aparece como participante', async () => {
      montar([{ ...dentro, convite_aberto: true } as ItemPromocao], { data: new Map([['MLB3', false]]) }, { ...promo, tipo: 'LIGHTNING' });
      expect(screen.getAllByText('Participante pausado').length).toBeGreaterThan(0);
      expect(screen.getByText(/1 convite oculto/)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('tab', { name: 'Convidados' }));
      expect(screen.queryByText('Participante pausado')).toBeNull();
    });

    it('espera o status antes de listar; se a leitura falha, mostra tudo e avisa', () => {
      montar([ativo, pausado], { isLoading: true });
      expect(screen.queryByText('Convidado ativo')).toBeNull();
      cleanup();
      montar([ativo, pausado], { isError: true });
      expect(screen.getAllByText('Convidado pausado').length).toBeGreaterThan(0);
      expect(screen.getByText(/Não foi possível conferir quais anúncios estão inativos/)).toBeInTheDocument();
    });
  });

  it('faceta Produto conta só o que o chip de semáforo ativo mostra (ADR-0219 F4)', async () => {
    const vermelho = { ...item, ml_item_id: 'MLB2', titulo: 'Outro', pior_semaforo: 'vermelho' } as ItemPromocao;
    vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [item, vermelho], isLoading: false } as never);
    vi.mocked(usePaisPorItem).mockReturnValue({ data: new Map([
      ['MLB1', { codigo_pai: 'A', nome: 'Produto Verde' }], ['MLB2', { codigo_pai: 'B', nome: 'Produto Prejuízo' }],
    ]) } as never);
    const user = userEvent.setup();
    renderDetalhe();
    await user.click(screen.getAllByRole('button', { name: /^Vale a pena: 1/ })[0]);
    await user.click(screen.getByRole('button', { name: 'Filtrar por produto' }));
    expect(screen.getByRole('option', { name: /Produto Verde\s*1/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Produto Prejuízo\s*0/ })).toBeInTheDocument();
    vi.mocked(usePaisPorItem).mockReturnValue({ data: undefined } as never);
    cleanup();
  });

  it('filtro Markup: faixa mínima esconde as linhas abaixo dela', async () => {
    // MLB1: custo 20, líquido 32 → +60%. MLB2: líquido 80 → +300%.
    const caro = { ...item, ml_item_id: 'MLB2', titulo: 'Anúncio Caro', projecao: [{ ...item.projecao[0], liquido: 80 }] } as ItemPromocao;
    const barato = { ...item, titulo: 'Anúncio Barato' } as ItemPromocao;
    vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [barato, caro], isLoading: false } as never);
    const user = userEvent.setup();
    renderDetalhe();
    expect(screen.getAllByText('Anúncio Barato').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Filtrar por markup' }));
    await user.type(screen.getByRole('textbox', { name: 'Markup mínimo' }), '100');
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(screen.queryAllByText('Anúncio Barato')).toHaveLength(0);
    expect(screen.getAllByText('Anúncio Caro').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Markup: ≥ 100%' })).toBeInTheDocument();
    cleanup();
  });

  it('carregando os anúncios mostra a logo PubliAI pulsando uma vez só, sem tabela nem blocos cinza', async () => {
    vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: undefined, isLoading: true } as never);

    renderDetalhe();

    expect(await screen.findByRole('status', { name: 'Carregando' })).toHaveTextContent('Lendo os anúncios da campanha…');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByTestId('lista-mobile')).toBeNull();
  });

  it('piso acima de toda a faixa não aparece como erro', () => {
    const semPreco = { ...item, projecao: item.projecao.map((c) => ({ ...c, ate_quanto_motivo: 'nenhum' })) } as ItemPromocao;
    vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [semPreco], isLoading: false } as never);

    renderDetalhe();

    const rotulos = screen.getAllByText('Piso fora da faixa');
    expect(rotulos.length).toBeGreaterThan(0);
    rotulos.forEach((r) => expect(r.className).not.toContain('text-danger'));
    expect(screen.queryByText('Sem preço viável')).toBeNull();
  });

  it('custo acima do piso e sem cobertura na faixa aparece como custo, em vermelho', () => {
    const semCusto = { ...item, projecao: item.projecao.map((c) => ({ ...c, custo: 50, piso: 30, ate_quanto_motivo: 'nenhum' })) } as ItemPromocao;
    vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [semCusto], isLoading: false } as never);

    renderDetalhe();

    screen.getAllByText('Custo fora da faixa').forEach((r) => expect(r.className).toContain('text-danger'));
    expect(screen.queryByText('Piso fora da faixa')).toBeNull();
  });

  it('convidado de campanha de preço fixo mostra "Preço fixo"; Relâmpago sem faixa e sem líquido seguem com —', () => {
    const fixo = { ...item, preco_min: null, preco_max: null } as ItemPromocao;
    const semLiquido = { ...fixo, ml_item_id: 'MLB2', projecao: fixo.projecao.map((c) => ({ ...c, liquido: null })) } as ItemPromocao;
    for (const tipo of ['SMART', 'SMART_LIGHTNING', 'PRICE_MATCHING']) {
      vi.mocked(usePromocoes).mockReturnValue({ data: [{ ...promo, tipo }], isLoading: false } as never);
      vi.mocked(useItensPromocao).mockReturnValue({ data: [fixo, semLiquido], isLoading: false } as never);
      renderDetalhe();
      expect(screen.getAllByText('Preço fixo')).toHaveLength(1);
      cleanup();
    }
    vi.mocked(usePromocoes).mockReturnValue({ data: [{ ...promo, tipo: 'LIGHTNING' }], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [fixo], isLoading: false } as never);
    renderDetalhe();
    expect(screen.queryByText('Preço fixo')).toBeNull();
  });

  it('Relâmpago: participando com convite de outro horário aparece em Convidados com o aviso (emenda 2026-11-08 (2))', async () => {
    vi.mocked(usePromocoes).mockReturnValue({ data: [{ ...promo, tipo: 'LIGHTNING' }], isLoading: false } as never);
    const comConvite = { ...item, ml_item_id: 'MLB9', titulo: 'Máscara', status: 'pending', convite_aberto: true } as ItemPromocao;
    const soParticipa = { ...item, ml_item_id: 'MLB8', titulo: 'Shampoo', status: 'pending' } as ItemPromocao;
    vi.mocked(useItensPromocao).mockReturnValue({ data: [comConvite, soParticipa, item], isLoading: false } as never);
    renderDetalhe();
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Convidados' }));
    expect(screen.getAllByText('Máscara').length).toBeGreaterThan(0);
    expect(screen.queryByText('Shampoo')).toBeNull();
    expect(screen.getAllByText('Já participa em outro horário').length).toBeGreaterThan(0);
  });

  it('convite de outro horário marcado em Convidados segue Aderir ao trocar de aba e no Selecionar todos (revisões Gemini e Grok)', async () => {
    const user = userEvent.setup();
    vi.mocked(usePromocoes).mockReturnValue({ data: [{ ...promo, tipo: 'LIGHTNING' }], isLoading: false } as never);
    const comConvite = { ...item, ml_item_id: 'MLB9', titulo: 'Máscara', status: 'pending', convite_aberto: true } as ItemPromocao;
    const outro = { ...item, ml_item_id: 'MLB8', titulo: 'Shampoo', status: 'pending' } as ItemPromocao;
    vi.mocked(useItensPromocao).mockReturnValue({ data: [comConvite, outro], isLoading: false } as never);
    renderDetalhe();
    await user.click(screen.getByRole('tab', { name: 'Convidados' }));
    await user.click(screen.getAllByRole('checkbox', { name: /Selecionar.*MLB9/ })[0]);
    expect(screen.getByRole('button', { name: /Aderir 1/ })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Participando' }));
    expect(screen.queryByRole('button', { name: /Sair 1/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Aderir 1/ })).toBeInTheDocument();
    await user.click(screen.getAllByRole('checkbox', { name: 'Selecionar todos' })[0]);
    expect(screen.getByRole('button', { name: /Aderir 1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sair 1/ })).toBeInTheDocument();
  });

  it('renderiza a tabela com uma linha que tem ml_pct sem erro de TooltipProvider', () => {
    vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [item], isLoading: false } as never);

    renderDetalhe();

    expect(screen.getAllByText('Campanha teste').length).toBeGreaterThan(0);
    // Título aparece na linha da tabela desktop e no cartão da lista mobile (jsdom não aplica a media query, os dois layouts existem no DOM).
    expect(screen.getAllByText('Anúncio teste').length).toBeGreaterThan(0);
    expect(screen.getByText('10%')).toBeTruthy();
  });

  it('lupa na foto (tabela e cartão mobile) abre a foto grande sem abrir o anúncio', async () => {
    const user = userEvent.setup();
    vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
    const comFoto = { ...item, thumbnail: 'https://http2.mlstatic.com/D_9-MLB1_012024-I.jpg' } as ItemPromocao;
    vi.mocked(useItensPromocao).mockReturnValue({ data: [comFoto], isLoading: false } as never);

    renderDetalhe();

    const lupas = screen.getAllByRole('button', { name: 'Ampliar foto de Anúncio teste' });
    expect(lupas).toHaveLength(2);
    // Cartão mobile: a lupa não fica dentro do botão do cartão (botão aninhado).
    const lista = within(screen.getByTestId('lista-mobile'));
    await user.click(lista.getByRole('button', { name: 'Ampliar foto de Anúncio teste' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('img', { name: 'Anúncio teste' }).getAttribute('src')).toContain('-O.jpg');
  });

  it('convidado abaixo de R$ 19 some da aba; sem preço avaliado continua', () => {
    vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
    const abaixo = { ...item, ml_item_id: 'MLB2', titulo: 'Barato demais', preco_avaliado: 16.53 } as ItemPromocao;
    const noPiso = { ...item, ml_item_id: 'MLB3', titulo: 'No piso', preco_avaliado: 19 } as ItemPromocao;
    const semPreco = { ...item, ml_item_id: 'MLB4', titulo: 'Sem preço', preco_avaliado: null } as ItemPromocao;
    vi.mocked(useItensPromocao).mockReturnValue({ data: [abaixo, noPiso, semPreco], isLoading: false } as never);

    renderDetalhe();

    expect(screen.queryByText('Barato demais')).toBeNull();
    expect(screen.getAllByText('No piso').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sem preço').length).toBeGreaterThan(0);
  });

  it('participante abaixo de R$ 19 continua visível para poder sair', async () => {
    vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
    const participa = { ...item, status: 'started', titulo: 'Participa barato', preco_avaliado: 16.53 } as ItemPromocao;
    vi.mocked(useItensPromocao).mockReturnValue({ data: [participa], isLoading: false } as never);

    renderDetalhe();
    await userEvent.setup().click(screen.getByRole('tab', { name: /Participando/ }));

    expect(screen.getAllByText('Participa barato').length).toBeGreaterThan(0);
  });

  it('mostra líquido e markup no cartão mobile e abre o sheet ao clicar', async () => {
    const user = userEvent.setup();
    vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [item], isLoading: false } as never);

    renderDetalhe();

    const lista = within(screen.getByTestId('lista-mobile'));
    expect(lista.getByText('R$ 32,00')).toBeTruthy();
    expect(lista.getByText('+60%')).toBeTruthy();

    await user.click(lista.getByRole('button'));
    expect(within(screen.getByRole('dialog')).getByText('Anúncio teste')).toBeTruthy();
  });

  it('Relâmpago tem checkbox de seleção', () => {
    vi.mocked(usePromocoes).mockReturnValue({ data: [{ ...promo, tipo: 'LIGHTNING' }], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [item], isLoading: false } as never);

    renderDetalhe();

    expect(screen.getAllByLabelText('Selecionar MLB1').length).toBeGreaterThan(0);
  });

  it.each(['SMART_LIGHTNING', 'PRICE_MATCHING'])('%s tem checkbox de seleção e não mostra o aviso de Seller Center', (tipo) => {
    vi.mocked(usePromocoes).mockReturnValue({ data: [{ ...promo, tipo }], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [item], isLoading: false } as never);
    renderDetalhe();
    expect(screen.getAllByLabelText('Selecionar MLB1').length).toBeGreaterThan(0);
    expect(screen.queryByText('Este tipo de campanha ainda não pode ser ativado pelo PubliAI. Use o Seller Center.')).not.toBeInTheDocument();
  });

  it('tipo desconhecido (VOLUME) avisa que só o Seller Center ativa; PRICE_DISCOUNT segue sem seleção', () => {
    vi.mocked(usePromocoes).mockReturnValue({ data: [{ ...promo, tipo: 'VOLUME' }], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [item], isLoading: false } as never);
    renderDetalhe();
    expect(screen.getByText('Este tipo de campanha ainda não pode ser ativado pelo PubliAI. Use o Seller Center.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Selecionar MLB1')).not.toBeInTheDocument();
  });

  it('não mostra seleção quando o tipo da campanha não é operável', () => {
    vi.mocked(usePromocoes).mockReturnValue({ data: [{ ...promo, tipo: 'PRICE_DISCOUNT' }], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [item], isLoading: false } as never);

    renderDetalhe();

    expect(screen.queryByLabelText('Selecionar MLB1')).not.toBeInTheDocument();
  });

  it('seleciona convidado e participando em abas diferentes e abre o preview de Aderir', async () => {
    const user = userEvent.setup();
    const participando = { ...item, ml_item_id: 'MLB2', status: 'started', titulo: 'Anúncio participando' } as ItemPromocao;
    vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [item, participando], isLoading: false } as never);

    renderDetalhe();
    const tabela = within(screen.getByRole('region', { name: 'Tabela de dados' }));

    await user.click(tabela.getByLabelText('Selecionar MLB1'));
    await user.click(screen.getByRole('tab', { name: 'Participando' }));
    await user.click(tabela.getByLabelText('Selecionar MLB2'));

    expect(screen.getByRole('button', { name: 'Aderir 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sair 1' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Aderir 1' }));
    expect(within(screen.getByRole('dialog')).getByText('Aderir à Campanha teste')).toBeTruthy();
  });

  it('achado 2 (revisão): fechar o preview sem executar mantém a seleção', async () => {
    const user = userEvent.setup();
    vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [item], isLoading: false } as never);

    renderDetalhe();
    const tabela = within(screen.getByRole('region', { name: 'Tabela de dados' }));
    await user.click(tabela.getByLabelText('Selecionar MLB1'));
    await user.click(screen.getByRole('button', { name: 'Aderir 1' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aderir 1' })).toBeInTheDocument();
  });

  // Emenda 2026-11-03: alterar o preço de quem já participa (DEAL) a partir da aba Participando.
  it('Participando (DEAL): Alterar preço N abre o painel de alteração', async () => {
    const user = userEvent.setup();
    const participa = { ...item, ml_item_id: 'MLB2', status: 'started', preco_promo: 49.9, preco_avaliado: 49.9, titulo: 'Jaqueta' } as ItemPromocao;
    vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [participa], isLoading: false } as never);
    fns.invoke.mockResolvedValue({ data: { itens: [] }, error: null });
    renderDetalhe();
    await user.click(screen.getByRole('tab', { name: 'Participando' }));
    const tabela = within(screen.getByRole('region', { name: 'Tabela de dados' }));
    await user.click(tabela.getByLabelText('Selecionar MLB2'));
    await user.click(screen.getByRole('button', { name: 'Alterar preço 1' }));
    expect(within(screen.getByRole('dialog')).getByText('Alterar preço em Campanha teste')).toBeTruthy();
    fns.invoke.mockReset();
  });

  // Emenda ADR-0174 (2026-11-03): busca + mesmo desconto/preço para um produto e suas variações.
  describe('busca e simulação', () => {
    const short = { ...item, ml_item_id: 'MLB1', titulo: 'Short Linho Azul' } as ItemPromocao;
    const calca = { ...item, ml_item_id: 'MLB2', titulo: 'Calça Sarja' } as ItemPromocao;
    const corSim = { ...item.projecao[0], liquido: 55.55, semaforo: 'verde' };
    const montar = () => {
      vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
      vi.mocked(useItensPromocao).mockReturnValue({ data: [short, calca], isLoading: false } as never);
      renderDetalhe();
      return within(screen.getByRole('region', { name: 'Tabela de dados' }));
    };

    it('a busca filtra as linhas e o "Selecionar todos" marca só o resultado', async () => {
      const user = userEvent.setup();
      const tabela = montar();
      await user.type(screen.getByLabelText('Buscar anúncios da campanha'), 'short');
      expect(tabela.queryByLabelText('Selecionar MLB2')).toBeNull();
      await user.click(tabela.getByLabelText('Selecionar todos'));
      expect(screen.getByRole('button', { name: 'Aderir 1' })).toBeInTheDocument();
    });

    it('preço digitado em Desconto % avisa na hora e não simula', async () => {
      const user = userEvent.setup();
      const tabela = montar();
      await user.click(tabela.getByLabelText('Selecionar MLB1'));
      await user.click(screen.getByRole('tab', { name: 'Desconto %' }));
      await user.type(screen.getByLabelText('Desconto em %'), '159,90');
      expect(screen.getByText('Desconto vai até 99%. Para digitar o preço, escolha Preço R$.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Simular 1' })).toBeDisabled();
    });

    it('simula o desconto no servidor e mostra o líquido devolvido; Aderir usa o preço simulado', async () => {
      const user = userEvent.setup();
      const invoke = fns.invoke.mockResolvedValue({
        data: { itens: [{ ml_item_id: 'MLB1', status: 'simulado', preco: 90, projecao: [corSim], pior_semaforo: 'verde' }] }, error: null,
      } as never);
      const tabela = montar();
      await user.click(tabela.getByLabelText('Selecionar MLB1'));
      await user.click(screen.getByRole('tab', { name: 'Desconto %' }));
      await user.type(screen.getByLabelText('Desconto em %'), '10');
      await user.click(screen.getByRole('button', { name: 'Simular 1' }));

      await waitFor(() => expect(invoke).toHaveBeenCalledWith('operacoes-massa', {
        body: { etapa: 'simular', promocao_id: 'P1', itens: [{ ml_item_id: 'MLB1', preco: 90 }] },
      }));
      expect(await tabela.findByText('R$ 55,55')).toBeTruthy();
      expect(tabela.getByText('simulado')).toBeTruthy();

      await user.click(screen.getByRole('button', { name: 'Aderir 1' }));
      expect(within(screen.getByRole('dialog')).getByDisplayValue('90,00')).toBeTruthy();
      invoke.mockReset();
    });

    it('achado 4 (Codex): resposta que chega depois de trocar de aba é descartada', async () => {
      const user = userEvent.setup();
      let responder!: (v: unknown) => void;
      const invoke = fns.invoke.mockReturnValue(new Promise((r) => { responder = r; }) as never);
      const tabela = montar();
      await user.click(tabela.getByLabelText('Selecionar MLB1'));
      await user.click(screen.getByRole('tab', { name: 'Desconto %' }));
      await user.type(screen.getByLabelText('Desconto em %'), '10');
      await user.click(screen.getByRole('button', { name: 'Simular 1' }));
      await user.click(screen.getByRole('tab', { name: 'Participando' }));
      await user.click(screen.getByRole('tab', { name: 'Convidados' }));
      responder({ data: { itens: [{ ml_item_id: 'MLB1', status: 'simulado', preco: 90, projecao: [corSim], pior_semaforo: 'verde' }] }, error: null });
      await new Promise((r) => setTimeout(r, 0));
      expect(tabela.queryByText('simulado')).toBeNull();
      invoke.mockReset();
    });
  });

  it('todas as colunas de dados ordenam; "Até quanto descer": valor, "qualquer" pelo mínimo da faixa, sem número no fim', async () => {
    const user = userEvent.setup();
    const cor = item.projecao[0];
    const a = { ...item, ml_item_id: 'MLB1', titulo: 'Bota', ml_pct: null, projecao: [{ ...cor, ate_quanto: 85 }] } as ItemPromocao;
    const b = { ...item, ml_item_id: 'MLB2', titulo: 'Anel', ml_pct: 5, preco_min: 72, projecao: [{ ...cor, ate_quanto: null, ate_quanto_motivo: 'qualquer' }] } as ItemPromocao;
    const c = { ...item, ml_item_id: 'MLB3', titulo: 'Cinto', ml_pct: 2, projecao: [{ ...cor, ate_quanto: null, ate_quanto_motivo: 'nenhum' }] } as ItemPromocao;
    vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
    vi.mocked(useItensPromocao).mockReturnValue({ data: [a, b, c], isLoading: false } as never);
    renderDetalhe();
    const tabela = within(screen.getByRole('region', { name: 'Tabela de dados' }));
    for (const h of ['Semáforo', 'Anúncio', 'Preço na promoção', 'ML banca', 'Líquido', 'Markup', 'Até quanto descer']) {
      expect(tabela.getByRole('columnheader', { name: h })).toHaveAttribute('aria-sort');
    }
    const ordem = () => tabela.getAllByRole('row').slice(1).map((r) => within(r).getByRole('checkbox').getAttribute('aria-label'));
    await user.click(tabela.getByRole('button', { name: 'Anúncio' }));
    expect(ordem()).toEqual(['Selecionar MLB2', 'Selecionar MLB1', 'Selecionar MLB3']);
    await user.click(tabela.getByRole('button', { name: 'ML banca' }));
    expect(ordem()).toEqual(['Selecionar MLB3', 'Selecionar MLB2', 'Selecionar MLB1']);
    await user.click(tabela.getByRole('button', { name: 'Até quanto descer' }));
    expect(ordem()).toEqual(['Selecionar MLB2', 'Selecionar MLB1', 'Selecionar MLB3']);
  });

  // Emenda ADR-0174 2026-12-04: visão Todos (padrão) e selo de preço livre / preço do ML.
  describe('visão Todos', () => {
    const participa = { ...item, ml_item_id: 'MLB2', status: 'started', titulo: 'Jaqueta participando' } as ItemPromocao;

    it('abre em Todos com convidados e participantes, cada linha com o selo; cabeçalho mostra o selo de preço', () => {
      vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
      vi.mocked(useItensPromocao).mockReturnValue({ data: [item, participa], isLoading: false } as never);
      renderDetalhe();
      expect(screen.getByRole('tab', { name: 'Todos', selected: true })).toBeInTheDocument();
      const tabela = within(screen.getByRole('region', { name: 'Tabela de dados' }));
      expect(tabela.getByText('Anúncio teste')).toBeTruthy();
      expect(tabela.getByText('Jaqueta participando')).toBeTruthy();
      expect(tabela.getByText('Convidado')).toBeTruthy();
      expect(tabela.getByText('Participando')).toBeTruthy();
      expect(screen.getByText(/Campanha · Preço livre na adesão/)).toBeInTheDocument();
    });

    it('seleção mista: Aderir 1 e Sair 1 juntos, sem Alterar preço; Simular avisa o participante fora', async () => {
      const user = userEvent.setup();
      vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
      vi.mocked(useItensPromocao).mockReturnValue({ data: [item, participa], isLoading: false } as never);
      renderDetalhe();
      const tabela = within(screen.getByRole('region', { name: 'Tabela de dados' }));
      await user.click(tabela.getByLabelText('Selecionar MLB1'));
      await user.click(tabela.getByLabelText('Selecionar MLB2'));
      expect(screen.getByRole('button', { name: 'Aderir 1' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sair 1' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Alterar preço/ })).toBeNull();
      expect(screen.getByRole('button', { name: 'Simular 1' })).toBeInTheDocument();
      expect(screen.getByText(/1 participante marcado fica fora da simulação/)).toBeInTheDocument();
    });

    it('Relâmpago com convite de outro horário: no Todos marcar = Sair, com o aviso do convite', async () => {
      const user = userEvent.setup();
      vi.mocked(usePromocoes).mockReturnValue({ data: [{ ...promo, tipo: 'LIGHTNING' }], isLoading: false } as never);
      const comConvite = { ...item, ml_item_id: 'MLB9', titulo: 'Máscara', status: 'pending', convite_aberto: true } as ItemPromocao;
      vi.mocked(useItensPromocao).mockReturnValue({ data: [comConvite], isLoading: false } as never);
      renderDetalhe();
      expect(screen.getAllByText('+ convite para outro horário').length).toBeGreaterThan(0);
      await user.click(screen.getAllByRole('checkbox', { name: /Selecionar.*MLB9/ })[0]);
      expect(screen.getByRole('button', { name: 'Sair 1' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Aderir/ })).toBeNull();
    });

    it('sync muda o status do marcado: a marcação cai, a ação nunca troca sozinha', async () => {
      const user = userEvent.setup();
      vi.mocked(usePromocoes).mockReturnValue({ data: [promo], isLoading: false } as never);
      vi.mocked(useItensPromocao).mockReturnValue({ data: [item], isLoading: false } as never);
      renderDetalhe();
      await user.click(within(screen.getByRole('region', { name: 'Tabela de dados' })).getByLabelText('Selecionar MLB1'));
      expect(screen.getByRole('button', { name: 'Aderir 1' })).toBeInTheDocument();
      vi.mocked(useItensPromocao).mockReturnValue({ data: [{ ...item, status: 'pending' }], isLoading: false } as never);
      await user.type(screen.getByLabelText('Buscar anúncios da campanha'), 'a'); // força re-render com o dado novo
      expect(screen.queryByRole('button', { name: /Aderir 1|Sair 1/ })).toBeNull();
    });

    it('campanha sem tipo operável não leva selo de preço', () => {
      vi.mocked(usePromocoes).mockReturnValue({ data: [{ ...promo, tipo: 'PRICE_DISCOUNT' }], isLoading: false } as never);
      vi.mocked(useItensPromocao).mockReturnValue({ data: [item], isLoading: false } as never);
      renderDetalhe();
      expect(screen.queryByText(/Preço do ML|Preço livre/)).toBeNull();
    });
  });
});
