// Popover do Kit Virtual em Publicados: kits de um produto e componentes de um kit.
import { describe, it, expect } from 'vitest';
import {
  kitsVirtuaisDoProduto, componentesDoKitVirtual, dadosDoComponente,
  type PublicadoItem, type ComponenteKitVirtual,
} from '../publicados';

const item = (codigoPai: string, extra: Partial<PublicadoItem> = {}): PublicadoItem => ({
  familiaId: codigoPai, codigoPai, gtin: null, titulo: codigoPai, fornecedor: null, tipo: null,
  categoria: null, precoPublicacao: 10, precoPublicacaoMax: 10, descricao: null,
  mlItemId: `MLB-${codigoPai}`, mlPermalink: null, publicadoEm: null, ...extra,
});
const comp = (codigoPai: string | null, extra: Partial<ComponenteKitVirtual> = {}): ComponenteKitVirtual => ({
  codigoPai, codigo: codigoPai ? `${codigoPai}01` : 'EXT', quantidade: 1, userProductId: null, itemExternoId: null, ...extra,
});
const kit = (id: string, titulo: string, itens: ComponenteKitVirtual[]): PublicadoItem =>
  item(`kit-virtual:${id}`, {
    titulo, ehKitVirtual: true, kitVirtualId: id, mlItemId: `MLBK${id}`,
    kitVirtualComponentes: itens.map((c) => c.codigoPai).filter((c): c is string => !!c),
    kitVirtualItens: itens,
  });

describe('kitsVirtuaisDoProduto', () => {
  it('lista cada kit uma vez, por título, somando a quantidade do produto no kit', () => {
    const kB = kit('2', 'Kit B', [comp('A', { quantidade: 2 }), comp('A', { codigo: 'A02', quantidade: 1 }), comp('X')]);
    const kA = kit('1', 'Kit A', [comp('A'), comp('Y')]);
    const outro = kit('3', 'Kit C', [comp('Y')]);
    const r = kitsVirtuaisDoProduto([item('A'), kB, kA, outro], 'A');
    expect(r.map((x) => [x.kit.titulo, x.quantidade])).toEqual([['Kit A', 1], ['Kit B', 3]]);
  });

  it('produto sem kit → lista vazia', () => {
    expect(kitsVirtuaisDoProduto([item('A')], 'A')).toEqual([]);
  });
});

describe('componentesDoKitVirtual', () => {
  it('casa o destino pelo MLB exato, inclusive SKU de família UP', () => {
    const up = item('A', { mlItemId: 'MLB1', mlItemIdsUP: ['MLB1', 'MLB2'] });
    const k = kit('1', 'Kit', [comp('A', { itemExternoId: 'MLB2' })]);
    expect(componentesDoKitVirtual([up, k], k)[0].destino).toBe(up);
  });

  it('sem MLB, cai no código pai; ignora kits, incompletas e outro canal', () => {
    const incompleta = item('A', { mlItemId: 'MLBI', publicacaoIncompleta: true });
    const shopee = item('A', { mlItemId: 'SHP', canal: 'shopee' });
    const ml = item('A', { mlItemId: 'MLBOK' });
    const k = kit('1', 'Kit', [comp('A')]);
    expect(componentesDoKitVirtual([incompleta, shopee, k, ml], k)[0].destino).toBe(ml);
  });

  it('MLB do componente sem linha na tela não cai em outro anúncio do mesmo código', () => {
    const outro = item('A', { mlItemId: 'MLB-OUTRO' });
    const k = kit('1', 'Kit', [comp('A', { itemExternoId: 'MLB-SUMIU' })]);
    expect(componentesDoKitVirtual([outro, k], k)[0].destino).toBeNull();
  });

  it('componente fora do PubliAI (sem código ou sem anúncio) → destino null, na ordem do kit', () => {
    const k = kit('1', 'Kit', [comp('A'), comp(null), comp('SUMIU')]);
    const r = componentesDoKitVirtual([item('A'), k], k);
    expect(r.map((c) => [c.componente.codigo, c.destino?.codigoPai ?? null])).toEqual([
      ['A01', 'A'], ['EXT', null], ['SUMIU01', null],
    ]);
  });

  it('mesmo código com SKUs distintos fica em linhas separadas', () => {
    const k = kit('1', 'Kit', [comp('A', { codigo: 'A01', itemExternoId: 'MLB1' }), comp('A', { codigo: 'A02', itemExternoId: 'MLB2' })]);
    const up = item('A', { mlItemId: 'MLB1', mlItemIdsUP: ['MLB1', 'MLB2'] });
    const r = componentesDoKitVirtual([up, k], k);
    expect(r.map((c) => c.componente.codigo)).toEqual(['A01', 'A02']);
    expect(new Set(r.map((c) => c.chave)).size).toBe(2);
  });
});

describe('dadosDoComponente', () => {
  const aoVivo = new Map([['MLB2', { status: 'pausado' as const, estoque: 0, precoAtual: 30, listingType: 'premium' as const }]]);

  it('usa o status ao vivo do MLB exato do SKU', () => {
    const up = item('A', { mlItemId: 'MLB1', mlItemIdsUP: ['MLB1', 'MLB2'], status: 'ativo', estoque: 50 });
    expect(dadosDoComponente(comp('A', { itemExternoId: 'MLB2' }), up, aoVivo)).toEqual(aoVivo.get('MLB2'));
  });

  it('sem dado ao vivo do SKU: linha de MLB único empresta o seu; linha agregada não mostra números', () => {
    const unico = item('A', { status: 'ativo', estoque: 7, precoAtual: 20, listingType: 'classico' });
    expect(dadosDoComponente(comp('A'), unico, new Map())).toEqual({ status: 'ativo', estoque: 7, precoAtual: 20, listingType: 'classico' });
    const up = item('A', { mlItemIdsUP: ['MLB1', 'MLB2'], status: 'ativo', estoque: 50 });
    expect(dadosDoComponente(comp('A'), up, new Map())).toBeNull();
    expect(dadosDoComponente(comp('A'), null, new Map())).toBeNull();
  });
});
