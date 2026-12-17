// Revisão Fable (17/12): fetch ao ML sem timeout segurava a edge até o corte de 150 s; a reentrega da QStash repetia
// o PUT absoluto. Toda chamada destes helpers leva um AbortSignal com prazo.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { atualizarItemML, atualizarItemPlanoML, atualizarStatusML, buscarItemML } from '../atualizar-item';

afterEach(() => { vi.unstubAllGlobals(); });

describe('atualizar-item — timeout nas chamadas ao ML', () => {
  it.each([
    ['buscarItemML', () => buscarItemML('t', 'MLB1')],
    ['atualizarItemPlanoML', () => atualizarItemPlanoML('t', 'MLB1', { available_quantity: 1 })],
    ['atualizarItemML', () => atualizarItemML('t', 'MLB1', [])],
    ['atualizarStatusML', () => atualizarStatusML('t', 'MLB1', 'paused')],
  ])('%s passa signal ao fetch', async (_n, chamar) => {
    const f = vi.fn(async () => new Response(JSON.stringify({ id: 'MLB1', variations: [] }), { status: 200 }));
    vi.stubGlobal('fetch', f);
    await chamar();
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('PUT que estoura o prazo rejeita sem status (ambíguo para quem chama)', async () => {
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_ok, ko) => {
      init.signal!.addEventListener('abort', () => ko(init.signal!.reason));
    })));
    vi.useFakeTimers();
    const p = atualizarItemPlanoML('t', 'MLB1', { available_quantity: 1 }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(20_000);
    const e = await p;
    vi.useRealTimers();
    expect((e as { status?: number }).status).toBeUndefined();
    expect((e as Error).name).toBe('TimeoutError');
  });
});
