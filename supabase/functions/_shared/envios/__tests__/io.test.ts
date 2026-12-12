import { describe, expect, it, vi } from 'vitest';
import { hashCurto, lerEnvio, type DepsEnvios, type RespostaML } from '../io.ts';

const cand = (o: Record<string, unknown> = {}) => ({
  shipping_id: 48719455551, shipping_status: 'ready_to_ship', shipping_substatus: 'printed', logistica: 'xd_drop_off',
  tem_linha: false, prazo: null, sla_status: null, entregue_em: null, punido_em: null, detectada_em: null, ...o,
});

function deps(rotas: Record<string, RespostaML>) {
  const mlGet = vi.fn(async (_t: string, path: string) => rotas[path.split('/').pop()!] ?? { status: 500, body: null });
  return { mlGet, d: { mlGet } as unknown as DepsEnvios };
}

const ATIVADO = Date.parse('2026-12-05T20:00:00Z');

describe('lerEnvio', () => {
  it('caso real Hairfly: delayed → entrega pelo /history, punição pelo /delays, histórico se antes da ativação', async () => {
    const { d, mlGet } = deps({
      sla: { status: 200, body: { status: 'delayed', expected_date: '2026-12-04T15:00:00-03:00' } },
      history: { status: 200, body: [{ date: '2026-12-04T15:16:16.765-04:00', status: 'ready_to_ship', substatus: 'dropped_off' }] },
      delays: { status: 200, body: { delays: [{ type: 'sla_delayed', date: '2026-12-04T19:17:55Z' }] } },
    });
    const r = await lerEnvio(d, 'tk', cand(), new Date('2026-12-05T21:00:00Z'), ATIVADO);
    expect(r).toMatchObject({
      prazo: '2026-12-04T15:00:00-03:00', sla_status: 'delayed', entregue_em: '2026-12-04T19:16:16.765Z',
      punido_em: '2026-12-04T19:17:55Z', historico: true, final: true, cancelado: false,
    });
    expect(mlGet).toHaveBeenCalledTimes(3);
  });

  it('punição depois da ativação não é histórico (vai para Telegram e badge)', async () => {
    const { d } = deps({
      sla: { status: 200, body: { status: 'delayed', expected_date: '2026-12-08T15:00:00-03:00' } },
      history: { status: 200, body: [] },
      delays: { status: 200, body: { delays: [{ type: 'sla_delayed', date: '2026-12-08T19:10:00Z' }] } },
    });
    const agora = new Date('2026-12-08T19:30:00Z');
    const r = await lerEnvio(d, 'tk', cand(), agora, ATIVADO);
    expect(r).toMatchObject({ historico: false, final: false, entregue_em: null, detectada_em: agora.toISOString() });
  });

  it('pendente no prazo: só o /sla, prazo provisório guardado', async () => {
    const { d, mlGet } = deps({ sla: { status: 200, body: { status: 'on_time', expected_date: '2026-12-10T23:59:59-03:00' } } });
    const r = await lerEnvio(d, 'tk', cand({ shipping_status: 'pending', shipping_substatus: 'buffered' }), new Date('2026-12-05T21:00:00Z'), ATIVADO);
    expect(r).toMatchObject({ prazo: '2026-12-10T23:59:59-03:00', sla_status: 'on_time', final: false, detectada_em: null });
    expect(mlGet).toHaveBeenCalledTimes(1);
  });

  it('cancelado: 404 no /sla vira final', async () => {
    const { d } = deps({ sla: { status: 404, body: { code: 'not_found' } } });
    expect(await lerEnvio(d, 'tk', cand({ shipping_status: 'cancelled' }), new Date(), ATIVADO))
      .toMatchObject({ cancelado: true, final: true });
  });
  it('cancelado por fraude com /sla 200 (delayed): marca cancelado e final, preserva a punição', async () => {
    const { d } = deps({
      sla: { status: 200, body: { status: 'delayed', expected_date: '2026-10-20T23:59:59-03:00' } },
      history: { status: 200, body: [] },
    });
    const l = await lerEnvio(d, 'tk', cand({
      shipping_status: 'pending', shipping_substatus: 'fraudulent', sla_status: 'delayed',
      punido_em: '2026-10-21T07:35:40Z', detectada_em: '2026-12-05T20:00:00Z', historico: true,
    }), new Date('2026-12-12T18:00:00Z'), ATIVADO);
    expect(l).toMatchObject({ cancelado: true, final: true, sla_status: 'delayed', punido_em: '2026-10-21T07:35:40Z', historico: true });
  });
  it('fraude com /delays falhando não encerra: punição sem data volta a ser lida', async () => {
    const { d } = deps({
      sla: { status: 200, body: { status: 'delayed', expected_date: '2026-12-07T23:59:59-03:00' } },
      history: { status: 200, body: [] },
    });
    const l = await lerEnvio(d, 'tk', cand({ shipping_status: 'pending', shipping_substatus: 'fraudulent' }),
      new Date('2026-12-08T12:00:00Z'), ATIVADO);
    expect(l).toMatchObject({ cancelado: true, final: false, punido_em: null });
  });
  it('fraude com /sla 404: não encerra sem ler o sinal (tenta de novo)', async () => {
    const { d } = deps({ sla: { status: 404, body: null } });
    expect(await lerEnvio(d, 'tk', cand({ shipping_status: 'pending', shipping_substatus: 'fraudulent' }), new Date(), ATIVADO))
      .toBeNull();
  });
  it('cancelado traz as mesmas colunas das outras linhas e preserva a punição (upsert em lote não zera NOT NULL)', async () => {
    const { d } = deps({ sla: { status: 404, body: null } });
    const l = await lerEnvio(d, 'tk', cand({
      shipping_status: 'cancelled', sla_status: 'delayed', punido_em: '2026-12-04T19:00:00Z', historico: true,
    }), new Date(), ATIVADO);
    expect(Object.keys(l!).sort()).toEqual(
      ['cancelado', 'detectada_em', 'entregue_em', 'final', 'historico', 'prazo', 'punido_em', 'sla_status']);
    expect(l).toMatchObject({ historico: true, punido_em: '2026-12-04T19:00:00Z', sla_status: 'delayed' });
  });
  it('timeout no /delays não descarta o /sla delayed; histórico que vira nova ganha detectada_em agora', async () => {
    const mlGet = vi.fn(async (_t: string, path: string) => {
      if (path.endsWith('/sla')) return { status: 200, body: { status: 'delayed', expected_date: '2026-12-05T18:00:00Z' } };
      if (path.endsWith('/delays')) throw new Error('timeout');
      return { status: 200, body: [] };
    });
    const agora = new Date('2026-12-05T23:00:00Z');
    const l = await lerEnvio({ mlGet } as unknown as DepsEnvios, 'tk',
      cand({ historico: true, detectada_em: '2026-12-05T21:00:00Z' }), agora, ATIVADO);
    expect(l).toMatchObject({ sla_status: 'delayed', historico: false, detectada_em: agora.toISOString() });
  });
  it('delayed sem data da punição (/delays falhou) e prazo recente não vira histórico', async () => {
    const { d } = deps({
      sla: { status: 200, body: { status: 'delayed', expected_date: '2026-12-05T18:00:00Z' } },
      history: { status: 200, body: [] }, delays: { status: 503, body: null },
    });
    const l = await lerEnvio(d, 'tk', cand(), new Date('2026-12-05T21:00:00Z'), ATIVADO);
    expect(l).toMatchObject({ sla_status: 'delayed', punido_em: null, historico: false });
  });

  it('falha transitória não grava nada', async () => {
    const { d } = deps({ sla: { status: 429, body: null } });
    expect(await lerEnvio(d, 'tk', cand(), new Date(), ATIVADO)).toBeNull();
  });

  it('detecção já registrada é preservada', async () => {
    const { d } = deps({
      sla: { status: 200, body: { status: 'delayed', expected_date: '2026-12-08T15:00:00-03:00' } },
      history: { status: 200, body: [] },
    });
    const r = await lerEnvio(d, 'tk', cand({ detectada_em: '2026-12-08T19:00:00Z', punido_em: '2026-12-08T18:10:00Z' }), new Date('2026-12-08T20:00:00Z'), ATIVADO);
    expect(r).toMatchObject({ detectada_em: '2026-12-08T19:00:00Z', punido_em: '2026-12-08T18:10:00Z' });
  });
});

describe('hashCurto', () => {
  it('estável e sensível à entrada', () => {
    expect(hashCurto('1,2,3')).toBe(hashCurto('1,2,3'));
    expect(hashCurto('1,2,3')).not.toBe(hashCurto('1,2,4'));
  });
});
