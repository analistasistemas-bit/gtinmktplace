import { describe, it, expect, vi } from 'vitest';
import {
  CODIGO_PEDIDO_CANCELADO,
  ERRO_PEDIDO_CANCELADO,
  buscarMensagensPack,
  registrarEstadoDoPack,
  registrarEstadoConversa,
  upsertMensagensEstrito,
  marcarConversaCancelada,
  mensagemErroEnvioML,
  ERRO_EM_MEDIACAO,
  resolverMetaPack,
  upsertMensagens,
} from '../mensagens-io';
import type { MensagemML } from '../mensagem-mapper';

const SELLER_ID = 999;
const COMPRADOR_ID = 111;
const META = {
  orderId: 'order-1',
  itemId: 'MLB123',
  itemTitulo: 'Produto X',
  compradorNome: 'Maria Silva',
  compradorNick: 'MARIA_01',
  orderStatus: 'paid',
};

/**
 * Mock do admin client para as DUAS chamadas de `.upsert()` de upsertMensagens: a 1ª encadeada
 * com `.select()` (ignoreDuplicates — devolve só as linhas efetivamente inseridas), a 2ª solta
 * (upsert de verdade, só grava). `idsQueSeraoInseridos`: quais message_ids a 1ª upsert deve
 * devolver como novos (null = default, devolve todas as rows passadas, simulando "tudo novo").
 */
function criarAdminMock(idsQueSeraoInseridos: string[] | null = null) {
  const upsertComSelect = vi.fn((rows: Array<{ message_id: string; direcao: string }>) => ({
    select: vi.fn().mockResolvedValue({
      data: idsQueSeraoInseridos === null
        ? rows.map((r) => ({ message_id: r.message_id, direcao: r.direcao }))
        : rows.filter((r) => idsQueSeraoInseridos.includes(r.message_id)).map((r) => ({ message_id: r.message_id, direcao: r.direcao })),
      error: null,
    }),
  }));
  const upsertSimples = vi.fn().mockResolvedValue({ data: null, error: null });
  let chamada = 0;
  const upsert = vi.fn((rows: unknown) => {
    chamada++;
    return chamada === 1 ? upsertComSelect(rows as Array<{ message_id: string; direcao: string }>) : upsertSimples(rows);
  });
  const from = vi.fn(() => ({ upsert }));
  const admin = { from } as unknown as Parameters<typeof upsertMensagens>[0];
  return { admin, from, upsert };
}

function criarAdminMeta(data: unknown, error: { message: string } | null = null) {
  const maybeSingle = vi.fn().mockResolvedValue({ data, error });
  const limit = vi.fn(() => ({ maybeSingle }));
  const or = vi.fn(() => ({ limit }));
  const eq = vi.fn(() => ({ or }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  return {
    admin: { from } as unknown as Parameters<typeof resolverMetaPack>[0],
    select,
  };
}

function criarAdminMarcarCancelada(options?: {
  mensagensError?: { message: string } | null;
  venda?: { order_id: string | number } | null;
  vendaError?: { message: string } | null;
}) {
  const mensagensBuilder: {
    eq: ReturnType<typeof vi.fn>;
    then: PromiseLike<{ error: { message: string } | null }>['then'];
  } = {
    eq: vi.fn(),
    then: (onfulfilled, onrejected) =>
      Promise.resolve({ error: options?.mensagensError ?? null }).then(onfulfilled, onrejected),
  };
  mensagensBuilder.eq.mockReturnValue(mensagensBuilder);
  const mensagensUpdate = vi.fn().mockReturnValue(mensagensBuilder);

  const maybeSingle = vi.fn().mockResolvedValue({ data: options?.venda ?? null, error: null });
  const limit = vi.fn().mockReturnValue({ maybeSingle });
  const or = vi.fn().mockReturnValue({ limit });
  const selectEq = vi.fn().mockReturnValue({ or });
  const vendasSelect = vi.fn().mockReturnValue({ eq: selectEq });

  const vendasUpdateBuilder: {
    eq: ReturnType<typeof vi.fn>;
    then: PromiseLike<{ error: { message: string } | null }>['then'];
  } = {
    eq: vi.fn(),
    then: (onfulfilled, onrejected) =>
      Promise.resolve({ error: options?.vendaError ?? null }).then(onfulfilled, onrejected),
  };
  vendasUpdateBuilder.eq.mockReturnValue(vendasUpdateBuilder);
  const vendasUpdate = vi.fn().mockReturnValue(vendasUpdateBuilder);

  const from = vi.fn((table: string) => {
    if (table === 'ml_mensagens') return { update: mensagensUpdate };
    if (table === 'ml_vendas') return { select: vendasSelect, update: vendasUpdate };
    throw new Error(`Tabela inesperada: ${table}`);
  });

  return {
    admin: { from } as unknown as Parameters<typeof marcarConversaCancelada>[0],
    from,
    mensagensUpdate,
    mensagensBuilder,
    vendasSelect,
    selectEq,
    or,
    limit,
    maybeSingle,
    vendasUpdate,
    vendasUpdateBuilder,
  };
}

const msgDoComprador = (id: string, dataMl: string): MensagemML => ({
  id, from: { user_id: COMPRADOR_ID }, to: { user_id: SELLER_ID },
  text: `msg ${id}`, message_date: { created: dataMl },
});
const msgDoVendedor = (id: string, dataMl: string): MensagemML => ({
  id, from: { user_id: SELLER_ID }, to: { user_id: COMPRADOR_ID },
  text: `msg ${id}`, message_date: { created: dataMl },
});

describe('upsertMensagens', () => {
  it('N mensagens novas do comprador → novasRecebidas === N', async () => {
    const { admin, upsert } = criarAdminMock(['m1', 'm2']); // 1ª upsert (ignoreDuplicates) insere as duas.
    const msgs = [msgDoComprador('m1', '2026-07-10T10:00:00Z'), msgDoComprador('m2', '2026-07-10T10:01:00Z')];
    const r = await upsertMensagens(admin, 'user-1', 'org-1', 'pack-1', META, SELLER_ID, msgs);
    expect(r.novasRecebidas).toBe(2);
    expect(upsert.mock.calls[0][0]).toEqual(expect.arrayContaining([
      expect.objectContaining({
        order_id: 'order-1',
        item_id: 'MLB123',
        item_titulo: 'Produto X',
        comprador_nome: 'Maria Silva',
        comprador_nick: 'MARIA_01',
        order_status: 'paid',
      }),
    ]));
  });

  it('re-execução com o mesmo payload (nada novo inserido) → novasRecebidas === 0', async () => {
    const { admin } = criarAdminMock([]); // ignoreDuplicates: já existiam, nada é inserido de novo.
    const msgs = [msgDoComprador('m1', '2026-07-10T10:00:00Z'), msgDoComprador('m2', '2026-07-10T10:01:00Z')];
    const r = await upsertMensagens(admin, 'user-1', 'org-1', 'pack-1', META, SELLER_ID, msgs);
    expect(r.novasRecebidas).toBe(0);
  });

  it('mix: 1 conhecida (não inserida) + 1 nova recebida + 1 nova enviada pelo vendedor → novasRecebidas === 1', async () => {
    const { admin } = criarAdminMock(['b', 'c']); // 'a' já existia, não volta na 1ª upsert.
    const msgs = [
      msgDoComprador('a', '2026-07-10T09:00:00Z'), // já conhecida
      msgDoComprador('b', '2026-07-10T10:00:00Z'), // nova, recebida
      msgDoVendedor('c', '2026-07-10T11:00:00Z'), // nova, enviada pelo vendedor
    ];
    const r = await upsertMensagens(admin, 'user-1', 'org-1', 'pack-1', META, SELLER_ID, msgs);
    expect(r.novasRecebidas).toBe(1);
  });

  it('mensagem sem id (message_id vazio) é filtrada e não conta', async () => {
    const { admin } = criarAdminMock(['d1']); // só d1 chega a entrar no upsert (semId é filtrada antes).
    const semId: MensagemML = { from: { user_id: COMPRADOR_ID }, text: 'sem id', message_date: { created: '2026-07-10T12:00:00Z' } };
    const msgs = [msgDoComprador('d1', '2026-07-10T10:00:00Z'), semId];
    const r = await upsertMensagens(admin, 'user-1', 'org-1', 'pack-1', META, SELLER_ID, msgs);
    expect(r.novasRecebidas).toBe(1);
  });

  it('lista vazia → { novasRecebidas: 0 } sem chamar upsert', async () => {
    const { admin, from, upsert } = criarAdminMock([]);
    const r = await upsertMensagens(admin, 'user-1', 'org-1', 'pack-1', META, SELLER_ID, []);
    expect(r).toEqual({ novasRecebidas: 0 });
    expect(from).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('metadados ausentes não enviam null para apagar um snapshot já persistido', async () => {
    const { admin, upsert } = criarAdminMock(['m1']);
    await upsertMensagens(admin, 'user-1', 'org-1', 'pack-1', {
      orderId: null, itemId: null, itemTitulo: null, compradorNome: null, compradorNick: null, orderStatus: null,
    }, SELLER_ID, [msgDoComprador('m1', '2026-07-10T10:00:00Z')]);

    const [row] = upsert.mock.calls[0][0] as Array<Record<string, unknown>>;
    expect(row).not.toHaveProperty('order_id');
    expect(row).not.toHaveProperty('item_id');
    expect(row).not.toHaveProperty('item_titulo');
    expect(row).not.toHaveProperty('comprador_nome');
    expect(row).not.toHaveProperty('comprador_nick');
    expect(row).not.toHaveProperty('order_status');
  });

});

// Emenda ADR-0067 (23/11): o estado é do PACK, em ml_conversas, pela RPC com guarda temporal.
describe('upsertMensagens: estado da conversa', () => {
  const ESTADO = { status: 'blocked', observadoEm: '2026-11-23T10:00:00.000Z' };
  const comRpc = (erro: { message: string } | null = null) => {
    const m = criarAdminMock(null);
    const rpc = vi.fn().mockResolvedValue({ data: null, error: erro });
    return { ...m, rpc, admin: Object.assign(m.admin, { rpc }) };
  };

  it('achado 2: 200 sem mensagens com estado registra o estado e não faz upsert', async () => {
    const { admin, rpc, upsert } = comRpc();
    await upsertMensagens(admin, 'user-1', 'org-1', 'pack-1', META, SELLER_ID, Object.assign([], { conversa: ESTADO }));
    expect(rpc).toHaveBeenCalledWith('registrar_estado_conversa', {
      p_org_id: 'org-1', p_pack_id: 'pack-1', p_status: 'blocked', p_observado_em: ESTADO.observadoEm,
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  it('achado 2: leitura sem conversation_status (mensagem nova) não registra nada', async () => {
    const { admin, rpc } = comRpc();
    await upsertMensagens(admin, 'user-1', 'org-1', 'pack-1', META, SELLER_ID, [msgDoComprador('m1', '2026-07-10T10:00:00Z')]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('linhas de ml_mensagens não carregam estado de conversa', async () => {
    const { admin, upsert } = comRpc();
    await upsertMensagens(admin, 'user-1', 'org-1', 'pack-1', META, SELLER_ID,
      Object.assign([msgDoComprador('m1', '2026-07-10T10:00:00Z')], { conversa: ESTADO }));
    for (const chamada of upsert.mock.calls) {
      for (const row of chamada[0] as Array<Record<string, unknown>>) expect(Object.keys(row).some((k) => k.includes('conversa'))).toBe(false);
    }
  });

  it('sem org não registra', async () => {
    const { admin, rpc } = comRpc();
    await upsertMensagens(admin, 'user-1', null, 'pack-1', META, SELLER_ID, Object.assign([], { conversa: ESTADO }));
    expect(rpc).not.toHaveBeenCalled();
  });

  it('falha ao registrar (só exibição): as duas variantes logam e seguem com o upsert', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const msgs = () => Object.assign([msgDoComprador('m1', '2026-07-10T10:00:00Z')], { conversa: ESTADO });
    const t = comRpc({ message: 'rpc fora' });
    await expect(upsertMensagens(t.admin, 'user-1', 'org-1', 'pack-1', META, SELLER_ID, msgs())).resolves.toEqual({ novasRecebidas: 1 });
    const e = comRpc({ message: 'rpc fora' });
    await expect(upsertMensagensEstrito(e.admin, 'user-1', 'org-1', 'pack-1', META, SELLER_ID, msgs())).resolves.toEqual({ novasRecebidas: 1 });
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });
});

// D (v3): leitura vazia nos chamadores registra só o estado, independente dos metadados.
// Item 1 (5ª revisão): o registro de exibição tem prazo próprio de 3 s; RPC pendurada não segura o chamador.
describe('registro do estado com prazo', () => {
  const ESTADO = { status: 'blocked', observadoEm: '2026-11-23T10:00:00.000Z' };
  const nunca = () => vi.fn(() => new Promise(() => {}));

  it('RPC que nunca responde: registrarEstadoDoPack resolve em 3 s, avisa e não lança', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      let pronto = false;
      const p = registrarEstadoDoPack({ rpc: nunca() } as unknown as Parameters<typeof registrarEstadoDoPack>[0], 'org-1', 'p1',
        Object.assign([], { conversa: ESTADO })).then(() => { pronto = true; });
      await vi.advanceTimersByTimeAsync(2_999);
      expect(pronto).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await p;
      expect(pronto).toBe(true);
      expect(warn).toHaveBeenCalled();
    } finally { warn.mockRestore(); vi.useRealTimers(); }
  });

  it('RPC que nunca responde: o upsert das mensagens acontece depois do prazo (as duas variantes)', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (const fn of [upsertMensagens, upsertMensagensEstrito]) {
        const m = criarAdminMock(null);
        const admin = Object.assign(m.admin, { rpc: nunca() });
        const p = fn(admin, 'user-1', 'org-1', 'pack-1', META, SELLER_ID,
          Object.assign([msgDoComprador('m1', '2026-07-10T10:00:00Z')], { conversa: ESTADO }));
        await vi.advanceTimersByTimeAsync(3_000);
        await expect(p).resolves.toEqual({ novasRecebidas: 1 });
        expect(m.upsert).toHaveBeenCalledTimes(2);
      }
    } finally { warn.mockRestore(); vi.useRealTimers(); }
  });

  it('RPC rápida: devolve o erro dela como antes, sem aviso de prazo', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { message: 'x' } });
    await expect(registrarEstadoConversa({ rpc } as unknown as Parameters<typeof registrarEstadoConversa>[0], 'org-1', 'p1', ESTADO))
      .resolves.toBe('x');
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('registrarEstadoDoPack', () => {
  const ESTADO = { status: 'blocked', observadoEm: '2026-11-23T10:00:00.000Z' };

  it('leitura vazia sem estado: nenhum registro', async () => {
    const rpc = vi.fn();
    await registrarEstadoDoPack({ rpc } as unknown as Parameters<typeof registrarEstadoDoPack>[0], 'org-1', 'p1', []);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('leitura vazia com blocked registra blocked', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: null });
    await registrarEstadoDoPack({ rpc } as unknown as Parameters<typeof registrarEstadoDoPack>[0], 'org-1', 'p1', Object.assign([], { conversa: ESTADO }));
    expect(rpc).toHaveBeenCalledWith('registrar_estado_conversa', {
      p_org_id: 'org-1', p_pack_id: 'p1', p_status: 'blocked', p_observado_em: ESTADO.observadoEm,
    });
  });

  it('sem org não registra; erro ou exceção da RPC loga e não lança', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const rpc = vi.fn();
    await registrarEstadoDoPack({ rpc } as unknown as Parameters<typeof registrarEstadoDoPack>[0], null, 'p1', Object.assign([], { conversa: ESTADO }));
    expect(rpc).not.toHaveBeenCalled();
    for (const r of [vi.fn().mockResolvedValue({ error: { message: 'x' } }), vi.fn().mockRejectedValue(new Error('rede'))]) {
      await expect(registrarEstadoDoPack({ rpc: r } as unknown as Parameters<typeof registrarEstadoDoPack>[0], 'org-1', 'p1',
        Object.assign([], { conversa: ESTADO }))).resolves.toBeUndefined();
    }
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });
});

describe('buscarMensagensPack (não paginada)', () => {
  it('carrega conversation_status.status com o instante de ANTES do fetch (achado 3)', async () => {
    const inicio = new Date('2026-11-23T10:00:00.000Z');
    vi.useFakeTimers({ now: inicio, toFake: ['Date'] });
    vi.stubGlobal('fetch', vi.fn(async () => {
      vi.setSystemTime(new Date('2026-11-23T10:00:05.000Z')); // resposta chega depois
      return new Response(JSON.stringify({
        conversation_status: { status: 'blocked', substatus: 'blocked_by_cancelled_order' }, messages: [{ id: 'a' }],
      }), { status: 200 });
    }));
    const msgs = await buscarMensagensPack('t', 1, 2);
    vi.unstubAllGlobals();
    vi.useRealTimers();
    expect([...msgs]).toEqual([{ id: 'a' }]);
    expect(msgs.conversa).toEqual({ status: 'blocked', observadoEm: inicio.toISOString() });
  });
});

describe('resolverMetaPack', () => {
  it('compõe os metadados completos da venda e do primeiro item', async () => {
    const { admin, select } = criarAdminMeta({
      order_id: 123,
      status: 'paid',
      comprador_nome: 'Maria Silva',
      comprador_nick: 'MARIA_01',
      ml_vendas_itens: [{ ml_item_id: 'MLB123', titulo: 'Produto X' }],
    });

    await expect(resolverMetaPack(admin, 'user-1', 'pack-1')).resolves.toEqual({ ...META, orderId: '123' });
    expect(select).toHaveBeenCalledWith('order_id, status, comprador_nome, comprador_nick, ml_vendas_itens(ml_item_id, titulo)');
  });

  it('erro ao ler a venda não vira metadados ausentes silenciosamente', async () => {
    const { admin } = criarAdminMeta(null, { message: 'database unavailable' });

    await expect(resolverMetaPack(admin, 'user-1', 'pack-1')).rejects.toThrow('resolver meta pack: database unavailable');
  });
});

describe('regras de envio pós-venda', () => {
  it('traduz bloqueio por cancelamento e por mediação', () => {
    expect(mensagemErroEnvioML(
      403,
      '{"code":"forbidden","message":"blocked_by_cancelled_order"}',
    )).toBe('Não é possível responder porque o pedido foi cancelado.');
    expect(mensagemErroEnvioML(
      403,
      '{"status_code":403,"code":"forbidden","message":"blocked_by_mediation","stacktrace":null}',
    )).toBe(ERRO_EM_MEDIACAO);
  });

  it('erro genérico sai em pt-BR com o status, sem o texto cru do ML', () => {
    expect(mensagemErroEnvioML(429, 'Too many requests')).toBe('O Mercado Livre recusou a mensagem (erro 429).');
    expect(mensagemErroEnvioML(400, '{"message":"Required request body is missing"}')).toBe('O Mercado Livre recusou a mensagem (erro 400).');
    expect(mensagemErroEnvioML(400, '{"cause":[{"message":"picture does not exist"}]}')).toBe('O Mercado Livre recusou a mensagem (erro 400).');
  });
});

describe('constantes de pedido cancelado', () => {
  it('possuem os valores esperados para mensagem e código', () => {
    expect(ERRO_PEDIDO_CANCELADO).toBe('Não é possível responder porque o pedido foi cancelado.');
    expect(CODIGO_PEDIDO_CANCELADO).toBe('pedido_cancelado');
  });
});

describe('marcarConversaCancelada', () => {
  it('atualiza ml_mensagens com order_status: cancelled filtrando por org_id e pack_id', async () => {
    const {
      admin,
      from,
      mensagensUpdate,
      mensagensBuilder,
      vendasSelect,
      selectEq,
      or,
      limit,
      maybeSingle,
      vendasUpdate,
      vendasUpdateBuilder,
    } = criarAdminMarcarCancelada({
      venda: { order_id: 'order-999' },
    });

    await marcarConversaCancelada(admin, 'org-42', 98765);

    expect(from).toHaveBeenCalledWith('ml_mensagens');
    expect(mensagensUpdate).toHaveBeenCalledWith({ order_status: 'cancelled' });
    expect(mensagensBuilder.eq).toHaveBeenNthCalledWith(1, 'org_id', 'org-42');
    expect(mensagensBuilder.eq).toHaveBeenNthCalledWith(2, 'pack_id', '98765');

    expect(from).toHaveBeenCalledWith('ml_vendas');
    expect(vendasSelect).toHaveBeenCalledWith('order_id');
    expect(selectEq).toHaveBeenCalledWith('org_id', 'org-42');
    expect(or).toHaveBeenCalledWith('pack_id.eq.98765,order_id.eq.98765');
    expect(limit).toHaveBeenCalledWith(1);
    expect(maybeSingle).toHaveBeenCalled();

    expect(vendasUpdate).toHaveBeenCalledWith({ status: 'cancelled' });
    expect(vendasUpdateBuilder.eq).toHaveBeenNthCalledWith(1, 'org_id', 'org-42');
    expect(vendasUpdateBuilder.eq).toHaveBeenNthCalledWith(2, 'order_id', 'order-999');
  });

  it('inclui user_id no filtro de ml_vendas se fornecido', async () => {
    const { admin, vendasUpdateBuilder } = criarAdminMarcarCancelada({
      venda: { order_id: 'order-123' },
    });

    await marcarConversaCancelada(admin, 'org-1', 'pack-1', 'user-abc');

    expect(vendasUpdateBuilder.eq).toHaveBeenCalledWith('user_id', 'user-abc');
  });

  it('não tenta atualizar ml_vendas quando não há venda associada ao pack', async () => {
    const { admin, vendasUpdate } = criarAdminMarcarCancelada({ venda: null });

    await marcarConversaCancelada(admin, 'org-1', 'pack-1');

    expect(vendasUpdate).not.toHaveBeenCalled();
  });

  it('propaga erro caso o update de ml_mensagens falhe', async () => {
    const { admin } = criarAdminMarcarCancelada({
      mensagensError: { message: 'falha de conexao' },
    });

    await expect(marcarConversaCancelada(admin, 'org-1', 'pack-1'))
      .rejects.toThrow('marcar conversa cancelada: falha de conexao');
  });

  it('propaga erro caso o update de ml_vendas falhe', async () => {
    const { admin } = criarAdminMarcarCancelada({
      venda: { order_id: 'order-123' },
      vendaError: { message: 'erro ao atualizar venda' },
    });

    await expect(marcarConversaCancelada(admin, 'org-1', 'pack-1'))
      .rejects.toThrow('marcar venda cancelada: erro ao atualizar venda');
  });
});
