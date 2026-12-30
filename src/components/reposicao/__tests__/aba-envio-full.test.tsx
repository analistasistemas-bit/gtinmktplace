// ADR-0233: aba "Envio ao Full".
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { FamiliaVisao } from '@/hooks/useReposicao';
import type { ItemPlano, PlanoFull } from '@/lib/planos-full';
import type { PedidoDTO, SituacaoFull } from '../../../../supabase/functions/_shared/reposicao/tipos';

const sit: { data?: Record<string, SituacaoFull>; isLoading: boolean; isError?: boolean; refetch: ReturnType<typeof vi.fn> } = { isLoading: false, refetch: vi.fn() };
vi.mock('@/hooks/useReposicao', async (orig) => ({ ...(await orig<typeof import('@/hooks/useReposicao')>()), useSituacaoFull: () => sit }));
vi.mock('@/hooks/useBuscaMl', () => ({ useBuscaMl: () => ({ data: { REG: { titulo: 'Regata Feminina Poliamida', numeroPor: { R1: '111' } }, CAL: { titulo: 'Calça Jeans', numeroPor: {} } } }) }));
vi.mock('@/hooks/useOrgEfetivaId', () => ({ useOrgEfetivaId: () => 'org' }));
vi.mock('@/hooks/useFotosProduto', () => ({ useFotosProduto: () => ({ data: undefined }) }));
const planos: { lista?: PlanoFull[]; falhou?: boolean; estoque: Map<string, number>; anuncio: Map<string, string | null>; salvar: ReturnType<typeof vi.fn>; acao: ReturnType<typeof vi.fn> } = { estoque: new Map(), anuncio: new Map(), salvar: vi.fn(), acao: vi.fn() };
vi.mock('@/hooks/usePlanosFull', () => ({ usePlanosFull: () => ({ planos: planos.lista, estoque: planos.estoque, anuncio: planos.anuncio, carregando: false, falhou: planos.falhou ?? !planos.lista, refetch: vi.fn(), pendente: false, salvar: planos.salvar, acao: planos.acao }) }));
import { AbaEnvioFull, type EstadoEnvio } from '../aba-envio-full';

const fam = (codigoPai: string, nome: string, skus: { codigo: string; cor: string; tamanho: string; v: number; casa: number }[]) => ({
  codigoPai, nome, fornecedor: { id: 'f1', nome: 'Forn A' }, naoReporFamiliaId: null, coresMarcadas: [],
  skus: skus.map((s) => ({
    tela: { codigo: s.codigo, codigoPai, cor: s.cor, corHex: null, tamanho: s.tamanho, naoReporId: null },
    sug: { v: s.v, estoqueHoje: s.casa, aCaminho: 0, unidades: 10, poucoHistorico: false },
  })),
}) as unknown as FamiliaVisao;
const familias = [
  fam('REG', 'Regata', [{ codigo: 'R1', cor: 'Preto', tamanho: 'P', v: 1, casa: 200 }, { codigo: 'R2', cor: 'Preto', tamanho: 'M', v: 0.5, casa: 10 }]),
  fam('VES', 'Vestido', [{ codigo: 'V1', cor: 'Rosa', tamanho: 'U', v: 0.5, casa: 40 }]),
  fam('CAL', 'Calça', [{ codigo: 'C1', cor: 'Azul', tamanho: '40', v: 3, casa: 50 }]),
];
const onRascunho = vi.fn();
const copiar = vi.fn();
function Tela({ rascunhos = [] }: { rascunhos?: PedidoDTO[] }) {
  const [e, setE] = useState<EstadoEnvio>({ marcados: [], ajustes: {} });
  return <AbaEnvioFull familias={familias} rascunhos={rascunhos} estado={e} onEstado={setE} onRascunho={onRascunho} pendente={false} />;
}
const cliente = new QueryClient();
const casca = (rascunhos?: PedidoDTO[]) => <QueryClientProvider client={cliente}><Tela rascunhos={rascunhos} /></QueryClientProvider>;
const abrir = (rascunhos?: PedidoDTO[]) => render(casca(rascunhos));
const linha = (nome: string) => screen.getByText(nome).closest('tr')!;
const enviar = (nome: string) => within(linha(nome)).getAllByRole('cell').at(-1)!.textContent;
const comprar = () => screen.getByRole('switch', { name: 'Mostrar o que falta comprar' });
const botao = (n: string | RegExp) => screen.getByRole('button', { name: n });

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  planos.lista = []; planos.falhou = undefined; planos.estoque = new Map([['R1', 100], ['R2', 10]]); planos.anuncio = new Map([['R1', 'MLB111'], ['R2', 'MLB211']]); planos.salvar.mockReset().mockResolvedValue({ id: 'p1', numero: 1 }); planos.acao.mockReset().mockResolvedValue({});
  sit.data = { REG: 'fora', VES: 'fora', CAL: 'full' }; sit.isLoading = false; sit.isError = false; sit.refetch = vi.fn();
  onRascunho.mockReset(); copiar.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: copiar }, configurable: true });
});
afterEach(cleanup);

describe('Envio ao Full', () => {
  it('60 dias já vem escolhido e recomendado; 30 e 90 recalculam', () => {
    abrir();
    expect(botao(/60 dias.*recomendado/)).toHaveAttribute('aria-pressed', 'true');
    expect(enviar('Regata')).toBe('70'); // 60 + 30 presos aos 10 em casa
    fireEvent.click(botao('30 dias'));
    expect(enviar('Regata')).toBe('40');
    fireEvent.click(botao('90 dias'));
    expect(enviar('Regata')).toBe('100');
  });

  it('Personalizado vai até 120; 121 avisa e mantém a conta', () => {
    abrir();
    fireEvent.click(botao('Personalizado'));
    const campo = screen.getByLabelText('Dias personalizados');
    fireEvent.change(campo, { target: { value: '120' } });
    expect(enviar('Regata')).toBe('130');
    fireEvent.change(campo, { target: { value: '121' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Digite de 1 a 120 dias. A conta continua com 120.');
    expect(enviar('Regata')).toBe('130');
    cleanup(); abrir();
    expect(screen.getByLabelText('Dias personalizados')).toHaveValue(120);
  });

  it('produto já no Full: motivo no lugar da quantidade e sem marcar', () => {
    abrir();
    expect(enviar('Calça')).toBe('Já está no Full');
    expect(within(linha('Calça')).queryByRole('checkbox')).toBeNull();
    fireEvent.click(screen.getByLabelText('Marcar todos os produtos da lista'));
    expect(screen.getByText('2 produtos · 100 un.')).toBeInTheDocument();
  });

  it('limite: mostra a sobra e quanto cortar', () => {
    abrir();
    fireEvent.click(screen.getByLabelText('Marcar Regata'));
    const campo = screen.getByLabelText('Limite do envio');
    fireEvent.change(campo, { target: { value: '1000' } });
    expect(screen.getByText('70 de 1.000 un. · sobram 930')).toBeInTheDocument();
    fireEvent.change(campo, { target: { value: '50' } });
    expect(screen.getByText('Passou do limite: corte 20 un.')).toBeInTheDocument();
    expect(botao('Copiar lista')).toBeEnabled();
    // Número inválido não apaga o limite que valia.
    fireEvent.change(campo, { target: { value: '0' } });
    expect(screen.getByText('Digite um número inteiro de unidades. Continua valendo 50.')).toBeInTheDocument();
    fireEvent.change(campo, { target: { value: '' } });
    expect(screen.getByText(/Você pode enviar até/)).toBeInTheDocument();
  });

  it('ajuste na grade respeita a casa, entra na cópia e volta à sugestão', () => {
    abrir();
    fireEvent.click(botao('Regata'));
    fireEvent.change(screen.getByLabelText('Enviar Preto M'), { target: { value: '99' } });
    fireEvent.change(screen.getByLabelText('Enviar Preto P'), { target: { value: '5' } });
    expect(enviar('Regata')).toBe('15');
    fireEvent.click(screen.getByLabelText('Marcar Regata'));
    fireEvent.click(botao('Copiar lista'));
    expect(copiar).toHaveBeenCalledWith('SKU\tProduto\tCor\tTamanho\tNº do anúncio\tQuantidade\nR1\tRegata\tPreto\tP\t111\t5\nR2\tRegata\tPreto\tM\t\t10');
    fireEvent.change(screen.getByLabelText('Enviar Preto P'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Enviar Preto M'), { target: { value: '0' } });
    expect(screen.getByText('0 produtos · 0 un.')).toBeInTheDocument();
    fireEvent.click(botao('Voltar à sugestão'));
    expect(enviar('Regata')).toBe('70');
  });

  it('copia o título do anúncio e o número da variação para buscar no Mercado Livre', () => {
    abrir();
    fireEvent.click(botao('Copiar busca de Regata'));
    expect(copiar).toHaveBeenLastCalledWith('Regata Feminina Poliamida');
    expect(screen.getAllByRole('button', { name: /^Copiar busca de/ })).toHaveLength(1); // Vestido sem anúncio lido; Calça já no Full
    fireEvent.click(botao(/^Regata/));
    fireEvent.click(botao('Copiar o número do anúncio de Preto P'));
    expect(copiar).toHaveBeenLastCalledWith('111');
    expect(screen.queryByRole('button', { name: 'Copiar o número do anúncio de Preto M' })).toBeNull();
  });

  it('clicar no título ordena, clicar de novo inverte; sem sugestão fica no fim', () => {
    abrir();
    const nomes = () => screen.getAllByRole('row').slice(1).map((r) => /Regata|Vestido|Calça/.exec(r.textContent ?? '')?.[0]);
    const titulo = (n: string) => screen.getByRole('columnheader', { name: n });
    expect(nomes()).toEqual(['Calça', 'Regata', 'Vestido']); // giro
    fireEvent.click(botao('Enviar'));
    expect(nomes()).toEqual(['Regata', 'Vestido', 'Calça']);
    expect(titulo('Enviar')).toHaveAttribute('aria-sort', 'descending');
    fireEvent.click(botao('Enviar'));
    expect(nomes()).toEqual(['Vestido', 'Regata', 'Calça']);
    expect(titulo('Enviar')).toHaveAttribute('aria-sort', 'ascending');
    fireEvent.click(botao('Produto'));
    expect(nomes()).toEqual(['Calça', 'Regata', 'Vestido']);
    fireEvent.click(botao('Em casa'));
    expect(nomes()).toEqual(['Regata', 'Calça', 'Vestido']);
    fireEvent.click(botao('Ordenar por giro'));
    expect(nomes()).toEqual(['Calça', 'Regata', 'Vestido']);
  });

  it('começa só com o que enviar; a chave mostra ideal, falta e as cores sem estoque', () => {
    familias.push(fam('ZER', 'Zerado', [{ codigo: 'Z1', cor: 'Azul', tamanho: 'P', v: 1, casa: 0 }]),
      fam('MIS', 'Misto', [{ codigo: 'M1', cor: 'Azul', tamanho: 'P', v: 0.1, casa: 20 }, { codigo: 'M2', cor: 'Azul', tamanho: 'M', v: 0.1, casa: 0 }, { codigo: 'M3', cor: 'Verde', tamanho: 'P', v: 0.1, casa: 0 }]));
    sit.data = { ...sit.data, ZER: 'fora', MIS: 'fora' };
    try {
      abrir();
      expect(screen.queryByText('Falta em casa')).toBeNull();
      expect(screen.queryByText('Ideal no Full')).toBeNull();
      expect(screen.queryByText('Zerado')).toBeNull();
      fireEvent.click(botao('Misto'));
      expect(screen.getByText('sem estoque')).toBeInTheDocument();
      expect(screen.queryByText('Verde')).toBeNull();
      expect(screen.getByText('1 cor sem estoque em casa não aparece.')).toBeInTheDocument();
      fireEvent.click(comprar());
      expect(screen.getByText('Falta em casa')).toBeInTheDocument();
      expect(screen.getByText('Zerado')).toBeInTheDocument();
      expect(screen.getByText('Verde')).toBeInTheDocument();
      expect(screen.getAllByText(/^faltam/).length).toBeGreaterThan(0);
    } finally { familias.splice(-2); }
  });

  it('falta vai ao rascunho; o que já está lá com mais não diminui', () => {
    abrir();
    fireEvent.click(comprar());
    fireEvent.click(botao('Pôr a falta de Regata no rascunho de compra'));
    expect(onRascunho.mock.calls[0][1]).toEqual([{ codigo: 'R2', codigoPai: 'REG', quantidade: 20, sugerida: 20 }]);
    cleanup();
    abrir([{ fornecedor: { id: 'f1', nome: 'Forn A' }, itens: [{ codigo: 'R2', codigoPai: 'REG', quantidade: 25 }] } as unknown as PedidoDTO]);
    fireEvent.click(comprar());
    expect(within(linha('Regata')).getByText('Já no rascunho')).toBeInTheDocument();
  });

  it('nada marcado não copia; erro ao ler o ML não mostra quantidade e oferece nova tentativa', () => {
    abrir();
    expect(botao('Copiar lista')).toBeDisabled();
    cleanup(); sit.data = undefined; abrir();
    expect(screen.queryByText('Regata')).toBeNull();
    fireEvent.click(botao('Tentar de novo'));
    expect(sit.refetch).toHaveBeenCalled();
    // Releitura que falha com dado antigo em cache também não sugere.
    cleanup(); sit.data = { REG: 'fora' }; sit.isError = true; abrir();
    expect(screen.queryByText('Regata')).toBeNull();
  });
});

const item = (codigo: string, extra: Partial<ItemPlano> = {}): ItemPlano => ({
  codigo, codigo_pai: 'REG', produto: 'Regata', cor: 'Preto', tamanho: codigo === 'R1' ? 'P' : 'M', item_externo_id: `MLB${codigo.slice(1)}11`,
  quantidade: 5, separado_em: null, conferido_em: null, ...extra,
});
const plano = (extra: Partial<PlanoFull> = {}): PlanoFull => ({
  id: 'p1', numero: 1, status: 'rascunho', versao: 3, remessa_ml: null, criado_em: '2026-12-29T12:00:00Z', reservado_em: null, itens: [item('R1'), item('R2')], ...extra,
});

describe('planos de envio (ADR-0235)', () => {
  it('salva as quantidades marcadas e limpa a seleção', async () => {
    abrir();
    fireEvent.click(screen.getByLabelText('Marcar Regata'));
    fireEvent.click(botao('Salvar plano'));
    await waitFor(() => expect(planos.salvar).toHaveBeenCalledWith([{ codigo: 'R1', quantidade: 60 }, { codigo: 'R2', quantidade: 10 }], null));
    await waitFor(() => expect(botao('Salvar plano')).toBeDisabled());
  });

  it('produto que já tem plano não é sugerido de novo e abre o plano', () => {
    planos.lista = [plano()]; abrir();
    expect(within(linha('Regata')).queryByRole('checkbox')).toBeNull();
    fireEvent.click(botao('Abrir o plano nº 1, com Regata'));
    expect(screen.getByRole('dialog')).toHaveTextContent('Plano nº 1');
  });

  it('sem conseguir ler os planos, não deixa montar envio', () => {
    planos.lista = undefined; abrir();
    expect(screen.getByText('Não foi possível ver os planos de envio.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar plano' })).toBeNull();
  });

  it('reservar pede confirmação e manda a versão vista', async () => {
    planos.lista = [plano()]; abrir();
    fireEvent.click(botao(/^Plano nº 1/));
    expect(screen.queryByLabelText('Separei Regata Preto · P')).toBeNull();
    fireEvent.click(botao('Reservar'));
    expect(planos.acao).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Reservar' }));
    await waitFor(() => expect(planos.acao).toHaveBeenCalledWith('p1', 'reservar', { versao: 3 }));
  });

  it('item vendido depois do plano: alerta, não reserva e não marca', () => {
    planos.lista = [plano({ itens: [item('R1'), item('R2', { quantidade: 11 })] })]; abrir();
    expect(botao(/^Plano nº 1/)).toHaveTextContent('falta em 1 item');
    fireEvent.click(botao(/^Plano nº 1/));
    expect(screen.getByText('Só 10 em casa')).toBeInTheDocument();
    expect(botao('Reservar')).toBeDisabled();
    cleanup();
    planos.lista = [plano({ status: 'reservado', itens: [item('R1'), item('R2', { quantidade: 11 })] })]; abrir();
    fireEvent.click(botao(/^Plano nº 1/));
    expect(screen.getByLabelText('Separei Regata Preto · M')).toBeDisabled();
    expect(screen.getByLabelText('Separei Regata Preto · P')).toBeEnabled();
  });

  it('confere só depois de separado e com o número do envio; sem conferir não despacha', () => {
    const itens = [item('R1', { separado_em: 'x' }), item('R2')];
    planos.lista = [plano({ status: 'reservado', itens })]; abrir();
    fireEvent.click(botao(/^Plano nº 1/));
    expect(screen.queryByRole('button', { name: 'Despachar' })).toBeNull();
    expect(screen.getByLabelText('Confere Regata Preto · P')).toBeDisabled();
    cleanup();
    planos.lista = [plano({ status: 'reservado', itens, remessa_ml: '99' })]; abrir();
    fireEvent.click(botao(/^Plano nº 1/));
    expect(screen.getByLabelText('Confere Regata Preto · M')).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Confere Regata Preto · P'));
    expect(planos.acao).toHaveBeenCalledWith('p1', 'conferir', { itens: [{ codigo: 'R1', quantidade: 5, anuncio: 'MLB111' }], valor: true, remessa: '99' });
  });

  it('ADR-0236: despacha só conferido, com confirmação e o que estava na tela', async () => {
    const itens = [item('R1', { separado_em: 'x', conferido_em: 'x' })];
    planos.lista = [plano({ status: 'reservado', remessa_ml: '99', itens })]; abrir();
    fireEvent.click(botao(/^Plano nº 1/));
    fireEvent.click(botao('Despachar'));
    expect(planos.acao).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toHaveTextContent('envio 99 estão fora da venda. Só entregue ao caminhão depois');
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Despachar' }));
    await waitFor(() => expect(planos.acao).toHaveBeenCalledWith('p1', 'despachar', { status: 'reservado', versao: 3, remessa: '99' }));
    cleanup(); planos.estoque = new Map([['R1', 4], ['R2', 10]]); abrir();
    fireEvent.click(botao(/^Plano nº 1/));
    expect(botao('Despachar')).toBeDisabled();
  });

  it('ADR-0236: plano despachado não muda; só dá para desfazer o despacho', async () => {
    planos.lista = [plano({ status: 'despachado', remessa_ml: '99', itens: [item('R1', { separado_em: 'x', conferido_em: 'x' })] })]; abrir();
    fireEvent.click(botao(/^Plano nº 1/));
    expect(screen.getByLabelText('Quantidade de Regata Preto · P')).toBeDisabled();
    expect(screen.getByLabelText('Separei Regata Preto · P')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Cancelar plano' })).toBeNull();
    expect(screen.queryByLabelText('Número do envio no Mercado Livre')).toBeNull();
    fireEvent.click(botao('Desfazer despacho'));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Desfazer despacho' }));
    await waitFor(() => expect(planos.acao).toHaveBeenCalledWith('p1', 'desfazer_despacho', { status: 'despachado', versao: 3, remessa: '99' }));
  });

  it('mudar a quantidade manda o valor que estava na tela', () => {
    planos.lista = [plano()]; abrir();
    fireEvent.click(botao(/^Plano nº 1/));
    const campo = screen.getByLabelText('Quantidade de Regata Preto · P');
    fireEvent.change(campo, { target: { value: '3' } }); fireEvent.blur(campo);
    expect(planos.acao).toHaveBeenCalledWith('p1', 'quantidade', { codigo: 'R1', para: 3, status: 'rascunho', versao: 3, remessa: null });
  });

  it('produto que mudou no Mercado Livre depois do plano aparece em alerta', () => {
    sit.data = { ...sit.data, REG: 'full' }; planos.lista = [plano()]; abrir();
    fireEvent.click(botao(/^Plano nº 1/));
    expect(screen.getByText(/Mudou no Mercado Livre depois do plano/)).toHaveTextContent('Regata');
  });

  it('venda no meio, com a tela aberta, vira alerta', () => {
    planos.lista = [plano({ status: 'reservado' })]; const { rerender } = abrir();
    expect(botao(/^Plano nº 1/)).not.toHaveTextContent('falta');
    planos.estoque = new Map([['R1', 4], ['R2', 10]]); rerender(casca());
    expect(botao(/^Plano nº 1/)).toHaveTextContent('falta em 1 item');
  });

  it('confirmação vale para o plano visto ao abrir, mesmo que a tela atualize', () => {
    planos.lista = [plano()]; const { rerender } = abrir();
    fireEvent.click(botao(/^Plano nº 1/)); fireEvent.click(botao('Cancelar plano'));
    planos.lista = [plano({ status: 'reservado', versao: 9 })]; rerender(casca());
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancelar plano' }));
    expect(planos.acao).toHaveBeenCalledWith('p1', 'cancelar', { status: 'rascunho', versao: 3, remessa: null });
  });

  it('outra pessoa muda a quantidade durante a edição: manda o plano de quando começou', () => {
    planos.lista = [plano()]; const { rerender } = abrir();
    fireEvent.click(botao(/^Plano nº 1/));
    fireEvent.change(screen.getByLabelText('Quantidade de Regata Preto · P'), { target: { value: '4' } });
    planos.lista = [plano({ versao: 4, itens: [item('R1', { quantidade: 3 }), item('R2')] })]; rerender(casca());
    fireEvent.blur(screen.getByLabelText('Quantidade de Regata Preto · P'));
    expect(planos.acao).toHaveBeenCalledWith('p1', 'quantidade', { codigo: 'R1', para: 4, status: 'rascunho', versao: 3, remessa: null });
  });

  it('releitura que falha avisa e trava o salvar', () => {
    planos.falhou = true; abrir();
    fireEvent.click(screen.getByLabelText('Marcar Regata'));
    expect(screen.getByText(/pode estar velho/)).toBeInTheDocument();
    expect(botao('Salvar plano')).toBeDisabled();
  });

  it('número do envio digitado e não salvo trava o Confere', () => {
    planos.lista = [plano({ status: 'reservado', remessa_ml: '123', itens: [item('R1', { separado_em: 'x' })] })]; abrir();
    fireEvent.click(botao(/^Plano nº 1/));
    expect(screen.getByLabelText('Confere Regata Preto · P')).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Número do envio no Mercado Livre'), { target: { value: '124' } });
    expect(screen.getByLabelText('Confere Regata Preto · P')).toBeDisabled();
    expect(screen.getByLabelText('Confere tudo de Regata')).toBeDisabled();
  });

  it('anúncio que mudou de número: não reserva e oferece atualizar', () => {
    planos.anuncio = new Map([['R1', 'MLB999'], ['R2', 'MLB211']]); planos.lista = [plano()]; abrir();
    fireEvent.click(botao(/^Plano nº 1/));
    expect(botao('Reservar')).toBeDisabled();
    fireEvent.click(botao('Atualizar números'));
    expect(planos.acao).toHaveBeenCalledWith('p1', 'anuncios', { versao: 3 });
  });

  it('tirar item de plano reservado pede confirmação de que as peças voltaram', () => {
    planos.lista = [plano({ status: 'reservado', remessa_ml: '99' })]; abrir();
    fireEvent.click(botao(/^Plano nº 1/));
    const campo = screen.getByLabelText('Quantidade de Regata Preto · P');
    fireEvent.change(campo, { target: { value: '0' } }); fireEvent.blur(campo);
    expect(planos.acao).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Tire também do envio no painel');
    fireEvent.click(botao('Tirar do plano'));
    expect(planos.acao).toHaveBeenCalledWith('p1', 'quantidade', { codigo: 'R1', para: 0, status: 'reservado', versao: 3, remessa: '99' });
  });

  it('leitura que falha com a confirmação aberta trava o botão dela', () => {
    planos.lista = [plano()]; const { rerender } = abrir();
    fireEvent.click(botao(/^Plano nº 1/)); fireEvent.click(botao('Reservar'));
    planos.falhou = true; rerender(casca());
    expect(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Reservar' })).toBeDisabled();
  });

  it('cor ou tamanho que ficou de fora volta pelo próprio plano', async () => {
    planos.lista = [plano({ itens: [item('R1')] })]; abrir();
    fireEvent.click(botao(/^Plano nº 1/));
    const campo = screen.getByLabelText('Quantidade de Regata Preto · M');
    fireEvent.change(campo, { target: { value: '2' } }); fireEvent.blur(campo);
    await waitFor(() => expect(planos.salvar).toHaveBeenCalledWith([{ codigo: 'R2', quantidade: 2 }], 'p1'));
  });
});
