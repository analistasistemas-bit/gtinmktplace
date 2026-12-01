import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { PopoverKitVirtual, type LinhaPopoverKit } from '../popover-kit-virtual';

afterEach(cleanup);

const linhas: LinhaPopoverKit[] = [
  { chave: '1', quantidade: 2, titulo: 'Kit 3 máscaras', detalhe: ['MLB111', 'Clássico', 'R$ 43,54', '12 em estoque'], linkMl: 'https://ml/111', mlItemIdDestino: 'MLB111' },
  { chave: '2', titulo: 'Kit Tanox', detalhe: ['MLB222'], status: <span>Pausado</span>, linkMl: null, mlItemIdDestino: 'MLB222' },
  { chave: '3', titulo: 'Código EXT01', detalhe: ['MLB333', 'sem anúncio no PubliAI'], linkMl: 'https://ml/333', semAnuncio: true },
];

function montar(onVerNaLista = vi.fn(), onLinha = vi.fn()) {
  render(
    // Simula a linha clicável da tabela; o handler só existe para provar que o clique não sobe.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div onClick={onLinha}>
      <PopoverKitVirtual titulo="Kits virtuais com este produto" linhas={linhas} onVerNaLista={onVerNaLista}>
        <button type="button">Compõe kit virtual</button>
      </PopoverKitVirtual>
    </div>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Compõe kit virtual' }));
  return screen.getByRole('dialog', { name: 'Kits virtuais com este produto' });
}

describe('PopoverKitVirtual', () => {
  it('abre no clique, sem expandir a linha da tabela', () => {
    const onLinha = vi.fn();
    const dialog = montar(vi.fn(), onLinha);
    expect(onLinha).not.toHaveBeenCalled();
    expect(dialog).toHaveTextContent('Kits virtuais com este produto · 3');
    fireEvent.click(within(dialog).getByText('Kit Tanox'));
    expect(onLinha).not.toHaveBeenCalled();
  });

  it('mostra quantidade, detalhe e status de cada linha', () => {
    const dialog = montar();
    expect(dialog).toHaveTextContent('2×');
    expect(dialog).toHaveTextContent('MLB111 · Clássico · R$ 43,54 · 12 em estoque');
    expect(dialog).toHaveTextContent('Pausado');
  });

  it('ML abre em nova aba; sem link, sem botão', () => {
    const dialog = montar();
    const links = within(dialog).getAllByRole('link', { name: /Abrir no Mercado Livre/ });
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute('href', 'https://ml/111');
    expect(links[0]).toHaveAttribute('target', '_blank');
  });

  it('Ver na lista chama o callback com o MLB e fecha', () => {
    const onVer = vi.fn();
    const dialog = montar(onVer);
    fireEvent.click(within(dialog).getAllByRole('button', { name: /Ver na lista/ })[1]);
    expect(onVer).toHaveBeenCalledWith('MLB222');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('componente sem anúncio no PubliAI: só o ML, sem "Ver na lista"', () => {
    const dialog = montar();
    expect(dialog).toHaveTextContent('sem anúncio no PubliAI');
    expect(within(dialog).getAllByRole('button', { name: /Ver na lista/ })).toHaveLength(2);
  });

  it('Esc fecha', () => {
    montar();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
