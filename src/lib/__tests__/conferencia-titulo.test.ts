import { describe, expect, it } from 'vitest';
import { corExibida, metragemDivergente, palavrasForaDoTitulo, titulosRepetidos } from '../conferencia-titulo';
import type { Familia } from '../tipos-dominio';

const familia = (id: string, titulo: string, extra: Partial<Familia> = {}) =>
  ({ id, titulo, operacao: 'CREATE', status: 'pronto', ...extra }) as Familia;

describe('palavrasForaDoTitulo', () => {
  it('acha o nome comercial que sumiu', () => {
    expect(palavrasForaDoTitulo('Creme 2 em 1 BRILHO UVA 1kg', 'Creme 2 em 1 1kg')).toEqual(['brilho', 'uva']);
  });

  it('ignora acento, caixa, conector e medida', () => {
    expect(palavrasForaDoTitulo('NUTRIÇÃO para o Cabelo 1kg 125g', 'Nutricao Cabelo')).toEqual([]);
  });

  it('título completo não acusa nada', () => {
    expect(palavrasForaDoTitulo('Máscara Hidrata Muito Mais', 'Máscara Capilar Hidrata Muito Mais')).toEqual([]);
  });

  it('sem nome não acusa', () => {
    expect(palavrasForaDoTitulo(undefined, 'Creme')).toEqual([]);
  });

  it('não repete palavra', () => {
    expect(palavrasForaDoTitulo('Uva Uva', 'Creme')).toEqual(['uva']);
  });
});

describe('titulosRepetidos', () => {
  it('pega título igual, sem olhar acento ou caixa', () => {
    expect(titulosRepetidos([familia('a', 'Creme 1kg'), familia('b', 'CREME 1KG '), familia('c', 'Outro')]))
      .toEqual(new Set(['a', 'b']));
  });

  it('ignora reposição e publicada', () => {
    expect(titulosRepetidos([
      familia('a', 'Creme 1kg'),
      familia('b', 'Creme 1kg', { operacao: 'UPDATE' }),
      familia('c', 'Creme 1kg', { status: 'publicado' }),
    ])).toEqual(new Set());
  });
});

describe('corExibida', () => {
  it('esconde Outra só quando a cor não é exigida', () => {
    expect(corExibida('Outra', false)).toBe('');
    expect(corExibida('Outra', true)).toBe('Outra');
    expect(corExibida('Azul', false)).toBe('Azul');
  });
});

describe('metragemDivergente (lote #79)', () => {
  const fam = (nomePai: string, descricaoPai: string, nomes: string[]) =>
    familia('f', 't', { nomePai, descricaoPai, variacoes: nomes.map((nome) => ({ nome })) } as Partial<Familia>);

  it('descrição diz 10 m e nome/variações dizem 20 m', () => {
    expect(metragemDivergente(fam('RENDA REF JC- CORES C/20MT', 'ROLO COM 10 METROS DE COMPRIMENTO', ['RENDA REF JC-014 OURO C/20MT'])))
      .toBe('Metragem diverge entre nome, variações e descrição: 10m, 20m. Confira no rolo antes de publicar.');
  });
  it('variações com metragens diferentes', () => {
    expect(metragemDivergente(fam('RENDA REF.CORES C/20MT', 'ROLO COM 20 METROS DE COMPRIMENTO', ['RENDA REF JC-015 OURO C/10MT.', 'RENDA REF JC-017 OURO  C/20MT'])))
      .toContain('10m, 20m');
  });
  it('tudo igual não avisa', () => {
    expect(metragemDivergente(fam('RENDA REF.0384-REF OURO C/20MT', 'COM 2,0 CM DE LARGURA E ROLO COM 20 METROS', ['RENDA REF.0384-0415 OURO C/20MT']))).toBeNull();
  });
  it('largura em cm e espessura em mm não contam como metragem', () => {
    expect(metragemDivergente(fam('FITA 1,8MM C/20MT', 'COM 5,5 CM DE LARGURA E ROLO COM 20 METROS', ['FITA 1,8MM VERMELHO C/20MT']))).toBeNull();
  });
  it('jardas convertidas: "(9,14 M)" no nome bate com "9,14 METROS" na descrição', () => {
    expect(metragemDivergente(fam('RENDA AV REF CORES C/10 JARDAS (9,14 M)', 'ESTE ROLO TRAZ 9,14 METROS', ['RENDA AV 001 OURO C/10 JARDAS (9,14 M)']))).toBeNull();
  });
  it('largura em metros e área não contam (revisão Codex)', () => {
    expect(metragemDivergente(fam('TECIDO C/20MT', '1,50 M DE LARGURA. ROLO COM 20 METROS. COBRE 2 M² ', ['TECIDO AZUL C/20MT']))).toBeNull();
  });
  it('comprimento em cm entra convertido', () => {
    expect(metragemDivergente(fam('FITA C/1MT', 'ROLO COM 50 CM DE COMPRIMENTO', ['FITA AZUL C/1MT']))).toContain('0,5m, 1m');
  });
  it('ponto de milhar não é decimal', () => {
    expect(metragemDivergente(fam('ELASTICO C/1000MT', 'ROLO COM 1.000 METROS', ['ELASTICO BRANCO C/1000MT']))).toBeNull();
  });
  it('0.500 M é decimal; 1.234,50 CM e código colado (A50 CM) (revisão Codex 2)', () => {
    expect(metragemDivergente(fam('FITA C/0,5MT', 'ROLO COM 0.500 M', ['FITA AZUL C/0,5MT']))).toBeNull();
    expect(metragemDivergente(fam('FITA C/12,345MT', 'ROLO COM 1.234,50 CM DE COMPRIMENTO', ['FITA AZUL C/12,345MT']))).toBeNull();
    expect(metragemDivergente(fam('FITA C/1MT', 'REF A50 CM DE COMPRIMENTO', ['FITA AZUL C/1MT']))).toBeNull();
  });
  it('decimal com ponto, dimensão AxB e arredondamento de cm (revisão Codex 3)', () => {
    expect(metragemDivergente(fam('FITA C/1,8288MT', 'ROLO COM 1.8288 M', ['FITA AZUL C/1,8288MT']))).toBeNull();
    expect(metragemDivergente(fam('TNT ROLO 50M', 'ROLO DE 1,40 M X 50 M', ['TNT AZUL 50M']))).toBeNull();
    expect(metragemDivergente(fam('PAPEL C/0,2794M', 'FOLHA COM 27,94 CM DE COMPRIMENTO', ['PAPEL BRANCO C/0,2794M']))).toBeNull();
  });
  it('sem metragem em lugar nenhum não avisa', () => {
    expect(metragemDivergente(fam('BOTAO 4 FUROS', 'BOTAO DE MASSA', ['BOTAO PRETO']))).toBeNull();
  });
});
