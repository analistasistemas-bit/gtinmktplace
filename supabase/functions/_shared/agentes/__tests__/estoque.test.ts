import { describe, expect, it, vi } from 'vitest';
import { estoqueAcabando, estoqueProduto, estoqueReposicao, estoqueValor, type RespostaAcabando, type RespostaProduto } from '../estoque.ts';
import type { Vinculo } from '../alvo.ts';
import type { LinhaSaldo } from '../estoque-io.ts';

const L = (o: Partial<LinhaSaldo>): LinhaSaldo => ({
  codigo: '001', codigoPai: 'P1', nome: 'Camiseta Lisa', produto: null, cor: 'Azul', tamanho: 'M', saldo: 5, custo: 10,
  tipo: 'simples', base: null, baseCodigoPai: null, multiplicador: null, mlbs: [], ...o,
});
const E = (id: string, linhas: LinhaSaldo[], vs: Vinculo[] = []) => estoqueProduto(id, linhas, { vinculos: async () => vs });
describe('estoqueProduto: nome do produto (aceite 16/12)', () => {
  it('codigo_pai com 265 variações vem inteiro (sem corte)', async () => {
    const ls = Array.from({ length: 265 }, (_, i) => L({ codigo: `S${i}` }));
    const r = await E('P1', ls);
    expect(r.estado === 'ok' && [r.linhas.length, r.lista_cortada]).toEqual([265, false]);
  });
  it('codigo_pai do candidato devolve o produto inteiro numa chamada', async () => {
    const r = await E('P1', [L({}), L({ codigo: '002', cor: 'Preta' }), L({ codigo: '009', codigoPai: 'P2' })]);
    expect(r.estado === 'ok' && r.linhas.map((l) => l.codigo)).toEqual(['001', '002']);
  });
  it('texto casa com o nome do produto quando a variação tem nome próprio (cor)', async () => {
    const r = await E('blusa poliamida', [L({ nome: 'Preto', cor: 'Preto', produto: 'Blusa Feminina Poliamida' })]);
    expect(r).toEqual({ estado: 'candidatos', lista_cortada: false, candidatos: [{ codigo_pai: 'P1', nome: 'Blusa Feminina Poliamida', skus: ['001'] }] });
  });
  it('linha do saldo traz o produto', async () => {
    const r = await E('001', [L({ nome: 'Preto', produto: 'Blusa' })]);
    expect(r.estado === 'ok' && r.linhas[0].produto).toBe('Blusa');
  });
});

const ok = (r: RespostaProduto) => {
  if (r.estado !== 'ok') throw new Error(`esperava ok, veio ${r.estado}`);
  return r;
};

describe('estoqueProduto', async () => {
  it('SKU exato → ok com uma linha e saldo_origem casa', async () => {
    const r = ok(await E('001', [L({ mlbs: ['MLB1'] }), L({ codigo: '002', cor: 'Preta' })]));
    expect(r.saldo_origem).toBe('casa');
    expect(r.linhas).toEqual([{
      codigo: '001', codigo_pai: 'P1', nome: 'Camiseta Lisa', produto: null, cor: 'Azul', tamanho: 'M', tipo: 'simples', saldo: 5, mlbs: ['MLB1'],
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

  it('texto de um só produto → candidatos (nunca escolhe), com só os SKUs que casam', async () => {
    const r = await E('camiseta preta', [L({}), L({ codigo: '002', cor: 'Preta' })]);
    expect(r).toEqual({ estado: 'candidatos', lista_cortada: false, candidatos: [{ codigo_pai: 'P1', nome: 'Camiseta Lisa', skus: ['002'] }] });
  });

  it('SKU exato, MLB, MLBU e família do ML continuam resolvendo direto, mesmo com um só produto', async () => {
    const linhas = [L({ mlbs: ['MLB1'] })];
    expect((await E('001', linhas)).estado).toBe('ok');
    expect((await E('MLB1', linhas)).estado).toBe('ok');
    const v: Vinculo = { mlb: 'MLB1', mlbu: 'MLBU1', familia_ml: '123456789012', sku: '001', codigo_pai: 'P1' };
    expect((await E('MLBU1', linhas, [v])).estado).toBe('ok');
    expect((await E('#123456789012', linhas, [v])).estado).toBe('ok');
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
    const kit = L({ codigo: 'KIT3', codigoPai: 'PK', nome: 'Kit meia 3', saldo: null, tipo: 'kit_vinculado', base: 'BASE', baseCodigoPai: 'PB', multiplicador: 3 });
    const r = ok(await E('KIT3', [base, kit]));
    expect(r.linhas[0]).toMatchObject({ codigo: 'KIT3', tipo: 'kit_vinculado', saldo: 3, compartilhado_com: 'BASE' });
  });

  it('kit vinculado: base buscada por (SKU, codigo_pai da base), não pela primeira ocorrência do SKU (33 × 10)', async () => {
    const velho = L({ codigo: 'BASE', codigoPai: 'PX', nome: 'Outra', saldo: 33 });
    const base = L({ codigo: 'BASE', codigoPai: 'PB', nome: 'Meia', saldo: 10 });
    const kit = L({ codigo: 'KIT2', codigoPai: 'PK', saldo: null, tipo: 'kit_vinculado', base: 'BASE', baseCodigoPai: 'PB', multiplicador: 2 });
    expect(ok(await E('KIT2', [velho, base, kit])).linhas[0]).toMatchObject({ saldo: 5, compartilhado_com: 'BASE' });
  });

  it('kit vinculado: base negativa vira 0; base sem saldo ou não resolvida vira null', async () => {
    const kit = (base: string | null) => L({ codigo: 'K', codigoPai: 'PK', saldo: null, tipo: 'kit_vinculado', base, baseCodigoPai: base ? 'PB' : null, multiplicador: 2 });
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
    expect(r.itens[0]).toEqual({ codigo: 'c', nome: 'Camiseta Lisa', produto: null, saldo: 3, unidades_30d: 30, dias_restantes: 3 });
    expect(r.janela).toEqual({ inicio: '2026-11-16T15:00:00.000Z', fim: '2026-12-16T15:00:00.000Z' }); // fim − 30×24 h, como a tela
    expect(r.saldo_origem).toBe('casa');
    expect(r.proximo_cursor).toBeNull();
  });

  it('sem venda na janela → fora, contado em sem_giro', () => {
    const r = okA(A([L({ codigo: 'a', saldo: 1 }), L({ codigo: 'b', saldo: 1 })], { b: 0 }));
    expect(r.itens).toEqual([]);
    expect(r.excluidos).toEqual({ kit_compartilhado: 0, sku_ambiguo: 0, sem_giro: 2, sem_saldo: 0 });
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
    expect(r.excluidos).toEqual({ kit_compartilhado: 0, sku_ambiguo: 1, sem_giro: 0, sem_saldo: 0 });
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
  it('cursor aguenta SKU fora de Latin-1 na fronteira da página (UTF-8)', () => {
    const skus = [...Array.from({ length: 49 }, (_, i) => `0${String(i).padStart(2, '0')}`), 'AÇÃO-ç✓', 'zz'];
    const linhas = skus.map((c) => L({ codigo: c, saldo: 1 }));
    const u = Object.fromEntries(skus.map((c) => [c, 30]));
    const p1 = okA(A(linhas, u));
    expect(p1.itens).toHaveLength(50);
    expect(p1.itens[49].codigo).toBe('AÇÃO-ç✓');
    expect(p1.proximo_cursor).not.toBeNull();
    expect(okA(A(linhas, u, p1.proximo_cursor)).itens.map((i) => i.codigo)).toEqual(['zz']);
  });

  it('com venda e saldo desconhecido → fora, contado em sem_saldo (não some em silêncio)', () => {
    const r = okA(A([L({ codigo: 'a', saldo: null, tipo: 'kit_variacao' }), L({ codigo: 'b', saldo: 3 })], { a: 30, b: 30 }));
    expect(r.itens.map((i) => i.codigo)).toEqual(['b']);
    expect(r.excluidos).toEqual({ kit_compartilhado: 0, sku_ambiguo: 0, sem_giro: 0, sem_saldo: 1 });
  });
});

describe('estoqueValor', () => {
  const AGORA = new Date('2026-12-16T15:00:00.000Z');
  const dias = (n: number) => new Date(AGORA.getTime() - n * 86_400_000).toISOString();
  const V = (linhas: LinhaSaldo[], u: Record<string, string> = {}) => estoqueValor(linhas, new Map(Object.entries(u)), AGORA);

  it('total = soma saldo x custo, só saldo > 0 e custo não nulo; arredonda no fim', () => {
    const r = V([
      L({ codigo: 'a', saldo: 3, custo: 0.333 }), L({ codigo: 'b', saldo: 3, custo: 0.333 }),
      L({ codigo: 'neg', saldo: -4, custo: 50 }), L({ codigo: 'zero', saldo: 0, custo: 50 }),
    ]);
    expect(r.estado).toBe('ok');
    expect(r.saldo_origem).toBe('casa');
    expect(r.valor_total_brl).toBe(2); // 1.998 → 2
    expect(r.parcial).toBe(false);
    expect(r.nao_avaliado).toEqual({ skus: 0, unidades: 0 });
  });

  it('arredonda só no fim, não por item', () => {
    // 3 x 0.004 = 0.012 por item; por item arredondaria para 0.01 cada (0.03); no fim 0.036 → 0.04
    const r = V([L({ codigo: 'a', saldo: 3, custo: 0.004 }), L({ codigo: 'b', saldo: 3, custo: 0.004 }), L({ codigo: 'c', saldo: 3, custo: 0.004 })]);
    expect(r.valor_total_brl).toBe(0.04);
  });

  it('custo nulo com saldo 5 → nao_avaliado e parcial; custo nulo nunca vale 0 nem entra em parados', () => {
    const r = V([L({ codigo: 'a', saldo: 5, custo: null }), L({ codigo: 'b', saldo: 2, custo: 10 })], { a: dias(90), b: dias(1) });
    expect(r.valor_total_brl).toBe(20);
    expect(r.parcial).toBe(true);
    expect(r.nao_avaliado).toEqual({ skus: 1, unidades: 5 });
    expect(r.parados).toEqual([]);
  });

  it('saldo null (sem saldo conhecido) não conta em nada', () => {
    const r = V([L({ codigo: 'a', saldo: null, tipo: 'kit_variacao', custo: 10 })]);
    expect(r).toMatchObject({ valor_total_brl: 0, parcial: false, nao_avaliado: { skus: 0, unidades: 0 } });
  });

  it('parado = última venda antes de agora − 30 dias; exatamente 30 dias não é parado', () => {
    const r = V(
      [L({ codigo: 'velho', saldo: 2, custo: 10 }), L({ codigo: 'limite', saldo: 1, custo: 7 }), L({ codigo: 'novo', saldo: 1, custo: 5 })],
      { velho: dias(31), limite: dias(30), novo: dias(2) },
    );
    expect(r.valor_total_brl).toBe(32);
    expect(r.valor_parado_brl).toBe(20);
    expect(r.parados).toEqual([{ codigo: 'velho', nome: 'Camiseta Lisa', produto: null, saldo: 2, custo_brl: 10, valor_brl: 20, ultima_venda: dias(31) }]);
  });

  it('sem venda registrada: fora de parados e do valor parado, em sem_venda_registrada', () => {
    const r = V([L({ codigo: 'a', saldo: 4, custo: 2.5 }), L({ codigo: 'b', saldo: 1, custo: 1 })], { b: dias(1) });
    expect(r.parados).toEqual([]);
    expect(r.valor_parado_brl).toBe(0);
    expect(r.sem_venda_registrada).toEqual({ skus: 1, valor_brl: 10 });
  });

  it('kit vinculado não soma (a base já conta); kit com variação soma o próprio saldo', () => {
    const r = V([
      L({ codigo: 'base', saldo: 10, custo: 3 }),
      L({ codigo: 'kit2', codigoPai: 'K', saldo: null, custo: 6, tipo: 'kit_vinculado', base: 'base', multiplicador: 2 }),
      L({ codigo: 'kv', codigoPai: 'KV', saldo: 4, custo: 5, tipo: 'kit_variacao' }),
    ]);
    expect(r.valor_total_brl).toBe(50);
  });

  it('SKU em 2+ codigo_pai conta uma vez (a primeira linha, a da família mais nova)', () => {
    const r = V([L({ codigo: 'x', codigoPai: 'NOVO', saldo: 2, custo: 10 }), L({ codigo: 'x', codigoPai: 'VELHO', saldo: 9, custo: 99 })]);
    expect(r.valor_total_brl).toBe(20);
  });

  it('linhas repetidas do mesmo SKU/pai (uma por anúncio) contam uma vez', () => {
    const r = V([L({ codigo: 'x', saldo: 2, custo: 10, mlbs: ['MLB1'] }), L({ codigo: 'x', saldo: 2, custo: 10, mlbs: ['MLB1'] })]);
    expect(r.valor_total_brl).toBe(20);
  });

  it('parados: top 20 por valor, desempate por SKU', () => {
    const linhas = Array.from({ length: 25 }, (_, i) => L({ codigo: `s${String(i).padStart(2, '0')}`, saldo: 1, custo: i + 1 }));
    const u = Object.fromEntries(linhas.map((l) => [l.codigo, dias(60)]));
    const r = V(linhas, u);
    expect(r.parados).toHaveLength(20);
    expect(r.parados[0].codigo).toBe('s24');
    expect(r.parados[19].codigo).toBe('s05');
    expect(r.valor_parado_brl).toBe(325); // soma de todos (1..25), não só dos 20 listados
  });
});

// ---- Reposição (Emenda 9) ----
import type { DadosReposicao } from '../../reposicao/dados.ts';
import type { PedidoDTO } from '../../reposicao/tipos.ts';
import type { SugestaoSku } from '../../reposicao/calculo.ts';

const HOJE = '2026-12-16';
const sug = (o: Partial<SugestaoSku> & { codigo: string; codigoPai: string }): SugestaoSku => ({
  propria: 1, diasDisponiveis: 30, unidades: 10, w: 1, usada: 1, picoLimitadoEm: [], vendasEmOferta: 0,
  estoqueHoje: 5, v: 1, aCaminho: 0, chegaEm: null, diasDeEstoque: 5, pedirAntesMultiplo: 0, pedir: 0,
  urgencia: 'em_dia', poucoHistorico: false, completarGrade: 0, ...o,
});
const ped = (o: Partial<PedidoDTO>): PedidoDTO => ({
  id: 'x', fornecedor: { id: 'f1', nome: 'Fornecedor Secreto', cnpj: '12345678000199' }, status: 'enviado', previstoPara: '2026-12-10',
  atrasado: true, salvoPor: 'u1', salvoEm: null, aprovadoPor: 'u2', enviadoEm: null, alteradoPor: 'u3', alteradoEm: null,
  itens: [{ codigo: 'A1', codigoPai: 'A', quantidade: 10, sugerida: null, recebida: 0, encerrado: false, codigoFornecedor: 'CPROD-9' }], ...o,
});
/** Famílias: A ruptura pedir 5; B pedir_agora pedir 3 (valor maior); C em_dia sem pedir; D vai_faltar pedir 2; kit sem tela. */
const dados = (pedidos: PedidoDTO[] = [ped({})]): DadosReposicao => {
  const skus = [
    sug({ codigo: 'A1', codigoPai: 'A', urgencia: 'ruptura', pedir: 5, aCaminho: 10, chegaEm: '2026-12-20', poucoHistorico: true, estoqueHoje: 0 }),
    sug({ codigo: 'B1', codigoPai: 'B', urgencia: 'pedir_agora', pedir: 3 }),
    sug({ codigo: 'C1', codigoPai: 'C', urgencia: 'em_dia', pedir: 0 }),
    sug({ codigo: 'D1', codigoPai: 'D', urgencia: 'vai_faltar', pedir: 2 }),
    sug({ codigo: 'KIT', codigoPai: 'A', urgencia: 'ruptura', pedir: 9 }),
  ];
  const pais = ['A', 'B', 'C', 'D'];
  return {
    config: { prazo: 20, cobertura: 45 },
    entrada: {} as never,
    skus: [...skus.slice(0, 4)].map((x) => ({ codigo: x.codigo, codigoPai: x.codigoPai, cor: 'Azul', corHex: null, tamanho: 'M', custo: 10, preco: 50, naoReporId: null })),
    familias: pais.map((p) => ({ codigoPai: p, nome: `Fam ${p}`, fornecedor: { id: 'f1', nome: 'Fornecedor Secreto' }, multiplo: 1 })),
    naoRepor: [], pedidos,
    // resultado vem à parte (calcularReposicao); o teste injeta
    ...({ __skus: skus } as object),
  } as DadosReposicao;
};
const resultadoDe = (d: DadosReposicao) => {
  const skus = (d as unknown as { __skus: SugestaoSku[] }).__skus;
  const pais = [...new Set(skus.map((x) => x.codigoPai))];
  return {
    skus, pctEstimadoPelaFamilia: 0,
    familias: pais.map((p) => ({
      codigoPai: p, tendencia: null, urgencia: 'em_dia' as const,
      pedir: skus.filter((x) => x.codigoPai === p && x.codigo !== 'KIT').reduce((a, x) => a + x.pedir, 0), pedirAntesMultiplo: 0,
    })),
  };
};
const rep = (o: { modulo?: boolean; d?: DadosReposicao | { semConfig: true }; cursor?: string | null; urgencia?: string | null; org?: string } = {}) => {
  const lerDados = vi.fn(async () => o.d ?? dados());
  const r = estoqueReposicao(o.cursor ?? null, o.urgencia ?? null, {
    moduloLigado: async () => o.modulo ?? true, lerDados, calcular: (d) => resultadoDe(d),
  }, { orgId: o.org ?? 'org-1', hoje: HOJE });
  return { r, lerDados };
};

describe('estoqueReposicao', () => {
  it('ordem da tela; por padrão só famílias com pedir > 0; kit fora', async () => {
    const r = await rep().r;
    expect(r).toMatchObject({ estado: 'ok', saldo_origem: 'casa', proximo_cursor: null });
    const f = (r as { familias: { codigo_pai: string; urgencia: string; skus: { codigo: string }[] }[] }).familias;
    expect(f.map((x) => x.codigo_pai)).toEqual(['A', 'D', 'B']); // ruptura, vai_faltar, pedir_agora; C (pedir 0) fora
    expect(f[0].skus.map((x) => x.codigo)).toEqual(['A1']);
  });
  it('campos do SKU mapeados; atrasado vem do pedido enviado/parcial vencido', async () => {
    const r = await rep().r as { familias: { skus: Record<string, unknown>[] }[] };
    expect(r.familias[0].skus[0]).toEqual({
      codigo: 'A1', cor: 'Azul', tamanho: 'M', saldo: 0, pedir: 5, cobertura_alvo_dias: 45,
      a_caminho: 10, proxima_chegada: '2026-12-20', atrasado: true, pouco_historico: true,
    });
    expect(r.familias[1].skus[0]).toMatchObject({ codigo: 'D1', atrasado: false, a_caminho: 0, proxima_chegada: null });
  });
  it('pedido não atrasado (ou item encerrado/recebido) não marca atrasado', async () => {
    const enc = ped({ itens: [{ codigo: 'A1', codigoPai: 'A', quantidade: 10, sugerida: null, recebida: 10, encerrado: false, codigoFornecedor: null }] });
    for (const p of [ped({ atrasado: false }), enc]) {
      const r = await rep({ d: dados([p]) }).r as { familias: { skus: { atrasado: boolean }[] }[] };
      expect(r.familias[0].skus[0].atrasado).toBe(false);
    }
  });
  it('urgencia filtra (inclui família sem pedir); desconhecida → argumento_invalido', async () => {
    const c = await rep({ urgencia: 'em_dia' }).r as { familias: { codigo_pai: string }[] };
    expect(c.familias.map((x) => x.codigo_pai)).toEqual(['C']);
    const { r, lerDados } = rep({ urgencia: 'urgentissimo' });
    expect(await r).toEqual({ estado: 'argumento_invalido' });
    expect(lerDados).not.toHaveBeenCalled();
  });
  it('sem módulo → modulo_desligado sem chamar lerDados; semConfig → sem_configuracao', async () => {
    const a = rep({ modulo: false });
    expect(await a.r).toEqual({ estado: 'modulo_desligado' });
    expect(a.lerDados).not.toHaveBeenCalled();
    expect(await rep({ d: { semConfig: true } }).r).toEqual({ estado: 'sem_configuracao' });
  });
  it('nada sensível na resposta', async () => {
    const t = JSON.stringify(await rep().r);
    expect(t).not.toMatch(/cnpj|cprod|criado_por|salvo|aprovado|alterado|fornecedor|12345678000199|Secreto|CPROD/i);
  });
  it('cursor: paginação por posição, amarrado à org e à urgência; inválido → cursor_invalido', async () => {
    // 25 famílias com pedir
    const skus = Array.from({ length: 25 }, (_, i) => sug({ codigo: `S${i}`, codigoPai: `P${String(i).padStart(2, '0')}`, urgencia: 'pedir_agora', pedir: 1 }));
    const d = {
      ...dados(), skus: skus.map((x) => ({ codigo: x.codigo, codigoPai: x.codigoPai, cor: null, corHex: null, tamanho: null, custo: 1, preco: 1, naoReporId: null })),
      familias: skus.map((x) => ({ codigoPai: x.codigoPai, nome: x.codigoPai, fornecedor: { id: null, nome: '' }, multiplo: 1 })), __skus: skus,
    } as unknown as DadosReposicao;
    const p1 = await rep({ d }).r as { familias: unknown[]; proximo_cursor: string };
    expect(p1.familias).toHaveLength(20);
    expect(p1.proximo_cursor).toEqual(expect.any(String));
    const p2 = await rep({ d, cursor: p1.proximo_cursor }).r as { familias: unknown[]; proximo_cursor: string | null };
    expect(p2.familias).toHaveLength(5);
    expect(p2.proximo_cursor).toBeNull();
    expect(await rep({ d, cursor: p1.proximo_cursor, org: 'outra' }).r).toEqual({ estado: 'cursor_invalido' });
    expect(await rep({ d, cursor: p1.proximo_cursor, urgencia: 'ruptura' }).r).toEqual({ estado: 'cursor_invalido' });
    expect(await rep({ d, cursor: 'lixo!' }).r).toEqual({ estado: 'cursor_invalido' });
  });
});
