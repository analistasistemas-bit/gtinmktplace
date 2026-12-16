import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { importarPedidosDoItem, lerItens, lerOferta } from '../ml-oferta.ts';
import { refBaixa } from '../../estoque/baixa.ts';
import { carregarCatalogo } from '../../faturamento/io.ts';

// Só o catálogo é falso (como em conciliacao.test.ts): pedidos, envio e baixa são os reais.
vi.mock('../../faturamento/io.ts', async (original) => ({
  ...(await original<typeof import('../../faturamento/io.ts')>()),
  carregarCatalogo: vi.fn(async () => ({
    idsPubliai: new Set(['MLB1']),
    codigoResolver: (id: string | null) => (id === 'MLB1' ? 'SKU-1' : null),
    eanResolver: () => null,
    infoPorGtin: new Map(),
    custoVigenteResolver: () => null,
  })),
}));

// fetch falso por caminho; nunca o ML real.
function fetchFalso(rotas: Record<string, unknown>, chamadas: string[] = []): typeof fetch {
  return (async (url: string) => {
    const caminho = String(url).replace('https://api.mercadolibre.com', '');
    chamadas.push(caminho);
    const chave = Object.keys(rotas).find((k) => caminho.startsWith(k));
    if (!chave) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify(rotas[chave]), { status: 200, headers: { 'x-version': '3' } });
  }) as typeof fetch;
}

const base = {
  '/user-products/UP-N/stock': { locations: [{ type: 'selling_address', quantity: 1 }] },
  '/users/me': { id: 99 },
};

describe('lerOferta: busca por UP vazia (indexação logo depois do CREATE)', () => {
  it('lança com buscaVazia quando a busca não traz item nenhum', async () => {
    const f = fetchFalso({ ...base, '/users/99/items/search': { results: [], paging: { total: 0 } } });
    const erro = await lerOferta('tok', 'UP-N', ['MLB-N'], f).catch((e) => e);
    expect(erro).toBeInstanceOf(Error);
    expect(erro.message).toBe('UP UP-N: 0 de 0 itens lidos');
    expect(erro.buscaVazia).toBe(true);
  });

  it('página vazia com total > 0 é busca incompleta, não indexação', async () => {
    const f = fetchFalso({ ...base, '/users/99/items/search': { results: [], paging: { total: 2 } } });
    const erro = await lerOferta('tok', 'UP-N', ['MLB-N'], f).catch((e) => e);
    expect(erro).toBeInstanceOf(Error);
    expect(erro.buscaVazia).toBe(false);
  });
});

describe('lerItens: leitura direta, sem a busca por UP', () => {
  it('lê status e sub_status pelo /items/bulk', async () => {
    const chamadas: string[] = [];
    const f = fetchFalso({
      '/items/bulk': [{ status_code: 200, body: { id: 'MLB-N', user_product_id: 'UP-N', status: 'paused', sub_status: [] } }],
    }, chamadas);
    expect(await lerItens('tok', 'UP-N', ['MLB-N'], f)).toEqual([{ id: 'MLB-N', status: 'paused', subStatus: [] }]);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]).toMatch(/^\/items\/bulk\?ids=MLB-N&/);
  });

  it('item de outro UP lança', async () => {
    const f = fetchFalso({
      '/items/bulk': [{ status_code: 200, body: { id: 'MLB-N', user_product_id: 'UP-X', status: 'paused', sub_status: [] } }],
    });
    await expect(lerItens('tok', 'UP-N', ['MLB-N'], f)).rejects.toThrow(/outro UP/);
  });
});

// ADR-0223: a importação da saga lê o envio de cada pedido pago antes de baixar.
describe('importarPedidosDoItem: logística do envio', () => {
  function bancoFalso() {
    const baixas: string[] = [];
    const obrigacoes: Array<Record<string, unknown>> = [];
    // deno-lint-ignore no-explicit-any
    const q: any = {
      select: () => q, eq: () => q, is: () => q, neq: () => q, order: () => q, limit: () => q, in: () => q,
      gt: () => q, gte: () => q, update: () => q,
      insert: () => Promise.resolve({ error: null }), upsert: () => Promise.resolve({ error: null }),
      maybeSingle: () => Promise.resolve({
        data: { familias: { codigo_pai: 'PAI-1', kit_base_codigo_pai: null, kit_multiplicador: null } }, error: null,
      }),
      then: (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res),
    };
    const admin = {
      from: () => q,
      rpc: (fn: string, a: Record<string, unknown>) => {
        if (fn === 'registrar_pendencia_kit') { obrigacoes.push(a); return Promise.resolve({ data: null, error: null }); }
        if (fn !== 'baixar_estoque') return Promise.resolve({ data: null, error: null });
        baixas.push(a.p_ref as string);
        return Promise.resolve({
          data: { aplicado: true, motivo: 'venda', codigo_pai: 'PAI-1', movimento_id: 'm', estoque_anterior: 9,
            quantidade_pedida: a.p_qtd, quantidade_aplicada: a.p_qtd },
          error: null,
        });
      },
    } as unknown as SupabaseClient;
    return { admin, baixas, obrigacoes };
  }
  const pedido = (id: number) => ({
    id, status: 'paid', seller: { id: 77 }, shipping: { id: 500 + id }, order_items: [{ item: { id: 'MLB1' }, quantity: 2 }],
  });
  const fetchPedidos = (envio: Record<string, { status: number; corpo: unknown }>) => (async (url: string) => {
    const u = String(url);
    const r = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
    if (u.includes('/users/me')) return r({ id: 77 });
    if (u.includes('/orders/search')) return r({ results: [pedido(10)], paging: { total: 1 } });
    const m = u.match(/\/shipments\/(\d+)/);
    if (m && envio[m[1]]) return r(envio[m[1]].corpo, envio[m[1]].status);
    throw new Error(`rota não prevista: ${u}`);
  }) as unknown as typeof fetch;
  const deps = (f: typeof fetch) => ({ token: 'tok', seller: '77', desde: '2026-11-04T00:00:00.000-03:00', idsPasso1: [], fetch: f });

  it('pedido Full fora de pagos, sem baixa', async () => {
    const b = bancoFalso();
    const r = await importarPedidosDoItem(b.admin, 'org', ['MLB1'],
      deps(fetchPedidos({ '510': { status: 200, corpo: { logistic: { type: 'fulfillment' } } } })));
    expect(r.pagos).toEqual([]);
    expect(b.baixas).toEqual([]);
    expect(b.obrigacoes).toEqual([]);
    expect(r.falhas).toEqual([]);
  });

  it('envio 404: falha + obrigação', async () => {
    const b = bancoFalso();
    const r = await importarPedidosDoItem(b.admin, 'org', ['MLB1'],
      deps(fetchPedidos({ '510': { status: 404, corpo: {} } })));
    expect(b.baixas).toEqual([]);
    expect(b.obrigacoes).toEqual([expect.objectContaining({ p_org: 'org', p_order: '10' })]);
    expect(r.falhas).toEqual(['pedido 10: logística do envio ainda desconhecida']);
  });

  it('envio 404 e catálogo lança: a obrigação já está gravada antes do enriquecimento', async () => {
    const b = bancoFalso();
    vi.mocked(carregarCatalogo).mockRejectedValueOnce(new Error('catálogo fora'));
    const erro = await importarPedidosDoItem(b.admin, 'org', ['MLB1'],
      deps(fetchPedidos({ '510': { status: 404, corpo: {} } }))).catch((e) => e);
    expect(erro).toBeInstanceOf(Error);
    expect(b.baixas).toEqual([]);
    expect(b.obrigacoes).toEqual([expect.objectContaining({ p_org: 'org', p_order: '10' })]);
  });

  it('pedido próprio baixa como hoje', async () => {
    const b = bancoFalso();
    const r = await importarPedidosDoItem(b.admin, 'org', ['MLB1'],
      deps(fetchPedidos({ '510': { status: 200, corpo: { logistic: { type: 'xd_drop_off' } } } })));
    expect(r.pagos.map((o) => o.id)).toEqual([10]);
    expect(b.baixas).toEqual([refBaixa('mercado_livre', 10, 'SKU-1')]);
    expect(b.obrigacoes).toEqual([]);
    expect(r.falhas).toEqual([]);
  });
});

// ADR-0223: oferta de kit com Full ⇔ algum local meli_facility OU algum item com logistic_type fulfillment.
describe('lerOferta: temFull', () => {
  const rotas = (locais: unknown[], shipping?: unknown) => ({
    '/user-products/UP-N/stock': { locations: locais },
    '/users/me': { id: 99 },
    '/users/99/items/search': { results: ['MLB-N'], paging: { total: 1 } },
    '/items/bulk': [{ status_code: 200, body: { id: 'MLB-N', user_product_id: 'UP-N', status: 'active', sub_status: [], shipping } }],
  });

  it('ml-oferta: temFull por meli_facility e por logistic_type', async () => {
    const chamadas: string[] = [];
    const sa = [{ type: 'selling_address', quantity: 1 }];
    const porLocal = await lerOferta('tok', 'UP-N', ['MLB-N'],
      fetchFalso(rotas([...sa, { type: 'meli_facility', quantity: 0 }], { logistic_type: 'xd_drop_off' }), chamadas));
    expect(porLocal.temFull).toBe(true);
    expect(chamadas.find((c) => c.startsWith('/items/bulk'))).toContain('shipping');
    const porItem = await lerOferta('tok', 'UP-N', ['MLB-N'], fetchFalso(rotas(sa, { logistic_type: 'fulfillment' })));
    expect(porItem.temFull).toBe(true);
    expect((await lerOferta('tok', 'UP-N', ['MLB-N'], fetchFalso(rotas(sa, { logistic_type: 'xd_drop_off' })))).temFull).toBe(false);
    expect((await lerOferta('tok', 'UP-N', ['MLB-N'], fetchFalso(rotas(sa)))).temFull).toBe(false);
  });

  it.each(['', '   '])('ml-oferta: /stock 200 com type %j → inconclusivo, lança (N3)', async (tipo) => {
    await expect(lerOferta('tok', 'UP-N', ['MLB-N'], fetchFalso(rotas([{ type: tipo, quantity: 2 }], { logistic_type: 'xd_drop_off' }))))
      .rejects.toThrow('locations inválido');
  });
});
