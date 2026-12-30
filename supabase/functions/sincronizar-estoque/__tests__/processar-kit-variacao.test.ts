import { describe, it, expect, vi, beforeEach } from 'vitest';

// ml/token.ts importa _shared/supabase.ts (jsr real), irresolúvel no vitest.
vi.mock('../../_shared/ml/token.ts', () => ({ getValidAccessTokenConexao: async () => 'fake-token' }));

import { alertarZeradosConfirmados, processarSincronizacao, type DepsSincronizacao } from '../processar.ts';
import { fakeConnector } from '../../_shared/canais/fake';
import type { ChannelConnector } from '../../_shared/canais/contrato';

// ADR-0200 (Task 5): SKU de kit com variação nunca recebe push absoluto; vira transferência `entrada`.

interface Banco {
  modulos: string[];
  componentes: string[];
  falhar?: string;
  rpc?: Record<string, unknown>;
  semUp?: boolean;
  /** Item local de P1 fora de `ativo` (pausado no vínculo): `resolverAlvosPush` o descartaria. */
  p1Pausado?: boolean;
  /** Movimentos >0 → 0 de P1 (z1) e P2 (z2), ainda sem alerta. */
  zerados?: boolean;
  /** P1 e P2 como variações de um item Legacy só (sem filhos UP). */
  mesmoItem?: boolean;
  /** Saldo local de P1 e P2 (padrão 4 e 6). */
  saldos?: { P1: number; P2: number };
  /** Movimentos zerados de P1 ainda sem alerta, antes de z2 (pendentes deliberados da saga). */
  pendentesP1?: number;
  /** ADR-0223 §5 (I2/N5): kits (SKUs de kit e componentes) e itens de peças que não estão no job. */
  kits?: { skus: Array<{ id: string; kit_id: string; codigo: string }>; comps: Array<{ kit_sku_id: string; codigo: string }> };
  itensExtra?: Array<Record<string, unknown>>;
  /** Kits encerrados (`kits_variacao.status = 'encerrado'`); os demais são ativos. */
  encerrados?: string[];
}

const ITENS = [
  { anuncio_externo_id: 'A', sku: 'P1', item_externo_id: 'MLB-P1', user_product_id: 'UP-P1', catalog_listing_id: 'MLB-P1C', retirado: false, status: 'ativo', org_id: 'O' },
  { anuncio_externo_id: 'A', sku: 'P2', item_externo_id: 'MLB-P2', user_product_id: 'UP-P2', catalog_listing_id: null, retirado: false, status: 'ativo', org_id: 'O' },
];

function fakeAdmin(b: Banco) {
  // Outbox de P1, na ordem do ledger: m1 entrada, m2 entrada (o último push local), m3 venda do ML e m4
  // movimento da saga, ambos posteriores e que nunca podem ser reabertos. m9 é de outro SKU. `criado_em`
  // fora de ordem de propósito: quem manda é `ordem`.
  const mov = (id: string, codigo: string, ordem: number, criado: string, extra: Record<string, unknown> = {}) => ({
    id, org_id: 'O', codigo, codigo_pai: 'PAI', ordem, criado_em: criado, push_enfileirado_em: `${id}-marcado`,
    push_canal_origem: null, transferencia_id: null, ...extra,
  });
  const movs: Array<Record<string, unknown>> = [
    mov('m1', 'P1', 1, '2026-11-07T12:00:00Z'),
    mov('m2', 'P1', 2, '2026-11-07T10:00:00Z'),
    mov('m3', 'P1', 3, '2026-11-07T11:00:00Z', { push_canal_origem: 'mercado_livre' }),
    mov('m4', 'P1', 4, '2026-11-07T11:10:00Z', { transferencia_id: 'T0' }),
    mov('m9', 'P2', 5, '2026-11-07T11:30:00Z'),
    ...Array.from({ length: b.pendentesP1 ?? 0 }, (_, i) =>
      mov(`p${i}`, 'P1', 10 + i, '2026-11-07T11:00:00Z', { estoque_anterior: 1, estoque_resultante: 0, alertado_em: null })),
    ...(b.zerados ? [
      mov('z1', 'P1', 6, '2026-11-07T11:40:00Z', { estoque_anterior: 2, estoque_resultante: 0, alertado_em: null }),
      mov('z2', 'P2', 7, '2026-11-07T11:41:00Z', { estoque_anterior: 1, estoque_resultante: 0, alertado_em: null }),
      // Saída de montagem (movimento da própria transferência) que zerou P1: nunca é "estoque zerado".
      mov('z3', 'P1', 8, '2026-11-07T11:42:00Z', { estoque_anterior: 1, estoque_resultante: 0, alertado_em: null, transferencia_id: 'T9' }),
    ] : []),
  ];
  const consultas: string[] = [];
  const rpcs: Array<{ nome: string; args: Record<string, unknown> }> = [];
  const from = (tabela: string) => {
    consultas.push(tabela);
    const filtros: Array<(r: Record<string, unknown>) => boolean> = [];
    let kitsVinculados = false;
    let patch: Record<string, unknown> | null = null;
    let faixa: [number, number] = [0, 999];   // PostgREST corta em 1.000 sem `range`
    const ler = () => {
      if (b.falhar === tabela) return { data: null, error: { message: 'boom' } };
      if (kitsVinculados) return { data: [], error: null };
      switch (tabela) {
        // ADR-0200: o módulo chega embutido na leitura de família que o caminho já faz.
        case 'familias':
          return { data: { id: 'F', nome_pai: 'Blusa', ml_permalink: null, organizations: { modulos_habilitados: b.modulos } }, error: null };
        case 'variacoes':
          return { data: [{ codigo: 'P1', estoque: b.saldos?.P1 ?? 4 }, { codigo: 'P2', estoque: b.saldos?.P2 ?? 6 }], error: null };
        case 'anuncios_externos':
          return { data: [b.mesmoItem
            ? { id: 'A', canal: 'fake', item_externo_id: 'MLB-X', variacoes_externas: { P1: 1, P2: 2 }, status: 'publicado' }
            : { id: 'A', canal: 'fake', item_externo_id: null, variacoes_externas: null, status: 'publicado' }], error: null };
        case 'anuncios_externos_itens':
          if (b.mesmoItem) return { data: [], error: null };
          return { data: [...ITENS, ...(b.itensExtra ?? [])].map((r) => (b.semUp ? { ...r, user_product_id: null } : r))
            .map((r) => (b.p1Pausado && r.sku === 'P1' ? { ...r, status: 'pausado' } : r))
            .filter((r) => filtros.every((f) => f(r))), error: null };
        case 'kit_variacao_skus':
          return { data: (b.kits?.skus ?? []).map((r) => ({ ...r, org_id: 'O' })).filter((r) => filtros.every((f) => f(r))), error: null };
        case 'kit_variacao_componentes':
          return { data: [...b.componentes.map((codigo) => ({ codigo, org_id: 'O' })),
            ...(b.kits?.comps ?? []).map((r) => ({ ...r, org_id: 'O' }))].filter((r) => filtros.every((f) => f(r))), error: null };
        case 'kits_variacao':
          return { data: [...new Set((b.kits?.skus ?? []).map((s) => s.kit_id))]
            .map((id) => ({ id, org_id: 'O', status: b.encerrados?.includes(id) ? 'encerrado' : 'ativo' }))
            .filter((r) => filtros.every((f) => f(r))), error: null };
        case 'estoque_movimentos': {
          const alvo = movs.filter((r) => filtros.every((f) => f(r))).slice(faixa[0], faixa[1] + 1);
          if (patch) alvo.forEach((r) => Object.assign(r, patch));
          return { data: alvo.map((r) => ({ ...r })), error: null };
        }
        default: return { data: [], error: null };
      }
    };
    const api: Record<string, unknown> = {
      select: () => api,
      update: (v: Record<string, unknown>) => { patch = v; return api; },
      eq: (c: string, v: unknown) => { filtros.push((r) => r[c] === v); return api; },
      in: (c: string, vs: unknown[]) => { filtros.push((r) => vs.includes(r[c])); return api; },
      is: (c: string, v: unknown) => { filtros.push((r) => !(c in r) || (r[c] ?? null) === v); return api; },
      gt: (c: string, v: unknown) => { filtros.push((r) => (r[c] as never) > (v as never)); return api; },
      not: (c: string, _op: string, lista: string) => {
        if (tabela !== 'estoque_movimentos') { kitsVinculados = true; return api; }
        const fora = lista.slice(1, -1).split(',').map((x) => x.replace(/"/g, ''));
        filtros.push((r) => !fora.includes(r[c] as string));
        return api;
      },
      range: (de: number, ate: number) => { faixa = [de, ate]; return api; },
      order: () => api, limit: () => api,
      maybeSingle: async () => ler(),
      then: (res: (v: unknown) => unknown) => Promise.resolve(ler()).then(res),
    };
    return api;
  };
  const rpc = async (nome: string, args: Record<string, unknown>) => {
    // Participação é leitura (RPC agregada): conta em `consultas`, não em `rpcs`.
    if (nome === 'kit_skus_participantes') {
      consultas.push(nome);
      if (b.falhar === nome) return { data: null, error: { message: 'boom' } };
      return { data: b.componentes.filter((c) => (args.p_codigos as string[]).includes(c)), error: null };
    }
    rpcs.push({ nome, args });
    return { data: b.rpc?.[nome] ?? { ok: true, id: 'T1' }, error: null };
  };
  return { admin: { from, rpc } as never, consultas, rpcs, movs };
}

function montar(b: Banco) {
  const f = fakeAdmin(b);
  const enfileirarSaga = vi.fn(async () => {});
  const notificar = vi.fn(async () => {});
  const deps = {
    admin: f.admin,
    resolverConexao: (async () => ({ id: 'c' })) as never,
    getConnector: (() => fakeConnector as unknown as ChannelConnector) as never,
    fabricarToken: () => () => Promise.resolve('tok'),
    notificar: notificar as never,
    enfileirarSaga,
    temFullKit: vi.fn(async () => false),
  } as DepsSincronizacao;
  return { deps, enfileirarSaga, notificar, ...f };
}

const pushes = () => fakeConnector.chamadas.filter((c) => c.metodo === 'atualizarEstoque')
  .map((c) => (c.args as { itemExternoId: string }).itemExternoId);

const JOB = { org_id: 'O', codigo_pai: 'PAI', canal_origem: null, reativar: true };

describe('sincronizar-estoque × kit com variação', () => {
  beforeEach(() => fakeConnector.reset());

  it('SKU participante não gera push e cria transferência entrada com UP e cópia de catálogo', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'] });
    const r = await processarSincronizacao(m.deps, JOB);
    expect(r.status).toBe(200);
    expect(pushes()).toEqual(['MLB-P2']);
    const criar = m.rpcs.find((x) => x.nome === 'kit_criar_transferencia')!;
    expect(criar.args).toEqual({
      p_org: 'O', p_kit: null, p_tipo: 'entrada',
      p_itens: [{ codigo: 'P1', quantidade: 0 }],
      p_alvos: [{ codigo: 'P1', up_id: 'UP-P1', item_ids: ['MLB-P1', 'MLB-P1C'] }],
    });
    expect(m.enfileirarSaga).toHaveBeenCalledWith('T1', 'O');
  });

  it('participante com item local fora de ativo não some: vira transferência', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], p1Pausado: true });
    const r = await processarSincronizacao(m.deps, JOB);
    expect(r.status).toBe(200);
    expect(pushes()).toEqual(['MLB-P2']);
    expect(m.rpcs.find((x) => x.nome === 'kit_criar_transferencia')?.args.p_alvos)
      .toEqual([{ codigo: 'P1', up_id: 'UP-P1', item_ids: ['MLB-P1', 'MLB-P1C'] }]);
    // Tem saída própria (saga): não é o aviso de "vínculo não ativo".
    expect(m.notificar.mock.calls.filter((c) => (c as unknown[])[4])).toEqual([]);
  });

  it('SKU comum com item fora de ativo segue fora do push, como hoje', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: [], p1Pausado: true });
    await processarSincronizacao(m.deps, JOB);
    expect(pushes()).toEqual(['MLB-P2']);
    expect(m.rpcs).toEqual([]);
    expect(m.notificar).toHaveBeenCalledWith(
      expect.anything(), 'O', 'estoque', expect.stringContaining('SKU P1'), { chave: 'up-descartado:MLB-P1' },
    );
  });

  it('participante não é reativado pelo push (só os alvos empurrados)', async () => {
    fakeConnector.statusVivo = 'pausado';
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'] });
    await processarSincronizacao(m.deps, JOB);
    const lidos = fakeConnector.chamadas.filter((c) => c.metodo === 'lerStatus')
      .flatMap((c) => (c.args as { itemExternoIds: string[] }).itemExternoIds);
    expect(lidos).not.toContain('MLB-P1');
  });

  it('Task 6: reativar=true não ativa o participante (nem a cópia de catálogo); o SKU comum reativa (ADR-0111)', async () => {
    fakeConnector.statusVivo = 'pausado';
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'] });
    await processarSincronizacao(m.deps, JOB);
    const ativados = fakeConnector.chamadas.filter((c) => c.metodo === 'atualizarStatus')
      .map((c) => c.args as { itemExternoId: string; status: string });
    expect(ativados).toEqual([{ itemExternoId: 'MLB-P2', status: 'ativo' }]);
  });

  it('up_ocupado: não empurra o participante e devolve 500 para a fila repetir', async () => {
    const m = montar({
      modulos: ['kit_variacao'], componentes: ['P1'],
      rpc: { kit_criar_transferencia: { ok: false, motivo: 'up_ocupado', codigo: 'P1' } },
    });
    const r = await processarSincronizacao(m.deps, JOB);
    expect(r.status).toBe(500);
    expect(pushes()).toEqual(['MLB-P2']);
    expect(m.enfileirarSaga).not.toHaveBeenCalled();
    // A intenção volta ao outbox: só o último movimento do SKU recusado, nenhum outro.
    expect(m.movs.map((x) => [x.id, x.push_enfileirado_em])).toEqual([
      ['m1', 'm1-marcado'], ['m2', null], ['m3', 'm3-marcado'], ['m4', 'm4-marcado'], ['m9', 'm9-marcado'],
    ]);
  });

  it('ADR-0223 §5: peça no Full → nenhuma transferência, aviso deduplicado, outbox não volta (não repete)', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'] });
    m.deps.temFullKit = vi.fn(async (_o: string, up: string) => up === 'UP-P1');
    const r = await processarSincronizacao(m.deps, JOB);
    expect(r.status).toBe(200);
    expect(m.rpcs.some((x) => x.nome === 'kit_criar_transferencia')).toBe(false);
    expect(m.enfileirarSaga).not.toHaveBeenCalled();
    expect(m.notificar).toHaveBeenCalledWith(expect.anything(), 'O', 'estoque', expect.stringContaining('Mercado Envios Full'), { chave: 'kit_full:P1' });
    expect(m.movs.every((x) => x.push_enfileirado_em !== null)).toBe(true);
  });

  it('ADR-0223 §5: oferta ilegível → nenhuma transferência, outbox devolvido, 500 para a fila repetir', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'] });
    m.deps.temFullKit = vi.fn(async () => { throw new Error('ML 500'); });
    const r = await processarSincronizacao(m.deps, JOB);
    expect(r.status).toBe(500);
    expect(m.rpcs.some((x) => x.nome === 'kit_criar_transferencia')).toBe(false);
    expect(m.movs.find((x) => x.id === 'm2')?.push_enfileirado_em).toBeNull();
  });

  // K1: KX = P1 + Q (Q fora do job); K2: KY = P2.
  const KITS = {
    skus: [{ id: 'sx', kit_id: 'K1', codigo: 'KX' }, { id: 'sy', kit_id: 'K2', codigo: 'KY' }],
    comps: [{ kit_sku_id: 'sx', codigo: 'P1' }, { kit_sku_id: 'sx', codigo: 'Q' }, { kit_sku_id: 'sy', codigo: 'P2' }],
  };
  const ITEM_Q = { anuncio_externo_id: 'B', sku: 'Q', item_externo_id: 'MLB-Q', user_product_id: 'UP-Q', catalog_listing_id: null, retirado: false, status: 'ativo', org_id: 'O' };

  it('ADR-0223 §5 (I2): outra peça do kit (fora do job) no Full → nenhuma transferência, aviso deduplicado', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], kits: KITS, itensExtra: [ITEM_Q] });
    m.deps.temFullKit = vi.fn(async (_o: string, up: string) => up === 'UP-Q');
    const r = await processarSincronizacao(m.deps, JOB);
    expect(r.status).toBe(200);
    expect(m.deps.temFullKit).toHaveBeenCalledWith('O', 'UP-Q', ['MLB-Q']);
    expect(m.rpcs.some((x) => x.nome === 'kit_criar_transferencia')).toBe(false);
    expect(m.notificar).toHaveBeenCalledWith(expect.anything(), 'O', 'estoque', expect.stringContaining('Mercado Envios Full'), { chave: 'kit_full:P1' });
  });

  it('ADR-0223 §5 (I2): outra peça do kit ilegível → nenhuma transferência, outbox devolvido, 500', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], kits: KITS, itensExtra: [ITEM_Q] });
    m.deps.temFullKit = vi.fn(async (_o: string, up: string) => { if (up === 'UP-Q') throw new Error('ML 500'); return false; });
    const r = await processarSincronizacao(m.deps, JOB);
    expect(r.status).toBe(500);
    expect(m.rpcs.some((x) => x.nome === 'kit_criar_transferencia')).toBe(false);
    expect(m.movs.find((x) => x.id === 'm2')?.push_enfileirado_em).toBeNull();
  });

  it('ADR-0223 §5 (I2): linha retirada de outra peça do kit não é lida (org sem Full segue igual)', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], kits: KITS, itensExtra: [{ ...ITEM_Q, retirado: true }] });
    const r = await processarSincronizacao(m.deps, JOB);
    expect(r.status).toBe(200);
    expect(m.deps.temFullKit).not.toHaveBeenCalledWith('O', 'UP-Q', ['MLB-Q']);
    expect(m.rpcs.some((x) => x.nome === 'kit_criar_transferencia')).toBe(true);
  });

  it('ADR-0223 §5: kit encerrado não expande a composição — anúncio ligado só por ele não bloqueia o kit ativo (org sem Full)', async () => {
    // K3 encerrado: KZ = P1 + R. R só tem anúncio individual, ligado a P1 apenas pela composição histórica de K3.
    const kits = { skus: [...KITS.skus, { id: 'sz', kit_id: 'K3', codigo: 'KZ' }],
      comps: [...KITS.comps, { kit_sku_id: 'sz', codigo: 'P1' }, { kit_sku_id: 'sz', codigo: 'R' }] };
    const ITEM_R = { ...ITEM_Q, anuncio_externo_id: 'C', sku: 'R', item_externo_id: 'MLB-R', user_product_id: 'UP-R' };
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], kits, itensExtra: [ITEM_Q, ITEM_R], encerrados: ['K3'] });
    m.deps.temFullKit = vi.fn(async (_o: string, up: string) => { if (up === 'UP-R') throw new Error('ML 404'); return false; });
    const r = await processarSincronizacao(m.deps, JOB);
    expect(r.status).toBe(200);
    expect(m.deps.temFullKit).not.toHaveBeenCalledWith('O', 'UP-R', ['MLB-R']);
    expect(m.rpcs.some((x) => x.nome === 'kit_criar_transferencia')).toBe(true);
  });

  // I2: P1 com um 2º vínculo vivo noutro UP (anúncio B). A ordem das linhas não pode decidir.
  const ITEM_P1_B = { anuncio_externo_id: 'B', sku: 'P1', item_externo_id: 'MLB-P1B', user_product_id: 'UP-P1B', catalog_listing_id: null, retirado: false, status: 'ativo', org_id: 'O' };
  it.each([['UP-P1'], ['UP-P1B']])('ADR-0223 §5 (I2): SKU do job com dois UPs vivos, Full em %s → nenhuma transferência', async (upFull) => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], itensExtra: [ITEM_P1_B] });
    m.deps.temFullKit = vi.fn(async (_o: string, up: string) => up === upFull);
    const r = await processarSincronizacao(m.deps, JOB);
    expect(r.status).toBe(200);
    expect(m.rpcs.some((x) => x.nome === 'kit_criar_transferencia')).toBe(false);
    expect(m.notificar).toHaveBeenCalledWith(expect.anything(), 'O', 'estoque', expect.stringContaining('Mercado Envios Full'), { chave: 'kit_full:P1' });
  });
  it('ADR-0223 §5 (I2): SKU do job com dois UPs vivos fora do Full → transferência com o alvo de sempre', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], itensExtra: [ITEM_P1_B] });
    const r = await processarSincronizacao(m.deps, JOB);
    expect(r.status).toBe(200);
    expect(m.deps.temFullKit).toHaveBeenCalledWith('O', 'UP-P1B', ['MLB-P1B']);
    expect(m.rpcs.find((x) => x.nome === 'kit_criar_transferencia')?.args.p_alvos)
      .toEqual([{ codigo: 'P1', up_id: 'UP-P1', item_ids: ['MLB-P1', 'MLB-P1C'] }]);
  });

  it('ADR-0223 §5 (N5): leitura ilegível isola o kit — o alvo de outro kit segue para a RPC', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1', 'P2'], kits: KITS, itensExtra: [ITEM_Q] });
    m.deps.temFullKit = vi.fn(async (_o: string, up: string) => { if (up === 'UP-Q') throw new Error('ML 500'); return false; });
    const r = await processarSincronizacao(m.deps, JOB);
    expect(r.status).toBe(500);
    expect(m.rpcs.find((x) => x.nome === 'kit_criar_transferencia')?.args.p_alvos)
      .toEqual([{ codigo: 'P2', up_id: 'UP-P2', item_ids: ['MLB-P2'] }]);
    // Só o alvo do kit ilegível (P1) volta ao outbox; o de P2 virou transferência.
    expect(m.movs.find((x) => x.id === 'm2')?.push_enfileirado_em).toBeNull();
    expect(m.movs.find((x) => x.id === 'm9')?.push_enfileirado_em).toBe('m9-marcado');
  });

  it('transferência criada: o outbox não é tocado', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'] });
    await processarSincronizacao(m.deps, JOB);
    expect(m.movs.every((x) => x.push_enfileirado_em !== null)).toBe(true);
  });

  it('zero de participante não é anunciado nem marcado pelo push: fica para a saga (achado 5 da revisão final)', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], zerados: true });
    expect((await processarSincronizacao(m.deps, JOB)).status).toBe(200);
    expect(m.movs.find((x) => x.id === 'z1')!.alertado_em).toBeNull();
    expect(m.movs.find((x) => x.id === 'z2')!.alertado_em).not.toBeNull();
    const zerado = m.notificar.mock.calls.map((c) => String((c as unknown[])[3])).filter((t) => t.includes('Estoque zerado'));
    expect(zerado).toHaveLength(1);
    expect(zerado[0]).toContain('P2');
    expect(zerado[0]).not.toContain('P1');
  });

  it('confirmação da saga: marca e anuncia só os códigos confirmados (achado 5)', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], zerados: true });
    await alertarZeradosConfirmados(m.admin, m.notificar as never, 'O', ['P1']);
    expect(m.movs.find((x) => x.id === 'z1')!.alertado_em).not.toBeNull();
    expect(m.movs.find((x) => x.id === 'z2')!.alertado_em).toBeNull();
    expect(m.movs.find((x) => x.id === 'z3')!.alertado_em).toBeNull();
    expect(m.notificar).toHaveBeenCalledTimes(1);
    expect(String((m.notificar.mock.calls[0] as unknown[])[3])).toMatch(/Estoque zerado[\s\S]*P1/);
    // Reentrega: a marca deduplica.
    await alertarZeradosConfirmados(m.admin, m.notificar as never, 'O', ['P1']);
    expect(m.notificar).toHaveBeenCalledTimes(1);
  });

  it('confirmação de montagem que só zerou pelo próprio movimento não avisa (achado 5)', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], zerados: true });
    m.movs.find((x) => x.id === 'z1')!.alertado_em = 'antes';
    await alertarZeradosConfirmados(m.admin, m.notificar as never, 'O', ['P1']);
    expect(m.movs.find((x) => x.id === 'z3')!.alertado_em).toBeNull();
    expect(m.notificar).not.toHaveBeenCalled();
  });

  it('SKU comum no mesmo item do participante: saiu do push sem PUT, então não é marcado nem anunciado (rodada 2)', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], zerados: true, mesmoItem: true });
    expect((await processarSincronizacao(m.deps, JOB)).status).toBe(200);
    expect(pushes()).toEqual([]);
    expect(m.movs.find((x) => x.id === 'z1')!.alertado_em).toBeNull();
    expect(m.movs.find((x) => x.id === 'z2')!.alertado_em).toBeNull();
    const zerado = m.notificar.mock.calls.map((c) => String((c as unknown[])[3])).filter((x) => x.includes('Estoque zerado'));
    expect(zerado).toEqual([]);
  });

  it('UPs separados: P2 comum recebe o zero, P1 vai à saga; o aviso de P2 não diz "anúncio pausado" (rodada 2)', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], zerados: true, saldos: { P1: 0, P2: 0 } });
    expect((await processarSincronizacao(m.deps, JOB)).status).toBe(200);
    expect(pushes()).toEqual(['MLB-P2']);
    const zerado = m.notificar.mock.calls.map((c) => String((c as unknown[])[3])).filter((x) => x.includes('Estoque zerado'));
    expect(zerado).toHaveLength(1);
    expect(zerado[0]).toContain('P2');
    expect(zerado[0]).not.toContain('Anúncio pausado');
  });

  it('1.000 pendentes deliberados de P1 não escondem o zero elegível de P2 (rodada 2)', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], zerados: true, pendentesP1: 1000 });
    expect((await processarSincronizacao(m.deps, JOB)).status).toBe(200);
    expect(m.movs.find((x) => x.id === 'z2')!.alertado_em).not.toBeNull();
    expect(m.movs.filter((x) => x.codigo === 'P1' && x.alertado_em !== null && x.alertado_em !== undefined)).toEqual([]);
  });

  it('saga confirma P1 com P2 comum ainda falhando no push: avisa só o zerado, sem "anúncio pausado" (rodada 3)', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], zerados: true, saldos: { P1: 0, P2: 0 } });
    await alertarZeradosConfirmados(m.admin, m.notificar as never, 'O', ['P1']);
    const texto = String((m.notificar.mock.calls[0] as unknown[])[3]);
    expect(texto).toContain('Estoque zerado');
    expect(texto).toContain('P1');
    expect(texto).not.toContain('Anúncio pausado');
    expect(texto).not.toContain('segue no ar');
  });

  it('saga: só afirma "anúncio pausado" quando todo participante zerado do produto foi confirmado (rodada 2)', async () => {
    const parcial = montar({ modulos: ['kit_variacao'], componentes: ['P1', 'P2'], zerados: true, saldos: { P1: 0, P2: 0 } });
    await alertarZeradosConfirmados(parcial.admin, parcial.notificar as never, 'O', ['P1']);
    expect(String((parcial.notificar.mock.calls[0] as unknown[])[3])).not.toContain('Anúncio pausado');
    const todos = montar({ modulos: ['kit_variacao'], componentes: ['P1', 'P2'], zerados: true, saldos: { P1: 0, P2: 0 } });
    await alertarZeradosConfirmados(todos.admin, todos.notificar as never, 'O', ['P1', 'P2']);
    expect(String((todos.notificar.mock.calls[0] as unknown[])[3])).toContain('Anúncio pausado');
  });

  it('SKU comum zerado em org sem o módulo: alerta como hoje', async () => {
    const m = montar({ modulos: [], componentes: ['P1'], zerados: true });
    expect((await processarSincronizacao(m.deps, JOB)).status).toBe(200);
    expect(m.movs.filter((x) => x.alertado_em === null).map((x) => x.id)).toEqual([]);
    expect(m.consultas).not.toContain('kit_skus_participantes');
  });

  it('criarTransferencia que lança também devolve a intenção ao outbox e relança', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'] });
    const admin = m.deps.admin as unknown as { rpc: (n: string, a: Record<string, unknown>) => Promise<unknown> };
    const rpcOriginal = admin.rpc;
    m.deps.admin = {
      ...(m.deps.admin as object),
      rpc: async (n: string, a: Record<string, unknown>) =>
        (n === 'kit_skus_participantes' ? rpcOriginal(n, a) : { data: null, error: { message: 'timeout' } }),
    } as never;
    await expect(processarSincronizacao(m.deps, JOB)).rejects.toThrow(/timeout/);
    expect(m.movs.find((x) => x.id === 'm2')!.push_enfileirado_em).toBeNull();
  });

  it.each(['familias', 'kit_skus_participantes'])('falha ao ler %s lança antes de qualquer push', async (t) => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], falhar: t });
    await expect(processarSincronizacao(m.deps, JOB)).rejects.toThrow();
    expect(pushes()).toEqual([]);
  });

  it('job da reconciliação (sem_transferencia_kit) só tira o participante, sem criar transferência', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'] });
    const r = await processarSincronizacao(m.deps, { ...JOB, sem_transferencia_kit: true });
    expect(r.status).toBe(200);
    expect(pushes()).toEqual(['MLB-P2']);
    expect(m.rpcs).toEqual([]);
  });

  it('participante sem UP: sem push, sem transferência, com alerta', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: ['P1'], semUp: true });
    await processarSincronizacao(m.deps, JOB);
    expect(pushes()).not.toContain('MLB-P1');
    expect(m.rpcs).toEqual([]);
    expect(m.notificar).toHaveBeenCalledWith(expect.anything(), 'O', 'estoque', expect.stringContaining('P1'));
  });

  it('alvos_invalidos: alerta em vez de sucesso silencioso', async () => {
    const m = montar({
      modulos: ['kit_variacao'], componentes: ['P1'],
      rpc: { kit_criar_transferencia: { ok: false, motivo: 'alvos_invalidos' } },
    });
    await processarSincronizacao(m.deps, JOB);
    expect(m.notificar).toHaveBeenCalledWith(expect.anything(), 'O', 'estoque', expect.stringContaining('P1'));
  });

  it('org sem o módulo: empurra tudo como hoje e não lê tabela de kit', async () => {
    const m = montar({ modulos: [], componentes: ['P1'] });
    const r = await processarSincronizacao(m.deps, JOB);
    expect(r.status).toBe(200);
    expect(pushes()).toEqual(['MLB-P1', 'MLB-P2']);
    // As consultas de antes da Task 5 mais a reserva do Full (ADR-0236); nenhuma de kit nem a do módulo.
    expect(m.consultas).toEqual([
      'familias', 'familias', 'variacoes', 'envios_full_push', 'envios_full_itens', 'familias', 'anuncios_externos', 'anuncios_externos_itens',
      'estoque_movimentos',
    ]);
    expect(m.rpcs).toEqual([]);
  });

  it('SKU comum em org com o módulo segue igual', async () => {
    const m = montar({ modulos: ['kit_variacao'], componentes: [] });
    const r = await processarSincronizacao(m.deps, JOB);
    expect(r.status).toBe(200);
    expect(pushes()).toEqual(['MLB-P1', 'MLB-P2']);
    expect(m.rpcs).toEqual([]);
  });
});
