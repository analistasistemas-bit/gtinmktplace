import { describe, expect, it } from 'vitest';
import { metricas, somarAcumuladores, type LinhaSku } from '@/lib/vendas-sku';
import { normalizarParaBusca } from '@/lib/texto';
import {
  CONFIG_PADRAO_SKU, casaLinhaSku, chaveConfigSku, contagensSku, escreverEstadoSku, lerEstadoSku, normalizarConfigSku,
  type EstadoSku,
} from '@/lib/vendas-sku-url';

function linha(codigo: string, o: { familia: string | null; fornecedor: string | null; origem?: 'nacional' | 'importado' | null; custo?: 'sem' | 'parcial' }): LinhaSku {
  const acc = somarAcumuladores([]);
  acc.bruto = 100; acc.unidades = 1; acc.pedidos = 1; acc.liquido = 80;
  if (o.custo !== 'sem') { acc.itensComCusto = 1; acc.unidadesComCusto = 1; acc.custo = 50; acc.liquidoComCusto = 80; acc.brutoComCusto = 100; }
  if (o.custo) acc.itensSemCusto = 1;
  return { codigo, titulo: `Produto ${codigo}`, imagemPath: null, codigoPai: o.familia ?? '', nomeFamilia: o.familia,
    fornecedor: o.fornecedor, origem: o.origem ?? null, ehKit: false, estoque: 0, primeiraVenda: null, acc, m: metricas(acc), pedidoChaves: ['1'] };
}
// 4 SKUs: 2 famílias, 1 sem fornecedor, 1 sem custo, 1 parcial.
const LINHAS = [
  linha('A1', { familia: 'Blusa', fornecedor: 'F1', origem: 'nacional' }),
  linha('A2', { familia: 'Blusa', fornecedor: 'F2', origem: 'importado', custo: 'sem' }),
  linha('B1', { familia: 'Saia', fornecedor: null, origem: 'nacional', custo: 'parcial' }),
  linha('B2', { familia: 'Saia', fornecedor: 'F1', origem: 'nacional' }),
];
const vazio: EstadoSku = lerEstadoSku(new URLSearchParams());
const codigos = (e: EstadoSku, q = '') => LINHAS.filter((l) => casaLinhaSku(l, e, normalizarParaBusca(q))).map((l) => l.codigo);

describe('vendas-sku-url', () => {
  it('escreve só o que difere do padrão e preserva view, período e aba', () => {
    const e: EstadoSku = { ...vazio, filtros: { familia: { valores: ['A', 'B'], negar: true } }, abc: 'bruto', ord: 'bruto' };
    const out = escreverEstadoSku(new URLSearchParams('aba=sku&dias=30&view=v1&q=x'), e);
    expect(out.toString()).toBe('aba=sku&dias=30&view=v1&q=x&familia=A&familia=B&nao=familia&abc=bruto&ord=bruto');
    expect(lerEstadoSku(out)).toEqual({ ...e, filtros: { familia: { valores: ['A', 'B'], negar: true }, fornecedor: null, origem: null } });
    expect(escreverEstadoSku(new URLSearchParams('aba=sku'), vazio).toString()).toBe('aba=sku');
  });

  it('valor inválido é ignorado; nao só vale para faceta com valor', () => {
    const e = lerEstadoSku(new URLSearchParams('origem=marte&abc=x&ord=y&nao=fornecedor&semcusto=2'));
    expect(e).toEqual(vazio);
    expect(escreverEstadoSku(new URLSearchParams(), e).toString()).toBe('');
  });

  it('predicado: facetas, não é com null passando, Só sem custo e busca', () => {
    expect(codigos({ ...vazio, filtros: { familia: { valores: ['Blusa'] } } })).toEqual(['A1', 'A2']);
    expect(codigos({ ...vazio, filtros: { fornecedor: { valores: ['F1'], negar: true } } })).toEqual(['A2', 'B1']);
    expect(codigos({ ...vazio, semCusto: true })).toEqual(['A2', 'B1']);
    expect(codigos(vazio, 'produto b2')).toEqual(['B2']);
  });

  it('contagens por SKU excluem só a própria faceta e respeitam os outros filtros', () => {
    const e: EstadoSku = { ...vazio, filtros: { familia: { valores: ['Saia'] }, fornecedor: { valores: ['F1'] } } };
    const c = contagensSku(LINHAS, e, '');
    expect(Object.fromEntries(c.familia)).toEqual({ Blusa: 1, Saia: 1 }); // só fornecedor F1
    expect(Object.fromEntries(c.fornecedor)).toEqual({ F1: 1 }); // só Saia (B1 sem fornecedor não conta)
    expect(Object.fromEntries(c.origem)).toEqual({ nacional: 1 });
    const comAgrupar = contagensSku(LINHAS, { ...e, agrupar: true }, '');
    expect(comAgrupar).toEqual(c);
    expect(Object.fromEntries(contagensSku(LINHAS, { ...vazio, semCusto: true }, 'a2').familia)).toEqual({ Blusa: 1 });
  });

  it('config: leitura tolerante e chave canônica independe da ordem dos valores', () => {
    expect(normalizarConfigSku('lixo')).toEqual(CONFIG_PADRAO_SKU);
    const a = normalizarConfigSku({ q: 'familia=B&familia=A&origem=marte', exibicao: CONFIG_PADRAO_SKU.exibicao });
    expect(a.q).toBe('familia=B&familia=A');
    const b = { ...a, q: 'familia=A&familia=B' };
    expect(chaveConfigSku(a)).toBe(chaveConfigSku(b));
    expect(chaveConfigSku(a)).not.toBe(chaveConfigSku(CONFIG_PADRAO_SKU));
  });
});
