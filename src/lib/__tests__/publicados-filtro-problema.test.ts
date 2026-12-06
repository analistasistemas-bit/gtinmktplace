import { describe, it, expect } from 'vitest';
import { filtrarPublicados, type PublicadoItem, type StatusPublicado } from '../publicados';

const item = (status: StatusPublicado | undefined): PublicadoItem => ({
  familiaId: status ?? 'sem-status', codigoPai: 'P1', gtin: null, titulo: 't',
  fornecedor: null, tipo: null, categoria: null, precoPublicacao: 10, precoPublicacaoMax: 10,
  descricao: null, mlItemId: 'M1', mlPermalink: null, publicadoEm: null, status,
});

describe('filtrarPublicados — filtro virtual "problema"', () => {
  it('inclui apenas moderado e inativo; exclui ativo/pausado/encerrado/sem status', () => {
    const itens = (['ativo', 'pausado', 'encerrado', 'moderado', 'inativo', 'indisponivel', undefined] as const)
      .map((s) => item(s));
    const filtrados = filtrarPublicados(itens, { status: { valores: ['moderado', 'inativo'] } });
    expect(filtrados.map((i) => i.status)).toEqual(['moderado', 'inativo']);
  });
});
