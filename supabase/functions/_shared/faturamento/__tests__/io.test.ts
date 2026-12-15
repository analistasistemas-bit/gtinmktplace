import { describe, it, expect, vi } from 'vitest';
import { upsertVenda, lerShipment } from '../io';
import type { PedidoML } from '../venda';

type Linha = Record<string, unknown> | null;

/**
 * Fake mínimo do admin client, só com as cadeias que `upsertVenda` usa. `ml_vendas` guarda a
 * última linha gravada e a devolve como estado anterior na leitura seguinte — é isso que permite
 * exercitar "grava, depois reprocessa o mesmo pedido".
 */
function criarAdminFake(
  errosSnapshot: Array<{ message: string } | null> = [],
  erroCusto: { message: string } | null = null,
) {
  let linha: Linha = null;
  const gravacoesFp: string[] = [];
  const concorrente = { mudou: false };   // simula outro job gravando entre a leitura e a gravação
  // Simula outro job gravando ENTRE a leitura e a gravação, com o mesmo atualizado_em (mesmo ms).
  const gravarPorFora = (r: Record<string, unknown>) => { linha = { ...linha, ...r }; };
  // ml_vendas_itens em memória: chave única (venda_id, ml_item_id, variation_id), como no banco.
  const itens: Array<Record<string, unknown> & { id: string }> = [];
  const falhas = { upsertItens: null as { message: string } | null, upsertVazio: false };
  let seq = 0;
  const chave = (r: Record<string, unknown>) => `${r.venda_id}|${r.ml_item_id}|${r.variation_id}`;
  const tabelaItens = {
    select: () => ({
      eq: async (_c: string, vendaId: string) => ({
        data: itens.filter((i) => i.venda_id === vendaId).map((i) => ({ sync_fp: (i.sync_fp as string | undefined) ?? null })),
        error: null,
      }),
    }),
    upsert: (rows: Record<string, unknown>[]) => ({
      select: async () => {
        if (falhas.upsertItens) return { data: null, error: falhas.upsertItens };
        if (falhas.upsertVazio) return { data: [], error: null };
        const data = rows.map((r) => {
          let e = itens.find((i) => chave(i) === chave(r));
          if (e) Object.assign(e, r); else { e = { ...r, id: `it-${++seq}` }; itens.push(e); }
          return { id: e.id };
        });
        return { data, error: null };
      },
    }),
    delete: () => ({
      eq: (_c: string, vendaId: string) => {
        let manter: string[] = [];
        const q = {
          not: (_c2: string, _op: string, lista: string) => { manter = lista.slice(1, -1).split(','); return q; },
          then: (res: (v: { error: null }) => unknown) => {
            for (let i = itens.length - 1; i >= 0; i--) {
              if (itens[i].venda_id === vendaId && !manter.includes(itens[i].id)) itens.splice(i, 1);
            }
            return Promise.resolve({ error: null }).then(res);
          },
        };
        return q;
      },
    }),
  };
  const atualizarMensagens = vi.fn(() => ({
    eq: () => {
      const q = {
        or: () => q,
        then: (res: (v: { error: { message: string } | null }) => unknown) =>
          Promise.resolve({ error: errosSnapshot.shift() ?? null }).then(res),
      };
      return q;
    },
  }));
  const upsertVendas = vi.fn((row: Record<string, unknown>) => {
    linha = row;
    return { select: () => ({ single: async () => ({ data: { id: 'venda-1' }, error: null }) }) };
  });
  // Congelamento do custo (ADR-0109): captura linhas e opções do upsert em venda_item_custo.
  const upsertCustos = vi.fn(async () => ({ error: erroCusto }));
  const from = vi.fn((tabela: string) =>
    tabela === 'ml_vendas'
      ? {
          select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: linha ? { id: 'venda-1', ...linha } : null }) }) }) }),
          upsert: upsertVendas,
          // Gravação condicional (preservação): só grava se a versão lida ainda é a atual.
          update: (row: Record<string, unknown>) => {
            const f: Record<string, unknown> = {};
            const q = {
              eq: (c: string, v: unknown) => { f[c] = v; return q; },
              // Gravação condicional (preservação): só grava se a versão lida ainda é a atual.
              select: async () => {
                if (concorrente.mudou || linha?.atualizado_em !== f.atualizado_em || linha?.shipping_id !== f.shipping_id) return { data: [], error: null };
                upsertVendas(row);
                return { data: [{ id: 'venda-1' }], error: null };
              },
              // Gravação da impressão no fim: só na versão que este sync gravou.
              then: (res: (v: { error: null }) => unknown) => {
                if (linha && linha.sync_fp === f.sync_fp) { linha = { ...linha, ...row }; gravacoesFp.push(row.sync_fp as string); }
                return Promise.resolve({ error: null }).then(res);
              },
            };
            return q;
          },
        }
      : tabela === 'ml_mensagens'
        ? { update: atualizarMensagens }
        : tabela === 'venda_item_custo'
          ? { upsert: upsertCustos }
          : tabelaItens);
  return {
    admin: { from } as unknown as Parameters<typeof upsertVenda>[0],
    upsertVendas, atualizarMensagens, upsertCustos, itens, falhas, concorrente, gravarPorFora, gravacoesFp, atual: () => linha,
    // Outro writer de ml_vendas (cancelamento, devolução, liberação): o trigger do banco zera sync_fp.
    outroWriter: (patch: Record<string, unknown>) => { linha = { ...linha, ...patch, sync_fp: null }; },
  };
}

const pedido: PedidoML = {
  id: 555,
  status: 'paid',
  total_amount: 100,
  payments: [{ id: 1 }],
  seller: { id: 1003820507 },
  order_items: [{ item: { id: 'MLB1' }, quantity: 1, unit_price: 100, sale_fee: 10 }],
};

// Todos os callers reais passam frete + envio lidos juntos (o frete só conta com o envio lido).
const envioOk = { status: 'delivered', substatus: null, tracking: 'BR1', logistic: 'xd_drop_off', cidade: 'Recife', uf: 'PE', receiverNome: null };
const comEnvio = { ...pedido, shipping: { id: 777 } } as PedidoML;

const opts = {
  idsPubliai: new Set<string>(), codigoResolver: () => null, freteVendedor: 5, shipment: envioOk as typeof envioOk | null,
  // Obrigatório (ADR-0109): o TS quebra a build de qualquer caller que esqueça.
  custoVigenteResolver: () => null as number | null,
  // Obrigatório pelo mesmo motivo: separa venda de COMPRA da empresa (ADR-0117).
  contaExternaId: '1003820507',
};

describe('upsertVenda — compra da empresa', () => {
  // O webhook e os claims do ML trazem pedidos em que a conta é COMPRADORA. A guarda vive aqui,
  // e não em cada worker: travar só o sync-venda não impediu o sync-devolucao de recriar as 23
  // compras ao reprocessar o pedido de cada claim (2026-08-13).
  it('não grava pedido cujo vendedor é outra conta', async () => {
    const { admin, upsertVendas } = criarAdminFake();
    const compra = { ...pedido, seller: { id: 999999 } };

    const r = await upsertVenda(admin, 'user-1', 'org-1', compra, opts);

    expect(upsertVendas).not.toHaveBeenCalled();
    expect(r.vendaId).toBeNull();
    expect(r.novaPaga).toBe(false);
    expect(r.itens).toEqual([]);
  });

  it('grava normalmente quando a conta é o vendedor', async () => {
    const { admin, upsertVendas } = criarAdminFake();

    const r = await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);

    expect(upsertVendas).toHaveBeenCalled();
    expect(r.vendaId).not.toBeNull();
  });
});

describe('upsertVenda — cupom do vendedor (ADR-0180)', () => {
  it('reprocessar sem o MP mantém o cupom e o líquido descontado (não reinfla)', async () => {
    const { admin, upsertVendas, itens, atual } = criarAdminFake();
    const mp = new Map([['1', { estorno: 0, releaseDate: null, orderId: '555', cupom: 2.5 }]]);

    await upsertVenda(admin, 'user-1', 'org-1', pedido, { ...opts, liquidoPorPayment: mp });
    // 100 − 10 (comissão) − 5 (frete) − 2,50 (cupom)
    expect(upsertVendas.mock.calls[0][0]).toMatchObject({ cupom_vendedor: 2.5, liquido: 82.5 });
    expect(itens[0].cupom_vendedor).toBe(2.5);

    await upsertVenda(admin, 'user-1', 'org-1', pedido, { ...opts, liquidoPorPayment: undefined });
    expect(atual()).toMatchObject({ cupom_vendedor: 2.5, liquido: 82.5 });
    expect(itens[0].cupom_vendedor).toBe(2.5);
  });
});

describe('upsertVenda', () => {
  // O bug que o ADR-0093 fecha: o upsert regrava a linha inteira, então um sync em que a leitura
  // do MP falhou (liquidoPorPayment undefined) apagaria estorno/liberação já corretos — o selo de
  // liberação sumiria e notificar-liberacao nunca dispararia, em silêncio.
  it('reprocessar sem dados do MP preserva estorno e money_release_date já gravados', async () => {
    const { admin, upsertVendas, atual } = criarAdminFake();

    await upsertVenda(admin, 'user-1', 'org-1', pedido, {
      ...opts,
      liquidoPorPayment: new Map([['1', { estorno: 12.5, releaseDate: '2026-07-30T00:00:00.000-04:00' }]]),
    });
    expect(upsertVendas.mock.calls[0][0]).toMatchObject({
      estorno: 12.5, money_release_date: '2026-07-30T00:00:00.000-04:00',
    });

    // Segunda passada: o MP não respondeu, o worker chama com liquidoPorPayment undefined.
    await upsertVenda(admin, 'user-1', 'org-1', pedido, { ...opts, liquidoPorPayment: undefined });
    expect(atual()).toMatchObject({
      estorno: 12.5, money_release_date: '2026-07-30T00:00:00.000-04:00',
    });
  });

  // Webhook de shipments agora reprocessa a cada aviso do ML: um GET /shipments com 429/5xx
  // (buscarShipment → null) não pode gravar null por cima de "Entregue" já gravado.
  it('reprocessar sem o envio (leitura falhou) não manda as colunas de envio — preserva o gravado', async () => {
    const { admin, upsertVendas } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', comEnvio, { ...opts, shipment: envioOk });
    expect(upsertVendas.mock.calls[0][0]).toMatchObject({ shipping_status: 'delivered', tracking_number: 'BR1', uf: 'PE' });

    await upsertVenda(admin, 'user-1', 'org-1', comEnvio, { ...opts, shipment: null });
    const row = upsertVendas.mock.calls[1][0];
    for (const k of ['shipping_status', 'shipping_substatus', 'tracking_number', 'shipping_logistic', 'cidade', 'uf']) {
      expect(row).not.toHaveProperty(k);
    }
  });

  // Mesmo problema no frete: /costs ou /shipments com 429 gravava frete null e o líquido subia pelo
  // valor do frete (ou, só /shipments falhando, gravava a cotação crua de um envio cost_exceeded).

  it('frete não lido (custo ou envio falhou) no mesmo envio: preserva o frete e o líquido gravados', async () => {
    const { admin, upsertVendas, atual } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', comEnvio, { ...opts, freteVendedor: 12, shipment: envioOk });
    expect(upsertVendas.mock.calls[0][0]).toMatchObject({ frete_vendedor: 12, liquido: 78 });

    await upsertVenda(admin, 'user-1', 'org-1', comEnvio, { ...opts, freteVendedor: null, shipment: envioOk });
    expect(atual()).toMatchObject({ frete_vendedor: 12, liquido: 78 });

    await upsertVenda(admin, 'user-1', 'org-1', comEnvio, { ...opts, freteVendedor: 30, shipment: null });
    expect(upsertVendas.mock.calls.at(-1)![0]).toMatchObject({ frete_vendedor: 12, liquido: 78 });
    expect(atual()).toMatchObject({ frete_vendedor: 12, liquido: 78 });
  });

  it('preservando e outro job gravou no meio: não grava (misturaria envios) e lança para a fila repetir', async () => {
    const { admin, upsertVendas, concorrente } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', comEnvio, { ...opts, freteVendedor: 12, shipment: envioOk });
    concorrente.mudou = true;
    await expect(upsertVenda(admin, 'user-1', 'org-1', comEnvio, { ...opts, shipment: null }))
      .rejects.toThrow('mudou durante o sync');
    expect(upsertVendas).toHaveBeenCalledTimes(1);
  });

  it('mesmo milissegundo: outro job trocou o envio (777→888) sem mudar atualizado_em — o job de 777 não grava', async () => {
    const { admin, upsertVendas, gravarPorFora } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', comEnvio, { ...opts, freteVendedor: 12, shipment: envioOk });
    // Leitura do job A acontece dentro de upsertVenda; para simular B "no meio", o fake troca o envio
    // antes da gravação condicional preservando o mesmo atualizado_em.
    const fromOriginal = (admin as unknown as { from: (t: string) => unknown }).from;
    (admin as unknown as { from: (t: string) => unknown }).from = (t: string) => {
      const tabela = fromOriginal(t) as Record<string, unknown>;
      if (t !== 'ml_vendas') return tabela;
      return { ...tabela, update: (row: Record<string, unknown>) => {
        gravarPorFora({ shipping_id: 888, tracking_number: 'BR-B', shipping_status: 'shipped' });
        return (tabela.update as (r: Record<string, unknown>) => unknown)(row);
      } };
    };
    await expect(upsertVenda(admin, 'user-1', 'org-1', comEnvio, { ...opts, shipment: null }))
      .rejects.toThrow('mudou durante o sync');
    expect(upsertVendas).toHaveBeenCalledTimes(1);   // só a 1ª gravação; B mantém rastreio e status
  });

  it('frete null sobre frete null com envio lido: grava direto, sem condição (não vira erro na corrida normal)', async () => {
    const { admin, upsertVendas, concorrente } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', comEnvio, { ...opts, freteVendedor: null, shipment: envioOk });
    concorrente.mudou = true;
    // Conteúdo diferente (rastreio novo) para exercitar a gravação incondicional, não o pulo do hash.
    await upsertVenda(admin, 'user-1', 'org-1', comEnvio, { ...opts, freteVendedor: null, shipment: { ...envioOk, tracking: 'BR2' } });
    expect(upsertVendas).toHaveBeenCalledTimes(2);
  });

  it('envio trocado ou removido: não preserva nada do envio antigo', async () => {
    const { admin, upsertVendas } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', comEnvio, { ...opts, freteVendedor: 12, shipment: envioOk });
    await upsertVenda(admin, 'user-1', 'org-1', { ...pedido, shipping: { id: 888 } } as PedidoML, { ...opts, freteVendedor: null, shipment: null });
    expect(upsertVendas.mock.calls[1][0]).toMatchObject({ shipping_id: 888, frete_vendedor: null, shipping_status: null, tracking_number: null });
  });
});

it('transição para cancelado atualiza os snapshots do pack sem sincronizar mensagem nova', async () => {
  const { admin, atualizarMensagens } = criarAdminFake();

  await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);
  await upsertVenda(admin, 'user-1', 'org-1', { ...pedido, status: 'cancelled', pack_id: 777 }, opts);

  expect(atualizarMensagens).toHaveBeenLastCalledWith({ order_status: 'cancelled' });
});

it('retry repete o snapshot quando a venda já foi atualizada antes da falha', async () => {
  const { admin, atualizarMensagens } = criarAdminFake([{ message: 'timeout' }, null]);
  const cancelado = { ...pedido, status: 'cancelled', pack_id: 777 };

  await expect(upsertVenda(admin, 'user-1', 'org-1', cancelado, opts))
    .rejects.toThrow('atualizar status das mensagens: timeout');
  await expect(upsertVenda(admin, 'user-1', 'org-1', cancelado, opts)).resolves.toBeDefined();

  expect(atualizarMensagens).toHaveBeenCalledTimes(2);
  expect(atualizarMensagens).toHaveBeenLastCalledWith({ order_status: 'cancelled' });
});

// ADR-0109 — o custo do produto é congelado no instante da venda. Mora aqui, dentro do
// `upsertVenda`, e não nos callers, porque `ml_vendas_itens` tem um writer só mas QUATRO chamadores
// (sync-venda, sync-devolucao, backfill-faturamento, reconciliar-faturamento).
describe('upsertVenda — congelamento do custo (ADR-0109)', () => {
  it('grava o custo resolvido, uma vez, com insert-once', async () => {
    const { admin, upsertCustos } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', pedido, { ...opts, custoVigenteResolver: () => 15.8558 });

    expect(upsertCustos).toHaveBeenCalledTimes(1);
    const [linhas, opcoes] = upsertCustos.mock.calls[0] as unknown as [Record<string, unknown>[], Record<string, unknown>];
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({
      user_id: 'user-1', org_id: 'org-1', venda_id: 'venda-1',
      ml_item_id: 'MLB1', custo_unitario: 15.8558, fonte: 'sync',
    });
    // ignoreDuplicates = ON CONFLICT DO NOTHING: o 2º sync não reescreve o custo.
    expect(opcoes).toEqual({ onConflict: 'venda_id,ml_item_id,variation_id', ignoreDuplicates: true });
  });

  it('item sem casamento no catálogo não gera linha', async () => {
    const { admin, upsertCustos } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', pedido, { ...opts, custoVigenteResolver: () => null });
    expect(upsertCustos).not.toHaveBeenCalled();
  });

  it('custo não positivo não é congelado', async () => {
    const { admin, upsertCustos } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', pedido, { ...opts, custoVigenteResolver: () => 0 });
    expect(upsertCustos).not.toHaveBeenCalled();
  });

  // Caminho financeiro: falha ao congelar não pode passar despercebida.
  it('erro ao gravar o custo faz o upsertVenda lançar', async () => {
    const { admin } = criarAdminFake([], { message: 'boom' });
    await expect(
      upsertVenda(admin, 'user-1', 'org-1', pedido, { ...opts, custoVigenteResolver: () => 10 }),
    ).rejects.toThrow(/congelar custo/i);
  });
});

// Incidente 2026-09: o backfill morria por "CPU Time exceeded" entre o DELETE e o reinsert dos
// itens, e 5 pedidos pagos ficaram sem item — a aba Vendas somava o total, a Vendas SKU não.
describe('upsertVenda — itens nunca somem no meio da troca', () => {
  it('se a gravação dos itens falhar, os itens anteriores continuam', async () => {
    const { admin, itens, falhas } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);
    expect(itens).toHaveLength(1);
    falhas.upsertItens = { message: 'processo morreu' };
    await expect(upsertVenda(admin, 'user-1', 'org-1', { ...pedido, total_amount: 101 }, opts)).rejects.toThrow('upsert ml_vendas_itens');
    expect(itens.map((i) => i.ml_item_id)).toEqual(['MLB1']);
  });

  it('upsert que volta sem linhas não apaga os itens', async () => {
    const { admin, itens, falhas } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);
    falhas.upsertVazio = true;
    await expect(upsertVenda(admin, 'user-1', 'org-1', { ...pedido, total_amount: 101 }, opts)).rejects.toThrow('sem linhas');
    expect(itens).toHaveLength(1);
  });

  it('reprocessar mantém um item por linha e remove o que saiu do pedido', async () => {
    const { admin, itens } = criarAdminFake();
    const dois = { ...pedido, order_items: [...pedido.order_items!, { item: { id: 'MLB2' }, quantity: 1, unit_price: 5, sale_fee: 1 }] };
    await upsertVenda(admin, 'user-1', 'org-1', dois, opts);
    await upsertVenda(admin, 'user-1', 'org-1', dois, opts);
    expect(itens.map((i) => i.ml_item_id).sort()).toEqual(['MLB1', 'MLB2']);
    await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);
    expect(itens.map((i) => i.ml_item_id)).toEqual(['MLB1']);
  });
});

describe('upsertVenda — ADR-0211', () => {
  it('I1. a linha gravada em ml_vendas não leva coluna cancelamento_* (o trigger é o único que arma)', async () => {
    const { admin, upsertVendas } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', { ...pedido, status: 'cancelled' }, opts);
    expect(Object.keys(upsertVendas.mock.calls[0][0]).filter((k) => k.startsWith('cancelamento_'))).toEqual([]);
  });
});

// Retry do sync-venda só em falha que melhora repetindo: 403/404 iriam esgotar retries e cair na DLQ.
describe('lerShipment — falha transitória', () => {
  const comStatus = (status: number) => vi.fn(async () => new Response(status === 200 ? '{"status":"delivered"}' : 'x', { status }));
  it.each([[429, true], [500, true], [503, true], [403, false], [404, false]])('HTTP %i → transitorio %s', async (st, esperado) => {
    vi.stubGlobal('fetch', comStatus(st));
    expect(await lerShipment('t', 1)).toEqual({ envio: null, transitorio: esperado });
    vi.unstubAllGlobals();
  });
  it('erro de rede: transitório', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('reset'); }));
    expect(await lerShipment('t', 1)).toEqual({ envio: null, transitorio: true });
    vi.unstubAllGlobals();
  });
  it('sem shipping_id: nada a repetir', async () => {
    expect(await lerShipment('t', null)).toEqual({ envio: null, transitorio: false });
  });
  it('logistic.type não texto: logistic nulo (ADR-0223, não vira própria)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ logistic: { type: {} }, logistic_type: 'xd_drop_off' }), { status: 200 })));
    expect((await lerShipment('t', 1)).envio?.logistic).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ logistic: { type: '' }, logistic_type: 'xd_drop_off' }), { status: 200 })));
    expect((await lerShipment('t', 1)).envio?.logistic).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ logistic_type: 'fulfillment' }), { status: 200 })));
    expect((await lerShipment('t', 1)).envio?.logistic).toBe('fulfillment');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ logistic: { type: {} } }), { status: 200 })));
    expect((await lerShipment('t', 1)).envio?.logistic).toBeNull();
    vi.unstubAllGlobals();
  });
  it('200: envio lido', async () => {
    vi.stubGlobal('fetch', comStatus(200));
    const r = await lerShipment('t', 1);
    expect(r.transitorio).toBe(false);
    expect(r.envio?.status).toBe('delivered');
    vi.unstubAllGlobals();
  });
});

// Disk IO esgotado em 08/12/2026: toda sincronização regravava venda e itens mesmo sem mudança.
describe('upsertVenda — não regrava o que não mudou', () => {
  it('2ª sincronização idêntica: não grava venda nem itens, devolve o mesmo id e itens', async () => {
    const { admin, upsertVendas, itens } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);
    const idItem = itens[0].id;
    const r = await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);
    expect(upsertVendas).toHaveBeenCalledTimes(1);
    expect(r.vendaId).toBe('venda-1');
    expect(r.itens).toHaveLength(1);
    expect(itens.map((i) => i.id)).toEqual([idItem]);
  });

  it('mudou algo (status do envio): grava de novo', async () => {
    const { admin, upsertVendas, atual } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', comEnvio, { ...opts, shipment: { ...envioOk, status: 'shipped' } });
    await upsertVenda(admin, 'user-1', 'org-1', comEnvio, { ...opts, shipment: envioOk });
    expect(upsertVendas).toHaveBeenCalledTimes(2);
    expect(atual()).toMatchObject({ shipping_status: 'delivered' });
  });

  it('falha no meio (itens) não deixa impressão: o retry idêntico refaz tudo', async () => {
    const { admin, upsertVendas, falhas, gravacoesFp } = criarAdminFake();
    falhas.upsertItens = { message: 'processo morreu' };
    await expect(upsertVenda(admin, 'user-1', 'org-1', pedido, opts)).rejects.toThrow('upsert ml_vendas_itens');
    expect(gravacoesFp).toHaveLength(0);
    falhas.upsertItens = null;
    await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);
    expect(upsertVendas).toHaveBeenCalledTimes(2);
    expect(gravacoesFp).toHaveLength(1);
  });

  // Revisão Astra 08/12 — caso 1: job A atrasado regrava os itens DEPOIS de B gravar a impressão.
  it('itens de outro sync (corrida): impressão da venda igual mas itens não batem → regrava', async () => {
    const { admin, upsertVendas, itens } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);          // B completo
    itens[0].sync_fp = 'impressao-do-job-A';                              // A sobrescreveu os itens
    itens[0].quantity = 1;
    await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);          // próximo sync idêntico a B
    expect(upsertVendas).toHaveBeenCalledTimes(2);
    expect(itens[0].sync_fp).not.toBe('impressao-do-job-A');
  });

  it('item a menos no banco (sobra apagada por outro job) → regrava', async () => {
    const { admin, upsertVendas, itens } = criarAdminFake();
    const dois = { ...pedido, order_items: [...pedido.order_items!, { item: { id: 'MLB2' }, quantity: 1, unit_price: 5, sale_fee: 1 }] };
    await upsertVenda(admin, 'user-1', 'org-1', dois, opts);
    itens.pop();
    await upsertVenda(admin, 'user-1', 'org-1', dois, opts);
    expect(upsertVendas).toHaveBeenCalledTimes(2);
    expect(itens).toHaveLength(2);
  });

  // Caso 2: marcarConversaCancelada grava status cancelled fora do upsertVenda.
  it('outro writer mudou a venda (status cancelled): o sync seguinte do pedido pago regrava', async () => {
    const { admin, upsertVendas, atual, outroWriter } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);
    outroWriter({ status: 'cancelled' });
    const r = await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);
    expect(upsertVendas).toHaveBeenCalledTimes(2);
    expect(atual()).toMatchObject({ status: 'paid' });
    expect(r.novaPaga).toBe(true);   // como antes do hash: a transição volta a ser vista
  });

  // Revisão Fable 08/12: marcarConversaCancelada grava ENTRE o upsert da venda e a impressão final.
  it('outro writer entre a gravação e a impressão final: impressão não é gravada, sync seguinte corrige', async () => {
    const { admin, upsertVendas, atual, outroWriter, gravacoesFp } = criarAdminFake();
    const fromOriginal = (admin as unknown as { from: (t: string) => unknown }).from;
    let uma = true;
    (admin as unknown as { from: (t: string) => unknown }).from = (t: string) => {
      if (t === 'ml_mensagens' && uma) { uma = false; outroWriter({ status: 'cancelled' }); }
      return fromOriginal(t);
    };
    await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);
    expect(gravacoesFp).toHaveLength(0);
    expect(atual()).toMatchObject({ status: 'cancelled' });
    await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);
    expect(upsertVendas).toHaveBeenCalledTimes(2);
    expect(atual()).toMatchObject({ status: 'paid' });
    expect(gravacoesFp).toHaveLength(1);
  });

  it('ordem das chaves do pedido não muda a impressão', async () => {
    const { admin, upsertVendas } = criarAdminFake();
    await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);
    const invertido = Object.fromEntries(Object.entries(pedido).reverse()) as unknown as PedidoML;
    await upsertVenda(admin, 'user-1', 'org-1', invertido, opts);
    expect(upsertVendas).toHaveBeenCalledTimes(1);
  });

  it('status das mensagens: só atualiza as linhas cujo status mudou', async () => {
    const { admin, atualizarMensagens } = criarAdminFake();
    const ors: string[] = [];
    atualizarMensagens.mockImplementation(() => ({
      eq: () => { const q = { or: (f: string) => { ors.push(f); return q; }, then: (res: (v: { error: null }) => unknown) => Promise.resolve({ error: null }).then(res) }; return q; },
    }) as never);
    await upsertVenda(admin, 'user-1', 'org-1', pedido, opts);
    expect(ors).toContain('order_status.is.null,order_status.neq.paid');
  });
});
