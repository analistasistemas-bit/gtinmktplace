// ADR-0129 adendo 2026-12-17: publicar pela Revisão as cores pendentes da planilha.
import { describe, expect, it } from 'vitest';
import { decidirPendentes, marcarPendentes, validarCorpo } from '../processar.ts';

const CHAVE = '11111111-2222-3333-4444-555555555555';

describe('validarCorpo', () => {
  it('aceita corpo válido e normaliza/deduplica códigos', () => {
    expect(validarCorpo({ familia_id: 'f1', chave: CHAVE, codigos: ['123', '00000123', '456'] }))
      .toEqual({ ok: true, familiaId: 'f1', chave: CHAVE, codigos: ['00000123', '00000456'] });
  });
  it('recusa sem familia_id, chave inválida ou lista vazia', () => {
    expect(validarCorpo({ chave: CHAVE, codigos: ['1'] }).ok).toBe(false);
    expect(validarCorpo({ familia_id: 'f1', chave: 'x', codigos: ['1'] }).ok).toBe(false);
    expect(validarCorpo({ familia_id: 'f1', chave: CHAVE, codigos: [] }).ok).toBe(false);
    expect(validarCorpo({ familia_id: 'f1', chave: CHAVE, codigos: ['abc'] }).ok).toBe(false);
    // Codex r3 #2: JSON `null` (ou não-objeto) é 400, não TypeError.
    expect(validarCorpo(null as never).ok).toBe(false);
    expect(validarCorpo(7 as never).ok).toBe(false);
  });
});

const viva = (o: Partial<Parameters<typeof decidirPendentes>[0]['vivas'][number]>) => ({
  codigo: '00000001', cor: 'Azul', tamanho: null, estoque: 5, imagem_path: 'u/f.jpg',
  ml_variation_id: null, excluida_da_publicacao: true, ...o,
});

describe('decidirPendentes', () => {
  const base = {
    familiaIdRecebida: 'pub', anteriorId: 'pub', skusVivosNoCanal: new Set<string>(),
    estoqueCanonico: new Map<string, number>(),
  };

  it('aceita cor pendente com foto, cor e estoque', () => {
    const r = decidirPendentes({ ...base, vivas: [viva({})], codigos: ['00000001'] });
    expect(r).toEqual({ ok: true, codigos: ['00000001'] });
  });

  it('recusa família que não é a publicada mais recente (lote antigo superado)', () => {
    const r = decidirPendentes({ ...base, familiaIdRecebida: 'velha', vivas: [viva({})], codigos: ['00000001'] });
    expect(r).toMatchObject({ ok: false, status: 409 });
  });

  it('recusa código que não está na família', () => {
    const r = decidirPendentes({ ...base, vivas: [viva({})], codigos: ['00000009'] });
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it('recusa cor já no anúncio (ml_variation_id ou SKU vivo em User Products)', () => {
    expect(decidirPendentes({ ...base, vivas: [viva({ ml_variation_id: '99' })], codigos: ['00000001'] }))
      .toMatchObject({ ok: false, status: 409 });
    expect(decidirPendentes({ ...base, skusVivosNoCanal: new Set(['00000001']), vivas: [viva({})], codigos: ['00000001'] }))
      .toMatchObject({ ok: false, status: 409 });
  });

  it('recusa sem foto, sem cor ou sem estoque (estoque canônico vence o da linha)', () => {
    expect(decidirPendentes({ ...base, vivas: [viva({ imagem_path: null })], codigos: ['00000001'] }))
      .toMatchObject({ ok: false, status: 400 });
    expect(decidirPendentes({ ...base, vivas: [viva({ cor: '  ' })], codigos: ['00000001'] }))
      .toMatchObject({ ok: false, status: 400 });
    expect(decidirPendentes({
      ...base, estoqueCanonico: new Map([['00000001', 0]]), vivas: [viva({ estoque: 5 })], codigos: ['00000001'],
    })).toMatchObject({ ok: false, status: 400 });
  });

  it('recusa quando o anúncio UP tem cor no ar que o clone não leva marcada (Codex r1 #1)', () => {
    const vivas = [viva({ codigo: '00000002', excluida_da_publicacao: false }), viva({})];
    // 00000003 está no ar mas não existe na família; 00000002 está e vai marcada → ok.
    expect(decidirPendentes({ ...base, skusVivosNoCanal: new Set(['00000002', '00000003']), vivas, codigos: ['00000001'] }))
      .toMatchObject({ ok: false, status: 409 });
    expect(decidirPendentes({ ...base, skusVivosNoCanal: new Set(['00000002']), vivas, codigos: ['00000001'] }))
      .toEqual({ ok: true, codigos: ['00000001'] });
    // no ar mas desmarcada no clone → recusa (o worker recusaria depois de criar o lote)
    const desmarcada = [viva({ codigo: '00000002', excluida_da_publicacao: true }), viva({})];
    expect(decidirPendentes({ ...base, skusVivosNoCanal: new Set(['00000002']), vivas: desmarcada, codigos: ['00000001'] }))
      .toMatchObject({ ok: false, status: 409 });
  });

  it('recusa produto em grade (cor × tamanho)', () => {
    const r = decidirPendentes({ ...base, vivas: [viva({ tamanho: 'M' })], codigos: ['00000001'] });
    expect(r).toMatchObject({ ok: false, status: 409 });
  });
});

describe('marcarPendentes', () => {
  it('marca só as escolhidas, com o preço dado; publicadas e demais ficam como estão', () => {
    const clones = [
      { codigo: 'A', excluida_da_publicacao: false, preco_publicacao: 20 },
      { codigo: 'B', excluida_da_publicacao: true, preco_publicacao: null },
      { codigo: 'C', excluida_da_publicacao: true, preco_publicacao: null },
    ];
    const r = marcarPendentes(clones, ['B'], 23.9, (c) => c === 'A');
    expect(r).toEqual([
      { codigo: 'A', excluida_da_publicacao: false, preco_publicacao: 20 },
      { codigo: 'B', excluida_da_publicacao: false, preco_publicacao: 23.9 },
      { codigo: 'C', excluida_da_publicacao: true, preco_publicacao: null },
    ]);
    expect(Object.keys(r[1]).sort()).toEqual(Object.keys(clones[1]).sort());
  });

  it('Fable r4 #1: escolhida perde a marca de preço editado herdada do clone (senão a saga pula o preço vivo)', () => {
    const r = marcarPendentes([{ codigo: 'B', excluida_da_publicacao: true, preco_publicacao: 10, preco_editado_pelo_operador: true }], ['B'], 23.9, () => false);
    expect(r[0]).toEqual({ codigo: 'B', excluida_da_publicacao: false, preco_publicacao: 23.9, preco_editado_pelo_operador: false });
  });

  it('desmarca cor nova não escolhida que veio marcada (Codex r2 #2); publicada fica marcada', () => {
    const clones = [
      { codigo: 'A', excluida_da_publicacao: false, preco_publicacao: 20 },
      { codigo: 'Z', excluida_da_publicacao: false, preco_publicacao: 15 },
      { codigo: 'B', excluida_da_publicacao: true, preco_publicacao: null },
    ];
    const r = marcarPendentes(clones, ['B'], 23.9, (c) => c === 'A');
    expect(r.map((c) => [c.codigo, c.excluida_da_publicacao])).toEqual([['A', false], ['Z', true], ['B', false]]);
  });
});
