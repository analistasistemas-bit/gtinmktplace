import { describe, it, expect } from 'vitest';
import {
  selecionarBaixas, refBaixa, selecionarSemSku, refSemSku,
  registrarBaixaVenda, classificarBaixaSemSaldo, estornarVendaCancelada, comRetryConcorrencia,
} from '../baixa';

describe('selecionarBaixas', () => {
  it('ignora item sem codigo', () => {
    expect(selecionarBaixas([{ codigo: null, quantity: 2 }])).toEqual([]);
  });

  it('ignora quantity <= 0', () => {
    expect(selecionarBaixas([
      { codigo: 'A1', quantity: 0 },
      { codigo: 'A2', quantity: -1 },
    ])).toEqual([]);
  });

  it('mantém item válido', () => {
    expect(selecionarBaixas([{ codigo: '02835002RS', quantity: 3 }]))
      .toEqual([{ codigo: '02835002RS', quantity: 3 }]);
  });

  it('agrega o mesmo sku repetido no mesmo pedido', () => {
    expect(selecionarBaixas([
      { codigo: 'A1', quantity: 1 },
      { codigo: 'A1', quantity: 2 },
    ])).toEqual([{ codigo: 'A1', quantity: 3 }]);
  });

  it('preserva a ordem de primeira aparição', () => {
    expect(selecionarBaixas([
      { codigo: 'B', quantity: 1 },
      { codigo: 'A', quantity: 1 },
      { codigo: 'B', quantity: 1 },
    ])).toEqual([{ codigo: 'B', quantity: 2 }, { codigo: 'A', quantity: 1 }]);
  });

  it('lista vazia devolve vazio', () => {
    expect(selecionarBaixas([])).toEqual([]);
  });
});

describe('refBaixa', () => {
  it('é canal-agnóstica por construção — o canal entra na chave', () => {
    expect(refBaixa('mercado_livre', 123, 'A1')).toBe('mercado_livre:123:A1');
    expect(refBaixa('shopee', 123, 'A1')).toBe('shopee:123:A1');
  });

  it('aceita orderId string ou número sem mudar a chave', () => {
    expect(refBaixa('mercado_livre', '123', 'A1')).toBe(refBaixa('mercado_livre', 123, 'A1'));
  });
});

// Incidente 2026-08-11 (org DSA): 12 unidades venderam sem baixar e sem deixar rastro, porque
// o item sem código era descartado calado por selecionarBaixas.
describe('selecionarSemSku', () => {
  it('separa os itens de venda paga que não têm SKU resolvido', () => {
    expect(selecionarSemSku([
      { codigo: 'A1', quantity: 1 },
      { codigo: null, quantity: 2, ml_item_id: 'MLB1', titulo: 'Sabonete' },
    ])).toEqual([{ codigo: null, quantity: 2, ml_item_id: 'MLB1', titulo: 'Sabonete' }]);
  });

  it('não considera item sem código e sem quantidade', () => {
    expect(selecionarSemSku([{ codigo: null, quantity: 0 }])).toEqual([]);
  });

  it('pedido inteiro com SKU não gera diagnóstico', () => {
    expect(selecionarSemSku([{ codigo: 'A1', quantity: 1 }])).toEqual([]);
  });
});

describe('refSemSku', () => {
  it('é única por (canal, pedido, item externo)', () => {
    expect(refSemSku('mercado_livre', 123, 'MLB1')).toBe('venda_sem_sku:mercado_livre:123:MLB1');
    expect(refSemSku('mercado_livre', 123, 'MLB2'))
      .not.toBe(refSemSku('mercado_livre', 123, 'MLB1'));
  });

  it('item sem id ainda gera chave estável — o sync roda várias vezes por pedido', () => {
    expect(refSemSku('mercado_livre', 123, null)).toBe('venda_sem_sku:mercado_livre:123:sem-item');
    expect(refSemSku('mercado_livre', 123, null)).toBe(refSemSku('mercado_livre', 123, null));
  });
});

describe('registrarBaixaVenda — venda sem SKU', () => {
  // SKU comum, nunca kit — mesma razão dos fakes abaixo.
  function adminFake(over: {
    insertErro?: { code: string; message: string };
    rpc?: { aplicado: boolean; motivo: string };
  } = {}) {
    const inserts: Record<string, unknown>[] = [];
    return {
      inserts,
      from: (tabela: string) => {
        if (tabela === 'variacoes') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({ limit: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }),
                }),
              }),
            }),
          };
        }
        return {
          insert: (linha: Record<string, unknown>) => {
            inserts.push(linha);
            return Promise.resolve({ error: over.insertErro ?? null });
          },
          select: () => ({
            eq: () => ({
              in: () => Promise.resolve({ data: [], error: null }),   // nenhum item já 'sem SKU'
              is: () => ({
                neq: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }) }),
              }),
            }),
          }),
        };
      },
      // A RPC real sempre devolve jsonb; `aplicado: false` = já baixado antes (idempotência).
      rpc: () => Promise.resolve({
        data: over.rpc ?? { aplicado: false, motivo: 'duplicata' },
        error: null,
      }),
    };
  }

  const pedido = {
    orgId: 'org1', canal: 'mercado_livre', orderId: 999, logistica: 'propria' as const,
    itens: [{ codigo: null, quantity: 3, ml_item_id: 'MLB7389260688', titulo: 'NIVEA Sabonete' }],
  };

  it('grava movimento informativo no ledger em vez de descartar em silêncio', async () => {
    const admin = adminFake();
    const r = await registrarBaixaVenda(admin as never, pedido);
    expect(admin.inserts).toHaveLength(1);
    expect(admin.inserts[0]).toMatchObject({
      org_id: 'org1',
      motivo: 'venda_sku_nao_encontrado',
      quantidade: 0,
      quantidade_pedida: 3,
      codigo_pai: '',
      referencia_externa: 'venda_sem_sku:mercado_livre:999:MLB7389260688',
    });
    expect(r.semSku).toEqual([{ titulo: 'NIVEA Sabonete', mlItemId: 'MLB7389260688', quantidade: 3 }]);
  });

  // codigo_pai vazio mantém o movimento fora do índice de outbox: sem produto resolvido não
  // existe para onde empurrar estoque.
  it('o diagnóstico nunca vira push', async () => {
    const admin = adminFake();
    await registrarBaixaVenda(admin as never, pedido);
    expect(admin.inserts[0].codigo_pai).toBe('');
    expect(admin.inserts[0].push_enfileirado_em).toBeTruthy();
  });

  it('duplicata (23505) é o caminho normal — o sync roda várias vezes por pedido', async () => {
    const admin = adminFake({ insertErro: { code: '23505', message: 'duplicate key' } });
    const r = await registrarBaixaVenda(admin as never, pedido);
    expect(r.semSku).toHaveLength(1);
  });

  it('erro real no insert não derruba a baixa nem reporta o item como registrado', async () => {
    const admin = adminFake({ insertErro: { code: '42501', message: 'permission denied' } });
    const r = await registrarBaixaVenda(admin as never, pedido);
    expect(r.semSku).toEqual([]);
  });

  it('pedido só com SKU válido não grava diagnóstico nenhum', async () => {
    const admin = adminFake();
    await registrarBaixaVenda(admin as never, {
      ...pedido, itens: [{ codigo: 'A1', quantity: 1 }],
    });
    expect(admin.inserts).toHaveLength(0);
  });
});

// Incidente 2026-08-13 (linha Xik, cor Azul): a variação sumiu do banco mas seguiu vendendo no
// ML. O pedido trazia o SKU (seller_custom_field), então o item NÃO era "sem SKU" — a RPC
// devolvia `sku_nao_encontrado` e o laço seguia calado. Um SKU que o catálogo não conhece é
// exatamente o caso em que só o operador pode agir.
describe('registrarBaixaVenda — SKU desconhecido pelo catálogo', () => {
  // SKU comum, nunca kit: `variacoes` devolve família sem `kit_base_codigo_pai`, então
  // `resolverOrigemEstoque` cai no ramo neutro (codigoCanonico = o próprio código, multiplicador 1).
  function adminFake(rpc: { aplicado: boolean; motivo: string }) {
    return {
      from: (tabela: string) => {
        if (tabela === 'variacoes') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({ limit: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }),
                }),
              }),
            }),
          };
        }
        return {
          insert: () => Promise.resolve({ error: null }),
          select: () => ({
            eq: () => ({
              in: () => Promise.resolve({ data: [], error: null }),   // nenhum item já 'sem SKU'
              is: () => ({
                neq: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }) }),
              }),
            }),
          }),
        };
      },
      rpc: () => Promise.resolve({ data: rpc, error: null }),
    };
  }

  const pedido = {
    orgId: 'org1', canal: 'mercado_livre', orderId: 999, logistica: 'propria' as const,
    itens: [{ codigo: '00220809', quantity: 2, ml_item_id: 'MLB7010890734', titulo: 'Linha Azul' }],
  };

  it('reporta o SKU que a RPC não achou no catálogo', async () => {
    const admin = adminFake({ aplicado: false, motivo: 'sku_nao_encontrado' });
    const r = await registrarBaixaVenda(admin as never, pedido);
    expect(r.skuDesconhecido).toEqual([{ codigo: '00220809', quantidade: 2 }]);
  });

  it('duplicata (já baixado antes) não vira alerta de SKU desconhecido', async () => {
    const admin = adminFake({ aplicado: false, motivo: 'duplicata' });
    const r = await registrarBaixaVenda(admin as never, pedido);
    expect(r.skuDesconhecido).toEqual([]);
  });

  it('baixa aplicada não vira alerta', async () => {
    const admin = adminFake({ aplicado: true, motivo: 'venda' });
    const r = await registrarBaixaVenda(admin as never, pedido);
    expect(r.skuDesconhecido).toEqual([]);
  });

  // ADR-0200 (Task 7, fix 1): a cópia canônica do SKU de kit com variação trocou enquanto a baixa esperava o
  // lock. A RPC recusa sem gravar nada; repetir resolve a cópia nova.
  it('canonica_trocou: repete a RPC na hora e baixa', async () => {
    const admin = adminFake({ aplicado: true, motivo: 'venda' });
    const respostas = [
      { data: null, error: { message: 'canonica_trocou: a cópia canônica de 00220809 mudou durante a operação. Repita.' } },
      { data: { aplicado: true, motivo: 'venda' }, error: null },
    ];
    let chamadas = 0;
    admin.rpc = () => Promise.resolve(respostas[chamadas++] as never);
    const r = await registrarBaixaVenda(admin as never, pedido);
    expect(chamadas).toBe(2);
    expect(r.falhas).toEqual([]);
  });

  it('canonica_trocou insistente: desiste depois de 3 tentativas e vira falha (retry no próximo evento)', async () => {
    const admin = adminFake({ aplicado: true, motivo: 'venda' });
    let chamadas = 0;
    admin.rpc = () => { chamadas++; return Promise.resolve({ data: null, error: { message: 'canonica_trocou: x' } } as never); };
    const r = await registrarBaixaVenda(admin as never, pedido);
    expect(chamadas).toBe(3);
    expect(r.falhas).toHaveLength(1);
  });

  it('comRetryConcorrencia (INSERT de variação do ingest/adicionar): 40001 e 40P01 repetem; outro erro não', async () => {
    const seq = (erros: Array<{ code: string } | null>) => {
      let n = 0;
      return { f: () => Promise.resolve({ error: erros[n++] ?? null }), n: () => n };
    };
    const a = seq([{ code: '40001' }, null]);
    expect((await comRetryConcorrencia(a.f)).error).toBeNull();
    expect(a.n()).toBe(2);
    const b = seq([{ code: '40P01' }, { code: '40P01' }, { code: '40P01' }, null]);
    expect((await comRetryConcorrencia(b.f)).error).toEqual({ code: '40P01' });
    expect(b.n()).toBe(3);
    const c = seq([{ code: '23514' }, null]);
    expect((await comRetryConcorrencia(c.f)).error).toEqual({ code: '23514' });
    expect(c.n()).toBe(1);
  });

  it('estorno com canonica_trocou também repete', async () => {
    const admin = adminFake({ aplicado: true, motivo: 'venda' });
    let chamadas = 0;
    admin.rpc = () => Promise.resolve((chamadas++ === 0
      ? { data: null, error: { message: 'canonica_trocou: x' } }
      : { data: null, error: null }) as never);
    const r = await estornarVendaCancelada(admin as never, pedido);
    expect(chamadas).toBe(2);
    expect(r.falhas).toEqual([]);
  });
});

describe('classificarBaixaSemSaldo', () => {
  it('anterior=1, pedido=1, aplicado=1 → ok (sem alerta, última unidade atendida)', () => {
    expect(classificarBaixaSemSaldo({ estoque_anterior: 1, quantidade_pedida: 1, quantidade_aplicada: 1 }, 1))
      .toBe('ok');
  });

  it('anterior=2, pedido=2, aplicado=2 → ok', () => {
    expect(classificarBaixaSemSaldo({ estoque_anterior: 2, quantidade_pedida: 2, quantidade_aplicada: 2 }, 2))
      .toBe('ok');
  });

  it('anterior=1, pedido=3, aplicado=1 → parcial (venda acima do saldo)', () => {
    expect(classificarBaixaSemSaldo({ estoque_anterior: 1, quantidade_pedida: 3, quantidade_aplicada: 1 }, 3))
      .toBe('parcial');
  });

  it('anterior=0, pedido=1, aplicado=0 → desync (ML vendeu com PubliAI zerado)', () => {
    expect(classificarBaixaSemSaldo({ estoque_anterior: 0, quantidade_pedida: 1, quantidade_aplicada: 0 }, 1))
      .toBe('desync');
  });

  it('usa fallback de pedido se quantidade_pedida não estiver no retorno', () => {
    expect(classificarBaixaSemSaldo({ estoque_anterior: 1, quantidade_aplicada: 1 }, 1)).toBe('ok');
    expect(classificarBaixaSemSaldo({ estoque_anterior: 1, quantidade_aplicada: 1 }, 3)).toBe('parcial');
    expect(classificarBaixaSemSaldo({ estoque_anterior: 0, quantidade_aplicada: 0 }, 1)).toBe('desync');
  });

  it('deriva quantidade_aplicada do estoque_anterior se omitida', () => {
    expect(classificarBaixaSemSaldo({ estoque_anterior: 0 }, 1)).toBe('desync');
    expect(classificarBaixaSemSaldo({ estoque_anterior: 2 }, 5)).toBe('parcial');
    expect(classificarBaixaSemSaldo({ estoque_anterior: 5 }, 5)).toBe('ok');
  });
});

describe('registrarBaixaVenda — saldo insuficiente vs desync ML', () => {
  // SKU comum, nunca kit — mesma razão do fake acima.
  function adminFake(rpc: {
    aplicado: boolean;
    motivo: string;
    estoque_anterior?: number;
    quantidade_pedida?: number;
    quantidade_aplicada?: number;
  }) {
    return {
      from: (tabela: string) => {
        if (tabela === 'variacoes') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  order: () => ({ limit: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }),
                }),
              }),
            }),
          };
        }
        return {
          insert: () => Promise.resolve({ error: null }),
          select: () => ({
            eq: () => ({
              in: () => Promise.resolve({ data: [], error: null }),   // nenhum item já 'sem SKU'
              is: () => ({
                neq: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }) }),
              }),
            }),
          }),
        };
      },
      rpc: () => Promise.resolve({ data: rpc, error: null }),
    };
  }

  const pedido = {
    orgId: 'org1', canal: 'mercado_livre', orderId: 999, logistica: 'propria' as const,
    itens: [{ codigo: '00220809', quantity: 3, ml_item_id: 'MLB7010890734', titulo: 'Linha Azul' }],
  };

  it('baixa normal (anterior >= pedido) não gera alertas', async () => {
    const admin = adminFake({
      aplicado: true,
      motivo: 'venda',
      estoque_anterior: 5,
      quantidade_pedida: 3,
      quantidade_aplicada: 3,
    });
    const r = await registrarBaixaVenda(admin as never, pedido);
    expect(r.vendaAcimaSaldo).toEqual([]);
    expect(r.desyncMl).toEqual([]);
  });

  it('baixa da última unidade (anterior=1, pedido=1, aplicado=1) não gera alerta', async () => {
    const admin = adminFake({
      aplicado: true,
      motivo: 'venda',
      estoque_anterior: 1,
      quantidade_pedida: 1,
      quantidade_aplicada: 1,
    });
    const r = await registrarBaixaVenda(admin as never, {
      ...pedido,
      itens: [{ codigo: '00220809', quantity: 1, ml_item_id: 'MLB7010890734', titulo: 'Linha Azul' }],
    });
    expect(r.vendaAcimaSaldo).toEqual([]);
    expect(r.desyncMl).toEqual([]);
  });

  it('venda parcial (anterior=1, pedido=3, aplicado=1) gera vendaAcimaSaldo', async () => {
    const admin = adminFake({
      aplicado: true,
      motivo: 'venda',
      estoque_anterior: 1,
      quantidade_pedida: 3,
      quantidade_aplicada: 1,
    });
    const r = await registrarBaixaVenda(admin as never, pedido);
    expect(r.vendaAcimaSaldo).toEqual([
      { codigo: '00220809', pedido: 3, anterior: 1, aplicado: 1, kitCodigoPai: null, multiplicador: 1 },
    ]);
    expect(r.desyncMl).toEqual([]);
  });

  it('venda desync ML (anterior=0, pedido=1, aplicado=0) gera desyncMl', async () => {
    const admin = adminFake({
      aplicado: true,
      motivo: 'venda',
      estoque_anterior: 0,
      quantidade_pedida: 1,
      quantidade_aplicada: 0,
    });
    const r = await registrarBaixaVenda(admin as never, {
      ...pedido,
      itens: [{ codigo: '00220809', quantity: 1, ml_item_id: 'MLB7010890734', titulo: 'Linha Azul' }],
    });
    expect(r.vendaAcimaSaldo).toEqual([]);
    expect(r.desyncMl).toEqual([
      { codigo: '00220809', pedido: 1, kitCodigoPai: null, multiplicador: 1 },
    ]);
  });
});

// Decisão do Diego (08/12/2026): item que já foi registrado como "venda sem SKU" NÃO baixa
// sozinho depois que o anúncio é vinculado — o aviso mandou o operador ajustar à mão, e a baixa
// tardia descontaria duas vezes. O sync-venda roda a cada aviso de envio, por semanas.
describe('registrarBaixaVenda — item já registrado como venda sem SKU', () => {
  function adminFake(over: { jaSemSku?: string[]; leituraErro?: boolean } = {}) {
    const rpcs: Record<string, unknown>[] = [];
    return {
      rpcs,
      from: (tabela: string) => {
        if (tabela === 'variacoes') {
          return {
            select: () => ({ eq: () => ({ eq: () => ({
              order: () => ({ limit: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }),
            }) }) }),
          };
        }
        return {
          insert: () => Promise.resolve({ error: null }),
          select: () => ({
            eq: () => ({
              in: (_c: string, refs: string[]) => Promise.resolve(over.leituraErro
                ? { data: null, error: { message: 'timeout' } }
                : { data: (over.jaSemSku ?? []).filter((r) => refs.includes(r)).map((r) => ({ referencia_externa: r })), error: null }),
              is: () => ({ neq: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }) }) }),
            }),
          }),
        };
      },
      rpc: (_n: string, args: Record<string, unknown>) => {
        rpcs.push(args);
        return Promise.resolve({ data: { aplicado: true, motivo: 'ok' }, error: null });
      },
    };
  }
  const pedido = {
    orgId: 'org1', canal: 'mercado_livre', orderId: 999, logistica: 'propria' as const,
    itens: [
      { codigo: 'A1', quantity: 2, ml_item_id: 'MLB1' },   // vinculado depois do aviso de sem SKU
      { codigo: 'B2', quantity: 1, ml_item_id: 'MLB2' },   // sempre teve SKU
    ],
  };

  it('vinculado depois: não baixa o item que já foi "sem SKU", baixa os outros', async () => {
    const admin = adminFake({ jaSemSku: ['venda_sem_sku:mercado_livre:999:MLB1'] });
    const r = await registrarBaixaVenda(admin as never, pedido);
    expect(admin.rpcs.map((a) => a.p_ref)).toEqual(['mercado_livre:999:B2']);
    expect(r.falhas).toEqual([]);
  });

  it('1ª execução com 2 linhas do mesmo anúncio (uma sem código): a com código baixa', async () => {
    const admin = adminFake();
    await registrarBaixaVenda(admin as never, {
      ...pedido, itens: [{ codigo: null, quantity: 1, ml_item_id: 'MLB1' }, { codigo: 'A1', quantity: 2, ml_item_id: 'MLB1' }],
    });
    expect(admin.rpcs.map((a) => a.p_ref)).toEqual(['mercado_livre:999:A1']);
  });

  it('sem registro anterior: baixa tudo como antes', async () => {
    const admin = adminFake();
    await registrarBaixaVenda(admin as never, pedido);
    expect(admin.rpcs.map((a) => a.p_ref)).toEqual(['mercado_livre:999:A1', 'mercado_livre:999:B2']);
  });

  it('leitura do ledger falhou: não baixa nada e reporta falha (o próximo evento repete)', async () => {
    const admin = adminFake({ leituraErro: true });
    const r = await registrarBaixaVenda(admin as never, pedido);
    expect(admin.rpcs).toHaveLength(0);
    expect(r.falhas.map((f) => f.codigo)).toEqual(['A1', 'B2']);
  });
});

// ADR-0223: venda Full não baixa; logística desconhecida não baixa e pede obrigação durável ao chamador.
describe('registrarBaixaVenda — logística do pedido', () => {
  function adminContador() {
    const conta = { from: 0, rpc: 0 };
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'in', 'is', 'neq', 'order', 'limit', 'update']) q[m] = () => q;
    q.maybeSingle = () => Promise.resolve({ data: null, error: null });
    q.insert = () => Promise.resolve({ error: null });
    q.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res);
    return {
      conta,
      from: () => { conta.from++; return q; },
      rpc: () => { conta.rpc++; return Promise.resolve({ data: { aplicado: true, motivo: 'venda', estoque_anterior: 5 }, error: null }); },
    };
  }
  const base = { orgId: 'org1', canal: 'mercado_livre', orderId: 1, itens: [{ codigo: 'A1', quantity: 1, ml_item_id: 'MLB1' }] };

  it('fulfillment: zero from/rpc', async () => {
    const admin = adminContador();
    const r = await registrarBaixaVenda(admin as never, { ...base, logistica: 'fulfillment' });
    expect(admin.conta).toEqual({ from: 0, rpc: 0 });
    expect(r.aguardandoLogistica).toBe(false);
    expect(r.pendentesDePush).toEqual([]);
    expect(r.falhas).toEqual([]);
  });

  it('desconhecida: aguardandoLogistica, zero from/rpc', async () => {
    const admin = adminContador();
    const r = await registrarBaixaVenda(admin as never, { ...base, logistica: 'desconhecida' });
    expect(admin.conta).toEqual({ from: 0, rpc: 0 });
    expect(r.aguardandoLogistica).toBe(true);
  });

  it('propria: igual ao de hoje', async () => {
    const admin = adminContador();
    const r = await registrarBaixaVenda(admin as never, { ...base, logistica: 'propria' });
    expect(admin.conta.rpc).toBe(1);
    expect(r.aguardandoLogistica).toBe(false);
  });

  it('retry da venda Full: zero baixa nas duas', async () => {
    const admin = adminContador();
    await registrarBaixaVenda(admin as never, { ...base, logistica: 'fulfillment' });
    await registrarBaixaVenda(admin as never, { ...base, logistica: 'fulfillment' });
    expect(admin.conta).toEqual({ from: 0, rpc: 0 });
  });
});
