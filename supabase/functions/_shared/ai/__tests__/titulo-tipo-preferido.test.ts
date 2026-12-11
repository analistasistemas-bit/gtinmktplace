import { describe, expect, it } from 'vitest';
import { diagnosticarTitulo } from '../titulo-pos';
import { SLOTS_VAZIOS, type TituloSlots } from '../titulo-slots';

const DESC = 'A PASSAMANARIA BÚFALO COMBINA DELICADEZA E RESISTÊNCIA. COM 1,5 CM DE LARGURA E ROLO COM 20 METROS DE COMPRIMENTO, 100% POLIÉSTER.';
const titulo = (slots: Partial<TituloSlots>, cores: string[], extra: Record<string, unknown> = {}) =>
  diagnosticarTitulo({ ...SLOTS_VAZIOS, marca: 'Búfalo', medida: '20m 1,5cm', material: 'Poliéster', ...slots }, {
    nomePai: 'RENDA REF.0384-REF CORES C/20MT', descricaoPai: DESC, tipoProdutoBusca: 'renda', cores, fornecedor: 'BUFALO', ...extra,
  }).titulo;

describe('tipo preferido (ADR-0099, emenda 11/12): RENDA no nome + PASSAMANARIA na descrição', () => {
  it.each([
    [{ produto: 'Renda' }],
    [{ produto: 'Renda Passamanaria' }],
    [{ produto: 'Renda', sinonimo: 'Passamanaria' }],
    [{ produto: 'Passamanaria' }],
  ])('a IA escolhe %j → título abre com Passamanaria e Renda vira sinônimo', (slots) => {
    expect(titulo(slots, ['Ouro 0384-0331', 'Prata 0384-0331'])).toBe('Passamanaria Búfalo 20m 1,5cm Poliéster Renda');
  });
  it('qualificador da IA é preservado', () => {
    expect(titulo({ produto: 'Passamanaria de Paetê com Elástico' }, ['Ouro JC-007', 'Prata JC-007S']))
      .toBe('Passamanaria de Paetê com Elástico Búfalo 20m 1,5cm'); // 61 com material: corte
  });
  it('mono-cor: o código vem na cor, em caixa alta', () => {
    expect(titulo({ produto: 'Renda' }, ['Ouro 0384-1125'])).toBe('Passamanaria Búfalo 20m 1,5cm Poliéster Ouro 0384-1125 Renda'); // 60: cabe
  });
  it('fora do dicionário não muda nada', () => {
    expect(diagnosticarTitulo({ ...SLOTS_VAZIOS, produto: 'Cola em Bastão' }, {
      nomePai: 'COLA BASTAO 11MM', descricaoPai: 'BASTÃO DE COLA QUENTE', tipoProdutoBusca: 'cola', cores: [], fornecedor: null,
    }).titulo).toBe('Cola em Bastão');
  });
});

describe('código do desenho no modelo', () => {
  it('família com várias cores e um único desenho leva o código', () => {
    expect(titulo({ produto: 'Passamanaria' }, ['Ouro 0384-1555B', 'Prata 0384-1555B'], {
      nomesVariacoes: ['RENDA REF.0384-1555B OURO C/20MT', 'RENDA REF.0384-1555B PRATA C/20MT'],
    })).toBe('Passamanaria Búfalo 0384-1555B 20m 1,5cm Poliéster Renda');
  });
  it('desenhos diferentes não levam código', () => {
    expect(titulo({ produto: 'Passamanaria' }, ['Ouro JC-007', 'Prata JC-007S'], {
      nomesVariacoes: ['RENDA REF JC-007 OURO C/20MT', 'RENDA REF JC-007S PRATA C/20MT'],
    })).toBe('Passamanaria Búfalo 20m 1,5cm Poliéster Renda');
  });
  it('sem REF no nome (código de cor da fita) não leva código', () => {
    expect(titulo({ produto: 'Passamanaria' }, ['Ouro 19', 'Prata 19'], {
      nomesVariacoes: ['FITA 19 OURO 10MT', 'FITA 19 PRATA 10MT'],
    })).toBe('Passamanaria Búfalo 20m 1,5cm Poliéster Renda');
  });
});
