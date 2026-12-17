import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProgressoPublicacao } from '../progresso-publicacao';

const fams = (status: string[]) => status.map((s) => ({ status: s }));

describe('ProgressoPublicacao', () => {
  it('mostra quantas foram concluídas, quantas faltam e quantas deram erro', () => {
    render(<ProgressoPublicacao familias={fams(['publicado', 'publicado', 'erro', 'publicando', 'publicando', 'pronto'])} />);
    expect(screen.getByText('3 de 5 concluídas (60%)')).toBeInTheDocument();
    expect(screen.getByText(/2 na fila/)).toBeInTheDocument();
    expect(screen.getByText(/1 com erro/)).toBeInTheDocument();
  });

  it('não aparece quando nenhuma família está sendo enviada', () => {
    const { container } = render(<ProgressoPublicacao familias={fams(['publicado', 'pronto', 'erro'])} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('aparece com o lote em publicando mesmo antes das famílias mudarem', () => {
    render(<ProgressoPublicacao familias={fams(['publicado'])} loteStatus="publicando" />);
    expect(screen.getByText('1 de 1 concluídas (100%)')).toBeInTheDocument();
  });
});
