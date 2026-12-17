import { describe, expect, it, vi } from 'vitest';
import { varrerFamiliasPresas, MENSAGEM_PRESA } from '../varrer';
import type { EstadoFila } from '../decidir';

const AGORA = Date.parse('2026-12-16T18:00:00Z');
const antiga = new Date(AGORA - 60 * 60_000).toISOString();

type Linha = Record<string, unknown>;

/** Banco falso: `familias` é a fonte; o UPDATE só casa se TODOS os filtros eq baterem na linha atual. */
function fakeAdmin(opts: { familias?: Linha[]; profiles?: Linha[]; adiadas?: string[]; erroCandidatas?: boolean; falharUpdate?: string; lotes?: Linha[] } = {}) {
  const familias = opts.familias ?? [
    { id: 'f1', user_id: 'u1', org_id: 'o1', lote_id: 'l1', codigo_pai: '001', status: 'publicando', publicando_desde: antiga },
    { id: 'f2', user_id: 'u2', org_id: 'o2', lote_id: 'l2', codigo_pai: '002', status: 'publicando', publicando_desde: antiga },
  ];
  const profiles = opts.profiles ?? [{ id: 'u1', org_id: 'o1' }, { id: 'u2', org_id: 'o2' }];
  const updates: Array<{ payload: Linha; filtros: Linha }> = [];
  const from = (table: string) => {
    const rec = { op: 'select', payload: {} as Linha, filtros: {} as Linha, lt: null as null | [string, string] };
    const api: Record<string, unknown> = {
      select: () => api, limit: () => api, order: () => api, range: () => api,
      lt: (c: string, v: string) => { rec.lt = [c, v]; return api; },
      eq: (c: string, v: unknown) => { rec.filtros[c] = v; return api; },
      in: (c: string, v: unknown) => { rec.filtros[c] = v; return api; },
      update: (p: Linha) => { rec.op = 'update'; rec.payload = p; return api; },
      then: (resolve: (v: unknown) => unknown) => {
        const ok = (data: unknown) => Promise.resolve({ data, error: null }).then(resolve);
        const casa = (l: Linha) => Object.entries(rec.filtros).every(([c, v]) => (Array.isArray(v) ? v.includes(l[c]) : l[c] === v));
        if (table === 'familias' && rec.op === 'update') {
          updates.push({ payload: rec.payload, filtros: { ...rec.filtros } });
          if (rec.filtros.id === opts.falharUpdate) return Promise.resolve({ data: null, error: { message: 'timeout' } }).then(resolve);
          const alvo = familias.filter(casa);
          alvo.forEach((l) => Object.assign(l, rec.payload));
          return ok(alvo.map((l) => ({ id: l.id })));
        }
        if (table === 'familias') {
          if (opts.erroCandidatas && rec.lt) return Promise.resolve({ data: null, error: { message: 'timeout' } }).then(resolve);
          return ok(familias.filter(casa).filter((l) => !rec.lt || (l[rec.lt[0]] as string) < rec.lt[1]).map((l) => ({ ...l })));
        }
        if (table === 'profiles') return ok(profiles.filter(casa));
        if (table === 'lotes') return ok((opts.lotes ?? []).filter(casa).filter((l) => !rec.lt || (l[rec.lt[0]] as string) < rec.lt[1]));
        if (table === 'ml_escritas_adiadas') return ok((opts.adiadas ?? []).map((familia_id) => ({ familia_id })));
        return ok([]);
      },
    };
    return api;
  };
  return { admin: { from } as never, updates, familias };
}

const parada: EstadoFila = { lag: 0, pausada: false, ultimoEventoMs: null };
const deps = (admin: never, lerFila: (u: string) => Promise<EstadoFila | null> = async () => parada) => ({
  admin, lerFila, finalizarLote: vi.fn(async () => {}), notificar: vi.fn(async () => 1), agora: AGORA,
});

describe('varrerFamiliasPresas (ADR-0226)', () => {
  it('marca só a família da org com filas paradas, com guarda de status e publicando_desde; fecha o lote e avisa', async () => {
    const { admin, updates } = fakeAdmin();
    const d = deps(admin, async (u) => (u === 'u1' ? parada : { ...parada, lag: 2 }));
    const r = await varrerFamiliasPresas(d);

    expect(r).toEqual({ candidatas: 2, marcadas: 1 });
    expect(updates).toEqual([{
      payload: { status: 'erro', erro_mensagem: MENSAGEM_PRESA },
      filtros: { id: 'f1', status: 'publicando', publicando_desde: antiga },
    }]);
    expect(d.finalizarLote).toHaveBeenCalledWith('l1');
    expect(d.notificar).toHaveBeenCalledTimes(1);
    expect(d.notificar.mock.calls[0][0]).toBe('o1');
  });

  it('kit encadeado: fila ocupada de OUTRO dono da mesma org segura a marcação', async () => {
    const { admin, updates } = fakeAdmin({
      familias: [
        { id: 'k1', user_id: 'u1', org_id: 'o1', lote_id: 'l1', codigo_pai: 'K1', status: 'publicando', publicando_desde: antiga },
        { id: 'b1', user_id: 'u9', org_id: 'o1', lote_id: 'l0', codigo_pai: 'B1', status: 'publicado', publicando_desde: null },
      ],
      profiles: [{ id: 'u1', org_id: 'o1' }],
    });
    const lidas: string[] = [];
    await varrerFamiliasPresas(deps(admin, async (u) => { lidas.push(u); return u === 'u9' ? { ...parada, lag: 1 } : parada; }));
    expect(lidas.sort()).toEqual(['u1', 'u9']);
    expect(updates).toEqual([]);
  });

  it('Reenviar entre a leitura e a gravação (publicando_desde renovado) não é derrubado', async () => {
    const { admin, familias } = fakeAdmin();
    const r = await varrerFamiliasPresas(deps(admin, async () => {
      familias[0].publicando_desde = new Date(AGORA).toISOString(); // trigger renovou: tentativa nova
      return parada;
    }));
    expect(familias[0].status).toBe('publicando');
    expect(r.marcadas).toBe(1); // só f2
  });

  it('fila que falha na leitura não marca nada', async () => {
    const { admin, updates } = fakeAdmin();
    const r = await varrerFamiliasPresas(deps(admin, async () => { throw new Error('qstash fora'); }));
    expect(r.marcadas).toBe(0);
    expect(updates).toEqual([]);
  });

  it('escrita adiada não é marcada', async () => {
    const { admin, updates } = fakeAdmin({ adiadas: ['f1', 'f2'] });
    await varrerFamiliasPresas(deps(admin));
    expect(updates).toEqual([]);
  });

  it('erro ao ler candidatas lança (QStash repete), sem marcar', async () => {
    const { admin, updates } = fakeAdmin({ erroCandidatas: true });
    await expect(varrerFamiliasPresas(deps(admin))).rejects.toThrow('ler candidatas');
    expect(updates).toEqual([]);
  });

  it('falha ao marcar uma família: as outras fecham o lote e avisam, e a rodada lança no fim', async () => {
    const { admin, familias } = fakeAdmin({ falharUpdate: 'f1' });
    const d = deps(admin);
    await expect(varrerFamiliasPresas(d)).rejects.toThrow('marcar presas falhou');
    expect(familias[1].status).toBe('erro');
    expect(d.finalizarLote).toHaveBeenCalledWith('l2');
    expect(d.notificar).toHaveBeenCalledWith('o2', expect.stringContaining('pode ter recebido'));
  });

  it('mais de 100 candidatas: todas avaliadas, com .in() em blocos de até 100 ids', async () => {
    const familias = Array.from({ length: 150 }, (_, i) => ({
      id: `f${String(i).padStart(3, '0')}`, user_id: i < 120 ? 'u1' : 'u2', org_id: i < 120 ? 'o1' : 'o2', lote_id: 'l1', codigo_pai: `${i}`,
      status: 'publicando', publicando_desde: antiga,
    }));
    const { admin } = fakeAdmin({ familias, profiles: [{ id: 'u1', org_id: 'o1' }, { id: 'u2', org_id: 'o2' }] });
    const tamanhosIn: number[] = [];
    const espiao = { from: (t: string) => {
      const api = (admin as unknown as { from: (t: string) => Record<string, (...a: unknown[]) => unknown> }).from(t);
      const inOriginal = api.in;
      api.in = (c: unknown, v: unknown) => { if (t !== 'familias') tamanhosIn.push((v as unknown[]).length); return inOriginal(c, v); };
      return api;
    } } as never;
    // o1 (120 primeiras) com fila ocupada; a o2 precisa ser marcada mesmo assim.
    const r = await varrerFamiliasPresas(deps(espiao, async (u) => (u === 'u1' ? { ...parada, lag: 1 } : parada)));
    expect(r).toEqual({ candidatas: 150, marcadas: 30 }); // as 120 da o1 (fila ocupada) não travam as 30 da o2
    expect(Math.max(...tamanhosIn)).toBeLessThanOrEqual(100);
  });

  it('falha no aviso não derruba a rodada', async () => {
    const { admin } = fakeAdmin();
    const d = { ...deps(admin), notificar: async () => { throw new Error('telegram fora'); } };
    expect((await varrerFamiliasPresas(d)).marcadas).toBe(2);
  });

  // Rodada 4 (17/12): o worker que passa do corte de 130 s responde sem finalizar o lote; se era a última família, o lote
  // ficava 'publicando' para sempre. A varredura reavalia o lote parado (talvezFinalizarLote não mexe se ainda há
  // família publicando).
  it('lote "publicando" parado há mais de 10 min é reavaliado, mesmo sem família presa; lote recente não', async () => {
    const { admin } = fakeAdmin({
      familias: [],
      lotes: [
        { id: 'lp', status: 'publicando', atualizado_em: new Date(AGORA - 15 * 60_000).toISOString() },
        { id: 'lr', status: 'publicando', atualizado_em: new Date(AGORA - 2 * 60_000).toISOString() },
        { id: 'lc', status: 'concluido', atualizado_em: antiga },
      ],
    });
    const d = deps(admin);
    await varrerFamiliasPresas(d);
    expect(d.finalizarLote.mock.calls.map((c) => c[0])).toEqual(['lp']);
  });
});
