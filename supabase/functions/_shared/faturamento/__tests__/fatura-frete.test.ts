import { describe, expect, it, vi } from 'vitest';
import { lerFaturas, resumirFatura, type DepsFatura, type EnvioPendente } from '../fatura-frete.ts';

const lanc = (id: number, tipo: string, valor: number) => ({ charge_info: { detail_id: id, detail_sub_type: tipo, detail_amount: valor } });
const pedido = (order: number, ...details: unknown[]) => ({ order_id: order, details });

const envio = (org: string, ...order_ids: number[]): EnvioPendente => ({ org_id: org, envio: order_ids[0] * 10, order_ids });

describe('resumirFatura', () => {
  it('soma o envio inteiro: o lançamento vem pendurado em um só pedido do pack (caso real)', () => {
    const body = { results: [pedido(1, lanc(10, 'CVVML', 4.33)), pedido(2, lanc(20, 'CXDE', 41.41), lanc(21, 'BXDE', 41.41))] };
    expect(resumirFatura([envio('o', 1, 2)], body)).toEqual([{ envio: 10, order_ids: [1, 2], cobrado: 41.41, cancelado: 41.41, devolucao: 0 }]);
  });
  it('tarifa de devolução, menos o cancelamento dela', () => {
    const body = { results: [pedido(1, lanc(1, 'CXDE', 20.85), lanc(2, 'CXDED', 29.79), lanc(3, 'BXDED', 9.79))] };
    expect(resumirFatura([envio('o', 1)], body)).toEqual([{ envio: 10, order_ids: [1], cobrado: 20.85, cancelado: 0, devolucao: 20 }]);
  });
  it('mesmo lançamento repetido em dois pedidos conta uma vez', () => {
    const body = { results: [pedido(1, lanc(1, 'CXDE', 10)), pedido(2, lanc(1, 'CXDE', 10))] };
    expect(resumirFatura([envio('o', 1, 2)], body)[0].cobrado).toBe(10);
  });
  it('pedido lido sem frete = zero; pedido ausente da resposta = desconhecido', () => {
    const body = { results: [pedido(1, lanc(1, 'CVVML', 5)), pedido(2)] };
    expect(resumirFatura([envio('o', 1), envio('o', 2, 3)], body)).toEqual([
      { envio: 10, order_ids: [1], cobrado: 0, cancelado: 0, devolucao: 0 },
      { envio: 20, order_ids: [2, 3], cobrado: null, cancelado: null, devolucao: null },
    ]);
  });
});

/** Fila em memória: o que é gravado sai da fila, como no banco. */
function montar(fila: EnvioPendente[], resposta: DepsFatura['fatura'], token: DepsFatura['token'] = async () => 't') {
  const gravados: unknown[] = [], falhas: number[] = [];
  const deps: DepsFatura = {
    async pendentes(excluir) {
      const org = fila.find((e) => !excluir.includes(e.org_id))?.org_id;
      return fila.filter((e) => e.org_id === org);
    },
    token,
    fatura: vi.fn(resposta),
    async gravar(org, linhas, falha) {
      if (falha) falhas.push(...linhas.map((l) => l.envio)); else gravados.push(...linhas.map((l) => ({ org, ...l })));
      const ids = new Set(linhas.flatMap((l) => l.order_ids));
      fila = fila.filter((e) => !e.order_ids.some((id) => ids.has(id)));
    },
  };
  return { deps, gravados, falhas };
}
const vazia = async (_t: string, ids: number[]) => ({ status: 200, body: { results: ids.map((id) => pedido(id)) } });

describe('lerFaturas', () => {
  it('até 20 pedidos por chamada, sem partir um envio', async () => {
    const { deps } = montar([envio('a', ...Array.from({ length: 15 }, (_, i) => i + 1)), envio('a', ...Array.from({ length: 6 }, (_, i) => i + 100))], vazia);
    expect(await lerFaturas(deps)).toEqual({ chamadas: 2, envios: 2, limite: false });
    expect(vi.mocked(deps.fatura).mock.calls.map((c) => c[1].length)).toEqual([15, 6]);
  });
  it('no máximo 4 chamadas por rodada', async () => {
    const { deps } = montar(Array.from({ length: 10 }, (_, k) => envio('a', ...Array.from({ length: 20 }, (_, i) => k * 100 + i))), vazia);
    expect((await lerFaturas(deps)).chamadas).toBe(4);
  });
  it.each([
    { status: 429, body: null },
    { status: 400, body: { message: 'Error getting data from [REPORTING_CORE_API][ML_DETAILS_BY_ORDER][429]' } },
  ])('limite do ML ($status): para a rodada sem gravar', async (r) => {
    const { deps, gravados } = montar([envio('a', 1), envio('b', 2)], async () => r);
    expect(await lerFaturas(deps)).toEqual({ chamadas: 1, envios: 0, limite: true });
    expect(gravados).toEqual([]);
  });
  it('loja sem token não trava as outras', async () => {
    const { deps, gravados } = montar([envio('a', 1), envio('b', 2)], vazia, async (o) => (o === 'a' ? null : 't'));
    await lerFaturas(deps);
    expect(gravados).toEqual([{ org: 'b', envio: 20, order_ids: [2], cobrado: 0, cancelado: 0, devolucao: 0 }]);
  });
  it('403 ou 500: pula a loja sem marcar como lida', async () => {
    for (const status of [401, 403, 408, 500]) {
      const { deps, gravados, falhas } = montar([envio('a', 1), envio('b', 2)], async (_t, ids) => (ids[0] === 1 ? { status, body: null } : vazia('', ids)));
      await lerFaturas(deps);
      expect(gravados).toHaveLength(1);
      expect(falhas).toEqual([10]); // adiada no banco: não gasta a chamada da próxima rodada
    }
  });
  it('pedido sem `details` não é zero confirmado', () => {
    expect(resumirFatura([envio('o', 1)], { results: [{ order_id: 1 }] })[0].cobrado).toBeNull();
  });
  it('timeout em uma loja: conta a chamada e segue para as outras', async () => {
    const { deps, gravados } = montar([envio('a', 1), envio('b', 2)], async (_t, ids) => { if (ids[0] === 1) throw new Error('TimeoutError'); return vazia('', ids); });
    expect(await lerFaturas(deps)).toEqual({ chamadas: 2, envios: 1, limite: false });
    expect(gravados).toHaveLength(1);
  });
  it('envio com mais de 20 pedidos: páginas de 20, somadas antes de gravar', async () => {
    const ids = Array.from({ length: 21 }, (_, i) => i + 1);
    const { deps, gravados } = montar([envio('a', ...ids)], async (_t, l) => ({ status: 200, body: { results: l.map((id) => (id === 1 ? pedido(1, lanc(1, 'CXDE', 10)) : id === 21 ? pedido(21, lanc(2, 'BXDE', 4)) : pedido(id))) } }));
    expect(await lerFaturas(deps)).toEqual({ chamadas: 2, envios: 1, limite: false });
    expect(gravados).toEqual([{ org: 'a', envio: 10, order_ids: ids, cobrado: 10, cancelado: 4, devolucao: 0 }]);
  });
  it('envio com mais de 80 pedidos: registra, adia e a fila anda', async () => {
    const { deps, gravados } = montar([envio('a', ...Array.from({ length: 81 }, (_, i) => i + 100)), envio('a', 1)], vazia);
    expect(await lerFaturas(deps)).toEqual({ chamadas: 1, envios: 1, limite: false });
    expect(gravados).toHaveLength(2);
  });
  it('envio grande que não cabe no resto da rodada fica para a próxima', async () => {
    const lote = (base: number, n: number) => Array.from({ length: n }, (_, i) => base + i);
    const { deps } = montar([envio('a', ...lote(100, 60)), envio('a', ...lote(300, 60))], vazia);
    expect(await lerFaturas(deps)).toEqual({ chamadas: 3, envios: 1, limite: false });
  });
  it('lote recusado (400 comum): marca como tentado, sem valor, para não prender a fila', async () => {
    const { deps, gravados } = montar([envio('a', 1)], async () => ({ status: 400, body: { message: 'bad' } }));
    await lerFaturas(deps);
    expect(gravados).toEqual([{ org: 'a', envio: 10, order_ids: [1], cobrado: null, cancelado: null, devolucao: null }]);
  });
  it('200 sem `results` não é fatura vazia: pula sem gravar', async () => {
    const { deps, gravados } = montar([envio('a', 1)], async () => ({ status: 200, body: {} }));
    await lerFaturas(deps);
    expect(gravados).toEqual([]);
  });
});
