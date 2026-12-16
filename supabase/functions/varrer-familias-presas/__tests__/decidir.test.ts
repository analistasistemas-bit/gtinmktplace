import { describe, expect, it } from 'vitest';
import { familiasPresas, type EstadoFila } from '../decidir';

const AGORA = Date.parse('2026-12-16T18:00:00Z');
const min = (n: number) => new Date(AGORA - n * 60_000).toISOString();
const fam = (over: Record<string, unknown> = {}) => ({ id: 'f1', org_id: 'o1', publicando_desde: min(45), ...over });
const filaParada: EstadoFila = { lag: 0, pausada: false, ultimoEventoMs: AGORA - 20 * 60_000 };
const base = {
  agora: AGORA, adiadas: new Set<string>(), emComposicao: new Set<string>(),
  filas: new Map<string, EstadoFila | null>([['o1', filaParada]]),
};

describe('familiasPresas (ADR-0226)', () => {
  it('publicando há 45 min, fila vazia e parada há 20 min → presa', () => {
    expect(familiasPresas([fam()], base)).toEqual(['f1']);
  });

  it('publicando há menos de 30 min → não', () => {
    expect(familiasPresas([fam({ publicando_desde: min(29) })], base)).toEqual([]);
  });

  it('sem publicando_desde → não', () => {
    expect(familiasPresas([fam({ publicando_desde: null })], base)).toEqual([]);
  });

  it('fila com mensagem esperando (lag > 0) → não', () => {
    const filas = new Map([['o1', { ...filaParada, lag: 3 }]]);
    expect(familiasPresas([fam()], { ...base, filas })).toEqual([]);
  });

  it('fila com evento há menos de 15 min (retry em andamento) → não', () => {
    const filas = new Map([['o1', { ...filaParada, ultimoEventoMs: AGORA - 14 * 60_000 }]]);
    expect(familiasPresas([fam()], { ...base, filas })).toEqual([]);
  });

  it('fila sem nenhum evento registrado conta como parada → presa', () => {
    const filas = new Map([['o1', { ...filaParada, ultimoEventoMs: null }]]);
    expect(familiasPresas([fam()], { ...base, filas })).toEqual(['f1']);
  });

  it('fila pausada → não', () => {
    const filas = new Map([['o1', { ...filaParada, pausada: true }]]);
    expect(familiasPresas([fam()], { ...base, filas })).toEqual([]);
  });

  it('fila ilegível (null) ou ausente → não (fail-closed)', () => {
    expect(familiasPresas([fam()], { ...base, filas: new Map([['o1', null]]) })).toEqual([]);
    expect(familiasPresas([fam()], { ...base, filas: new Map() })).toEqual([]);
  });

  it('escrita adiada (ADR-0201) ou reconciliação UP em andamento → não', () => {
    expect(familiasPresas([fam()], { ...base, adiadas: new Set(['f1']) })).toEqual([]);
    expect(familiasPresas([fam()], { ...base, emComposicao: new Set(['f1']) })).toEqual([]);
  });

  it('avalia cada família pelas filas da sua org', () => {
    const filas = new Map<string, EstadoFila | null>([['o1', filaParada], ['o2', { ...filaParada, lag: 1 }]]);
    expect(familiasPresas([fam(), fam({ id: 'f2', org_id: 'o2' })], { ...base, filas })).toEqual(['f1']);
  });
});
