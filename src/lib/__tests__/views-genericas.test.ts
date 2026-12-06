import { describe, expect, it } from 'vitest';
import { casaFaceta, escreverFacetas, lerFaceta, type DefFacetaUrl } from '@/lib/faceta';
import { criarRegistroColunas } from '@/lib/colunas';
import { paramsComView, semEstadoDeView } from '@/lib/views';

describe('faceta (ADR-0219)', () => {
  const defs: DefFacetaUrl<'forn' | 'kit'>[] = [
    { faceta: 'forn', param: 'forn' },
    { faceta: 'kit', param: 'comkit', validos: ['sem', 'vinculado'] },
  ];
  it('ida e volta na URL: valores repetidos, nao=<faceta>, param diferente do nome', () => {
    const p = new URLSearchParams();
    escreverFacetas(p, { forn: { valores: ['A', 'B'] }, kit: { valores: ['sem'], negar: true } }, defs);
    expect(p.toString()).toBe('forn=A&forn=B&comkit=sem&nao=kit');
    expect(lerFaceta(p, defs[0])).toEqual({ valores: ['A', 'B'] });
    expect(lerFaceta(p, defs[1])).toEqual({ valores: ['sem'], negar: true });
  });
  it('descarta inválido, vazio e repetido; sem valor válido → null', () => {
    const p = new URLSearchParams('comkit=lixo&comkit=&forn=A&forn=A');
    expect(lerFaceta(p, defs[1])).toBeNull();
    expect(lerFaceta(p, defs[0])).toEqual({ valores: ['A'] });
  });
  it('casaFaceta: inativa passa, é = algum, não é = nenhum', () => {
    expect(casaFaceta(null, () => false)).toBe(true);
    expect(casaFaceta({ valores: ['a', 'b'] }, (v) => v === 'b')).toBe(true);
    expect(casaFaceta({ valores: ['a'], negar: true }, (v) => v === 'a')).toBe(false);
  });
});

describe('criarRegistroColunas (ADR-0219)', () => {
  const reg = criarRegistroColunas<'a' | 'b' | 'c', { id: 'a' | 'b' | 'c'; rotulo: string }>([{ id: 'a', rotulo: 'A' }, { id: 'b', rotulo: 'B' }, { id: 'c', rotulo: 'C' }], ['c']);
  it('padrão = ordem das colunas, opcionais ocultas', () => {
    expect(reg.padrao).toEqual({ ordem: ['a', 'b', 'c'], ocultas: ['c'] });
    expect(reg.ehPadrao(reg.padrao)).toBe(true);
  });
  it('id desconhecido sai; faltante entra oculta no fim; lixo vira o padrão', () => {
    expect(reg.normalizar({ ordem: ['b', 'x', 'a'], ocultas: [] })).toEqual({ ordem: ['b', 'a', 'c'], ocultas: ['c'] });
    expect(reg.normalizar('lixo')).toEqual(reg.padrao);
  });
  it('visiveis respeita ordem, ocultas e disponibilidade', () => {
    expect(reg.visiveis({ ordem: ['c', 'a', 'b'], ocultas: ['a'] }, (id) => id !== 'b')).toEqual(['c']);
  });
});

describe('views genéricas (ADR-0219)', () => {
  const estado = ['f', 'nao', 'pg', 'view'] as const;
  const cfg = (q: string) => ({ v: 1 as const, q, exibicao: { ordem: [], ocultas: [] } });
  it('paramsComView troca só o estado e ignora chave fora da lista (config é JSON do usuário)', () => {
    const atual = new URLSearchParams('q=busca&tab=x&f=velho&pg=3&view=antiga');
    const out = paramsComView(atual, cfg('f=1&f=2&tab=injetada&produto=Z&view=outra&q=lixo'), 'v1', estado);
    expect(out.getAll('f')).toEqual(['1', '2']);
    expect(out.get('q')).toBe('busca');
    expect(out.getAll('tab')).toEqual(['x']);
    expect(out.has('produto')).toBe(false);
    expect(out.has('pg')).toBe(false);
    expect(out.getAll('view')).toEqual(['v1']);
  });
  it('Padrão (id null) limpa o estado e o view', () => {
    expect(paramsComView(new URLSearchParams('f=1&view=v1&tab=x'), cfg(''), null, estado).toString()).toBe('tab=x');
  });
  it('semEstadoDeView ignora o que não é estado', () => {
    expect(semEstadoDeView(new URLSearchParams('q=a&tab=x'), estado)).toBe(true);
    expect(semEstadoDeView(new URLSearchParams('nao=f'), estado)).toBe(false);
  });
});
