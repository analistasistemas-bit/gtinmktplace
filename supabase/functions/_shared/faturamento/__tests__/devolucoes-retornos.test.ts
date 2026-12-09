import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { varrerRetornos, lerReturn } from '../devolucoes-io';

describe('lerReturn — shipment_id só do envio de retorno', () => {
  it('sem envio type=return → null (o de ida daria a entrega ao comprador como chegada)', () => {
    expect(lerReturn({ id: 1, shipments: [{ type: 'forward', shipment_id: 555 }] })?.shipment_id).toBeNull();
    expect(lerReturn({ id: 1, shipments: [{ type: 'forward', shipment_id: 555 }, { type: 'return', shipment_id: 777 }] })?.shipment_id).toBe(777);
  });
});

const CONTA = '123456';
const AGORA = new Date('2026-12-09T03:00:00.000Z');
const CHAVE = '26261112345678000190550010000001061337000000';
const resp = (status: number, body: unknown) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body, body: { cancel: async () => {} } }) as never;

type Linha = Record<string, unknown>;
/** PostgREST em memória: aplica de verdade os filtros (eq/in/gte/gt/is/not is), para provar que cada fila = predicado do índice. */
function fakeAdmin(linhas: Linha[]) {
  const updates: Array<{ patch: Record<string, unknown>; filtros: string[] }> = [];
  const consultas: string[][] = [];
  const admin = {
    from: () => ({
      select: (cols: string) => {
        const f: string[] = [`select ${cols}`];
        consultas.push(f);
        const preds: Array<(l: Linha) => boolean> = [];
        const sel = {
          eq: (c: string, v: unknown) => { f.push(`eq ${c}=${v}`); preds.push((l) => l[c] === v); return sel; },
          gt: (c: string, v: number) => { f.push(`gt ${c}=${v}`); preds.push((l) => Number(l[c]) > v); return sel; },
          in: (c: string, v: unknown[]) => { f.push(`in ${c}=${JSON.stringify(v)}`); preds.push((l) => v.includes(l[c])); return sel; },
          gte: (c: string, v: string) => { f.push(`gte ${c}=${v}`); preds.push((l) => Date.parse(String(l[c])) >= Date.parse(v)); return sel; },
          is: (c: string, v: null) => { f.push(`is ${c}=${v}`); preds.push((l) => l[c] == null); return sel; },
          not: (c: string, op: string, v: null) => { f.push(`not ${c} ${op} ${v}`); preds.push((l) => l[c] != null); return sel; },
          // Só o OR da fila da nota existe: chegou, fechou sem entrega, ou sem return e fechado.
          or: (expr: string) => { f.push(`or ${expr}`); preds.push((l) => l.recebida_em != null || l.retorno_checado_em != null || (l.return_id == null && l.fechado_em != null)); return sel; },
          order: () => sel,
          limit: async (n: number) => ({ data: linhas.filter((l) => preds.every((p) => p(l))).slice(0, n), error: null }),
        };
        return sel;
      },
      update: (patch: Record<string, unknown>) => {
        const u = { patch, filtros: [] as string[] };
        updates.push(u);
        const q = {
          eq: (c: string, v: unknown) => { u.filtros.push(`eq ${c}=${v}`); return q; },
          is: (c: string, v: unknown) => { u.filtros.push(`is ${c}=${v}`); return q; },
          then: (ok: (r: unknown) => unknown) => Promise.resolve({ error: null }).then(ok),
        };
        return q;
      },
    }),
  };
  return { admin: admin as never, updates, consultas };
}

const base = { org_id: 'org-1', type: 'returns', aberto_em: '2026-11-05T10:00:00Z', claim_id: 501, order_id: 2000001, return_id: 9001,
  return_shipment_id: 777, return_status: 'shipped', recebida_em: null, retorno_checado_em: null, nota_checada_em: null };

describe('varrerRetornos — Disk IO: filas = índices parciais, grava só na transição', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('duas consultas com o predicado exato dos índices parciais; sem teto móvel; sem raw', async () => {
    const { admin, consultas } = fakeAdmin([]);
    expect(await varrerRetornos(admin, 't', 'org-1', CONTA, 0, 5, AGORA)).toEqual({ n: 0, ultimo: null });
    expect(consultas).toHaveLength(2);
    const comum = ['eq org_id=org-1', 'in type=["returns","mediations"]', 'gte aberto_em=2026-10-01T03:00:00+00:00', 'gt claim_id=0'];
    for (const c of consultas) { expect(c).toEqual(expect.arrayContaining(comum)); expect(c[0]).not.toContain('raw'); }
    expect(consultas[0]).toEqual(expect.arrayContaining(['not return_id is null', 'is recebida_em=null', 'is retorno_checado_em=null']));
    expect(consultas[1]).toEqual(expect.arrayContaining(['is nota_checada_em=null', 'not order_id is null',
      'or recebida_em.not.is.null,retorno_checado_em.not.is.null,and(return_id.is.null,fechado_em.not.is.null)']));
    // Mediação aberta em 02/10 continua na fila em 2027 (nada de janela de 90 dias).
    const m = fakeAdmin([{ ...base, aberto_em: '2026-10-02T10:00:00Z' }]);
    vi.mocked(fetch).mockResolvedValueOnce(resp(200, { status: 'shipped', status_history: {} }));
    expect((await varrerRetornos(m.admin, 't', 'org-1', CONTA, 0, 5, new Date('2027-03-01T00:00:00Z'))).n).toBe(1);
  });

  it('claim sem return fechado entra na fila da nota (só GET da invoice)', async () => {
    const { admin, updates } = fakeAdmin([{ ...base, return_id: null, return_shipment_id: null, fechado_em: '2026-11-20T00:00:00Z' }]);
    vi.mocked(fetch).mockResolvedValueOnce(resp(404, {}));
    await varrerRetornos(admin, 't', 'org-1', CONTA, 0, 5, AGORA);
    expect(vi.mocked(fetch).mock.calls).toHaveLength(1);
    expect(updates.map((u) => u.patch)).toEqual([{ nota_checada_em: AGORA.toISOString() }]);
  });

  it('cancel_purchase, claim sem return aberto e anterior ao corte ficam fora das filas', async () => {
    const { admin } = fakeAdmin([{ ...base, type: 'cancel_purchase' }, { ...base, claim_id: 2, return_id: null },
      { ...base, claim_id: 3, aberto_em: '2026-09-30T10:00:00Z' }]);
    expect(await varrerRetornos(admin, 't', 'org-1', CONTA, 0, 5, AGORA)).toEqual({ n: 0, ultimo: null });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('em trânsito → nenhuma escrita e nenhum GET de nota (2ª hora igual à 1ª)', async () => {
    const { admin, updates } = fakeAdmin([base]);
    vi.mocked(fetch).mockResolvedValue(resp(200, { status: 'shipped', status_history: { date_delivered: null } }));
    await varrerRetornos(admin, 't', 'org-1', CONTA, 0, 5, AGORA);
    await varrerRetornos(admin, 't', 'org-1', CONTA, 0, 5, AGORA);
    expect(updates).toHaveLength(0);
    expect(vi.mocked(fetch).mock.calls.map((c) => String(c[0]))).toEqual(['https://api.mercadolibre.com/shipments/777', 'https://api.mercadolibre.com/shipments/777']);
  });

  it('chegou ao vendedor → lê a nota na mesma rodada; UPDATE por grupo, cada um com a sua guarda', async () => {
    const { admin, updates } = fakeAdmin([base]);
    vi.mocked(fetch)
      .mockResolvedValueOnce(resp(200, { status: 'delivered', receiver_id: 123456, status_history: { date_delivered: '2026-11-23T14:57:00.000-04:00' } }))
      .mockResolvedValueOnce(resp(200, { invoice_number: 106, invoice_series: '1', attributes: { invoice_key: CHAVE }, items: [] }));
    await varrerRetornos(admin, 't', 'org-1', CONTA, 0, 5, AGORA);
    expect(updates).toHaveLength(2);
    expect(updates[0].patch).toEqual({ recebida_em: '2026-11-23T14:57:00.000-04:00', retorno_destino: 'vendedor', recebida_detectada_em: AGORA.toISOString() });
    expect(updates[0].filtros).toEqual(['eq org_id=org-1', 'eq claim_id=501', 'is recebida_em=null', 'is retorno_checado_em=null']);
    expect((updates[1].patch.nota_original as { chave: string }).chave).toBe(CHAVE);
    expect(updates[1].filtros).toEqual(['eq org_id=org-1', 'eq claim_id=501', 'is nota_checada_em=null']);
  });

  it('fila da nota: já chegou, nota pendente → só GET da invoice; 404 marca checada', async () => {
    const { admin, updates } = fakeAdmin([{ ...base, recebida_em: '2026-11-23T18:57:00Z' }]);
    vi.mocked(fetch).mockResolvedValueOnce(resp(404, {}));
    await varrerRetornos(admin, 't', 'org-1', CONTA, 0, 5, AGORA);
    expect(vi.mocked(fetch).mock.calls.map((c) => String(c[0]))).toEqual([`https://api.mercadolibre.com/users/${CONTA}/invoices/orders/2000001`]);
    expect(updates.map((u) => u.patch)).toEqual([{ nota_checada_em: AGORA.toISOString() }]);
  });

  it('sem shipment_id: lê o return e grava o id com guarda própria; em trânsito não lê nota', async () => {
    const { admin, updates } = fakeAdmin([{ ...base, return_shipment_id: null }]);
    vi.mocked(fetch)
      .mockResolvedValueOnce(resp(200, { id: 9001, shipments: [{ type: 'return', shipment_id: 888 }] }))
      .mockResolvedValueOnce(resp(200, { status: 'ready_to_ship', status_history: {} }));
    await varrerRetornos(admin, 't', 'org-1', CONTA, 0, 5, AGORA);
    expect(updates).toEqual([{ patch: { return_shipment_id: 888 }, filtros: ['eq org_id=org-1', 'eq claim_id=501', 'is return_shipment_id=null'] }]);
  });

  it('return cancelado → encerra sem GET de envio e lê a nota (vendedor arcou precisa da chave); ML 500 na nota → não marca', async () => {
    const c = fakeAdmin([{ ...base, return_status: 'cancelled' }]);
    vi.mocked(fetch).mockResolvedValueOnce(resp(404, {}));
    await varrerRetornos(c.admin, 't', 'org-1', CONTA, 0, 5, AGORA);
    expect(vi.mocked(fetch).mock.calls.map((x) => String(x[0]))).toEqual([`https://api.mercadolibre.com/users/${CONTA}/invoices/orders/2000001`]);
    expect(c.updates.map((u) => u.patch)).toEqual([{ retorno_checado_em: AGORA.toISOString() }, { nota_checada_em: AGORA.toISOString() }]);
    vi.mocked(fetch).mockReset();
    const n = fakeAdmin([{ ...base, recebida_em: '2026-11-23T18:57:00Z' }]);
    vi.mocked(fetch).mockResolvedValue(resp(500, {}));
    await varrerRetornos(n.admin, 't', 'org-1', CONTA, 0, 5, AGORA);
    expect(n.updates).toHaveLength(0);
  });

  it('união das filas ordenada e cortada no limite; falha de rede num claim não derruba os outros', async () => {
    const { admin, updates } = fakeAdmin([{ ...base, claim_id: 1 }, { ...base, claim_id: 2, recebida_em: '2026-11-23T18:57:00Z' }]);
    vi.mocked(fetch).mockRejectedValueOnce(new Error('rede')).mockResolvedValueOnce(resp(404, {}));
    const r = await varrerRetornos(admin, 't', 'org-1', CONTA, 0, 5, AGORA);
    expect(r).toEqual({ n: 1, ultimo: 2 });
    expect(updates.map((u) => u.patch)).toEqual([{ nota_checada_em: AGORA.toISOString() }]);
    const lim = fakeAdmin([{ ...base, claim_id: 3 }, { ...base, claim_id: 1, recebida_em: 'x' }, { ...base, claim_id: 2 }]);
    vi.mocked(fetch).mockResolvedValue(resp(200, { status: 'shipped', status_history: {} }));
    expect((await varrerRetornos(lim.admin, 't', 'org-1', CONTA, 0, 2, AGORA)).ultimo).toBe(2);
  });
});
