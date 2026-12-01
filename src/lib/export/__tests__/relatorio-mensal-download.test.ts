import { afterEach, describe, expect, it, vi } from 'vitest';
import { logoClienteDataUrl } from '../relatorio-mensal-download';

describe('logoClienteDataUrl', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sem resposta da imagem (jsdom não carrega): vira null no prazo, sem quebrar', async () => {
    vi.useFakeTimers();
    const p = logoClienteDataUrl('https://exemplo.invalid/logo.webp');
    await vi.advanceTimersByTimeAsync(4000);
    await expect(p).resolves.toBeNull();
  });

  it('load tardio depois do prazo não converte no canvas e a imagem é abortada', async () => {
    vi.useFakeTimers();
    const criadas: Array<{ onload: (() => void) | null; onerror: (() => void) | null; src: string }> = [];
    vi.stubGlobal('Image', class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      crossOrigin = '';
      src = '';
      naturalWidth = 10;
      naturalHeight = 10;
      constructor() { criadas.push(this); }
    });
    const criar = vi.spyOn(document, 'createElement');
    const p = logoClienteDataUrl('https://exemplo.invalid/logo.png');
    const img = criadas[0];
    const tardio = img.onload;
    await vi.advanceTimersByTimeAsync(4000);
    await expect(p).resolves.toBeNull();
    expect(img.onload).toBeNull();
    expect(img.onerror).toBeNull();
    expect(img.src).toBe('');
    tardio?.();
    expect(criar).not.toHaveBeenCalledWith('canvas');
  });
});
