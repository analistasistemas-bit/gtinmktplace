import { describe, it, expect } from 'vitest';
import { coresCandidatas, decidirCorBeleza, removerSecaoCores } from '../decisao-beleza';
import type { AtributoSchema } from '../../categoria/schema';

const v = (cor: string | null, nome: string | null = null) => ({ cor, nome });

describe('coresCandidatas', () => {
  it('1 cor efetiva → ela', () => {
    expect(coresCandidatas(['Rosa'], [v('Rosa')], 'Shampoo')).toEqual(['Rosa']);
    expect(coresCandidatas(['Óleo'], [v('Óleo')], 'Óleo de Banho')).toEqual(['Óleo']);
  });

  it('2+ cores efetivas → nada a vetar', () => {
    expect(coresCandidatas(['Rosa', 'Azul'], [v('Rosa'), v('Azul')], 'Esmalte')).toEqual([]);
  });

  it('1 efetiva + Outra com nome de cor → só a efetiva', () => {
    expect(coresCandidatas(['Rosa'], [v('Rosa'), v('Outra', 'Shampoo Café')], 'Shampoo')).toEqual(['Rosa']);
  });

  it.each([null, 'Outra'])('sem efetiva, cor %s → reextrai do nome', (cor) => {
    expect(coresCandidatas([], [v(cor, 'Shampoo Rosa Mosqueta')], 'Shampoo Rosa Mosqueta')).toEqual(['Rosa']);
  });

  it('sem efetiva, nome "{código} {cor}" → cor com código', () => {
    expect(coresCandidatas([], [v(null, 'Shampoo 12 Rosa')], 'Shampoo')).toEqual(['Rosa 12']);
  });

  it('duas indefinidas com cores diferentes → []', () => {
    expect(coresCandidatas([], [v(null, 'Esmalte Rosa'), v('Outra', 'Esmalte Preto')], 'Esmalte')).toEqual([]);
  });

  it('sem cor extraível → []', () => {
    expect(coresCandidatas([], [v(null, 'Shampoo Hidratante')], 'Shampoo Hidratante')).toEqual([]);
  });

  it('variação sem cor extraível não anula a única candidata', () => {
    expect(coresCandidatas([], [v(null, 'Shampoo 12 Rosa'), v(null, 'Shampoo Hidratante')], 'Shampoo')).toEqual(['Rosa 12']);
  });

  it('idempotente', () => {
    const vs = [v(null, 'Shampoo Rosa Mosqueta')];
    expect(coresCandidatas([], vs, 'Shampoo Rosa Mosqueta')).toEqual(coresCandidatas([], vs, 'Shampoo Rosa Mosqueta'));
  });
});

describe('decidirCorBeleza', () => {
  const attr = (id: string): AtributoSchema => ({
    id, nome: id, required: false, conditionalRequired: false, valueType: 'string', valores: [], allowedUnits: [], tags: [],
  });
  const NEUTRA = { coresVetadas: [], descartarCampo: false };
  const base = {
    schema: [attr('BRAND')], raizId: 'MLB1246', operacao: 'CREATE', candidatas: ['X'],
    variacoes: [{ cor: 'X', cor_origem: 'descricao' }],
  };
  type Entrada = Parameters<typeof decidirCorBeleza>[0];

  it.each<[string, Partial<Entrada>, { coresVetadas: string[]; descartarCampo: boolean }]>([
    ['shampoo Beleza CREATE 1 variação descricao', {}, { coresVetadas: ['X'], descartarCampo: true }],
    ['sabonete Daludi', { schema: [attr('BRAND'), attr('MODEL'), attr('UNITS_PER_PACK')] }, { coresVetadas: ['X'], descartarCampo: true }],
    ['origem manual', { variacoes: [{ cor: 'X', cor_origem: 'manual' }] }, { coresVetadas: ['X'], descartarCampo: false }],
    ['origem null', { variacoes: [{ cor: 'X', cor_origem: null }] }, { coresVetadas: ['X'], descartarCampo: false }],
    ['UPDATE', { operacao: 'UPDATE' }, { coresVetadas: ['X'], descartarCampo: false }],
    ['2 linhas (1 excluída)', { variacoes: [{ cor: 'X', cor_origem: 'descricao' }, { cor: 'Y', cor_origem: 'descricao' }] }, { coresVetadas: ['X'], descartarCampo: false }],
    ['cor já Outra', { variacoes: [{ cor: 'Outra', cor_origem: 'descricao' }] }, { coresVetadas: ['X'], descartarCampo: false }],
    ['lápis MLB1368', { raizId: 'MLB1368' }, NEUTRA],
    ['chaton MLB1368 5 variações', { raizId: 'MLB1368', variacoes: Array(5).fill({ cor: 'X', cor_origem: 'descricao' }) }, NEUTRA],
    ['com COLOR', { schema: [attr('BRAND'), attr('COLOR')] }, NEUTRA],
    ['com MAIN_COLOR', { schema: [attr('MAIN_COLOR')] }, NEUTRA],
    ['com HAIR_TONE', { schema: [attr('BRAND'), attr('HAIR_TONE')] }, NEUTRA],
    ['schema não lido', { schema: [] }, NEUTRA],
    ['raiz não lida', { raizId: null }, NEUTRA],
    ['sem candidata', { candidatas: [] }, NEUTRA],
  ])('%s', (_n, over, esperado) => {
    expect(decidirCorBeleza({ ...base, ...over })).toEqual(esperado);
  });

  it('reprocesso depois do descarte persistido: mesmo veto, sem novo descarte', () => {
    const nome = 'Shampoo Natuplant Rosa Mosqueta';
    const decidir = (cor: string | null, cor_origem: string | null) => decidirCorBeleza({
      ...base,
      candidatas: coresCandidatas(cor ? [cor] : [], [{ cor, nome }], nome),
      variacoes: [{ cor, cor_origem }],
    });
    const antes = decidir('Rosa', 'descricao');
    const depois = decidir(null, null);
    expect(antes).toEqual({ coresVetadas: ['Rosa'], descartarCampo: true });
    expect(depois).toEqual({ coresVetadas: ['Rosa'], descartarCampo: false });
  });

  // Revisão do delta (Diego, decisão A): cor com código ("Rosa 12") não é vetada — título de hoje.
  it('candidata com dígito ("Rosa 12") → neutra', () => {
    expect(decidirCorBeleza({ ...base, candidatas: ['Rosa 12'], variacoes: [{ cor: 'Rosa 12', cor_origem: 'descricao' }] }))
      .toEqual(NEUTRA);
  });
});

describe('removerSecaoCores', () => {
  const PROSA = [
    'Shampoo com óleo de Rosa Mosqueta.',
    'Mantém a cor Rosa Mosqueta dos cabelos.',
    'Embalagem na cor Rosa.',
    'Ingredientes: extrato de flores (Rosa), glicerina.',
  ].join('\n');
  const RESTO = '\n\n📦 CONTEÚDO DA EMBALAGEM\n• 1 unidade';
  const secao = (item: string) => `\n\n🎨 CORES DISPONÍVEIS\n${item}\nA tonalidade pode variar conforme a tela do dispositivo.`;

  it.each(['- Rosa', '- rosa', '✔ Rosa', '• Rosa.'])('item "%s" → seção inteira sai, prosa intacta', (item) => {
    expect(removerSecaoCores(`${PROSA}${secao(item)}${RESTO}`, 'Rosa')).toBe(`${PROSA}${RESTO}`);
  });

  it('item que não é a cor inteira ("- Rosa Mosqueta") → nada muda', () => {
    const d = `${PROSA}${secao('- Rosa Mosqueta')}${RESTO}`;
    expect(removerSecaoCores(d, 'Rosa')).toBe(d);
  });

  // Revisão final Codex: a seção acaba na 1ª linha que não é item, branco ou o aviso de tonalidade.
  it('prosa logo depois da seção (sem cabeçalho) → só a seção sai, a prosa fica', () => {
    const d = 'Shampoo\n🎨 CORES DISPONÍVEIS\n- Rosa\n\nModo de uso: enxágue após 3 minutos.';
    expect(removerSecaoCores(d, 'Rosa')).toBe('Shampoo\n\nModo de uso: enxágue após 3 minutos.');
  });

  it('segundo item com travessão ("– Azul") → é outra cor, nada muda', () => {
    const d = 'Shampoo\n🎨 CORES DISPONÍVEIS\n- Rosa\n– Azul\n📦 EMBALAGEM';
    expect(removerSecaoCores(d, 'Rosa')).toBe(d);
  });

  it('"cores disponíveis" no meio de uma frase não é cabeçalho → nada muda', () => {
    const d = 'Consulte as cores disponíveis na embalagem.\n- Rosa\nModo de uso: enxágue.';
    expect(removerSecaoCores(d, 'Rosa')).toBe(d);
  });

  it('prosa colada na seção → conservador, nada muda', () => {
    const d = 'Shampoo\n🎨 CORES DISPONÍVEIS\n- Rosa\nIdeal para cabelos secos.\n📦 EMBALAGEM';
    expect(removerSecaoCores(d, 'Rosa')).toBe(d);
  });

  // Checagem do Codex sobre 6b521a77.
  it('frase que só começa como o aviso ("…com o tempo de aplicação") é instrução → fica', () => {
    const d = '🎨 CORES DISPONÍVEIS:\n- Rosa\nA tonalidade pode variar com o tempo de aplicação. Faça uma prova de mecha.';
    expect(removerSecaoCores(d, 'Rosa')).toBe(d);
  });

  it('item com "✔️" (seletor de emoji) é item: outra cor → nada muda', () => {
    const d = '🎨 CORES DISPONÍVEIS:\n- Rosa\n✔️ Azul';
    expect(removerSecaoCores(d, 'Rosa')).toBe(d);
  });

  it('seção no início do texto não deixa linha em branco sobrando', () => {
    const d = '🎨 CORES DISPONÍVEIS:\n- Rosa\n\nA tonalidade pode variar conforme a tela do dispositivo.\n\nUso';
    expect(removerSecaoCores(d, 'Rosa')).toBe('Uso');
  });

  it.each(['✅ Azul', '★ Azul', '1. Azul', 'Azul'])('outra cor com marcador qualquer ("%s") → nada muda', (item) => {
    const d = `🎨 CORES DISPONÍVEIS:\n- Rosa\n${item}`;
    expect(removerSecaoCores(d, 'Rosa')).toBe(d);
  });

  it('seção no fim não deixa quebra residual', () => {
    expect(removerSecaoCores('Uso\n\n🎨 CORES DISPONÍVEIS:\n- Rosa', 'Rosa')).toBe('Uso');
  });

  it('quebras de linha fora da seção não mudam', () => {
    expect(removerSecaoCores('A\n\n\nB\n🎨 CORES DISPONÍVEIS:\n- Rosa\n\nUso', 'Rosa')).toBe('A\n\n\nB\n\nUso');
  });

  it('sem seção → nada muda', () => {
    expect(removerSecaoCores(`${PROSA}${RESTO}`, 'Rosa')).toBe(`${PROSA}${RESTO}`);
  });
});
