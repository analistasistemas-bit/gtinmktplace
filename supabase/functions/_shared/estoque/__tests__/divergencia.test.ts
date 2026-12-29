import { describe, expect, it } from 'vitest';
import {
  compararAnuncio, decidir, rodadaDe, JANELA_CONFIRMACAO_MS, type AnuncioConferivel, type Caso,
} from '../divergencia';
import type { EstoqueItem } from '../../ml/ler-estoque-itens';

const lido = (p: Partial<EstoqueItem> = {}): EstoqueItem => ({
  total: 0, porVariacao: {}, full: false, status: 'ativo', ...p,
});
const anuncio = (...skus: [string, string | null, number | null][]): AnuncioConferivel => ({
  itemId: 'MLB1', codigoPai: 'PAI', skus: skus.map(([codigo, variacaoId, saldo]) => ({ codigo, variacaoId, saldo })),
});
const linha = (codigo: string, saldoLocal: number, saldoMl: number, igual: boolean) =>
  ({ itemId: 'MLB1', codigoPai: 'PAI', codigo, saldoLocal, saldoMl, igual });
const comparado = (...skus: ReturnType<typeof linha>[]) => ({ tipo: 'comparado', skus });

describe('compararAnuncio (ADR-0234)', () => {
  it('item plano com 1 SKU usa o total, com vínculo nulo ou sentinela', () => {
    for (const id of [null, 'MLB1']) {
      expect(compararAnuncio(anuncio(['A', id, 99]), lido({ total: 0 })))
        .toEqual(comparado(linha('A', 99, 0, false)));
    }
  });

  it('item plano com 2 SKUs ou nenhum é inconclusivo', () => {
    expect(compararAnuncio(anuncio(['A', null, 1], ['B', null, 2]), lido({ total: 3 }))).toEqual({ tipo: 'inconclusivo' });
    expect(compararAnuncio(anuncio(), lido())).toEqual({ tipo: 'inconclusivo' });
  });

  it('id de variação real em item que hoje não tem variações é vínculo perdido', () => {
    expect(compararAnuncio(anuncio(['A', '11', 9]), lido({ total: 0 }))).toEqual({ tipo: 'inconclusivo' });
  });

  it('troca entre cores com a mesma soma são duas diferenças', () => {
    expect(compararAnuncio(anuncio(['A', '11', 10], ['B', '12', 10]), lido({ total: 20, porVariacao: { 11: 0, 12: 20 } })))
      .toEqual(comparado(linha('A', 10, 0, false), linha('B', 10, 20, false)));
  });

  it('variação ausente no ML, sem vínculo ou sentinela não entra em skus', () => {
    const a = anuncio(['A', '11', 5], ['B', '99', 5], ['C', null, 5], ['D', 'MLB1', 5]);
    expect(compararAnuncio(a, lido({ total: 5, porVariacao: { 11: 5 } }))).toEqual(comparado(linha('A', 5, 5, true)));
    expect(compararAnuncio(anuncio(['B', '99', 5]), lido({ porVariacao: { 11: 5 } }))).toEqual(comparado());
  });

  it('compara com o saldo capado pelo teto do anúncio e devolve o saldo real', () => {
    const a = anuncio(['A', '11', 60000], ['B', '12', 60000]);
    expect(compararAnuncio(a, lido({ porVariacao: { 11: 49999, 12: 49999 } })))
      .toEqual(comparado(linha('A', 60000, 49999, true), linha('B', 60000, 49999, true)));
  });

  it('SKU ausente no ML fica fora do teto', () => {
    const a = anuncio(['A', '11', 60000], ['B', '99', 60000]);
    expect(compararAnuncio(a, lido({ porVariacao: { 11: 60000 } }))).toEqual(comparado(linha('A', 60000, 60000, true)));
  });

  it('dois SKUs na mesma variação são vínculo ambíguo: ficam fora da comparação e do teto', () => {
    const a = anuncio(['A', '11', 60000], ['B', '11', 5], ['C', '12', 60000]);
    expect(compararAnuncio(a, lido({ porVariacao: { 11: 5, 12: 60000 } })))
      .toEqual(comparado(linha('C', 60000, 60000, true)));
  });

  it('variação viva sem SKU casado que pode estourar o teto do envio é inconclusiva', () => {
    const ml = lido({ porVariacao: { 11: 49999, 12: 49999 } });
    // ausente, ambígua e sem saldo local: o push capa sobre todas as variações vivas.
    for (const a of [
      anuncio(['A', '11', 60000]),
      anuncio(['A', '11', 60000], ['B', '12', 1], ['C', '12', 1]),
      anuncio(['A', '11', 60000], ['B', '12', null]),
    ]) expect(compararAnuncio(a, ml)).toEqual({ tipo: 'inconclusivo' });
    expect(compararAnuncio(anuncio(['A', '11', 50000]), ml)).toEqual(comparado(linha('A', 50000, 49999, false)));
  });

  it('full, moderado, encerrado e inativo ficam fora', () => {
    for (const p of [{ full: true }, { status: 'moderado' }, { status: 'encerrado' }, { status: 'inativo' }] as Partial<EstoqueItem>[]) {
      expect(compararAnuncio(anuncio(['A', null, 1]), lido(p))).toEqual({ tipo: 'fora' });
    }
  });

  it('pausado com 0 é comparado', () => {
    expect(compararAnuncio(anuncio(['A', null, 99]), lido({ status: 'pausado' })))
      .toEqual(comparado(linha('A', 99, 0, false)));
  });

  it('leitura com erro, ausente ou indisponível é inconclusiva', () => {
    for (const l of ['erro', undefined, lido({ status: 'indisponivel' })] as const) {
      expect(compararAnuncio(anuncio(['A', null, 1]), l)).toEqual({ tipo: 'inconclusivo' });
    }
  });
});

const R0 = '2026-01-10T05:00:00.000Z';
const emHoras = (h: number) => new Date(Date.parse(R0) + h * 3_600_000).toISOString();
const caso = (p: Partial<Caso> = {}): Caso => ({
  id: '1', itemId: 'MLB1', codigo: 'A', primeiraRodada: R0, ultimaRodada: R0, avisadaEm: null, ...p,
});

describe('decidir (ADR-0234)', () => {
  it('sem caso: abre na diferença, nada na igualdade', () => {
    expect(decidir(null, false, R0)).toBe('abrir');
    expect(decidir(null, true, R0)).toBe('nada');
  });

  it('mesma rodada não confirma, mesmo no formato do Postgres', () => {
    expect(decidir(caso(), false, R0)).toBe('manter');
    expect(decidir(caso({ primeiraRodada: '2026-01-10T05:00:00+00:00', ultimaRodada: '2026-01-10T05:00:00+00:00' }), false, R0))
      .toBe('manter');
  });

  it('avisa na rodada seguinte, até 13 h', () => {
    expect(JANELA_CONFIRMACAO_MS).toBe(13 * 3_600_000);
    for (const h of [6, 12, 13]) expect(decidir(caso(), false, emHoras(h))).toBe('avisar');
    expect(decidir(caso(), false, emHoras(18))).toBe('recomecar');
  });

  it('já avisado mantém, mesmo depois da janela', () => {
    for (const h of [6, 18]) expect(decidir(caso({ avisadaEm: R0 }), false, emHoras(h))).toBe('manter');
  });

  it('igual com caso fecha', () => {
    expect(decidir(caso(), true, emHoras(6))).toBe('fechar');
    expect(decidir(caso({ avisadaEm: R0 }), true, emHoras(18))).toBe('fechar');
  });

  it('retentativa após falha no envio avisa na mesma rodada', () => {
    expect(decidir(caso({ ultimaRodada: emHoras(6) }), false, emHoras(6))).toBe('avisar');
  });

  it('mensagem atrasada não avisa nem fecha', () => {
    const atual = caso({ ultimaRodada: emHoras(6) });
    expect(decidir(atual, false, R0)).toBe('manter');
    expect(decidir(atual, true, R0)).toBe('manter');
  });
});

describe('rodadaDe', () => {
  it.each([
    ['2026-01-10T11:44:59.000Z', '2026-01-10T11:15:00.000Z'],
    ['2026-01-10T11:45:01.000Z', '2026-01-10T11:15:00.000Z'],
    ['2026-01-10T12:00:00.000Z', '2026-01-10T11:15:00.000Z'],
    ['2026-01-10T17:14:59.000Z', '2026-01-10T11:15:00.000Z'],
    ['2026-01-10T17:15:00.000Z', '2026-01-10T17:15:00.000Z'],
    ['2026-01-10T23:45:00.000Z', '2026-01-10T23:15:00.000Z'],
    ['2026-01-10T05:14:00.000Z', '2026-01-09T23:15:00.000Z'],
    ['2026-01-10T05:15:00.000Z', '2026-01-10T05:15:00.000Z'],
  ])('%s pertence ao disparo %s', (agora, slot) => {
    const d = new Date(agora);
    expect(rodadaDe(d)).toBe(slot);
    expect(d.toISOString()).toBe(agora);
  });
});
