import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FiltroFacetado } from '../filtro-facetado';

const opcoes = [{ valor: 'A', rotulo: 'Alfa' }, { valor: 'B', rotulo: 'Beta' }];

// cmdk usa ResizeObserver/scrollIntoView, ausentes no jsdom.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
Element.prototype.scrollIntoView ??= () => {};

describe('FiltroFacetado', () => {
  it('marca várias opções em OU e mostra a contagem', () => {
    const onChange = vi.fn();
    render(<FiltroFacetado titulo="Fornecedor" opcoes={opcoes} filtro={{ valores: ['A'] }}
      contagens={new Map([['A', 3], ['B', 5]])} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fornecedor: Alfa' }));
    expect(screen.getByText('5')).toBeTruthy();
    fireEvent.click(screen.getByText('Beta'));
    expect(onChange).toHaveBeenLastCalledWith({ valores: ['A', 'B'] });
  });

  it('alterna para "não é" mantendo os valores', () => {
    const onChange = vi.fn();
    render(<FiltroFacetado titulo="Fornecedor" opcoes={opcoes} filtro={{ valores: ['A'] }} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fornecedor: Alfa' }));
    fireEvent.click(screen.getByRole('button', { name: 'não é' }));
    expect(onChange).toHaveBeenLastCalledWith({ valores: ['A'], negar: true });
  });

  it('desmarcar o último valor desliga o filtro', () => {
    const onChange = vi.fn();
    render(<FiltroFacetado titulo="Fornecedor" opcoes={opcoes} filtro={{ valores: ['A'] }} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fornecedor: Alfa' }));
    fireEvent.click(screen.getAllByText('Alfa').at(-1)!);
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('"não é" escolhido com a faceta vazia vale para a 1ª seleção', () => {
    const onChange = vi.fn();
    render(<FiltroFacetado titulo="Fornecedor" opcoes={opcoes} filtro={null} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar por fornecedor' }));
    fireEvent.click(screen.getByRole('button', { name: 'não é' }));
    fireEvent.click(screen.getByText('Beta'));
    expect(onChange).toHaveBeenLastCalledWith({ valores: ['B'], negar: true });
  });

  it('atalho sempre aplica "é", mesmo com "não é" ativo', () => {
    const onChange = vi.fn();
    render(<FiltroFacetado titulo="Status" opcoes={opcoes} filtro={{ valores: ['A'], negar: true }}
      atalhos={[{ rotulo: 'Ambos', valores: ['A', 'B'] }]} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Status: não é Alfa' }));
    fireEvent.click(screen.getByText('Ambos'));
    expect(onChange).toHaveBeenLastCalledWith({ valores: ['A', 'B'] });
  });

  it('opção expõe o estado marcado (aria-checked)', () => {
    render(<FiltroFacetado titulo="Fornecedor" opcoes={opcoes} filtro={{ valores: ['A'] }} onChange={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fornecedor: Alfa' }));
    expect(screen.getAllByRole('option').slice(0, 2).map((o) => o.getAttribute('aria-checked'))).toEqual(['true', 'false']);
  });

  it('atalho marca o grupo de uma vez', () => {
    const onChange = vi.fn();
    render(<FiltroFacetado titulo="Status" opcoes={opcoes} filtro={null}
      atalhos={[{ rotulo: 'Ambos', valores: ['A', 'B'] }]} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar por status' }));
    fireEvent.click(screen.getByText('Ambos'));
    expect(onChange).toHaveBeenLastCalledWith({ valores: ['A', 'B'] });
  });
});
