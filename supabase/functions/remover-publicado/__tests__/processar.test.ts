import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { removerPublicado } from '../processar';

// Fake admin client: fila FIFO por tabela, consumida na ordem real das queries do
// processar.ts (maybeSingle/then). delete()/update()/storage.remove() só gravam chamadas —
// nunca consomem a fila. Cobre só o que remover-publicado usa.
// ERRO(msg): marcador especial na fila — a próxima query nessa tabela resolve {data:null, error}.
const ERRO = (message: string) => ({ __erro: message });
function ehErro(v: unknown): v is { __erro: string } {
  return !!v && typeof v === 'object' && '__erro' in (v as Record<string, unknown>);
}

function fakeAdmin(filas: Record<string, unknown[]>) {
  const deletes: { tabela: string }[] = [];
  const updates: { tabela: string; payload: Record<string, unknown> }[] = [];
  const removidos: string[][] = [];

  const proximo = (tabela: string) => {
    const fila = filas[tabela] ?? [];
    return fila.length ? fila.shift() : [];
  };

  function chain(tabela: string): any {
    const obj: any = {
      select: () => obj,
      eq: () => obj,
      not: () => obj,
      limit: () => obj,
      in: () => obj,
      order: () => obj, // listarKitsVivos (guard D-10/D-14) termina em .order()
      maybeSingle: async () => {
        const v = proximo(tabela);
        return ehErro(v) ? { data: null, error: { message: v.__erro } } : { data: v, error: null };
      },
      delete: () => {
        deletes.push({ tabela });
        const delObj: any = {
          eq: () => delObj,
          in: () => delObj,
          then: (resolve: any) => {
            const v = proximo(`${tabela}:delete`);
            return Promise.resolve(ehErro(v) ? { data: null, error: { message: v.__erro } } : { data: null, error: null }).then(resolve);
          },
        };
        return delObj;
      },
      update: (payload: Record<string, unknown>) => {
        updates.push({ tabela, payload });
        const updObj: any = {
          eq: () => updObj,
          in: () => updObj,
          then: (resolve: any) => {
            const v = proximo(`${tabela}:update`);
            return Promise.resolve(ehErro(v) ? { data: null, error: { message: v.__erro } } : { data: null, error: null }).then(resolve);
          },
        };
        return updObj;
      },
      then: (resolve: any) => {
        const v = proximo(tabela);
        return Promise.resolve(ehErro(v) ? { data: null, error: { message: v.__erro } } : { data: v, error: null }).then(resolve);
      },
    };
    return obj;
  }

  // ADR-0097: a varredura de movimentos órfãos roda por RPC. Registra a ORDEM junto com os
  // deletes — a varredura só é correta DEPOIS do delete das famílias (antes, o cascade
  // ainda não rodou e o conjunto órfão sai vazio).
  const rpcs: { nome: string; args: unknown; tabelasDeletadasAntes: string[] }[] = [];
  const travas: { nome: string; args: any; deletesAntes: number }[] = [];
  const admin: any = {
    from: (tabela: string) => (tabela === 'ml_item_travas' ? consultaTravas() : chain(tabela)),
    storage: { from: () => ({ remove: async (paths: string[]) => { removidos.push(paths); return { error: null }; } }) },
    rpc: async (nome: string, args: unknown) => {
      // ADR-0200: participação é leitura (fila `rpc:kit_skus_participantes`), não entra em `rpcs`.
      // ADR-0201: trava de escrita por MLB fica fora de `rpcs` (registrada em `travas` com a ordem dos deletes).
      if (nome === 'ml_travar_itens' || nome === 'ml_soltar_itens' || nome === 'ml_estender_trava') {
        travas.push({ nome, args, deletesAntes: deletes.length });
        return { data: rpcTrava(nome, args as any), error: null };
      }
      if (nome === 'kit_skus_participantes') {
        const v = proximo(`rpc:${nome}`);
        return ehErro(v) ? { data: null, error: { message: v.__erro } } : { data: v, error: null };
      }
      rpcs.push({ nome, args, tabelasDeletadasAntes: deletes.map((d) => d.tabela) });
      // ADR-0185: a preparação da republicação é a RPC transacional (testada em SQL, em
      // supabase/tests/preparar_republicacao.sql). Aqui só o contrato: fila `rpc:<nome>` ou um
      // padrão "a vigente é a família pedida, no lote-40".
      if (nome === 'preparar_republicacao') {
        const v = proximo(`rpc:${nome}`);
        if (ehErro(v)) return { data: null, error: { message: v.__erro } };
        const a = args as { p_familia_alvo: string };
        return { data: Array.isArray(v) && v.length ? v : [{ familia_id: a.p_familia_alvo, lote_id: 'lote-40', lotes_afetados: [] }], error: null };
      }
      return { data: 0, error: null };
    },
  };
  return { admin, deletes, updates, removidos, rpcs, travas };
}
let travaLivre = true;

// Espelho stateful de ml_item_travas + ml_travar_itens/ml_estender_trava/ml_soltar_itens (SQL real coberto pelo teste
// SQL da Task 2): dono, tipo e expiração por item. `travaLivre = false` simula uma saga da galeria segurando tudo.
type TravaFake = { dono: string; tipo: string; expira: number | null };
const travasDb = new Map<string, TravaFake>();
beforeEach(() => travasDb.clear());
function rpcTrava(nome: string, a: { p_itens?: string[]; p_dono: string; p_tipo?: string; p_ttl_seg?: number | null; p_seg?: number }) {
  const agora = Date.now();
  if (nome === 'ml_travar_itens') {
    if (!travaLivre) return false;
    const ocupado = a.p_itens!.some((i) => {
      const t = travasDb.get(i);
      return !!t && t.dono !== a.p_dono && (t.tipo === 'galeria' || (t.expira ?? 0) > agora);
    });
    if (ocupado) return false;
    const exp = a.p_tipo === 'escritor' ? agora + a.p_ttl_seg! * 1000 : null;
    for (const i of a.p_itens!) {
      const t = travasDb.get(i);
      const mesma = t && t.dono === a.p_dono && t.tipo === 'escritor' && a.p_tipo === 'escritor';
      travasDb.set(i, { dono: a.p_dono, tipo: a.p_tipo!, expira: mesma ? Math.max(t!.expira!, exp!) : exp });
    }
    return true;
  }
  if (nome === 'ml_estender_trava') {
    let n = 0;
    for (const i of new Set(a.p_itens)) {
      const t = travasDb.get(i);
      if (t && t.dono === a.p_dono && t.tipo === 'escritor') { t.expira = Math.max(t.expira ?? 0, agora + a.p_seg! * 1000); n++; }
    }
    return n === new Set(a.p_itens).size;
  }
  let n = 0;
  for (const [i, t] of [...travasDb]) if (t.dono === a.p_dono && t.tipo === 'escritor') { travasDb.delete(i); n++; }
  return n;
}
function consultaTravas(): any {
  const f: Record<string, unknown> = {};
  const q: any = {
    select: () => q, limit: () => q,
    eq: (c: string, v: unknown) => { f[c] = v; return q; },
    then: (resolve: any) => Promise.resolve({
      data: [...travasDb].filter(([, t]) => (f.dono_id == null || t.dono === f.dono_id) && (f.dono_tipo == null || t.tipo === f.dono_tipo))
        .map(([item_id]) => ({ item_id })),
      error: null,
    }).then(resolve),
  };
  return q;
}

const ORG = 'org-1';
const DONO = 'user-1'; // dono dos paths de Storage (1º segmento de pasta) — membro de ORG
const CANAL = 'mercado_livre';
const CTX = { getToken: async () => 'tok' } as never;
const CONEXAO = { id: 'c', contaExternaId: 'seller-1' } as never;

/** Stub de fetch ML para Remover (ADR-0168): GET sold_quantity + PUT closed/deleted. */
function stubFetchML(
  config: Record<string, { sold_quantity?: number; status?: string; getStatus?: number; logistic?: string }>,
  opts?: { putStatus?: number; failId?: string },
) {
  const excluidos = new Set<string>();
  return vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const m = url.match(/items\/(MLB[^/?]+)/);
    const id = m?.[1];
    if (init?.method === 'PUT' && id) {
      if (opts?.failId === id) return new Response('{}', { status: opts.putStatus ?? 500 });
      const body = JSON.parse(init.body ?? '{}');
      if (body.deleted) { excluidos.add(id); return new Response('{}', { status: 200 }); }
      return new Response('{}', { status: 200 });
    }
    const cfg = id ? config[id] : undefined;
    if (!cfg) return new Response('{}', { status: 404 });
    if (cfg.getStatus) return new Response('{}', { status: cfg.getStatus });
    if (excluidos.has(id!)) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify({
      id,
      sold_quantity: cfg.sold_quantity ?? 0,
      status: cfg.status ?? 'active',
      sub_status: [],
      variations: [],
      pictures: [],
      ...(cfg.logistic ? { shipping: { logistic_type: cfg.logistic } } : {}),
    }), { status: 200 });
  });
}

function depsRemoverML(admin: unknown, ids: string[]) {
  const cfg = Object.fromEntries(ids.map((id) => [id, { sold_quantity: 0 }]));
  vi.stubGlobal('fetch', stubFetchML(cfg));
  return { admin, ctx: CTX, conexao: CONEXAO };
}

describe('removerPublicado — família User Products (ADR-0088: mini-saga de remoção)', () => {
  it('modo republicar pausa filhos, preserva família/imagens e limpa somente vínculos ML', async () => {
    vi.stubGlobal('fetch', stubFetchML({ MLB1: {}, MLB2: {}, MLB3: {} })); // ADR-0223: leitura prévia do shipping
    const { admin, deletes, updates, removidos, rpcs } = fakeAdmin({
      familias: [
        { id: 'fam-1', lote_id: 'lote-40', codigo_pai: '02854309', ml_item_id: 'MLB1', org_id: ORG },
        [],
      ],
      anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false }], [{ mudando_composicao: false }]],
      anuncios_externos_itens: [[
        { sku: 'TAM01', item_externo_id: 'MLB1', retirado: false, status: 'ativo' },
        { sku: 'TAM02', item_externo_id: 'MLB2', retirado: false, status: 'ativo' },
        { sku: 'TAM03', item_externo_id: 'MLB3', retirado: false, status: 'ativo' },
      ]],
    });

    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO, removerComposicao: async () => ({ tipo: 'pronto_para_deletar' }) },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true } as never,
    );

    expect(r).toEqual({ tipo: 'preservada', familiaId: 'fam-1', loteId: 'lote-40' });
    // ADR-0185: o corte local inteiro é a RPC transacional — nada de update/delete solto aqui.
    expect(rpcs.map((c) => c.nome)).toEqual(['preparar_republicacao']);
    expect(rpcs[0].args).toEqual({ p_org: ORG, p_canal: CANAL, p_codigo_pai: '02854309', p_familia_alvo: 'fam-1' });
    expect(deletes).toEqual([]);
    expect(updates.filter((u) => u.tabela !== 'anuncios_externos_itens')).toEqual([]);
    expect(removidos).toEqual([]);
  });

  it('Remover UP: todos sold_quantity=0 → encerra todos os filhos + delete local', async () => {
    const puts: string[] = [];
    vi.stubGlobal('fetch', stubFetchML({ MLB1: { sold_quantity: 0 }, MLB2: { sold_quantity: 0 } }));
    const fetchOrig = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url, init) => {
      if (init?.method === 'PUT') puts.push(String(init.body));
      return fetchOrig(url, init);
    }) as typeof fetch;
    const { admin, deletes } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG },
        [], [], 
        [{ id: 'fam-1', lote_id: 'lote-1', user_id: DONO, capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
        [],
      ],
      anuncios_externos: [[{ id: 'ext-1' }]],
      anuncios_externos_itens: [[
        { sku: 'A', item_externo_id: 'MLB1', retirado: false, status: 'ativo' },
        { sku: 'B', item_externo_id: 'MLB2', retirado: false, status: 'ativo' },
      ]],
      lotes: [],
    });

    const r = await removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();

    expect(r.tipo).toBe('ok');
    expect(deletes.map((d) => d.tabela)).toEqual(['familias', 'anuncios_externos', 'lotes']);
    expect(puts.filter((p) => p.includes('"status":"closed"'))).toHaveLength(2);
    expect(puts.filter((p) => p.includes('"deleted"'))).toHaveLength(2);
  });

  it('republicar: 1+ filhos não confirmam pausado → remocao_pendente, NADA é deletado', async () => {
    vi.stubGlobal('fetch', stubFetchML({ MLB1: {}, MLB2: {}, MLB3: {} })); // ADR-0223: leitura prévia do shipping
    const { admin, deletes } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG },
        [],
      ],
      anuncios_externos: [[{ id: 'ext-1' }]],
      anuncios_externos_itens: [[
        { sku: 'A', item_externo_id: 'MLB1', retirado: false, status: 'ativo' },
        { sku: 'B', item_externo_id: 'MLB2', retirado: false, status: 'ativo' },
      ]],
    });

    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO, removerComposicao: async () => ({ tipo: 'incompleto', pendentes: ['B'] }) },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );

    expect(r).toEqual({ tipo: 'remocao_pendente', pendentes: ['B'] });
    expect(deletes).toEqual([]);
  });

  it('Remover com filhos UP SEM ctx/conexao → lança (ADR-0168 D-5)', async () => {
    const { admin } = fakeAdmin({
      familias: [{ id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, []],
      anuncios_externos: [[{ id: 'ext-1' }]],
      anuncios_externos_itens: [[{ sku: 'A', item_externo_id: 'MLB1', retirado: false, status: 'ativo' }]],
    });
    await expect(removerPublicado({ admin }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL }))
      .rejects.toThrow(/conexão com o Mercado Livre/);
  });

  it('erro ao consultar filhos UP → lança (fail-closed, nunca vira "não é UP" em silêncio)', async () => {
    const { admin } = fakeAdmin({
      familias: [{ id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, []],
      anuncios_externos: [[{ id: 'ext-1' }]],
    });
    const originalFrom = admin.from;
    admin.from = (tabela: string) => {
      if (tabela === 'anuncios_externos_itens') {
        return { select: () => ({ in: () => Promise.resolve({ data: null, error: { message: 'timeout' } }) }) };
      }
      return originalFrom(tabela);
    };
    await expect(removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL }))
      .rejects.toThrow(/consultar filhos UP falhou/);
  });

  it('raiz UP esvaziada → Remover exige ctx e encerra ml_item_id no ML', async () => {
    const cenario = () => fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG },
        [], [],
        [{ id: 'fam-1', lote_id: 'lote-1', user_id: DONO, capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
        [],
      ],
      anuncios_externos: [[{ id: 'ext-1' }]],
      anuncios_externos_itens: [[]],
      lotes: [],
    });
    const { admin: adminSemCtx } = cenario();
    await expect(removerPublicado({ admin: adminSemCtx }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL }))
      .rejects.toThrow(/conexão com o Mercado Livre/);
    const { admin, deletes } = cenario();
    const deps = depsRemoverML(admin, ['MLB1']);
    const r = await removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();
    expect(r.tipo).toBe('ok');
    expect(deletes.map((d) => d.tabela)).toEqual(['familias', 'anuncios_externos', 'lotes']);
  });

  it('família Legacy sem anuncios_externos: Remover exige ctx e consulta ML', async () => {
    const { admin, deletes } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG },
        [], [],
        [{ id: 'fam-1', lote_id: 'lote-1', user_id: DONO, capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
        [],
      ],
      anuncios_externos: [[]],
      lotes: [],
    });
    const deps = depsRemoverML(admin, ['MLB1']);
    const r = await removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();
    expect(r.tipo).toBe('ok');
    expect(deletes.map((d) => d.tabela)).toContain('familias');
  });

  // Revisão Codex: crash no MEIO de uma mudança de composição pode deixar um filho `retirado=true`
  // já ATIVO no ML (crash entre ativar-remoto e marcarAtivo) ou `criacao_incerta` com POST real já
  // feito. `mudando_composicao=true` cobre as duas janelas por completo (ligado ANTES de qualquer
  // mutação remota, só limpo DEPOIS de tudo confirmado) — bloquear aqui evita confiar em
  // `retirado`/`itemExternoId` ambíguos durante essa janela.
  it('raiz com mudando_composicao=true → bloqueia (em_voo), nunca confia em retirado/itemExternoId ambíguos', async () => {
    const { admin, deletes } = fakeAdmin({
      familias: [{ id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, []],
      anuncios_externos: [[{ id: 'ext-1', mudando_composicao: true }]],
    });
    const r = await removerPublicado({ admin }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    expect(r.tipo).toBe('em_voo');
    expect(deletes).toEqual([]);
  });

  // Revisão Codex round 2 (TOCTOU): uma composição pode começar DEPOIS do gate inicial mas ANTES
  // do delete local — a re-checagem imediatamente antes do delete pega essa janela.
  it('re-checagem imediatamente antes do delete: composição começou DEPOIS do gate inicial → aborta (em_voo), nada deletado', async () => {
    const { admin, deletes } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, [],
        [], // kits vivos (guard D-14) — nenhum
        [{ id: 'fam-1', lote_id: 'l1', user_id: DONO, capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
      ],
      // 1ª leitura (gate inicial): mudando_composicao=false. 2ª leitura (re-check pré-delete): true.
      anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false }], [{ mudando_composicao: true }]],
      anuncios_externos_itens: [[]], // UP-esvaziada — sem filhos, pula direto pro delete
    });
    const deps = depsRemoverML(admin, ['MLB1']);
    const r = await removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();
    expect(r.tipo).toBe('em_voo');
    expect(deletes).toEqual([]);
  });

  // Revisão Codex round 3: a re-checagem original rodava DEPOIS do storage.remove(paths) — mesmo
  // abortando o delete do banco, as FOTOS já teriam sido apagadas (irreversível, diferente de "não
  // deletar a linha"). Fix: re-check roda ANTES de qualquer ação destrutiva, storage incluído.
  it('re-checagem roda ANTES de remover fotos do Storage — aborta sem apagar nenhum arquivo', async () => {
    const { admin, deletes, removidos } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, [],
        [], // kits vivos (guard D-14) — nenhum
        [{ id: 'fam-1', lote_id: 'l1', user_id: DONO, capa_storage_path: `${DONO}/capas/x.jpg`, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
      ],
      anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false }], [{ mudando_composicao: true }]],
      anuncios_externos_itens: [[]],
    });
    const deps = depsRemoverML(admin, ['MLB1']);
    const r = await removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();
    expect(r.tipo).toBe('em_voo');
    expect(deletes).toEqual([]);
    expect(removidos).toEqual([]);
  });
});

describe('removerPublicado — fail-closed em erros de query/delete (revisão Codex)', () => {
  it('erro ao consultar a família alvo → lança', async () => {
    const { admin } = fakeAdmin({ familias: [ERRO('timeout')] });
    await expect(removerPublicado({ admin }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL }))
      .rejects.toThrow(/consultar família falhou/);
  });

  it('erro ao consultar em_voo → lança', async () => {
    const { admin } = fakeAdmin({
      familias: [{ id: 'fam-1', codigo_pai: '000', ml_item_id: 'MLB1', org_id: ORG }, ERRO('timeout')],
    });
    await expect(removerPublicado({ admin }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL }))
      .rejects.toThrow(/consultar em_voo falhou/);
  });

  // ADR-0151 D-14: ao contrário de `listarKitsVivos` (fail-open, usado pelo push), esta
  // consulta é inline e fail-closed — o que vem depois é irreversível (pausa no ML, fotos
  // apagadas do Storage).
  it('erro ao consultar kits vinculados → lança (nunca vira "sem kit" em silêncio)', async () => {
    const { admin } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '000', ml_item_id: 'MLB1', org_id: ORG, kit_multiplicador: null },
        [],
        ERRO('timeout'),
      ],
    });
    await expect(removerPublicado({ admin }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL }))
      .rejects.toThrow(/consultar kits vinculados falhou/);
  });

  it('erro ao consultar anuncios_externos → lança (nunca vira "sem filhos UP" em silêncio)', async () => {
    const { admin } = fakeAdmin({
      familias: [{ id: 'fam-1', codigo_pai: '000', ml_item_id: 'MLB1', org_id: ORG }, []],
      anuncios_externos: [ERRO('timeout')],
    });
    await expect(removerPublicado({ admin }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL }))
      .rejects.toThrow(/consultar anuncios_externos falhou/);
  });

  it('erro ao listar famílias pra excluir → lança (nunca reporta ok sem remover nada)', async () => {
    const { admin } = fakeAdmin({
      familias: [{ id: 'fam-1', codigo_pai: '000', ml_item_id: 'MLB1', org_id: ORG }, [], [], ERRO('timeout')],
      anuncios_externos: [[]],
    });
    const deps = depsRemoverML(admin, ['MLB1']);
    await expect(removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL }))
      .rejects.toThrow(/listar famílias pra excluir falhou/);
    vi.unstubAllGlobals();
  });

  it('erro ao deletar familias → lança', async () => {
    const { admin } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '000', ml_item_id: 'MLB1', org_id: ORG }, [],
        [], // kits vivos (guard D-14) — nenhum
        [{ id: 'fam-1', lote_id: 'l1', user_id: DONO, capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
      ],
      anuncios_externos: [[]],
      'familias:delete': [ERRO('constraint')],
    });
    const deps = depsRemoverML(admin, ['MLB1']);
    await expect(removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL }))
      .rejects.toThrow(/deletar familias falhou/);
    vi.unstubAllGlobals();
  });

  it('erro ao deletar anuncios_externos → lança', async () => {
    const { admin } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '000', ml_item_id: 'MLB1', org_id: ORG }, [],
        [], // kits vivos (guard D-14) — nenhum
        [{ id: 'fam-1', lote_id: 'l1', user_id: DONO, capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
      ],
      anuncios_externos: [[]],
      'anuncios_externos:delete': [ERRO('timeout')],
    });
    const deps = depsRemoverML(admin, ['MLB1']);
    await expect(removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL }))
      .rejects.toThrow(/deletar anuncios_externos falhou/);
    vi.unstubAllGlobals();
  });
});

describe('removerPublicado — família Legacy (regressão)', () => {
  it('raiz em anuncios_externos mas SEM linhas em anuncios_externos_itens: remove normalmente', async () => {
    const { admin, deletes, removidos } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, // alvo
        [], // emVoo
        [], // kits vivos (guard D-14) — nenhum
        [{ // paraExcluir
          id: 'fam-1', lote_id: 'lote-1', user_id: DONO,
          capa_storage_path: `${DONO}/capas/x.jpg`, capa2_storage_path: null, capa3_storage_path: null,
          variacoes: [{ imagem_path: `${DONO}/imgs/y.jpg` }],
        }],
        [], // rest do lote (recontarOuRemoverLote) → lote fica vazio
      ],
      anuncios_externos: [[{ id: 'ext-1' }]], // raiz existe (legacy também grava aqui)
      anuncios_externos_itens: [[]], // mas SEM filho técnico UP
      lotes: [],
    });

    const deps = depsRemoverML(admin, ['MLB1']);
    const r = await removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();

    expect(r.tipo).toBe('ok');
    if (r.tipo === 'ok') {
      expect(r.familiasRemovidas).toBe(1);
      expect(r.lotesRemovidos).toBe(1);
    }
    expect(deletes.map((d) => d.tabela)).toEqual(['familias', 'anuncios_externos', 'lotes']);
    expect(removidos).toEqual([[`${DONO}/capas/x.jpg`, `${DONO}/imgs/y.jpg`]]);
  });

  // Guard de posse (F1): `capa*_storage_path` é editável por QUALQUER membro da org via RLS
  // ("familias: update org"), e este remove roda com service_role — a RLS de storage, que só
  // permite apagar sob o próprio prefixo, não se aplica. O dono aceito é o da PRÓPRIA família:
  // travar na org seria mais frouxo que a RLS substituída e deixaria um membro apagar arquivo
  // de um colega. Aqui o path do colega (mesma org) e o de outro tenant são ambos recusados.
  it('só apaga arquivo sob o prefixo do dono da própria família', async () => {
    const { admin, removidos } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG },
        [],
        [], // kits vivos (guard D-14) — nenhum
        [{
          id: 'fam-1', lote_id: 'lote-1', user_id: DONO,
          capa_storage_path: `${DONO}/capas/legitima.jpg`,
          capa2_storage_path: 'colega-da-mesma-org/capas/vitima.jpg',
          capa3_storage_path: 'usuario-de-outra-org/capas/vitima.jpg',
          variacoes: [],
        }],
        [],
      ],
      anuncios_externos: [[]],
      anuncios_externos_itens: [[]],
      lotes: [],
    });

    const deps = depsRemoverML(admin, ['MLB1']);
    await removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();

    expect(removidos).toEqual([[`${DONO}/capas/legitima.jpg`]]);
  });
});

// ADR-0097 — a exclusão não pode deixar movimento de estoque órfão no ledger.
describe('removerPublicado — varredura de movimentos órfãos (ADR-0097)', () => {
  const cenarioRemove = () => fakeAdmin({
    familias: [
      { id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG },
      [],
      [], // kits vivos (guard D-14) — nenhum
      [{
        id: 'fam-1', lote_id: 'lote-1', user_id: DONO,
        capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null,
        variacoes: [],
      }],
      [],
    ],
    anuncios_externos: [[]],
    anuncios_externos_itens: [[]],
    lotes: [],
  });

  it('varre os órfãos da org DEPOIS de deletar as famílias', async () => {
    const { admin, rpcs } = cenarioRemove();

    const deps = depsRemoverML(admin, ['MLB1']);
    await removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();

    expect(rpcs).toHaveLength(1);
    expect(rpcs[0].nome).toBe('limpar_movimentos_orfaos');
    expect(rpcs[0].args).toEqual({ p_org: ORG });
    // A ordem é a regra: antes do delete o cascade das variações ainda não rodou e o
    // conjunto órfão sairia vazio — a varredura não limparia nada.
    expect(rpcs[0].tabelasDeletadasAntes).toContain('familias');
  });

  it('falha da varredura NÃO derruba a exclusão já commitada', async () => {
    const { admin } = cenarioRemove();
    const rpc0 = admin.rpc;
    admin.rpc = async (n: string, a: unknown) => (n.startsWith('ml_') ? rpc0(n, a) : { data: null, error: { message: 'boom' } });

    const deps = depsRemoverML(admin, ['MLB1']);
    const r = await removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();

    expect(r.tipo).toBe('ok');
  });

  it('modo republicar preserva a família — e portanto NÃO varre', async () => {
    // Legacy sem filhos UP: o modo republicar agora pausa o anúncio raiz por GET+PUT no fetch
    // global — item já pausado dispensa o PUT, e o teste segue focado só na varredura.
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({ status: 'paused' }), { status: 200 })));
    const { admin, rpcs } = fakeAdmin({
      familias: [
        { id: 'fam-1', lote_id: 'lote-40', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG },
        [],
      ],
      anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false }], [{ mudando_composicao: false }]],
      anuncios_externos_itens: [[]],
    });

    await removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, {
      familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true,
    });
    vi.unstubAllGlobals();

    // O SKU continua vivo: varrer aqui apagaria o histórico de um produto que só está
    // sendo republicado.
    expect(rpcs.map((c) => c.nome)).toEqual(['preparar_republicacao']);
  });
});

describe('removerPublicado — casos já existentes (regressão)', () => {
  it('família não encontrada', async () => {
    const { admin } = fakeAdmin({ familias: [null] });
    const r = await removerPublicado({ admin }, { familiaId: 'x', orgId: ORG, canal: CANAL });
    expect(r.tipo).toBe('nao_encontrada');
  });

  it('família sem ml_item_id → não publicada', async () => {
    const { admin } = fakeAdmin({ familias: [{ id: 'fam-1', codigo_pai: '000', ml_item_id: null, org_id: ORG }] });
    const r = await removerPublicado({ admin }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    expect(r.tipo).toBe('nao_publicada');
  });

  it('há família em publicando → em_voo', async () => {
    const { admin, deletes } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '000', ml_item_id: 'MLB1', org_id: ORG },
        [{ id: 'fam-2' }], // emVoo não vazio
      ],
    });
    const r = await removerPublicado({ admin }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    expect(r.tipo).toBe('em_voo');
    expect(deletes).toEqual([]);
  });
});

// ADR-0151 D-14: base com kit vinculado ativo não é removível — o kit venderia contra uma base
// que não existe mais e a venda não teria onde debitar. Guard roda ANTES da mini-saga UP (nunca
// pausa nada no ML só para descobrir depois que não pode deletar).
describe('removerPublicado — guard D-14: base com kit vinculado ativo (ADR-0151)', () => {
  it('remover base com kit vinculado ativo é recusado', async () => {
    const { admin, deletes } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '00000010', ml_item_id: 'MLB1', org_id: ORG, kit_multiplicador: null }, // alvo
        [], // emVoo
        [{ codigo_pai: '00000020', kit_multiplicador: 3 }], // consulta de kits vinculados
      ],
    });
    const r = await removerPublicado({ admin }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    expect(r).toEqual({ tipo: 'kit_vinculado_ativo', kits: [{ codigoPai: '00000020', multiplicador: 3 }] });
    expect(deletes).toEqual([]); // nada tocado — nem a mini-saga UP chegou a rodar
  });

  // A DB só devolve kits em STATUS_KIT_VIVO ('pronto'/'publicando'/'publicado') — um kit em
  // 'erro' nunca aparece na resposta real desta consulta (filtro `.in('status', ...)`,
  // verificado contra Postgres real no Step 2 da task). Aqui a fila vazia simula exatamente
  // essa resposta e prova que o código NÃO bloqueia quando não há kit vivo.
  it('kit em erro NÃO bloqueia — a base segue removível (a consulta já filtra fora)', async () => {
    const { admin, deletes } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '00000010', ml_item_id: 'MLB1', org_id: ORG, kit_multiplicador: null },
        [], // emVoo
        [], // consulta de kits vinculados — vazia, como a DB devolveria com o único kit em 'erro'
      ],
      anuncios_externos: [[]],
      lotes: [],
    });
    const deps = depsRemoverML(admin, ['MLB1']);
    const r = await removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();
    expect(r.tipo).not.toBe('kit_vinculado_ativo');
  });
});

// ADR-0154 D-13: componente de Kit Virtual publicado não pode ser removido nem republicado —
// republicar geraria um user_product_id novo e o kit ficaria preso ao UP morto (out_of_stock
// permanente, sem erro nenhum). Guard de app: roda ANTES de qualquer mutação, comum aos dois
// ramos (remover e preservarFamilia passam pelo mesmo `return` antes da bifurcação).
//
// `kitsVirtuaisPublicadosBloqueando` faz DUAS queries simples (`kits_virtuais` filtrado por
// status, depois `kits_virtuais_componentes` filtrado por `kit_id in (...)`) — o match por
// `codigo_pai`/`item_externo_id` roda em JS aqui no processar.ts, não dentro de um `.or()` que
// o fake só ecoaria. Isso é o que faz estes testes exercitarem de verdade a lógica de match, e
// não só a fixture: a query 1 (por status) é limitação do fake — o fake não filtra por `.eq()`,
// então "encerrado"/"erro não bloqueiam" só provam o curto-circuito de `kits.length===0`
// (o que a query real produziria depois de filtrar por status). Essa parte (o WHERE real)
// só é verificada contra Postgres de verdade após `db push` — fora de escopo desta task.
describe('removerPublicado — guard D-13: componente de Kit Virtual publicado (ADR-0154)', () => {
  const cenarioBase = () => ({
    familias: [
      { id: 'fam-1', codigo_pai: '00099999', ml_item_id: 'MLB1', org_id: ORG, kit_multiplicador: null },
      [], // emVoo
      [], // kits vinculados (guard D-14) — nenhum
    ],
    anuncios_externos: [[]], // Legacy, sem filhos UP — só codigo_pai/ml_item_id entram no match
  });

  it('remover: componente de kit virtual publicado (match por codigo_pai) é recusado, nada é tocado', async () => {
    const { admin, deletes, updates } = fakeAdmin({
      ...cenarioBase(),
      kits_virtuais: [[{ id: 'kit-1', titulo: 'Kit Verão' }]],
      kits_virtuais_componentes: [[{ kit_id: 'kit-1', codigo_pai: '00099999', item_externo_id: null }]],
    });
    const deps = depsRemoverML(admin, ['MLB1']);
    const r = await removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();
    expect(r).toEqual({ tipo: 'kit_virtual_publicado', kits: ['Kit Verão'] });
    expect(deletes).toEqual([]);
    expect(updates).toEqual([]);
  });

  it('republicar (preservarFamilia): componente de kit virtual publicado também é recusado', async () => {
    const { admin, deletes, updates } = fakeAdmin({
      ...cenarioBase(),
      kits_virtuais: [[{ id: 'kit-1', titulo: 'Kit Verão' }]],
      kits_virtuais_componentes: [[{ kit_id: 'kit-1', codigo_pai: '00099999', item_externo_id: null }]],
    });
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r).toEqual({ tipo: 'kit_virtual_publicado', kits: ['Kit Verão'] });
    expect(deletes).toEqual([]);
    expect(updates).toEqual([]);
  });

  // Prova real do match (não fixture-eco): dois kits publicados na org, só UM tem componente
  // deste produto — só o título dele volta. Se o código ignorasse o match e devolvesse todo
  // kit publicado da org, este teste cairia.
  it('só devolve o(s) kit(s) cujo componente realmente casa — não todo kit publicado da org', async () => {
    const { admin } = fakeAdmin({
      ...cenarioBase(),
      kits_virtuais: [[{ id: 'kit-1', titulo: 'Kit Verão' }, { id: 'kit-2', titulo: 'Kit Sem Relação' }]],
      kits_virtuais_componentes: [[
        { kit_id: 'kit-1', codigo_pai: '00099999', item_externo_id: null }, // casa
        { kit_id: 'kit-2', codigo_pai: '00000001', item_externo_id: 'MLB-outro' }, // não casa
      ]],
    });
    const deps = depsRemoverML(admin, ['MLB1']);
    const r = await removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();
    expect(r).toEqual({ tipo: 'kit_virtual_publicado', kits: ['Kit Verão'] });
  });

  // A query real (`kits_virtuais` filtrada por `status='publicado'`) é o que exclui um kit
  // 'encerrado' ou 'erro' da resposta — quando ela devolve vazio, o guard sequer chega a
  // consultar `kits_virtuais_componentes` (curto-circuito em `kits.length===0`).
  it('componente de kit encerrado NÃO bloqueia — nenhum kit publicado na org (curto-circuito)', async () => {
    const { admin, deletes } = fakeAdmin({
      ...cenarioBase(),
      familias: [
        ...cenarioBase().familias,
        [{ id: 'fam-1', lote_id: 'lote-1', user_id: DONO, capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
        [],
      ],
      kits_virtuais: [[]], // nenhum kit 'publicado' — o encerrado já saiu na query real
      anuncios_externos_itens: [[]],
      lotes: [],
    });
    const deps = depsRemoverML(admin, ['MLB1']);
    const r = await removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();
    expect(r.tipo).toBe('ok');
    expect(deletes.map((d) => d.tabela)).toEqual(['familias', 'anuncios_externos', 'lotes']);
  });

  it('componente de kit em erro NÃO bloqueia — mesma razão (nenhum kit publicado)', async () => {
    const { admin, deletes } = fakeAdmin({
      ...cenarioBase(),
      familias: [
        ...cenarioBase().familias,
        [{ id: 'fam-1', lote_id: 'lote-1', user_id: DONO, capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
        [],
      ],
      kits_virtuais: [[]],
      anuncios_externos_itens: [[]],
      lotes: [],
    });
    const deps = depsRemoverML(admin, ['MLB1']);
    const r = await removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();
    expect(r.tipo).toBe('ok');
  });

  it('família sem nenhuma relação com kit virtual → permite normalmente (fila vazia por omissão)', async () => {
    const { admin, deletes } = fakeAdmin({
      ...cenarioBase(),
      familias: [
        ...cenarioBase().familias,
        [{ id: 'fam-1', lote_id: 'lote-1', user_id: DONO, capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
        [],
      ],
      anuncios_externos_itens: [[]],
      lotes: [],
      // kits_virtuais OMITIDO de propósito: fila ausente resolve como [] (nenhum kit publicado).
    });
    const deps = depsRemoverML(admin, ['MLB1']);
    const r = await removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();
    expect(r.tipo).toBe('ok');
    expect(deletes.map((d) => d.tabela)).toEqual(['familias', 'anuncios_externos', 'lotes']);
  });

  it('família UP com filhos: guard casa por item_externo_id de um filho (não pelo codigo_pai)', async () => {
    const { admin, deletes } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '00099999', ml_item_id: 'MLB1', org_id: ORG, kit_multiplicador: null },
        [],
        [],
      ],
      anuncios_externos: [[{ id: 'ext-1' }]],
      anuncios_externos_itens: [[
        { sku: 'A', item_externo_id: 'MLB1', retirado: false, status: 'ativo' },
        { sku: 'B', item_externo_id: 'MLB2', retirado: false, status: 'ativo' }, // componente do kit
      ]],
      kits_virtuais: [[{ id: 'kit-1', titulo: 'Kit Combo' }]],
      // codigo_pai DIVERGENTE de propósito: só o item_externo_id (do filho B, não da raiz) casa.
      kits_virtuais_componentes: [[{ kit_id: 'kit-1', codigo_pai: '00000000', item_externo_id: 'MLB2' }]],
    });
    vi.stubGlobal('fetch', stubFetchML({ MLB1: {}, MLB2: {} }));
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL },
    );
    vi.unstubAllGlobals();
    expect(r).toEqual({ tipo: 'kit_virtual_publicado', kits: ['Kit Combo'] });
    expect(deletes).toEqual([]);
  });
});

// Modo republicar em família Legacy (sem filhos UP): a saga não roda, então o PRÓPRIO anúncio
// raiz precisa ser pausado no ML antes de cortar o vínculo local — senão ele fica ativo e órfão
// no ML e a republicação (CREATE) gera um duplicado. GET primeiro decide: active → PUT pausar;
// já pausado/closed/moderado → nada a pausar; 404/410 → item já sumiu, seguro seguir; erro
// transiente no GET ou no PUT → aborta SEM tocar nada local (fail-closed, operador tenta de novo).
describe('removerPublicado — modo republicar pausa o anúncio raiz (família Legacy)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  const cenarioLegacy = () => fakeAdmin({
    familias: [
      { id: 'fam-1', lote_id: 'lote-40', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG },
      [],
    ],
    anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false }], [{ mudando_composicao: false }]],
    anuncios_externos_itens: [[]], // Legacy: raiz existe mas sem filho técnico UP
  });

  it('anúncio ativo → GET + PUT pausar no ML, depois preserva e corta vínculos', async () => {
    const puts: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, opts?: { method?: string; body?: string }) => {
      if (opts?.method === 'PUT') { puts.push(String(opts.body)); return new Response('{}', { status: 200 }); }
      return new Response(JSON.stringify({ status: 'active' }), { status: 200 });
    }));
    const { admin, rpcs } = cenarioLegacy();
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r).toEqual({ tipo: 'preservada', familiaId: 'fam-1', loteId: 'lote-40' });
    expect(puts).toEqual([JSON.stringify({ status: 'paused' })]);
    expect(rpcs.map((c) => c.nome)).toEqual(['preparar_republicacao']);
  });

  it('anúncio já pausado/closed → segue SEM PUT (pausar closed daria 400 e travaria a recuperação)', async () => {
    const fetchFake = vi.fn(async (_url: string, opts?: { method?: string }) => {
      if (opts?.method === 'PUT') throw new Error('PUT não deveria acontecer');
      return new Response(JSON.stringify({ status: 'closed' }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchFake);
    const { admin } = cenarioLegacy();
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r.tipo).toBe('preservada');
  });

  it('item já sumiu no ML (404) → segue sem pausar (recuperação de anúncio morto)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"not_found"}', { status: 404 })));
    const { admin } = cenarioLegacy();
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r.tipo).toBe('preservada');
  });

  it('GET transiente (500) → lança e NADA local é alterado (fail-closed)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    const { admin, updates, deletes } = cenarioLegacy();
    await expect(removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    )).rejects.toThrow(/consultar anúncio MLB1 no ML falhou/);
    expect(updates).toEqual([]);
    expect(deletes).toEqual([]);
  });

  it('PUT pausar falha (500) → lança e NADA local é alterado (item de outro seller cai aqui via 403)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, opts?: { method?: string }) => {
      if (opts?.method === 'PUT') return new Response('{"message":"boom"}', { status: 500 });
      return new Response(JSON.stringify({ status: 'active' }), { status: 200 });
    }));
    const { admin, updates, deletes } = cenarioLegacy();
    await expect(removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    )).rejects.toThrow();
    expect(updates).toEqual([]);
    expect(deletes).toEqual([]);
  });

  it('sem ctx/conexao → lança (nunca corta o vínculo sem conseguir pausar)', async () => {
    const { admin, updates } = cenarioLegacy();
    await expect(removerPublicado(
      { admin },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    )).rejects.toThrow(/conexão com o Mercado Livre/);
    expect(updates).toEqual([]);
  });
});

// Republicar: integração das portas reais de pausa (removerComposicaoUP sem injeção).
describe('removerPublicado — republicar integração das portas reais de pausa', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('GET confirma status=paused → preservada (republicar)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/description')) return new Response('{}', { status: 200 });
      return new Response(JSON.stringify({ status: 'paused', seller_id: 'seller-1' }), { status: 200 });
    }));
    const { admin, deletes } = fakeAdmin({
      familias: [{ id: 'fam-1', lote_id: 'l1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, []],
      anuncios_externos: [[{ id: 'ext-1' }], [{ mudando_composicao: false }]],
      anuncios_externos_itens: [[{ sku: 'A', item_externo_id: 'MLB1', retirado: false, status: 'ativo' }]],
    });
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r.tipo).toBe('preservada');
    expect(deletes).toEqual([]); // ADR-0185: o apagar das raízes é dentro da RPC
  });

  it('GET confirma item de OUTRO seller → remocao_pendente (republicar)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({ status: 'active', seller_id: 'outro-seller' }), { status: 200 })));
    const { admin, deletes } = fakeAdmin({
      familias: [{ id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, []],
      anuncios_externos: [[{ id: 'ext-1' }]],
      anuncios_externos_itens: [[{ sku: 'A', item_externo_id: 'MLB1', retirado: false, status: 'ativo' }]],
    });
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r).toEqual({ tipo: 'remocao_pendente', pendentes: ['A'] });
    expect(deletes).toEqual([]);
  });
});

// Lote #78 (2026-12-10): o ML finalizou as 3 cores por categoria incorreta. PUT de pausa em item
// finalizado é recusado, e o Corrigir e republicar ficava preso em `remocao_pendente`.
describe('removerPublicado — republicar família UP com item já finalizado pelo ML', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  const cenario = async (itens: Record<string, Record<string, unknown>>) => {
    const puts: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const id = url.match(/items\/(MLB\d+)/)![1];
      const item = itens[id];
      if (init?.method === 'PUT') {
        puts.push(id);
        if (item.status !== 'active' && item.status !== 'paused') {
          return new Response(JSON.stringify({ message: 'item.status.not_modifiable' }), { status: 400 });
        }
        item.status = 'paused';
      }
      return new Response(JSON.stringify({ id, seller_id: 'seller-1', ...item }), { status: 200 });
    }));
    const { admin, rpcs } = fakeAdmin({
      familias: [{ id: 'fam-1', lote_id: 'l1', codigo_pai: '03188183', ml_item_id: 'MLB1', org_id: ORG }, []],
      anuncios_externos: [[{ id: 'ext-1' }], [{ mudando_composicao: false }]],
      anuncios_externos_itens: [Object.keys(itens).map((id) => (
        { sku: `SKU-${id}`, item_externo_id: id, retirado: false, status: 'ativo' }))],
    });
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    return { r, puts, rpcs: rpcs.map((c) => c.nome) };
  };

  it.each([
    ['closed', { status: 'closed', sub_status: [] }],
    ['under_review + forbidden', { status: 'under_review', sub_status: ['forbidden'] }],
    ['inactive + forbidden/deleted', { status: 'inactive', sub_status: ['forbidden', 'deleted'] }],
  ])('%s → volta à Revisão sem nenhum PUT', async (_nome, item) => {
    const { r, puts, rpcs } = await cenario({ MLB1: { ...item }, MLB2: { ...item } });
    expect(r.tipo).toBe('preservada');
    expect(puts).toEqual([]);
    expect(rpcs).toEqual(['preparar_republicacao']);
  });

  it('cor ainda ativa junto de cor finalizada → pausa só a ativa', async () => {
    const { r, puts } = await cenario({ MLB1: { status: 'closed' }, MLB2: { status: 'active' } });
    expect(r.tipo).toBe('preservada');
    expect(puts).toEqual(['MLB2']);
  });

  it.each([
    ['em análise sem infração confirmada', { status: 'under_review', sub_status: [] }],
  ])('%s → continua remocao_pendente', async (_nome, item) => {
    const { r, rpcs } = await cenario({ MLB1: { ...item } });
    expect(r).toEqual({ tipo: 'remocao_pendente', pendentes: ['SKU-MLB1'] });
    expect(rpcs).toEqual([]);
  });

  it.each(['closed', 'active'])('item %s de OUTRO vendedor → remocao_pendente sem nenhum PUT', async (status) => {
    const { r, puts, rpcs } = await cenario({ MLB1: { status, seller_id: 'outro-seller' } });
    expect(r).toEqual({ tipo: 'remocao_pendente', pendentes: ['SKU-MLB1'] });
    expect(puts).toEqual([]);
    expect(rpcs).toEqual([]);
  });
});

// Incidente 2026-09-10 (kit do Ninho): em UP `familias.ml_item_id` só é gravado quando a saga chega
// a `ativo`; uma saga interrompida deixa filhos VIVOS no ML sem esse campo. Desde o guard do mesmo
// dia, essa família também não pode ser EXCLUÍDA (o item remoto recusa) — se aqui ela continuasse
// caindo em `nao_publicada`, ficaria presa nas duas portas, com anúncio vivo lá fora.
describe('removerPublicado — família UP sem ml_item_id mas com filho vivo no ML', () => {
  it('não responde "nao_publicada": o filho com item_externo_id é a prova de publicação', async () => {
    const { admin, deletes } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '00000098', ml_item_id: null, org_id: ORG }, // alvo, saga interrompida
        [], // emVoo
        [], // kits vivos (guard D-14)
        [], // paraExcluir por ml_item_id → vazia (é justamente o buraco)
        [{ // releitura da própria família alvo
          id: 'fam-1', lote_id: 'lote-1', user_id: DONO,
          capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null,
          variacoes: [{ imagem_path: null }],
        }],
        [], // resto do lote → lote vazio
      ],
      // 1ª leitura: prova de filho vivo (o guard novo). Depois o fluxo normal de UP.
      anuncios_externos: [
        [{ anuncios_externos_itens: [{ item_externo_id: 'MLB5210027027' }] }],
        [{ id: 'ext-1', mudando_composicao: false }],
        [{ mudando_composicao: false }],
      ],
      anuncios_externos_itens: [[]], // sem filhos ativos p/ pausar: cai no caminho já coberto
      lotes: [],
    });

    vi.stubGlobal('fetch', stubFetchML({ MLB5210027027: { sold_quantity: 0 } }));
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL },
    );
    vi.unstubAllGlobals();

    expect(r.tipo).not.toBe('nao_publicada');
    expect(deletes.map((d) => d.tabela)).toContain('familias');
  });

  it('sem ml_item_id E sem filho vivo continua "nao_publicada" (nada existe no ML)', async () => {
    const { admin, deletes } = fakeAdmin({
      familias: [{ id: 'fam-1', codigo_pai: '00000098', ml_item_id: null, org_id: ORG }],
      anuncios_externos: [[{ anuncios_externos_itens: [{ item_externo_id: null }] }]],
    });
    const r = await removerPublicado({ admin }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    expect(r.tipo).toBe('nao_publicada');
    expect(deletes).toEqual([]);
  });
});

describe('removerPublicado — ADR-0168 (Remover encerra no ML só sem venda)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  const cenarioLegacy = () => fakeAdmin({
    familias: [
      { id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG },
      [], [],
      [{ id: 'fam-1', lote_id: 'lote-1', user_id: DONO, capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
      [],
    ],
    anuncios_externos: [[]],
    anuncios_externos_itens: [[]],
    lotes: [],
  });

  it('1. Legacy sold_quantity=0 → closed + deleted + delete local ok', async () => {
    const puts: string[] = [];
    vi.stubGlobal('fetch', stubFetchML({ MLB1: { sold_quantity: 0 } }));
    const fetchOrig = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url, init) => {
      if (init?.method === 'PUT') puts.push(String(init.body));
      return fetchOrig(url, init);
    }) as typeof fetch;
    const { admin, deletes } = cenarioLegacy();
    const r = await removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    expect(r.tipo).toBe('ok');
    expect(puts.some((p) => p.includes('"status":"closed"'))).toBe(true);
    expect(puts.some((p) => p.includes('"deleted"'))).toBe(true);
    expect(deletes.map((d) => d.tabela)).toContain('familias');
  });

  it('2. Legacy sold_quantity>0 → tem_movimentacao, zero PUT destrutivo, zero delete local', async () => {
    const puts: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === 'PUT') { puts.push(String(init.body)); return new Response('{}', { status: 200 }); }
      return new Response(JSON.stringify({
        id: 'MLB1', sold_quantity: 3, status: 'active', sub_status: [], variations: [], pictures: [],
      }), { status: 200 });
    }));
    const { admin, deletes } = cenarioLegacy();
    const r = await removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    expect(r).toEqual({ tipo: 'tem_movimentacao' });
    expect(puts).toEqual([]);
    expect(deletes).toEqual([]);
  });

  it('3. UP: 1 filho sold_quantity>0 e outros 0 → bloqueia tudo', async () => {
    vi.stubGlobal('fetch', stubFetchML({ MLB1: { sold_quantity: 0 }, MLB2: { sold_quantity: 2 } }));
    const { admin, deletes } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, [], [],
        [{ id: 'fam-1', lote_id: 'l1', user_id: DONO, capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
        [],
      ],
      anuncios_externos: [[{ id: 'ext-1' }]],
      anuncios_externos_itens: [[
        { sku: 'A', item_externo_id: 'MLB1', retirado: false, status: 'ativo' },
        { sku: 'B', item_externo_id: 'MLB2', retirado: false, status: 'ativo' },
      ]],
      lotes: [],
    });
    const r = await removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    expect(r).toEqual({ tipo: 'tem_movimentacao' });
    expect(deletes).toEqual([]);
  });

  it('4. UP todos sold_quantity=0 → encerra todos + delete local', async () => {
    const puts: string[] = [];
    vi.stubGlobal('fetch', stubFetchML({ MLB1: { sold_quantity: 0 }, MLB2: { sold_quantity: 0 } }));
    const fetchOrig = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url, init) => {
      if (init?.method === 'PUT') puts.push(String(init.body));
      return fetchOrig(url, init);
    }) as typeof fetch;
    const { admin, deletes } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, [], [],
        [{ id: 'fam-1', lote_id: 'l1', user_id: DONO, capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
        [],
      ],
      anuncios_externos: [[{ id: 'ext-1' }]],
      anuncios_externos_itens: [[
        { sku: 'A', item_externo_id: 'MLB1', retirado: false, status: 'ativo' },
        { sku: 'B', item_externo_id: 'MLB2', retirado: false, status: 'ativo' },
      ]],
      lotes: [],
    });
    const r = await removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    expect(r.tipo).toBe('ok');
    expect(puts.filter((p) => p.includes('"status":"closed"'))).toHaveLength(2);
    expect(deletes.map((d) => d.tabela)).toContain('familias');
  });

  it('5. GET 5xx no meio → não deleta local', async () => {
    vi.stubGlobal('fetch', stubFetchML({ MLB1: { getStatus: 500 } }));
    const { admin, deletes } = cenarioLegacy();
    await expect(removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL }))
      .rejects.toThrow(/consultar anúncio MLB1 no ML falhou/);
    expect(deletes).toEqual([]);
  });

  it('5b. UP: PUT deleted falha no 2º filho → lança, zero delete local', async () => {
    vi.stubGlobal('fetch', stubFetchML(
      { MLB1: { sold_quantity: 0 }, MLB2: { sold_quantity: 0 } },
      { failId: 'MLB2', putStatus: 500 },
    ));
    const { admin, deletes } = fakeAdmin({
      familias: [
        { id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, [], [],
        [{ id: 'fam-1', lote_id: 'l1', user_id: DONO, capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
        [],
      ],
      anuncios_externos: [[{ id: 'ext-1' }], [{ mudando_composicao: false }]],
      anuncios_externos_itens: [[
        { sku: 'A', item_externo_id: 'MLB1', retirado: false, status: 'ativo' },
        { sku: 'B', item_externo_id: 'MLB2', retirado: false, status: 'ativo' },
      ]],
      lotes: [],
    });
    await expect(removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL }))
      .rejects.toThrow();
    expect(deletes).toEqual([]);
  });

  it('6. Republicar (preservarFamilia) com active → ainda pausa (regressão)', async () => {
    const puts: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === 'PUT') { puts.push(String(init.body)); return new Response('{}', { status: 200 }); }
      return new Response(JSON.stringify({ status: 'active' }), { status: 200 });
    }));
    const { admin } = fakeAdmin({
      familias: [{ id: 'fam-1', lote_id: 'l40', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, []],
      anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false }], [{ mudando_composicao: false }]],
      anuncios_externos_itens: [[]],
    });
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r.tipo).toBe('preservada');
    expect(puts).toEqual([JSON.stringify({ status: 'paused' })]);
  });

  it('7. Legacy Remover sem ctx/token → erro explícito, não delete local', async () => {
    const { admin, deletes } = cenarioLegacy();
    await expect(removerPublicado({ admin }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL }))
      .rejects.toThrow(/conexão com o Mercado Livre/);
    expect(deletes).toEqual([]);
  });
});

// Produto dividido Legacy (ADR-0048): `familias.ml_item_id` guarda só a partição 0; as demais
// vivem em `anuncios_externos.item_externo_id`. Remover/Republicar enxergavam só a partição 0 —
// a 1 ficava viva e órfã no ML, e a venda nela não bloqueava o Remover (ADR-0168 D-1).
describe('removerPublicado — produto dividido em vários anúncios (todas as partições)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  const RAIZES = [
    { id: 'ext-0', mudando_composicao: false, item_externo_id: 'MLB1' },
    { id: 'ext-1', mudando_composicao: false, item_externo_id: 'MLB2' },
  ];
  const cenarioRemover = () => fakeAdmin({
    familias: [
      { id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, [], [],
      [{ id: 'fam-1', lote_id: 'l1', user_id: DONO, capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
      [],
    ],
    anuncios_externos: [RAIZES, [{ mudando_composicao: false }], [{ mudando_composicao: false }]],
    anuncios_externos_itens: [[]],
    lotes: [],
  });

  it('Remover: venda só na partição 1 → tem_movimentacao, nada encerrado nem apagado', async () => {
    const puts: string[] = [];
    const base = stubFetchML({ MLB1: { sold_quantity: 0 }, MLB2: { sold_quantity: 4 } });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === 'PUT') puts.push(String(init.body));
      return base(url, init);
    }));
    const { admin, deletes } = cenarioRemover();
    const r = await removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    expect(r).toEqual({ tipo: 'tem_movimentacao' });
    expect(puts).toEqual([]);
    expect(deletes).toEqual([]);
  });

  it('Remover: sem venda → encerra as DUAS partições', async () => {
    const encerrados: string[] = [];
    const base = stubFetchML({ MLB1: { sold_quantity: 0 }, MLB2: { sold_quantity: 0 } });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === 'PUT' && String(init.body).includes('"status":"closed"')) encerrados.push(url.match(/items\/(MLB[^/?]+)/)![1]);
      return base(url, init);
    }));
    const { admin } = cenarioRemover();
    const r = await removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    expect(r.tipo).toBe('ok');
    expect(encerrados.sort()).toEqual(['MLB1', 'MLB2']);
  });

  it('Republicar: pausa as DUAS partições antes de cortar o vínculo', async () => {
    const pausados: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, opts?: { method?: string; body?: string }) => {
      if (opts?.method === 'PUT') { pausados.push(url.match(/items\/(MLB[^/?]+)/)![1]); return new Response('{}', { status: 200 }); }
      return new Response(JSON.stringify({ status: 'active' }), { status: 200 });
    }));
    const { admin } = fakeAdmin({
      familias: [{ id: 'fam-1', lote_id: 'lote-40', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, []],
      anuncios_externos: [RAIZES, [{ mudando_composicao: false }]],
      anuncios_externos_itens: [[]],
    });
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r).toEqual({ tipo: 'preservada', familiaId: 'fam-1', loteId: 'lote-40' });
    expect(pausados.sort()).toEqual(['MLB1', 'MLB2']);
  });

  it('Republicar: falha ao pausar a partição 1 → lança e NADA local é alterado', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, opts?: { method?: string }) => {
      if (opts?.method === 'PUT') return new Response('{}', { status: url.includes('MLB2') ? 500 : 200 });
      return new Response(JSON.stringify({ status: 'active' }), { status: 200 });
    }));
    const { admin, updates, deletes } = fakeAdmin({
      familias: [{ id: 'fam-1', lote_id: 'lote-40', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, []],
      anuncios_externos: [RAIZES, [{ mudando_composicao: false }]],
      anuncios_externos_itens: [[]],
    });
    await expect(removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    )).rejects.toThrow();
    expect(updates).toEqual([]);
    expect(deletes).toEqual([]);
  });

  it('guard de Kit Virtual casa pelo MLB da partição 1 (componente sem codigo_pai)', async () => {
    vi.stubGlobal('fetch', stubFetchML({ MLB1: {}, MLB2: {} }));
    const { admin, deletes } = fakeAdmin({
      familias: [{ id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG, kit_multiplicador: null }, [], []],
      anuncios_externos: [RAIZES],
      anuncios_externos_itens: [[]],
      kits_virtuais: [[{ id: 'kit-1', titulo: 'Kit Combo' }]],
      kits_virtuais_componentes: [[{ kit_id: 'kit-1', codigo_pai: null, item_externo_id: 'MLB2' }]],
    });
    const r = await removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    expect(r).toEqual({ tipo: 'kit_virtual_publicado', kits: ['Kit Combo'] });
    expect(deletes).toEqual([]);
  });
});

// ADR-0185 D-2: republicar via RPC transacional.
describe('removerPublicado — republicar pela família vigente (ADR-0185)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('cópia mais nova em processamento → em_processamento ANTES de pausar no ML', async () => {
    const fetchFake = vi.fn(async () => new Response(JSON.stringify({ status: 'active' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchFake);
    const { admin, rpcs, updates } = fakeAdmin({
      familias: [
        { id: 'fam-1', lote_id: 'lote-40', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG },
        [], // emVoo
        [], // kits vinculados
        { status: 'processando' }, // vigente (mais nova com ml_item_id)
      ],
      anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false, item_externo_id: 'MLB1' }]],
      anuncios_externos_itens: [[]],
    });
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r).toEqual({ tipo: 'em_processamento' });
    expect(fetchFake).not.toHaveBeenCalled();
    expect(rpcs).toEqual([]);
    expect(updates).toEqual([]);
  });

  it('RPC recusa (2ª chamada, nada mais a preparar) → nao_publicada', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'paused' }), { status: 200 })));
    const { admin } = fakeAdmin({
      familias: [{ id: 'fam-1', lote_id: 'lote-40', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, []],
      anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false }], [{ mudando_composicao: false }]],
      anuncios_externos_itens: [[]],
      'rpc:preparar_republicacao': [ERRO('republicar:nao_publicada')],
    });
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r).toEqual({ tipo: 'nao_publicada' });
  });

  it('devolve a família/lote VIGENTES da RPC (não a pedida)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'paused' }), { status: 200 })));
    const { admin } = fakeAdmin({
      familias: [{ id: 'fam-antiga', lote_id: 'lote-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, []],
      anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false }], [{ mudando_composicao: false }]],
      anuncios_externos_itens: [[]],
      'rpc:preparar_republicacao': [[{ familia_id: 'fam-nova', lote_id: 'lote-9', lotes_afetados: [] }]],
    });
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-antiga', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r).toEqual({ tipo: 'preservada', familiaId: 'fam-nova', loteId: 'lote-9' });
  });
});

describe('removerPublicado — precheck em_processamento no fallback UP (revisão Codex ADR-0185)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('UP com saga interrompida e família pedida processando → recusa sem pausar filhos', async () => {
    const fetchFake = vi.fn(async () => new Response(JSON.stringify({ status: 'active' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchFake);
    const pausar = vi.fn();
    const { admin, rpcs } = fakeAdmin({
      familias: [
        { id: 'fam-1', lote_id: 'lote-40', codigo_pai: '00012345', ml_item_id: null, org_id: ORG, status: 'processando' },
        [], // emVoo
        [], // kits vinculados
        null, // nenhuma cópia com ml_item_id → vale o status da pedida
      ],
      anuncios_externos: [
        [{ anuncios_externos_itens: [{ item_externo_id: 'MLB1' }] }], // gate: filho vivo
        [{ id: 'ext-1', mudando_composicao: false }],
      ],
      anuncios_externos_itens: [[{ sku: 'A', item_externo_id: 'MLB1', retirado: false, status: 'ativo' }]],
    });
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO, removerComposicao: async () => { pausar(); return { tipo: 'pronto_para_deletar' }; } },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r).toEqual({ tipo: 'em_processamento' });
    expect(pausar).not.toHaveBeenCalled();
    expect(fetchFake).not.toHaveBeenCalled();
    expect(rpcs).toEqual([]);
  });
});

describe('removerPublicado — SKU em kit com variação (ADR-0200, Task 7)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  const ALVO_KIT = {
    id: 'fam-1', lote_id: 'lote-40', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG,
    organizations: { modulos_habilitados: ['kit_variacao'] },
  };
  // familias: alvo, em_voo, kits vinculados, cópias do pai (códigos de todas as cópias).
  const cenario = (exclusoes: unknown[]) => fakeAdmin({
    familias: [ALVO_KIT, [], [], [{ variacoes: [{ codigo: '00012346' }] }, { variacoes: [{ codigo: '00012347' }] }]],
    'rpc:kit_skus_participantes': [['00012347']],
    kit_exclusoes: [exclusoes],
    anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false }], [{ mudando_composicao: false }]],
    anuncios_externos_itens: [[]],
  });

  it('Remover destrutivo com participante (qualquer cópia): recusa antes de qualquer chamada ao ML', async () => {
    const fetchFake = vi.fn();
    vi.stubGlobal('fetch', fetchFake);
    const { admin, deletes, updates, rpcs } = cenario([]);
    const r = await removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    expect(r).toEqual({ tipo: 'kit_com_variacao', skus: ['00012347'] });
    expect(fetchFake).not.toHaveBeenCalled();
    expect(deletes).toEqual([]);
    expect(updates).toEqual([]);
    expect(rpcs).toEqual([]);
  });

  it('republicar com transferência aberta: recusa antes de pausar no ML', async () => {
    const fetchFake = vi.fn();
    vi.stubGlobal('fetch', fetchFake);
    const { admin, rpcs } = cenario([{ codigo: '00012347', dono_tipo: 'transferencia' }]);
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r).toEqual({ tipo: 'kit_em_transferencia' });
    expect(fetchFake).not.toHaveBeenCalled();
    expect(rpcs).toEqual([]);
  });

  it('republicar com publicação pendente (exclusão da raiz antiga): recusa antes de pausar, sem soltar a exclusão', async () => {
    const fetchFake = vi.fn();
    vi.stubGlobal('fetch', fetchFake);
    const { admin, rpcs, deletes } = cenario([{ codigo: '00012347', dono_tipo: 'publicacao' }]);
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r).toEqual({ tipo: 'kit_publicacao_pendente' });
    expect(fetchFake).not.toHaveBeenCalled();
    expect(rpcs).toEqual([]);
    expect(deletes).toEqual([]);
  });

  it('RPC recusa por publicação pendente → mesmo tipo', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'paused' }), { status: 200 })));
    const { admin } = cenario([]);
    const rpc0 = admin.rpc;
    admin.rpc = async (n: string, a: unknown) => (['kit_skus_participantes', 'ml_travar_itens', 'ml_soltar_itens', 'ml_estender_trava'].includes(n)
      ? rpc0(n, a) : { data: null, error: { message: 'republicar:kit_publicacao_pendente' } });
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r).toEqual({ tipo: 'kit_publicacao_pendente' });
  });

  it('republicar sem transferência segue; a RPC é a autoridade (transferência aberta depois da checagem)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_u: string, o?: { method?: string }) => (o?.method === 'PUT'
      ? new Response('{}', { status: 200 })
      : new Response(JSON.stringify({ status: 'paused' }), { status: 200 }))));
    const { admin } = cenario([]);
    const rpc0 = admin.rpc;
    admin.rpc = async (n: string, a: unknown) => (['kit_skus_participantes', 'ml_travar_itens', 'ml_soltar_itens', 'ml_estender_trava'].includes(n)
      ? rpc0(n, a) : { data: null, error: { message: 'republicar:kit_em_transferencia' } });
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r).toEqual({ tipo: 'kit_em_transferencia' });
  });

  it('org sem o módulo: nenhuma consulta de kit (as filas das tabelas de kit ficam intactas)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'paused' }), { status: 200 })));
    const filas: Record<string, unknown[]> = {
      familias: [{ ...ALVO_KIT, organizations: { modulos_habilitados: [] } }, [], []],
      'rpc:kit_skus_participantes': [['nao-lido']],
      kit_exclusoes: [['nao-lido']],
      anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false }], [{ mudando_composicao: false }]],
      anuncios_externos_itens: [[]],
    };
    const { admin } = fakeAdmin(filas);
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    expect(r.tipo).toBe('preservada');
    expect([filas['rpc:kit_skus_participantes'], filas.kit_exclusoes]).toEqual([[['nao-lido']], [['nao-lido']]]);
  });
});

// ADR-0201 adendo 6: Remover e Republicar travam os MLB (trava `escritor`) antes de qualquer ação destrutiva; conflito
// com saga da galeria → recusa limpa, nada apagado nem pausado.
describe('removerPublicado — trava de escrita por MLB (ADR-0201)', () => {
  afterEach(() => { vi.unstubAllGlobals(); travaLivre = true; });
  const cenario = () => fakeAdmin({
    familias: [
      { id: 'fam-1', lote_id: 'lote-40', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG },
      [],
      [],
      [{ id: 'fam-1', lote_id: 'lote-1', user_id: DONO, capa_storage_path: null, capa2_storage_path: null, capa3_storage_path: null, variacoes: [] }],
      [],
    ],
    anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false, item_externo_id: 'MLB1' }, { id: 'ext-2', mudando_composicao: false, item_externo_id: 'MLB2' }]],
    anuncios_externos_itens: [[]],
    lotes: [],
  });

  it.each([[false], [true]])('item com saga da galeria (preservarFamilia=%s) → item_ocupado, nada pausado nem apagado', async (preservarFamilia) => {
    travaLivre = false;
    const fetchSpy = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);
    const { admin, deletes, rpcs, travas } = cenario();
    const r = await removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia });
    expect(r).toEqual({ tipo: 'item_ocupado' });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(deletes).toEqual([]);
    expect(rpcs).toEqual([]);
    expect(travas[0].args).toMatchObject({ p_org: ORG, p_itens: ['MLB1', 'MLB2'], p_tipo: 'escritor', p_ttl_seg: 600 });
  });

  it('livre → trava todos os MLB antes da 1ª ação destrutiva e solta no fim', async () => {
    const { admin, deletes, travas } = cenario();
    const deps = depsRemoverML(admin, ['MLB1', 'MLB2']);
    const r = await removerPublicado(deps, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    expect(r.tipo).toBe('ok');
    expect(travas.map((t) => [t.nome, t.deletesAntes])).toEqual([['ml_travar_itens', 0], ['ml_soltar_itens', deletes.length]]);
    expect(travas[1].args).toEqual({ p_org: ORG, p_dono: travas[0].args.p_dono });
  });

  // Revisão T14 achado 3: a trava só sai depois da última ação destrutiva. Fluxo parado no meio (pausou e a RPC
  // devolveu em_processamento, remocao_pendente, exceção) mantém e ESTENDE a trava até o retry do operador; o retry
  // reconhece a própria trava (dono derivado de org + canal + codigo_pai) e solta só ao concluir.
  const cenarioRepublicar = (rpc: unknown) => fakeAdmin({
    familias: [{ id: 'fam-1', lote_id: 'lote-40', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, []],
    anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false, item_externo_id: 'MLB1' }], [{ mudando_composicao: false }]],
    anuncios_externos_itens: [[]],
    'rpc:preparar_republicacao': [rpc],
  });
  const stubAtivo = (status: string) => {
    const puts: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, o?: { method?: string; body?: string }) => {
      if (o?.method === 'PUT') { puts.push(String(o.body)); return new Response('{}', { status: 200 }); }
      return new Response(JSON.stringify({ status }), { status: 200 });
    }));
    return puts;
  };
  const galeriaTenta = (admin: any) => admin.rpc('ml_travar_itens', { p_org: ORG, p_itens: ['MLB1'], p_tipo: 'galeria', p_dono: 'apl-x', p_ttl_seg: null });
  const REPUBLICAR = { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true };

  it('Republicar pausa e a RPC devolve em_processamento → trava MANTIDA e estendida; galeria concorrente recebe item_ocupado; retry conclui e solta', async () => {
    const puts = stubAtivo('active');
    const t0 = Date.now();
    const a = cenarioRepublicar(ERRO('republicar:em_processamento'));
    const r1 = await removerPublicado({ admin: a.admin, ctx: CTX, conexao: CONEXAO }, REPUBLICAR);
    expect(r1).toEqual({ tipo: 'em_processamento' });
    expect(puts).toEqual([JSON.stringify({ status: 'paused' })]);   // o anúncio já saiu de venda
    expect(a.travas.map((t) => t.nome)).toEqual(['ml_travar_itens', 'ml_estender_trava']);
    const trava = travasDb.get('MLB1')!;
    expect(trava).toMatchObject({ tipo: 'escritor', dono: a.travas[0].args.p_dono });
    expect(trava.expira! - t0).toBeGreaterThan(600_000);   // não fica só nos 600 s da aquisição
    // galeria_confirmar_aplicacao chama ml_travar_itens(tipo galeria): escritor vigente → item_ocupado (SQL: teste T2).
    expect((await galeriaTenta(a.admin)).data).toBe(false);

    stubAtivo('paused');
    const b = cenarioRepublicar([]);
    const r2 = await removerPublicado({ admin: b.admin, ctx: CTX, conexao: CONEXAO }, REPUBLICAR);
    expect(r2).toEqual({ tipo: 'preservada', familiaId: 'fam-1', loteId: 'lote-40' });
    expect(b.travas[0].args.p_dono).toBe(a.travas[0].args.p_dono);   // retry = mesmo dono
    expect(b.travas.map((t) => t.nome)).toEqual(['ml_travar_itens', 'ml_soltar_itens']);
    expect(travasDb.size).toBe(0);
    expect((await galeriaTenta(b.admin)).data).toBe(true);
  });

  it('retry que para no precheck em_processamento (antes de pausar) continua o fluxo anterior → trava mantida', async () => {
    stubAtivo('active');
    const a = cenarioRepublicar(ERRO('republicar:em_processamento'));
    await removerPublicado({ admin: a.admin, ctx: CTX, conexao: CONEXAO }, REPUBLICAR);
    const b = fakeAdmin({
      familias: [{ id: 'fam-1', lote_id: 'lote-40', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, [], [], { status: 'publicando' }],
      anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false, item_externo_id: 'MLB1' }]],
      anuncios_externos_itens: [[]],
    });
    const r = await removerPublicado({ admin: b.admin, ctx: CTX, conexao: CONEXAO }, REPUBLICAR);
    expect(r).toEqual({ tipo: 'em_processamento' });
    expect(b.travas.map((t) => t.nome)).toEqual(['ml_travar_itens', 'ml_estender_trava']);
    expect((await galeriaTenta(b.admin)).data).toBe(false);
  });

  it('exceção depois de pausar → trava estendida (além dos 600 s) e o erro sobe', async () => {
    stubAtivo('active');
    const t0 = Date.now();
    const a = cenarioRepublicar(ERRO('falha qualquer'));
    await expect(removerPublicado({ admin: a.admin, ctx: CTX, conexao: CONEXAO }, REPUBLICAR)).rejects.toThrow(/preparar republicação falhou/);
    expect(a.travas.map((t) => t.nome)).toEqual(['ml_travar_itens', 'ml_estender_trava']);
    expect(travasDb.get('MLB1')!.expira! - t0).toBeGreaterThan(600_000);
  });

  it('Republicar UP com remocao_pendente → trava mantida', async () => {
    vi.stubGlobal('fetch', stubFetchML({ MLB1: {}, MLB2: {}, MLB3: {} })); // ADR-0223: leitura prévia do shipping
    const { admin, travas } = fakeAdmin({
      familias: [{ id: 'fam-1', lote_id: 'lote-40', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG }, []],
      anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false, item_externo_id: 'MLB1' }]],
      anuncios_externos_itens: [[{ sku: 'A', item_externo_id: 'MLB1', retirado: false, status: 'ativo' }]],
    });
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO, removerComposicao: async () => ({ tipo: 'incompleto', pendentes: ['A'] }) as never },
      REPUBLICAR,
    );
    expect(r).toEqual({ tipo: 'remocao_pendente', pendentes: ['A'] });
    expect(travas.map((t) => t.nome)).toEqual(['ml_travar_itens', 'ml_estender_trava']);
    expect(travasDb.get('MLB1')?.tipo).toBe('escritor');
  });

  it('recusa sem nenhuma ação destrutiva (tem_movimentacao) → solta na hora', async () => {
    vi.stubGlobal('fetch', stubFetchML({ MLB1: { sold_quantity: 3 }, MLB2: { sold_quantity: 0 } }));
    const { admin, travas } = cenario();
    const r = await removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    expect(r).toEqual({ tipo: 'tem_movimentacao' });
    expect(travas.map((t) => t.nome)).toEqual(['ml_travar_itens', 'ml_soltar_itens']);
    expect(travasDb.size).toBe(0);
  });
});

describe('removerPublicado — item Full recusa (ADR-0223)', () => {
  const FAM = { id: 'fam-1', codigo_pai: '00012345', ml_item_id: 'MLB1', org_id: ORG };

  it('remover Full: recusa sem PUT nem corte de vínculo', async () => {
    const fetchFake = stubFetchML({ MLB1: { logistic: 'fulfillment' } });
    vi.stubGlobal('fetch', fetchFake);
    const { admin, deletes, updates, rpcs } = fakeAdmin({
      familias: [FAM, []], anuncios_externos: [[]], anuncios_externos_itens: [[]],
    });
    const r = await removerPublicado({ admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL });
    vi.unstubAllGlobals();
    expect(r).toEqual({ tipo: 'item_full' });
    expect(fetchFake.mock.calls.filter((c) => (c[1] as { method?: string } | undefined)?.method === 'PUT')).toEqual([]);
    expect(deletes).toEqual([]);
    expect(updates).toEqual([]);
    expect(rpcs).toEqual([]);
  });

  // Deferred 23: MLB1 próprio + MLB2 Full na mesma família UP, nos dois modos → zero PUT e zero desvinculação.
  for (const preservarFamilia of [false, true]) {
    it(`${preservarFamilia ? 'republicar' : 'remover'} com MLB1 próprio e MLB2 Full: recusa inteira`, async () => {
      const fetchFake = stubFetchML({ MLB1: { logistic: 'xd_drop_off' }, MLB2: { logistic: 'fulfillment' } });
      vi.stubGlobal('fetch', fetchFake);
      const { admin, deletes, updates, rpcs } = fakeAdmin({
        familias: [FAM, []],
        anuncios_externos: [[{ id: 'ext-1', mudando_composicao: false, item_externo_id: 'MLB1' }]],
        anuncios_externos_itens: [[
          { sku: 'A', item_externo_id: 'MLB1', retirado: false, status: 'ativo' },
          { sku: 'B', item_externo_id: 'MLB2', retirado: false, status: 'ativo' },
        ]],
      });
      const r = await removerPublicado(
        { admin, ctx: CTX, conexao: CONEXAO }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia },
      );
      vi.unstubAllGlobals();
      expect(r).toEqual({ tipo: 'item_full' });
      expect(fetchFake.mock.calls.filter((c) => (c[1] as { method?: string } | undefined)?.method === 'PUT')).toEqual([]);
      expect(deletes).toEqual([]);
      expect(updates).toEqual([]);
      expect(rpcs).toEqual([]);
    });
  }

  it('republicar sem ctx com itens a travar: lança antes de qualquer chamada ao ML (fail-closed)', async () => {
    const fetchFake = stubFetchML({ MLB1: { logistic: 'fulfillment' } });
    vi.stubGlobal('fetch', fetchFake);
    const { admin, deletes, updates, rpcs } = fakeAdmin({
      familias: [FAM, []], anuncios_externos: [[]], anuncios_externos_itens: [[]],
    });
    await expect(removerPublicado({ admin }, { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true }))
      .rejects.toThrow('Organização sem conexão com o Mercado Livre');
    vi.unstubAllGlobals();
    expect(fetchFake).not.toHaveBeenCalled();
    expect(deletes).toEqual([]);
    expect(updates).toEqual([]);
    expect(rpcs).toEqual([]);
  });

  it('republicar Full: recusa sem pausar', async () => {
    const fetchFake = stubFetchML({ MLB1: { logistic: 'fulfillment' } });
    vi.stubGlobal('fetch', fetchFake);
    const { admin, deletes, updates, rpcs } = fakeAdmin({
      familias: [FAM, []], anuncios_externos: [[]], anuncios_externos_itens: [[]],
    });
    const r = await removerPublicado(
      { admin, ctx: CTX, conexao: CONEXAO },
      { familiaId: 'fam-1', orgId: ORG, canal: CANAL, preservarFamilia: true },
    );
    vi.unstubAllGlobals();
    expect(r).toEqual({ tipo: 'item_full' });
    expect(fetchFake.mock.calls.filter((c) => (c[1] as { method?: string } | undefined)?.method === 'PUT')).toEqual([]);
    expect(deletes).toEqual([]);
    expect(updates).toEqual([]);
    expect(rpcs).toEqual([]);
  });
});
