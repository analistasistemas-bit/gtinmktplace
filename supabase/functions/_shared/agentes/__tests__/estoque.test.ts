import { describe, expect, it } from 'vitest';
import { estoqueProduto, type RespostaProduto } from '../estoque.ts';
import type { LinhaSaldo } from '../estoque-io.ts';

const L = (o: Partial<LinhaSaldo>): LinhaSaldo => ({
  codigo: '001', codigoPai: 'P1', nome: 'Camiseta Lisa', cor: 'Azul', tamanho: 'M', saldo: 5, custo: 10,
  tipo: 'simples', base: null, multiplicador: null, mlbs: [], ...o,
});
const ok = (r: RespostaProduto) => {
  if (r.estado !== 'ok') throw new Error(`esperava ok, veio ${r.estado}`);
  return r;
};

describe('estoqueProduto', () => {
  it('SKU exato → ok com uma linha e saldo_origem casa', () => {
    const r = ok(estoqueProduto('001', [L({ mlbs: ['MLB1'] }), L({ codigo: '002', cor: 'Preta' })]));
    expect(r.saldo_origem).toBe('casa');
    expect(r.linhas).toEqual([{
      codigo: '001', codigo_pai: 'P1', nome: 'Camiseta Lisa', cor: 'Azul', tamanho: 'M', tipo: 'simples', saldo: 5, mlbs: ['MLB1'],
    }]);
    expect(JSON.stringify(r)).not.toMatch(/custo|full/i);
  });

  it('SKU em dois codigo_pai → candidatos, nunca escolhe', () => {
    const r = estoqueProduto('001', [L({}), L({ codigoPai: 'P2' })]);
    expect(r).toMatchObject({ estado: 'candidatos', lista_cortada: false });
    expect((r as { candidatos: { codigo_pai: string }[] }).candidatos.map((c) => c.codigo_pai)).toEqual(['P1', 'P2']);
  });

  it('texto com 2 produtos → candidatos pequenos (codigo_pai, nome, skus)', () => {
    const r = estoqueProduto('camiseta', [L({}), L({ codigo: '002', codigoPai: 'P2', nome: 'Camiseta Polo' }), L({ codigo: '9', codigoPai: 'P3', nome: 'Calça' })]);
    expect(r).toEqual({
      estado: 'candidatos', lista_cortada: false,
      candidatos: [{ codigo_pai: 'P1', nome: 'Camiseta Lisa', skus: ['001'] }, { codigo_pai: 'P2', nome: 'Camiseta Polo', skus: ['002'] }],
    });
  });

  it('texto de um só produto → ok só com as variações que casam (cor)', () => {
    const r = ok(estoqueProduto('camiseta preta', [L({}), L({ codigo: '002', cor: 'Preta' })]));
    expect(r.linhas.map((l) => l.codigo)).toEqual(['002']);
  });

  it('candidatos cortam em 10 produtos e 20 SKUs', () => {
    const muitos = Array.from({ length: 12 }, (_, i) => L({ codigo: `S${i}`, codigoPai: `P${i}` }));
    const r = estoqueProduto('camiseta', muitos) as { candidatos: unknown[]; lista_cortada: boolean };
    expect(r.candidatos).toHaveLength(10);
    expect(r.lista_cortada).toBe(true);
    const skus = Array.from({ length: 25 }, (_, i) => L({ codigo: `K${i}`, codigoPai: i === 0 ? 'A' : 'B' }));
    const s = estoqueProduto('camiseta', skus) as { candidatos: { skus: string[] }[]; lista_cortada: boolean };
    expect(s.candidatos[1].skus).toHaveLength(20);
    expect(s.lista_cortada).toBe(true);
  });

  it('MLB acha o SKU pelos anúncios; MLBU e sem correspondência → nao_encontrado', () => {
    const linhas = [L({ mlbs: ['MLB1'] }), L({ codigo: '002', mlbs: ['MLB1', 'MLB2'] }), L({ codigo: '003' })];
    expect(ok(estoqueProduto('mlb1', linhas)).linhas.map((l) => l.codigo)).toEqual(['001', '002']);
    expect(estoqueProduto('MLB999', linhas)).toEqual({ estado: 'nao_encontrado' });
    expect(estoqueProduto('MLBU123', linhas)).toEqual({ estado: 'nao_encontrado' });
  });

  it('saldo negativo vem como está, com anomalia', () => {
    const r = ok(estoqueProduto('001', [L({ saldo: -3 })]));
    expect(r.linhas[0]).toMatchObject({ saldo: -3, anomalia: 'saldo_negativo' });
  });

  it('kit vinculado: floor(base / multiplicador) e compartilhado_com a base', () => {
    const base = L({ codigo: 'BASE', codigoPai: 'PB', nome: 'Meia', saldo: 10 });
    const kit = L({ codigo: 'KIT3', codigoPai: 'PK', nome: 'Kit meia 3', saldo: null, tipo: 'kit_vinculado', base: 'BASE', multiplicador: 3 });
    const r = ok(estoqueProduto('KIT3', [base, kit]));
    expect(r.linhas[0]).toMatchObject({ codigo: 'KIT3', tipo: 'kit_vinculado', saldo: 3, compartilhado_com: 'BASE' });
  });

  it('kit vinculado: base negativa vira 0; base sem saldo ou não resolvida vira null', () => {
    const kit = (base: string | null) => L({ codigo: 'K', codigoPai: 'PK', saldo: null, tipo: 'kit_vinculado', base, multiplicador: 2 });
    expect(ok(estoqueProduto('K', [L({ codigo: 'B', codigoPai: 'PB', saldo: -4 }), kit('B')])).linhas[0].saldo).toBe(0);
    expect(ok(estoqueProduto('K', [L({ codigo: 'B', codigoPai: 'PB', saldo: null }), kit('B')])).linhas[0].saldo).toBeNull();
    expect(ok(estoqueProduto('K', [kit(null)])).linhas[0].saldo).toBeNull();
  });

  it('combinação de kit com variação → linha própria tipo kit_variacao', () => {
    const r = ok(estoqueProduto('KV1', [L({ codigo: 'KV1', tipo: 'kit_variacao', saldo: 7 })]));
    expect(r.linhas[0]).toMatchObject({ tipo: 'kit_variacao', saldo: 7 });
  });

  it('entradas inválidas, curtas ou sem palavra útil → nao_encontrado', () => {
    const linhas = [L({})];
    for (const s of ['', '   ', 'ab', 'x\u0000y', 'a'.repeat(201), 'de da']) {
      expect(estoqueProduto(s, linhas)).toEqual({ estado: 'nao_encontrado' });
    }
  });
});
