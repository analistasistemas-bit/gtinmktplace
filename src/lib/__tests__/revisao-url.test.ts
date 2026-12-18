import { describe, expect, it } from 'vitest';
import { chaveFiltroRevisao, escreverEstadoRevisao, lerEstadoRevisao, recorteRevisao } from '@/lib/revisao-url';
import type { Familia, Variacao } from '@/lib/tipos-dominio';

const vari = (o: Partial<Variacao> = {}): Variacao => ({
  codigo: 'VAR01', cor: 'Azul Bebê', tamanho: null, corHex: null, corOrigem: null, corEditadaPeloOperador: false,
  preco: 100, precoPublicacao: 100, precoPublicadoMl: 100, estoque: 10, gtin: '7890001', excluidaDaPublicacao: false,
  mlVariationId: 'MV1', estoqueAnterior: null, custo: null, pesoGramas: null, alturaCm: null, larguraCm: null,
  comprimentoCm: null, atacado: null, fotoPath: 'f.jpg', ...o,
} as Variacao);

const fam = (id: string, o: Partial<Familia> = {}): Familia => ({
  id, loteId: 'l', codigoPai: `PAI-${id}`, titulo: `Produto ${id}`, operacao: 'CREATE', status: 'pronto',
  precoAbaixo20pc: false, atributosFaltantes: null, categoriaMlId: 'MLB1', mlItemId: 'MLB9', variacoes: [vari()], ...o,
} as Familia);

const sp = (s: string) => new URLSearchParams(s);

describe('lerEstadoRevisao / escreverEstadoRevisao', () => {
  it('lê facetas multi, "não é" e cores; valores inválidos somem', () => {
    const e = lerEstadoRevisao(sp('tipo=CREATE&tipo=XX&situacao=avisos&situacao=incompletas&nao=situacao&cores=novas'));
    expect(e).toEqual({
      tipo: { valores: ['CREATE'] },
      situacao: { valores: ['avisos', 'incompletas'], negar: true },
      cores: 'novas',
    });
    expect(lerEstadoRevisao(sp('tipo=XX&cores=outra'))).toEqual({ tipo: null, situacao: null, cores: null });
  });

  it('escrever troca só o estado e preserva q e outros parâmetros', () => {
    const p = sp('tipo=UPDATE&nao=tipo&cores=novas&q=toalha&x=1');
    escreverEstadoRevisao(p, { tipo: { valores: ['CREATE'] }, situacao: null, cores: null });
    expect(p.getAll('tipo')).toEqual(['CREATE']);
    expect(p.has('nao')).toBe(false);
    expect(p.has('cores')).toBe(false);
    expect(p.get('q')).toBe('toalha');
    expect(p.get('x')).toBe('1');
  });

  it('chave do filtro ignora ordem e parâmetros alheios', () => {
    expect(chaveFiltroRevisao(sp('situacao=incompletas&situacao=avisos&tipo=CREATE&x=9&q=a')))
      .toBe(chaveFiltroRevisao(sp('q=a&tipo=CREATE&situacao=avisos&situacao=incompletas')));
    expect(chaveFiltroRevisao(sp('q=a'))).not.toBe(chaveFiltroRevisao(sp('q=b')));
  });
});

describe('recorteRevisao', () => {
  const create = fam('c');
  const update = fam('u', { operacao: 'UPDATE' });
  const aviso = fam('a', { precoAbaixo20pc: true });
  const incompleta = fam('i', { atributosFaltantes: ['MARCA'] });
  const precoAlterado = fam('p', { operacao: 'UPDATE', variacoes: [vari({ precoPublicacao: 150, precoPublicadoMl: 100 })] });
  const corNova = fam('n', { operacao: 'UPDATE', variacoes: [vari(), vari({ codigo: 'VAR02', mlVariationId: null })] });
  const todas = [create, update, aviso, incompleta, precoAlterado, corNova];
  const ids = (e: string, q = '') => recorteRevisao(todas, lerEstadoRevisao(sp(e)), q).visiveis.map((f) => f.id).sort();

  it('Tipo multi e "não é"', () => {
    expect(ids('tipo=UPDATE')).toEqual(['n', 'p', 'u']);
    expect(ids('tipo=UPDATE&tipo=CREATE')).toHaveLength(6);
    expect(ids('tipo=UPDATE&nao=tipo')).toEqual(['a', 'c', 'i']);
  });

  it('Situação em OU; preço alterado só UPDATE divergindo do ML', () => {
    expect(ids('situacao=avisos&situacao=incompletas')).toEqual(['a', 'i']);
    expect(ids('situacao=preco_alterado')).toEqual(['p']);
  });

  it('cores: prontas (foto + nome) e precisam de imagem separam as famílias com cor nova', () => {
    const semFoto = fam('s', { operacao: 'UPDATE', variacoes: [vari(), vari({ codigo: 'VAR03', mlVariationId: null, fotoPath: undefined })] });
    const mista = fam('m', { operacao: 'UPDATE', variacoes: [vari(), vari({ codigo: 'VAR04', mlVariationId: null }), vari({ codigo: 'VAR05', mlVariationId: null, fotoPath: undefined })] });
    const lista = [...todas, semFoto, mista];
    const so = (c: string) => recorteRevisao(lista, lerEstadoRevisao(sp(`cores=${c}`)), '').visiveis.map((f) => f.id).sort();
    expect(so('novas')).toEqual(['m', 'n', 's']);
    expect(so('prontas')).toEqual(['m', 'n']);
    expect(so('sem_foto')).toEqual(['m', 's']);
    const r = recorteRevisao(lista, lerEstadoRevisao(sp('')), '');
    expect([...r.contagens.cores]).toEqual([['novas', 3], ['prontas', 2], ['sem_foto', 2]]);
  });

  it('cores novas em E com a Situação', () => {
    expect(ids('cores=novas')).toEqual(['n']);
    expect(ids('cores=novas&situacao=avisos')).toEqual([]);
  });

  it('busca sem acento acha título, código e cor', () => {
    const lista = [fam('x', { titulo: 'Toalha de Banho Algodão' })];
    const busca = (q: string) => recorteRevisao(lista, lerEstadoRevisao(sp('')), q).visiveis.length;
    expect(busca('algodao')).toBe(1);
    expect(busca('bebe')).toBe(1);
    expect(busca('VAR01')).toBe(1);
    expect(busca('nada')).toBe(0);
  });

  it('contagem exclui a própria faceta e respeita busca e as outras', () => {
    const r = recorteRevisao(todas, lerEstadoRevisao(sp('tipo=UPDATE&situacao=preco_alterado&cores=novas')), '');
    expect(r.contagens.tipo.get('UPDATE')).toBe(0); // preço alterado E cores novas: nenhuma
    const s = recorteRevisao(todas, lerEstadoRevisao(sp('tipo=UPDATE')), '');
    expect(s.contagens.tipo.get('CREATE')).toBe(3);
    expect(s.contagens.situacao.get('preco_alterado')).toBe(1);
    expect(s.contagens.situacao.get('avisos')).toBe(0);
    expect(s.contagens.cores.get('novas')).toBe(1);
    const b = recorteRevisao(todas, lerEstadoRevisao(sp('')), 'Produto a');
    expect(b.contagens.tipo.get('CREATE')).toBe(1);
  });
});
