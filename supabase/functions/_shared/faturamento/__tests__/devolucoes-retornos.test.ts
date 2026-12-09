import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { varrerRetornos } from '../devolucoes-io';

const CONTA = '123456';
const AGORA = new Date('2026-12-09T03:00:00.000Z');
const CHAVE = '26261112345678000190550010000001061337000000';
const resp = (status: number, body: unknown) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body, body: { cancel: async () => {} } }) as never;

type Linha = Record<string, unknown>;
function fakeAdmin(linhas: Linha[]) {
  const updates: Array<{ patch: Record<string, unknown>; filtros: string[] }> = [];
  const consulta: string[] = [];
  const sel = {
    eq: (c: string, v: unknown) => { consulta.push(`eq ${c}=${v}`); return sel; },
    gt: (c: string, v: unknown) => { consulta.push(`gt ${c}=${v}`); return sel; },
    in: (c: string, v: unknown) => { consulta.push(`in ${c}=${JSON.stringify(v)}`); return sel; },
    gte: (c: string, v: unknown) => { consulta.push(`gte ${c}=${v}`); return sel; },
    or: (f: string) => { consulta.push(`or ${f}`); return sel; },
    order: () => sel,
    limit: async () => ({ data: linhas, error: null }),
  };
  const admin = {
    from: () => ({
      select: (cols: string) => { consulta.push(`select ${cols}`); return sel; },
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
  return { admin: admin as never, updates, consulta };
}

const base = { claim_id: 501, order_id: 2000001, return_id: 9001, return_shipment_id: 777, return_status: 'shipped',
  recebida_em: null, retorno_checado_em: null, nota_checada_em: null };

describe('varrerRetornos — Disk IO: só grava na transição', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('consulta só pendentes, desde 01/10/2026 (dentro de 90 dias), tipos returns/mediations, colunas explícitas', async () => {
    const { admin, consulta } = fakeAdmin([]);
    expect(await varrerRetornos(admin, 't', 'org-1', CONTA, 0, 10, AGORA)).toEqual({ n: 0, ultimo: null });
    expect(consulta).toContain('eq org_id=org-1');
    expect(consulta).toContain('in type=["returns","mediations"]');
    expect(consulta).toContain('gte aberto_em=2026-10-01T03:00:00.000Z');
    expect(consulta.find((c) => c.startsWith('or '))).toBe('or and(return_id.not.is.null,recebida_em.is.null,retorno_checado_em.is.null),and(nota_checada_em.is.null,order_id.not.is.null)');
    expect(consulta.find((c) => c.startsWith('select '))).not.toContain('raw');
    // Em março, o teto de 90 dias passa a valer.
    const m = fakeAdmin([]);
    await varrerRetornos(m.admin, 't', 'org-1', CONTA, 0, 10, new Date('2027-03-01T00:00:00Z'));
    expect(m.consulta).toContain('gte aberto_em=2026-12-01T00:00:00.000Z');
  });

  it('em trânsito e nota já checada → nenhuma escrita', async () => {
    const { admin, updates } = fakeAdmin([{ ...base, nota_checada_em: '2026-12-01T00:00:00Z' }]);
    vi.mocked(fetch).mockResolvedValueOnce(resp(200, { status: 'shipped', status_history: { date_delivered: null } }));
    expect(await varrerRetornos(admin, 't', 'org-1', CONTA, 0, 10, AGORA)).toEqual({ n: 1, ultimo: 501 });
    expect(updates).toHaveLength(0);
  });

  it('chegou ao vendedor + nota lida → UM update, com guardas de transição', async () => {
    const { admin, updates } = fakeAdmin([base]);
    vi.mocked(fetch)
      .mockResolvedValueOnce(resp(200, { status: 'delivered', receiver_id: 123456, status_history: { date_delivered: '2026-11-23T14:57:00.000-04:00' } }))
      .mockResolvedValueOnce(resp(200, { invoice_number: 106, invoice_series: '1', attributes: { invoice_key: CHAVE }, items: [] }));
    await varrerRetornos(admin, 't', 'org-1', CONTA, 0, 10, AGORA);
    expect(updates).toHaveLength(1);
    expect(updates[0].patch).toMatchObject({ recebida_em: '2026-11-23T14:57:00.000-04:00', retorno_destino: 'vendedor',
      recebida_detectada_em: AGORA.toISOString(), nota_checada_em: AGORA.toISOString() });
    expect((updates[0].patch.nota_original as { chave: string }).chave).toBe(CHAVE);
    expect(updates[0].filtros).toEqual(['eq org_id=org-1', 'eq claim_id=501', 'is recebida_em=null', 'is retorno_checado_em=null', 'is nota_checada_em=null']);
    expect(vi.mocked(fetch).mock.calls.map((c) => String(c[0]))).toEqual([
      'https://api.mercadolibre.com/shipments/777',
      `https://api.mercadolibre.com/users/${CONTA}/invoices/orders/2000001`,
    ]);
  });

  it('sem shipment_id gravado: lê o return, grava o id; nota 404 marca checada uma vez só', async () => {
    const { admin, updates } = fakeAdmin([{ ...base, return_shipment_id: null }]);
    vi.mocked(fetch)
      .mockResolvedValueOnce(resp(200, { id: 9001, shipments: [{ type: 'return', shipment_id: 888 }] }))
      .mockResolvedValueOnce(resp(200, { status: 'ready_to_ship', status_history: {} }))
      .mockResolvedValueOnce(resp(404, {}));
    await varrerRetornos(admin, 't', 'org-1', CONTA, 0, 10, AGORA);
    expect(updates).toHaveLength(1);
    expect(updates[0].patch).toEqual({ return_shipment_id: 888, nota_checada_em: AGORA.toISOString() });
  });

  it('return cancelado → encerra sem GET de envio; ML 429/500 na nota → não marca nada (relê depois)', async () => {
    const { admin, updates } = fakeAdmin([{ ...base, return_status: 'cancelled' }]);
    vi.mocked(fetch).mockResolvedValue(resp(500, {}));
    await varrerRetornos(admin, 't', 'org-1', CONTA, 0, 10, AGORA);
    expect(updates).toHaveLength(1);
    expect(updates[0].patch).toEqual({ retorno_checado_em: AGORA.toISOString() });
    expect(vi.mocked(fetch).mock.calls.every((c) => String(c[0]).includes('/invoices/'))).toBe(true);
  });

  it('falha de rede num claim não derruba os outros nem lança', async () => {
    const { admin, updates } = fakeAdmin([{ ...base, claim_id: 1, nota_checada_em: 'x' }, { ...base, claim_id: 2, return_id: null }]);
    vi.mocked(fetch).mockRejectedValueOnce(new Error('rede')).mockResolvedValueOnce(resp(404, {}));
    const r = await varrerRetornos(admin, 't', 'org-1', CONTA, 0, 10, AGORA);
    expect(r.ultimo).toBe(2);
    expect(updates.map((u) => u.patch)).toEqual([{ nota_checada_em: AGORA.toISOString() }]);
  });
});
