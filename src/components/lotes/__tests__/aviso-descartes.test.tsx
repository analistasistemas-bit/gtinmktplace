import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AvisoDescartes } from '../aviso-descartes';

const anomalias = {
  codigos_duplicados: [],
  filhos_orfaos: ['02818825', '02818833'],
  familias_sem_filho: ['02929457'],
};

describe('AvisoDescartes', () => {
  it('mostra só a contagem até o clique; o clique lista os códigos com o motivo', async () => {
    render(<AvisoDescartes anomalias={anomalias} />);
    expect(screen.getByText(/2 variação\(ões\) órfã\(s\)/)).toBeInTheDocument();
    expect(screen.queryByText('02818825, 02818833')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Ver quais/ }));

    expect(screen.getByText('02818825, 02818833')).toBeInTheDocument();
    expect(screen.getByText('02929457')).toBeInTheDocument();
    expect(screen.getByText(/o PAI informado não é uma linha-pai/)).toBeInTheDocument();
    expect(screen.queryByText('Código duplicado')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ocultar/ })).toHaveAttribute('aria-expanded', 'true');
  });
});
