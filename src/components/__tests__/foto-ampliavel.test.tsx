import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FotoAmpliavel } from '../foto-ampliavel';
import { urlMlGrande } from '@/lib/produtos-saldo';

afterEach(cleanup);

const miniatura = <img src="https://cdn.test/mini.jpg" alt="mini" width={32} height={32} />;

describe('FotoAmpliavel', () => {
  it('abre a foto grande sem disparar o clique da linha (nem ao fechar)', async () => {
    const onLinha = vi.fn();
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    render(<div onClick={onLinha}><FotoAmpliavel temFoto urlGrande="https://cdn.test/g.jpg" nome="AGUA">{miniatura}</FotoAmpliavel></div>);

    await userEvent.click(screen.getByRole('button', { name: /ampliar foto de agua/i }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect([...document.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toContain('https://cdn.test/g.jpg');

    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: /ampliar foto/i }));
    await userEvent.click(screen.getByRole('button', { name: /close|fechar/i }));
    expect(onLinha).not.toHaveBeenCalled();
  });

  it('mantém a miniatura recebida (tamanho de cada tela) dentro do gatilho', () => {
    render(<FotoAmpliavel temFoto urlGrande="https://cdn.test/g.jpg" nome="X">{miniatura}</FotoAmpliavel>);
    const botao = screen.getByRole('button', { name: /ampliar foto/i });
    expect(botao.querySelector('img[alt="mini"]')).toBeTruthy();
    expect(botao.className).toContain('cursor-zoom-in');
  });

  it('foto ainda carregando: botão desabilitado e o clique não cai na linha', async () => {
    const onLinha = vi.fn();
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    render(<div onClick={onLinha}><FotoAmpliavel temFoto urlGrande={null} nome="X">{miniatura}</FotoAmpliavel></div>);
    const botao = screen.getByRole('button', { name: /ampliar foto/i }) as HTMLButtonElement;
    expect(botao.disabled).toBe(true);
    await userEvent.click(botao);
    expect(onLinha).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sem foto: só a miniatura, sem botão e o clique segue para a linha', async () => {
    const onLinha = vi.fn();
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    render(<div onClick={onLinha}><FotoAmpliavel temFoto={false} urlGrande={null} nome="X"><span>ícone</span></FotoAmpliavel></div>);
    expect(screen.queryByRole('button')).toBeNull();
    await userEvent.click(screen.getByText('ícone'));
    expect(onLinha).toHaveBeenCalledTimes(1);
  });

  it('toque no fundo (celular) fecha a foto sem disparar a linha', async () => {
    const onLinha = vi.fn();
    const user = userEvent.setup();
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    render(<div onClick={onLinha}><FotoAmpliavel temFoto urlGrande="https://cdn.test/g.jpg" nome="X">{miniatura}</FotoAmpliavel></div>);
    await user.click(screen.getByRole('button', { name: /ampliar foto/i }));
    const fundo = document.querySelector('[data-slot="dialog-overlay"]')!;
    await user.pointer({ keys: '[TouchA]', target: fundo });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onLinha).not.toHaveBeenCalled();
  });

  it('clique na própria foto ampliada não fecha', async () => {
    const user = userEvent.setup();
    render(<FotoAmpliavel temFoto urlGrande="https://cdn.test/g.jpg" nome="X">{miniatura}</FotoAmpliavel>);
    await user.click(screen.getByRole('button', { name: /ampliar foto/i }));
    await user.click(document.querySelector('[role="dialog"] img')!);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('reserva também falha: avisa em vez de imagem quebrada', async () => {
    render(<FotoAmpliavel temFoto urlGrande="https://x/a-O.jpg" urlReserva="https://x/a-I.jpg" nome="X">{miniatura}</FotoAmpliavel>);
    await userEvent.click(screen.getByRole('button', { name: /ampliar foto/i }));
    const grande = () => [...document.querySelectorAll('[role="dialog"] img')][0];
    fireEvent.error(grande());
    fireEvent.error(grande());
    expect(screen.getByText('Foto indisponível')).toBeTruthy();
    expect(grande()).toBeUndefined();
  });

  it('foto grande que falha volta para a reserva', async () => {
    render(<FotoAmpliavel temFoto urlGrande="https://x/a-O.jpg" urlReserva="https://x/a-I.jpg" nome="X">{miniatura}</FotoAmpliavel>);
    await userEvent.click(screen.getByRole('button', { name: /ampliar foto/i }));
    const grande = [...document.querySelectorAll('img')].find((i) => i.getAttribute('src') === 'https://x/a-O.jpg')!;
    fireEvent.error(grande);
    expect(grande.getAttribute('src')).toBe('https://x/a-I.jpg');
  });
});

describe('urlMlGrande', () => {
  it('troca a variante da miniatura do ML pela original', () => {
    expect(urlMlGrande('https://http2.mlstatic.com/D_812-MLB1_012023-I.jpg')).toBe('https://http2.mlstatic.com/D_812-MLB1_012023-O.jpg');
    expect(urlMlGrande('https://http2.mlstatic.com/D_NQ_NP_812-MLB1-V.webp')).toBe('https://http2.mlstatic.com/D_NQ_NP_812-MLB1-O.webp');
  });
  it('URL fora do padrão ou vazia: devolve como veio', () => {
    expect(urlMlGrande('https://outro.cdn/foto.jpg')).toBe('https://outro.cdn/foto.jpg');
    expect(urlMlGrande(null)).toBeNull();
  });
});
