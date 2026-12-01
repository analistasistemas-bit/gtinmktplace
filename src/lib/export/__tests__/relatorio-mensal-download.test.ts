import { afterEach, describe, expect, it, vi } from 'vitest';
import { logoClienteDataUrl } from '../relatorio-mensal-download';

describe('logoClienteDataUrl', () => {
  afterEach(() => vi.useRealTimers());

  it('sem resposta da imagem (jsdom não carrega): vira null no prazo, sem quebrar', async () => {
    vi.useFakeTimers();
    const p = logoClienteDataUrl('https://exemplo.invalid/logo.webp');
    await vi.advanceTimersByTimeAsync(4000);
    await expect(p).resolves.toBeNull();
  });
});
