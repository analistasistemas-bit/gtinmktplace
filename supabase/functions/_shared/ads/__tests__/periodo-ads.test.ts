import { describe, expect, it } from 'vitest';
import { diaBRT as diaBRTFront } from '../../../../../src/lib/calendario-brt';
import { atribuicaoFinal, diaBRT, diaCoberto, diasEntre, fimDiasAds, janelaAgente, ultimoDiaColetado } from '../periodo-ads.ts';

const agora = new Date('2026-11-30T12:30:00Z'); // 30/11 09h30 BRT
const ok = (desde: string, ate: string) => ({ estado: 'ok', desde, ate });

describe('janelaAgente', () => {
  const u = '2026-11-29T14:17:00Z';
  it('mes, 7d e 30d terminam em fimDiasAds (28/11, coleta de 29/11 ainda não feita hoje)', () => {
    expect(janelaAgente('mes', agora, u)).toEqual(ok('2026-11-01', '2026-11-28'));
    expect(janelaAgente('7d', agora, u)).toEqual(ok('2026-11-22', '2026-11-28'));
    expect(janelaAgente('30d', agora, u)).toEqual(ok('2026-10-30', '2026-11-28'));
  });
  it('coleta parada (27/11): fim = ontem 29/11', () => {
    expect(janelaAgente('7d', agora, '2026-11-27T14:17:00Z')).toEqual(ok('2026-11-23', '2026-11-29'));
  });
  it('1º do mês com fim no mês anterior: mes aguarda', () => {
    expect(janelaAgente('mes', new Date('2026-12-01T12:00:00Z'), '2026-11-30T14:17:00Z')).toEqual({ estado: 'aguardando_mes' });
  });
  it('período desconhecido', () => {
    expect(janelaAgente('ano', agora, u)).toEqual({ estado: 'periodo_invalido' });
  });
});

describe('regra movida', () => {
  it('diaBRT igual ao do front, inclusive na virada', () => {
    for (const iso of ['2026-11-30T02:59:59Z', '2026-11-30T03:00:00Z', '2026-12-31T23:59:59Z', '2026-01-01T00:00:00Z']) {
      expect(diaBRT(Date.parse(iso))).toBe(diaBRTFront(Date.parse(iso)));
    }
  });
  it('funções básicas', () => {
    expect(diasEntre('2026-11-29', '2026-12-01')).toEqual(['2026-11-29', '2026-11-30', '2026-12-01']);
    expect(atribuicaoFinal('2026-11-01', '2026-11-16T12:00:00Z')).toBe(true);
    expect(atribuicaoFinal('2026-11-01', '2026-11-15T12:00:00Z')).toBe(false);
    expect(ultimoDiaColetado(null)).toBeNull();
    expect(fimDiasAds(agora, null)).toBe('2026-11-29');
    expect(diaCoberto('2026-11-10', { cobertura_desde: '2026-11-01', ultimo_ok_em: '2026-11-12T14:00:00Z' })).toBe(true);
    expect(diaCoberto('2026-11-12', { cobertura_desde: '2026-11-01', ultimo_ok_em: '2026-11-12T14:00:00Z' })).toBe(false);
  });
});
