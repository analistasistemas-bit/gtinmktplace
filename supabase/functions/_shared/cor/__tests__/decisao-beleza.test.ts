import { describe, it, expect } from 'vitest';
import { coresCandidatas, decidirCorBeleza, ehRamoBeleza, removerBlocoCorExato, trocarEmojiIntroBeleza } from '../decisao-beleza';
import { ehCabecalho, formatarDescricao, posProcessarDescricao } from '../../ai/copywriter-prompt';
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

// Plano Fable (2026-12-03): só o bloco literal que posProcessarDescricao produz sai; qualquer
// desvio deixa a descrição idêntica (falso negativo aceito: "Regenerar copy" corrige).
describe('removerBlocoCorExato', () => {
  const PROSA = [
    'Shampoo com óleo de Rosa Mosqueta.',
    'Mantém a cor Rosa Mosqueta dos cabelos.',
    'Ingredientes: extrato de flores (Rosa), glicerina.',
  ].join('\n');
  const AVISO = 'A tonalidade pode variar conforme a tela do dispositivo.';
  const RECEBE = '📦 O QUE VOCÊ RECEBE\n\n• 1 unidade';
  const canonico = (copy: string) => posProcessarDescricao(copy, 'Shampoo Rosa Mosqueta', PROSA,
    [{ codigo: '1', nome: 'Shampoo Rosa Mosqueta', cor: null, tamanho: null, excluida_da_publicacao: false }] as never, null);

  it('copy do template, já pós-processada → bloco sai, prosa e 📦 ficam', () => {
    const d = canonico(`${PROSA}\n🎨 CORES DISPONÍVEIS\n- Rosa\n📦 O QUE VOCÊ RECEBE\n• 1 unidade`);
    expect(d).toContain('🎨 CORES DISPONÍVEIS');
    expect(removerBlocoCorExato(d, 'Rosa')).toBe(canonico(`${PROSA}\n📦 O QUE VOCÊ RECEBE\n• 1 unidade`));
  });

  it('bloco no fim → cortado', () => {
    expect(removerBlocoCorExato(`${PROSA}\n\n🎨 CORES DISPONÍVEIS\n\n- Rosa\n\n${AVISO}`, 'Rosa')).toBe(PROSA);
  });

  const bloco = (meio: string) => `${PROSA}\n\n🎨 CORES DISPONÍVEIS\n\n${meio}\n\n${AVISO}\n\n${RECEBE}`;
  it.each([
    ['segunda cor', bloco('- Rosa\n- Azul')],
    ['segunda cor após branco', bloco('- Rosa\n\n- Azul')],
    ['"✅ Rosa" e "✅ AZUL"', `${PROSA}\n\n🎨 CORES DISPONÍVEIS\n\n✅ Rosa\n\n✅ AZUL\n\n${RECEBE}`],
    ['bicolor "Rosa + 🔵"', `${PROSA}\n\n🎨 CORES DISPONÍVEIS:\nRosa + 🔵`],
    ['"✅ AZUL" antes do 📦', `${bloco('- Rosa')}`.replace(`${AVISO}\n\n`, `${AVISO}\n\n✅ AZUL\n\n`)],
    ...['– Rosa', '✔ Rosa', '✔️ Rosa', '• Rosa.', '- rosa', '- Rosa Mosqueta'].map((m) => [`item "${m}"`, bloco(m)]),
    ['cabeçalho com ":"', bloco('- Rosa').replace('DISPONÍVEIS', 'DISPONÍVEIS:')],
    ['aviso com "?"', bloco('- Rosa').replace('dispositivo.', 'dispositivo?')],
    ['frase parecida com o aviso', bloco('- Rosa').replace(AVISO, 'A tonalidade pode variar com o tempo de aplicação.')],
    ['prosa entre o aviso e o 📦', bloco('- Rosa').replace(`${AVISO}\n\n`, `${AVISO}\n\nModo de uso: enxágue.\n\n`)],
    ['pergunta "▪ Cores disponíveis?"', `❓ PERGUNTAS SOBRE ESTE PRODUTO\n\n▪ Qual o volume? 200 ml.\n▪ Cores disponíveis?\nRosa.\n\n${RECEBE}`],
    ['"cores disponíveis" no meio da frase', 'Consulte as cores disponíveis na embalagem.\n- Rosa\nModo de uso: enxágue.'],
    ['duas seções 🎨', `${bloco('- Rosa')}\n\n🎨 CORES DISPONÍVEIS\n\n- Rosa\n\n${AVISO}`],
    ['sem seção', `${PROSA}\n\n${RECEBE}`],
  ])('%s → idêntica', (_n, d) => {
    expect(removerBlocoCorExato(d as string, 'Rosa')).toBe(d);
  });

  it('cor com quebra de linha ("Rosa\\n- Azul") nunca casa uma lista de 2 itens (Codex)', () => {
    const d = `${PROSA}\n\n🎨 CORES DISPONÍVEIS\n\n- Rosa\n- Azul\n\n${AVISO}\n\n${RECEBE}`;
    expect(removerBlocoCorExato(d, 'Rosa\n- Azul')).toBe(d);
    expect(removerBlocoCorExato(d, 'Rosa\r\n- Azul')).toBe(d);
  });

  it('cor com código ("Rosa 12") só casa o bloco da própria cor', () => {
    const d = `${PROSA}\n\n🎨 CORES DISPONÍVEIS\n\n- Rosa 12\n\n${AVISO}\n\n${RECEBE}`;
    expect(removerBlocoCorExato(d, 'Rosa')).toBe(d);
  });
});

describe('ehRamoBeleza', () => {
  const a = (id: string) => ({ id, nome: id, required: false, conditionalRequired: false, valueType: 'string', valores: [], allowedUnits: [], tags: [] } as AtributoSchema);
  it.each<[string, AtributoSchema[], string | null, boolean]>([
    ['BRAND em Beleza', [a('BRAND')], 'MLB1246', true],
    ['HAIR_TONE em Beleza', [a('BRAND'), a('HAIR_TONE')], 'MLB1246', true],
    ['COLOR', [a('BRAND'), a('COLOR')], 'MLB1246', false],
    ['MAIN_COLOR', [a('MAIN_COLOR')], 'MLB1246', false],
    ['schema vazio', [], 'MLB1246', false],
    ['outra raiz', [a('BRAND')], 'MLB1368', false],
    ['raiz nula', [a('BRAND')], null, false],
  ])('%s → %s', (_n, schema, raiz, esperado) => {
    expect(ehRamoBeleza(schema, raiz)).toBe(esperado);
  });
});

describe('trocarEmojiIntroBeleza (ADR-0213)', () => {
  it('troca só o 🧵 da primeira linha que começa com 🧵', () => {
    expect(trocarEmojiIntroBeleza('🧵 HIDRATAÇÃO\n\nTexto 🧵\n\n🧵 OUTRA')).toBe('🧴 HIDRATAÇÃO\n\nTexto 🧵\n\n🧵 OUTRA');
  });
  it('acha a linha 🧵 mesmo depois de outras linhas', () => {
    expect(trocarEmojiIntroBeleza('Abertura\n🧵 INTRO')).toBe('Abertura\n🧴 INTRO');
  });
  it('sem 🧵 no início de linha → idêntico', () => {
    expect(trocarEmojiIntroBeleza('✅ Texto 🧵\n\nOutro')).toBe('✅ Texto 🧵\n\nOutro');
    expect(trocarEmojiIntroBeleza('')).toBe('');
  });
  it('🧴 na 1ª linha: formatarDescricao separa como a do 🧵 (sem virar cabeçalho global — armarinho igual à main)', () => {
    expect(ehCabecalho('🧴 HIDRATAÇÃO PROFUNDA')).toBe(false);
    const cru = '🧴 HIDRATAÇÃO\nTexto.\n✅ BENEFÍCIOS\n- A';
    expect(formatarDescricao(cru)).toBe(formatarDescricao(cru.replace('🧴', '🧵')).replace('🧵', '🧴'));
    expect(formatarDescricao(cru).split('\n\n').length).toBeGreaterThan(2);
  });
});
