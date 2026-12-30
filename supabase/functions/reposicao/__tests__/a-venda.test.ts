import { describe, expect, it } from 'vitest';
import { reprovadosNoMl } from '../a-venda';

const item = (total: number, extra = {}) => ({ total, porVariacao: {}, full: false, status: 'ativo', ...extra });
function banco(reservado = 4) {
  const t: Record<string, unknown[]> = {
    anuncios_externos: [{ id: 'a', status: 'publicado', codigo_pai: 'P', item_externo_id: null, variacoes_externas: null }],
    anuncios_externos_itens: ['A', 'B'].map((s) => ({ anuncio_externo_id: 'a', sku: s, item_externo_id: `MLB${s}`, retirado: false, status: 'ativo' })),
    variacoes: ['A', 'B'].map((codigo) => ({ codigo, estoque: 10, familias: { id: 'f', criado_em: '1', status: 'publicado', codigo_pai: 'P', nome_pai: 'x', kit_multiplicador: null } })),
    envios_full_itens: [{ codigo: 'A', quantidade: reservado }],
  };
  return { from: (n: string) => {
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: t[n], error: null }).then(ok) };
    for (const m of ['select', 'eq', 'in', 'order', 'range']) q[m] = () => q;
    return q;
  } } as never;
}
const lerMapa = (lido: unknown, codigos = ['A'], regra: 'saiu' | 'igual' = 'saiu') => reprovadosNoMl(regra, banco(), 'o1', codigos, async () => ({ MLBA: lido, MLBB: item(10) }) as never);

const rodar = async (...a: Parameters<typeof lerMapa>) => [...(await lerMapa(...a)).keys()];

describe('reprovadosNoMl', () => {
  it.each([
    ['ML já no vendável', item(6), []], ['ML abaixo (vendeu agora)', item(5), []], ['ML ainda com as reservadas', item(10), ['A']],
    ['uma unidade a mais', item(7), ['A']], ['não lido', 'erro', ['A']], ['já no Full', item(99, { full: true }), []],
  ])('%s', async (_n, lido, esperado) => { expect(await rodar(lido)).toEqual(esperado); });
  it('reservar exige quantidade igual: ML abaixo é venda ainda sem baixa, e o envio a devolveria', async () => {
    expect([await rodar(item(6), ['A'], 'igual'), await rodar(item(5), ['A'], 'igual'), await rodar('erro', ['A'], 'igual')]).toEqual([[], ['A'], ['A']]);
  });
  it('separa quantidade diferente de item não lido', async () => {
    expect([[...await lerMapa(item(10))], [...await lerMapa(item(5), ['A'], 'igual')], [...await lerMapa('erro')]]).toEqual([[['A', 'acima']], [['A', 'abaixo']], [['A', 'sem_leitura']]]);
  });
  it('SKU sem anúncio vinculado não é liberado', async () => { expect(await rodar(item(6), ['A', 'X'])).toEqual(['X']); });
});
