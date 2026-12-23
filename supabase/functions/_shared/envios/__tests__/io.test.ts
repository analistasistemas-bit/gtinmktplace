import { describe, expect, it, vi } from 'vitest';
import { hashCurto, lerEnvio, notificarPunidas, processarJobEnvios, type DepsEnvios, type RespostaML } from '../io.ts';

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
      ['cancelado', 'detectada_em', 'entregue_em', 'final', 'historico', 'prazo', 'punido_em', 'sem_impacto', 'sla_status']);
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

describe('lerEnvio: sem_impacto', () => {
  const sla = { status: 200, body: { status: 'delayed', expected_date: '2026-12-22T13:45:00-03:00' } };
  const delays = { status: 200, body: { delays: [{ type: 'sla_delayed', date: '2026-12-22T17:34:44Z' }] } };
  const history = { status: 200, body: [
    { date: '2026-12-22T09:45:09-04:00', status: 'ready_to_ship', substatus: 'printed' },
    { date: '2026-12-22T13:33:00-04:00', status: 'ready_to_ship', substatus: 'dropped_off' },
  ] };
  const agora = new Date('2026-12-22T18:00:00Z');
  it('mesmo dia com etiqueta no prazo: sem impacto', async () => {
    const { d } = deps({ sla, delays, history });
    expect(await lerEnvio(d, 'tk', cand(), agora, ATIVADO)).toMatchObject({ sla_status: 'delayed', sem_impacto: true });
  });
  it('entrega já conhecida, atraso ainda sem classificação: relê o /history', async () => {
    const { d } = deps({ sla, delays, history });
    expect(await lerEnvio(d, 'tk', cand({ entregue_em: '2026-12-22T17:33:00Z' }), agora, ATIVADO)).toMatchObject({ sem_impacto: true });
  });
  it('já classificado e entregue: não relê o /history e preserva', async () => {
    const { d, mlGet } = deps({ sla, delays });
    const c = cand({ entregue_em: '2026-12-22T17:33:00Z', punido_em: '2026-12-22T17:34:44Z', sem_impacto: true });
    expect(await lerEnvio(d, 'tk', c, agora, ATIVADO)).toMatchObject({ sem_impacto: true });
    expect(mlGet).toHaveBeenCalledTimes(1);
  });
  it('/history falhou: fica indefinido (null), não vira "pode afetar"', async () => {
    const { d } = deps({ sla, delays });
    expect(await lerEnvio(d, 'tk', cand(), agora, ATIVADO)).toMatchObject({ sem_impacto: null });
  });
  it('histórico parcial (sem o evento de entrega) usa a entrega já conhecida', async () => {
    const { d } = deps({ sla, delays, history: { status: 200, body: [history.body[0]] } });
    const c = cand({ entregue_em: '2026-12-22T17:33:00Z' });
    expect(await lerEnvio(d, 'tk', c, new Date('2026-12-23T18:00:00Z'), ATIVADO))
      .toMatchObject({ sem_impacto: true, entregue_em: '2026-12-22T17:33:00Z' });
  });
  it('já saiu do vendedor e o histórico omite a entrega: indefinido, mesmo no dia seguinte', async () => {
    const { d } = deps({ sla, delays, history: { status: 200, body: [history.body[0]] } });
    const c = cand({ shipping_status: 'shipped', shipping_substatus: null });
    expect(await lerEnvio(d, 'tk', c, new Date('2026-12-23T11:00:00Z'), ATIVADO)).toMatchObject({ sem_impacto: null });
  });
  it('no prazo: null e sem chamada extra', async () => {
    const { d, mlGet } = deps({ sla: { status: 200, body: { status: 'on_time', expected_date: '2026-12-30T13:45:00-03:00' } } });
    expect(await lerEnvio(d, 'tk', cand(), agora, ATIVADO)).toMatchObject({ sem_impacto: null });
    expect(mlGet).toHaveBeenCalledTimes(1);
  });
});

describe('notificarPunidas', () => {
  it('lote só com atraso que pode afetar; indefinido só 48 h depois do prazo', async () => {
    const chamadas: Array<[string, unknown[]]> = [];
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'not', 'is', 'or', 'order', 'in', 'update']) {
      q[m] = (...a: unknown[]) => { chamadas.push([m, a]); return q; };
    }
    q.range = async () => ({ data: [], error: null });
    const notificar = vi.fn();
    await notificarPunidas({ from: () => q } as never, 'org', '2026-12-22T18:00:00Z', { notificar } as unknown as DepsEnvios);
    expect(chamadas).toContainEqual(['or', ['sem_impacto.eq.false,and(sem_impacto.is.null,prazo.lt.2026-12-20T18:00:00.000Z)']]);
    expect(chamadas).toContainEqual(['or', ['punido_em.not.is.null,final.eq.true,prazo.lt.2026-12-20T18:00:00.000Z']]);
    expect(notificar).not.toHaveBeenCalled();
  });
  it('lote pendente reclassificado como "não afeta" não é reenviado', async () => {
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok({ error: null }) };
    for (const m of ['select', 'eq', 'not', 'is', 'or', 'order', 'in', 'update']) q[m] = () => q;
    q.range = async () => ({ data: [{ shipping_id: 1, prazo: null, entregue_em: null, notificacao_chave: 'k', sem_impacto: true }], error: null });
    const notificar = vi.fn();
    expect(await notificarPunidas({ from: () => q } as never, 'org', '2026-12-22T18:00:00Z', { notificar } as unknown as DepsEnvios)).toBe(0);
    expect(notificar).not.toHaveBeenCalled();
  });
});

describe('hashCurto', () => {
  it('estável e sensível à entrada', () => {
    expect(hashCurto('1,2,3')).toBe(hashCurto('1,2,3'));
    expect(hashCurto('1,2,3')).not.toBe(hashCurto('1,2,4'));
  });
});

describe('agenda diária', () => {
  const dia = (corte: string, from: string) => ({ work: true, detail: [{ cutoff: corte, from }] });
  const off = { work: false, detail: null };
  // Caso real de 21–22/12/2026 (Zaven): na segunda o ML devolvia quarta 14:30; o certo, lido na terça, era 15:30.
  const semana = (quarta: [string, string]) => ({ schedule: {
    monday: dia('13:00', '15:30'), tuesday: dia('13:00', '15:30'), wednesday: dia(...quarta),
    thursday: off, friday: off, saturday: off, sunday: off,
  } });
  async function rodar(agora: string, quarta: [string, string], agenda: unknown = null) {
    const conta = { org_id: 'o1', agenda, reputacao: null, reputacao_nivel: null, ativado_em: '2026-12-05T20:00:00Z' };
    const gravado: Record<string, unknown>[] = [];
    const admin = { from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: conta, error: null }) }) }),
      update: (c: Record<string, unknown>) => { gravado.push(c); return { eq: async () => ({ error: null }) }; },
    }) };
    const notificar = vi.fn(async (_o: string, _t: string, _c: string) => 1);
    const mlGet = async (_t: string, path: string): Promise<RespostaML> => {
      if (path.endsWith('/shipping_preferences')) return { status: 200, body: { logistics: [{ mode: 'me2', types: [{ type: 'xd_drop_off', status: 'active' }] }] } };
      if (path.includes('/shipping/schedule/')) return { status: 200, body: semana(quarta) };
      return { status: 200, body: { seller_reputation: { level_id: '5_green', metrics: { delayed_handling_time: { value: 0, rate: 0 } } } } };
    };
    const d = { conta: async () => ({ token: 't', contaId: '1' }), mlGet, notificar } as unknown as DepsEnvios;
    await processarJobEnvios(admin as never, { orgId: 'o1', tipo: 'agenda' }, new Date(agora), d);
    return { notificar, agenda: gravado.at(-1)?.agenda };
  }

  it('segunda não promete a quarta; terça e quarta trazem o horário certo', async () => {
    const seg = await rodar('2026-12-21T10:00:00Z', ['12:00', '14:30']);
    expect(seg.notificar.mock.calls[0][1]).not.toContain('14:30');
    expect(seg.notificar.mock.calls[0][1]).toContain('🟢 Verde');
    const ter = await rodar('2026-12-22T10:00:00Z', ['13:00', '15:30'], seg.agenda);
    expect(ter.notificar.mock.calls[0][1]).toContain('Amanhã, Qua 23/12 · vendas até 13:00 · levar até 15:30');
    expect(ter.notificar.mock.calls[0][1]).not.toContain('Reputação');
    expect(ter.notificar.mock.calls[0][2]).toBe('envios_agenda:o1:2026-12-22');
    const qua = await rodar('2026-12-23T10:00:00Z', ['13:00', '15:30'], ter.agenda);
    expect(qua.notificar.mock.calls[0][1]).toContain('Hoje, Qua 23/12 · vendas até 13:00 · levar até 15:30');
    expect(qua.notificar.mock.calls[0][1]).not.toContain('mudou');
  });
  it('dia sem despacho hoje nem amanhã não notifica, mas grava a leitura', async () => {
    const r = await rodar('2026-12-24T10:00:00Z', ['13:00', '15:30']);
    expect(r.notificar).not.toHaveBeenCalled();
    expect(r.agenda).toBeTruthy();
  });
});
