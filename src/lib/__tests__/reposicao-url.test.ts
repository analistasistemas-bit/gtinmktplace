// ADR-0219 F6: estado da Reposição › Sugestões na URL, recorte e views.
import { describe, expect, it } from 'vitest';
import type { FamiliaVisao, SkuVisao } from '@/hooks/useReposicao';
import {
  chaveConfigReposicao, configDoEstadoReposicao, escreverEstadoReposicao, lerEstadoReposicao, normalizarConfigReposicao,
  opcoesFornecedor, recorteReposicao, SEM_FORNECEDOR, type EstadoReposicao,
} from '@/lib/reposicao-url';
import { estiloGridReposicao, REGISTRO_REPOSICAO } from '@/lib/reposicao-colunas';

type U = FamiliaVisao['urgencia'];
const sku = (urgencia: U, cor: string | null = null): SkuVisao =>
  ({ urgencia, tela: { codigo: `${urgencia}-${cor}`, cor }, sug: {}, pedidos: [], naoReporEscopo: null } as unknown as SkuVisao);
function fam(p: Partial<FamiliaVisao> & { codigoPai: string; skus: SkuVisao[] }): FamiliaVisao {
  return {
    nome: p.codigoPai, fornecedor: { id: null, nome: 'Forn A' }, multiplo: 1, urgencia: 'em_dia', tendencia: null,
    pedir: 0, pedirAntesMultiplo: 0, valor: 0, vendaPerdidaDia: 0, diasDeEstoque: null, aCaminho: 0, chegaEm: null,
    temGrade: false, naoReporFamiliaId: null, coresMarcadas: [], ...p,
  } as FamiliaVisao;
}
const e = (q: string) => lerEstadoReposicao(new URLSearchParams(q));
const ids = (fs: FamiliaVisao[]) => fs.map((f) => f.codigoPai);
const rec = (fs: FamiliaVisao[], q = '', busca = '', fixos: string[] = []) => recorteReposicao(fs, e(q), busca, new Set(fixos));

// RUP: ruptura + vai faltar; VAI: vai faltar; EMC: em dia COM compra; EMD: em dia sem nada; FORA: marca de produto.
const RUP = fam({ codigoPai: 'RUP', urgencia: 'ruptura', pedir: 0, skus: [sku('ruptura'), sku('vai_faltar')] });
const VAI = fam({ codigoPai: 'VAI', urgencia: 'vai_faltar', pedir: 5, fornecedor: { id: null, nome: 'Forn B' }, skus: [sku('vai_faltar')] });
const EMC = fam({ codigoPai: 'EMC', urgencia: 'em_dia', pedir: 3, skus: [sku('em_dia')] });
const EMD = fam({ codigoPai: 'EMD', urgencia: 'em_dia', pedir: 0, fornecedor: { id: null, nome: ' ' }, skus: [sku('em_dia')] });
const FORA = fam({ codigoPai: 'FORA', urgencia: 'em_dia', pedir: 0, naoReporFamiliaId: 'n1', skus: [sku('em_dia')] });
const TODAS = [RUP, VAI, EMC, EMD, FORA];

describe('reposicao-url: URL e legado', () => {
  it('sem parâmetro = tela de hoje (padrão "precisa"): esconde em dia sem compra e fora de linha', () => {
    expect(ids(rec(TODAS).familias)).toEqual(['RUP', 'VAI', 'EMC']);
  });

  it('links do Telegram (?urgencia=ruptura|vai_faltar|pedir_agora) já são a faceta', () => {
    expect(e('urgencia=ruptura').filtros.urgencia).toEqual({ valores: ['ruptura'] });
    expect(ids(rec(TODAS, 'urgencia=vai_faltar').familias)).toEqual(['RUP', 'VAI']);
    expect(e('urgencia=pedir_agora').filtros.urgencia).toEqual({ valores: ['pedir_agora'] });
  });

  it('legado: precisa some, comprar vira o atalho, inválido some; ida e volta é estável', () => {
    expect(e('urgencia=precisa')).toEqual(e(''));
    const c = e('urgencia=comprar&urgencia=ruptura');
    expect([c.comprar, c.filtros.urgencia]).toEqual([true, { valores: ['ruptura'] }]);
    expect(e('urgencia=xx&fornecedor=A').filtros.urgencia).toBeNull();
    const s = escreverEstadoReposicao(new URLSearchParams('q=a&produto=P&view=v1&urgencia=comprar'), c);
    expect(s.toString()).toBe('q=a&produto=P&view=v1&urgencia=ruptura&comprar=1');
    expect(e(s.toString())).toEqual(c);
  });

  it('switches e "não é" na URL', () => {
    const x = e('fornecedor=A&nao=fornecedor&emdia=1&fora=1');
    expect(x).toEqual({ filtros: { urgencia: null, fornecedor: { valores: ['A'], negar: true } }, comprar: false, emdia: true, fora: true });
  });
});

describe('reposicao-url: recorte', () => {
  it('urgência multi-SKU: "é Ruptura, Vai faltar" casa por qualquer SKU; "não é Ruptura" tira RUP', () => {
    expect(ids(rec(TODAS, 'urgencia=ruptura').familias)).toEqual(['RUP']);
    expect(ids(rec(TODAS, 'urgencia=ruptura&nao=urgencia').familias)).toEqual(['VAI', 'EMC']);
  });

  it('"é Em dia" = pill (inclui em dia com compra) e isenta do oculto; switch Mostrar em dia revela EMD', () => {
    expect(ids(rec(TODAS, 'urgencia=em_dia').familias)).toEqual(['EMC', 'EMD']);
    expect(ids(rec(TODAS, 'emdia=1').familias)).toEqual(['RUP', 'VAI', 'EMC', 'EMD']);
    expect(ids(rec(TODAS, 'urgencia=em_dia&comprar=1').familias)).toEqual(['EMC']);
  });

  it('comprar = pedir > 0', () => {
    expect(ids(rec(TODAS, 'comprar=1').familias)).toEqual(['VAI', 'EMC']);
  });

  it('fornecedor: vazio/espaço é "Sem fornecedor"; "não é" funciona', () => {
    expect(ids(rec(TODAS, `fornecedor=${SEM_FORNECEDOR}&emdia=1`).familias)).toEqual(['EMD']);
    expect(ids(rec(TODAS, 'fornecedor=Forn+A&nao=fornecedor').familias)).toEqual(['VAI']);
  });

  it('fora de linha: oculto por padrão; fora=1 mostra qualquer que seja urgência/comprar, respeitando fornecedor e busca', () => {
    expect(ids(rec(TODAS, 'fora=1&urgencia=ruptura').familias)).toEqual(['RUP', 'FORA']);
    expect(ids(rec(TODAS, 'fora=1&comprar=1&fornecedor=Forn+B').familias)).toEqual(['VAI']);
    expect(ids(rec(TODAS, 'fora=1', 'nada').familias)).toEqual([]);
  });

  it('cor fora de linha (família ainda visível) entra pela consulta com fora=1', () => {
    const COR = fam({ codigoPai: 'COR', urgencia: 'em_dia', skus: [sku('em_dia', 'Azul'), sku('em_dia', 'Preto')], coresMarcadas: ['Azul'] });
    expect(ids(rec([COR]).familias)).toEqual([]);
    expect(ids(rec([COR], 'fora=1&urgencia=ruptura').familias)).toEqual(['COR']);
  });

  it('fixos (produto/expandida) ficam mesmo sem casar, mas a barreira de fora de linha vence; não contam', () => {
    const r = rec(TODAS, 'urgencia=ruptura', '', ['EMD', 'FORA']);
    expect(ids(r.familias)).toEqual(['RUP', 'EMD']);
    expect(r.contagens.fornecedor.get('__sem__')).toBeUndefined();
    expect(ids(rec(TODAS, 'fora=1&urgencia=ruptura', '', ['FORA']).familias)).toEqual(['RUP', 'FORA']);
  });

  it('busca: nome, código pai e código do SKU', () => {
    expect(ids(rec(TODAS, '', 'vai').familias)).toEqual(['RUP', 'VAI']); // código do SKU "vai_faltar-null" em RUP
    expect(ids(rec(TODAS, '', 'emc').familias)).toEqual(['EMC']);
  });

  it('contagens por família, sem a própria faceta, com oculto e barreira; em_dia conta mesmo com o switch desligado', () => {
    const r = rec(TODAS, 'urgencia=ruptura&fornecedor=Forn+A');
    expect(Object.fromEntries(r.contagens.urgencia)).toEqual({ ruptura: 1, vai_faltar: 1, em_dia: 1 });
    expect(Object.fromEntries(r.contagens.fornecedor)).toEqual({ 'Forn A': 1 });
    expect(rec(TODAS).contagens.urgencia.get('em_dia')).toBe(2); // EMC + EMD (FORA fica na barreira)
  });
});

describe('reposicao-url: opções e views', () => {
  it('fornecedores da visão inteira ∪ URL; vazio vira Sem fornecedor', () => {
    expect(opcoesFornecedor(TODAS, e('fornecedor=Sumiu'))).toEqual(['Forn A', 'Forn B', 'Sumiu', SEM_FORNECEDOR]);
  });

  it('config guarda o estado; chave ignora ordem; JSON estranho vira Padrão; q e produto ficam fora', () => {
    const est: EstadoReposicao = e('urgencia=vai_faltar&urgencia=ruptura&comprar=1&fora=1');
    const cfg = configDoEstadoReposicao(est, REGISTRO_REPOSICAO.padrao);
    expect(cfg.q).toBe('urgencia=vai_faltar&urgencia=ruptura&comprar=1&fora=1');
    const outra = configDoEstadoReposicao(e('fora=1&comprar=1&urgencia=ruptura&urgencia=vai_faltar'), REGISTRO_REPOSICAO.padrao);
    expect(chaveConfigReposicao(cfg)).toBe(chaveConfigReposicao(outra));
    expect(normalizarConfigReposicao({ q: 'urgencia=precisa&q=x&produto=P', exibicao: 7 })).toEqual({ v: 1, q: '', exibicao: REGISTRO_REPOSICAO.padrao });
  });
});

describe('reposicao-url: contagens não dependem de fixos', () => {
  it('fora de linha inteira aparece para consulta mas não conta (nem em Em dia nem no fornecedor)', () => {
    const r = rec(TODAS, 'fora=1&emdia=1');
    expect(ids(r.familias)).toContain('FORA');
    expect(r.contagens.urgencia.get('em_dia')).toBe(2); // EMC + EMD
    expect(r.contagens.fornecedor.get('Forn A')).toBe(2); // RUP + EMC
  });

  it('grid do desktop: Foto, Produto e as visíveis na ordem do operador', () => {
    expect(estiloGridReposicao(['sugestao', 'fornecedor'])).toEqual({ '--grid-md': '2.5rem minmax(0,2.4fr) 7.5rem minmax(0,1fr)' });
  });

  it('expandir a única família em Ruptura não zera a contagem; cor fora parcial conta', () => {
    const sem = rec(TODAS, 'urgencia=ruptura').contagens.urgencia.get('ruptura');
    expect(rec(TODAS, 'urgencia=ruptura', '', ['RUP']).contagens.urgencia.get('ruptura')).toBe(sem);
    const COR = fam({ codigoPai: 'COR', urgencia: 'ruptura', pedir: 2, skus: [sku('ruptura', 'Azul'), sku('em_dia', 'Preto')], coresMarcadas: ['Preto'] });
    expect(rec([COR], 'fora=1').contagens.urgencia.get('ruptura')).toBe(1);
  });
});
