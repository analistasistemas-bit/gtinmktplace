import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CampoCorrecaoIA, GeradaComCorrecao } from '../campo-correcao-ia';

describe('CampoCorrecaoIA', () => {
  it('mostra rótulo, placeholder e contador N/300', () => {
    render(<CampoCorrecaoIA valor="abc" onChange={vi.fn()} />);
    expect(screen.getByLabelText('O que corrigir? (opcional)')).toHaveValue('abc');
    expect(screen.getByPlaceholderText('Ex.: a tampa é branca; faltou uma unidade.')).toBeInTheDocument();
    expect(screen.getByText('3/300')).toBeInTheDocument();
  });

  it('liga o contador ao campo por aria-describedby', () => {
    render(<CampoCorrecaoIA valor="abc" onChange={vi.fn()} />);
    expect(screen.getByLabelText('O que corrigir? (opcional)')).toHaveAccessibleDescription('3/300');
  });

  it('corta em 300 caracteres', () => {
    const onChange = vi.fn();
    render(<CampoCorrecaoIA valor="" onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('O que corrigir? (opcional)'), { target: { value: 'x'.repeat(400) } });
    expect(onChange).toHaveBeenCalledWith('x'.repeat(300));
  });
});

describe('GeradaComCorrecao', () => {
  it('não renderiza nada quando vazio', () => {
    const { container } = render(<><GeradaComCorrecao correcao={null} /><GeradaComCorrecao correcao="" /></>);
    expect(container).toBeEmptyDOMElement();
  });
  it('mostra o texto aplicado', () => {
    render(<GeradaComCorrecao correcao="tampa branca" />);
    expect(screen.getByText('Gerada com a correção: tampa branca')).toBeInTheDocument();
  });
});
