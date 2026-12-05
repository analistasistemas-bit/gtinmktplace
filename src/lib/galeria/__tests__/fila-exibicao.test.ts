import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ confirmarExibicao: vi.fn() }));
vi.mock('../api', () => api);
import { adicionar, limparFilas, ouvir, pendentes, remover, retomarPausados } from '../fila-exibicao';

const CHAVE = 'galeria:exibir:MLB1';
const ok = { ok: true, dados: { cobradas: 1 } };
const falha = (status: number, erro = 'falha_interna') => ({ ok: false, status, erro, corpo: {} });
const guardado = () => JSON.parse(sessionStorage.getItem(CHAVE) ?? '[]') as string[];

beforeEach(() => { limparFilas(); sessionStorage.clear(); vi.clearAllMocks(); vi.useFakeTimers(); });
afterEach(() => { limparFilas(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('fila de confirmação de exibição', () => {
  it('adicionar confirma na hora; ok remove de tudo, avisa os ouvintes e não chama de novo', async () => {
    api.confirmarExibicao.mockResolvedValue(ok);
    const visto = vi.fn();
    ouvir('MLB1', visto);
    adicionar('MLB1', 'a');
    expect(guardado()).toEqual(['a']);
    await vi.advanceTimersByTimeAsync(0);
    expect(api.confirmarExibicao).toHaveBeenCalledWith('MLB1', ['a']);
    expect(visto).toHaveBeenCalledWith('a');
    expect(pendentes('MLB1')).toBe(0);
    expect(sessionStorage.getItem(CHAVE)).toBeNull();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(1);
  });

  it('falha transitória (status 0/5xx): repete com intervalo 5 s → 60 s (teto)', async () => {
    api.confirmarExibicao.mockResolvedValue(falha(503));
    adicionar('MLB1', 'a');
    await vi.advanceTimersByTimeAsync(0);
    for (const [espera, total] of [[5_000, 2], [10_000, 3], [20_000, 4], [40_000, 5], [60_000, 6], [60_000, 7]]) {
      await vi.advanceTimersByTimeAsync(espera - 1);
      expect(api.confirmarExibicao).toHaveBeenCalledTimes(total - 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(api.confirmarExibicao).toHaveBeenCalledTimes(total);
    }
  });

  it('403 num id pausa só ele (fica no storage); os outros seguem; retomarPausados o reativa', async () => {
    api.confirmarExibicao.mockImplementation(async (_ml: string, [id]: string[]) => (id === 'a' ? falha(403, 'modulo_desligado') : falha(503)));
    adicionar('MLB1', 'a'); adicionar('MLB1', 'b');
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(5_000);
    const chamadas = (id: string) => api.confirmarExibicao.mock.calls.filter((c) => c[1][0] === id).length;
    expect(chamadas('a')).toBe(1);
    expect(chamadas('b')).toBeGreaterThanOrEqual(2);
    expect(guardado()).toEqual(['a', 'b']);
    api.confirmarExibicao.mockResolvedValue(ok);
    retomarPausados('MLB1');
    await vi.advanceTimersByTimeAsync(0);
    expect(chamadas('a')).toBe(2);
    expect(sessionStorage.getItem(CHAVE)).toBeNull();
  });

  it('401 com rótulo "rede" (corpo sem error) é recusa pelo status: não entra em laço', async () => {
    api.confirmarExibicao.mockResolvedValue(falha(401, 'rede'));
    adicionar('MLB1', 'a');
    await vi.advanceTimersByTimeAsync(300_000);
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(1);
    expect(pendentes('MLB1')).toBe(0);
  });

  it('sem sessionStorage: só memória, nada se perde', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('cota'); });
    api.confirmarExibicao.mockResolvedValueOnce(falha(0, 'rede')).mockResolvedValue(ok);
    adicionar('MLB1', 'a');
    await vi.advanceTimersByTimeAsync(0);
    expect(pendentes('MLB1')).toBe(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(2);
    expect(pendentes('MLB1')).toBe(0);
  });

  it('uma confirmação em voo por anúncio+imagem; exceção da chamada conta como transitória', async () => {
    let liberar!: (r: unknown) => void;
    api.confirmarExibicao.mockReturnValueOnce(new Promise((r) => { liberar = r; }));
    adicionar('MLB1', 'a'); adicionar('MLB1', 'a'); retomarPausados('MLB1');
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(1);
    liberar(ok);
    await vi.advanceTimersByTimeAsync(0);
    expect(pendentes('MLB1')).toBe(0);
    api.confirmarExibicao.mockRejectedValueOnce(new Error('x')).mockResolvedValue(ok);
    adicionar('MLB1', 'b');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(3);
    expect(pendentes('MLB1')).toBe(0);
  });

  it('adicionar tenta só o id novo: N imagens com 503 → N chamadas, não N² (backoff dos outros intacto)', async () => {
    api.confirmarExibicao.mockResolvedValue(falha(503));
    for (const id of ['a', 'b', 'c', 'd', 'e']) { adicionar('MLB1', id); await vi.advanceTimersByTimeAsync(0); }
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(10);
  });

  it('carrega o storage na 1ª vez que o anúncio é usado; remover tira de tudo e para', async () => {
    sessionStorage.setItem(CHAVE, JSON.stringify(['x']));
    api.confirmarExibicao.mockResolvedValue(falha(503));
    expect(pendentes('MLB1')).toBe(1);
    retomarPausados('MLB1');
    await vi.advanceTimersByTimeAsync(0);
    remover('MLB1', 'x');
    expect(sessionStorage.getItem(CHAVE)).toBeNull();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(api.confirmarExibicao).toHaveBeenCalledTimes(1);
  });
});
