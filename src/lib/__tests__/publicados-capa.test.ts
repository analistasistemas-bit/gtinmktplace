import { describe, it, expect, vi } from 'vitest';

// Miniatura do Publicados: capa do storage da família MAIS RECENTE (`criado_em`) do codigo_pai —
// o dedupe guarda a família mais antiga (publicação original), cuja capa fica velha após UPDATE.
const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { from: mockFrom } }));

const { fetchPublicados } = await import('../queries');

function fakeChain(resultado: unknown) {
  const chain: any = {
    select: () => chain, not: () => chain, eq: () => chain, in: () => chain,
    order: () => chain, range: () => chain,
    then: (resolve: any) => Promise.resolve(resultado).then(resolve),
  };
  return chain;
}

const BASE = {
  codigo_pai: '02835002', variacao_principal_codigo: null, titulo_ml: 'LINHA', nome_pai: null,
  fornecedor: 'BUFALO', tipo_aviamento: null, categoria_nome: null, descricao_ml: null,
  ml_item_id: 'MLB1', ml_permalink: null,
  variacoes: [{ codigo: '02835002', gtin: null, preco_publicacao: 11.9, excluida_da_publicacao: false }],
};

function mock({ familias, kits = [], anuncios = [] }: { familias: unknown[]; kits?: unknown[]; anuncios?: unknown[] }) {
  mockFrom.mockImplementation((tabela: string) => {
    if (tabela === 'familias') return fakeChain({ data: familias, error: null });
    if (tabela === 'kits_virtuais') return fakeChain({ data: kits, error: null });
    if (tabela === 'anuncios_externos') return fakeChain({ data: anuncios, error: null });
    return fakeChain({ data: [], error: null });
  });
}

describe('fetchPublicados — capa da miniatura', () => {
  it('usa a capa da família mais recente por criado_em (microssegundos), não a do representante', async () => {
    mock({
      familias: [
        { ...BASE, id: 'velha', publicado_em: '2026-06-01', criado_em: '2026-06-01T00:00:00.1231+00:00', capa_storage_path: 'velha.jpg' },
        { ...BASE, id: 'nova', publicado_em: null, criado_em: '2026-06-01T00:00:00.1239+00:00', capa_storage_path: 'nova.jpg' },
      ],
    });
    const [item] = await fetchPublicados();
    expect(item.familiaId).toBe('velha'); // representante do dedupe segue o mesmo
    expect(item.capaPath).toBe('nova.jpg');
  });

  it('família mais recente sem capa cai na próxima que tem', async () => {
    mock({
      familias: [
        { ...BASE, id: 'nova', publicado_em: '2026-11-01', criado_em: '2026-11-01T00:00:00+00:00', capa_storage_path: null },
        { ...BASE, id: 'velha', publicado_em: '2026-06-01', criado_em: '2026-06-01T00:00:00+00:00', capa_storage_path: 'velha.jpg' },
      ],
    });
    const [item] = await fetchPublicados();
    expect(item.capaPath).toBe('velha.jpg');
  });

  it('como no Estoque: sem capa, usa a foto da variação principal; sem storage, o picture id do ML', async () => {
    mock({
      familias: [{
        ...BASE, id: 'f', publicado_em: '2026-06-01', criado_em: '2026-06-01T00:00:00+00:00',
        capa_storage_path: null, capa_ml_picture_id: null, variacao_principal_codigo: 'B',
        variacoes: [
          { ...BASE.variacoes[0], codigo: 'A', imagem_path: 'a.jpg', ml_picture_id: null },
          { ...BASE.variacoes[0], codigo: 'B', imagem_path: 'b.jpg', ml_picture_id: '999-MLB1' },
        ],
      }],
    });
    const [item] = await fetchPublicados();
    expect(item.capaPath).toBe('b.jpg');
    expect(item.capaMlPictureId).toBe('999-MLB1');

    mock({
      familias: [{
        ...BASE, id: 'f', publicado_em: '2026-06-01', criado_em: '2026-06-01T00:00:00+00:00',
        capa_storage_path: null, capa_ml_picture_id: '777-MLB2',
      }],
    });
    const [soMl] = await fetchPublicados();
    expect(soMl.capaPath).toBeNull();
    expect(soMl.capaMlPictureId).toBe('777-MLB2');
  });

  it('partição de split herda a capa do codigo_pai; kit virtual usa a foto própria', async () => {
    mock({
      familias: [{ ...BASE, id: 'f', publicado_em: '2026-06-01', criado_em: '2026-06-01T00:00:00+00:00', capa_storage_path: 'capa.jpg' }],
      anuncios: [{ codigo_pai: '02835002', item_externo_id: 'MLB2', permalink: null, titulo: null, publicado_em: null, variacoes_externas: {} }],
      kits: [{ id: 'k', titulo: 'Kit', ml_item_id: 'MLB-K', ml_permalink: null, publicado_em: null, foto_storage_path: 'kit.jpg' }],
    });
    const itens = await fetchPublicados();
    expect(itens.find((i) => i.mlItemId === 'MLB2')!.capaPath).toBe('capa.jpg');
    expect(itens.find((i) => i.mlItemId === 'MLB-K')!.capaPath).toBe('kit.jpg');
  });
});
