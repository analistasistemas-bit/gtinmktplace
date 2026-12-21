import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PreviewReajuste } from '../preview-reajuste';
import { usePromocoes } from '@/hooks/usePromocoes';
import { ErroOperacao, useConfirmarReajuste, usePodeExecutarOperacao, usePreviewReajuste } from '@/hooks/useOperacoes';
import { calcularAlvo, type Avaliacao, type CorAvaliada, type ItemPreview, type OfertaVigente, type PrecoAvaliado } from '@/lib/reajuste';

vi.mock('@/hooks/usePromocoes', () => ({ usePromocoes: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/useOperacoes', async () => {
  const actual = await vi.importActual<typeof import('@/hooks/useOperacoes')>('@/hooks/useOperacoes');
  return { ...actual, usePreviewReajuste: vi.fn(), useConfirmarReajuste: vi.fn(), usePodeExecutarOperacao: vi.fn() };
});

const ajuste = { tipo: 'pct' as const, sentido: '+' as const, valor: 10 };
function cor(over: Partial<CorAvaliada> = {}): CorAvaliada {
  return {
    variation_id: 'V1', sku: 'SKU1', custo: 5, piso: 6, origem: 'nacional', aliquota_pct: 8, comissao_pct: 12, comissao_fixa: 0,
    frete: 0, liquido: 8, semaforo: 'verde', motivo: null, modo_piso: 'liquido', ...over,
  };
}
function avaliacao(cores: CorAvaliada[]): Avaliacao {
  return {
    cores, pior: cores.some((c) => c.semaforo === 'vermelho') ? 'vermelho' : cores.some((c) => c.semaforo === 'indisponivel') ? 'indisponivel' : cores[0].semaforo,
    tem_vermelho: cores.some((c) => c.semaforo === 'vermelho'), tem_sem_dado: cores.some((c) => c.semaforo === 'indisponivel'),
  };
}
function item(ml: string, over: Partial<ItemPreview> = {}): ItemPreview {
  const preco_anterior = 10;
  const a = over.avaliacao ?? avaliacao([cor()]);
  return {
    ml_item_id: ml, codigo_pai: 'P1', variacao_ids: ['V1'], titulo: `Produto ${ml}`, sku: null,
    preco_anterior, preco: calcularAlvo(preco_anterior, ajuste)!, avaliacao: a, precos_avaliados: null, restaurar: [], variacoes_ml: null,
    situacao: 'elegivel', motivo: null, incluido: !(a.tem_vermelho || a.tem_sem_dado), aviso: null, ofertas: [], passos: [],
    faixas_anteriores: [], faixas_alvo: null, atacado_config: null, ...over,
  };
}
const expira = () => new Date(Date.now() + 30 * 60_000).toISOString();

const previewMut = vi.fn();
const confirmarMut = vi.fn();
beforeEach(() => {
  previewMut.mockReset();
  confirmarMut.mockReset().mockResolvedValue({ operacao_id: 'OP1' });
  vi.mocked(usePreviewReajuste).mockReturnValue({ mutateAsync: previewMut, isPending: false } as never);
  vi.mocked(useConfirmarReajuste).mockReturnValue({ mutateAsync: confirmarMut, isPending: false } as never);
  vi.mocked(usePodeExecutarOperacao).mockReturnValue(true);
  vi.mocked(usePromocoes).mockReturnValue({ data: [
    { promocao_id: 'P-1', nome: '11.11 da Black', tipo: 'DEAL' }, { promocao_id: 'P-2', nome: 'Semana do Consumidor', tipo: 'DEAL' },
  ] } as never);
});

const vermelho = () => item('MLB2', { avaliacao: avaliacao([cor({ semaforo: 'vermelho', liquido: 4 })]) });
const semDado = () => item('MLB3', { avaliacao: avaliacao([cor({ semaforo: 'indisponivel', liquido: null, motivo: 'sem_origem' })]) });

function montar(itens: ItemPreview[], props: Partial<Parameters<typeof PreviewReajuste>[0]> = {}) {
  previewMut.mockResolvedValue({ operacao_id: 'OP1', itens, expira_em: expira() });
  const onCriada = vi.fn();
  render(<PreviewReajuste pedido={{ ml_item_ids: itens.map((i) => i.ml_item_id), ajuste }} onFechar={() => {}} onCriada={onCriada} {...props} />);
  return onCriada;
}
const botao = () => screen.getByRole('button', { name: /^Alterar \d+ anúncio/ });

describe('PreviewReajuste', () => {
  it('mostra o alvo de calcularAlvo, o líquido da pior cor e a fixação (D1)', async () => {
    montar([item('MLB1')]);
    const input = await screen.findByLabelText('Novo preço de MLB1');
    expect(input).toHaveValue(calcularAlvo(10, ajuste)!.toFixed(2).replace('.', ','));
    const recebe = screen.getByRole('group', { name: 'Você recebe em MLB1' });
    expect(recebe).toHaveTextContent(/R\$\s8,00/);
    expect(recebe).toHaveTextContent('markup +60%');
    expect(screen.getByText(/re-ingest deixa de recalcular/)).toBeInTheDocument();
    expect(previewMut).toHaveBeenCalledTimes(1);
    expect(previewMut).toHaveBeenCalledWith({ ml_item_ids: ['MLB1'], ajuste });
  });

  describe('Você recebe', () => {
    const comModalidade = (listing_type_id: string | null | undefined, cores = [cor({ comissao_pct: 14, comissao_fixa: 0.5, aliquota_pct: 8, frete: 1, liquido: 7.08 })]) => {
      const base = { ...avaliacao(cores), listing_type_id };
      return item('MLB1', { avaliacao: avaliacao(cores), precos_avaliados: [{ tipo: 'base', chave: 'base', preco: 11, avaliacao: base }] });
    };

    it.each([['gold_special', 'Clássico'], ['gold_pro', 'Premium']])('%s: valor e descontos na modalidade do anúncio', async (tipo, nome) => {
      montar([comModalidade(tipo)]);
      const bloco = await screen.findByRole('group', { name: 'Você recebe em MLB1' });
      expect(bloco).toHaveTextContent(`Você recebe · ${nome}`);
      expect(bloco).toHaveTextContent(/R\$\s7,08/);
      expect(bloco).toHaveTextContent(/comissão −R\$\s2,04 \(14%\)/); // 14% de 11 + 0,50 fixa
      expect(bloco).toHaveTextContent(/imposto −R\$\s0,88/);
      expect(bloco).toHaveTextContent(/frete −R\$\s1,00/);
      expect(bloco).toHaveTextContent(/lucro R\$\s2,08/);
    });

    it('modalidade não informada: mostra o valor sem inventar o nome', async () => {
      montar([comModalidade(undefined)]);
      const bloco = await screen.findByRole('group', { name: 'Você recebe em MLB1' });
      expect(bloco).not.toHaveTextContent(/Clássico|Premium/);
    });

    it('cores com valores diferentes: avisa que é o da pior cor', async () => {
      montar([comModalidade('gold_special', [cor({ liquido: 8 }), cor({ variation_id: 'V2', liquido: 7 })])]);
      expect(await screen.findByRole('group', { name: 'Você recebe em MLB1' })).toHaveTextContent('pior cor');
    });

    it('mesmo líquido e custos diferentes: mostra a cor de menor lucro', async () => {
      montar([comModalidade('gold_special', [cor({ liquido: 8, custo: 3 }), cor({ variation_id: 'V2', liquido: 8, custo: 6 })])]);
      const bloco = await screen.findByRole('group', { name: 'Você recebe em MLB1' });
      expect(bloco).toHaveTextContent('pior cor');
      expect(bloco).toHaveTextContent(/lucro R\$\s2,00/);
    });

    it('anúncio em promoção: diz que o valor é o do preço sem promoção', async () => {
      const o = { chave: 'k', promocao_id: 'P-1', tipo: 'DEAL', status: 'started', preco: 9, offer_id: null, inicio: null, fim: null } as OfertaVigente;
      montar([{ ...comModalidade('gold_special'), ofertas: [o] }]);
      expect(await screen.findByRole('group', { name: 'Você recebe em MLB1' })).toHaveTextContent('no preço sem promoção');
    });

    it('sem cálculo: mostra o motivo, nunca um valor', async () => {
      montar([semDado()]);
      expect(await screen.findByLabelText('Incluir MLB3')).toBeInTheDocument();
      expect(screen.queryByText(/Você recebe/)).not.toBeInTheDocument();
    });

    it('recalculando: não deixa o valor do preço antigo na tela', async () => {
      const { rerender } = (previewMut.mockResolvedValue({ operacao_id: 'OP1', itens: [comModalidade('gold_special')], expira_em: expira() }),
        render(<PreviewReajuste pedido={{ ml_item_ids: ['MLB1'], ajuste }} onFechar={() => {}} onCriada={() => {}} />));
      await screen.findByRole('group', { name: 'Você recebe em MLB1' });
      vi.mocked(usePreviewReajuste).mockReturnValue({ mutateAsync: previewMut, isPending: true } as never);
      rerender(<PreviewReajuste pedido={{ ml_item_ids: ['MLB1'], ajuste }} onFechar={() => {}} onCriada={() => {}} />);
      const bloco = screen.getByRole('group', { name: 'Você recebe em MLB1' });
      expect(bloco).toHaveTextContent('calculando');
      expect(bloco).not.toHaveTextContent('7,08');
    });
  });

  it('🔴 e ⚪ vêm desmarcados e as confirmações só aparecem com incluídos daquela cor', async () => {
    montar([item('MLB1'), vermelho(), semDado()]);
    expect(await screen.findByLabelText('Incluir MLB2')).not.toBeChecked();
    expect(screen.getByLabelText('Incluir MLB3')).not.toBeChecked();
    expect(screen.getByLabelText('Incluir MLB1')).toBeChecked();
    expect(screen.queryByText(/Assumo o prejuízo/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Assumo os itens ⚪/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Alterar preço de 1 anúncio' })).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Incluir MLB2'));
    expect(screen.getByText(/Assumo o prejuízo nos itens 🔴 incluídos/)).toBeInTheDocument();
    expect(screen.queryByText(/Assumo os itens ⚪/)).not.toBeInTheDocument();
  });

  it('executar exige as duas confirmações e as envia por item', async () => {
    const onCriada = montar([item('MLB1'), vermelho(), semDado()]);
    await userEvent.click(await screen.findByLabelText('Incluir MLB2'));
    await userEvent.click(screen.getByLabelText('Incluir MLB3'));
    expect(botao()).toBeDisabled();
    await userEvent.click(screen.getByLabelText(/Assumo o prejuízo/));
    expect(botao()).toBeDisabled();
    await userEvent.click(screen.getByLabelText(/Assumo os itens ⚪/));
    expect(botao()).toHaveTextContent('Alterar 3 anúncios');
    await userEvent.click(botao());
    expect(confirmarMut).toHaveBeenCalledWith({ operacao_id: 'OP1', confirmacoes: [
      { ml_item_id: 'MLB1', incluir: true, risco: false, sem_dado: false },
      { ml_item_id: 'MLB2', incluir: true, risco: true, sem_dado: false },
      { ml_item_id: 'MLB3', incluir: true, risco: false, sem_dado: true },
    ] });
    expect(onCriada).toHaveBeenCalledWith('OP1');
  });

  it('confirmou → editou preço → novo rascunho e precisa confirmar de novo', async () => {
    montar([item('MLB1'), vermelho()]);
    await userEvent.click(await screen.findByLabelText('Incluir MLB2'));
    await userEvent.click(screen.getByLabelText(/Assumo o prejuízo/));
    expect(botao()).toBeEnabled();

    previewMut.mockResolvedValueOnce({ operacao_id: 'OP2', itens: [item('MLB1', { preco: 12.5 }), vermelho()], expira_em: expira() });
    const input = screen.getByLabelText('Novo preço de MLB1');
    await userEvent.clear(input);
    await userEvent.type(input, '12,50{Enter}');
    await waitFor(() => expect(previewMut).toHaveBeenLastCalledWith({ ml_item_ids: ['MLB1', 'MLB2'], ajuste, precos: { MLB1: 12.5 } }));
    // novo rascunho: o 🔴 volta desmarcado e a confirmação some/zera
    await waitFor(() => expect(screen.getByLabelText('Incluir MLB2')).not.toBeChecked());
    await userEvent.click(screen.getByLabelText('Incluir MLB2'));
    expect(screen.getByLabelText(/Assumo o prejuízo/)).not.toBeChecked();
    expect(botao()).toBeDisabled();
    await userEvent.click(screen.getByLabelText(/Assumo o prejuízo/));
    await userEvent.click(botao());
    expect(confirmarMut).toHaveBeenCalledWith(expect.objectContaining({ operacao_id: 'OP2' }));
  });

  it('editar preço mantém o desmarque manual de item cujo preço não mudou, e zera as confirmações', async () => {
    montar([item('MLB1'), item('MLB4'), vermelho()]);
    await userEvent.click(await screen.findByLabelText('Incluir MLB4'));
    expect(screen.getByLabelText('Incluir MLB4')).not.toBeChecked();
    await userEvent.click(screen.getByLabelText('Incluir MLB2'));
    await userEvent.click(screen.getByLabelText(/Assumo o prejuízo/));

    previewMut.mockResolvedValueOnce({ operacao_id: 'OP2', itens: [item('MLB1', { preco: 12.5 }), item('MLB4'), vermelho()], expira_em: expira() });
    const input = screen.getByLabelText('Novo preço de MLB1');
    await userEvent.clear(input);
    await userEvent.type(input, '12,50{Enter}');
    await waitFor(() => expect(previewMut).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByLabelText('Incluir MLB2')).not.toBeChecked());
    expect(screen.getByLabelText('Incluir MLB4')).not.toBeChecked(); // desmarque manual preservado
    expect(screen.getByLabelText('Incluir MLB1')).toBeChecked();
    expect(screen.queryByText(/Assumo o prejuízo/)).not.toBeInTheDocument();
  });

  it('resposta lenta de uma edição antiga não sobrescreve o rascunho mais novo', async () => {
    montar([item('MLB1')]);
    const input = await screen.findByLabelText('Novo preço de MLB1');
    let soltarLento!: (v: unknown) => void;
    previewMut
      .mockImplementationOnce(() => new Promise((r) => { soltarLento = r; }))
      .mockResolvedValueOnce({ operacao_id: 'OP_NOVO', itens: [item('MLB1', { preco: 13 })], expira_em: expira() });
    vi.mocked(usePreviewReajuste).mockReturnValue({ mutateAsync: previewMut, isPending: false } as never);
    await userEvent.clear(input);
    await userEvent.type(input, '12{Enter}');
    const input2 = screen.getByLabelText('Novo preço de MLB1');
    await userEvent.clear(input2);
    await userEvent.type(input2, '13{Enter}');
    await waitFor(() => expect(screen.getByLabelText('Novo preço de MLB1')).toHaveValue('13,00'));
    soltarLento({ operacao_id: 'OP_VELHO', itens: [item('MLB1', { preco: 12 })], expira_em: expira() });
    await new Promise((r) => setTimeout(r));
    expect(screen.getByLabelText('Novo preço de MLB1')).toHaveValue('13,00');
    await userEvent.click(botao());
    expect(confirmarMut).toHaveBeenCalledWith(expect.objectContaining({ operacao_id: 'OP_NOVO' }));
  });

  it('re-preview falho: botão desabilitado, input volta ao preço do rascunho válido e a edição falha não vaza', async () => {
    montar([item('MLB1'), item('MLB4')]);
    const input = await screen.findByLabelText('Novo preço de MLB1');
    previewMut.mockRejectedValueOnce(new ErroOperacao('Falha de rede'));
    await userEvent.clear(input);
    await userEvent.type(input, '12,50{Enter}');
    expect(await screen.findByText(/o preço voltou ao do preview válido/)).toBeInTheDocument();
    expect(screen.getByLabelText('Novo preço de MLB1')).toHaveValue('11,00');
    expect(botao()).toBeDisabled();
    await userEvent.click(botao());
    expect(confirmarMut).not.toHaveBeenCalled();

    // Outra edição depois da falha: não carrega o 12,50 que nunca virou rascunho.
    previewMut.mockResolvedValueOnce({ operacao_id: 'OP2', itens: [item('MLB1'), item('MLB4', { preco: 15 })], expira_em: expira() });
    const input4 = screen.getByLabelText('Novo preço de MLB4');
    await userEvent.clear(input4);
    await userEvent.type(input4, '15{Enter}');
    await waitFor(() => expect(previewMut).toHaveBeenLastCalledWith({ ml_item_ids: ['MLB1', 'MLB4'], ajuste, precos: { MLB4: 15 } }));
    await waitFor(() => expect(botao()).toBeEnabled());
    expect(screen.queryByText(/o preço voltou ao do preview válido/)).not.toBeInTheDocument();
    await userEvent.click(botao());
    expect(confirmarMut).toHaveBeenCalledWith(expect.objectContaining({ operacao_id: 'OP2' }));
  });

  it('membro comum vê o preview mas não executa', async () => {
    vi.mocked(usePodeExecutarOperacao).mockReturnValue(false);
    montar([item('MLB1')]);
    expect(await screen.findByText('Só administradores executam.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Alterar/ })).not.toBeInTheDocument();
  });

  it('nenhum muda de preço → sem operação, lista sem alteração e fora do lote', async () => {
    previewMut.mockResolvedValue({ operacao_id: null, itens: [
      item('MLB1', { situacao: 'sem_alteracao', preco: 10, incluido: false, avaliacao: null }),
      item('MLB2', { situacao: 'fora', motivo: 'Participa de promoção', incluido: false, avaliacao: null }),
    ] });
    render(<PreviewReajuste pedido={{ ml_item_ids: ['MLB1', 'MLB2'], ajuste }} onFechar={() => {}} onCriada={() => {}} />);
    expect(await screen.findByText('Nenhum anúncio muda de preço.')).toBeInTheDocument();
    expect(screen.getByText(/MLB2\): Participa de promoção/)).toBeInTheDocument();
    expect(screen.getByText(/Sem alteração \(1\)/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Alterar/ })).not.toBeInTheDocument();
  });

  it('recusa do confirmar mostra cada anúncio e o motivo', async () => {
    confirmarMut.mockRejectedValueOnce(new ErroOperacao('Algum destes anúncios já está numa operação em andamento.', [
      { ml_item_id: 'MLB1', motivo: 'Algum destes anúncios já está numa operação em andamento.' },
    ]));
    montar([item('MLB1')]);
    await userEvent.click(await screen.findByRole('button', { name: 'Alterar 1 anúncio' }));
    expect(await screen.findByText(/Produto MLB1 \(MLB1\): Algum destes/)).toBeInTheDocument();
  });

  it('Reverter: pede com origem_id e não deixa editar o preço', async () => {
    previewMut.mockResolvedValue({ operacao_id: 'OP3', itens: [item('MLB1', { preco_anterior: 11, preco: 10 })], expira_em: expira() });
    render(<PreviewReajuste pedido={{ origem_id: 'ORIG' }} onFechar={() => {}} onCriada={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Reverter 1 anúncio' })).toBeEnabled();
    expect(previewMut).toHaveBeenCalledWith({ origem_id: 'ORIG' });
    expect(screen.queryByLabelText('Novo preço de MLB1')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Reverter reajuste de 1 anúncio' })).toBeInTheDocument();
  });
  describe('oferta e atacado (ADR-0196)', () => {
    const oferta = (over: Partial<OfertaVigente> = {}): OfertaVigente => ({
      chave: 'O1', promocao_id: 'P-1', tipo: 'DEAL', status: 'started', preco: 39.9, offer_id: null, inicio: null, fim: null, ...over,
    });
    const faixaAv = (min: number, c: Partial<CorAvaliada> = {}): PrecoAvaliado => ({ tipo: 'faixa', chave: String(min), preco: 1, avaliacao: avaliacao([cor(c)]) });
    const config = [{ min_unidades: 2, desconto_pct: 10 }];
    const comFaixas = (ml: string, over: Partial<ItemPreview> = {}) => item(ml, {
      faixas_anteriores: [{ min_unidades: 2, preco: 146.52 }], faixas_alvo: [{ min_unidades: 2, preco: 138.9 }], atacado_config: config,
      passos: [{ tipo: 'base', anterior: 10, alvo: 11, estado: 'pendente' },
        { tipo: 'faixas', anterior: [{ min_unidades: 2, preco: 146.52 }], alvo: [{ min_unidades: 2, preco: 138.9 }], config, estado: 'pendente' }],
      precos_avaliados: [{ tipo: 'base', chave: 'base', preco: 11, avaliacao: avaliacao([cor()]) }, faixaAv(2, { semaforo: 'amarelo', liquido: 6 })],
      ...over,
    });

    it('lista cada oferta vigente, inclusive 2+, e avisa do preço riscado', async () => {
      montar([item('MLB1', { ofertas: [oferta(), oferta({ chave: 'O3', promocao_id: 'P-2', preco: 37 }), oferta({ chave: 'O2', promocao_id: 'P-9', tipo: 'LIGHTNING', preco: 35 })] })]);
      expect(await screen.findByText(/Em promoção por R\$\s39,90 · 11\.11 da Black/)).toBeInTheDocument();
      expect(screen.getByText(/Em promoção por R\$\s37,00 · Semana do Consumidor/)).toBeInTheDocument();
      expect(screen.getByText(/Em promoção por R\$\s35,00 · Relâmpago/)).toBeInTheDocument();
      expect(screen.getByText('O preço riscado pode não acompanhar o novo preço base')).toBeInTheDocument();
    });

    it('sem oferta não mostra promoção nem aviso do riscado', async () => {
      montar([item('MLB1')]);
      await screen.findByLabelText('Novo preço de MLB1');
      expect(screen.queryByText(/Em promoção/)).not.toBeInTheDocument();
      expect(screen.queryByText(/preço riscado/)).not.toBeInTheDocument();
    });

    it('mostra a faixa antes → depois, com semáforo e "por unidade"', async () => {
      montar([comFaixas('MLB1')]);
      expect(await screen.findByText(/2\+ un\.: R\$\s146,52 → R\$\s138,90/)).toBeInTheDocument();
      expect(screen.getByText(/por unidade/)).toBeInTheDocument();
      expect(screen.getByLabelText('Faixa 2+ un.: Abaixo do piso')).toBeInTheDocument();
    });

    it('só atacado: sem campo de preço', async () => {
      montar([comFaixas('MLB1', { passos: [{ tipo: 'faixas', anterior: [], alvo: [], config, estado: 'pendente' }] })]);
      expect(await screen.findByText('Só atacado')).toBeInTheDocument();
      expect(screen.queryByLabelText('Novo preço de MLB1')).not.toBeInTheDocument();
    });

    it('item com tiers: um editor por família, sugerindo o % da config; sem tiers, sem editor', async () => {
      montar([comFaixas('MLB1'), comFaixas('MLB2'), item('MLB3', { codigo_pai: 'P2' })], { familiaPorPai: { P1: 'FAM1', P2: 'FAM2' } });
      const campo = await screen.findByLabelText('Desconto de 2+ un. da família P1 (%)');
      expect(campo).toHaveValue('10,00');
      expect(screen.getAllByLabelText(/Desconto de 2\+ un\./)).toHaveLength(1);
      expect(screen.getByText('Vale para os 2 anúncios desta família')).toBeInTheDocument();
    });

    it('mudar o % pede novo preview só com a família alterada e zera as confirmações', async () => {
      const risco = () => item('MLB3', { codigo_pai: 'P2', avaliacao: avaliacao([cor({ semaforo: 'vermelho', liquido: 4 })]) });
      montar([comFaixas('MLB1'), comFaixas('MLB2'), risco()], { familiaPorPai: { P1: 'FAM1' } });
      await userEvent.click(await screen.findByLabelText('Incluir MLB3'));
      await userEvent.click(screen.getByLabelText(/Assumo o prejuízo/));
      previewMut.mockResolvedValueOnce({ operacao_id: 'OP2', itens: [comFaixas('MLB1'), comFaixas('MLB2'), risco()], expira_em: expira() });
      const campo = screen.getByLabelText('Desconto de 2+ un. da família P1 (%)');
      await userEvent.clear(campo);
      await userEvent.type(campo, '15{Enter}');
      await waitFor(() => expect(previewMut).toHaveBeenLastCalledWith({
        ml_item_ids: ['MLB1', 'MLB2', 'MLB3'], ajuste, atacado: { FAM1: [{ min_unidades: 2, desconto_pct: 15 }] },
      }));
      await waitFor(() => expect(screen.getByLabelText('Incluir MLB3')).not.toBeChecked());
      expect(screen.queryByText(/Assumo o prejuízo/)).not.toBeInTheDocument();
      await userEvent.click(screen.getByLabelText('Incluir MLB3'));
      expect(screen.getByLabelText(/Assumo o prejuízo/)).not.toBeChecked();
      expect(botao()).toBeDisabled();
    });

    it('anúncio sem todas as faixas: o editor parte da config do produto e manda ela completa', async () => {
      const cheia = [{ min_unidades: 10, desconto_pct: 10 }, { min_unidades: 2, desconto_pct: 5 }];
      montar([item('MLB1', { faixas_anteriores: [{ min_unidades: 2, preco: 95 }], atacado_config: cheia, passos: [{ tipo: 'base', anterior: 100, alvo: 110, estado: 'pendente' }] })],
        { familiaPorPai: { P1: 'FAM1' } });
      const c2 = await screen.findByLabelText('Desconto de 2+ un. da família P1 (%)');
      expect(screen.getByLabelText('Desconto de 10+ un. da família P1 (%)')).toHaveValue('10,00');
      await userEvent.clear(c2);
      await userEvent.type(c2, '6');
      await userEvent.tab();
      await waitFor(() => expect(previewMut).toHaveBeenLastCalledWith(expect.objectContaining({
        atacado: { FAM1: [{ min_unidades: 2, desconto_pct: 6 }, { min_unidades: 10, desconto_pct: 10 }] },
      })));
    });

    it('sem config no produto não há editor: faixa viva não vira %', async () => {
      montar([item('MLB1', { faixas_anteriores: [{ min_unidades: 2, preco: 95 }], atacado_config: null })], { familiaPorPai: { P1: 'FAM1' } });
      await screen.findByLabelText('Novo preço de MLB1');
      expect(screen.queryByText('Desconto de atacado da família')).not.toBeInTheDocument();
    });

    it('10 → 15 → 10: o último pedido não leva atacado', async () => {
      montar([comFaixas('MLB1')], { familiaPorPai: { P1: 'FAM1' } });
      previewMut.mockResolvedValueOnce({ operacao_id: 'OP2', itens: [comFaixas('MLB1')], expira_em: expira() });
      const campo = await screen.findByLabelText('Desconto de 2+ un. da família P1 (%)');
      await userEvent.clear(campo);
      await userEvent.type(campo, '15{Enter}');
      await waitFor(() => expect(previewMut).toHaveBeenCalledTimes(2));
      expect(previewMut).toHaveBeenLastCalledWith({ ml_item_ids: ['MLB1'], ajuste, atacado: { FAM1: [{ min_unidades: 2, desconto_pct: 15 }] } });
      previewMut.mockResolvedValueOnce({ operacao_id: 'OP3', itens: [comFaixas('MLB1')], expira_em: expira() });
      await waitFor(() => expect(screen.getByLabelText('Desconto de 2+ un. da família P1 (%)')).toHaveValue('15,00'));
      const campo2 = screen.getByLabelText('Desconto de 2+ un. da família P1 (%)');
      await userEvent.clear(campo2);
      await userEvent.type(campo2, '10{Enter}');
      await waitFor(() => expect(previewMut).toHaveBeenCalledTimes(3));
      expect(previewMut).toHaveBeenLastCalledWith({ ml_item_ids: ['MLB1'], ajuste });
    });

    it('edição que deixa a família fora mantém o editor para corrigir ou remover', async () => {
      const fora = (ml: string) => item(ml, { situacao: 'fora', incluido: false, avaliacao: null, motivo: 'Atacado da família recusado' });
      montar([comFaixas('MLB1'), comFaixas('MLB2')], { familiaPorPai: { P1: 'FAM1' } });
      previewMut.mockResolvedValueOnce({ operacao_id: 'OP2', itens: [fora('MLB1'), fora('MLB2')] });
      const campo = await screen.findByLabelText('Desconto de 2+ un. da família P1 (%)');
      await userEvent.clear(campo);
      await userEvent.type(campo, '15{Enter}');
      await waitFor(() => expect(screen.getAllByText(/Atacado da família recusado/).length).toBe(2));
      const editor = await screen.findByLabelText('Desconto de 2+ un. da família P1 (%)');
      expect(editor).toHaveValue('15,00');
      previewMut.mockResolvedValueOnce({ operacao_id: 'OP3', itens: [comFaixas('MLB1'), comFaixas('MLB2')], expira_em: expira() });
      await userEvent.clear(editor);
      await userEvent.type(editor, '10{Enter}');
      await waitFor(() => expect(previewMut).toHaveBeenLastCalledWith({ ml_item_ids: ['MLB1', 'MLB2'], ajuste }));
    });

    it('faixas novas criadas pela edição aparecem antes de confirmar, com semáforo', async () => {
      montar([item('MLB1', {
        faixas_anteriores: [{ min_unidades: 2, preco: 100 }], faixas_alvo: [{ min_unidades: 2, preco: 90 }, { min_unidades: 5, preco: 80 }],
        precos_avaliados: [faixaAv(2), faixaAv(5, { semaforo: 'vermelho', liquido: 1 })],
      })]);
      expect(await screen.findByText(/2\+ un\.: R\$\s100,00 → R\$\s90,00/)).toBeInTheDocument();
      expect(screen.getByText(/5\+ un\.: nova faixa → R\$\s80,00/)).toBeInTheDocument();
      expect(screen.getByLabelText('Faixa 5+ un.: Prejuízo')).toBeInTheDocument();
    });

    it('irmão sem faixa viva e com faixas criadas mostra as faixas novas', async () => {
      montar([item('MLB1', { faixas_anteriores: [], faixas_alvo: [{ min_unidades: 2, preco: 90 }], precos_avaliados: [faixaAv(2)] })]);
      expect(await screen.findByText(/2\+ un\.: nova faixa → R\$\s90,00/)).toBeInTheDocument();
    });

    it('% inválido não pede preview', async () => {
      montar([comFaixas('MLB1')], { familiaPorPai: { P1: 'FAM1' } });
      const campo = await screen.findByLabelText('Desconto de 2+ un. da família P1 (%)');
      await userEvent.clear(campo);
      await userEvent.type(campo, '100{Enter}');
      expect(previewMut).toHaveBeenCalledTimes(1);
    });

    it('família fora (trava de oferta) mostra o motivo com o valor da oferta', async () => {
      montar([item('MLB1'), item('MLB2', { situacao: 'fora', incluido: false, avaliacao: null, motivo: 'Preço abaixo da oferta de R$ 39,90' })]);
      expect(await screen.findByText(/MLB2\): Preço abaixo da oferta de R\$ 39,90/)).toBeInTheDocument();
    });

    it('"N cores" conta as cores do base, não cor × preço', async () => {
      const duas = [cor({ variation_id: 'V1', sku: 'A' }), cor({ variation_id: 'V2', sku: 'B' })];
      montar([item('MLB1', {
        avaliacao: avaliacao([...duas, ...duas]),
        precos_avaliados: [{ tipo: 'base', chave: 'base', preco: 11, avaliacao: avaliacao(duas) }, faixaAv(2)],
      })]);
      expect(await screen.findByRole('button', { name: /2 cores/ })).toBeInTheDocument();
    });

    it('definir preço: a descrição não repete "Ajuste"', async () => {
      montar([item('MLB1')], { pedido: { ml_item_ids: ['MLB1'], ajuste: { tipo: 'definir', sentido: '+', valor: 49.9 } } });
      expect(await screen.findByText(/Definir R\$\s49,90/)).toBeInTheDocument();
      expect(screen.queryByText(/Ajuste Definir/)).not.toBeInTheDocument();
    });
  });

  it('só atacado (botão Atacado): sem editor interno, sem aviso de preço fixado, título e botão próprios', async () => {
    const pedido = { familias: [], ml_item_ids: [], ajuste: null, atacado: { F1: [{ min_unidades: 3, desconto_pct: 5 }] } };
    const i = item('MLB1', {
      preco: 10, passos: [{ tipo: 'faixas', anterior: [], alvo: [{ min_unidades: 3, preco: 9.5 }], config: null, estado: 'pendente' }] as never,
      faixas_alvo: [{ min_unidades: 3, preco: 9.5 }], atacado_config: [{ min_unidades: 3, desconto_pct: 5 }],
    });
    previewMut.mockResolvedValue({ operacao_id: 'OP1', itens: [i], expira_em: expira() });
    render(<PreviewReajuste pedido={pedido} familiaPorPai={{ P1: 'F1' }} onFechar={() => {}} onCriada={() => {}} />);
    expect(await screen.findByText('Só atacado: o preço base não muda.')).toBeInTheDocument();
    expect(previewMut).toHaveBeenCalledWith(pedido);
    expect(screen.getByText('Atacado em 1 anúncio')).toBeInTheDocument();
    expect(screen.queryByText(/re-ingest deixa de recalcular/)).toBeNull();
    expect(screen.queryByText('Desconto de atacado da família')).toBeNull();
    expect(screen.getByText(/3\+ un\.: nova faixa → R\$\s9,50/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aplicar em 1 anúncio' })).toBeEnabled();
  });

  describe('par de catálogo (ADR-0196, emenda 2026-11-30)', () => {
    const par = (o: Partial<ItemPreview> = {}) => item('MLBC', { par_de: 'MLB1', restaurar: [], variacao_ids: [], ...o });

    it('linha-par mostra o selo, não tem campo de preço e acompanha o normal na inclusão', async () => {
      const user = userEvent.setup();
      montar([item('MLB1', { par_catalogo: 'MLBC' }), par()]);
      expect(await screen.findByText('Par de catálogo de MLB1')).toBeInTheDocument();
      expect(screen.queryByLabelText('Novo preço de MLBC')).not.toBeInTheDocument();
      const cb = screen.getByLabelText('Incluir MLBC');
      expect(cb).toBeDisabled();
      expect(cb).toBeChecked();
      await user.click(screen.getByLabelText('Incluir MLB1'));
      expect(screen.getByLabelText('Incluir MLBC')).not.toBeChecked();
    });

    it('confirmação envia a linha-par com a inclusão do normal e a própria confirmação de risco', async () => {
      const user = userEvent.setup();
      montar([item('MLB1', { par_catalogo: 'MLBC' }), par()]);
      await user.click(await screen.findByLabelText('Incluir MLB1'));
      await user.click(screen.getByLabelText('Incluir MLB1'));
      await user.click(botao());
      await waitFor(() => expect(confirmarMut).toHaveBeenCalled());
      expect(confirmarMut.mock.calls[0][0].confirmacoes).toEqual([
        { ml_item_id: 'MLB1', incluir: true, risco: false, sem_dado: false },
        { ml_item_id: 'MLBC', incluir: true, risco: false, sem_dado: false },
      ]);
    });

    it('normal já no preço: linha-par com inclusão própria', async () => {
      montar([item('MLB1', { situacao: 'sem_alteracao', par_catalogo: 'MLBC' }), par()]);
      expect(await screen.findByLabelText('Incluir MLBC')).toBeEnabled();
    });
  });
});
