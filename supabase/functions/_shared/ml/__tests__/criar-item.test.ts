import { describe, it, expect, afterEach, vi } from 'vitest';
import { criarItemML } from '../criar-item';
import { MSG_CRIACAO_NAO_CONFIRMADA } from '../erro-ml';
import type { PayloadItem } from '../publicar';

const globalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = globalFetch; });

const payload = { category_id: 'MLB1', currency_id: 'BRL', buying_mode: 'buy_it_now', listing_type_id: 'gold_special', condition: 'new', pictures: [], attributes: [] } as unknown as PayloadItem;

describe('criarItemML (ADR-0087: anexa mlCauses ao erro para detecção reativa)', () => {
  it('400 rejeitado pelo ML anexa o array `cause` bruto como `mlCauses` no erro lançado', async () => {
    const cause = [
      { code: 'body.required_fields', cause_id: 369, type: 'error', message: 'x' },
      { code: 'body.invalid_fields', cause_id: 374, type: 'error', message: 'y' },
    ];
    globalThis.fetch = (() => Promise.resolve(new Response(JSON.stringify({ message: 'Validation error', error: 'validation_error', status: 400, cause }), { status: 400 }))) as typeof fetch;
    await expect(criarItemML('tok', payload)).rejects.toMatchObject({ mlCauses: cause, status: 400 });
  });

  it('rejeição sem `cause` no corpo anexa `mlCauses` undefined (não quebra)', async () => {
    globalThis.fetch = (() => Promise.resolve(new Response(JSON.stringify({ message: 'Forbidden' }), { status: 403 }))) as typeof fetch;
    await expect(criarItemML('tok', payload)).rejects.toMatchObject({ mlCauses: undefined, status: 403 });
  });
});

// Rodada 4 (17/12): POST sem prazo segurava a edge até 150 s; com 20 s, o chamador decide (POST sem resposta = ambíguo).
describe('criarItemML — prazo', () => {
  it('o POST sai com AbortSignal (timeout de 20 s)', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 'MLB9', permalink: 'p', variations: [] }), { status: 201 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await criarItemML('tok', payload);
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});

// Rodada 4b (17/12): POST sem resposta definitiva = o anúncio pode ter nascido. Erro marcado `postAmbiguo`, mensagem pt-BR
// do ponto único (erro-ml.ts); o texto cru (abort, corpo do 5xx) só no log.
describe('criarItemML — POST ambíguo', () => {
  const silenciar = () => vi.spyOn(console, 'error').mockImplementation(() => {});
  it('timeout/rede (fetch lança) → postAmbiguo, mensagem pt-BR, nunca a mensagem crua de abort', async () => {
    const log = silenciar();
    globalThis.fetch = (() => Promise.reject(new DOMException('The signal has been aborted', 'TimeoutError'))) as typeof fetch;
    const e = await criarItemML('tok', payload).catch((x) => x);
    log.mockRestore();
    expect(e).toMatchObject({ postAmbiguo: true, message: MSG_CRIACAO_NAO_CONFIRMADA });
    expect(e.message).not.toMatch(/abort/i);
  });
  it.each([[503], [500], [408]])('%i → postAmbiguo com o status', async (st) => {
    const log = silenciar();
    globalThis.fetch = (() => Promise.resolve(new Response('<html>erro</html>', { status: st }))) as typeof fetch;
    const e = await criarItemML('tok', payload).catch((x) => x);
    log.mockRestore();
    expect(e).toMatchObject({ postAmbiguo: true, message: MSG_CRIACAO_NAO_CONFIRMADA, status: st });
  });
  it.each([[400], [429]])('%i respondido → recusa (sem postAmbiguo)', async (st) => {
    const log = silenciar();
    globalThis.fetch = (() => Promise.resolve(new Response(JSON.stringify({ message: 'x' }), { status: st }))) as typeof fetch;
    const e = await criarItemML('tok', payload).catch((x) => x);
    log.mockRestore();
    expect(e.status).toBe(st);
    expect(e.postAmbiguo).toBeUndefined();
  });
});
