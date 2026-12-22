// ADR-0230: o saldo a sacar não depende da data da venda, e o frete do envio é rateado com as irmãs já sacadas.
import { describe, expect, it } from 'vitest';
import { agruparPendentes, saldoPendente } from '@/lib/saldo-pendente';
import type { Venda } from '@/lib/faturamento';

const AGORA = Date.parse('2026-12-22T12:00:00Z');
function venda(over: Partial<Venda>): Venda {
  return {
    id: 'v1', order_id: 1, pack_id: null, status: 'paid', status_detail: null, date_closed: '2026-07-01T00:00:00Z',
    date_created: null, comprador_nick: 'c', comprador_nome: null, comprador_id: 1, uf: null, cidade: null,
    total_amount: 100, paid_amount: 100, sale_fee_total: 10, frete_vendedor: null, liquido: 90, estorno: null,
    money_release_date: '2026-07-20T00:00:00Z', sacado_em: null, sacado_por: null, atualizado_em: '2026-08-01T00:00:00Z',
    currency: 'BRL', shipping_id: null, shipping_status: null, shipping_substatus: null, shipping_logistic: null,
    tracking_number: null, is_publiai: true, tem_devolucao: false, itens: [], ...over,
  } as unknown as Venda;
}

describe('saldo pendente', () => {
  it('separa liberado e a liberar (que inclui o sem data); venda antiga conta', () => {
    const s = saldoPendente(agruparPendentes([
      venda({ id: 'a', order_id: 1 }),
      venda({ id: 'b', order_id: 2, liquido: 30, money_release_date: '2026-12-25T00:00:00Z' }),
      venda({ id: 'c', order_id: 3, liquido: 20, money_release_date: '2026-12-24T00:00:00Z' }),
      venda({ id: 'd', order_id: 4, liquido: 7, money_release_date: null }),
    ]), AGORA);
    expect(s).toEqual({ aSacar: 90, aLiberar: 57, semData: 7, proximaLiberacao: '2026-12-24T00:00:00Z' });
  });

  it('irmã já sacada entra no rateio do frete e sai do pedido', () => {
    const envio = { pack_id: 9, shipping_id: 5, frete_vendedor: 20, liquido: 70 };
    const pedidos = agruparPendentes([
      venda({ id: 'a', order_id: 1, ...envio }),
      venda({ id: 'b', order_id: 2, ...envio, sacado_em: '2026-08-01T00:00:00Z' }),
    ]);
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].vendaIds).toEqual(['a']);
    expect(pedidos[0].liquido).toBe(80); // 100 − 10 − metade do frete de 20
  });

  it('cancelada e sacada não formam pedido', () => {
    expect(agruparPendentes([
      venda({ id: 'a', status: 'cancelled' }), venda({ id: 'b', order_id: 2, sacado_em: '2026-08-01T00:00:00Z' }),
    ])).toEqual([]);
  });

  it('pack com parte retida conta inteiro em a liberar, na data da última', () => {
    const s = saldoPendente(agruparPendentes([
      venda({ id: 'a', order_id: 1, pack_id: 9 }),
      venda({ id: 'b', order_id: 2, pack_id: 9, money_release_date: '2026-12-25T00:00:00Z' }),
    ]), AGORA);
    expect(s.aSacar).toBe(0);
    expect(s.aLiberar).toBe(180);
  });
});
