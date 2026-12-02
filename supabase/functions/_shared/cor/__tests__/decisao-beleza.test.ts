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
  const AVISO = 'A tonalidade pode variar conforme a tela do dispositivo.';
  const RESTO = '📦 O QUE VOCÊ RECEBE\n• 1 unidade';
  // Formato real (copywriter-prompt.ts + formatarDescricao): seções separadas por branco.
  const real = (itens: string) => `${PROSA}\n\n🎨 CORES DISPONÍVEIS\n\n${itens}\n\n${AVISO}\n\n${RESTO}`;

  it.each(['- Rosa', '- rosa', '✔ Rosa', '• Rosa.', '✔️ Rosa'])('formato real, item "%s" → seção sai, prosa e resto intactos', (item) => {
    expect(removerSecaoCores(real(item), 'Rosa')).toBe(`${PROSA}\n\n${RESTO}`);
  });

  it('seção colada (sem brancos) também sai', () => {
    const d = `${PROSA}\n\n🎨 CORES DISPONÍVEIS:\n- Rosa\n${AVISO}\n\n${RESTO}`;
    expect(removerSecaoCores(d, 'Rosa')).toBe(`${PROSA}\n\n${RESTO}`);
  });

  it.each([
    ['item que não é a cor inteira', real('- Rosa Mosqueta')],
    ['segunda cor depois de branco', real('- Rosa\n\n- Azul')],
    ['segunda cor com travessão', real('- Rosa\n– Azul')],
    ['segunda cor com ✅ colada', real('- Rosa\n✅ Azul')],
    ['segunda cor sem marcador', real('- Rosa\nAzul')],
    ['frase parecida com o aviso', real('- Rosa\nA tonalidade pode variar com o tempo de aplicação.')],
    ['prosa antes do próximo cabeçalho', `🎨 CORES DISPONÍVEIS\n- Rosa\n\nModo de uso: enxágue.\n\n${RESTO}`],
    ['prosa no fim', 'Shampoo\n🎨 CORES DISPONÍVEIS\n- Rosa\n\nModo de uso: enxágue após 3 minutos.'],
    ['"cores disponíveis" no meio de uma frase', 'Consulte as cores disponíveis na embalagem.\n- Rosa\nModo de uso: enxágue.'],
    ['sem item', `🎨 CORES DISPONÍVEIS\n\n${AVISO}\n\n${RESTO}`],
    ['sem seção', `${PROSA}\n\n${RESTO}`],
    // Checagem final do Codex.
    ['pergunta "▪ Cores disponíveis?" não é cabeçalho', '❓ PERGUNTAS SOBRE ESTE PRODUTO\n\n▪ Qual o volume? 200 ml.\n▪ Tem fragrância? Sem perfume.\n▪ Cores disponíveis?\nRosa.\n\n📦 O QUE VOCÊ RECEBE\n• 1 unidade'],
    ['aviso com pontuação diferente não é o aviso', '🎨 CORES DISPONÍVEIS:\n- Rosa\nA tonalidade pode variar conforme a tela do dispositivo?'],
    ['segunda cor "✅ Azul" depois de branco', '🎨 CORES DISPONÍVEIS:\n- Rosa\n\n✅ Azul'],
  ])('%s → nada muda', (_n, d) => {
    expect(removerSecaoCores(d, 'Rosa')).toBe(d);
  });

  it('seção no topo não deixa branco sobrando', () => {
    expect(removerSecaoCores(`🎨 CORES DISPONÍVEIS:\n\n- Rosa\n\n${AVISO}\n\n${RESTO}`, 'Rosa')).toBe(RESTO);
  });

  it('seção no fim não deixa quebra residual', () => {
    expect(removerSecaoCores('Uso\n\n🎨 CORES DISPONÍVEIS:\n- Rosa', 'Rosa')).toBe('Uso');
  });

  it('quebras de linha fora da seção não mudam', () => {
    expect(removerSecaoCores(`A\n\n\nB\n\n🎨 CORES DISPONÍVEIS:\n- Rosa\n\n${RESTO}`, 'Rosa')).toBe(`A\n\n\nB\n\n${RESTO}`);
  });
});
