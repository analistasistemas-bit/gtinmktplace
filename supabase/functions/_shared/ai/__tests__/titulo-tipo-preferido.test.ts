import { describe, expect, it } from 'vitest';
import { diagnosticarTitulo } from '../titulo-pos';
import { SLOTS_VAZIOS, type TituloSlots } from '../titulo-slots';

const DESC = 'A PASSAMANARIA BÚFALO COMBINA DELICADEZA E RESISTÊNCIA. COM 1,5 CM DE LARGURA E ROLO COM 20 METROS DE COMPRIMENTO, 100% POLIÉSTER.';
const diag = (slots: Partial<TituloSlots>, fonte: Record<string, unknown> = {}) =>
  diagnosticarTitulo({ ...SLOTS_VAZIOS, ...slots }, {
    nomePai: 'RENDA REF.0384-REF CORES C/20MT', descricaoPai: DESC, tipoProdutoBusca: 'renda', cores: ['Ouro', 'Prata'], fornecedor: 'BUFALO', ...fonte,
  } as never);
const BASE = { marca: 'Búfalo', medida: '20m 1,5cm', material: 'Poliéster' };

describe('tipo preferido (ADR-0099, emenda 11/12): RENDA no nome + PASSAMANARIA na descrição', () => {
  it.each([
    [{ produto: 'Renda' }],
    [{ produto: 'Renda Passamanaria' }],
    [{ produto: 'Renda', sinonimo: 'Passamanaria' }],
    [{ produto: 'Passamanaria' }],
  ])('a IA escolhe %j → título abre com Passamanaria e Renda vira sinônimo', (slots) => {
    expect(diag({ ...BASE, ...slots }).titulo).toBe('Passamanaria Búfalo 20m 1,5cm Poliéster Renda');
  });
  it('qualificador da IA é preservado', () => {
    expect(diag({ ...BASE, produto: 'Passamanaria de Paetê com Elástico' }).titulo)
      .toBe('Passamanaria de Paetê com Elástico Búfalo 20m 1,5cm'); // 61 com material: corte
  });
  it('fora do dicionário não muda nada', () => {
    expect(diag({ produto: 'Cola em Bastão' }, { nomePai: 'COLA BASTAO 11MM', descricaoPai: 'BASTÃO DE COLA QUENTE', tipoProdutoBusca: 'cola', cores: [], fornecedor: null }).titulo)
      .toBe('Cola em Bastão');
  });
  it('menção de passagem a passamanaria não troca o tipo', () => {
    const t = diag({ produto: 'Renda Guipir', medida: '10m' }, { nomePai: 'RENDA GUIPIR C/10MT', descricaoPai: 'RENDA GUIPIR PARA VESTIDOS. USE COM PASSAMANARIA.', cores: [] }).titulo;
    expect(t.startsWith('Renda Guipir')).toBe(true);
  });
  it('grade fica fora', () => {
    expect(diag({ produto: 'Vestido de Renda Guipir' }, { nomePai: 'RENDA VESTIDO', grade: true, cores: [] }).titulo).not.toMatch(/^Passamanaria/);
  });
  it('"Renda/Passamanaria" separa pelo "/" e sinônimo existente é mantido', () => {
    expect(diag({ produto: 'Renda/Passamanaria com Elástico', marca: 'Búfalo', medida: '20m 1,5cm', sinonimo: 'Galão' },
      { descricaoPai: `${DESC} TAMBÉM CONHECIDA COMO GALÃO.` }).titulo).toBe('Passamanaria com Elástico Búfalo 20m 1,5cm Galão');
  });
});

describe('código REF nunca no título (decisão do Diego, 11/12)', () => {
  it('mono-cor: título leva só a cor', () => {
    expect(diag({ ...BASE, produto: 'Renda' }, { cores: ['Ouro JC-004'], nomesVariacoes: ['RENDA REF JC-004 OURO C/20MT'] }).titulo)
      .toBe('Passamanaria Búfalo 20m 1,5cm Poliéster Ouro Renda');
  });
  it('código com espaço (REF JC 008)', () => {
    expect(diag({ ...BASE, produto: 'Passamanaria' }, { cores: ['Ouro JC 008'], nomesVariacoes: ['RENDA REF JC 008 OURO'] }).titulo)
      .toBe('Passamanaria Búfalo 20m 1,5cm Poliéster Ouro Renda');
  });
  it('cor com número que não é REF (fita de cetim "Verde Bandeira 19") fica intacta', () => {
    expect(diag({ produto: 'Fita de Cetim', medida: '10m' }, { nomePai: 'FITA CETIM N.5', descricaoPai: 'FITA', tipoProdutoBusca: 'fita', cores: ['Verde Bandeira 19'], nomesVariacoes: ['FITA CETIM N.5 19 VERDE BANDEIRA 10MT'] }).titulo)
      .toContain('Verde Bandeira 19');
  });
  it('várias cores com o mesmo desenho: sem código', () => {
    expect(diag({ ...BASE, produto: 'Passamanaria' }, { cores: ['Ouro 0384-1555B', 'Prata 0384-1555B'], nomesVariacoes: ['RENDA REF.0384-1555B OURO', 'RENDA REF.0384-1555B PRATA'] }).titulo)
      .toBe('Passamanaria Búfalo 20m 1,5cm Poliéster Renda');
  });
});

describe('revisão Codex rodada 2', () => {
  const V = { cores: ['Ouro JC-004'], nomesVariacoes: ['RENDA REF JC-004 OURO'] };
  it('1. código que a IA pôs em produto ou modelo sai', () => {
    expect(diag({ ...BASE, produto: 'Renda JC-004' }, V).titulo).toBe('Passamanaria Búfalo 20m 1,5cm Poliéster Ouro Renda');
    expect(diag({ ...BASE, produto: 'Renda', modelo: 'Ref JC-004' }, V).titulo).toBe('Passamanaria Búfalo 20m 1,5cm Poliéster Ouro Renda');
  });
  it('3. REF de outra linha não apaga número legítimo da cor', () => {
    expect(diag({ produto: 'Fita de Cetim', medida: '10m' }, { nomePai: 'FITA CETIM N.5', descricaoPai: 'FITA', tipoProdutoBusca: 'fita', cores: ['Verde Bandeira 19'],
      nomesVariacoes: ['FITA CETIM N.5 19 VERDE BANDEIRA 10MT', 'FITA CETIM N.5 REF.19'] }).titulo).toContain('Verde Bandeira 19');
  });
  it('4. vírgula e espaço duplo', () => {
    expect(diag({ ...BASE, produto: 'Passamanaria' }, { cores: ['Ouro JC-004'], nomesVariacoes: ['RENDA REF JC-004, OURO'] }).titulo).toBe('Passamanaria Búfalo 20m 1,5cm Poliéster Ouro Renda');
    expect(diag({ ...BASE, produto: 'Passamanaria' }, { cores: ['Ouro JC  008'], nomesVariacoes: ['RENDA REF JC 008 OURO'] }).titulo).toBe('Passamanaria Búfalo 20m 1,5cm Poliéster Ouro Renda');
  });
  it('5. "Renda, Passamanaria com Elástico" sem duplicar', () => {
    expect(diag({ ...BASE, material: '', produto: 'Renda, Passamanaria com Elástico' }).titulo).toBe('Passamanaria com Elástico Búfalo 20m 1,5cm Renda');
  });
});

describe('revisão Codex rodada 3', () => {
  const FITA = { nomePai: 'FITA CETIM', descricaoPai: 'FITA', tipoProdutoBusca: 'fita', cores: ['Ouro'] };
  it('1. REF numérico não apaga medida nem modelo', () => {
    const r = diag({ produto: 'Fita de Cetim', modelo: 'N.10', medida: '10,5mm' }, { ...FITA, nomesVariacoes: ['FITA CETIM REF.10 OURO'] }).titulo;
    expect(r).toContain('10,5mm');
    expect(r).toContain('N.10');
  });
  it('1b. REF numérico com marcador sai', () => {
    expect(diag({ produto: 'Fita de Cetim', modelo: 'Ref 10' }, { ...FITA, nomesVariacoes: ['FITA CETIM REF.10 OURO'] }).titulo).not.toMatch(/Ref|10/);
  });
  it('2. prefixo comum e vírgula solta', () => {
    const t = diag({ produto: 'Fita de Cetim', modelo: 'REF JC-004/2 REF JC-004.3', medida: 'Ref JC-004, 10m' },
      { ...FITA, nomesVariacoes: ['FITA REF JC-004 OURO', 'FITA REF JC-004/2 OURO', 'FITA REF JC-004.3 OURO'] }).titulo;
    expect(t).not.toMatch(/JC|\/2|\.3|,/);
  });
  it('3. REF do pai e slot variacao sem cor', () => {
    const t = diag({ ...BASE, produto: 'Renda Ref.0384-0234', variacao: 'REF JC-004' },
      { nomePai: 'RENDA REF.0384-0234 C/20MT', cores: [], nomesVariacoes: ['RENDA REF JC-004 C/20MT'] }).titulo;
    expect(t).not.toMatch(/0384|JC-004|Ref/i);
  });
  it('4. código da cor tem de ser o do REF', () => {
    expect(diag({ produto: 'Fita de Cetim', medida: '10m' }, { ...FITA, cores: ['Verde Bandeira 19'], nomesVariacoes: ['FITA CETIM N.5 19 VERDE BANDEIRA 10MT REF.120'] }).titulo)
      .toContain('Verde Bandeira 19');
  });
  it('5. "RENDA," no nome ainda casa o dicionário', () => {
    expect(diag({ ...BASE, produto: 'Renda' }, { nomePai: 'RENDA, BUFALO C/20MT' }).titulo.startsWith('Passamanaria')).toBe(true);
  });
});

describe('revisão Fable', () => {
  const FITA = { nomePai: 'X', descricaoPai: 'X', tipoProdutoBusca: '', cores: [] };
  it('2. numeração sem marcador fica (N.10, 4/6, 10x15)', () => {
    expect(diag({ produto: 'Zíper', modelo: 'N.10', medida: '20cm' }, { ...FITA, nomePai: 'ZIPER REF N.10 20CM', nomesVariacoes: ['ZIPER REF N.10 20CM'] }).titulo).toContain('N.10');
    expect(diag({ produto: 'Barbante', modelo: '4/6' }, { ...FITA, nomePai: 'BARBANTE REF 4/6', nomesVariacoes: ['BARBANTE REF 4/6'] }).titulo).toContain('4/6');
  });
  it('3. cor editada pelo operador ainda perde o código', () => {
    expect(diag({ ...BASE, produto: 'Passamanaria' }, { cores: ['Dourado JC-004'], nomesVariacoes: ['RENDA REF JC-004 OURO'] }).titulo).toBe('Passamanaria Búfalo 20m 1,5cm Poliéster Dourado Renda');
  });
  it('4. "1/2" fica inteiro e descrição no plural casa', () => {
    expect(diag({ produto: 'Renda de Paetê 1/2 Polegada' }).titulo).toContain('1/2');
    expect(diag({ ...BASE, produto: 'Renda' }, { descricaoPai: 'PASSAMANARIAS BÚFALO PARA ACABAMENTO' }).titulo.startsWith('Passamanaria')).toBe(true);
  });
});
