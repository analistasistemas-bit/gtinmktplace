import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ confirmarExibicao: vi.fn() }));
vi.mock('../api', () => api);
import { confirmarUma, pararRetomada, retomadaAtiva, retomarConfirmacoes } from '../retomada';

const CHAVE = 'galeria:exibir:MLB1';
beforeEach(() => { sessionStorage.clear(); vi.clearAllMocks(); vi.useFakeTimers(); });
afterEach(() => { pararRetomada('MLB1'); vi.useRealTimers(); });

describe('retomada das confirmações', () => {
  it('sem pendência não começa', () => {
    retomarConfirmacoes('MLB1');
    expect(retomadaAtiva('MLB1')).toBe(false);
  });

  it('confirma, remove o que deu ok e reagenda com intervalo crescente até esvaziar; uma só por anúncio', async () => {
    sessionStorage.setItem(CHAVE, JSON.stringify(['a']));
    api.confirmarExibicao.mockResolvedValueOnce({ ok: false, status: 503, erro: 'falha_interna', corpo: {} })
      .mockResolvedValue({ ok: true, dados: { cobradas: 1 } });
    retomarConfirmacoes('MLB1'); retomarConfirmacoes('MLB1');
    await vi.advanceTimersByTimeAsync(4_999);
    expect(api.confirmarExibicao).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(2);
    expect(sessionStorage.getItem(CHAVE)).toBeNull();
    expect(retomadaAtiva('MLB1')).toBe(false);
  });

  it('intervalo para no teto de 60 s', async () => {
    sessionStorage.setItem(CHAVE, JSON.stringify(['a']));
    api.confirmarExibicao.mockResolvedValue({ ok: false, status: 0, erro: 'rede', corpo: {} });
    retomarConfirmacoes('MLB1');
    await vi.advanceTimersByTimeAsync(5_000 + 10_000 + 20_000 + 40_000); // 4 tentativas
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(1);
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(5);
  });

  it('pararRetomada (painel voltou) cancela antes de confirmar', async () => {
    sessionStorage.setItem(CHAVE, JSON.stringify(['a']));
    retomarConfirmacoes('MLB1');
    pararRetomada('MLB1');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.confirmarExibicao).not.toHaveBeenCalled();
    expect(retomadaAtiva('MLB1')).toBe(false);
  });

  it('une os ids da memória com o storage (storage sem gravar)', async () => {
    api.confirmarExibicao.mockResolvedValue({ ok: true, dados: { cobradas: 1 } });
    retomarConfirmacoes('MLB1', ['m']);
    expect(retomadaAtiva('MLB1')).toBe(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(api.confirmarExibicao).toHaveBeenCalledWith('MLB1', ['m']);
    expect(retomadaAtiva('MLB1')).toBe(false);
  });

  it('recusa definitiva (4xx) para a retomada e mantém a pendência no storage', async () => {
    sessionStorage.setItem(CHAVE, JSON.stringify(['a']));
    api.confirmarExibicao.mockResolvedValue({ ok: false, status: 403, erro: 'modulo_desligado', corpo: {} });
    retomarConfirmacoes('MLB1');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(retomadaAtiva('MLB1')).toBe(false);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(1);
    expect(JSON.parse(sessionStorage.getItem(CHAVE)!)).toEqual(['a']);
  });

  it('confirmarUma compartilha a chamada em voo por anúncio e imagem', async () => {
    let liberar!: (r: unknown) => void;
    api.confirmarExibicao.mockReturnValueOnce(new Promise((r) => { liberar = r; }));
    const a = confirmarUma('MLB1', 'x'); const b = confirmarUma('MLB1', 'x');
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(1);
    liberar({ ok: true, dados: { cobradas: 1 } });
    expect(await a).toEqual(await b);
    api.confirmarExibicao.mockResolvedValue({ ok: true, dados: { cobradas: 0 } });
    await confirmarUma('MLB1', 'x');
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(2);
  });
});
