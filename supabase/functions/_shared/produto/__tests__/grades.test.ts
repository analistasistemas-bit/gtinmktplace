import { describe, expect, it } from 'vitest';
import {
  gradeDaFamilia,
  generosDaGrade,
  tamanhosDaGrade,
  tipoDaGradeTamanho,
  GRADES_DO_TIPO,
  numeracaoPublicavel,
  tamanhosValidosParaTipos,
  GRADES_VALIDAS,
  GRADES_MEIA,
} from '../tipos-produto-valores.ts';
import { tabelaQuadril } from '../../ml/medidas-valores.ts';

describe('tamanhosDaGrade', () => {
  it('calca, infantil e letras', () => {
    expect(tamanhosDaGrade('calca')).toEqual(['34', '36', '38', '40', '42', '44', '46', '48']);
    expect(tamanhosDaGrade('infantil')).toEqual(['2', '4', '6', '8', '10', '12', '14', '16']);
    expect(tamanhosDaGrade('letras')).toEqual(['P', 'M', 'G', 'GG', 'GGG']);
  });
  it('tipo da grade', () => {
    expect(tipoDaGradeTamanho('calca')).toBe('roupa');
    expect(tipoDaGradeTamanho('calcado')).toBe('calcado');
  });
});

describe('gradeDaFamilia', () => {
  it('gravada valida vence; legado infere; invalida cai na inferencia', () => {
    expect(gradeDaFamilia('calca', ['34', '36'])).toBe('calca');
    expect(gradeDaFamilia(null, ['34', '36'])).toBe('calcado');
    expect(gradeDaFamilia(null, ['P', 'M'])).toBe('letras');
    expect(gradeDaFamilia('xpto', ['P'])).toBe('letras');
    expect(gradeDaFamilia(null, ['P', '34'])).toBeNull();
  });
});

describe('generosDaGrade', () => {
  it('infantil x adulto', () => {
    expect(generosDaGrade('infantil')).toEqual(['meninos', 'meninas', 'sem_genero_infantil']);
    expect(generosDaGrade('calca')).toEqual(['masculino', 'feminino', 'unissex']);
  });
});

describe('ADR-0220: Tamanho único e grades de meia', () => {
  const NOVAS = ['unico', 'meia_adulto', 'meia_idade', 'meia_numeracao'] as const;
  it('listas exatas', () => {
    expect(tamanhosDaGrade('unico')).toEqual(['Único']);
    expect(tamanhosDaGrade('meia_adulto')).toEqual(['34-38', '35-39', '39-43', '39-44', '40-46', '44-46']);
    expect(tamanhosDaGrade('meia_idade')).toEqual(['2 a 4 anos', '4 a 6 anos', '6 a 8 anos', '8 a 10 anos', '10 a 12 anos']);
    expect(tamanhosDaGrade('meia_numeracao')).toEqual(['16-19', '20-23', '24-27', '28-31', '32-35']);
  });
  it('gêneros: único e meia adulto são adultos; meias infantis são infantis', () => {
    expect(generosDaGrade('unico')).toEqual(['masculino', 'feminino', 'unissex']);
    expect(generosDaGrade('meia_adulto')).toEqual(['masculino', 'feminino', 'unissex']);
    expect(generosDaGrade('meia_idade')).toEqual(['meninos', 'meninas', 'sem_genero_infantil']);
    expect(generosDaGrade('meia_numeracao')).toEqual(['meninos', 'meninas', 'sem_genero_infantil']);
  });
  it('todas no tipo roupa, na ordem decidida', () => {
    expect(GRADES_DO_TIPO.roupa).toEqual(['letras', 'infantil', 'calca', 'unico', 'meia_adulto', 'meia_idade', 'meia_numeracao']);
    for (const g of NOVAS) expect(tipoDaGradeTamanho(g)).toBe('roupa');
  });
  it('whitelist da org de roupa aceita os valores novos', () => {
    const v = tamanhosValidosParaTipos(['roupa']);
    for (const t of ['Único', '40-46', '2 a 4 anos', '32-35']) expect(v).toContain(t);
  });
  it('grade nova nunca é inferida, mas gravada é relida (GRADES_VALIDAS)', () => {
    expect(gradeDaFamilia(null, ['Único'])).toBeNull();
    for (const g of NOVAS) {
      expect(GRADES_VALIDAS).toContain(g);
      expect(gradeDaFamilia(g, tamanhosDaGrade(g))).toBe(g);
    }
    expect(GRADES_MEIA).toEqual(['meia_adulto', 'meia_idade', 'meia_numeracao']);
  });
});

describe('tabelaQuadril', () => {
  it('valores', () => {
    expect(tabelaQuadril('unissex')['48']).toBe(116);
    expect(tabelaQuadril('feminino')['P']).toBe(94);
    expect(tabelaQuadril('meninas')['16']).toBe(92);
    expect(tabelaQuadril('meninos')['P']).toBeUndefined();
  });
});

describe('numeracaoPublicavel com genero infantil', () => {
  it('tamanho de roupa infantil nao e assunto de calcado', () => {
    expect(numeracaoPublicavel('8', 'meninas')).toBe(true);
  });
});
