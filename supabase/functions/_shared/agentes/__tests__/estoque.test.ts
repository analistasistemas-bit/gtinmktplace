import { describe, expect, it, vi } from 'vitest';
import { estoqueAcabando, estoqueProduto, type RespostaAcabando, type RespostaProduto } from '../estoque.ts';
import type { Vinculo } from '../alvo.ts';
import type { LinhaSaldo } from '../estoque-io.ts';

const L = (o: Partial<LinhaSaldo>): LinhaSaldo => ({
  codigo: '001', codigoPai: 'P1', nome: 'Camiseta Lisa', cor: 'Azul', tamanho: 'M', saldo: 5, custo: 10,
  tipo: 'simples', base: null, multiplicador: null, mlbs: [], ...o,
});
const E = (id: string, linhas: LinhaSaldo[], vs: Vinculo[] = []) => estoqueProduto(id, linhas, { vinculos: async () => vs });
const ok = (r: RespostaProduto) => {
  if (r.estado !== 'ok') throw new Error(`esperava ok, veio ${r.estado}`);
  return r;
};

describe('estoqueProduto', async () => {
  it('SKU exato → ok com uma linha e saldo_origem casa', async () => {
    const r = ok(await E('001', [L({ mlbs: ['MLB1'] }), L({ codigo: '002', cor: 'Preta' })]));
    expect(r.saldo_origem).toBe('casa');
    expect(r.linhas).toEqual([{
      codigo: '001', codigo_pai: 'P1', nome: 'Camiseta Lisa', cor: 'Azul', tamanho: 'M', tipo: 'simples', saldo: 5, mlbs: ['MLB1'],
    }]);
    expect(JSON.stringify(r)).not.toMatch(/custo|full/i);
  });

  it('SKU em dois codigo_pai → candidatos, nunca escolhe', async () => {
    const r = await E('001', [L({}), L({ codigoPai: 'P2' })]);
    expect(r).toMatchObject({ estado: 'candidatos', lista_cortada: false });
    expect((r as { candidatos: { codigo_pai: string }[] }).candidatos.map((c) => c.codigo_pai)).toEqual(['P1', 'P2']);
  });

  it('texto com 2 produtos → candidatos pequenos (codigo_pai, nome, skus)', async () => {
    const r = await E('camiseta', [L({}), L({ codigo: '002', codigoPai: 'P2', nome: 'Camiseta Polo' }), L({ codigo: '9', codigoPai: 'P3', nome: 'Calça' })]);
    expect(r).toEqual({
      estado: 'candidatos', lista_cortada: false,
      candidatos: [{ codigo_pai: 'P1', nome: 'Camiseta Lisa', skus: ['001'] }, { codigo_pai: 'P2', nome: 'Camiseta Polo', skus: ['002'] }],
    });
  });

  it('texto de um só produto → ok só com as variações que casam (cor)', async () => {
    const r = ok(await E('camiseta preta', [L({}), L({ codigo: '002', cor: 'Preta' })]));
    expect(r.linhas.map((l) => l.codigo)).toEqual(['002']);
  });

  it('candidatos cortam em 10 produtos e 20 SKUs', async () => {
    const muitos = Array.from({ length: 12 }, (_, i) => L({ codigo: `S${i}`, codigoPai: `P${i}` }));
    const r = await E('camiseta', muitos) as { candidatos: unknown[]; lista_cortada: boolean };
    expect(r.candidatos).toHaveLength(10);
    expect(r.lista_cortada).toBe(true);
    const skus = Array.from({ length: 25 }, (_, i) => L({ codigo: `K${i}`, codigoPai: i === 0 ? 'A' : 'B' }));
    const s = await E('camiseta', skus) as { candidatos: { skus: string[] }[]; lista_cortada: boolean };
    expect(s.candidatos[1].skus).toHaveLength(20);
    expect(s.lista_cortada).toBe(true);
  });

  it('MLB acha o SKU pelos anúncios; sem correspondência → nao_encontrado', async () => {
    const linhas = [L({ mlbs: ['MLB1'] }), L({ codigo: '002', mlbs: ['MLB1', 'MLB2'] }), L({ codigo: '003' })];
    expect(ok(await E('mlb1', linhas)).linhas.map((l) => l.codigo)).toEqual(['001', '002']);
    expect(await E('MLB999', linhas)).toEqual({ estado: 'nao_encontrado' });
  });

  const V = (sku: string, codigo_pai: string): Vinculo => ({ mlb: 'MLB1', mlbu: 'MLBU1', familia_ml: '123456789012', sku, codigo_pai });

  it('MLBU resolve pelos vínculos do banco → ok; desconhecido → nao_encontrado; filtro leva o MLBU em maiúsculas', async () => {
    const linhas = [L({}), L({ codigo: '002', cor: 'Preta' }), L({ codigo: '009', codigoPai: 'P2' })];
    const vinculos = vi.fn(async () => [V('001', 'P1')]);
    const r = ok(await estoqueProduto('mlbu1', linhas, { vinculos }));
    expect(vinculos).toHaveBeenCalledWith({ mlbu: 'MLBU1' });
    expect(r.linhas.map((l) => l.codigo)).toEqual(['001']);
    expect(await E('MLBU999', linhas)).toEqual({ estado: 'nao_encontrado' });
  });

  it('família do ML com 2 codigo_pai → candidatos; EAN que é SKU exato não consulta vínculos', async () => {
    const linhas = [L({}), L({ codigo: '009', codigoPai: 'P2' })];
    const r = await E('#123456789012', linhas, [V('001', 'P1'), V('009', 'P2')]);
    expect(r).toMatchObject({ estado: 'candidatos' });
    const vinculos = vi.fn(async () => []);
    const ean = ok(await estoqueProduto('7891234567890', [L({ codigo: '7891234567890' })], { vinculos }));
    expect(ean.linhas).toHaveLength(1);
    expect(vinculos).not.toHaveBeenCalled();
  });

  it('vínculo sem linha de saldo correspondente (outro codigo_pai) → nao_encontrado', async () => {
    expect(await E('MLBU1', [L({})], [V('001', 'OUTRO')])).toEqual({ estado: 'nao_encontrado' });
  });

  it('saldo negativo vem como está, com anomalia', async () => {
    const r = ok(await E('001', [L({ saldo: -3 })]));
    expect(r.linhas[0]).toMatchObject({ saldo: -3, anomalia: 'saldo_negativo' });
  });

  it('kit vinculado: floor(base / multiplicador) e compartilhado_com a base', async () => {
    const base = L({ codigo: 'BASE', codigoPai: 'PB', nome: 'Meia', saldo: 10 });
    const kit = L({ codigo: 'KIT3', codigoPai: 'PK', nome: 'Kit meia 3', saldo: null, tipo: 'kit_vinculado', base: 'BASE', multiplicador: 3 });
    const r = ok(await E('KIT3', [base, kit]));
    expect(r.linhas[0]).toMatchObject({ codigo: 'KIT3', tipo: 'kit_vinculado', saldo: 3, compartilhado_com: 'BASE' });
  });

  it('kit vinculado: base negativa vira 0; base sem saldo ou não resolvida vira null', async () => {
    const kit = (base: string | null) => L({ codigo: 'K', codigoPai: 'PK', saldo: null, tipo: 'kit_vinculado', base, multiplicador: 2 });
    expect(ok(await E('K', [L({ codigo: 'B', codigoPai: 'PB', saldo: -4 }), kit('B')])).linhas[0].saldo).toBe(0);
    expect(ok(await E('K', [L({ codigo: 'B', codigoPai: 'PB', saldo: null }), kit('B')])).linhas[0].saldo).toBeNull();
    expect(ok(await E('K', [kit(null)])).linhas[0].saldo).toBeNull();
  });

  it('combinação de kit com variação → linha própria tipo kit_variacao', async () => {
    const r = ok(await E('KV1', [L({ codigo: 'KV1', tipo: 'kit_variacao', saldo: 7 })]));
    expect(r.linhas[0]).toMatchObject({ tipo: 'kit_variacao', saldo: 7 });
  });

  it('entradas inválidas, curtas ou sem palavra útil → nao_encontrado', async () => {
    const linhas = [L({})];
    for (const s of ['', '   ', 'ab', 'x\u0000y', 'a'.repeat(201), 'de da']) {
      expect(await E(s, linhas)).toEqual({ estado: 'nao_encontrado' });
    }
  });
});

describe('estoqueAcabando', () => {
  const ORG = 'org-1';
  const AGORA = new Date('2026-12-16T15:00:00.000Z');
  const A = (linhas: LinhaSaldo[], u: Record<string, number>, cursor: string | null = null) =>
    estoqueAcabando(linhas, new Map(Object.entries(u)), cursor, { orgId: ORG, agora: AGORA });
  const okA = (r: RespostaAcabando) => {
    if (r.estado !== 'ok') throw new Error(`esperava ok, veio ${r.estado}`);
    return r;
  };

  it('ordena por dias_restantes crescente; corte < 15 (14 entra, 15 não); janela real', () => {
    // u30 = 30 → 1/dia → dias = saldo
    const r = okA(A([L({ codigo: 'a', saldo: 14 }), L({ codigo: 'b', saldo: 15 }), L({ codigo: 'c', saldo: 3 })], { a: 30, b: 30, c: 30 }));
    expect(r.itens.map((i) => [i.codigo, i.dias_restantes])).toEqual([['c', 3], ['a', 14]]);
    expect(r.itens[0]).toEqual({ codigo: 'c', nome: 'Camiseta Lisa', saldo: 3, unidades_30d: 30, dias_restantes: 3 });
    expect(r.janela).toEqual({ inicio: '2026-11-17T03:00:00.000Z', fim: '2026-12-16T15:00:00.000Z' });
    expect(r.proximo_cursor).toBeNull();
  });

  it('sem venda na janela → fora, contado em sem_giro', () => {
    const r = okA(A([L({ codigo: 'a', saldo: 1 }), L({ codigo: 'b', saldo: 1 })], { b: 0 }));
    expect(r.itens).toEqual([]);
    expect(r.excluidos).toEqual({ kit_compartilhado: 0, sku_ambiguo: 0, sem_giro: 2 });
  });

  it('saldo <= 0 com giro → 0 dias', () => {
    const r = okA(A([L({ codigo: 'a', saldo: 0 }), L({ codigo: 'b', saldo: -4 })], { a: 5, b: 5 }));
    expect(r.itens.map((i) => [i.codigo, i.dias_restantes])).toEqual([['a', 0], ['b', 0]]);
  });

  it('kit vinculado → fora, kit_compartilhado', () => {
    const r = okA(A([L({ codigo: 'k', tipo: 'kit_vinculado', saldo: null, base: 'a', multiplicador: 2 })], { k: 10 }));
    expect(r.itens).toEqual([]);
    expect(r.excluidos.kit_compartilhado).toBe(1);
  });

  it('SKU em dois codigo_pai → fora, contado uma vez em sku_ambiguo', () => {
    const r = okA(A([L({ codigo: 'x', saldo: 1 }), L({ codigo: 'x', codigoPai: 'P2', saldo: 1 }), L({ codigo: 'x', codigoPai: 'P3', saldo: 1 })], { x: 30 }));
    expect(r.itens).toEqual([]);
    expect(r.excluidos).toEqual({ kit_compartilhado: 0, sku_ambiguo: 1, sem_giro: 0 });
  });

  it('pagina de 50 com cursor ligado à organização; cursor ruim → cursor_invalido', () => {
    const linhas = Array.from({ length: 120 }, (_, i) => L({ codigo: `s${String(i).padStart(3, '0')}`, saldo: i % 15 }));
    const u = Object.fromEntries(linhas.map((l) => [l.codigo, 30]));
    const vistos: string[] = [];
    let cursor: string | null = null;
    for (let n = 0; n < 5; n++) {
      const r = okA(A(linhas, u, cursor));
      expect(r.itens.length).toBeLessThanOrEqual(50);
      vistos.push(...r.itens.map((i) => i.codigo));
      cursor = r.proximo_cursor;
      if (!cursor) break;
    }
    expect(vistos).toHaveLength(120);
    expect(new Set(vistos).size).toBe(120);
    const c1 = okA(A(linhas, u)).proximo_cursor!;
    expect(estoqueAcabando(linhas, new Map(Object.entries(u)), c1, { orgId: 'outra', agora: AGORA })).toEqual({ estado: 'cursor_invalido' });
    for (const ruim of ['xyz', '', '!!', btoa('{"o":"org-1","d":99,"c":"a"}')]) expect(A(linhas, u, ruim)).toEqual({ estado: 'cursor_invalido' });
  });
});
