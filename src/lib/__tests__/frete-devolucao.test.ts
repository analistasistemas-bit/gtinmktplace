// ADR-0231: frete de venda devolvida confirmado na fatura do ML. Os números do 1º caso são de um pack real.
import { describe, it, expect } from 'vitest';
import { calcularResumo, perdasDeDevolucao, ratearLiquidoPorFrete, ratearPorValor, type AliquotaResolver, type CustoResolver } from '../resumo-vendas';
import { agruparPorPedido, calcularKpisPedidos, totaisFinanceiro } from '../pedidos-faturamento';
import { cascataDoPedido } from '../cascata-pedido';
import { montarDetalheVendas } from '../detalhe-vendas';
import { agregarPorSku, metricas, somarAcumuladores } from '../vendas-sku';
import { lucroDoPeriodo, resultadoCarrinho, resultadoPorItem, topPorLucro, type ResultadoItem } from '../../../supabase/functions/_shared/notificacoes/gerencial/resultado';
import { selecionarEstoqueAcabando } from '../../../supabase/functions/_shared/notificacoes/gerencial/estoque-acabando';
import { liquidoDasLiberadas } from '../../../supabase/functions/_shared/faturamento/liberacao';
import { agruparPendentes } from '../saldo-pendente';
import { linhasCascata } from '../relatorio-mensal-ui';
import { calcularMes, diario, kpisDoPeriodo, serieMensal, temMovimento, topFamilias } from '../../../supabase/functions/_shared/platform-admin/monthly-report';
import { montarMapasCusto } from '../../../supabase/functions/_shared/platform-admin/sales-costs';
import type { Venda, VendaItem } from '../faturamento';

const item = (over: Partial<VendaItem>): VendaItem => ({
  id: 'i', ml_item_id: 'X', variation_id: null, titulo: 't', codigo: 'SKU', cor: null,
  ean: null, quantity: 1, unit_price: 100, sale_fee: 0, is_publiai: true, ...over,
});
const venda = (over: Partial<Venda>): Venda => ({
  id: 'x', order_id: 1, pack_id: null, status: 'paid', status_detail: null,
  date_closed: '2026-12-11T19:48:00Z', date_created: '2026-12-11T19:48:00Z',
  comprador_id: null, comprador_nick: null, comprador_nome: null, total_amount: 0, paid_amount: null,
  sale_fee_total: 0, frete_vendedor: null, liquido: null, estorno: null, money_release_date: null,
  sacado_em: null, sacado_por: null, currency: 'BRL', shipping_id: 9, shipping_status: 'delivered',
  shipping_substatus: null, shipping_logistic: null, tracking_number: null, is_publiai: true,
  tem_devolucao: false, uf: 'SP', cidade: null, itens: [], atualizado_em: '2026-12-24T00:00:00Z', ...over,
});

const custo: CustoResolver = (it) => it.custo_congelado ?? null;
const aliq: AliquotaResolver = () => 4;
const janela = { desde: '2026-12-01T00:00:00Z', ate: '2026-12-31T00:00:00Z' };

/** Uma order por peça, todas no mesmo envio de frete 41,41. */
const order = (n: number, preco: number, cupom: number, fee: number, status: string, fatura: Partial<Venda>, custoUn = 14.99) => venda({
  id: `v${n}`, order_id: n, pack_id: 77, status, total_amount: preco, cupom_vendedor: cupom, sale_fee_total: fee, frete_vendedor: 41.41,
  liquido: Math.round((preco - cupom - fee - 41.41) * 100) / 100, tem_devolucao: status === 'cancelled',
  itens: [item({ id: `i${n}`, unit_price: preco, cupom_vendedor: cupom, sale_fee: fee, custo_congelado: custoUn })], ...fatura,
});
const packReal = (fatura: Partial<Venda>) => [
  order(1, 39.12, 0.5, 5.41, 'paid', fatura), order(2, 39.12, 0.5, 5.41, 'paid', fatura),
  order(3, 36.95, 0.47, 5.11, 'cancelled', fatura), order(4, 36.95, 0.49, 5.1, 'cancelled', fatura),
  order(5, 36.95, 0.47, 5.11, 'cancelled', fatura), order(6, 44.75, 0.57, 3.18, 'cancelled', fatura, 20.5),
];
const CANCELADO = { frete_fatura: { cobrado: 41.41, cancelado: 41.41, devolucao: 0, com_venda: false } };

/** Cascata com `ajustes` sem o sinal de −0 do arredondamento. */
const cascata = (p: Parameters<typeof cascataDoPedido>[0]) => { const c = cascataDoPedido(p); return { ...c, ajustes: c.ajustes + 0 }; };

/** O mesmo lucro calculado pelos seis caminhos do sistema. */
function lucros(vs: Venda[]) {
  const pedidos = agruparPorPedido(vs, custo, undefined, undefined, aliq);
  const d = montarDetalheVendas(vs, custo, undefined, aliq);
  const sku = metricas(somarAcumuladores(agregarPorSku(pedidos, janela, new Map(), new Set()).map((l) => l.acc)));
  const ctx = {
    maps: montarMapasCusto([]), custosOk: true, configOk: true,
    rates: { nacional: 4, importado: 4, ufEmpresa: null, internaPct: null, vigencias: [] },
  };
  return {
    resumo: calcularResumo(vs, custo, undefined, Date.now(), aliq).lucro,
    cascata: Math.round(pedidos.reduce((s, p) => s + (cascataDoPedido(p).margem ?? 0), 0) * 100) / 100,
    detalhe: Math.round((d.app.lucro + d.externo.lucro) * 100) / 100,
    sku: sku.lucro,
    gerencialPerda: lucroDoPeriodo(resultadoPorItem(vs, ctx), true),
  };
}

describe('devolução parcial (ADR-0231)', () => {
  it('sem fatura lida, mantém a conta antiga', () => {
    const p = agruparPorPedido(packReal({}), custo, undefined, undefined, aliq)[0];
    expect(cascataDoPedido(p).margem).toBe(-8.05);
    expect(p.frete).toBe(41.41);
  });

  it('frete de ida cancelado na fatura: lucro 33,36, igual em todas as telas', () => {
    const vs = packReal(CANCELADO);
    const p = agruparPorPedido(vs, custo, undefined, undefined, aliq)[0];
    const c = cascata(p);
    expect(c).toMatchObject({ frete: 0, freteDevolucao: 0, ajustes: 0, recebido: 66.42, margem: 33.36 });
    expect(Math.round(c.markup! * 100)).toBe(111);
    const l = lucros(vs);
    expect([l.resumo, l.cascata, l.detalhe, l.sku]).toEqual([33.36, 33.36, 33.36, 33.36]);
  });

  it('tarifa de devolução soma ao frete de ida, uma vez por envio', () => {
    const vs = packReal({ frete_fatura: { cobrado: 41.41, cancelado: 0, devolucao: 10, com_venda: false } });
    const c = cascata(agruparPorPedido(vs, custo, undefined, undefined, aliq)[0]);
    expect(c).toMatchObject({ frete: 41.41, freteDevolucao: 10, ajustes: 0, margem: -18.05 });
  });

  it('fatura maior que o frete do app: usa a proporção cancelada, não o valor da fatura', () => {
    const v = { id: 'a', total_amount: 100, sale_fee_total: 10, frete_vendedor: 20, liquido: 70 };
    const cheio = ratearLiquidoPorFrete([venda({ ...v, frete_fatura: { cobrado: 50, cancelado: 0, devolucao: 0, com_venda: false } })]);
    expect(cheio.get('a')?.liquido ?? 70).toBe(70);
    const metade = ratearLiquidoPorFrete([venda({ ...v, frete_fatura: { cobrado: 50, cancelado: 25, devolucao: 0, com_venda: false } })]);
    expect(metade.get('a')).toEqual({ liquido: 80, frete: 10, devolucao: 0 });
  });

  it('venda sozinha com tarifa de devolução (reembolso parcial) também desconta', () => {
    const r = ratearLiquidoPorFrete([venda({ id: 'a', status: 'partially_refunded', total_amount: 100, sale_fee_total: 10,
      frete_vendedor: 20, liquido: 70, frete_fatura: { cobrado: 20, cancelado: 0, devolucao: 15, com_venda: false } })]);
    expect(r.get('a')).toEqual({ liquido: 55, frete: 20, devolucao: 15 });
  });
});

describe('devolução total (ADR-0231)', () => {
  const boa = venda({ id: 'boa', order_id: 50, shipping_id: 50, total_amount: 100, sale_fee_total: 10, frete_vendedor: 10, liquido: 80,
    itens: [item({ id: 'ib', custo_congelado: 30, sale_fee: 10 })] });
  const devolvida = (f: Partial<Venda>) => venda({ id: 'dev', order_id: 60, shipping_id: 60, status: 'cancelled', total_amount: 60,
    sale_fee_total: 6, frete_vendedor: 9.15, liquido: 44.85, tem_devolucao: true, money_release_date: '2026-12-20T00:00:00Z',
    itens: [item({ id: 'id', unit_price: 60, custo_congelado: 20 })], ...f });
  const PERDA = { frete_fatura: { cobrado: 9.15, cancelado: 0, devolucao: 13.07, com_venda: false } };

  it('perda = frete de ida + tarifa de devolução, em todas as telas', () => {
    const vs = [boa, devolvida(PERDA)];
    const l = lucros(vs);
    // venda boa: 80 − 4 de imposto − 30 de custo = 46; perda 22,22.
    expect([l.resumo, l.cascata, l.detalhe, l.sku]).toEqual([23.78, 23.78, 23.78, 23.78]);
  });

  it('resumo gerencial desconta a mesma perda', () => {
    const semPerda = lucros([boa, devolvida({})]).gerencialPerda;
    const comPerda = lucros([boa, devolvida(PERDA)]).gerencialPerda;
    if (semPerda.itensComLucro === 0) expect(comPerda.lucro).toBe(-22.22);
    else expect(comPerda.lucro).toBeCloseTo(semPerda.lucro! - 22.22, 2);
  });

  it('não mexe em bruto, líquido nem no saldo a sacar', () => {
    const antes = calcularResumo([boa, devolvida({})], custo, undefined, Date.now(), aliq);
    const depois = calcularResumo([boa, devolvida(PERDA)], custo, undefined, Date.now(), aliq);
    for (const k of ['bruto', 'liquido', 'descontos', 'liberado', 'aLiberar', 'aSacar', 'pedidos'] as const) expect(depois[k]).toBe(antes[k]);
    expect(depois.perdaDevolucoes).toBe(22.22);
    const p = agruparPorPedido([devolvida(PERDA)], custo, undefined, undefined, aliq)[0];
    expect(p.liquido).toBe(0);
    expect(cascata(p)).toMatchObject({ frete: 0, freteDevolucao: 0, recebido: 0, ajustes: 0, perdaDevolucao: 22.22, margem: -22.22 });
  });

  it('markup agregado igual entre Faturamento, Financeiro e resumo', () => {
    const vs = [boa, devolvida(PERDA)];
    const pedidos = agruparPorPedido(vs, custo, undefined, undefined, aliq);
    const esperado = 23.78 / 30;
    expect(calcularKpisPedidos(pedidos).markup).toBeCloseTo(esperado, 6);
    expect(totaisFinanceiro(pedidos).markup).toBeCloseTo(esperado, 6);
    expect(calcularResumo(vs, custo, undefined, Date.now(), aliq).markup).toBeCloseTo(esperado, 6);
  });

  it('cancelada antes do envio: cotação sem cobrança na fatura não vira perda', () => {
    const v = devolvida({ frete_vendedor: 122.5, frete_fatura: { cobrado: 0, cancelado: 0, devolucao: 0, com_venda: false } });
    expect(perdasDeDevolucao([v]).size).toBe(0);
    expect(perdasDeDevolucao([devolvida({})]).size).toBe(0);
  });

  it('frete cancelado por inteiro e sem tarifa: perda zero', () => {
    expect(perdasDeDevolucao([devolvida({ frete_fatura: { cobrado: 9.15, cancelado: 9.15, devolucao: 0, com_venda: false } })]).size).toBe(0);
  });

  it('pack todo devolvido: a perda conta uma vez e fecha no centavo', () => {
    const vs = [1, 2, 3].map((n) => devolvida({ id: `d${n}`, order_id: n, pack_id: 8, shipping_id: 8, frete_vendedor: 10, frete_fatura: { cobrado: 10, cancelado: 0, devolucao: 0, com_venda: false } }));
    const soma = [...perdasDeDevolucao(vs).values()].reduce((s, x) => s + x, 0);
    expect(Math.round(soma * 100) / 100).toBe(10);
  });
});

describe('achados da revisão (ADR-0231)', () => {
  const PERDA = { frete_fatura: { cobrado: 20, cancelado: 0, devolucao: 5, com_venda: false } };
  const paga = (over: Partial<Venda> = {}) => venda({ id: 'p', order_id: 1, pack_id: 7, shipping_id: 1, total_amount: 100, sale_fee_total: 10,
    frete_vendedor: 10, liquido: 80, itens: [item({ id: 'ip', custo_congelado: 30, codigo: 'A' })], ...over });
  const cancelada = (over: Partial<Venda> = {}) => venda({ id: 'c', order_id: 2, pack_id: 7, shipping_id: 2, status: 'cancelled', total_amount: 100,
    frete_vendedor: 20, itens: [item({ id: 'ic', custo_congelado: 30, codigo: 'A' })], ...PERDA, ...over });

  it('irmão pago fora do recorte: a cancelada não vira devolução total', () => {
    const comVenda = { frete_fatura: { ...PERDA.frete_fatura, com_venda: true } };
    expect(perdasDeDevolucao([cancelada(comVenda)]).size).toBe(0);
    expect(perdasDeDevolucao([cancelada(comVenda), cancelada({ id: 'd', order_id: 3, frete_fatura: null })]).size).toBe(0);
    expect(perdasDeDevolucao([cancelada()]).get('c')).toBe(25);
  });

  it('só a irmã cancelada com a fatura à mão: cascata e líquido usam o mesmo frete', () => {
    const vs = [paga({ frete_vendedor: 20, liquido: 70 }), paga({ id: 'c', order_id: 2, status: 'cancelled', frete_vendedor: 20,
      frete_fatura: { cobrado: 20, cancelado: 20, devolucao: 0, com_venda: true } })];
    expect(cascata(agruparPorPedido(vs, custo, undefined, undefined, () => null)[0])).toMatchObject({ frete: 0, ajustes: 0, recebido: 90 });
  });

  it('tarifa de centavos entre pedidos pagos: nenhuma parte negativa', () => {
    const vs = [1, 2, 3, 4].map((n) => paga({ id: `p${n}`, order_id: n, frete_vendedor: 0, frete_fatura: { cobrado: 0, cancelado: 0, devolucao: 0.02, com_venda: true } }));
    expect([...ratearLiquidoPorFrete(vs).values()].map((x) => x.devolucao)).toEqual([0.01, 0.01, 0, 0]);
  });

  it('pack com um envio pago e outro devolvido: líquido preservado, perda abaixo dele', () => {
    const p = agruparPorPedido([paga(), cancelada()], custo, undefined, undefined, () => null)[0];
    expect(cascata(p)).toMatchObject({ frete: 10, freteDevolucao: 0, ajustes: 0, recebido: 80, perdaDevolucao: 25, margem: 25 });
  });

  it('pack com dois envios pagos: soma o frete dos dois', () => {
    const p = agruparPorPedido([paga(), paga({ id: 'q', order_id: 3, shipping_id: 3, frete_vendedor: 20, liquido: 70 })], custo, undefined, undefined, () => null)[0];
    expect(cascata(p)).toMatchObject({ frete: 30, ajustes: 0, recebido: 150 });
  });

  it('order sem envio nem pack usa a fatura lida', () => {
    const v = paga({ pack_id: null, shipping_id: null, frete_vendedor: 20, liquido: 70, frete_fatura: { cobrado: 20, cancelado: 20, devolucao: 0, com_venda: false } });
    expect(ratearLiquidoPorFrete([v]).get('p')).toEqual({ liquido: 90, frete: 0, devolucao: 0 });
  });

  it('rateio em centavos: nenhuma parte negativa e soma exata', () => {
    expect(ratearPorValor(0.02, [1, 1, 1, 1])).toEqual([0.01, 0.01, 0, 0]);
    expect(ratearPorValor(10, [1, 1, 1])).toEqual([3.34, 3.33, 3.33]);
    expect(ratearPorValor(5, [])).toEqual([]);
  });

  it('SKU só com devoluções mostra a perda; sem custo cadastrado continua sem lucro', () => {
    const acc = somarAcumuladores(agregarPorSku(agruparPorPedido([cancelada()], custo), janela, new Map(), new Set()).map((l) => l.acc));
    expect(metricas(acc)).toMatchObject({ lucro: -25, markup: null });
    expect(metricas({ ...acc, itensSemCusto: 1 }).lucro).toBeNull();
  });

  const ri = (over: Partial<ResultadoItem>): ResultadoItem => ({ orderId: 1, packChave: '1', codigo: 'A', titulo: 'A', quantidade: 1, venda: 100,
    liquido: 80, imposto: 0, impostoOk: true, custo: 40, custoEstimado: false, faturavel: true, freteNaoLido: false, lucro: 40, ...over });
  const devolvido = ri({ orderId: 2, faturavel: false, lucro: null, perda: 25 });

  it('carrinho e rankings do Telegram descontam a perda', () => {
    expect(resultadoCarrinho([ri({}), devolvido], true)).toMatchObject({ lucro: 15, markup: 15 / 40 });
    expect(topPorLucro([devolvido, ri({})], 5)).toEqual([{ titulo: 'A', lucro: 15 }]);
    const dias = new Map([1, 3, 4].map((n) => [n, `2026-12-1${n}T12:00:00Z`]));
    const cat = new Map([['A', { codigo: 'A', estoque: 0, ehKit: false, nome: 'A', nomeFamilia: null }]]);
    const r = selecionarEstoqueAcabando([devolvido, ri({}), ri({ orderId: 3 }), ri({ orderId: 4 })], dias, cat, '2026-12-15T00:00:00Z');
    expect(r[0].lucro30).toBe(95);
  });

  it('relatório mensal: família, dia e mês só com devolução', () => {
    const fam = topFamilias([ri({}), devolvido], new Map([['A', { codigoPai: 'PAI', nomeFamilia: 'F' }]]));
    expect(fam.rows[0]).toMatchObject({ profit_cents: 1500, gross_cents: 10000, units: 1 });
    const vs = [paga({ id: 'a', order_id: 1 }), cancelada({ id: 'b', order_id: 2 })];
    const ads = [{ dia: '2026-12-11', cost: 5 }] as unknown as Parameters<typeof diario>[4];
    const d = diario('2026-12', vs, [ri({}), devolvido], [], ads, new Date('2026-12-28T12:00:00Z'));
    expect(d.find((x) => x.day === '2026-12-11')!.profit_after_ads_cents).toBe(1000);
    const ctx = { maps: montarMapasCusto([]), custosOk: true, configOk: true, rates: { nacional: 4, importado: 4, ufEmpresa: null, internaPct: null, vigencias: [] } };
    expect(calcularMes([cancelada()], ctx, new Date()).componentes).toMatchObject({ profit_cents: -2500, excluded_items: 0 });
    const soDev = diario('2026-12', [cancelada()], [devolvido], [], ads, new Date('2026-12-28T12:00:00Z'));
    expect(soDev.find((x) => x.day === '2026-12-11')!.profit_after_ads_cents).toBe(-3000);
    const mes = calcularMes([cancelada()], ctx, new Date()).componentes;
    expect(serieMensal([{ month: '2026-12', componentes: mes, unavailable_reason: null }], new Map())).toHaveLength(1);
  });

  it('fila de saque: com a irmã já sacada, o pedido mostra só a parte dele do frete', () => {
    const f = { frete_vendedor: 20, liquido: 70, frete_fatura: { cobrado: 20, cancelado: 0, devolucao: 10, com_venda: true } };
    const p = agruparPendentes([paga(f), paga({ id: 'q', order_id: 3, sacado_em: '2026-12-20T00:00:00Z', ...f })], custo, undefined, undefined, () => null)[0];
    expect(cascata(p)).toMatchObject({ frete: 10, freteDevolucao: 5, ajustes: 0, recebido: 75 });
  });

  it('relatório mensal: a perda aparece na cascata e a conta fecha', () => {
    const ctx = { maps: montarMapasCusto([]), custosOk: true, configOk: true, rates: { nacional: 0, importado: 0, ufEmpresa: null, internaPct: null, vigencias: [] } };
    const k = kpisDoPeriodo(calcularMes([cancelada()], ctx, new Date()).componentes, null, null);
    const l = linhasCascata({ ...k, net_after_tax_cents: 8000, cost_cents: 3000, profit_cents: 2500 });
    expect(l.find((x) => x.chave === 'custo')).toMatchObject({ de: 8000, ate: 5000 });
    expect(l.find((x) => x.chave === 'devolucoes')).toMatchObject({ valor: 2500, de: 5000, ate: 2500 });
    expect(linhasCascata({ ...k, return_loss_cents: 0 }).some((x) => x.chave === 'devolucoes')).toBe(false);
    expect(temMovimento({ orders: 0, profit_cents: -2500 })).toBe(true);
    expect(temMovimento({ orders: 0, profit_cents: null })).toBe(false);
  });

  it('Detalhe de vendas: anúncio externo só com devolução guarda a perda na seção', () => {
    const v = cancelada({ is_publiai: false, itens: [item({ id: 'ic', is_publiai: false })] });
    expect(montarDetalheVendas([v], custo).externo).toMatchObject({ perda: 25, lucro: -25 });
  });

  it('aviso de liberação: pedido avulso usa a fatura lida', () => {
    const v = paga({ pack_id: null, shipping_id: null, frete_vendedor: 20, liquido: 70, frete_fatura: { cobrado: 20, cancelado: 20, devolucao: 0, com_venda: true } });
    expect(liquidoDasLiberadas([v], []).get('p')).toBe(90);
  });
});
