import { describe, it, expect } from 'vitest';
import {
  parseWebhookNotification,
  extrairIdDoResource,
  extrairPackIdDeMensagem,
  rotearJobEnvio,
  mapearPedidoParaVenda,
  calcularLiquido,
  freteEfetivo,
  extrairGeo,
  extrairReceiverNome,
  escolherCompradorNome,
  preservarDadosMP,
  ratearCupomNosItens,
  totalNovaVenda,
} from '../venda';

describe('extrairGeo', () => {
  it('extrai cidade e UF (sem prefixo BR-) de destination.shipping_address (formato novo do ML)', () => {
    const shipment = { destination: { shipping_address: { city: { name: 'Recife' }, state: { id: 'BR-PE', name: 'Pernambuco' } } } };
    expect(extrairGeo(shipment)).toEqual({ cidade: 'Recife', uf: 'PE' });
  });
  it('fallback para receiver_address (formato antigo)', () => {
    const shipment = { receiver_address: { city: { name: 'São Paulo' }, state: { id: 'BR-SP' } } };
    expect(extrairGeo(shipment)).toEqual({ cidade: 'São Paulo', uf: 'SP' });
  });
  it('sem endereço → cidade/uf null', () => {
    expect(extrairGeo({ status: 'shipped' })).toEqual({ cidade: null, uf: null });
    expect(extrairGeo(null)).toEqual({ cidade: null, uf: null });
  });
  it('state.id sem prefixo BR- é mantido', () => {
    expect(extrairGeo({ destination: { shipping_address: { state: { id: 'SP' } } } })).toEqual({ cidade: null, uf: 'SP' });
  });
});

describe('extrairReceiverNome', () => {
  it('extrai o nome do destinatário de destination.receiver_name (formato novo do ML)', () => {
    expect(extrairReceiverNome({ destination: { receiver_name: 'Bárbara Bertoldi' } })).toBe('Bárbara Bertoldi');
  });
  it('faz trim e devolve null para vazio/ausente/null', () => {
    expect(extrairReceiverNome({ destination: { receiver_name: '  Ana Costa  ' } })).toBe('Ana Costa');
    expect(extrairReceiverNome({ destination: { receiver_name: '   ' } })).toBeNull();
    expect(extrairReceiverNome({ destination: {} })).toBeNull();
    expect(extrairReceiverNome({ status: 'shipped' })).toBeNull();
    expect(extrairReceiverNome(null)).toBeNull();
  });
});

describe('escolherCompradorNome', () => {
  it('prioriza o nome real vindo agora', () => {
    expect(escolherCompradorNome('Leonardo Teixeira', 'Loni Giebmeier', 'Loni Giebmeier')).toBe('Leonardo Teixeira');
  });
  it('mantém o nome real já salvo quando o ML não manda o buyer nesse sync (não regride)', () => {
    expect(escolherCompradorNome(null, 'Leonardo Teixeira', 'Loni Giebmeier')).toBe('Leonardo Teixeira');
  });
  it('usa o destinatário do envio só quando nunca teve nada melhor', () => {
    expect(escolherCompradorNome(null, null, 'Loni Giebmeier')).toBe('Loni Giebmeier');
  });
  it('sem nenhuma fonte disponível → null (cai pro nick na UI)', () => {
    expect(escolherCompradorNome(null, null, null)).toBeNull();
  });
});

describe('preservarDadosMP', () => {
  it('sem dado do MP agora (null) mantém o que já estava gravado', () => {
    expect(preservarDadosMP(
      { estorno: null, money_release_date: null },
      { estorno: 12.5, money_release_date: '2026-07-30T00:00:00.000-04:00' },
    )).toMatchObject({ estorno: 12.5, money_release_date: '2026-07-30T00:00:00.000-04:00' });
  });
  it('dado novo do MP sobrescreve o anterior', () => {
    expect(preservarDadosMP(
      { estorno: 30, money_release_date: '2026-08-05' },
      { estorno: 12.5, money_release_date: '2026-07-30' },
    )).toMatchObject({ estorno: 30, money_release_date: '2026-08-05' });
  });
  it('estorno 0 sobrescreve valor antigo (estorno cancelado no MP não fica travado)', () => {
    expect(preservarDadosMP(
      { estorno: 0, money_release_date: '2026-08-05' },
      { estorno: 12.5, money_release_date: '2026-07-30' },
    )).toMatchObject({ estorno: 0, money_release_date: '2026-08-05' });
  });
  it('campos independentes: estorno novo entra, data null preserva a antiga', () => {
    expect(preservarDadosMP(
      { estorno: 30, money_release_date: null },
      { estorno: 12.5, money_release_date: '2026-07-30' },
    )).toMatchObject({ estorno: 30, money_release_date: '2026-07-30' });
  });
  it('venda nova (sem linha anterior) grava o que veio', () => {
    expect(preservarDadosMP({ estorno: 0, money_release_date: '2026-08-01' }, null))
      .toMatchObject({ estorno: 0, money_release_date: '2026-08-01' });
  });
});

describe('preservarDadosMP — cupom do vendedor (ADR-0180)', () => {
  it('MP não lido (null) mantém o cupom gravado — falha do MP não reinfla o líquido', () => {
    expect(preservarDadosMP(
      { estorno: null, money_release_date: null, cupom_vendedor: null },
      { estorno: 0, money_release_date: null, cupom_vendedor: 2.5 },
    ).cupom_vendedor).toBe(2.5);
  });
  it('cupom 0 lido do MP sobrescreve', () => {
    expect(preservarDadosMP(
      { estorno: 0, money_release_date: null, cupom_vendedor: 0 },
      { estorno: 0, money_release_date: null, cupom_vendedor: 2.5 },
    ).cupom_vendedor).toBe(0);
  });
});

describe('totalNovaVenda', () => {
  const itens = [{ cupom_vendedor: 2.5 }];
  it('desconta o cupom do vendedor', () => {
    expect(totalNovaVenda({ total_amount: 66.4, tags: [] }, itens, true)).toBe(63.9);
  });
  // Revisão Codex: com o MP fora do ar o cupom é desconhecido e o alerta é disparado uma vez só.
  it('MP não lido + order com desconto → null (sem valor no alerta)', () => {
    expect(totalNovaVenda({ total_amount: 66.4, tags: ['order_has_discount'] }, [{ cupom_vendedor: 0 }], false)).toBeNull();
  });
  it('MP não lido sem tag de desconto → valor cheio', () => {
    expect(totalNovaVenda({ total_amount: 66.4, tags: ['paid'] }, [{ cupom_vendedor: 0 }], false)).toBe(66.4);
  });
});

describe('ratearCupomNosItens', () => {
  it('order de 1 item fica com o cupom inteiro', () => {
    expect(ratearCupomNosItens([{ unit_price: 66.4, quantity: 1 }], 2.5)).toEqual([2.5]);
  });
  it('rateia pelo valor do item, resíduo no maior', () => {
    expect(ratearCupomNosItens([{ unit_price: 10, quantity: 1 }, { unit_price: 20, quantity: 1 }], 1))
      .toEqual([0.33, 0.67]);
  });
  it('cupom quebrado em 3 itens iguais fecha o total', () => {
    const p = ratearCupomNosItens([{ unit_price: 10, quantity: 1 }, { unit_price: 10, quantity: 1 }, { unit_price: 10, quantity: 1 }], 1);
    expect(Math.round(p.reduce((s, x) => s + x, 0) * 100) / 100).toBe(1);
  });
  it('sem cupom → zeros', () => {
    expect(ratearCupomNosItens([{ unit_price: 10, quantity: 2 }], null)).toEqual([0]);
  });
});

describe('extrairIdDoResource', () => {
  it('extrai id de /orders/123', () => {
    expect(extrairIdDoResource('/orders/123')).toBe('123');
  });
  it('extrai id de /questions/999 com barra final', () => {
    expect(extrairIdDoResource('/questions/999/')).toBe('999');
  });
  it('null para resource vazio', () => {
    expect(extrairIdDoResource('')).toBeNull();
    expect(extrairIdDoResource('/orders/')).toBeNull();
  });
});

describe('extrairPackIdDeMensagem', () => {
  it('extrai o pack de /messages/packs/123/sellers/456 (não o seller)', () => {
    expect(extrairPackIdDeMensagem('/messages/packs/123/sellers/456')).toBe('123');
  });
  it('null quando não há segmento packs', () => {
    expect(extrairPackIdDeMensagem('/messages/999')).toBeNull();
    expect(extrairPackIdDeMensagem('')).toBeNull();
    expect(extrairPackIdDeMensagem(null)).toBeNull();
  });
});

describe('parseWebhookNotification', () => {
  it('extrai topic, resource, id e userId do payload do ML', () => {
    const ev = parseWebhookNotification({
      resource: '/orders/2000003508419013',
      user_id: 123456,
      topic: 'orders_v2',
      application_id: 7,
      attempts: 1,
      sent: '2026-06-22T10:00:00Z',
    });
    expect(ev).toEqual({
      topic: 'orders_v2',
      resource: '/orders/2000003508419013',
      resourceId: '2000003508419013',
      mlUserId: 123456,
      actions: [],
    });
  });
  it('null quando faltam campos obrigatórios', () => {
    expect(parseWebhookNotification({})).toBeNull();
    expect(parseWebhookNotification({ topic: 'orders_v2' })).toBeNull();
    expect(parseWebhookNotification(null)).toBeNull();
  });

  // F10: o endpoint é público (verify_jwt=false) e `resource` ia cru para uma coluna coberta
  // por índice único. Um valor gigante ou com byte de controle falha o INSERT com SQLSTATE
  // != 23505, e o ramo de fail-open enfileirava assim mesmo — sem gravar linha, o throttle
  // que conta linhas nunca via o tráfego.
  it('null quando o resource passa do tamanho máximo aceitável', () => {
    const gigante = `/orders/${'A'.repeat(4000)}/123`;
    expect(parseWebhookNotification({ topic: 'orders_v2', user_id: 1, resource: gigante })).toBeNull();
  });

  it('null quando o resource tem caractere de controle ou fora do formato de path', () => {
    // O byte NUL e o caso que mais importa, e vai como escape de fonte, nunca literal: um
    // NUL cru no arquivo faz o git tratar o teste como binario e o diff some. Coluna text
    // do Postgres nao aceita NUL — era ele o gatilho do erro != 23505 que fazia o ramo de
    // fail-open enfileirar sem gravar linha.
    for (const resource of [
      '/orders/123 ',
      '/orders/12 3',
      '/orders/<script>/123',
      '/orders/123\n',
      '/orders/123\u0000',
    ]) {
      expect(parseWebhookNotification({ topic: 'orders_v2', user_id: 1, resource })).toBeNull();
    }
  });

  // extrairIdDoResource sempre aceitou barra final ('/questions/999/' → '999', teste acima),
  // então a validação não pode passar a recusá-la: seria descartar pergunta real em silêncio.
  it('aceita barra final, como o extrator de id já fazia', () => {
    expect(parseWebhookNotification({ topic: 'questions', user_id: 1, resource: '/questions/999/' })).not.toBeNull();
  });

  it('aceita os resources reais do ML (orders, questions, claims, packs de mensagem)', () => {
    for (const resource of [
      '/orders/2000003508419013',
      '/questions/12345678',
      '/post-purchase/v1/claims/5299104175',
      '/messages/packs/2000012345678/sellers/123456',
    ]) {
      expect(parseWebhookNotification({ topic: 'orders_v2', user_id: 1, resource })).not.toBeNull();
    }
  });

  // Payloads da doc oficial (developers.mercadolivre.com.br/pt_br/produto-receba-notificacoes):
  // `messages` traz só o id da mensagem; reclamação chega como `post_purchase`, com ou sem a barra.
  it('messages: aceita o id da mensagem (hash sem barra) como resource e resourceId', () => {
    const ev = parseWebhookNotification({
      resource: '3f6da1e35ac84f70a24af7360d24c7bc', user_id: 123456789, topic: 'messages', actions: ['created'],
    });
    expect(ev).toEqual({
      topic: 'messages', resource: '3f6da1e35ac84f70a24af7360d24c7bc',
      resourceId: '3f6da1e35ac84f70a24af7360d24c7bc', mlUserId: 123456789, actions: ['created'],
    });
  });

  it('messages: preserva `actions` (o `read` posterior da mesma mensagem precisa ser distinguível)', () => {
    const ev = parseWebhookNotification({
      resource: '3f6da1e35ac84f70a24af7360d24c7bc', user_id: 1, topic: 'messages', actions: ['read', 42],
    });
    expect(ev?.actions).toEqual(['read']);
    expect(ev?.resource).toBe('3f6da1e35ac84f70a24af7360d24c7bc');
  });

  it('hash sem barra só vale para messages', () => {
    expect(parseWebhookNotification({ topic: 'orders_v2', user_id: 1, resource: '3f6da1e35ac84f70a24af7360d24c7bc' })).toBeNull();
  });

  it('post_purchase vira claims, com resource normalizado com barra', () => {
    for (const resource of ['post-purchase/v1/claims/5108684499', '/post-purchase/v1/claims/5108684499']) {
      expect(parseWebhookNotification({ topic: 'post_purchase', user_id: 1, resource, actions: ['claims_actions'] })).toEqual({
        topic: 'claims', resource: '/post-purchase/v1/claims/5108684499', resourceId: '5108684499', mlUserId: 1,
        actions: ['claims_actions'],
      });
    }
  });
});

describe('calcularLiquido', () => {
  it('total - comissão - frete', () => {
    expect(calcularLiquido(100, 16, 10)).toBe(74);
  });
  it('frete null → total - comissão', () => {
    expect(calcularLiquido(100, 16, null)).toBe(84);
    expect(calcularLiquido(66.4, 7.67, 18.3, 2.5)).toBe(37.93);
  });
  it('arredonda 2 casas', () => {
    expect(calcularLiquido(99.99, 16.001, 0)).toBe(83.99);
  });
});

describe('mapearPedidoParaVenda', () => {
  const pedidoBase = {
    id: 2000003508419013,
    status: 'paid',
    status_detail: null,
    pack_id: null,
    date_created: '2026-06-20T12:00:00.000-03:00',
    date_closed: '2026-06-20T12:05:00.000-03:00',
    currency_id: 'BRL',
    total_amount: 90.2,
    paid_amount: 90.2,
    buyer: { id: 555, nickname: 'COMPRADOR1' },
    shipping: { id: 40404 },
    order_items: [
      {
        item: {
          id: 'MLB111', title: 'LINHA LINHANYL 150', variation_id: 700,
          variation_attributes: [{ id: 'COLOR', name: 'Cor', value_name: 'Branco 01' }],
        },
        quantity: 2,
        unit_price: 45.1,
        sale_fee: 7.2,
      },
    ],
    payments: [{ id: 1 }],
  };

  it('mapeia pedido de 1 item do PubliAI', () => {
    const { venda, itens } = mapearPedidoParaVenda(pedidoBase, {
      idsPubliai: new Set(['MLB111']),
      codigoResolver: () => '02543826',
      eanResolver: () => '7891521371181',
    });
    expect(venda.order_id).toBe(2000003508419013);
    expect(venda.status).toBe('paid');
    expect(venda.comprador_nick).toBe('COMPRADOR1');
    expect(venda.total_amount).toBe(90.2);
    expect(venda.sale_fee_total).toBe(14.4); // sale_fee 7.20 é POR UNIDADE × 2 un = 14.40
    expect(venda.shipping_id).toBe(40404);
    expect(venda.is_publiai).toBe(true);
    expect(itens).toHaveLength(1);
    expect(itens[0]).toMatchObject({
      ml_item_id: 'MLB111',
      variation_id: 700,
      titulo: 'LINHA LINHANYL 150',
      codigo: '02543826',
      cor: 'Branco 01',
      ean: '7891521371181',
      quantity: 2,
      unit_price: 45.1,
      sale_fee: 7.2,
      is_publiai: true,
    });
  });

  // Caso real (ADR-0180): order 2000018370038668 do pack 2000014948061807. O MP traz coupon_fee
  // 2,50 pago pelo vendedor; net_received_amount do MP = 37,93.
  it('desconta o cupom do vendedor do líquido e rateia no item', () => {
    const { venda, itens } = mapearPedidoParaVenda({
      ...pedidoBase, total_amount: 66.4, paid_amount: 66.4,
      order_items: [{ ...pedidoBase.order_items[0], quantity: 1, unit_price: 66.4, sale_fee: 7.67 }],
      payments: [{ id: 178129876796 }],
    }, {
      idsPubliai: new Set(['MLB111']), codigoResolver: () => null, freteVendedor: 18.3,
      liquidoPorPayment: new Map([['178129876796', { estorno: 0, releaseDate: null, orderId: null, cupom: 2.5 }]]),
    });
    expect(venda.total_amount).toBe(66.4);
    expect(venda.cupom_vendedor).toBe(2.5);
    expect(venda.liquido).toBe(37.93);
    expect(itens[0].cupom_vendedor).toBe(2.5);
  });

  // Revisão Codex: a varredura do MP aceita páginas parciais. Somar só o que achou viraria um cupom
  // numérico menor, que sobrescreveria o certo. Sem todos os pagamentos aprovados → null (preserva).
  it('leitura parcial (falta um pagamento aprovado) → cupom null', () => {
    const { venda } = mapearPedidoParaVenda({
      ...pedidoBase, payments: [{ id: 1, status: 'approved' }, { id: 2, status: 'approved' }, { id: 3, status: 'rejected' }],
    }, {
      idsPubliai: new Set(), codigoResolver: () => null,
      liquidoPorPayment: new Map([['1', { estorno: 0, releaseDate: null, orderId: null, cupom: 2.5 }]]),
    });
    expect(venda.cupom_vendedor).toBeNull();
    expect(venda.estorno).toBe(0); // estorno segue a regra antiga (soma do que achou)
  });

  it('pagamento recusado não conta para a cobertura', () => {
    const { venda } = mapearPedidoParaVenda({
      ...pedidoBase, payments: [{ id: 1, status: 'approved' }, { id: 3, status: 'rejected' }],
    }, {
      idsPubliai: new Set(), codigoResolver: () => null,
      liquidoPorPayment: new Map([['1', { estorno: 0, releaseDate: null, orderId: null, cupom: 2.5 }]]),
    });
    expect(venda.cupom_vendedor).toBe(2.5);
  });

  it('qty > 1: cupom inteiro da order no item', () => {
    const { itens, venda } = mapearPedidoParaVenda(pedidoBase, {
      idsPubliai: new Set(), codigoResolver: () => null, freteVendedor: 10,
      liquidoPorPayment: new Map([['1', { estorno: 0, releaseDate: null, orderId: null, cupom: 4.51 }]]),
    });
    expect(itens[0].cupom_vendedor).toBe(4.51);
    expect(venda.liquido).toBe(61.29); // 90,20 − 14,40 − 10 − 4,51
  });

  it('sem leitura do MP o cupom fica null (não lido) e o líquido não desconta nada', () => {
    const { venda, itens } = mapearPedidoParaVenda(pedidoBase, {
      idsPubliai: new Set(['MLB111']), codigoResolver: () => null,
    });
    expect(venda.cupom_vendedor).toBeNull();
    expect(itens[0].cupom_vendedor).toBe(0);
  });

  it('mapeia nome real do comprador a partir do buyer do pedido', () => {
    const { venda } = mapearPedidoParaVenda({
      ...pedidoBase,
      buyer: { id: 555, nickname: 'TELE859877', first_name: 'Leonardo', last_name: 'Teixeira' },
    }, {
      idsPubliai: new Set(),
      codigoResolver: () => null,
    });
    expect(venda.comprador_nome).toBe('Leonardo Teixeira');
  });

  it('is_publiai=false quando nenhum item é gerenciado pelo app', () => {
    const { venda, itens } = mapearPedidoParaVenda(pedidoBase, {
      idsPubliai: new Set(['OUTRO']),
      codigoResolver: () => null,
    });
    expect(venda.is_publiai).toBe(false);
    expect(itens[0].is_publiai).toBe(false);
    expect(itens[0].codigo).toBeNull();
  });

  it('pedido multi-item soma sale_fee e marca publiai se ao menos um for do app', () => {
    const pedido = {
      ...pedidoBase,
      total_amount: 130,
      order_items: [
        { item: { id: 'MLB111', title: 'A', variation_id: null }, quantity: 1, unit_price: 80, sale_fee: 10 },
        { item: { id: 'EXT999', title: 'B', variation_id: null }, quantity: 1, unit_price: 50, sale_fee: 6 },
      ],
    };
    const { venda, itens } = mapearPedidoParaVenda(pedido, {
      idsPubliai: new Set(['MLB111']),
      codigoResolver: (id) => (id === 'MLB111' ? '001' : null),
    });
    expect(venda.sale_fee_total).toBe(16);
    expect(venda.is_publiai).toBe(true);
    expect(itens).toHaveLength(2);
    expect(itens.find((i) => i.ml_item_id === 'MLB111')?.is_publiai).toBe(true);
    expect(itens.find((i) => i.ml_item_id === 'EXT999')?.is_publiai).toBe(false);
  });

  it('aplica frete do vendedor e calcula líquido', () => {
    const { venda } = mapearPedidoParaVenda(pedidoBase, {
      idsPubliai: new Set(),
      codigoResolver: () => null,
      freteVendedor: 10,
    });
    expect(venda.frete_vendedor).toBe(10);
    // 90.20 - (7.20 × 2 un) - 10 = 65.80
    expect(venda.liquido).toBe(65.8);
  });

  it('sem frete informado: líquido = total - comissão', () => {
    const { venda } = mapearPedidoParaVenda(pedidoBase, { idsPubliai: new Set(), codigoResolver: () => null });
    expect(venda.frete_vendedor).toBeNull();
    expect(venda.liquido).toBe(75.8); // 90.20 - (7.20 × 2 un)
  });

  it('sale_fee é POR UNIDADE: comissão total = sale_fee × quantity (regressão qty>1)', () => {
    // Caso real (pedido 2000017176641832): 3 un, sale_fee 2.06/un → tarifa ML 6.18, não 2.06.
    const pedido = {
      ...pedidoBase,
      total_amount: 36.36,
      order_items: [{ item: { id: 'MLB111', title: 'FITA', variation_id: null }, quantity: 3, unit_price: 12.12, sale_fee: 2.06 }],
    };
    const { venda, itens } = mapearPedidoParaVenda(pedido, {
      idsPubliai: new Set(['MLB111']), codigoResolver: () => '01813412', freteVendedor: 16.95,
    });
    expect(venda.sale_fee_total).toBe(6.18);      // 2.06 × 3
    expect(itens[0].sale_fee).toBe(2.06);          // item guarda o valor unitário cru
    expect(venda.liquido).toBe(13.23);             // 36.36 - 6.18 - 16.95 (= "Total" do ML)
  });

  it('venda de catálogo: casa PubliAI por GTIN quando o item.id não bate', () => {
    const pedido = {
      ...pedidoBase,
      order_items: [{ item: { id: 'MLB_CATALOGO_999', title: 'Fita X', variation_id: null }, quantity: 1, unit_price: 25, sale_fee: 4 }],
    };
    const { venda, itens } = mapearPedidoParaVenda(pedido, {
      idsPubliai: new Set(['MLB_PROPRIO']), // não contém o id de catálogo
      codigoResolver: () => null,
      gtinPorItem: new Map([['MLB_CATALOGO_999', '7891521360659']]),
      infoPorGtin: new Map([['7891521360659', { codigo: '00445975', ean: '7891521360659' }]]),
    });
    expect(venda.is_publiai).toBe(true);
    expect(itens[0].is_publiai).toBe(true);
    expect(itens[0].codigo).toBe('00445975');
    expect(itens[0].ean).toBe('7891521360659');
  });

  it('líquido é a estimativa econômica (bruto − comissão − frete); estorno/liberação vêm do MP', () => {
    // ADR-0042: o net_received_amount do MP NÃO é o líquido da venda — em envio cross-docking o
    // pagamento do item é debitado o frete CHEIO e o reembolso do comprador vem num pagamento à
    // parte (marketplace_shipment); a comissão é cobrada fora do pagamento. O líquido econômico é
    // bruto − comissão − frete real do vendedor. Estorno/liberação seguem vindo do MP.
    const { venda } = mapearPedidoParaVenda(pedidoBase, {
      idsPubliai: new Set(), codigoResolver: () => null, freteVendedor: 50,
      liquidoPorPayment: new Map([['1', { estorno: 2.5, releaseDate: '2026-06-24T11:00:00Z' }]]),
    });
    expect(venda.liquido).toBe(25.8); // 90.20 − (7.20 × 2 un) − 50, sem nada vindo do net do MP
    expect(venda.estorno).toBe(2.5);
    expect(venda.money_release_date).toBe('2026-06-24T11:00:00Z');
  });

  it('sem MP: estorno e liberação ficam null (líquido estimado)', () => {
    const { venda } = mapearPedidoParaVenda(pedidoBase, {
      idsPubliai: new Set(), codigoResolver: () => null, freteVendedor: 5,
    });
    expect(venda.estorno).toBeNull();
    expect(venda.money_release_date).toBeNull();
  });

  // ADR-0154 D-10: order de componente de Kit Virtual traz `bundle.parent_item.id` — o id do kit
  // nunca aparece em order_items[].item.id, só aqui. Faturamento intocado: só extrai e devolve.
  it('order de componente de Kit Virtual: kit_item_id vem de bundle.parent_item.id', () => {
    const pedido = {
      ...pedidoBase,
      order_items: [{
        ...pedidoBase.order_items[0],
        bundle: { parent_item: { id: 'MLA666667' }, components: null },
        tags: ['pack_order', 'bundle_component'],
      }],
    };
    const { venda } = mapearPedidoParaVenda(pedido, { idsPubliai: new Set(), codigoResolver: () => null });
    expect(venda.kit_item_id).toBe('MLA666667');
  });

  it('pedido normal sem bundle: kit_item_id é null', () => {
    const { venda } = mapearPedidoParaVenda(pedidoBase, { idsPubliai: new Set(), codigoResolver: () => null });
    expect(venda.kit_item_id).toBeNull();
  });

  it('bundle presente mas sem parent_item: kit_item_id null, sem lançar', () => {
    const pedido = {
      ...pedidoBase,
      order_items: [{ ...pedidoBase.order_items[0], bundle: { parent_item: null, components: null } }],
    };
    const { venda } = mapearPedidoParaVenda(pedido, { idsPubliai: new Set(), codigoResolver: () => null });
    expect(venda.kit_item_id).toBeNull();
  });
});

// Incidente 2026-08-11 (org DSA): o anúncio não estava em idsPubliai (catálogo filtrado por
// user_id) e o item vinha sem código, então a baixa de estoque descartava a venda em silêncio.
// O ML mandava o SKU em `seller_custom_field` o tempo todo.
describe('mapearPedidoParaVenda — SKU que vem no próprio pedido', () => {
  const pedido = {
    id: 2000017881118216,
    status: 'paid',
    date_created: '2026-08-11T18:37:00.000-03:00',
    buyer: { id: 555, nickname: 'COMPRADOR1' },
    total_amount: 28.99,
    order_items: [{
      item: {
        id: 'MLB7389260688',
        title: 'Nivea Sabonete Líquido Óleo De Banho 200ml',
        seller_custom_field: '00000029',
      },
      quantity: 1,
      unit_price: 28.99,
      sale_fee: 4.06,
    }],
  };

  it('usa o seller_custom_field quando o catálogo não resolve o código', () => {
    const { itens } = mapearPedidoParaVenda(pedido as never, {
      idsPubliai: new Set<string>(),
      codigoResolver: () => null,
    });
    expect(itens[0].codigo).toBe('00000029');
  });

  // `is_publiai` significa "anúncio gerenciado por nós". O vendedor pode preencher o
  // custom_field em qualquer anúncio dele, inclusive os que não passam pelo app.
  it('não promove o item a PubliAI só por ter SKU no pedido', () => {
    const { venda, itens } = mapearPedidoParaVenda(pedido as never, {
      idsPubliai: new Set<string>(),
      codigoResolver: () => null,
    });
    expect(itens[0].is_publiai).toBe(false);
    expect(venda.is_publiai).toBe(false);
  });

  it('o catálogo continua tendo precedência sobre o campo do pedido', () => {
    const { itens } = mapearPedidoParaVenda(pedido as never, {
      idsPubliai: new Set(['MLB7389260688']),
      codigoResolver: () => 'CODIGO-DO-CATALOGO',
    });
    expect(itens[0].codigo).toBe('CODIGO-DO-CATALOGO');
  });

  it('aceita seller_sku (campo novo do ML) quando o custom_field não vem', () => {
    const semCustom = {
      ...pedido,
      order_items: [{
        ...pedido.order_items[0],
        item: { id: 'MLB7389260688', title: 'X', seller_sku: 'SKU-NOVO' },
      }],
    };
    const { itens } = mapearPedidoParaVenda(semCustom as never, {
      idsPubliai: new Set<string>(),
      codigoResolver: () => null,
    });
    expect(itens[0].codigo).toBe('SKU-NOVO');
  });

  it('campo em branco não vira código', () => {
    const branco = {
      ...pedido,
      order_items: [{
        ...pedido.order_items[0],
        item: { id: 'MLB1', title: 'X', seller_custom_field: '   ' },
      }],
    };
    const { itens } = mapearPedidoParaVenda(branco as never, {
      idsPubliai: new Set<string>(),
      codigoResolver: () => null,
    });
    expect(itens[0].codigo).toBeNull();
  });
});

describe('freteEfetivo', () => {
  it('envio cost_exceeded (etiqueta cancelada pelo ML): o vendedor não paga frete → 0', () => {
    expect(freteEfetivo(57, 'cost_exceeded')).toBe(0);
  });
  it('outros substatus e sem shipment: mantém o frete lido', () => {
    expect(freteEfetivo(7.15, 'shipment_paid')).toBe(7.15);
    expect(freteEfetivo(7.15, null)).toBe(7.15);
    expect(freteEfetivo(7.15, undefined)).toBe(7.15);
  });
  it('frete null segue null (não lido), mesmo com cost_exceeded fica 0 só se havia leitura', () => {
    expect(freteEfetivo(null, 'shipment_paid')).toBeNull();
    expect(freteEfetivo(null, 'cost_exceeded')).toBe(0);
  });
  it('envio pending + ready_to_fix + fallback_options: cotação provisória → null (frete não lido)', () => {
    expect(freteEfetivo(91.1, 'ready_to_fix', ['fallback_options'], 'pending')).toBeNull();
  });
  it('fallback_options só vale em envio pending; ready_to_fix sozinho sem a tag mantém o frete', () => {
    expect(freteEfetivo(91.1, 'ready_to_fix', [], 'pending')).toBe(91.1);
    expect(freteEfetivo(7.15, 'shipment_paid', ['fallback_options'], 'ready_to_ship')).toBe(7.15);
  });
  it('cost_exceeded continua 0 mesmo com a tag fallback_options', () => {
    expect(freteEfetivo(57, 'cost_exceeded', ['fallback_options'], 'pending')).toBe(0);
  });
});

describe('rotearJobEnvio (webhook shipments → pedidos do envio)', () => {
  it('nenhum pedido com esse envio: ignorar', () => {
    expect(rotearJobEnvio([])).toEqual({ tipo: 'ignorar' });
  });
  it('um pedido: processa direto', () => {
    expect(rotearJobEnvio(['2000019438555950'])).toEqual({ tipo: 'processar', orderId: '2000019438555950' });
  });
  it('carrinho (vários pedidos no mesmo envio): 1 job por pedido, sem repetir', () => {
    expect(rotearJobEnvio(['1', '2', '1'])).toEqual({ tipo: 'espalhar', orderIds: ['1', '2'] });
  });
});

describe('parseWebhookNotification — tópico items (ADR-0229)', () => {
  it('aceita /items/MLB… e devolve o MLB como id', () => {
    const ev = parseWebhookNotification({ resource: '/items/MLB7218306284', user_id: 1003820507, topic: 'items' });
    expect(ev).toMatchObject({ topic: 'items', resourceId: 'MLB7218306284', mlUserId: 1003820507 });
  });
  it('recusa id de item fora do formato MLB + dígitos', () => {
    expect(parseWebhookNotification({ resource: '/items/abc', user_id: 1, topic: 'items' })).toBeNull();
    expect(parseWebhookNotification({ resource: '/items/MLB1/pictures', user_id: 1, topic: 'items' })).toBeNull();
  });
});
