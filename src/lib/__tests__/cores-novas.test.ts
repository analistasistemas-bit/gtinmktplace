import { describe, expect, it } from 'vitest';
import { codigosCoresNovas, coresNovasParaPublicar, precoPendenteNoMl, coresNovasSemFoto, textoCoresNovasAgrupado, textoSemFotoParaCopiar } from '@/lib/cores-novas';
import type { Familia, Variacao } from '@/lib/tipos-dominio';

const vari = (o: Partial<Variacao> = {}): Variacao => ({
  codigo: '00000001', cor: 'Azul', tamanho: null, estoque: 5, excluidaDaPublicacao: true,
  mlVariationId: null, fotoPath: 'f.jpg', precoPublicacao: 10, ...o,
} as Variacao);
const fam = (o: Partial<Familia>): Familia => ({ operacao: 'UPDATE', status: 'publicado', variacoes: [], ...o } as Familia);

describe('coresNovasParaPublicar (ADR-0129 adendo 17/12)', () => {
  it('separa prontas (foto + cor) das sem foto; ignora publicadas e estoque 0', () => {
    const r = coresNovasParaPublicar(fam({
      variacoes: [
        vari({ codigo: '1' }),
        vari({ codigo: '2', fotoPath: undefined }),
        vari({ codigo: '3', mlVariationId: 'MV' }),
        vari({ codigo: '4', estoque: 0 }),
        vari({ codigo: '5', cor: '' }),
      ],
    }));
    expect(r.prontas.map((v) => v.codigo)).toEqual(['1']);
    expect(r.pendentes).toBe(3);
    expect(r.semFoto.map((v) => v.codigo).sort()).toEqual(['2', '5']);
  });

  it('só vale para família UPDATE já publicada', () => {
    expect(coresNovasParaPublicar(fam({ status: 'pronto', variacoes: [vari()] })).pendentes).toBe(0);
    expect(coresNovasParaPublicar(fam({ operacao: 'CREATE', variacoes: [vari()] })).pendentes).toBe(0);
  });

  it('texto para copiar: uma linha por SKU sem foto, "código - cor", na ordem recebida', () => {
    expect(textoSemFotoParaCopiar([vari({ codigo: '02926148', cor: 'Amarelo Claro 2052' }), vari({ codigo: '00916170', cor: ' ' })]))
      .toBe('02926148 - Amarelo Claro 2052\n00916170');
  });
});

describe('aviso de cores novas da Revisão (lista copiável)', () => {
  const familias = [
    fam({ codigoPai: '00445916', titulo: 'FITA N.1', status: 'pronto', variacoes: [vari({ codigo: '02926148', cor: 'Amarelo', fotoPath: undefined })] }),
    fam({ codigoPai: '00999999', titulo: 'LINHA', status: 'pronto', variacoes: [
      vari({ codigo: '1', cor: 'Azul', fotoPath: undefined }), vari({ codigo: '2', cor: 'Rosa', fotoPath: undefined }),
    ] }),
  ];

  it('coresNovasSemFoto traz código e cor de cada SKU, famílias com mais cores primeiro', () => {
    const r = coresNovasSemFoto(familias);
    expect(r.map((f) => f.codigoPai)).toEqual(['00999999', '00445916']);
    expect(r[0].itens).toEqual([{ codigo: '1', cor: 'Azul' }, { codigo: '2', cor: 'Rosa' }]);
  });

  it('texto agrupado por família e códigos soltos', () => {
    const r = coresNovasSemFoto(familias);
    expect(textoCoresNovasAgrupado(r)).toBe('LINHA (PAI 00999999)\n1 - Azul\n2 - Rosa\n\nFITA N.1 (PAI 00445916)\n02926148 - Amarelo');
    expect(codigosCoresNovas(r)).toBe('1\n2\n02926148');
  });
});


describe('família publicada superada por lote mais novo do mesmo produto (aceite 18/12)', () => {
  const superada = fam({ codigoPai: '00445916', superada: true, variacoes: [vari({ codigo: '1' }), vari({ codigo: '2', fotoPath: undefined })] });

  it('não tem cores novas: elas seguem pelo lote mais novo', () => {
    expect(coresNovasParaPublicar(superada).pendentes).toBe(0);
    expect(coresNovasSemFoto([superada])).toEqual([]);
  });
});

describe('precoPendenteNoMl', () => {
  const v = (p: Partial<Variacao>): Variacao => ({ codigo: 'A', cor: 'x', tamanho: null, corHex: '', corOrigem: null, corEditadaPeloOperador: false,
    preco: 0, precoPublicacao: 32.9, precoPublicadoMl: 30.65, estoque: 1, gtin: null, excluidaDaPublicacao: false, mlVariationId: null,
    estoqueAnterior: null, custo: null, editadoPeloOperador: false, ...p } as Variacao);
  const fam = (variacoes: Variacao[], status = 'publicado') => ({ status, variacoes } as unknown as Familia);

  it('preço editado na Revisão diferente do ML → alvo e preço atual no ML', () => {
    expect(precoPendenteNoMl(fam([v({ editadoPeloOperador: true }), v({ codigo: 'B' })]))).toEqual({ alvo: 32.9, noMl: 30.65 });
  });
  it('sem edição do operador → null (preço da planilha em "somente estoque" não sugere nada)', () => {
    expect(precoPendenteNoMl(fam([v({})]))).toBeNull();
  });
  it('ML já confirmou o preço → null', () => {
    expect(precoPendenteNoMl(fam([v({ editadoPeloOperador: true, precoPublicadoMl: 32.9 })]))).toBeNull();
  });
  it('família superada por lote mais novo → null', () => {
    expect(precoPendenteNoMl({ ...fam([v({ editadoPeloOperador: true })]), superada: true } as Familia)).toBeNull();
  });
  it('família não publicada → null', () => {
    expect(precoPendenteNoMl(fam([v({ editadoPeloOperador: true })], 'publicando'))).toBeNull();
  });
  it('preços diferentes entre as cores → null (não há um valor único para definir)', () => {
    expect(precoPendenteNoMl(fam([v({ editadoPeloOperador: true }), v({ codigo: 'B', precoPublicacao: 35 })]))).toBeNull();
  });
  it('cor excluída da publicação não conta', () => {
    expect(precoPendenteNoMl(fam([v({ editadoPeloOperador: true, precoPublicadoMl: 32.9 }), v({ codigo: 'B', precoPublicacao: 35, excluidaDaPublicacao: true })]))).toBeNull();
  });
});
