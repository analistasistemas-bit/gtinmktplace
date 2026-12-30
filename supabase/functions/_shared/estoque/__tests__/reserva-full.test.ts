import { describe, expect, it, vi } from 'vitest';
import { confirmarPush, despacharPushReservas, lerPedidosPush, lerReservasFull, vendavel } from '../reserva-full';

type Linha = { org_id: string; codigo: string; codigo_pai: string; pedido_em: string; enfileirado_em: string | null; aplicado_em: string | null };
/** `envios_full_push` em memória, com os filtros honrados: a marcação condicional é a garantia. */
function banco(linhas: Linha[]) {
  const from = () => {
    const f: ((l: Linha) => boolean)[] = []; let patch: Partial<Linha> | null = null;
    const q: Record<string, unknown> = {
      select: () => q, order: () => q, range: () => q,
      update: (p: Partial<Linha>) => { patch = p; return q; },
      eq: (c: keyof Linha, v: unknown) => { f.push((l) => l[c] === v); return q; },
      is: (c: keyof Linha, v: unknown) => { f.push((l) => l[c] === v); return q; },
      in: (c: keyof Linha, v: unknown[]) => { f.push((l) => v.includes(l[c])); return q; },
      not: (c: keyof Linha, _o: string, v: string) => { f.push((l) => !v.includes(String(l[c]))); return q; },
      then: (ok: (v: unknown) => unknown) => {
        const a = linhas.filter((l) => f.every((g) => g(l)));
        if (patch) a.forEach((l) => Object.assign(l, patch));
        return Promise.resolve({ data: a.map((l) => ({ ...l })), error: null }).then(ok);
      },
    };
    return q;
  };
  return { from } as never;
}
const linha = (org_id: string, codigo: string, codigo_pai: string, enfileirado_em: string | null = null): Linha => ({ org_id, codigo, codigo_pai, pedido_em: 't1', enfileirado_em, aplicado_em: null });

describe('vendavel', () => {
  it('casa menos reservado, nunca negativo; sem reserva não mexe', () => {
    const r = new Map([['A', 4]]);
    expect([vendavel(r, 'A', 10), vendavel(r, 'A', 3), vendavel(r, 'B', 7)]).toEqual([6, 0, 7]);
  });
});

describe('lerReservasFull', () => {
  it('só plano aberto e reservado ou despachado, da org; erro lança', async () => {
    const chamadas: unknown[] = [];
    const montar = (r: unknown) => {
      const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(r).then(ok) };
      for (const m of ['select', 'eq', 'in', 'order', 'range']) q[m] = (...a: unknown[]) => { chamadas.push([m, ...a]); return q; };
      return { from: () => q } as never;
    };
    expect(await lerReservasFull(montar({ data: [{ codigo: 'A', quantidade: 2 }], error: null }), 'o1')).toEqual(new Map([['A', 2]]));
    expect(chamadas).toEqual(expect.arrayContaining([['eq', 'org_id', 'o1'], ['eq', 'aberto', true], ['in', 'envios_full.status', ['reservado', 'despachado']]]));
    await expect(lerReservasFull(montar({ data: null, error: { message: 'boom' } }), 'o1')).rejects.toThrow('boom');
  });
});

describe('lerReservasFull em páginas', () => {
  it('plano cancelado entre as páginas não faz outra reserva sumir', async () => {
    let l = Array.from({ length: 1001 }, (_, i) => ({ codigo: String(i).padStart(8, '0'), quantidade: 1 }));
    const from = () => {
      let min = '';
      const q: Record<string, unknown> = { gt: (_c: string, v: string) => { min = v; return q; } };
      for (const m of ['select', 'eq', 'in', 'order']) q[m] = () => q;
      q.range = async (de: number, ate: number) => {
        const data = l.filter((x) => x.codigo > min).slice(de, ate + 1);
        l = l.slice(1); // cancelado logo depois da leitura
        return { data, error: null };
      };
      return q;
    };
    expect((await lerReservasFull({ from } as never, 'o1')).has('00001000')).toBe(true);
  });
});

describe('confirmação do envio', () => {
  it('confirma só o pedido lido: reserva refeita no meio segue sem confirmação', async () => {
    const l = [linha('o1', 'A1', 'A', 'x'), linha('o1', 'A2', 'A', 'x')];
    const p = await lerPedidosPush(banco(l), 'o1', ['A1', 'A2']);
    l[1].pedido_em = 't2';
    await confirmarPush(banco(l), 'o1', p);
    expect(l.map((x) => !!x.aplicado_em)).toEqual([true, false]);
  });
  it('a reconciliação reenvia o que foi para a fila e nunca foi confirmado', async () => {
    const l = [linha('o1', 'A1', 'A', 'antes')];
    expect((await despacharPushReservas(banco(l), async () => 'm')).enfileirados).toBe(0);
    expect((await despacharPushReservas(banco(l), async () => 'm', { naoAplicados: true })).enfileirados).toBe(1);
    // com diferença de estoque aberta, só o que nunca foi para a fila
    const c = [linha('o1', 'A1', 'A', 'antes'), linha('o1', 'A2', 'A')];
    const enviar = vi.fn(async () => 'm');
    await despacharPushReservas(banco(c), enviar, { naoAplicados: true, comCaso: new Set(['o1|A']) });
    expect(enviar.mock.calls).toEqual([[expect.objectContaining({ skus: ['A2'] }), 'o1']]);
  });
});

describe('despacharPushReservas', () => {
  it('um job por produto, só com os SKUs pendentes da org, e marca como enfileirado', async () => {
    const l = [linha('o1', 'A1', 'A'), linha('o1', 'A2', 'A'), linha('o1', 'A3', 'A', 'antes'), linha('o1', 'B1', 'B'), linha('o2', 'C1', 'C')];
    const enfileirar = vi.fn(async () => 'm');
    expect(await despacharPushReservas(banco(l), enfileirar, { orgId: 'o1' })).toEqual({ enfileirados: 2, falhas: 0 });
    expect(enfileirar.mock.calls).toEqual([
      [{ org_id: 'o1', codigo_pai: 'A', canal_origem: null, skus: ['A1', 'A2'], reserva: true }, 'o1'],
      [{ org_id: 'o1', codigo_pai: 'B', canal_origem: null, skus: ['B1'], reserva: true }, 'o1'],
    ]);
    expect(l.filter((x) => !x.enfileirado_em).map((x) => x.codigo)).toEqual(['C1']);
  });
  it('fila fora do ar: segue pendente e não trava os outros produtos', async () => {
    const l = [linha('o1', 'A1', 'A'), linha('o1', 'B1', 'B')];
    const r = await despacharPushReservas(banco(l), async (j) => { if (j.codigo_pai === 'A') throw new Error('caiu'); return 'm'; });
    expect([r, l.map((x) => !!x.enfileirado_em)]).toEqual([{ enfileirados: 1, falhas: 1 }, [false, true]]);
  });
  it('reserva mudada enquanto enfileirava continua pendente; org arquivada fica fora', async () => {
    const l = [linha('o1', 'A1', 'A'), linha('o9', 'Z1', 'Z')];
    await despacharPushReservas(banco(l), async () => { l[0].pedido_em = 't2'; return 'm'; }, { foraOrgs: '(o9)' });
    expect(l.map((x) => x.enfileirado_em)).toEqual([null, null]);
  });
});
