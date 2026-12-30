import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// ml/token.ts importa _shared/supabase.ts, que faz `import { createClient } from 'jsr:...'`
// (valor real, não elidido pelo bundler). Sob vitest isso quebra a resolução do módulo.
vi.mock('../../_shared/ml/token.ts', () => ({ getValidAccessTokenConexao: async () => 'fake-token' }));

import { processarSincronizacao, type DepsSincronizacao } from '../processar';
import { fakeConnector } from '../../_shared/canais/fake';
import { mercadoLivreConnector } from '../../_shared/canais/mercado-livre';
import type { ChannelConnector } from '../../_shared/canais/contrato';

interface MovimentoFake {
  id: string; org_id: string; codigo_pai: string; codigo: string;
  estoque_anterior: number; estoque_resultante: number; alertado_em: string | null; criado_em?: string; ordem?: number;
}

interface DB {
  familia: { id: string; nome_pai?: string | null; ml_permalink?: string | null } | null;
  variacoes: Array<{ codigo: string; estoque: number; nome?: string | null; cor?: string | null }>;
  anuncios: Array<Record<string, unknown>>;
  itensUP: Array<Record<string, unknown>>;
  /** ADR-0134: transições >0 → 0 candidatas a alerta. */
  movimentos?: MovimentoFake[];
  /** ADR-0154 + emenda 2026-10-28: Kit Virtual e componentes, filtrados de verdade. */
  kits?: Array<Record<string, unknown>>;
  kitComps?: Array<Record<string, unknown>>;
  /** ADR-0236: pedidos de envio da reserva. */
  pedidos?: { org_id: string; codigo: string; pedido_em: string; aplicado_em: string | null }[];
  falharAnuncios?: boolean;
  /** ADR-0236: reservado para o Full. */
  reservas?: Array<{ codigo: string; quantidade: number }>;
  falharReservas?: boolean;
  /** Simula erro do PostgREST na leitura dos componentes. */
  falharKitComps?: boolean;
}

/** Fake mínimo do SupabaseClient: só os padrões de query que processarSincronizacao usa.
 * `estoque_movimentos` guarda estado de verdade (filtros + update) porque a dedup do alerta
 * (ADR-0134) É o update condicional — testá-la com um stub que ignora filtro não provaria nada. */
function fakeAdmin(db: DB) {
  function chain(tabela: string) {
    // deno-lint-ignore no-explicit-any
    const filtros: Array<(r: any) => boolean> = [];
    let valoresUpdate: Record<string, unknown> | null = null;
    // `.not()` só existe na query de `listarKitsVivos` (kit.ts) — nenhum teste aqui define
    // família de kit, então essa busca sempre devolve lista vazia (nenhum kit vinculado).
    let buscandoKits = false;
    let colunas = '';
    let codigoEq: unknown;

    function movimentosFiltrados(): MovimentoFake[] {
      return (db.movimentos ?? []).filter((r) => filtros.every((f) => f(r)));
    }
    function ler(): { data: unknown; error: null } {
      if (tabela === 'familias' && buscandoKits) return { data: [], error: null };
      if (tabela === 'familias') return { data: db.familia, error: null };
      // Leitura canônica por código (`familias!inner` + maybeSingle): a linha daquele código.
      if (tabela === 'variacoes' && colunas.includes('familias!inner')) {
        return { data: db.variacoes.find((v) => v.codigo === codigoEq) ?? null, error: null };
      }
      if (tabela === 'variacoes') return { data: db.variacoes, error: null };
      if (tabela === 'envios_full_itens') return (db.falharReservas ? { data: null, error: { message: 'boom' } } : { data: db.reservas ?? [], error: null }) as never;
      if (tabela === 'envios_full_push') {
        const alvo = (db.pedidos ?? []).filter((r) => filtros.every((f) => f(r)));
        if (valoresUpdate) for (const r of alvo) Object.assign(r, valoresUpdate);
        return { data: alvo.map((r) => ({ ...r })), error: null };
      }
      if (tabela === 'anuncios_externos') return (db.falharAnuncios ? { data: null, error: { message: 'boom' } } : { data: db.anuncios, error: null }) as never;
      if (tabela === 'anuncios_externos_itens') return { data: db.itensUP, error: null };
      if (tabela === 'kits_virtuais_componentes' && db.falharKitComps) {
        return { data: null, error: { message: 'boom' } } as never;
      }
      if (tabela === 'kits_virtuais' || tabela === 'kits_virtuais_componentes') {
        const linhas = (tabela === 'kits_virtuais' ? db.kits : db.kitComps) ?? [];
        return { data: linhas.filter((r) => filtros.every((f) => f(r))), error: null };
      }
      if (tabela === 'estoque_movimentos') {
        const alvo = movimentosFiltrados();
        if (valoresUpdate) for (const r of alvo) Object.assign(r, valoresUpdate);
        return { data: alvo.map((r) => ({ ...r })), error: null };
      }
      return { data: null, error: null };
    }
    // deno-lint-ignore no-explicit-any
    const api: any = {
      select: (c?: string) => { colunas = c ?? ''; return api; },
      update: (v: Record<string, unknown>) => { valoresUpdate = v; return api; },
      eq: (c: string, v: unknown) => {
        if (c === 'codigo') codigoEq = v;
        // deno-lint-ignore no-explicit-any
        filtros.push((r: any) => r[c] === v); return api;
      },
      // deno-lint-ignore no-explicit-any
      gt: (c: string, v: number) => { filtros.push((r: any) => r[c] > v); return api; },
      // deno-lint-ignore no-explicit-any
      is: (c: string, v: unknown) => { filtros.push((r: any) => (r[c] ?? null) === v); return api; },
      // deno-lint-ignore no-explicit-any
      in: (c: string, vs: unknown[]) => { filtros.push((r: any) => vs.includes(r[c])); return api; },
      not: (c: string, op: string, v: string) => {
        if (tabela === 'estoque_movimentos' && op === 'in') {
          const fora = v.replace(/[()"]/g, '').split(',');
          // deno-lint-ignore no-explicit-any
          filtros.push((r: any) => !fora.includes(r[c]));
          return api;
        }
        buscandoKits = true; return api;
      },
      order: () => api,
      range: () => api,
      limit: () => api,
      maybeSingle: async () => ler(),
      then: (resolve: (v: { data: unknown; error: null }) => unknown) => resolve(ler()),
    };
    return api;
  }
  // deno-lint-ignore no-explicit-any
  return { from: (t: string) => chain(t) } as any;
}

/** Um conector que não é o ML — prova que o push é genuinamente cross-canal. */
const conectorFake = fakeConnector as unknown as ChannelConnector;

function deps(db: DB, over: Partial<DepsSincronizacao> = {}): DepsSincronizacao {
  return {
    admin: fakeAdmin(db),
    // Stub: devolve conexão para qualquer canal. O resolverConexao REAL devolveria null
    // para 'fake' (não existe linha em marketplace_connections) e o conector nunca
    // seria alcançado — é exatamente por isso que a dependência é injetável.
    resolverConexao: (async () => ({ id: 'conn-1' })) as unknown as DepsSincronizacao['resolverConexao'],
    getConnector: (() => conectorFake) as unknown as DepsSincronizacao['getConnector'],
    // Idem: getValidAccessTokenConexao é específico do ML.
    fabricarToken: () => () => Promise.resolve('token-fake'),
    itemNoFullML: async () => null,
    ...over,
  };
}

function chamadasDeEstoque() {
  return fakeConnector.chamadas.filter((c) => c.metodo === 'atualizarEstoque')
    .map((c) => c.args as { itemExternoId: string; estoques: Array<{ sku: string; estoque: number }> });
}

const JOB = { org_id: 'org-1', codigo_pai: 'P001', canal_origem: null as string | null };

describe('processarSincronizacao', () => {
  beforeEach(() => fakeConnector.reset());

  it('produto sem família: não empurra nada', async () => {
    const r = await processarSincronizacao(
      deps({ familia: null, variacoes: [], anuncios: [], itensUP: [] }), JOB,
    );
    expect(r.status).toBe(200);
    expect(chamadasDeEstoque()).toHaveLength(0);
  });

  it('ADR-0236: manda casa menos reservado para o Full; sem ler a reserva, não manda nada', async () => {
    const db: DB = {
      familia: { id: 'f1' }, variacoes: [{ codigo: 'A1', estoque: 10 }, { codigo: 'A2', estoque: 5 }, { codigo: 'A3', estoque: 3 }],
      anuncios: [{ id: 'x', canal: 'fake', item_externo_id: 'FK1', variacoes_externas: { A1: {}, A2: {}, A3: {} } }], itensUP: [],
      reservas: [{ codigo: 'A1', quantidade: 4 }, { codigo: 'A2', quantidade: 5 }],
    };
    await processarSincronizacao(deps(db), JOB);
    expect(chamadasDeEstoque()[0].estoques).toEqual([{ sku: 'A1', estoque: 6 }, { sku: 'A2', estoque: 0 }, { sku: 'A3', estoque: 3 }]);
    fakeConnector.reset();
    await processarSincronizacao(deps(db), { ...JOB, skus: ['A1'] });
    expect(chamadasDeEstoque()[0].estoques).toEqual([{ sku: 'A1', estoque: 6 }]);
    fakeConnector.reset();
    await expect(processarSincronizacao(deps({ ...db, falharReservas: true }), JOB)).rejects.toThrow('boom');
    expect(chamadasDeEstoque()).toHaveLength(0);
  });

  it('ADR-0236: confirma o pedido da reserva só quando o ML aceitou o envio daquele SKU', async () => {
    const montar = (): DB => ({
      familia: { id: 'f1' }, variacoes: [{ codigo: 'A1', estoque: 10 }, { codigo: 'A2', estoque: 5 }],
      anuncios: [{ id: 'x', canal: 'mercado_livre', item_externo_id: 'MLB1', variacoes_externas: { A1: {}, A2: {} } }], itensUP: [],
      reservas: [{ codigo: 'A1', quantidade: 4 }],
      pedidos: ['A1', 'A2'].map((codigo) => ({ org_id: 'org-1', codigo, pedido_em: 't1', aplicado_em: null })),
    });
    const feitos = (db: DB) => db.pedidos!.filter((p) => p.aplicado_em).map((p) => p.codigo);
    const ok = montar();
    await processarSincronizacao(deps(ok), { ...JOB, skus: ['A1'] });
    expect(feitos(ok)).toEqual(['A1']);
    // venda no próprio ML não gera envio; recusa definitiva responde 200; produto sem anúncio não tem o que confirmar
    const venda = montar();
    await processarSincronizacao(deps(venda), { ...JOB, canal_origem: 'mercado_livre' });
    const recusado = montar(); fakeConnector.falharProximo('ESTOQUE', false);
    expect((await processarSincronizacao(deps(recusado), JOB)).status).toBe(200);
    const semAnuncio = { ...montar(), anuncios: [] };
    await processarSincronizacao(deps(semAnuncio), JOB);
    expect([feitos(venda), feitos(recusado), feitos(semAnuncio)]).toEqual([[], [], []]);
    // outra oferta falhando segura o job (500), mas não a confirmação do que o ML aceitou
    const outro = montar(); outro.anuncios.push({ id: 'y', canal: 'mercado_livre', item_externo_id: 'MLB2', variacoes_externas: { A2: {} } } as never);
    outro.anuncios.reverse(); fakeConnector.falharProximo('ESTOQUE', true);
    expect((await processarSincronizacao(deps(outro), JOB)).status).toBe(500);
    expect(feitos(outro)).toEqual(['A1']);
    // a retentativa da reserva não regrava o que já foi aceito
    fakeConnector.reset();
    await processarSincronizacao(deps(outro), { ...JOB, skus: ['A1', 'A2'], reserva: true });
    expect(chamadasDeEstoque().flatMap((c) => c.estoques.map((e) => e.sku))).toEqual(['A2', 'A2']);
    fakeConnector.reset();
    expect((await processarSincronizacao(deps(outro), { ...JOB, skus: ['A1', 'A2'], reserva: true })).body).toMatchObject({ skip: 'reserva já enviada' });
    expect(chamadasDeEstoque()).toHaveLength(0);
    // falha de leitura do anúncio não vira "nada a enviar"
    await expect(processarSincronizacao(deps({ ...montar(), falharAnuncios: true }), JOB)).rejects.toThrow('boom');
  });

  it('empurra os valores ABSOLUTOS atuais para o anúncio', async () => {
    const db: DB = {
      familia: { id: 'f1' },
      variacoes: [{ codigo: 'A1', estoque: 5 }, { codigo: 'A2', estoque: 0 }],
      anuncios: [{ id: 'x', canal: 'fake', item_externo_id: 'FK1', variacoes_externas: { A1: {}, A2: {} } }],
      itensUP: [],
    };
    const r = await processarSincronizacao(deps(db), JOB);
    expect(r.status).toBe(200);
    expect(chamadasDeEstoque()).toEqual([
      { itemExternoId: 'FK1', estoques: [{ sku: 'A1', estoque: 5 }, { sku: 'A2', estoque: 0 }] },
    ]);
  });

  // Incidente 03/09/2026: a entrada da cor nova empurrou o produto INTEIRO e zerou no ML três
  // cores cujo estoque o operador tinha lançado direto lá. Com `skus`, só o SKU novo vai — as
  // demais nem entram no payload, então `montarVariacoesUpdate` mantém o estoque do canal nelas.
  it('job com skus: empurra só o SKU pedido, as outras cores ficam fora do payload', async () => {
    const db: DB = {
      familia: { id: 'f1' },
      variacoes: [
        { codigo: 'PRETO', estoque: 40 },
        { codigo: 'VERMELHO', estoque: 0 },
        { codigo: 'MARFIM', estoque: 0 },
      ],
      anuncios: [{
        id: 'x', canal: 'fake', item_externo_id: 'FK1',
        variacoes_externas: { PRETO: {}, VERMELHO: {}, MARFIM: {} },
      }],
      itensUP: [],
    };
    const r = await processarSincronizacao(deps(db), { ...JOB, skus: ['PRETO'] });
    expect(r.status).toBe(200);
    expect(chamadasDeEstoque()).toEqual([
      { itemExternoId: 'FK1', estoques: [{ sku: 'PRETO', estoque: 40 }] },
    ]);
  });

  it('sem skus, o push continua cobrindo o produto inteiro', async () => {
    const db: DB = {
      familia: { id: 'f1' },
      variacoes: [{ codigo: 'PRETO', estoque: 40 }, { codigo: 'VERMELHO', estoque: 0 }],
      anuncios: [{
        id: 'x', canal: 'fake', item_externo_id: 'FK1', variacoes_externas: { PRETO: {}, VERMELHO: {} },
      }],
      itensUP: [],
    };
    await processarSincronizacao(deps(db), JOB);
    expect(chamadasDeEstoque()[0]!.estoques).toEqual([
      { sku: 'PRETO', estoque: 40 }, { sku: 'VERMELHO', estoque: 0 },
    ]);
  });

  it('venda: o canal de ORIGEM não recebe push, os demais recebem', async () => {
    const db: DB = {
      familia: { id: 'f1' },
      variacoes: [{ codigo: 'A1', estoque: 3 }],
      anuncios: [
        { id: 'x', canal: 'mercado_livre', item_externo_id: 'MLB1', variacoes_externas: { A1: {} } },
        { id: 'y', canal: 'fake', item_externo_id: 'FK1', variacoes_externas: { A1: {} } },
      ],
      itensUP: [],
    };
    const r = await processarSincronizacao(deps(db), { ...JOB, canal_origem: 'mercado_livre' });
    expect(r.status).toBe(200);
    expect(chamadasDeEstoque().map((c) => c.itemExternoId)).toEqual(['FK1']);
  });

  it('entrada (canal_origem null): TODOS os canais recebem push', async () => {
    const db: DB = {
      familia: { id: 'f1' },
      variacoes: [{ codigo: 'A1', estoque: 3 }],
      anuncios: [
        { id: 'x', canal: 'fake', item_externo_id: 'FK1', variacoes_externas: { A1: {} } },
        { id: 'y', canal: 'fake', item_externo_id: 'FK2', variacoes_externas: { A1: {} } },
      ],
      itensUP: [],
    };
    await processarSincronizacao(deps(db), { ...JOB, canal_origem: null });
    expect(chamadasDeEstoque().map((c) => c.itemExternoId)).toEqual(['FK1', 'FK2']);
  });

  // Regressão do bloqueador achado na revisão: a linha-mãe de uma família user
  // products tem item_externo_id NULL, e os ids vivem nos filhos.
  it('user products: pai com item_externo_id NULL → push em cada item filho', async () => {
    const db: DB = {
      familia: { id: 'f1' },
      variacoes: [{ codigo: 'A1', estoque: 5 }, { codigo: 'A3', estoque: 7 }],
      anuncios: [{ id: 'p0', canal: 'fake', item_externo_id: null, variacoes_externas: { A1: {}, A3: {} } }],
      itensUP: [
        { anuncio_externo_id: 'p0', sku: 'A1', item_externo_id: 'FK-A1', retirado: false, status: 'ativo' },
        { anuncio_externo_id: 'p0', sku: 'A3', item_externo_id: 'FK-A3', retirado: false, status: 'ativo' },
      ],
    };
    await processarSincronizacao(deps(db), JOB);
    expect(chamadasDeEstoque()).toEqual([
      { itemExternoId: 'FK-A1', estoques: [{ sku: 'A1', estoque: 5 }] },
      { itemExternoId: 'FK-A3', estoques: [{ sku: 'A3', estoque: 7 }] },
    ]);
  });

  it('item UP em remoção não recebe push', async () => {
    const db: DB = {
      familia: { id: 'f1' },
      variacoes: [{ codigo: 'A1', estoque: 5 }],
      anuncios: [{ id: 'p0', canal: 'fake', item_externo_id: null, variacoes_externas: { A1: {} } }],
      itensUP: [
        { anuncio_externo_id: 'p0', sku: 'A1', item_externo_id: 'FK-A1', retirado: false, status: 'remocao_pendente' },
      ],
    };
    await processarSincronizacao(deps(db), JOB);
    expect(chamadasDeEstoque()).toHaveLength(0);
  });

  it('erro retentável no canal → 500 (QStash re-tenta; push absoluto é idempotente)', async () => {
    const db: DB = {
      familia: { id: 'f1' },
      variacoes: [{ codigo: 'A1', estoque: 5 }],
      anuncios: [{ id: 'x', canal: 'fake', item_externo_id: 'FK1', variacoes_externas: { A1: {} } }],
      itensUP: [],
    };
    fakeConnector.falharProximo('RATE_LIMIT', true);
    const r = await processarSincronizacao(deps(db), JOB);
    expect(r.status).toBe(500);
  });

  it('erro definitivo no canal → 200 (não adianta re-tentar)', async () => {
    const db: DB = {
      familia: { id: 'f1' },
      variacoes: [{ codigo: 'A1', estoque: 5 }],
      anuncios: [{ id: 'x', canal: 'fake', item_externo_id: 'FK1', variacoes_externas: { A1: {} } }],
      itensUP: [],
    };
    fakeConnector.falharProximo('ESTOQUE', false);
    const r = await processarSincronizacao(deps(db), JOB);
    expect(r.status).toBe(200);
  });

  it('exceção inesperada num alvo é tratada como retentável e não aborta os demais', async () => {
    const db: DB = {
      familia: { id: 'f1' },
      variacoes: [{ codigo: 'A1', estoque: 5 }],
      anuncios: [
        { id: 'x', canal: 'explode', item_externo_id: 'E1', variacoes_externas: { A1: {} } },
        { id: 'y', canal: 'fake', item_externo_id: 'FK1', variacoes_externas: { A1: {} } },
      ],
      itensUP: [],
    };
    const r = await processarSincronizacao(deps(db, {
      getConnector: ((canal: string) => {
        if (canal === 'explode') throw new Error('conector quebrado');
        return conectorFake;
      }) as unknown as DepsSincronizacao['getConnector'],
    }), JOB);
    expect(r.status).toBe(500);                       // o alvo que explodiu vira retentável
    expect(chamadasDeEstoque()).toHaveLength(1);      // o outro canal foi empurrado assim mesmo
  });

  it('canal sem fábrica de token é pulado, não quebra o worker', async () => {
    const db: DB = {
      familia: { id: 'f1' },
      variacoes: [{ codigo: 'A1', estoque: 5 }],
      anuncios: [{ id: 'x', canal: 'fake', item_externo_id: 'FK1', variacoes_externas: { A1: {} } }],
      itensUP: [],
    };
    const r = await processarSincronizacao(deps(db, { fabricarToken: () => null }), JOB);
    expect(r.status).toBe(200);
    expect(chamadasDeEstoque()).toHaveLength(0);
  });
});

/**
 * ADR-0111 — repor estoque reativa o anúncio pausado. O ML só desfaz sozinho a pausa que ele
 * mesmo aplicou por falta de estoque; pausa do vendedor fica de pé mesmo com o saldo já no canal
 * (produção 2026-08-11: MLB5040504553 com 70 unidades e ainda `paused`).
 */
describe('processarSincronizacao — reativação ao repor estoque (ADR-0111)', () => {
  beforeEach(() => fakeConnector.reset());

  const chamadasDeStatus = () =>
    fakeConnector.chamadas.filter((c) => c.metodo === 'atualizarStatus')
      .map((c) => c.args as { itemExternoId: string; status: string });

  const umAnuncio = (estoque: number): DB => ({
    familia: { id: 'f1' },
    variacoes: [{ codigo: 'A1', estoque }],
    anuncios: [{ id: 'x', canal: 'fake', item_externo_id: 'FK1', variacoes_externas: { A1: {} } }],
    itensUP: [],
  });

  // ADR-0177: o gate de reativação alimentado pelo lerStatus REAL lendo a resposta do /items/bulk.
  describe('com o lerStatus REAL lendo /items/bulk', () => {
    let fetchOriginal: typeof fetch;
    beforeEach(() => { fetchOriginal = globalThis.fetch; });
    afterEach(() => { globalThis.fetch = fetchOriginal; vi.restoreAllMocks(); });
    it.each([
      ['pausado no bulk → reativa', [{ status_code: 200, body: { id: 'FK1', status: 'paused', sub_status: [] } }], [{ itemExternoId: 'FK1', status: 'ativo' }]],
      ['404 sem body → não reativa', [{ status_code: 404 }], []],
      ['ativo no bulk → não reativa', [{ status_code: 200, body: { id: 'FK1', status: 'active', sub_status: [] } }], []],
    ])('%s', async (_n, resposta, esperado) => {
      globalThis.fetch = ((u: string) => Promise.resolve(new Response(JSON.stringify(u.includes('/items/bulk') ? resposta : {})))) as typeof fetch;
      vi.spyOn(fakeConnector, 'lerStatus').mockImplementation((ctx, ids) => mercadoLivreConnector.lerStatus(ctx, ids));
      await processarSincronizacao(deps(umAnuncio(7)), { ...JOB, reativar: true });
      expect(chamadasDeStatus()).toEqual(esperado);
    });
  });

  it('anúncio pausado + saldo > 0 → reativa', async () => {
    fakeConnector.statusVivo = 'pausado';
    const r = await processarSincronizacao(deps(umAnuncio(7)), { ...JOB, reativar: true });
    expect(r.status).toBe(200);
    expect(chamadasDeStatus()).toEqual([{ itemExternoId: 'FK1', status: 'ativo' }]);
  });

  // Idempotência: o QStash reentrega o job e a reconciliação repete o push.
  it('anúncio já ativo → nenhum PUT de status', async () => {
    fakeConnector.statusVivo = 'ativo';
    await processarSincronizacao(deps(umAnuncio(7)), { ...JOB, reativar: true });
    expect(chamadasDeStatus()).toEqual([]);
  });

  // A reconciliação diária re-empurra saldo de produto com movimento recente. Sem esta guarda,
  // um anúncio pausado de propósito voltaria ao ar sem ninguém ter reposto nada.
  it('push sem a flag (reconciliação) → não reativa, nem lê status', async () => {
    fakeConnector.statusVivo = 'pausado';
    await processarSincronizacao(deps(umAnuncio(7)), JOB);
    expect(chamadasDeStatus()).toEqual([]);
    expect(fakeConnector.chamadas.some((c) => c.metodo === 'lerStatus')).toBe(false);
  });

  it('saldo zero no alvo → não reativa', async () => {
    fakeConnector.statusVivo = 'pausado';
    await processarSincronizacao(deps(umAnuncio(0)), { ...JOB, reativar: true });
    expect(chamadasDeStatus()).toEqual([]);
  });

  // Forçar `active` num anúncio moderado é a escrita que cancelou um anúncio em 2026-08-06.
  it.each(['moderado', 'encerrado', 'inativo', 'indisponivel'] as const)(
    'anúncio %s → intocado', async (status) => {
      fakeConnector.statusVivo = status;
      await processarSincronizacao(deps(umAnuncio(7)), { ...JOB, reativar: true });
      expect(chamadasDeStatus()).toEqual([]);
    },
  );

  it('push de estoque falhou → não reativa (canal ficaria publicado e defasado)', async () => {
    fakeConnector.statusVivo = 'pausado';
    fakeConnector.falharProximo('ESTOQUE', true);
    const r = await processarSincronizacao(deps(umAnuncio(7)), { ...JOB, reativar: true });
    expect(r.status).toBe(500);
    expect(chamadasDeStatus()).toEqual([]);
  });

  it('user products: reativa cada item filho que tem saldo', async () => {
    fakeConnector.statusVivo = 'pausado';
    const db: DB = {
      familia: { id: 'f1' },
      variacoes: [{ codigo: 'A1', estoque: 5 }, { codigo: 'A3', estoque: 0 }],
      anuncios: [{ id: 'p0', canal: 'fake', item_externo_id: null, variacoes_externas: { A1: {}, A3: {} } }],
      itensUP: [
        { anuncio_externo_id: 'p0', sku: 'A1', item_externo_id: 'FK-A1', retirado: false, status: 'ativo' },
        { anuncio_externo_id: 'p0', sku: 'A3', item_externo_id: 'FK-A3', retirado: false, status: 'ativo' },
      ],
    };
    await processarSincronizacao(deps(db), { ...JOB, reativar: true });
    expect(chamadasDeStatus()).toEqual([{ itemExternoId: 'FK-A1', status: 'ativo' }]);
  });
});

// ─── ADR-0134: alerta de estoque zerado e de volta ao ar ──────────────────────
describe('alerta de estoque (ADR-0134)', () => {
  beforeEach(() => fakeConnector.reset());

  const enviados: Array<{ categoria: string; texto: string }> = [];
  const notificar = (async (_admin: unknown, _org: string, categoria: string, texto: string) => {
    enviados.push({ categoria, texto });
    return 1;
  }) as unknown as NonNullable<DepsSincronizacao['notificar']>;

  beforeEach(() => { enviados.length = 0; });

  const mov = (over: Partial<MovimentoFake> = {}): MovimentoFake => ({
    id: 'm1', org_id: 'org-1', codigo_pai: 'P001', codigo: 'A1',
    estoque_anterior: 2, estoque_resultante: 0, alertado_em: null, criado_em: '2026-12-01T10:00:00Z', ...over,
  });

  const produto = (variacoes: DB['variacoes'], movimentos: MovimentoFake[], comAnuncio = true): DB => ({
    familia: { id: 'f1', nome_pai: 'Sabonete Nivea 200ml', ml_permalink: 'https://ml/MLB1' },
    variacoes,
    anuncios: comAnuncio
      ? [{ id: 'x', canal: 'fake', item_externo_id: 'FK1', variacoes_externas: { A1: {}, A2: {} } }]
      : [],
    itensUP: [],
    movimentos,
  });

  it('produto inteiro zerado avisa que o anúncio foi pausado', async () => {
    const db = produto([{ codigo: 'A1', estoque: 0 }], [mov()]);
    await processarSincronizacao(deps(db, { notificar }), JOB);
    expect(enviados).toHaveLength(1);
    expect(enviados[0].categoria).toBe('estoque');
    expect(enviados[0].texto).toContain('Sabonete Nivea 200ml');
    expect(enviados[0].texto).toContain('Anúncio pausado no Mercado Livre');
  });

  it('só uma variação zerada não anuncia pausa — o anúncio segue vendendo as outras', async () => {
    const db = produto(
      [{ codigo: 'A1', estoque: 0, cor: 'Azul' }, { codigo: 'A2', estoque: 4 }],
      [mov()],
    );
    await processarSincronizacao(deps(db, { notificar }), JOB);
    expect(enviados[0].texto).toContain('segue no ar');
    expect(enviados[0].texto).toContain('Azul (A1)');
  });

  it('reentrega do QStash não duplica: o movimento já marcado não alerta de novo', async () => {
    const db = produto([{ codigo: 'A1', estoque: 0 }], [mov()]);
    const d = deps(db, { notificar });
    await processarSincronizacao(d, JOB);
    await processarSincronizacao(d, JOB);
    expect(enviados).toHaveLength(1);
    expect(db.movimentos![0].alertado_em).not.toBeNull();
  });

  it('baixa que não zerou (2 → 1) não alerta', async () => {
    const db = produto([{ codigo: 'A1', estoque: 1 }], [mov({ estoque_resultante: 1 })]);
    await processarSincronizacao(deps(db, { notificar }), JOB);
    expect(enviados).toEqual([]);
  });

  // Caso real 08/12: kit_saida zerou (sem aviso), kit_entrada repôs; a venda seguinte varria o zero velho.
  const repos = (codigo: string, criado_em: string) =>
    mov({ id: `r-${codigo}`, codigo, estoque_anterior: 0, estoque_resultante: 3, criado_em });

  it('zero antigo já reposto não alerta e é marcado em silêncio', async () => {
    const db = produto(
      [{ codigo: 'A1', estoque: 3 }, { codigo: 'A2', estoque: 2 }],
      [
        mov({ id: 'velho', codigo: 'A1', criado_em: '2026-11-16T14:42:15Z' }),
        repos('A1', '2026-11-22T20:54:14Z'),
        mov({ id: 'venda', codigo: 'A2', estoque_anterior: 3, estoque_resultante: 2, criado_em: '2026-12-08T19:32:08Z' }),
      ],
    );
    await processarSincronizacao(deps(db, { notificar }), { ...JOB, canal_origem: 'fake' });
    expect(enviados).toEqual([]);
    expect(db.movimentos!.find((m) => m.id === 'velho')!.alertado_em).not.toBeNull();
  });

  // now() é o início da transação: a reposição pode ter criado_em anterior e ainda assim vir depois no ledger.
  it('a ordem do ledger vence o criado_em: reposição com timestamp anterior mas ordem maior supera o zero', async () => {
    const db = produto(
      [{ codigo: 'A1', estoque: 3 }],
      [
        mov({ id: 'zero', codigo: 'A1', criado_em: '2026-12-08T19:00:00.500Z', ordem: 10 }),
        { ...repos('A1', '2026-12-08T19:00:00.100Z'), ordem: 11 },
      ],
    );
    await processarSincronizacao(deps(db, { notificar }), JOB);
    expect(enviados).toEqual([]);
  });

  it('zero antigo reposto + zero real: o aviso cita só o zerado de agora, e não repete', async () => {
    const db = produto(
      [{ codigo: 'A1', estoque: 3, cor: 'Azul' }, { codigo: 'A2', estoque: 0, cor: 'Verde' }],
      [
        mov({ id: 'velho', codigo: 'A1', criado_em: '2026-11-16T14:42:15Z' }),
        repos('A1', '2026-11-22T20:54:14Z'),
        mov({ id: 'novo', codigo: 'A2', criado_em: '2026-12-08T19:32:08Z' }),
      ],
    );
    await processarSincronizacao(deps(db, { notificar }), JOB);
    await processarSincronizacao(deps(db, { notificar }), JOB);
    await processarSincronizacao(deps(db, { notificar }), JOB);
    expect(enviados).toHaveLength(1);
    expect(enviados[0].texto).toContain('Verde (A2)');
    expect(enviados[0].texto).not.toContain('Azul');
  });

  it('zerada de produto que já nasceu zerado (0 → 0) não alerta', async () => {
    const db = produto([{ codigo: 'A1', estoque: 0 }], [mov({ estoque_anterior: 0 })]);
    await processarSincronizacao(deps(db, { notificar }), JOB);
    expect(enviados).toEqual([]);
  });

  // O caminho REAL da venda: o job carrega o canal onde ela ocorreu e `resolverAlvosPush` exclui
  // esse canal (ele já se decrementou sozinho). Com um único canal publicado, `alvos` fica vazio —
  // e é exatamente aí que o anúncio acabou de ser pausado por falta de estoque.
  it('venda que zera o estoque no único canal publicado ainda alerta', async () => {
    const db = produto([{ codigo: 'A1', estoque: 0 }], [mov()]);
    await processarSincronizacao(deps(db, { notificar }), { ...JOB, canal_origem: 'fake' });
    expect(enviados).toHaveLength(1);
    expect(enviados[0].texto).toContain('Anúncio pausado no Mercado Livre');
  });

  it('reativou num canal e outro ficou retentável: o aviso de volta ao ar não se perde', async () => {
    fakeConnector.statusVivo = 'pausado';
    fakeConnector.falharProximo('ESTOQUE', true);
    const db: DB = {
      familia: { id: 'f1', nome_pai: 'Sabonete Nivea 200ml', ml_permalink: null },
      variacoes: [{ codigo: 'A1', estoque: 5 }],
      anuncios: [
        { id: 'x1', canal: 'fake', item_externo_id: 'FK1', variacoes_externas: { A1: {} } },
        { id: 'x2', canal: 'fake2', item_externo_id: 'FK2', variacoes_externas: { A1: {} } },
      ],
      itensUP: [],
      movimentos: [],
    };
    const r = await processarSincronizacao(deps(db, { notificar }), { ...JOB, reativar: true });
    expect(r.status).toBe(500);
    expect(enviados).toHaveLength(1);
    expect(enviados[0].texto).toContain('Voltou ao ar');
  });

  it('user products: reativação de N itens filhos avisa a volta ao ar UMA vez', async () => {
    fakeConnector.statusVivo = 'pausado';
    const db: DB = {
      familia: { id: 'f1', nome_pai: 'Sabonete Nivea 200ml', ml_permalink: null },
      variacoes: [{ codigo: 'A1', estoque: 5 }, { codigo: 'A2', estoque: 3 }],
      anuncios: [{ id: 'p0', canal: 'fake', item_externo_id: null, variacoes_externas: { A1: {}, A2: {} } }],
      itensUP: [
        { anuncio_externo_id: 'p0', sku: 'A1', item_externo_id: 'FK-A1', retirado: false, status: 'ativo' },
        { anuncio_externo_id: 'p0', sku: 'A2', item_externo_id: 'FK-A2', retirado: false, status: 'ativo' },
      ],
      movimentos: [],
    };
    await processarSincronizacao(deps(db, { notificar }), { ...JOB, reativar: true });
    expect(enviados).toHaveLength(1);
  });

  // Publicar um produto velho não pode despejar a história inteira de zeradas de uma vez.
  it('produto sem anúncio publicado: marca o movimento e não envia nada', async () => {
    const db = produto([{ codigo: 'A1', estoque: 0 }], [mov()], false);
    await processarSincronizacao(deps(db, { notificar }), JOB);
    expect(enviados).toEqual([]);
    expect(db.movimentos![0].alertado_em).not.toBeNull();
  });

  it('push retentável não alerta agora — o canal ainda não recebeu o zero', async () => {
    fakeConnector.falharProximo('ESTOQUE', true);
    const db = produto([{ codigo: 'A1', estoque: 0 }], [mov()]);
    const r = await processarSincronizacao(deps(db, { notificar }), JOB);
    expect(r.status).toBe(500);
    expect(enviados).toEqual([]);
    expect(db.movimentos![0].alertado_em).toBeNull();
  });

  it('reposição que reativa o anúncio avisa a volta ao ar', async () => {
    fakeConnector.statusVivo = 'pausado';
    const db = produto([{ codigo: 'A1', estoque: 5 }], []);
    await processarSincronizacao(deps(db, { notificar }), { ...JOB, reativar: true });
    expect(enviados).toHaveLength(1);
    expect(enviados[0].texto).toContain('Voltou ao ar');
  });

  it('anúncio que já estava ativo não avisa volta ao ar', async () => {
    fakeConnector.statusVivo = 'ativo';
    const db = produto([{ codigo: 'A1', estoque: 5 }], []);
    await processarSincronizacao(deps(db, { notificar }), { ...JOB, reativar: true });
    expect(enviados).toEqual([]);
  });
});

// ─── ADR-0111 estendido ao Kit Virtual (ADR-0154, emenda 2026-10-28) ──────────
// O ML pausa o kit quando um componente zera e NÃO o reativa quando o componente volta
// (MLB5433591725, 2026-10-28). A reposição do componente tem que reativar o kit.
describe('reativação de Kit Virtual na reposição', () => {
  beforeEach(() => fakeConnector.reset());

  const enviados: string[] = [];
  const notificar = (async (_a: unknown, _o: string, _c: string, texto: string) => {
    enviados.push(texto);
    return 1;
  }) as unknown as NonNullable<DepsSincronizacao['notificar']>;
  beforeEach(() => { enviados.length = 0; });

  const comKit = (estoqueOutro: number): DB => ({
    familia: { id: 'f1' },
    variacoes: [{ codigo: 'A1', estoque: 7 }, { codigo: 'B1', estoque: estoqueOutro }],
    anuncios: [{ id: 'x', canal: 'mercado_livre', item_externo_id: 'MLB-A', variacoes_externas: { A1: {} } }],
    itensUP: [],
    kits: [
      { id: 'k1', org_id: 'org-1', ml_item_id: 'MLB-KIT', titulo: 'Kit A + B', ml_permalink: 'https://ml/KIT', status: 'publicado' },
      { id: 'k2', org_id: 'org-1', ml_item_id: 'MLB-KIT-VELHO', titulo: 'Kit encerrado', ml_permalink: null, status: 'encerrado' },
    ],
    kitComps: [
      { kit_id: 'k1', org_id: 'org-1', item_externo_id: 'MLB-A', codigo: 'A1', quantidade: 1 },
      { kit_id: 'k1', org_id: 'org-1', item_externo_id: 'MLB-B', codigo: 'B1', quantidade: 1 },
      { kit_id: 'k2', org_id: 'org-1', item_externo_id: 'MLB-A', codigo: 'A1', quantidade: 1 },
    ],
  });
  const kitReativado = () => fakeConnector.chamadas.filter((c) => c.metodo === 'atualizarStatus')
    .map((c) => c.args as { itemExternoId: string; status: string })
    .filter((c) => c.itemExternoId.startsWith('MLB-KIT'));

  it('componente reposto e todos com saldo → reativa o kit pausado e avisa', async () => {
    fakeConnector.statusVivo = 'pausado';
    const r = await processarSincronizacao(deps(comKit(3), { notificar }), { ...JOB, reativar: true });
    expect(r.status).toBe(200);
    expect(kitReativado()).toEqual([{ itemExternoId: 'MLB-KIT', status: 'ativo' }]);
    expect(enviados.some((t) => t.includes('Kit A + B'))).toBe(true);
  });

  it('outro componente sem saldo → kit fica pausado', async () => {
    fakeConnector.statusVivo = 'pausado';
    await processarSincronizacao(deps(comKit(0)), { ...JOB, reativar: true });
    expect(kitReativado()).toEqual([]);
  });

  it('ADR-0236: componente com tudo reservado para o Full → kit fica pausado', async () => {
    fakeConnector.statusVivo = 'pausado';
    await processarSincronizacao(deps({ ...comKit(3), reservas: [{ codigo: 'B1', quantidade: 3 }] }), { ...JOB, reativar: true });
    expect(kitReativado()).toEqual([]);
  });

  it('push sem a flag (reconciliação) → não toca no kit', async () => {
    fakeConnector.statusVivo = 'pausado';
    await processarSincronizacao(deps(comKit(3)), JOB);
    expect(kitReativado()).toEqual([]);
  });

  it('erro ao ler componentes → 500 (QStash re-tenta) e nenhum PUT no kit', async () => {
    fakeConnector.statusVivo = 'pausado';
    const r = await processarSincronizacao(
      deps({ ...comKit(3), falharKitComps: true }), { ...JOB, reativar: true },
    );
    expect(r.status).toBe(500);
    expect(kitReativado()).toEqual([]);
  });

  it('kit virtual com componente Full não reativa e avisa o operador (chave por kit)', async () => {
    fakeConnector.statusVivo = 'pausado';
    const lidos: string[] = [];
    // A leitura cobre kit e componentes de uma vez (cópia de catálogo e meli_facility ficam no leitor de base-full).
    const itemNoFullML = async (_t: string, ids: string[]) => { lidos.push(...ids); return ids.includes('MLB-B') ? 'MLB-B' : null; };
    const notif = vi.fn(async () => 1) as unknown as NonNullable<DepsSincronizacao['notificar']>;
    const r = await processarSincronizacao(deps(comKit(3), { notificar: notif, itemNoFullML }), { ...JOB, reativar: true });
    expect(r.status).toBe(200);
    expect(kitReativado()).toEqual([]);
    expect(lidos).toEqual(['MLB-KIT', 'MLB-A', 'MLB-B']);
    expect(notif).toHaveBeenCalledWith(expect.anything(), 'org-1', 'estoque',
      expect.stringContaining('MLB-B está no Mercado Envios Full'), { chave: 'kit_virtual_full:k1' });
  });

  it('kit virtual ativo: a logística nem é lida', async () => {
    const lidos: string[] = [];
    const itemNoFullML = async (_t: string, ids: string[]) => { lidos.push(...ids); return ids[0]; };
    await processarSincronizacao(deps(comKit(3), { itemNoFullML }), { ...JOB, reativar: true });
    expect(lidos).toEqual([]);
  });

  it('kit virtual: leitura da logística que falha num kit não impede os outros e o job repete (ADR-0223)', async () => {
    fakeConnector.statusVivo = 'pausado';
    const db = comKit(3);
    db.kits!.push({ id: 'k3', org_id: 'org-1', ml_item_id: 'MLB-KIT3', titulo: 'Kit 3', ml_permalink: null, status: 'publicado' });
    db.kitComps!.push({ kit_id: 'k3', org_id: 'org-1', item_externo_id: 'MLB-A', codigo: 'A1', quantidade: 1 });
    const itemNoFullML = async (_t: string, ids: string[]) => { if (ids.includes('MLB-KIT')) throw new Error('ML 500'); return null; };
    const r = await processarSincronizacao(deps(db, { itemNoFullML }), { ...JOB, reativar: true });
    expect(r.status).toBe(500);
    expect(kitReativado()).toEqual([{ itemExternoId: 'MLB-KIT3', status: 'ativo' }]);
  });

  it('kit já ativo → nenhum PUT de status', async () => {
    await processarSincronizacao(deps(comKit(3)), { ...JOB, reativar: true });
    expect(kitReativado()).toEqual([]);
  });
});

describe('aviso de anúncio acima do limite (ADR-0195)', () => {
  const db = (): DB => ({
    familia: { id: 'f1' },
    variacoes: [{ codigo: 'A1', estoque: 120_000 }],
    anuncios: [{ id: 'x', canal: 'fake', item_externo_id: 'FK1', variacoes_externas: { A1: {} } }],
    itensUP: [],
  });
  const conector = (valor?: { capados?: number }) => (() => ({
    capabilities: { atualizarEstoque: true },
    atualizarEstoque: async () => ({ ok: true, valor }),
  })) as unknown as DepsSincronizacao['getConnector'];

  it('push com `capados` avisa na categoria estoque, chave por anúncio', async () => {
    const notificar = vi.fn(async () => 1);
    const r = await processarSincronizacao(deps(db(), { notificar, getConnector: conector({ capados: 2 }) }), JOB);
    expect(r.status).toBe(200);
    expect(notificar).toHaveBeenCalledWith(
      expect.anything(), 'org-1', 'estoque', expect.stringContaining('produto P001, anúncio FK1'), { chave: 'teto:FK1' },
    );
  });

  it('reentrega usa a mesma chave: quem deduplica é a notificação', async () => {
    const notificar = vi.fn(async () => 1);
    const d = deps(db(), { notificar, getConnector: conector({ capados: 2 }) });
    await processarSincronizacao(d, JOB);
    await processarSincronizacao(d, JOB);
    const chaves = (notificar.mock.calls as unknown[][]).map((c) => c[4]);
    expect(chaves).toEqual([{ chave: 'teto:FK1' }, { chave: 'teto:FK1' }]);
  });

  it('falha ao notificar não vira retentável', async () => {
    const notificar = vi.fn(async () => { throw new Error('fora do ar'); });
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await processarSincronizacao(deps(db(), { notificar, getConnector: conector({ capados: 2 }) }), JOB);
    expect(r.status).toBe(200);
    expect(erro).toHaveBeenCalled();
    erro.mockRestore();
  });

  it('sem `capados`: não avisa', async () => {
    const notificar = vi.fn(async () => 1);
    await processarSincronizacao(deps(db(), { notificar, getConnector: conector({ capados: 0 }) }), JOB);
    await processarSincronizacao(deps(db(), { notificar, getConnector: conector() }), JOB);
    expect(notificar).not.toHaveBeenCalled();
  });
});

describe('aviso de filho UP fora do push (vínculo local não ativo)', () => {
  beforeEach(() => fakeConnector.reset());

  const db = (filho: Record<string, unknown>, raiz: Record<string, unknown> = {}): DB => ({
    familia: { id: 'f1', nome_pai: 'Blusa Avil' },
    variacoes: [{ codigo: 'A1', estoque: 0 }, { codigo: 'A2', estoque: 4 }],
    anuncios: [{ id: 'p0', canal: 'fake', item_externo_id: null, variacoes_externas: {}, mudando_composicao: false, status: 'publicado', ...raiz }],
    itensUP: [
      { anuncio_externo_id: 'p0', sku: 'A1', item_externo_id: 'FK-A1', retirado: false, status: 'criado', ...filho },
      { anuncio_externo_id: 'p0', sku: 'A2', item_externo_id: 'FK-A2', retirado: false, status: 'ativo' },
    ],
  });

  it('filho em `criado` com item publicado: avisa uma vez por item, com o SKU e o que fazer', async () => {
    const notificar = vi.fn(async () => 1);
    const r = await processarSincronizacao(deps(db({}), { notificar }), JOB);
    expect(r.status).toBe(200);
    expect(notificar).toHaveBeenCalledTimes(1);
    const [, org, categoria, texto, opcoes] = (notificar.mock.calls as unknown[][])[0];
    expect([org, categoria, opcoes]).toEqual(['org-1', 'estoque', { chave: 'up-descartado:FK-A1' }]);
    expect(texto).toContain('A1');
    expect(texto).toContain('Atualizar tudo');
    // O irmão ativo segue recebendo o push normalmente.
    expect(chamadasDeEstoque()).toEqual([{ itemExternoId: 'FK-A2', estoques: [{ sku: 'A2', estoque: 4 }] }]);
  });

  it('venda no próprio canal (alvos vazio) ainda avisa — o critério é ter anúncio publicado', async () => {
    const notificar = vi.fn(async () => 1);
    const r = await processarSincronizacao(deps(db({}), { notificar }), { ...JOB, canal_origem: 'fake' });
    expect(r.status).toBe(200);
    expect(chamadasDeEstoque()).toHaveLength(0);
    expect(notificar).toHaveBeenCalledWith(
      expect.anything(), 'org-1', 'estoque', expect.stringContaining('A1'), { chave: 'up-descartado:FK-A1' },
    );
  });

  it.each([
    ['retirado', { retirado: true }, {}],
    ['sem item no ML', { item_externo_id: null, status: 'pendente' }, {}],
    ['em remoção pelo operador', { status: 'remocao_pendente' }, {}],
    ['composição em andamento', {}, { mudando_composicao: true }],
    ['raiz saiu de publicado durante o push', {}, { status: 'publicando' }],
  ])('%s: não avisa', async (_n, filho, raiz) => {
    const notificar = vi.fn(async () => 1);
    await processarSincronizacao(deps(db(filho, raiz), { notificar }), JOB);
    expect(notificar).not.toHaveBeenCalled();
  });

  it('o aviso sai depois do PUT: Telegram lento não atrasa o push dos irmãos', async () => {
    let pushesAntes = -1;
    const notificar = vi.fn(async () => { pushesAntes = chamadasDeEstoque().length; return 1; });
    await processarSincronizacao(deps(db({}), { notificar }), JOB);
    expect(pushesAntes).toBe(1);
  });

  it('zero do filho descartado não vira "anúncio pausado" no aviso de zerado', async () => {
    const enviados: string[] = [];
    const notificar = vi.fn(async (_a: unknown, _o: string, _c: string, texto: string) => { enviados.push(texto); return 1; });
    const base = db({});
    base.variacoes = [{ codigo: 'A1', estoque: 0 }, { codigo: 'A2', estoque: 0 }];
    base.movimentos = [{ id: 'm2', org_id: 'org-1', codigo_pai: 'P001', codigo: 'A2', estoque_anterior: 1, estoque_resultante: 0, alertado_em: null, criado_em: '2026-12-01T10:00:00Z' }];
    await processarSincronizacao(deps(base, { notificar: notificar as never }), JOB);
    expect(enviados.some((t) => t.includes('Estoque zerado'))).toBe(true);
    expect(enviados.join('\n')).not.toContain('Anúncio pausado');
  });

  it('falha ao notificar não derruba o push', async () => {
    const notificar = vi.fn(async () => { throw new Error('fora do ar'); });
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await processarSincronizacao(deps(db({}), { notificar }), JOB);
    expect(r.status).toBe(200);
    expect(chamadasDeEstoque()).toHaveLength(1);
    expect(erro).toHaveBeenCalledWith('estoque_alerta_up_descartado_falhou', 'FK-A1', expect.any(String));
    erro.mockRestore();
  });
});

// ADR-0223 — item Full: o worker não retenta, não reativa e não afirma pausa.
describe('alvo Full (ADR-0223)', () => {
  beforeEach(() => fakeConnector.reset());

  it('alvo Full: sem retry, sem reativar, SKU em semPush; aviso de zerado sem afirmar pausa', async () => {
    fakeConnector.itensFull.add('FK1');
    fakeConnector.statusVivo = 'pausado';
    const enviados: string[] = [];
    const notificar = vi.fn(async (_a: unknown, _o: string, _c: string, texto: string) => { enviados.push(texto); return 1; });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const db: DB = {
      familia: { id: 'f1', nome_pai: 'Sabonete Nivea 200ml' },
      variacoes: [{ codigo: 'A1', estoque: 0 }],
      anuncios: [{ id: 'x', canal: 'fake', item_externo_id: 'FK1', variacoes_externas: { A1: {} } }],
      itensUP: [],
      movimentos: [{ id: 'm1', org_id: 'org-1', codigo_pai: 'P001', codigo: 'A1', estoque_anterior: 2, estoque_resultante: 0, alertado_em: null, criado_em: '2026-12-01T10:00:00Z' }],
    };
    const r = await processarSincronizacao(deps(db, { notificar: notificar as never }), { ...JOB, reativar: true });
    expect(r.status).toBe(200);
    expect(fakeConnector.chamadas.some((c) => c.metodo === 'lerStatus' || c.metodo === 'atualizarStatus')).toBe(false);
    expect(log).toHaveBeenCalledWith('estoque_push_full', 'FK1');
    expect(enviados.some((t) => t.includes('Estoque zerado'))).toBe(true);
    expect(enviados.join('\n')).not.toContain('Anúncio pausado');
    expect(db.movimentos![0].alertado_em).not.toBeNull();
    log.mockRestore();
  });

  it('reativação automática: o worker passa { automatico: true }', async () => {
    fakeConnector.statusVivo = 'pausado';
    const db: DB = {
      familia: { id: 'f1' }, variacoes: [{ codigo: 'A1', estoque: 7 }],
      anuncios: [{ id: 'x', canal: 'fake', item_externo_id: 'FK1', variacoes_externas: { A1: {} } }], itensUP: [],
    };
    await processarSincronizacao(deps(db), { ...JOB, reativar: true });
    expect(fakeConnector.statusOpts).toEqual([{ itemExternoId: 'FK1', opts: { automatico: true } }]);
  });

  it('kit virtual Full pausado: nenhum "Voltou ao ar"', async () => {
    fakeConnector.statusVivo = 'pausado';
    fakeConnector.itensFull.add('MLB-KIT');
    const enviados: string[] = [];
    const notificar = (async (_a: unknown, _o: string, _c: string, texto: string) => { enviados.push(texto); return 1; }) as unknown as NonNullable<DepsSincronizacao['notificar']>;
    const db: DB = {
      familia: { id: 'f1' }, variacoes: [{ codigo: 'A1', estoque: 7 }],
      anuncios: [{ id: 'x', canal: 'mercado_livre', item_externo_id: 'MLB-A', variacoes_externas: { A1: {} } }],
      itensUP: [],
      kits: [{ id: 'k1', org_id: 'org-1', ml_item_id: 'MLB-KIT', titulo: 'Kit A', ml_permalink: null, status: 'publicado' }],
      kitComps: [{ kit_id: 'k1', org_id: 'org-1', item_externo_id: 'MLB-A', codigo: 'A1', quantidade: 1 }],
    };
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const r = await processarSincronizacao(deps(db, { notificar }), { ...JOB, reativar: true });
    expect(r.status).toBe(200);
    expect(fakeConnector.statusOpts.some((s) => s.itemExternoId === 'MLB-KIT')).toBe(true);
    expect(log).toHaveBeenCalledWith('estoque_status_full', 'mercado_livre', 'MLB-KIT');
    expect(enviados.join('\n')).not.toContain('Kit A');
    log.mockRestore();
  });
});
