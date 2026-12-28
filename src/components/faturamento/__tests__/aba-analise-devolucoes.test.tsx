import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AbaAnaliseDevolucoes } from '@/components/faturamento/devolucoes/aba-analise-devolucoes';
import type { LinhaAnalise } from '@/lib/analise-devolucoes';

const linha = (o: Partial<LinhaAnalise>): LinhaAnalise => ({
  orderId: 10, packId: null, claimId: 1, tipoClaim: 'returns', grupo: 'devolucao', motivo: 'Defeito', data: '2026-11-10T12:00:00Z', valor: 100,
  situacao: 'chegou', diasRetorno: 5, afetaReputacao: false, codigo: 'A1', titulo: 'Tapete', cor: 'Azul', imagemPath: null, unidades: 1, custoNaoRecuperado: 0, fretePerdido: 0, ...o,
});
const linhas = [
  linha({}),
  linha({ orderId: 11, claimId: 2, grupo: 'sem_devolucao', motivo: 'Não serviu', valor: 40, situacao: 'sem_retorno', codigo: 'B2', titulo: 'Cortina', cor: null, custoNaoRecuperado: 15, fretePerdido: 5 }),
  linha({ orderId: null, claimId: 3, valor: null, codigo: null, titulo: null, cor: null, custoNaoRecuperado: null, fretePerdido: null }),
];
const hook = vi.hoisted(() => ({ dados: null as unknown, custosErro: false, isError: false, refetch: vi.fn() }));
vi.mock('@/hooks/useAnaliseDevolucoes', () => ({ useAnaliseDevolucoes: () => ({ ...hook, isFetching: false }) }));
const comLinhas = (ls: LinhaAnalise[]) => ({
  janela: { desde: '2026-11-01T03:00:00Z', ate: '2026-12-01T02:59:59Z' }, linhas: ls, anteriores: [],
  taxa: { taxa: 0.1, devolvidos: 1, base: 10 }, taxaAnterior: { taxa: null, devolvidos: 0, base: 0 },
});
const renderAba = (url = '/faturamento?aba=analise-devolucoes') => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[url]}><AbaAnaliseDevolucoes /></MemoryRouter></QueryClientProvider>,
);
const linhasDaTabela = () => within(screen.getByRole('region', { name: /Pedidos/ })).getAllByRole('row').length - 1;

beforeEach(() => { hook.dados = comLinhas(linhas); hook.isError = false; hook.refetch.mockClear(); });

describe('AbaAnaliseDevolucoes', () => {
  it('soma o período e mostra dado que falta como "Não informado", nunca zero', () => {
    renderAba();
    expect(screen.getAllByText('R$ 140,00').length).toBeGreaterThan(0);
    expect(screen.getByText(/15,00 produto, .*5,00 frete\. 1 pedido com dado faltando/)).toBeInTheDocument();
    expect(screen.getByText('Perda conhecida')).toBeInTheDocument();
    expect(linhasDaTabela()).toBe(3);
    expect(screen.getAllByText('Não informado').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Sem pedido')).toBeInTheDocument();
    expect(screen.getByText('1 pedido sem valor informado')).toBeInTheDocument();
    expect(screen.getByText('1 pedido sem SKU')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Abrir o pedido 10 no Mercado Livre' })).toBeInTheDocument();
  });

  it('clicar no grupo filtra a tabela, mantém o número dos outros grupos e avisa que a taxa não filtra', () => {
    renderAba();
    const grupo = screen.getByRole('button', { name: /^Reembolso sem devolução/ });
    fireEvent.click(grupo);
    expect(linhasDaTabela()).toBe(1);
    expect(screen.getByRole('button', { name: /^Devolução.*2 pedidos/ })).toBeInTheDocument();
    expect(screen.getByText('do período inteiro, sem os filtros')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Reembolso sem devolução/ }));
    expect(linhasDaTabela()).toBe(3);
  });

  it('falha dos custos aparece como falha, com nova tentativa', () => {
    hook.custosErro = true;
    renderAba();
    hook.custosErro = false;
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Tentar de novo' }));
    expect(hook.refetch).toHaveBeenCalled();
  });

  it('sem nenhuma fatura lida, o cartão diz "frete não informado", nunca R$ 0,00 de frete', () => {
    hook.dados = comLinhas([linha({ custoNaoRecuperado: 0, fretePerdido: null })]);
    renderAba();
    expect(screen.getByText(/produto, frete não informado\. 1 pedido com dado faltando/)).toBeInTheDocument();
  });

  it('lê o filtro da URL', () => {
    renderAba('/faturamento?aba=analise-devolucoes&dmotivo=Defeito');
    expect(linhasDaTabela()).toBe(2);
  });

  it('erro oferece tentar de novo; período sem devolução oferece 90 dias', () => {
    hook.dados = null; hook.isError = true;
    const { unmount } = renderAba();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(hook.refetch).toHaveBeenCalled();
    unmount();
    hook.isError = false; hook.dados = comLinhas([]);
    renderAba();
    expect(screen.getByRole('button', { name: 'Ver últimos 90 dias' })).toBeInTheDocument();
    expect(screen.getByText(/Dos pedidos vendidos nele, 1 pedido com devolução em outra data/)).toBeInTheDocument();
  });

  it('releitura que falha mantém os números e avisa que são antigos', () => {
    hook.isError = true;
    renderAba();
    expect(screen.getByRole('alert')).toHaveTextContent('Falha ao atualizar');
    expect(linhasDaTabela()).toBe(3);
  });
});
