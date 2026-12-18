import { describe, expect, it } from 'vitest';
import { coresNovasParaPublicar, textoSemFotoParaCopiar } from '@/lib/cores-novas';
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
