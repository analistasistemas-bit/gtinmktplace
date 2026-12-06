import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ExibicaoColunas } from '../exibicao-colunas';
import { EXIBICAO_PADRAO, REGISTRO_PUBLICADOS, type ColunaId, type Exibicao } from '@/lib/publicados-colunas';

const abrir = (onChange = vi.fn(), disponivel: (id: ColunaId) => boolean = () => true, exibicao: Exibicao = EXIBICAO_PADRAO) => {
  render(<ExibicaoColunas registro={REGISTRO_PUBLICADOS} fixasInicio={['Título']} fixasFim={['Ações']}
    exibicao={exibicao} disponivel={disponivel} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: /Exibição/ }));
  return onChange;
};

describe('ExibicaoColunas', () => {
  it('liga uma coluna oculta', () => {
    const onChange = abrir();
    fireEvent.click(screen.getByRole('switch', { name: 'Mostrar coluna Código' }));
    expect(onChange.mock.calls.at(-1)![0].ocultas).not.toContain('codigo');
  });

  it('desliga uma coluna visível', () => {
    const onChange = abrir();
    fireEvent.click(screen.getByRole('switch', { name: 'Mostrar coluna Estoque atual' }));
    expect(onChange.mock.calls.at(-1)![0].ocultas).toContain('estoque');
  });

  it('coluna indisponível não aparece; Título e Ações são fixas', () => {
    abrir(vi.fn(), (id) => id !== 'fiscal');
    expect(screen.queryByRole('switch', { name: 'Mostrar coluna Fiscal' })).toBeNull();
    expect(screen.getByText('Título')).toBeTruthy();
    expect(screen.getByText('Ações')).toBeTruthy();
  });

  it('Restaurar padrão: desabilitado no padrão, volta ao padrão quando mudou', () => {
    abrir();
    expect(screen.getByRole('button', { name: /Restaurar padrão/ })).toBeDisabled();
  });

  it('Restaurar padrão devolve a exibição original', () => {
    const onChange = abrir(vi.fn(), () => true, { ...EXIBICAO_PADRAO, ocultas: [] });
    fireEvent.click(screen.getByRole('button', { name: /Restaurar padrão/ }));
    expect(onChange).toHaveBeenLastCalledWith(EXIBICAO_PADRAO);
  });
});
