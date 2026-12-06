import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AbasViews } from '../abas-views';
import { CONFIG_PADRAO, type ViewSalva } from '@/lib/publicados-views';

const views: ViewSalva[] = [
  { id: 'v1', nome: 'Encalhados', config: CONFIG_PADRAO, favorita: true },
  { id: 'v2', nome: 'Reposição', config: CONFIG_PADRAO, favorita: false },
];

const props = (extra: Partial<Parameters<typeof AbasViews>[0]> = {}) => ({
  views, ativaId: null, modificada: false, somenteLeitura: false, salvando: false,
  onAbrir: vi.fn(), onSalvar: vi.fn(), onDescartar: vi.fn(), onSalvarComo: vi.fn(async () => {}),
  onRenomear: vi.fn(async () => {}), onDuplicar: vi.fn(), onApagar: vi.fn(), onFavoritar: vi.fn(),
  ...extra,
});

describe('AbasViews', () => {
  it('lista Padrão + views e abre ao clicar', () => {
    const p = props();
    render(<AbasViews {...p} />);
    expect(screen.getByRole('tab', { name: /Padrão/ })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: /Reposição/ }));
    expect(p.onAbrir).toHaveBeenCalledWith('v2');
  });

  it('view modificada mostra Descartar, Salvar e Salvar como nova', () => {
    const p = props({ ativaId: 'v1', modificada: true });
    render(<AbasViews {...p} />);
    expect(screen.getByText('modificada')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(p.onSalvar).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Descartar/ }));
    expect(p.onDescartar).toHaveBeenCalled();
  });

  it('Padrão modificada só oferece Salvar como nova (Padrão é imutável)', () => {
    render(<AbasViews {...props({ modificada: true })} />);
    expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Salvar como nova' })).toBeTruthy();
  });

  it('suporte somente-leitura não grava', () => {
    render(<AbasViews {...props({ ativaId: 'v1', modificada: true, somenteLeitura: true })} />);
    expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Salvar como nova' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Nova view/ })).toBeNull();
  });

  it('Salvar como nova pede nome e mostra o erro em pt-BR', async () => {
    const onSalvarComo = vi.fn(async () => { throw new Error('Já existe uma view com esse nome.'); });
    render(<AbasViews {...props({ modificada: true, onSalvarComo })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar como nova' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Nome da view' }), { target: { value: 'Encalhados' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Salvar' }).at(-1)!);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Já existe uma view com esse nome.'));
    expect(onSalvarComo).toHaveBeenCalledWith('Encalhados');
  });
});
