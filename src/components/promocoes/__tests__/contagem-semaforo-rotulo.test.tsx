import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ContagemSemaforo, rotuloSemaforo } from '../contagem-semaforo';

const contagem = { verde: 35, amarelo: 3, vermelho: 0, indisponivel: 0 } as never;

describe('rótulos do semáforo por modo (ADR-0212)', () => {
  it('liquido (padrão): nomes de sempre', () => {
    expect(rotuloSemaforo('amarelo')).toBe('Abaixo do piso');
    expect(rotuloSemaforo('indisponivel', 'liquido')).toBe('Sem líquido');
  });

  it('preco_venda: abaixo do mínimo e sem dados; verde e vermelho iguais', () => {
    expect(rotuloSemaforo('amarelo', 'preco_venda')).toBe('Abaixo do mínimo');
    expect(rotuloSemaforo('indisponivel', 'preco_venda')).toBe('Sem dados');
    expect(rotuloSemaforo('verde', 'preco_venda')).toBe('Vale a pena');
    expect(rotuloSemaforo('vermelho', 'preco_venda')).toBe('Prejuízo');
  });

  it('chips de filtro usam o rótulo do modo', () => {
    render(<ContagemSemaforo contagem={contagem} modo="preco_venda" onFiltro={() => {}} />);
    expect(screen.getByRole('button', { name: 'Abaixo do mínimo: 3' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sem dados: 0' })).toBeInTheDocument();
  });
});
