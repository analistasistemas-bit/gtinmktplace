import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import { SecaoTabela } from '../DetalheVendas';
import type { SecaoVendas } from '@/lib/detalhe-vendas';

const secao = (perda: number): SecaoVendas => ({
  linhas: [], unidades: 0, valor: 0, pctTotal: 0, taxas: { total: 0, comissao: 0, frete: 0, imposto: 0 }, custo: 0, lucro: -perda, perda, markup: null,
});

it('seção sem coluna de lucro mostra o frete de devoluções totais (ADR-0231)', () => {
  render(<MemoryRouter><SecaoTabela titulo="Fora do PubliAI" secao={secao(25)} /></MemoryRouter>);
  expect(screen.getByText('Frete de devoluções totais')).toBeInTheDocument();
  expect(screen.getByText(/−R\$\s25,00/)).toBeInTheDocument();
});

it('sem perda, nada muda', () => {
  render(<MemoryRouter><SecaoTabela titulo="Fora do PubliAI" secao={secao(0)} /></MemoryRouter>);
  expect(screen.queryByText('Frete de devoluções totais')).not.toBeInTheDocument();
});
