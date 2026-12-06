import { describe, it, expect } from 'vitest';
import { rotuloVariacao, ordenarVariacoesGrade } from '@/lib/rotulo-variacao';

describe('rotuloVariacao', () => {
  it('sem tamanho = cor ?? nome (INV-1, igual ao de hoje)', () => {
    expect(rotuloVariacao({ cor: 'Preto', nome: 'Preto X' })).toBe('Preto');
    expect(rotuloVariacao({ cor: null, nome: 'Fita' })).toBe('Fita');
    expect(rotuloVariacao({ cor: null, nome: null })).toBeNull();
    expect(rotuloVariacao({ cor: 'Preto', nome: null, tamanho: null })).toBe('Preto');
    expect(rotuloVariacao({ cor: 'Preto', nome: null, tamanho: '  ' })).toBe('Preto');
  });
  it('com tamanho = "cor · tamanho"', () => {
    expect(rotuloVariacao({ cor: 'Preto', nome: 'Preto', tamanho: 'M' })).toBe('Preto · M');
    expect(rotuloVariacao({ cor: null, nome: null, tamanho: '42' })).toBe('42');
  });
});

describe('ordenarVariacoesGrade', () => {
  it('ordena por cor e, dentro da cor, na ordem canônica do tamanho', () => {
    const vs = [
      { codigo: '3', cor: 'Preto', nome: 'Preto', tamanho: 'G' },
      { codigo: '1', cor: 'Azul', nome: 'Azul', tamanho: 'P' },
      { codigo: '2', cor: 'Preto', nome: 'Preto', tamanho: 'P' },
      { codigo: '4', cor: 'Preto', nome: 'Preto', tamanho: 'M' },
    ];
    expect(ordenarVariacoesGrade(vs).map((v) => v.codigo)).toEqual(['1', '2', '4', '3']);
  });
  it('ADR-0220: faixas de meia na ordem da grade (2 a 4 antes de 10 a 12; 34-38 antes de 44-46)', () => {
    const idade = [{ cor: 'A', nome: 'A', tamanho: '10 a 12 anos' }, { cor: 'A', nome: 'A', tamanho: '2 a 4 anos' }];
    expect(ordenarVariacoesGrade(idade).map((v) => v.tamanho)).toEqual(['2 a 4 anos', '10 a 12 anos']);
    const adulto = [{ cor: 'A', nome: 'A', tamanho: '44-46' }, { cor: 'A', nome: 'A', tamanho: '34-38' }];
    expect(ordenarVariacoesGrade(adulto).map((v) => v.tamanho)).toEqual(['34-38', '44-46']);
  });
  it('sem tamanho em nenhuma variação devolve a lista na MESMA ordem (INV-1)', () => {
    const vs = [{ cor: 'Z', nome: 'Z' }, { cor: 'A', nome: 'A' }];
    expect(ordenarVariacoesGrade(vs)).toEqual(vs);
  });
  it('numeração de calçado em ordem numérica canônica', () => {
    const vs = [{ cor: 'Preto', nome: null, tamanho: '40' }, { cor: 'Preto', nome: null, tamanho: '38' }];
    expect(ordenarVariacoesGrade(vs).map((v) => v.tamanho)).toEqual(['38', '40']);
  });
  it('calçado: 33 antes de 34 e pares depois dos isolados', () => {
    const vs = ['34', '33', '33/34'].map((tamanho) => ({ cor: 'Preto', nome: null, tamanho }));
    expect(ordenarVariacoesGrade(vs).map((v) => v.tamanho)).toEqual(['33', '34', '33/34']);
  });
  it('calça em ordem numérica', () => {
    const vs = ['48', '34', '40'].map((tamanho) => ({ cor: 'Preto', nome: null, tamanho }));
    expect(ordenarVariacoesGrade(vs).map((v) => v.tamanho)).toEqual(['34', '40', '48']);
  });
  it('infantil em ordem numérica (10 depois de 2)', () => {
    const vs = ['10', '2'].map((tamanho) => ({ cor: 'Preto', nome: null, tamanho }));
    expect(ordenarVariacoesGrade(vs).map((v) => v.tamanho)).toEqual(['2', '10']);
  });
});
