import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { toast } from 'sonner';
import { PreviewOperacao } from '../preview-operacao';
import { ErroOperacao, useCriarOperacao, usePodeExecutarOperacao, useUnitarioKit } from '@/hooks/useOperacoes';
import type { CorProjetada, ItemPromocao } from '@/lib/promocoes';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
const simularAsync = vi.fn();
vi.mock('@/hooks/useOperacoes', async () => {
  const actual = await vi.importActual<typeof import('@/hooks/useOperacoes')>('@/hooks/useOperacoes');
  return {
    ...actual, useCriarOperacao: vi.fn(), usePodeExecutarOperacao: vi.fn(),
    useSimularPrecos: () => ({ mutateAsync: simularAsync, isPending: false }),
    useUnitarioKit: vi.fn(() => ({ data: null, isLoading: false })),
  };
});

function cor(over: Partial<CorProjetada> = {}): CorProjetada {
  return {
    variation_id: 1, cor: 'Azul', sku: null, custo: 5, piso: 10, origem: 'nacional',
    comissao_pct: 12, comissao_fixa: 0, frete: 0, aliquota_pct: 0,
    liquido: null, ate_quanto: null, ate_quanto_motivo: null, semaforo: 'verde', motivo: null,
    ...over,
  };
}
function item(over: Partial<ItemPromocao> = {}): ItemPromocao {
  return {
    ml_item_id: 'MLB1', status: 'candidate',
    preco_original: 100, preco_promo: 80, preco_min: 7, preco_max: 18.99,
    preco_sugerido: 10, preco_avaliado: 10, ml_pct: null, estoque_min: null,
    titulo: 'Produto', thumbnail: null, permalink: null,
    projecao: [cor()], pior_semaforo: 'verde',
    ...over,
  };
}

const mutateAsync = vi.fn();

beforeEach(() => {
  mutateAsync.mockReset().mockResolvedValue({ operacao_id: 'op1' });
  vi.mocked(useCriarOperacao).mockReturnValue({ mutateAsync, isPending: false } as never);
  vi.mocked(usePodeExecutarOperacao).mockReturnValue(true);
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe('piso do item na linha do Aderir (ADR-0212)', () => {
  const deal = (o: Partial<ItemPromocao> = {}) => item({ ml_item_id: 'D', preco_sugerido: 30, preco_avaliado: 30, preco_min: 10, preco_max: 50, ...o });

  it('modo preco_venda: mostra o maior preço mínimo de venda entre as cores', () => {
    renderPreview({ tipo: 'DEAL', itens: [deal({ projecao: [cor({ piso: 39.97, modo_piso: 'preco_venda' }), cor({ variation_id: 2, piso: 20, modo_piso: 'preco_venda' })] })] });
    expect(screen.getByText('Preço mín. venda').parentElement).toHaveTextContent(/R\$\s*39,97/);
  });

  it('modo liquido: rótulo de mínimo líquido', () => {
    renderPreview({ tipo: 'DEAL', itens: [deal()] });
    expect(screen.getByText('Mín. líquido').parentElement).toHaveTextContent(/R\$\s*10,00/);
  });
});

describe('piso de R$ 19 fora da Relâmpago', () => {
  const enviar = () => screen.getByRole('button', { name: /Enviar para o ML|Confirmar|Executar/ });
  const deal = (o: Partial<ItemPromocao> = {}) => item({ ml_item_id: 'D', preco_sugerido: 30, preco_avaliado: 30, preco_min: 10, preco_max: 50, ...o });

  it('DEAL: 18,99 bloqueia o envio e mostra o mínimo', async () => {
    const user = userEvent.setup();
    renderPreview({ tipo: 'DEAL', itens: [deal()] });
    const input = screen.getByLabelText('Preço de D');
    await user.clear(input);
    await user.type(input, '18,99');
    expect(screen.getByText(/^Abaixo de R\$ 19,00/)).toHaveClass('text-danger');
    expect(enviar()).toBeDisabled();
  });

  it('alterar preço: 18,99 bloqueia o envio', async () => {
    const user = userEvent.setup();
    renderPreview({ tipo: 'DEAL', acao: 'alterar_preco', itens: [deal({ status: 'started' })] });
    const input = screen.getByLabelText('Preço de D');
    await user.clear(input);
    await user.type(input, '18,99');
    expect(enviar()).toBeDisabled();
  });

  it('SMART: oferta abaixo de 19 bloqueia o envio', () => {
    renderPreview({ tipo: 'SMART', itens: [item({ ml_item_id: 'S', preco_promo: 18, preco_sugerido: 18, preco_avaliado: 18 })] });
    expect(enviar()).toBeDisabled();
  });
});

describe('Você recebe por venda ao aderir', () => {
  const tarifado = (o: Partial<ItemPromocao> = {}) => item({
    preco_original: 154.55, preco_sugerido: 134.45, preco_avaliado: 134.45, preco_min: 30.92, preco_max: 149.91,
    listing_type_id: 'gold_special', pior_semaforo: 'amarelo',
    projecao: [cor({ custo: 63.4, comissao_pct: 11.5, frete: 16.95, aliquota_pct: 8, liquido: 91.28, semaforo: 'amarelo' })], ...o,
  });

  it('mostra preço atual, tipo do anúncio e o detalhe da conta', () => {
    renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado()] });
    expect(screen.getByText(/Preço atual/)).toHaveTextContent(/R\$\s154,55/);
    expect(screen.getByText('Clássico')).toBeInTheDocument();
    expect(screen.getByText(/comissão/)).toHaveTextContent(/−R\$\s15,46 \(11,5%\)/);
    expect(screen.getByText(/imposto/)).toHaveTextContent(/−R\$\s10,76 \(8%\)/);
    expect(screen.getByText(/Já desconta o frete grátis/)).toHaveTextContent(/−R\$\s16,95/);
    expect(screen.getByText(/preço na campanha/)).toHaveTextContent(/R\$\s134,45 \(−13%\).*R\$\s63,40/);
    expect(screen.getByText(/margem/)).toHaveTextContent(/R\$\s27,88.*21%.*44%/);
  });

  // Kit da campanha a R$ 134,45 (tarifado()). 6 unidades.
  const unitario = (o: Record<string, unknown>) =>
    vi.mocked(useUnitarioKit).mockReturnValue({ data: { ml_item_id: 'MLB1', base_item_id: 'MLB9', unidades: 6, ...o }, isLoading: false } as never);

  it('kit vinculado: preço de hoje do avulso sem promoção e comparação com N avulsos', () => {
    unitario({ preco_atual: 25, preco_regular: null });
    renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado()] });
    const bloco = screen.getByTestId('unitario-kit');
    expect(bloco).toHaveTextContent(/Produto unitário.*MLB9/);
    expect(bloco).toHaveTextContent(/hoje R\$\s25,00 \(sem promoção\)/);
    expect(bloco).toHaveTextContent(/6 avulsos = R\$\s150,00.*kit R\$\s134,45 = R\$\s22,41\/un.*10% mais barato/);
    expect(screen.getByText(/mais barato/).closest('p')).toHaveClass('text-success');
    expect(vi.mocked(useUnitarioKit)).toHaveBeenCalledWith('MLB1');
    vi.mocked(useUnitarioKit).mockReturnValue({ data: null, isLoading: false } as never);
  });

  it('kit vinculado: avulso em promoção mostra o "de"', () => {
    unitario({ preco_atual: 25, preco_regular: 30 });
    renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado()] });
    expect(screen.getByTestId('unitario-kit')).toHaveTextContent(/hoje R\$\s25,00 em promoção \(de R\$\s30,00\)/);
    vi.mocked(useUnitarioKit).mockReturnValue({ data: null, isLoading: false } as never);
  });

  it('kit vinculado: kit igual ou acima de N avulsos → "não compensa" em vermelho', () => {
    unitario({ preco_atual: 22.41, preco_regular: null }); // 6 × 22,41 = 134,46 > 134,45 → compensa por 1 centavo
    const { unmount } = renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado()] });
    expect(screen.getByTestId('unitario-kit')).not.toHaveTextContent(/não compensa/);
    unmount();
    unitario({ preco_atual: 20, preco_regular: null });
    renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado()] });
    const linha = screen.getByText(/não compensa/);
    expect(linha).toHaveTextContent(/kit não compensa: 6 avulsos saem por R\$\s120,00/);
    expect(linha).toHaveClass('text-destructive');
    vi.mocked(useUnitarioKit).mockReturnValue({ data: null, isLoading: false } as never);
  });

  it('kit vinculado: resposta sem preco_atual (edge antiga) → bloco não aparece', () => {
    unitario({ preco_cheio: 45.9, preco: 39.93 });
    renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado()] });
    expect(screen.queryByTestId('unitario-kit')).toBeNull();
    vi.mocked(useUnitarioKit).mockReturnValue({ data: null, isLoading: false } as never);
  });

  // Kit Virtual a R$ 134,45: 2× A (R$ 30, de R$ 40) + 1× B (R$ 50) = R$ 110 separado.
  const virtual = (pecas: Record<string, unknown>[]) =>
    vi.mocked(useUnitarioKit).mockReturnValue({ data: { ml_item_id: 'MLB1', pecas }, isLoading: false } as never);
  const pA = { item_id: 'MLBA', codigo: '001', quantidade: 2, preco_atual: 30, preco_regular: 40 };
  const pB = { item_id: 'MLBB', codigo: null, quantidade: 1, preco_atual: 50, preco_regular: null };

  it('kit virtual: cada peça com o preço de hoje e a soma separada contra o kit', () => {
    virtual([pA, { ...pB, preco_atual: 80 }]); // 2×30 + 80 = 140 > 134,45
    renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado()] });
    const bloco = screen.getByTestId('unitario-kit');
    expect(bloco).toHaveTextContent(/Comprando separado/);
    expect(bloco).toHaveTextContent(/2× 001.*R\$\s30,00 em promoção \(de R\$\s40,00\)/);
    expect(bloco).toHaveTextContent(/1× MLBB.*R\$\s80,00 \(sem promoção\)/);
    const linha = screen.getByText(/mais barato/).closest('p');
    expect(linha).toHaveTextContent(/separado = R\$\s140,00.*kit R\$\s134,45.*4% mais barato/);
    expect(linha).toHaveClass('text-success');
    expect(bloco).not.toHaveTextContent(/\/un/);
    vi.mocked(useUnitarioKit).mockReturnValue({ data: null, isLoading: false } as never);
  });

  it('kit virtual: kit acima da soma separada → "não compensa" em vermelho', () => {
    virtual([pA, pB]);
    renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado()] });
    const linha = screen.getByText(/não compensa/);
    expect(linha).toHaveTextContent(/kit não compensa: separado sai por R\$\s110,00/);
    expect(linha).toHaveClass('text-destructive');
    vi.mocked(useUnitarioKit).mockReturnValue({ data: null, isLoading: false } as never);
  });

  it('kit virtual: peça sem leitura → "indisponível" e nenhuma soma nem veredito', () => {
    virtual([pA, { ...pB, preco_atual: null }]);
    renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado()] });
    const bloco = screen.getByTestId('unitario-kit');
    expect(bloco).toHaveTextContent(/1× MLBB.*indisponível/);
    expect(bloco).not.toHaveTextContent(/compensa|mais barato|separado =/);
    vi.mocked(useUnitarioKit).mockReturnValue({ data: null, isLoading: false } as never);
  });

  it('anúncio premium mostra Premium', () => {
    renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado({ listing_type_id: 'gold_pro' })] });
    expect(screen.getByText('Premium')).toBeInTheDocument();
    expect(screen.queryByText('Clássico')).toBeNull();
  });

  it('oferta de preço fixo também mostra a conta completa', () => {
    renderPreview({ acao: 'aderir', tipo: 'SMART', itens: [tarifado({ preco_promo: 134.45 })] });
    expect(screen.getByText(/comissão/)).toBeInTheDocument();
  });

  it('com várias cores avisa qual cor a conta considera', () => {
    renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado({ projecao: [
      cor({ variation_id: 1, cor: 'Azul', custo: 60, comissao_pct: 11.5, frete: 16.95, aliquota_pct: 8, liquido: 95, semaforo: 'amarelo' }),
      cor({ variation_id: 2, cor: 'Bege', custo: 63.4, comissao_pct: 11.5, frete: 16.95, aliquota_pct: 8, liquido: 91.28, semaforo: 'amarelo' }),
    ] })] });
    expect(screen.getByText('Conta feita na cor de menor líquido: Bege.')).toBeInTheDocument();
  });

  it('editar o preço recalcula sozinho e a conta volta no preço novo', async () => {
    simularAsync.mockReset().mockResolvedValue([{ ml_item_id: 'MLB1', status: 'ok', preco: 120, pior_semaforo: 'amarelo',
      projecao: [cor({ custo: 63.4, comissao_pct: 11.5, frete: 16.95, aliquota_pct: 8, liquido: 79.65, semaforo: 'amarelo' })] }]);
    renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado()] });
    const campo = screen.getByLabelText('Preço de MLB1');
    await userEvent.clear(campo);
    await userEvent.type(campo, '120,00');
    expect(screen.getByText('Calculando o que você recebe…')).toBeInTheDocument();
    expect(await screen.findByText(/R\$\s79,65/, {}, { timeout: 2000 })).toBeInTheDocument();
    expect(simularAsync).toHaveBeenLastCalledWith({ promocao_id: expect.anything(), itens: [{ ml_item_id: 'MLB1', preco: 120 }] });
  });

  it('falha no cálculo automático avisa na linha, sem ficar calculando para sempre', async () => {
    simularAsync.mockReset().mockRejectedValue(new Error('fora do ar'));
    renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado()] });
    const campo = screen.getByLabelText('Preço de MLB1');
    await userEvent.clear(campo);
    await userEvent.type(campo, '120,00');
    expect(await screen.findByText('Não foi possível calcular agora.', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.queryByText('Calculando o que você recebe…')).toBeNull();
  });

  it('servidor sem conta para o anúncio não deixa a linha calculando para sempre', async () => {
    simularAsync.mockReset().mockResolvedValue([{ ml_item_id: 'MLB1', status: 'ok', preco: 120, pior_semaforo: 'indisponivel',
      projecao: [cor({ liquido: null, semaforo: 'indisponivel', motivo: 'kit_divergente' })] }]);
    renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado()] });
    const campo = screen.getByLabelText('Preço de MLB1');
    await userEvent.clear(campo);
    await userEvent.type(campo, '120,00');
    expect(await screen.findByText('Conta indisponível para este anúncio.', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.queryByText('Calculando o que você recebe…')).toBeNull();
  });

  it('fechar o painel cancela o recálculo pendente', async () => {
    simularAsync.mockReset().mockResolvedValue([]);
    const { unmount } = renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado()] });
    const campo = screen.getByLabelText('Preço de MLB1');
    await userEvent.clear(campo);
    await userEvent.type(campo, '120,00');
    unmount();
    await new Promise((r) => { setTimeout(r, 700); });
    expect(simularAsync).not.toHaveBeenCalled();
  });

  it('Preço R$ vem primeiro e já selecionado', () => {
    renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado()] });
    const abas = screen.getAllByRole('tab');
    expect(abas.map((a) => a.textContent)).toEqual(['Preço R$', 'Desconto %']);
    expect(abas[0]).toHaveAttribute('data-state', 'active');
  });

  it('preço digitado em Desconto % avisa na hora e não aplica', async () => {
    renderPreview({ acao: 'aderir', tipo: 'DEAL', itens: [tarifado()] });
    await userEvent.click(screen.getByRole('tab', { name: 'Desconto %' }));
    await userEvent.type(screen.getByLabelText('Desconto em % para todos'), '159,90');
    expect(screen.getByText('Desconto vai até 99%. Para digitar o preço, escolha Preço R$.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aplicar a todos' })).toBeDisabled();
  });

  it('a campanha seguinte mantém o modo e o valor digitados', async () => {
    const painel = (promocaoId: string, itens: ItemPromocao[]) => (
      <MemoryRouter><PreviewOperacao acao="aderir" tipo="DEAL" promocaoId={promocaoId} promocaoNome={promocaoId} itens={itens} aberto onClose={() => {}} /></MemoryRouter>
    );
    const { rerender } = render(painel('C1', [tarifado()]));
    await userEvent.type(screen.getByLabelText('Preço em reais para todos'), '159,90');
    rerender(painel('C2', [tarifado({ preco_sugerido: 140, preco_avaliado: 140 })]));
    expect(screen.getByLabelText('Preço em reais para todos')).toHaveValue('159,90');
    expect(screen.getByLabelText('Preço de MLB1')).toHaveValue('140,00');
  });

  it('sair não mostra preço atual nem a conta', () => {
    renderPreview({ acao: 'sair', tipo: 'DEAL', itens: [tarifado({ status: 'started' })] });
    expect(screen.queryByText(/Preço atual/)).toBeNull();
    expect(screen.queryByText(/comissão/)).toBeNull();
  });
});

function renderPreview(props: Partial<Parameters<typeof PreviewOperacao>[0]> = {}) {
  return render(
    <MemoryRouter>
      <PreviewOperacao
        acao="aderir" tipo="DEAL" promocaoId="P1" promocaoNome="Campanha X"
        itens={[]} aberto onClose={() => {}}
        {...props}
      />
    </MemoryRouter>,
  );
}

describe('PreviewOperacao', () => {
  it('Selecionar todos marca e desmarca os anúncios não bloqueados (pedido do Diego, 08/11)', async () => {
    const user = userEvent.setup();
    const am = (id: string) => item({ ml_item_id: id, preco_sugerido: 85, preco_avaliado: 85, preco_min: 70, preco_max: 90, pior_semaforo: 'amarelo', projecao: [cor({ semaforo: 'amarelo' })] });
    renderPreview({ tipo: 'DEAL', itens: [am('A'), am('B'), am('C')] });
    const marcados = () => ['A', 'B', 'C'].filter((id) => screen.getByRole('checkbox', { name: `Selecionar ${id}` }).getAttribute('data-state') === 'checked').length;
    await user.click(screen.getByRole('checkbox', { name: 'Selecionar A' }));
    expect(marcados()).toBe(2);
    await user.click(screen.getByRole('checkbox', { name: 'Selecionar todos' }));
    expect(marcados()).toBe(3);
    await user.click(screen.getByRole('checkbox', { name: 'Selecionar todos' }));
    expect(marcados()).toBe(0);
  });

  // Rodada 2 (R3): nada aqui lê o modo da org (este arquivo não mocka usePisoPlanilha nem monta QueryClient): a cor
  // e a pré-marcação vêm só da projeção. Org em 'liquido' com o modo ainda não lido abre igual à main.
  it('org em líquido, modo ainda não lido: o verde abre pré-marcado e com a conta do servidor', () => {
    const verde = item({ ml_item_id: 'V', preco_sugerido: 30, preco_avaliado: 30, preco_min: 10, preco_max: 50,
      projecao: [cor({ liquido: 26.4, semaforo: 'verde' })], pior_semaforo: 'verde' });
    renderPreview({ tipo: 'DEAL', itens: [verde] });
    expect(screen.getByLabelText('Selecionar V')).toBeChecked();
    expect(screen.queryByText('Conta indisponível para este anúncio.')).toBeNull();
  });

  it('DEAL aderir marca só o verde por padrão', () => {
    const verde = item({ ml_item_id: 'V', preco_sugerido: 85, preco_min: 70, preco_max: 90, projecao: [cor({ custo: 5, piso: 10 })] });
    const vermelho = item({ ml_item_id: 'R', preco_sugerido: 5, preco_min: 70, preco_max: 90, projecao: [cor({ custo: 5, piso: 10 })] });
    renderPreview({ itens: [verde, vermelho] });
    expect(screen.getByLabelText('Selecionar V')).toBeChecked();
    expect(screen.getByLabelText('Selecionar R')).not.toBeChecked();
  });

  it('digitar preço fora da faixa desabilita Executar', async () => {
    const user = userEvent.setup();
    const verde = item({ ml_item_id: 'V', preco_sugerido: 20, preco_min: 7, preco_max: 30, projecao: [cor({ custo: 5, piso: 8 })] });
    renderPreview({ itens: [verde] });

    expect(screen.getByRole('button', { name: 'Executar' })).not.toBeDisabled();

    const input = screen.getByLabelText('Preço de V');
    await user.clear(input);
    await user.type(input, '30,50');

    expect(screen.getByRole('button', { name: 'Executar' })).toBeDisabled();
  });

  describe('LIGHTNING', () => {
    const rel = (over: Partial<ItemPromocao> = {}) => item({
      ml_item_id: 'L', preco_sugerido: 30, preco_min: 10, preco_max: 50, estoque_min: 5, projecao: [cor({ custo: 5, piso: 8 })], ...over,
    });

    it('preço editável', () => {
      renderPreview({ tipo: 'LIGHTNING', itens: [rel()] });
      expect(screen.getByLabelText('Preço de L')).toHaveValue('30,00');
    });

    it('18,99 bloqueia envio; o R$ 19 fica como observação no rodapé', async () => {
      const user = userEvent.setup();
      renderPreview({ tipo: 'LIGHTNING', itens: [rel()] });
      expect(screen.getByText(/^Obs\.: a partir de R\$ 19,00/)).toBeInTheDocument();
      expect(screen.queryByText(/^Abaixo de R\$ 19,00/)).not.toBeInTheDocument();
      const input = screen.getByLabelText('Preço de L');
      await user.clear(input);
      await user.type(input, '18,99');
      expect(screen.getByRole('button', { name: 'Executar' })).toBeDisabled();
    });

    it('faixa incompleta bloqueia e avisa', () => {
      renderPreview({ tipo: 'LIGHTNING', itens: [rel({ preco_min: 40, preco_max: null, preco_sugerido: 30 })] });
      expect(screen.getByRole('button', { name: 'Executar' })).toBeDisabled();
      expect(screen.getByText('O ML não informou a faixa de preço deste anúncio')).toBeInTheDocument();
    });

    it('envia o preço editado, não o sugerido', async () => {
      const user = userEvent.setup();
      renderPreview({ tipo: 'LIGHTNING', itens: [rel()] });
      const input = screen.getByLabelText('Preço de L');
      await user.clear(input);
      await user.type(input, '42,50');
      await user.click(screen.getByRole('button', { name: 'Executar' }));
      expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ itens: [{ ml_item_id: 'L', preco: 42.5, confirmado_risco: false }] }));
    });

    it('fora da faixa bloqueia', async () => {
      const user = userEvent.setup();
      renderPreview({ tipo: 'LIGHTNING', itens: [rel()] });
      const input = screen.getByLabelText('Preço de L');
      await user.clear(input);
      await user.type(input, '60');
      expect(screen.getByRole('button', { name: 'Executar' })).toBeDisabled();
    });

    it("mostra 'Reserva 5 un.' e envia o preço", async () => {
      const user = userEvent.setup();
      renderPreview({ tipo: 'LIGHTNING', itens: [rel()] });
      expect(screen.getByText('Reserva 5 un.')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Executar' }));
      expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ itens: [{ ml_item_id: 'L', preco: 30, confirmado_risco: false }] }));
    });
  });

  it('item vermelho marcado exige o checkbox de risco para habilitar Executar', async () => {
    const user = userEvent.setup();
    const vermelho = item({ ml_item_id: 'R', preco_sugerido: 20, preco_min: 1, preco_max: 90, projecao: [cor({ custo: 25, piso: 30 })] });
    renderPreview({ itens: [vermelho] });

    await user.click(screen.getByLabelText('Selecionar R'));
    expect(screen.getByRole('button', { name: 'Executar' })).toBeDisabled();

    await user.click(screen.getByLabelText('Aderir mesmo assim'));
    expect(screen.getByRole('button', { name: 'Executar' })).not.toBeDisabled();
  });

  // Rodada 2 (R2): cor sem PRECO no prejuízo → linha 🔴 (não ⚪): a adesão pede a confirmação de risco do prejuízo.
  it('preço mínimo de venda: cor sem PRECO no prejuízo ao lado de cor verde → não pré-marca e pede o risco "abaixo do custo"', async () => {
    const user = userEvent.setup();
    const misto = item({ ml_item_id: 'R', preco_sugerido: 20, preco_avaliado: 20, preco_min: 1, preco_max: 90, pior_semaforo: 'vermelho', projecao: [
      cor({ modo_piso: 'preco_venda' }),
      cor({ variation_id: 2, cor: 'Rosa', custo: 25, piso: null, semaforo: 'vermelho', motivo: 'sem_preco_minimo', modo_piso: 'preco_venda' }),
    ] });
    renderPreview({ itens: [misto] });
    expect(screen.getByLabelText('Selecionar R')).not.toBeChecked();
    await user.click(screen.getByLabelText('Selecionar R'));
    expect(screen.getByText('1 abaixo do custo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Executar' })).toBeDisabled();
    await user.click(screen.getByLabelText('Aderir mesmo assim'));
    expect(screen.getByRole('button', { name: 'Executar' })).not.toBeDisabled();
  });

  it('não admin não vê o botão Executar', () => {
    vi.mocked(usePodeExecutarOperacao).mockReturnValue(false);
    renderPreview({ itens: [item()] });
    expect(screen.queryByRole('button', { name: 'Executar' })).not.toBeInTheDocument();
    expect(screen.getByText('Só administradores executam operações em massa.')).toBeInTheDocument();
  });

  describe.each(['SMART_LIGHTNING', 'PRICE_MATCHING'] as const)('%s (oferta fixa)', (tipo) => {
    const fixo = (over: Partial<ItemPromocao> = {}) => item({
      ml_item_id: 'F', preco_promo: 64, preco_sugerido: null, preco_min: null, preco_max: null, estoque_min: 5, projecao: [cor({ custo: 5, piso: 8 })], ...over,
    });

    it('preço travado, mas enviado no pedido', async () => {
      const user = userEvent.setup();
      renderPreview({ tipo, itens: [fixo()] });
      expect(screen.queryByLabelText('Preço de F')).not.toBeInTheDocument();
      expect(screen.getByText('R$ 64,00')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Executar' }));
      expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ itens: [{ ml_item_id: 'F', preco: 64, confirmado_risco: false }] }));
    });

    it('18,99 bloqueia aderir com a mensagem do piso', () => {
      renderPreview({ tipo, itens: [fixo({ preco_promo: 18.99 })] });
      expect(screen.getByText(/^Abaixo de R\$ 19,00/)).toHaveClass('text-danger');
      expect(screen.getByRole('button', { name: 'Executar' })).toBeDisabled();
    });

    it('preço nulo bloqueia aderir', () => {
      renderPreview({ tipo, itens: [fixo({ preco_promo: null })] });
      expect(screen.getByRole('button', { name: 'Executar' })).toBeDisabled();
    });

    it('sair com preço < 19 continua livre', () => {
      renderPreview({ tipo, acao: 'sair', itens: [fixo({ status: 'started', preco_promo: 18.99 })] });
      expect(screen.queryByText(/R\$ 19,00/)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Executar' })).not.toBeDisabled();
    });

    it('aviso de entrada imediata só no PRICE_MATCHING', () => {
      renderPreview({ tipo, itens: [fixo()] });
      const aviso = screen.queryByText('Entra no ar assim que você confirmar.');
      if (tipo === 'PRICE_MATCHING') expect(aviso).toBeInTheDocument(); else expect(aviso).not.toBeInTheDocument();
    });

    it('Reserva N un. só no SMART_LIGHTNING', () => {
      renderPreview({ tipo, itens: [fixo()] });
      const reserva = screen.queryByText('Reserva 5 un.');
      if (tipo === 'SMART_LIGHTNING') expect(reserva).toBeInTheDocument(); else expect(reserva).not.toBeInTheDocument();
    });
  });

  it('Executar chama a mutation com {acao, promocao_id, itens}', async () => {
    const user = userEvent.setup();
    const verde = item({ ml_item_id: 'V', preco_sugerido: 20, preco_min: 7, preco_max: 30, projecao: [cor({ custo: 5, piso: 8 })] });
    renderPreview({ itens: [verde], promocaoId: 'P9' });

    await user.click(screen.getByRole('button', { name: 'Executar' }));

    expect(mutateAsync).toHaveBeenCalledWith({
      acao: 'aderir', promocao_id: 'P9', origem_id: null,
      itens: [{ ml_item_id: 'V', preco: 20, confirmado_risco: false }],
    });
    expect(toast.success).toHaveBeenCalledWith('Operação iniciada: 1 anúncios');
  });

  it('achado 2 (revisão): sucesso chama onSucesso (quem limpa a seleção), antes de fechar', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSucesso = vi.fn();
    const verde = item({ ml_item_id: 'V', preco_sugerido: 20, preco_min: 7, preco_max: 30, projecao: [cor({ custo: 5, piso: 8 })] });
    renderPreview({ itens: [verde], onClose, onSucesso });

    await user.click(screen.getByRole('button', { name: 'Executar' }));

    expect(onSucesso).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('achado 2 (revisão): fechar sem executar (X do sheet) não chama onSucesso', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSucesso = vi.fn();
    renderPreview({ itens: [item()], onClose, onSucesso });

    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSucesso).not.toHaveBeenCalled();
  });

  it('naoRevertiveis: linha nasce desmarcada, com o motivo, e o checkbox fica desabilitado (Reverter)', () => {
    const linha = item({ ml_item_id: 'V' });
    renderPreview({ itens: [linha], naoRevertiveis: new Map([['V', 'Não revertível: o anúncio não está mais convidado/participando']]) });

    expect(screen.getByLabelText('Selecionar V')).not.toBeChecked();
    expect(screen.getByLabelText('Selecionar V')).toBeDisabled();
    expect(screen.getByText('Não revertível: o anúncio não está mais convidado/participando')).toBeInTheDocument();
  });

  // Emenda 2026-11-03: alterar o preço de quem já participa (DEAL), em massa.
  describe('alterar_preco', () => {
    const participante = (id: string) => item({
      ml_item_id: id, status: 'started', preco_original: 73.25, preco_promo: 49.9, preco_avaliado: 49.9,
      preco_min: null, preco_max: null, preco_sugerido: null,
      projecao: [cor({ comissao_pct: 14, frete: 8.25, aliquota_pct: 4, custo: 18.5, piso: 28.5, liquido: 32.67 })],
    });

    it('abre com o preço vigente, todos marcados; Aplicar a todos troca o preço e o envio leva alterar_preco', async () => {
      const user = userEvent.setup();
      simularAsync.mockReset().mockImplementation(async ({ itens }) => itens.map((i: { ml_item_id: string; preco: number }) => ({
        ml_item_id: i.ml_item_id, status: 'simulado', preco: i.preco, pior_semaforo: 'verde',
        projecao: [cor({ comissao_pct: 14, frete: 8.25, aliquota_pct: 4, custo: 18.5, piso: 28.5, liquido: 29, semaforo: 'verde' })],
      })));
      renderPreview({ acao: 'alterar_preco', itens: [participante('A'), participante('B')] });
      expect(screen.getByText('Alterar preço em Campanha X')).toBeInTheDocument();
      expect(screen.getByLabelText('Preço de A')).toHaveValue('49,90');
      expect(screen.getByLabelText('Selecionar A')).toBeChecked();
      await user.click(screen.getByRole('tab', { name: 'Desconto %' }));
      await user.type(screen.getByLabelText('Desconto em % para todos'), '40');
      await user.click(screen.getByRole('button', { name: 'Aplicar a todos' }));
      expect(screen.getByLabelText('Preço de A')).toHaveValue('43,95'); // 73,25 × 0,60
      await screen.findAllByText(/R\$ 10,50/); // lucro 29 − 18,50 no preço novo, do servidor
      await user.click(screen.getByRole('button', { name: 'Executar' }));
      expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
        acao: 'alterar_preco', promocao_id: 'P1',
        itens: [expect.objectContaining({ ml_item_id: 'A', preco: 43.95 }), expect.objectContaining({ ml_item_id: 'B', preco: 43.95 })],
      }));
    });

    it('preço igual ou acima do original bloqueia o envio', async () => {
      const user = userEvent.setup();
      simularAsync.mockReset().mockResolvedValue([]);
      renderPreview({ acao: 'alterar_preco', itens: [participante('A')] });
      const campo = screen.getByLabelText('Preço de A');
      await user.clear(campo);
      await user.type(campo, '73,25');
      expect(screen.getByText(/Precisa ser menor que o preço original/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Executar' })).toBeDisabled();
    });

    it('Reverter: abre com o preço anterior e calcula o lucro dele no servidor ao abrir', async () => {
      simularAsync.mockReset().mockResolvedValue([{ ml_item_id: 'A', status: 'simulado', preco: 49.9, pior_semaforo: 'verde',
        projecao: [cor({ comissao_pct: 14, frete: 8.25, aliquota_pct: 4, custo: 18.5, piso: 28.5, liquido: 32.67 })] }]);
      renderPreview({ acao: 'alterar_preco', origemId: 'OP1', itens: [{ ...participante('A'), preco_promo: 43.9, preco_avaliado: 43.9 }], simulados: new Map([['A', 49.9]]) });
      expect(screen.getByText('Reverter preço em Campanha X')).toBeInTheDocument();
      expect(screen.getByLabelText('Preço de A')).toHaveValue('49,90');
      expect(simularAsync).toHaveBeenCalledWith({ promocao_id: 'P1', itens: [{ ml_item_id: 'A', preco: 49.9 }] });
      expect(await screen.findByText(/R\$ 14,17/)).toBeInTheDocument();
    });
  });

  // Pedido do Diego (03/11): mesmo desconto/preço para todas as variações marcadas, com lucro do servidor.
  describe('aplicar a todos', () => {
    const tarifa = { comissao_pct: 14, comissao_fixa: 0, frete: 8.25, aliquota_pct: 4 };
    const variacao = (id: string) => item({
      ml_item_id: id, preco_original: 73.25, preco_min: 14.65, preco_max: 71.05, preco_sugerido: 63.72, preco_avaliado: 63.72,
      projecao: [cor({ ...tarifa, custo: 18.5, piso: 28.5, liquido: 44.3 })],
    });

    it('desconto % vira o preço de cada linha (marcada ou não), e o lucro vem do servidor naquele preço', async () => {
      const user = userEvent.setup();
      simularAsync.mockReset().mockImplementation(async ({ itens }) => itens.map((i: { ml_item_id: string; preco: number }) => ({
        ml_item_id: i.ml_item_id, status: 'simulado', preco: i.preco, pior_semaforo: 'verde',
        projecao: [cor({ ...tarifa, custo: 18.5, piso: 28.5, liquido: 39.92 })],
      })));
      renderPreview({ itens: [variacao('A'), variacao('B')] });
      // abre com o lucro do preço sugerido (projeção do sync = mesmo preço)
      expect(screen.getAllByText(/R\$ 25,80/)).toHaveLength(2); // 44,30 − 18,50

      await user.click(screen.getByRole('tab', { name: 'Desconto %' }));
      await user.type(screen.getByLabelText('Desconto em % para todos'), '20');
      await user.click(screen.getByRole('button', { name: 'Aplicar a todos' }));

      expect(simularAsync).toHaveBeenCalledWith({ promocao_id: 'P1', itens: [{ ml_item_id: 'A', preco: 58.6 }, { ml_item_id: 'B', preco: 58.6 }] });
      expect(screen.getByLabelText('Preço de A')).toHaveValue('58,60');
      expect(screen.getByLabelText('Preço de B')).toHaveValue('58,60');
      expect(await screen.findAllByText(/R\$ 21,42/)).toHaveLength(2); // lucro 39,92 − 18,50
    });

    it('achado Codex: voltar ao preço já calculado restaura o semáforo do servidor (não a estimativa local)', async () => {
      const user = userEvent.setup();
      simularAsync.mockReset().mockImplementation(async ({ itens }) => itens.map((i: { ml_item_id: string; preco: number }) => ({
        ml_item_id: i.ml_item_id, status: 'simulado', preco: i.preco, pior_semaforo: 'vermelho',
        projecao: [cor({ ...tarifa, custo: 18.5, piso: 28.5, liquido: 10, semaforo: 'vermelho' })],
      })));
      renderPreview({ itens: [variacao('A')] });
      await user.click(screen.getByRole('tab', { name: 'Desconto %' }));
      await user.type(screen.getByLabelText('Desconto em % para todos'), '20');
      await user.click(screen.getByRole('button', { name: 'Aplicar a todos' }));
      expect(await screen.findByText('Prejuízo')).toBeInTheDocument();
      const campo = screen.getByLabelText('Preço de A');
      await user.clear(campo);
      await user.type(campo, '60');
      await user.clear(campo);
      await user.type(campo, '58,60');
      expect(screen.getByText('Prejuízo')).toBeInTheDocument();
    });

    it('"Menor preço viável" mostra o valor no botão', () => {
      renderPreview({ itens: [item({ ...variacao('A'), projecao: [cor({ ...tarifa, custo: 18.5, piso: 28.5, liquido: 44.3, ate_quanto: 41.45 })] })] });
      expect(screen.getByRole('button', { name: /Menor preço viável: R\$\s41,45/ })).toBeInTheDocument();
    });

    it('ⓘ da faixa do ML explica a faixa e o menor preço viável', async () => {
      const user = userEvent.setup();
      renderPreview({ itens: [item({ ...variacao('A'), projecao: [cor({ ...tarifa, custo: 18.5, piso: 28.5, liquido: 44.3, ate_quanto: 41.45 })] })] });
      await user.click(screen.getByRole('button', { name: 'Como ler: Faixa de preço do ML' }));
      expect(await screen.findByText(/o ML recusa a adesão/)).toBeInTheDocument();
      expect(screen.getByText(/Menor preço viável/, { selector: 'li' })).toBeInTheDocument();
    });

    it('editar o preço à mão esconde o lucro antigo e oferece recalcular', async () => {
      const user = userEvent.setup();
      renderPreview({ itens: [variacao('A')] });
      const campo = screen.getByLabelText('Preço de A');
      await user.clear(campo);
      await user.type(campo, '60');
      expect(screen.queryByText(/R\$ 25,80/)).toBeNull();
      expect(screen.getByRole('button', { name: 'Recalcular lucro' })).toBeInTheDocument();
    });
  });

  // ADR-0194 D-9: adesão vinda de sugestão leva a marcação; adesão comum não manda o campo.
  it('em sequência de campanhas mostra o passo e, ao executar, segue para a próxima sem sair da tela', async () => {
    const user = userEvent.setup();
    const aoConcluir = vi.fn(); const onClose = vi.fn();
    renderPreview({ tipo: 'SMART', itens: [item()], passo: { atual: 1, total: 2 }, aoConcluir, onClose });
    expect(screen.getByText(/Campanha 1 de 2/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Executar' }));
    expect(aoConcluir).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('repassa a marcação de origem só quando vem de sugestão', async () => {
    const user = userEvent.setup();
    const sugestao = { faixa: 'quase_vendendo' as const, oportunidade: 12.5, chave: 'p:1' };
    const { unmount } = renderPreview({ tipo: 'SMART', itens: [item()], sugestao });
    await user.click(screen.getByRole('button', { name: 'Executar' }));
    expect(mutateAsync).toHaveBeenLastCalledWith(expect.objectContaining({ sugestao }));
    unmount();
    renderPreview({ tipo: 'SMART', itens: [item()] });
    await user.click(screen.getByRole('button', { name: 'Executar' }));
    expect(mutateAsync.mock.calls.at(-1)![0]).not.toHaveProperty('sugestao');
  });

  // ADR-0219 F4 (revisão Codex rodada 3): fechando, as props já podem ser de outro preview — nada é enviado.
  it('painel fechando: Executar desabilitado e nada enviado', async () => {
    const verde = item({ ml_item_id: 'V', preco_sugerido: 85, preco_min: 70, preco_max: 90, projecao: [cor({ custo: 5, piso: 10 })] });
    const props = { acao: 'aderir' as const, tipo: 'DEAL' as const, promocaoId: 'P1', promocaoNome: 'X', itens: [verde], onClose: () => {} };
    const { rerender } = render(<MemoryRouter><PreviewOperacao {...props} aberto /></MemoryRouter>);
    const botao = screen.getByRole('button', { name: 'Executar' });
    rerender(<MemoryRouter><PreviewOperacao {...props} aberto={false} /></MemoryRouter>);
    if (botao.isConnected) { expect(botao).toBeDisabled(); fireEvent.click(botao); }
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it('ADR-0219 F4: validar recusa → toast, fecha e nada enviado', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderPreview({ tipo: 'SMART', itens: [item()], onClose, validar: () => 'A seleção mudou.' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Executar' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Executar' }));
    expect(mutateAsync).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('A seleção mudou.');
    expect(onClose).toHaveBeenCalled();
  });

  it('ADR-0219 F4: recusa por item também avisa por toast (o painel pode ter fechado)', async () => {
    const user = userEvent.setup();
    mutateAsync.mockRejectedValue(new ErroOperacao('recusado', [{ ml_item_id: 'V', motivo: 'Preço fora da faixa' }] as never));
    renderPreview({ tipo: 'SMART', itens: [item({ ml_item_id: 'V' })] });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Executar' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Executar' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('recusado(s): Preço fora da faixa')));
  });

  it('ADR-0219 F4: fora do filtro abre desmarcado e com o selo', () => {
    const verde = item({ ml_item_id: 'V', preco_sugerido: 85, preco_min: 70, preco_max: 90, projecao: [cor({ custo: 5, piso: 10 })] });
    renderPreview({ itens: [verde], foraDoFiltro: new Set(['V']) });
    expect(screen.getByLabelText('Selecionar V')).not.toBeChecked();
    expect(screen.getByText(/Fora do filtro da tela/)).toBeInTheDocument();
  });
});
