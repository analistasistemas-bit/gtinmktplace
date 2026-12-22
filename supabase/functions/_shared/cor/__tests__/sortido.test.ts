import { describe, expect, it } from 'vitest';
import { extrairCorDeVariacao } from '../extrair';
import { descricaoDizCoresSortidas, nomeDizSortido, soSortido } from '../sortido';

describe('Sortido no nome da variação (ADR-0004, adendo 2026-12-21)', () => {
  it('caso real: lantejoula "COR SORTIDO" não cai no Vision', () => {
    expect(extrairCorDeVariacao('KIT LANT 6MM 3G COR SORTIDO C/12UND', 'KIT LANT 6MM 3G CORES C/12UND')).toBe('Sortido');
  });
  it('vence a cor do pai, mas perde para cor real na própria variação', () => {
    expect(extrairCorDeVariacao('BOTAO SORTIDO', 'BOTAO BRANCO')).toBe('Sortido');
    expect(extrairCorDeVariacao('KIT SORTIDO PRETO', null)).toBe('Preto');
  });
  it('"sortido" só no pai não pinta as variações', () => {
    expect(extrairCorDeVariacao('BOTAO 455', 'BOTAO SORTIDO')).toBeNull();
  });
  it.each(['AGULHA TAMANHOS SORTIDOS', 'AGULHA TAM. SORTIDO', 'ADESIVO ESTAMPAS SORTIDAS', 'CONSORTIDO', 'AGULHA TAMANHOS DIVERSOS SORTIDOS', 'ADESIVO ESTAMPADO SORTIDO', 'KIT TIPOS SORTIDOS'])(
    'não é cor: %s', (n) => expect(nomeDizSortido(n)).toBe(false));
});

it('"cor sortida" explícita vale mesmo com outro eixo no nome', () => {
  expect(nomeDizSortido('LUVA TAMANHO UNICO COR SORTIDA')).toBe(true);
  expect(nomeDizSortido('LUVA TAMANHO UNICO SORTIDO')).toBe(true);
  expect(nomeDizSortido('CAMISETA TAMANHO M SORTIDO')).toBe(true);
});

describe('descricaoDizCoresSortidas', () => {
  it.each(['12 UNIDADES EM CORES SORTIDAS E VIBRANTES', 'cores variadas e sortidas', 'COR SORTIDA'])(
    'libera: %s', (d) => expect(descricaoDizCoresSortidas(d)).toBe(true));
  it.each(['CONTÉM TAMANHOS SORTIDOS DE STRASS', 'LÁPIS ESTAMPADO COLORIDO SORTIDO', 'várias cores. Tamanhos sortidos', 'COR DOURADA TAMANHOS SORTIDOS', '', null])(
    'não libera: %s', (d) => expect(descricaoDizCoresSortidas(d)).toBe(false));
});

it('soSortido exige que todas as cores sejam Sortido', () => {
  expect(soSortido(['Sortido'])).toBe(true);
  expect(soSortido(['Sortido 455'])).toBe(true);
  expect(soSortido(['Ouro 150', 'Sortido'])).toBe(false);
  expect(soSortido([])).toBe(false);
});
