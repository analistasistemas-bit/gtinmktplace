import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThumbAmpliavel } from '../thumb-ampliavel';

vi.mock('@/hooks/useImageUrl', () => ({
  // 'carregando.jpg' simula a URL assinada ainda em voo (data undefined).
  useImageUrl: (path: string | null) => ({ data: path === 'carregando.jpg' ? undefined : path ? `https://cdn.test/${path}` : null }),
}));

afterEach(cleanup);

describe('ThumbAmpliavel', () => {
  it('abre a foto grande sem disparar o clique da linha (nem ao fechar)', async () => {
    const onLinha = vi.fn();
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    render(<div onClick={onLinha}><ThumbAmpliavel path="capa.jpg" titulo="AGUA MICELAR" /></div>);

    await userEvent.click(screen.getByRole('button', { name: /ampliar foto/i }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getAllByRole('img').some((i) => i.getAttribute('src') === 'https://cdn.test/capa.jpg')).toBe(true);

    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: /ampliar foto/i }));
    await userEvent.click(screen.getByRole('button', { name: /close|fechar/i }));
    expect(onLinha).not.toHaveBeenCalled();
  });

  it('sem foto no storage: usa a do ML pelo picture id (grande = original)', async () => {
    render(<ThumbAmpliavel path={null} mlPictureId="123-MLB9" titulo="X" />);
    await userEvent.click(screen.getByRole('button', { name: /ampliar foto/i }));
    // Com o Dialog aberto o fundo fica aria-hidden: getAllByRole não enxerga a miniatura.
    const srcs = [...document.querySelectorAll('img')].map((i) => i.getAttribute('src'));
    expect(srcs).toContain('https://http2.mlstatic.com/D_123-MLB9-V.jpg');
    expect(srcs).toContain('https://http2.mlstatic.com/D_123-MLB9-O.jpg');
  });

  it('Esc devolve o foco à miniatura (teclado)', async () => {
    render(<ThumbAmpliavel path="capa.jpg" titulo="X" />);
    const botao = screen.getByRole('button', { name: /ampliar foto/i });
    botao.focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(botao);
  });

  it('URL ainda carregando: botão desabilitado e o clique não cai na linha', async () => {
    const onLinha = vi.fn();
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    render(<div onClick={onLinha}><ThumbAmpliavel path="carregando.jpg" titulo="X" /></div>);
    const botao = screen.getByRole('button', { name: /ampliar foto/i });
    expect((botao as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(botao);
    expect(onLinha).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sem foto: ícone, sem botão de ampliar', () => {
    render(<ThumbAmpliavel path={null} titulo="X" />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
