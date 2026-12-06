// ADR-0218 F1: filtros facetados — OU dentro do filtro, E entre filtros, operador "não é", contagem por opção e URL.
import { describe, it, expect } from 'vitest';
import { contarFaceta, filtrarPublicados, indiceKits, type PublicadoItem, type StatusPublicado } from '../publicados';
import { estadoParaParams, paramsParaEstado } from '../publicados-url';

const item = (codigoPai: string, extra: Partial<PublicadoItem> = {}): PublicadoItem => ({
  familiaId: codigoPai, codigoPai, gtin: null, titulo: 't', fornecedor: null, tipo: null,
  categoria: null, precoPublicacao: 10, precoPublicacaoMax: 10, descricao: null,
  mlItemId: codigoPai, mlPermalink: null, publicadoEm: null, ...extra,
});
const st = (codigoPai: string, status: StatusPublicado, fornecedor = 'A') => item(codigoPai, { status, fornecedor });

const itens = [
  st('A1', 'ativo', 'A'), st('A2', 'pausado', 'A'), st('B1', 'ativo', 'B'),
  st('B2', 'encerrado', 'B'), st('C1', 'moderado', 'C'), st('C2', 'inativo', 'C'),
];
const cods = (r: PublicadoItem[]) => r.map((i) => i.codigoPai);

describe('filtrarPublicados — facetas', () => {
  it('OU dentro do filtro', () => {
    expect(cods(filtrarPublicados(itens, { status: { valores: ['ativo', 'pausado'] } }))).toEqual(['A1', 'A2', 'B1']);
  });
  it('E entre filtros', () => {
    expect(cods(filtrarPublicados(itens, {
      status: { valores: ['ativo', 'pausado'] }, fornecedor: { valores: ['B', 'C'] },
    }))).toEqual(['B1']);
  });
  it('não é: exclui os valores marcados', () => {
    expect(cods(filtrarPublicados(itens, { fornecedor: { valores: ['A'], negar: true } }))).toEqual(['B1', 'C1', 'C2']);
  });
  it('status "não é" continua ocultando encerrados', () => {
    expect(cods(filtrarPublicados(itens, { status: { valores: ['ativo'], negar: true } }))).toEqual(['A2', 'C1', 'C2']);
  });
  it('item sem status: some com "é", passa com "não é"', () => {
    const l = [item('S'), st('P', 'pausado')];
    expect(cods(filtrarPublicados(l, { status: { valores: ['pausado'] } }))).toEqual(['P']);
    expect(cods(filtrarPublicados(l, { status: { valores: ['pausado'], negar: true } }))).toEqual(['S']);
  });
  it('encerrado aparece quando marcado com "é"', () => {
    expect(cods(filtrarPublicados(itens, { status: { valores: ['encerrado', 'ativo'] } }))).toEqual(['A1', 'B1', 'B2']);
  });
  it('lista vazia = filtro inativo', () => {
    expect(filtrarPublicados(itens, { fornecedor: { valores: [] } })).toHaveLength(5);
  });
  it('atacado com + sem = todos', () => {
    const l = [item('X', { atacado: { tipo: 'faixas' } as never }), item('Y')];
    expect(filtrarPublicados(l, { atacado: { valores: ['com', 'sem'] } })).toHaveLength(2);
    expect(cods(filtrarPublicados(l, { atacado: { valores: ['com'], negar: true } }))).toEqual(['Y']);
  });
  it('kit: OU entre tipos e "não é"', () => {
    const l = [item('BASE'), item('K4', { kitBaseCodigoPai: 'BASE' }), item('SOLO')];
    const idx = indiceKits(l, [{ codigoPai: 'K4', kitBaseCodigoPai: 'BASE', multiplicador: 4, status: 'publicado', mlItemId: 'MLB1', criadoEm: '2026-11-01T00:00:00Z' }], []);
    expect(cods(filtrarPublicados(l, { kit: { valores: ['vinculado', 'sem'] } }, idx))).toEqual(['BASE', 'K4', 'SOLO']);
    expect(cods(filtrarPublicados(l, { kit: { valores: ['sem'], negar: true } }, idx))).toEqual(['BASE', 'K4']);
    // índice ausente (carregando/falhou): o filtro de kit não esconde nada
    expect(filtrarPublicados(l, { kit: { valores: ['sem'] } })).toHaveLength(3);
  });
});

describe('contarFaceta', () => {
  it('ignora a própria faceta e respeita as demais', () => {
    const c = contarFaceta(itens, { fornecedor: { valores: ['A'] }, status: { valores: ['ativo'] } }, 'fornecedor');
    expect(c.get('A')).toBe(1);
    expect(c.get('B')).toBe(1);
    expect(c.get('C') ?? 0).toBe(0);
  });
  it('status conta encerrados', () => {
    const c = contarFaceta(itens, {}, 'status');
    expect(c.get('encerrado')).toBe(1);
    expect(c.get('ativo')).toBe(2);
  });
});

describe('URL — facetas', () => {
  const estado = (filtro: object) => ({ filtro, ord: null, pagina: 1, tamanho: 10 });
  it('ida e volta com vários valores e "não é"', () => {
    const f = { fornecedor: { valores: ['A', 'B'], negar: true }, status: { valores: ['ativo', 'pausado'] } };
    const p = estadoParaParams(estado(f));
    expect(p.getAll('fornecedor')).toEqual(['A', 'B']);
    expect(paramsParaEstado(p).filtro).toMatchObject(f);
    expect(paramsParaEstado(p).filtro.status?.negar).toBeFalsy();
  });
  it('link antigo status=problema vira moderado + inativo', () => {
    const r = paramsParaEstado(new URLSearchParams('status=problema'));
    expect(r.filtro.status).toEqual({ valores: ['moderado', 'inativo'] });
  });
  it('link antigo de valor único continua valendo', () => {
    const r = paramsParaEstado(new URLSearchParams('fornecedor=Zaven&status=pausado&comkit=1&atacado=com'));
    expect(r.filtro.fornecedor).toEqual({ valores: ['Zaven'] });
    expect(r.filtro.status).toEqual({ valores: ['pausado'] });
    expect(r.filtro.kit).toEqual({ valores: ['variacao'] });
    expect(r.filtro.atacado).toEqual({ valores: ['com'] });
  });
  it('descarta valor inválido', () => {
    const r = paramsParaEstado(new URLSearchParams('status=xyz&status=ativo&atacado=talvez'));
    expect(r.filtro.status).toEqual({ valores: ['ativo'] });
    expect(r.filtro.atacado ?? null).toBeNull();
  });
});
