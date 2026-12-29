import { describe, expect, it } from 'vitest';
import type { ProdutoEstoqueResumo } from '@/lib/produtos-saldo';
import {
  CONFIG_PADRAO_ESTOQUE, casaProdutoEstoque, chaveConfigEstoque, contagensEstoque, escreverEstadoEstoque,
  alternarOrdem, lerEstadoEstoque, normalizarConfigEstoque, ordenarProdutos, type CtxEstoque, type EstadoEstoque,
} from '@/lib/estoque-url';

function produto(codigoPai: string, o: Partial<ProdutoEstoqueResumo> = {}): ProdutoEstoqueResumo {
  return {
    codigoPai, nomePai: `Produto ${codigoPai}`, descricaoPai: null, capaStoragePath: null, capaMlPictureId: null,
    fornecedor: 'F1', unidade: 'UN', origem: 'nacional', mlItemId: null, criadoEm: '2026-08-01T10:00:00Z',
    saldoTotal: 5, qtdSkus: 1, skuUnico: codigoPai, gtins: [], codigos: [codigoPai], cores: [], nomes: [], temTamanho: false,
    ncm: '39269090', cest: null, origemNfe: 0, fci: null, tributacaoIcms: '102', tributacaoIcmsRegime: 'simples', canInvoice: true,
    ...o,
  };
}
// A: sem estoque, publicado, F1. B: com estoque, não publicado, F2. C: sem estoque, não publicado, sem fornecedor.
const LISTA = [
  produto('A', { saldoTotal: 0, mlItemId: 'MLB1' }),
  produto('B', { fornecedor: 'F2' }),
  produto('C', { saldoTotal: 0, fornecedor: null }),
];
const CTX: CtxEstoque = { canais: new Map(), regimeOrg: 'simples', fiscal: true, divergentes: new Set() };
const SEM_CANAIS: CtxEstoque = { ...CTX, canais: undefined };
const vazio = lerEstadoEstoque(new URLSearchParams());
const est = (q: string) => lerEstadoEstoque(new URLSearchParams(q));
const codigos = (e: EstadoEstoque, ctx = CTX) => LISTA.filter((p) => casaProdutoEstoque(p, e, ctx)).map((p) => p.codigoPai);

describe('estoque-url', () => {
  it('escreve só o que difere do padrão e preserva view e q; inválido some', () => {
    const e = est('situacao=sem-estoque&situacao=marte&nao=situacao&ord=recente&ord=x');
    expect(e).toEqual({ filtros: { situacao: { valores: ['sem-estoque'], negar: true }, fornecedor: null }, ord: 'recente' });
    expect(escreverEstadoEstoque(new URLSearchParams('view=v&q=x&ord=saldo-asc'), e).toString())
      .toBe('view=v&q=x&situacao=sem-estoque&nao=situacao&ord=recente');
    expect(escreverEstadoEstoque(new URLSearchParams('q=x'), vazio).toString()).toBe('q=x');
  });

  it('situação em OU, não é, fornecedor com null passando no não é', () => {
    expect(codigos(est('situacao=sem-estoque&situacao=nao-publicado'))).toEqual(['A', 'B', 'C']);
    expect(codigos(est('situacao=sem-estoque'))).toEqual(['A', 'C']);
    expect(codigos(est('situacao=nao-publicado'))).toEqual(['B', 'C']);
    expect(codigos(est('situacao=sem-estoque&nao=situacao'))).toEqual(['B']);
    expect(codigos(est('fornecedor=F1&nao=fornecedor'))).toEqual(['B', 'C']);
  });

  it('nao-publicado sem canais é tirado da faceta, não vira casa=false (é e não é)', () => {
    expect(codigos(est('situacao=nao-publicado'), SEM_CANAIS)).toEqual(['A', 'B', 'C']);
    expect(codigos(est('situacao=nao-publicado&nao=situacao'), SEM_CANAIS)).toEqual(['A', 'B', 'C']);
    expect(codigos(est('situacao=sem-estoque&situacao=nao-publicado'), SEM_CANAIS)).toEqual(['A', 'C']);
  });

  it('diferente-ml casa só os produtos do conjunto (é e não é), e a contagem acompanha', () => {
    const ctx: CtxEstoque = { ...CTX, divergentes: new Set(['B']) };
    expect(codigos(est('situacao=diferente-ml'), ctx)).toEqual(['B']);
    expect(codigos(est('situacao=diferente-ml&nao=situacao'), ctx)).toEqual(['A', 'C']);
    expect(contagensEstoque(LISTA, vazio, ctx).situacao.get('diferente-ml')).toBe(1);
  });

  it('diferente-ml carregando ou com erro fica suspenso: não esvazia a lista nem conta', () => {
    const ctx: CtxEstoque = { ...CTX, divergentes: undefined };
    expect(codigos(est('situacao=diferente-ml'), ctx)).toEqual(['A', 'B', 'C']);
    expect(codigos(est('situacao=diferente-ml&nao=situacao'), ctx)).toEqual(['A', 'B', 'C']);
    expect(contagensEstoque(LISTA, vazio, ctx).situacao.has('diferente-ml')).toBe(false);
    // A URL (e portanto a view salva) continua com o valor.
    const e = est('situacao=diferente-ml');
    expect(escreverEstadoEstoque(new URLSearchParams(), e).toString()).toBe('situacao=diferente-ml');
    expect(normalizarConfigEstoque({ q: 'situacao=diferente-ml' }).q).toBe('situacao=diferente-ml');
  });

  it('fiscal-pendente: ignorado sem módulo e com regime carregando', () => {
    const pend = produto('P', { ncm: null, canInvoice: true });
    const so = (ctx: CtxEstoque) => [pend, LISTA[1]].filter((p) => casaProdutoEstoque(p, est('situacao=fiscal-pendente'), ctx)).map((p) => p.codigoPai);
    expect(so(CTX)).toEqual(['P']);
    expect(so({ ...CTX, regimeOrg: undefined })).toEqual(['P', 'B']);
    expect(so({ ...CTX, fiscal: false })).toEqual(['P', 'B']);
  });

  it('contagens por produto excluem a própria faceta; situação indisponível não conta', () => {
    const c = contagensEstoque(LISTA, est('fornecedor=F1&fornecedor=F2&situacao=sem-estoque'), CTX);
    expect(Object.fromEntries(c.situacao)).toEqual({ 'sem-estoque': 1, 'nao-publicado': 1 }); // A, B
    expect(Object.fromEntries(c.fornecedor)).toEqual({ F1: 1 }); // só A e C passam; C sem fornecedor
    const s = contagensEstoque(LISTA, vazio, SEM_CANAIS);
    expect(s.situacao.has('nao-publicado')).toBe(false);
    expect(Object.fromEntries(contagensEstoque(LISTA, est('situacao=nao-publicado'), SEM_CANAIS).fornecedor)).toEqual({ F1: 1, F2: 1 });
  });

  it('config: leitura tolerante e chave canônica independe da ordem', () => {
    expect(normalizarConfigEstoque(42)).toEqual(CONFIG_PADRAO_ESTOQUE);
    const a = normalizarConfigEstoque({ q: 'fornecedor=B&fornecedor=A&ord=lixo', exibicao: CONFIG_PADRAO_ESTOQUE.exibicao });
    expect(a.q).toBe('fornecedor=B&fornecedor=A');
    expect(chaveConfigEstoque(a)).toBe(chaveConfigEstoque({ ...a, q: 'fornecedor=A&fornecedor=B' }));
    expect(chaveConfigEstoque(a)).not.toBe(chaveConfigEstoque(CONFIG_PADRAO_ESTOQUE));
  });

  it('ordenação por coluna: asc/desc, empate pelo nome, canais pela quantidade; saldo-asc antigo vira saldo', () => {
    const l = [
      produto('X', { nomePai: 'Beta', saldoTotal: 3, qtdSkus: 2 }),
      produto('Y', { nomePai: 'Alfa', saldoTotal: 3, qtdSkus: 5 }),
      produto('Z', { nomePai: 'Gama', saldoTotal: 1, qtdSkus: 1 }),
    ];
    const cods = (o: Parameters<typeof ordenarProdutos>[1], canais?: (p: ProdutoEstoqueResumo) => string[]) =>
      ordenarProdutos(l, o, canais).map((p) => p.codigoPai);
    expect(cods('saldo')).toEqual(['Z', 'Y', 'X']); // 3 = 3 → Alfa antes de Beta
    expect(cods('-saldo')).toEqual(['Y', 'X', 'Z']);
    expect(cods('-skus')).toEqual(['Y', 'X', 'Z']);
    expect(cods('-nome')).toEqual(['Z', 'X', 'Y']);
    expect(cods('-canais', (p) => (p.codigoPai === 'Z' ? ['ml', 'shopee'] : []))).toEqual(['Z', 'Y', 'X']);
    expect(alternarOrdem('saldo', 'saldo')).toBe('-saldo');
    expect(alternarOrdem('-saldo', 'saldo')).toBe('saldo');
    expect(alternarOrdem('-saldo', 'skus')).toBe('skus');
    expect(est('ord=saldo-asc').ord).toBe('saldo');
    expect(est('ord=-canais').ord).toBe('-canais');
    expect(est('ord=-recente').ord).toBe('nome');
  });
});
