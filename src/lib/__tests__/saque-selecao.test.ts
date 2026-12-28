import { describe, expect, it } from 'vitest';
import type { Pedido } from '../pedidos-faturamento';
import type { Venda } from '../faturamento';
import { agruparPorPedido } from '../pedidos-faturamento';
import {
  selecionarPedidosFaturaveis,
  idsDaAcao,
  digitalDoPedido,
} from '../saque-selecao';

function pedido(chave: string, faturavel = true): Pedido {
  return {
    chave,
    isPack: false,
    orderIds: [Number(chave)],
    vendaIds: [chave],
    data: null,
    comprador_id: null,
    comprador_nick: null,
    comprador_nome: `Comprador ${chave}`,
    status: faturavel ? 'paid' : 'cancelled',
    statusDetail: null,
    shipping_status: null,
    shipping_substatus: null,
    shipping_logistic: null,
    uf: null,
    cidade: null,
    unidades: 1,
    unidadesFaturaveis: 1,
    bruto: 10,
    brutoFaturavel: faturavel ? 10 : 0,
    frete: null, freteDevolucao: 0, perdaDevolucao: 0,
    estorno: faturavel ? 0 : 10,
    liquido: faturavel ? 8 : 0,
    imposto: faturavel ? 1 : 0,
    markup: null,
    custo: null,
    comissao: 0,
    rastreio: null,
    temMembrosSemDataLiberacao: false,
    money_release_date: null,
    sacado_em: null,
    sacado_por: null,
    faturavel,
    tem_devolucao: !faturavel,
    ehKit: false,
    itens: [],
    is_publiai: true,
  };
}

describe('seleção global do saque', () => {
  it('seleciona todos os faturáveis do filtro, inclusive além da primeira página, e desmarca o mesmo universo', () => {
    const pedidos = [
      ...Array.from({ length: 51 }, (_, i) => pedido(String(i + 1))),
      pedido('52', false),
    ];

    const selecionados = selecionarPedidosFaturaveis(new Map(), pedidos, true, (p) => `d${p.chave}`);
    expect(selecionados.size).toBe(51);
    expect(selecionados.get('51')).toBe('d51'); // digital do pedido no clique (versão da marcação)
    expect(selecionados.has('52')).toBe(false);

    expect(selecionarPedidosFaturaveis(selecionados, pedidos, false, () => '').size).toBe(0);
  });

});

const AGORA = Date.parse('2026-12-06T15:00:00Z');
const v = (over: Partial<Venda>): Venda => ({
  id: 'x', order_id: 1, pack_id: null, status: 'paid', status_detail: null,
  date_closed: '2026-12-01T12:00:00Z', date_created: null, comprador_id: null, comprador_nick: null,
  comprador_nome: null, total_amount: 100, paid_amount: null, sale_fee_total: 0, frete_vendedor: null, liquido: 80,
  estorno: null, money_release_date: '2026-12-02T00:00:00Z', sacado_em: null, sacado_por: null, currency: 'BRL',
  shipping_id: null, shipping_status: null, shipping_substatus: null, shipping_logistic: null, tracking_number: null,
  is_publiai: false, tem_devolucao: false, uf: null, cidade: null, itens: [], atualizado_em: '2026-12-01T12:00:00Z',
  ...over,
});
const porId = (vs: Venda[]) => new Map(vs.map((x) => [x.id, x]));

describe('ids por venda e por ação (espelham as travas das RPCs)', () => {
  it('pack misto: registrar manda só a venda faturável liberada; a cancelada fica fora', () => {
    const vs = [v({ id: 'a', order_id: 1, pack_id: 9 }), v({ id: 'b', order_id: 2, pack_id: 9, status: 'cancelled' })];
    const [p] = agruparPorPedido(vs);
    expect(idsDaAcao(p, porId(vs), 'registrar', AGORA)).toEqual({ ids: ['a'], parcial: false });
  });

  it('pack parcialmente sacado: registrar manda só a pendente e marca parcial', () => {
    const vs = [
      v({ id: 'a', order_id: 1, pack_id: 9, sacado_em: '2026-12-03T00:00:00Z' }),
      v({ id: 'b', order_id: 2, pack_id: 9 }),
    ];
    const [p] = agruparPorPedido(vs);
    expect(idsDaAcao(p, porId(vs), 'registrar', AGORA)).toEqual({ ids: ['b'], parcial: true });
  });

  it('registrar ignora venda ainda não liberada; desfazer ignora cancelada com sacado_em legado', () => {
    const futura = [v({ id: 'a', money_release_date: '2026-12-20T00:00:00Z' })];
    expect(idsDaAcao(agruparPorPedido(futura)[0], porId(futura), 'registrar', AGORA).ids).toEqual([]);
    const vs = [
      v({ id: 'a', order_id: 1, pack_id: 9, sacado_em: '2026-12-03T00:00:00Z' }),
      v({ id: 'b', order_id: 2, pack_id: 9, status: 'cancelled', sacado_em: '2026-12-03T00:00:00Z' }),
    ];
    expect(idsDaAcao(agruparPorPedido(vs)[0], porId(vs), 'desfazer', AGORA)).toEqual({ ids: ['a'], parcial: false });
  });
});

describe('digital do pedido por conteúdo', () => {
  const base = [v({ id: 'a', order_id: 1, pack_id: 9 }), v({ id: 'b', order_id: 2, pack_id: 9 })];
  const dig = (vs: Venda[]) => digitalDoPedido(agruparPorPedido(vs)[0], porId(vs));
  it('bump só de atualizado_em não muda a digital', () => {
    expect(dig(base.map((x) => ({ ...x, atualizado_em: '2026-12-06T14:00:00Z' })))).toBe(dig(base));
  });
  it('liquido, sacado_em, liberação, estorno, status ou membro novo mudam', () => {
    const d = dig(base);
    expect(dig([{ ...base[0], liquido: 70 }, base[1]])).not.toBe(d);
    expect(dig([{ ...base[0], sacado_em: '2026-12-06T00:00:00Z' }, base[1]])).not.toBe(d);
    expect(dig([{ ...base[0], money_release_date: null }, base[1]])).not.toBe(d);
    expect(dig([{ ...base[0], estorno: 5 }, base[1]])).not.toBe(d);
    expect(dig([{ ...base[0], status: 'cancelled' }, base[1]])).not.toBe(d);
    expect(dig([...base, v({ id: 'c', order_id: 3, pack_id: 9 })])).not.toBe(d);
  });
  it('projeção exibida: comprador, data e líquido mostrado mudam a digital', () => {
    const d = dig(base);
    expect(dig([{ ...base[0], comprador_nome: 'Outra' }, base[1]])).not.toBe(d);
    expect(dig(base.map((x) => ({ ...x, date_closed: '2026-11-30T12:00:00Z' })))).not.toBe(d);
    const [p] = agruparPorPedido(base);
    expect(digitalDoPedido({ ...p, imposto: p.imposto + 1 }, porId(base))).not.toBe(d);
  });
});
