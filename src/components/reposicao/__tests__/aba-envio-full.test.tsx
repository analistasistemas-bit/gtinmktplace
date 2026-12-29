// ADR-0233: aba "Envio ao Full".
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { FamiliaVisao } from '@/hooks/useReposicao';
import type { PedidoDTO, SituacaoFull } from '../../../../supabase/functions/_shared/reposicao/tipos';

const sit: { data?: Record<string, SituacaoFull>; isLoading: boolean; isError?: boolean; refetch: ReturnType<typeof vi.fn> } = { isLoading: false, refetch: vi.fn() };
vi.mock('@/hooks/useReposicao', async (orig) => ({ ...(await orig<typeof import('@/hooks/useReposicao')>()), useSituacaoFull: () => sit }));
vi.mock('@/hooks/useBuscaMl', () => ({ useBuscaMl: () => ({ data: { REG: { titulo: 'Regata Feminina Poliamida', numeroPor: { R1: '111' } }, CAL: { titulo: 'Calça Jeans', numeroPor: {} } } }) }));
vi.mock('@/hooks/useOrgEfetivaId', () => ({ useOrgEfetivaId: () => 'org' }));
vi.mock('@/hooks/useFotosProduto', () => ({ useFotosProduto: () => ({ data: undefined }) }));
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
const abrir = (rascunhos?: PedidoDTO[]) => render(<QueryClientProvider client={new QueryClient()}><Tela rascunhos={rascunhos} /></QueryClientProvider>);
const linha = (nome: string) => screen.getByText(nome).closest('tr')!;
const enviar = (nome: string) => within(linha(nome)).getAllByRole('cell').at(-1)!.textContent;
const comprar = () => screen.getByRole('switch', { name: 'Mostrar o que falta comprar' });
const botao = (n: string | RegExp) => screen.getByRole('button', { name: n });

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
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
    expect(copiar).toHaveBeenCalledWith('SKU\tProduto\tCor\tTamanho\tQuantidade\nR1\tRegata\tPreto\tP\t5\nR2\tRegata\tPreto\tM\t10');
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
