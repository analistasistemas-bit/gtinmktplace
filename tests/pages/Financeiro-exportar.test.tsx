// Exportar do Financeiro travado enquanto o período atual carrega: na virada do dia a chave das vendas é nova e o
// relatório sairia zerado (ADR-0082, emenda 2026-12-06b). O relatório não leva o anterior: ele não trava o botão.
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import Financeiro from '@/pages/Financeiro';

const resumo = {
  bruto: 100, liquido: 90, descontos: 10, estornos: 0, pedidos: 2, unidades: 2, ticket: 50, markup: 0.2, lucro: 1,
  liberado: 0, aLiberar: 0, aSacar: 0, proximaLiberacao: null, comissao: 5, frete: 5, imposto: 0, vendasComCusto: 1,
  totalVendas: 2, margem: 0.1, porItem: {}, vendas: [],
};
const estado = vi.hoisted(() => ({ pendente: null as null | 'atual' | 'anterior', inicioAtual: '' }));
vi.mock('@/hooks/useResumoVendas', () => ({
  useResumoVendas: (j: { desde: string }) => {
    if (!estado.inicioAtual) estado.inicioAtual = j.desde; // a 1ª chamada do render é a do período atual
    const lado = j.desde === estado.inicioAtual ? 'atual' : 'anterior';
    return {
      resumo, isFetching: false, refetch: vi.fn(), erroMensagem: null, dataUpdatedAt: 1, canonicoPronto: true,
      carregado: estado.pendente !== lado,
    };
  },
}));
vi.mock('@/components/financeiro/grafico-evolucao', () => ({ GraficoEvolucao: () => <div /> }));
vi.mock('@/components/canal-tabs', () => ({ CanalTabs: () => <div /> }));
vi.mock('@/hooks/useCanalAtivo', () => ({ useCanalAtivo: () => ['todos', vi.fn()] }));
vi.mock('@/components/export/botao-exportar', () => ({
  BotaoExportar: ({ disabled }: { disabled?: boolean }) => <button type="button" disabled={disabled}>Exportar</button>,
}));

const renderizar = () => render(<MemoryRouter><Financeiro /></MemoryRouter>);

describe('Financeiro — Exportar espera o período atual', () => {
  it('período atual carregando: Exportar travado', () => {
    estado.inicioAtual = '';
    estado.pendente = 'atual';
    renderizar();
    expect(screen.getByRole('button', { name: 'Exportar' })).toBeDisabled();
  });

  it('só o anterior carregando: Exportar liberado (o relatório não usa o anterior)', () => {
    estado.inicioAtual = '';
    estado.pendente = 'anterior';
    renderizar();
    expect(screen.getByRole('button', { name: 'Exportar' })).toBeEnabled();
  });

  it('os dois carregados: Exportar liberado', () => {
    estado.inicioAtual = '';
    estado.pendente = null;
    renderizar();
    expect(screen.getByRole('button', { name: 'Exportar' })).toBeEnabled();
  });
});
