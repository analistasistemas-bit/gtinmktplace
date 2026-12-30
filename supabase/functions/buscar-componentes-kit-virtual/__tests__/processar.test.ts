// ADR-0154 Decisão 12. Vitest (não Deno test) — runner que o CI/vitest.config.ts executam.
import { describe, it, expect, vi } from 'vitest';
import {
  buscarComponentesDosItens, pareceCodigo, buscarComponentesKitVirtual, buscarTodosComponentes, enriquecerComponentes,
  chaveVariacao, escolherVariacaoPorCodigo, parsePaginaML, urlBuscaComponentes,
  type BuscarComponentesDeps, type CandidatoBrutoML, type CatalogoLocalItem, type ItemBridge,
  type PaginaComponentesML,
} from '../processar.ts';

function candidato(p: Partial<CandidatoBrutoML> & { userProductId: string }): CandidatoBrutoML {
  return {
    title: 'Produto', type: 'available', thumbnailUrl: null, categoryName: null, estoque: null,
    reasons: [], ...p,
  };
}

describe('parsePaginaML', () => {
  it('normaliza o shape real capturado em produção (2026-09-06)', () => {
    const raw = {
      paging: { search_after_hash: 'WyJNTEJVNDA2...' },
      products: [{
        id: 'MLBU4065334874',
        title: 'Linha Para Costura 1500m 100% Poliéster Várias Cores',
        type: 'available',
        thumbnail: { secure_url: 'https://x/foto.jpg' },
        category_name: 'Fios para costura e artesanato',
        stock: { locations: [{ quantity: 193 }] },
        reasons: [],
      }],
    };
    const r = parsePaginaML(raw);
    expect(r.searchAfterHash).toEqual('WyJNTEJVNDA2...');
    expect(r.produtos).toEqual([{
      userProductId: 'MLBU4065334874',
      title: 'Linha Para Costura 1500m 100% Poliéster Várias Cores',
      type: 'available',
      thumbnailUrl: 'https://x/foto.jpg',
      categoryName: 'Fios para costura e artesanato',
      estoque: 193,
      reasons: [],
    }]);
  });

  it('preserva reasons de produto non_available e cai no motivo real observado', () => {
    const raw = {
      paging: { search_after_hash: null },
      products: [{
        id: 'MLBU111', title: 'Item multi-cor', type: 'non_available',
        reasons: [{ id: 'COMPONENT_NOT_MIGRATED_TO_UP', message: 'Não está atualizado para a nova experiência de variações e não pode ser vendido em kit.' }],
      }],
    };
    const r = parsePaginaML(raw);
    expect(r.produtos[0].type).toEqual('non_available');
    expect(r.produtos[0].reasons).toEqual([
      { id: 'COMPONENT_NOT_MIGRATED_TO_UP', message: 'Não está atualizado para a nova experiência de variações e não pode ser vendido em kit.' },
    ]);
  });

  it('soma estoque de múltiplas locations e devolve null quando ausente', () => {
    expect(parsePaginaML({ products: [{ id: 'A', stock: { locations: [{ quantity: 5 }, { quantity: 3 }] } }] }).produtos[0].estoque).toEqual(8);
    expect(parsePaginaML({ products: [{ id: 'B' }] }).produtos[0].estoque).toBeNull();
  });

  it('resposta sem products é erro, nunca "fim da lista"', () => {
    expect(() => parsePaginaML(null)).toThrow(/sem products/);
    expect(() => parsePaginaML({ paging: {} })).toThrow(/sem products/);
    expect(parsePaginaML({ products: [] })).toEqual({ produtos: [], searchAfterHash: null });
    expect(() => parsePaginaML({ products: [], paging: { search_after_hash: false } })).toThrow(/cursor inválido/);
  });
});

describe('buscarTodosComponentes — paginação', () => {
  it('para quando o hash se repete (achado do spike 036: laço travou repetindo o mesmo hash)', async () => {
    const paginas: PaginaComponentesML[] = [
      { produtos: [candidato({ userProductId: 'A' })], searchAfterHash: 'hash-1' },
      { produtos: [candidato({ userProductId: 'B' })], searchAfterHash: 'hash-1' }, // repete
      { produtos: [candidato({ userProductId: 'C' })], searchAfterHash: 'hash-2' }, // nunca deveria rodar
    ];
    let i = 0;
    const buscarPagina = vi.fn(async () => paginas[i++]);
    const r = await buscarTodosComponentes(buscarPagina);
    expect(r.produtos.map((p) => p.userProductId)).toEqual(['A', 'B']);
    expect(r.completo).toBe(false);
    expect(buscarPagina).toHaveBeenCalledTimes(2);
  });

  it('para quando não há mais hash (paginação normal, fim da lista)', async () => {
    const buscarPagina = vi.fn(async () => ({ produtos: [candidato({ userProductId: 'A' })], searchAfterHash: null }));
    const r = await buscarTodosComponentes(buscarPagina);
    expect(r.produtos).toHaveLength(1);
    expect(r.completo).toBe(true);
    expect(buscarPagina).toHaveBeenCalledTimes(1);
  });

  it('para quando a página não traz id novo, mesmo com hash novo', async () => {
    const paginas: PaginaComponentesML[] = [
      { produtos: [candidato({ userProductId: 'A' })], searchAfterHash: 'hash-1' },
      { produtos: [candidato({ userProductId: 'A' })], searchAfterHash: 'hash-2' }, // hash novo, id repetido
    ];
    let i = 0;
    const buscarPagina = vi.fn(async () => paginas[i++]);
    const r = await buscarTodosComponentes(buscarPagina);
    expect(r.produtos).toHaveLength(1);
    expect(r.completo).toBe(false);
    expect(buscarPagina).toHaveBeenCalledTimes(2);
  });

  it('acumula por várias páginas quando o hash avança de verdade', async () => {
    const paginas: PaginaComponentesML[] = [
      { produtos: [candidato({ userProductId: 'A' })], searchAfterHash: 'hash-1' },
      { produtos: [candidato({ userProductId: 'B' })], searchAfterHash: 'hash-2' },
      { produtos: [candidato({ userProductId: 'C' })], searchAfterHash: null },
    ];
    let i = 0;
    const buscarPagina = vi.fn(async () => paginas[i++]);
    const r = await buscarTodosComponentes(buscarPagina);
    expect(r.produtos.map((p) => p.userProductId)).toEqual(['A', 'B', 'C']);
    expect(r.completo).toBe(true);
  });
});

describe('buscarTodosComponentes — falhas e prazo', () => {
  it('falha na 1ª página sobe o erro', async () => {
    await expect(buscarTodosComponentes(async () => { throw new Error('ML 500'); })).rejects.toThrow('ML 500');
  });

  it('falha depois da 1ª página devolve o parcial como incompleto', async () => {
    let i = 0;
    const r = await buscarTodosComponentes(async () => {
      if (i++ === 0) return { produtos: [candidato({ userProductId: 'A' })], searchAfterHash: 'h1' };
      throw new Error('timeout');
    });
    expect(r).toEqual({ produtos: [expect.objectContaining({ userProductId: 'A' })], completo: false });
  });

  it('para no prazo e devolve incompleto', async () => {
    let t = 0;
    let n = 0;
    const r = await buscarTodosComponentes(
      async () => { t += 60_000; n++; return { produtos: [candidato({ userProductId: `P${n}` })], searchAfterHash: `h${n}` }; },
      90_000, () => t,
    );
    expect(n).toBe(2);
    expect(r.completo).toBe(false);
  });
});

describe('urlBuscaComponentes', () => {
  // Medido em produção 2026-12-15 (Hairfly, 204 componentes): o ML só avança com o cursor na
  // query string. Em `body.paging` ele é ignorado e a página 1 volta igual — a lista parava em 50.
  it('manda o cursor na query string, nunca no corpo', () => {
    const url = new URL(urlBuscaComponentes('https://api.ml', '123', undefined, 'WyJh+/=='));
    expect(url.pathname).toBe('/users/123/kits/components/search');
    expect(url.searchParams.get('limit')).toBe('50');
    expect(url.searchParams.get('search_after_hash')).toBe('WyJh+/==');
    expect(url.searchParams.has('searchText')).toBe(false);
  });

  it('primeira página vai sem cursor; texto vai em searchText', () => {
    const url = new URL(urlBuscaComponentes('https://api.ml', '123', 'defri', null));
    expect(url.searchParams.has('search_after_hash')).toBe(false);
    expect(url.searchParams.get('searchText')).toBe('defri');
  });
});

describe('enriquecerComponentes', () => {
  it('casa produto local via ponte user_product_id -> item_id -> catálogo', () => {
    const candidatos = [candidato({ userProductId: 'UP-1' })];
    const bridges: ItemBridge[] = [{ itemId: 'MLB1', userProductId: 'UP-1', precoAtualML: 99.9, categoriaMlId: 'MLB1234' }];
    const catalogo: CatalogoLocalItem[] = [{
      itemId: 'MLB1', codigo: '00000010', codigoPai: '00000001', custo: 12.5, origem: 'nacional', kitMultiplicador: null,
    }];
    const r = enriquecerComponentes(candidatos, bridges, catalogo);
    expect(r[0]).toMatchObject({
      userProductId: 'UP-1', itemId: 'MLB1', codigo: '00000010', codigoPai: '00000001',
      custo: 12.5, origem: 'nacional', kitMultiplicador: null,
      precoAtualML: 99.9, categoriaMlId: 'MLB1234',
    });
  });

  it('produto sem ponte local vem com todos os campos de enriquecimento null (não 0/undefined)', () => {
    const candidatos = [candidato({ userProductId: 'UP-fora-do-app' })];
    const r = enriquecerComponentes(candidatos, [], []);
    expect(r[0]).toMatchObject({
      itemId: null, codigo: null, codigoPai: null, custo: null, origem: null, kitMultiplicador: null,
      precoAtualML: null, categoriaMlId: null,
    });
  });

  it('ponte casa mas o ML não devolveu price/category_id: os dois vêm null, nunca 0/string vazia', () => {
    const candidatos = [candidato({ userProductId: 'UP-4' })];
    const bridges: ItemBridge[] = [{ itemId: 'MLB4', userProductId: 'UP-4', precoAtualML: null, categoriaMlId: null }];
    const catalogo: CatalogoLocalItem[] = [{
      itemId: 'MLB4', codigo: '00000040', codigoPai: '00000004', custo: 5, origem: 'nacional', kitMultiplicador: null,
    }];
    const r = enriquecerComponentes(candidatos, bridges, catalogo);
    expect(r[0].precoAtualML).toBeNull();
    expect(r[0].categoriaMlId).toBeNull();
  });

  it('item plano casa mas sem custo local (variação sem custo cadastrado): custo é null, NUNCA 0', () => {
    // A margem (calcularMargemKit) depende de custo:null para devolver {ok:false} — um 0 aqui
    // viraria margem calculada com custo zero, calada, exatamente o que a Decisão 6 proíbe.
    const candidatos = [candidato({ userProductId: 'UP-2' })];
    const bridges: ItemBridge[] = [{ itemId: 'MLB2', userProductId: 'UP-2' }];
    const catalogo: CatalogoLocalItem[] = [{
      itemId: 'MLB2', codigo: '00000020', codigoPai: '00000002', custo: null, origem: 'importado', kitMultiplicador: null,
    }];
    const r = enriquecerComponentes(candidatos, bridges, catalogo);
    expect(r[0].custo).toBeNull();
    expect(r[0].custo).not.toEqual(0);
  });

  it('anexa kit_multiplicador quando o componente é um kit vinculado (D-9)', () => {
    const candidatos = [candidato({ userProductId: 'UP-KIT' })];
    const bridges: ItemBridge[] = [{ itemId: 'MLB-KIT', userProductId: 'UP-KIT', precoAtualML: 30, categoriaMlId: 'MLB1' }];
    const catalogo: CatalogoLocalItem[] = [{
      itemId: 'MLB-KIT', codigo: '00000030-K3', codigoPai: '00000030', custo: 30, origem: 'nacional', kitMultiplicador: 3,
    }];
    const r = enriquecerComponentes(candidatos, bridges, catalogo);
    expect(r[0].kitMultiplicador).toEqual(3);
  });

  it('preserva reasons de non_available através do enriquecimento', () => {
    const candidatos = [candidato({
      userProductId: 'UP-3', type: 'non_available',
      reasons: [{ id: 'OUT_OF_STOCK_ERROR', message: 'Sem estoque' }],
    })];
    const r = enriquecerComponentes(candidatos, [], []);
    expect(r[0].type).toEqual('non_available');
    expect(r[0].reasons).toEqual([{ id: 'OUT_OF_STOCK_ERROR', message: 'Sem estoque' }]);
  });
});

describe('buscarComponentesKitVirtual — orquestração', () => {
  function depsFake(opts: {
    candidatos: CandidatoBrutoML[];
    itemIdsLocais?: string[];
    bridges?: ItemBridge[];
    catalogo?: CatalogoLocalItem[];
  }): BuscarComponentesDeps {
    return {
      buscarPagina: async () => ({ produtos: opts.candidatos, searchAfterHash: null }),
      listarItemIdsLocais: async () => opts.itemIdsLocais ?? [],
      buscarUserProductIds: async () => opts.bridges ?? [],
      buscarCatalogoLocal: async () => opts.catalogo ?? [],
    };
  }

  it('separa elegíveis (available) de inelegíveis (non_available), preservando reasons', async () => {
    const deps = depsFake({
      candidatos: [
        candidato({ userProductId: 'UP-ok', type: 'available' }),
        candidato({
          userProductId: 'UP-multicor', type: 'non_available',
          reasons: [{ id: 'COMPONENT_NOT_MIGRATED_TO_UP', message: 'não migrado' }],
        }),
      ],
    });
    const r = await buscarComponentesKitVirtual(deps);
    expect(r.elegiveis.map((c) => c.userProductId)).toEqual(['UP-ok']);
    expect(r.inelegiveis).toHaveLength(1);
    expect(r.inelegiveis[0].reasons).toEqual([{ id: 'COMPONENT_NOT_MIGRATED_TO_UP', message: 'não migrado' }]);
  });

  it('listaIncompleta: false quando o ML encerra a lista sem cursor; true quando a paginação para por defesa', async () => {
    const completa = await buscarComponentesKitVirtual(depsFake({ candidatos: [candidato({ userProductId: 'A' })] }));
    expect(completa.listaIncompleta).toBe(false);
    const travada = await buscarComponentesKitVirtual({
      ...depsFake({ candidatos: [] }),
      buscarPagina: async () => ({ produtos: [candidato({ userProductId: 'A' })], searchAfterHash: 'mesmo-hash' }),
    });
    expect(travada.listaIncompleta).toBe(true);
  });

  it('não chama buscarUserProductIds/buscarCatalogoLocal quando a org não tem item local nenhum', async () => {
    const listarItemIdsLocais = vi.fn(async () => [] as string[]);
    const buscarUserProductIds = vi.fn(async () => [] as ItemBridge[]);
    const buscarCatalogoLocal = vi.fn(async () => [] as CatalogoLocalItem[]);
    await buscarComponentesKitVirtual({
      buscarPagina: async () => ({ produtos: [candidato({ userProductId: 'UP-1' })], searchAfterHash: null }),
      listarItemIdsLocais, buscarUserProductIds, buscarCatalogoLocal,
    });
    expect(buscarUserProductIds).not.toHaveBeenCalled();
    expect(buscarCatalogoLocal).not.toHaveBeenCalled();
  });

  it('ponta a ponta: busca ML + ponte + catálogo local enriquecem o resultado final', async () => {
    const deps = depsFake({
      candidatos: [candidato({ userProductId: 'UP-1' })],
      itemIdsLocais: ['MLB1'],
      bridges: [{ itemId: 'MLB1', userProductId: 'UP-1', precoAtualML: 149.9, categoriaMlId: 'MLB1234' }],
      catalogo: [{ itemId: 'MLB1', codigo: '001', codigoPai: '000', custo: 9.9, origem: 'nacional', kitMultiplicador: null }],
    });
    const r = await buscarComponentesKitVirtual(deps);
    expect(r.elegiveis[0]).toMatchObject({
      codigo: '001', codigoPai: '000', custo: 9.9, origem: 'nacional',
      precoAtualML: 149.9, categoriaMlId: 'MLB1234',
    });
  });
});

// O item plano UP é ancorado pelo SKU (ADR-0088 "Ancoragem"): `variacao_id` é nullable e estava
// NULL em 156/156 linhas em produção (medido 2026-09-10), então resolver por ela deixava todo
// componente UP sem custo/origem/kit_multiplicador na tela de montagem do kit. Mas o SKU sozinho
// não identifica: 136 dos 156 SKUs têm variação duplicada (re-ingest, ADR-0108) — quem desambigua
// é o `codigo_pai` do anúncio vendido.
describe('escolherVariacaoPorCodigo', () => {
  const linha = (
    codigo: string, custo: number | null, codigo_pai: string, atualizado_em: string | null,
    origem: 'nacional' | 'importado' | null = 'nacional', kit_multiplicador: number | null = null,
  ) => ({ codigo, custo, atualizado_em, familias: { codigo_pai, origem, kit_multiplicador } });

  it('resolve a variação pelo par (codigo_pai, sku)', () => {
    const m = escolherVariacaoPorCodigo([linha('00220566', 12.5, 'PAI1', '2026-09-01T00:00:00Z')]);
    expect(m.get(chaveVariacao('PAI1', '00220566'))).toEqual({ custo: 12.5, origem: 'nacional', kitMultiplicador: null, medidas: { alturaCm: null, larguraCm: null, comprimentoCm: null, pesoGramas: null } });
  });

  // O incidente registrado em docs/reference/edge-functions.md: o código `26705421` existe em duas
  // famílias com GTINs diferentes e `atualizado_em` IDÊNTICO — desempatar por data caiu na família
  // errada. Escopar por codigo_pai remove a escolha arbitrária em vez de mascará-la.
  it('mesmo código em duas famílias com data IDÊNTICA: cada codigo_pai fica com a sua', () => {
    const m = escolherVariacaoPorCodigo([
      linha('26705421', 9.9, 'PAI_A', '2026-01-10T00:00:00Z', 'nacional'),
      linha('26705421', 14.2, 'PAI_B', '2026-01-10T00:00:00Z', 'importado'),
    ]);
    expect(m.get(chaveVariacao('PAI_A', '26705421'))).toMatchObject({ custo: 9.9, origem: 'nacional' });
    expect(m.get(chaveVariacao('PAI_B', '26705421'))).toMatchObject({ custo: 14.2, origem: 'importado' });
  });

  // Dentro do MESMO codigo_pai a duplicata é re-ingest do mesmo produto — aí o ADR-0108 vale.
  it('re-ingest do mesmo produto: vence a mais recente, com custo e origem da MESMA linha', () => {
    const m = escolherVariacaoPorCodigo([
      linha('X', 9.9, 'PAI1', '2026-01-10T00:00:00Z', 'nacional'),
      linha('X', 14.2, 'PAI1', '2026-08-30T00:00:00Z', 'importado'),
      linha('X', 11.0, 'PAI1', '2026-04-02T00:00:00Z', 'nacional'),
    ]);
    expect(m.get(chaveVariacao('PAI1', 'X'))).toMatchObject({ custo: 14.2, origem: 'importado' });
  });

  it('ordem do banco não importa: a mais recente vence mesmo vindo primeiro', () => {
    const m = escolherVariacaoPorCodigo([
      linha('X', 14.2, 'PAI1', '2026-08-30T00:00:00Z'),
      linha('X', 9.9, 'PAI1', '2026-01-10T00:00:00Z'),
    ]);
    expect(m.get(chaveVariacao('PAI1', 'X'))?.custo).toBe(14.2);
  });

  it('sem atualizado_em perde de qualquer data (e não vira NaN no comparador)', () => {
    const m = escolherVariacaoPorCodigo([
      linha('X', 9.9, 'PAI1', null),
      linha('X', 14.2, 'PAI1', '2026-01-10T00:00:00Z'),
    ]);
    expect(m.get(chaveVariacao('PAI1', 'X'))?.custo).toBe(14.2);
  });

  it('todas sem data: mantém a primeira, sem escolher no acaso', () => {
    const m = escolherVariacaoPorCodigo([linha('X', 9.9, 'PAI1', null), linha('X', 14.2, 'PAI1', null)]);
    expect(m.get(chaveVariacao('PAI1', 'X'))?.custo).toBe(9.9);
  });

  it('custo null é preservado (o front trata como campo faltante, não como zero)', () => {
    const m = escolherVariacaoPorCodigo([linha('X', null, 'PAI1', '2026-08-30T00:00:00Z')]);
    expect(m.get(chaveVariacao('PAI1', 'X'))?.custo).toBeNull();
  });

  // O supabase-js devolve o embed como objeto OU array conforme a cardinalidade inferida.
  it('aceita a família embutida como array (shape alternativo do supabase-js)', () => {
    const m = escolherVariacaoPorCodigo([
      { codigo: 'X', custo: 7.5, atualizado_em: null, familias: [{ codigo_pai: 'PAI1', origem: 'importado', kit_multiplicador: 3 }] },
    ]);
    expect(m.get(chaveVariacao('PAI1', 'X'))).toEqual({ custo: 7.5, origem: 'importado', kitMultiplicador: 3, medidas: { alturaCm: null, larguraCm: null, comprimentoCm: null, pesoGramas: null } });
  });

  it('linha sem família não entra no mapa (não há como escopar o código)', () => {
    const m = escolherVariacaoPorCodigo([{ codigo: 'X', custo: 7.5, atualizado_em: null, familias: null }]);
    expect(m.size).toBe(0);
  });

  it('lista vazia → mapa vazio', () => {
    expect(escolherVariacaoPorCodigo([]).size).toBe(0);
  });
});

describe('escolherVariacaoPorCodigo — medidas da MESMA linha vencedora', () => {
  const linha = (
    codigo_pai: string, atualizado_em: string | null, altura_cm: number | null, peso_gramas: number | null,
  ) => ({
    codigo: 'X', custo: 1, atualizado_em, altura_cm, largura_cm: 10, comprimento_cm: 20, peso_gramas,
    familias: { codigo_pai, origem: 'nacional' as const, kit_multiplicador: null },
  });

  it('SKU duplicado em duas famílias: cada codigo_pai fica com as medidas da sua família', () => {
    const m = escolherVariacaoPorCodigo([linha('PAI_A', '2026-01-10T00:00:00Z', 5, 100), linha('PAI_B', '2026-01-10T00:00:00Z', 9, 900)]);
    expect(m.get(chaveVariacao('PAI_A', 'X'))?.medidas).toEqual({ alturaCm: 5, larguraCm: 10, comprimentoCm: 20, pesoGramas: 100 });
    expect(m.get(chaveVariacao('PAI_B', 'X'))?.medidas).toEqual({ alturaCm: 9, larguraCm: 10, comprimentoCm: 20, pesoGramas: 900 });
  });

  it('re-ingest no mesmo codigo_pai: medidas da linha mais recente (a mesma do custo)', () => {
    const m = escolherVariacaoPorCodigo([linha('PAI1', '2026-01-10T00:00:00Z', 5, 100), linha('PAI1', '2026-08-30T00:00:00Z', 7, 300)]);
    expect(m.get(chaveVariacao('PAI1', 'X'))?.medidas).toEqual({ alturaCm: 7, larguraCm: 10, comprimentoCm: 20, pesoGramas: 300 });
  });
});

describe('enriquecerComponentes — listingTypeId e medidas', () => {
  it('copia listingTypeId da ponte e medidas do catálogo; sem item local → null', () => {
    const medidas = { alturaCm: 1, larguraCm: 2, comprimentoCm: 3, pesoGramas: 4 };
    const r = enriquecerComponentes(
      [candidato({ userProductId: 'UP-1' }), candidato({ userProductId: 'UP-2' })],
      [{ itemId: 'MLB1', userProductId: 'UP-1', precoAtualML: 10, categoriaMlId: 'C', listingTypeId: 'gold_special' }],
      [{ itemId: 'MLB1', codigo: 'A', codigoPai: 'P', custo: 1, origem: 'nacional', kitMultiplicador: null, medidas }],
    );
    expect(r[0].listingTypeId).toBe('gold_special');
    expect(r[0].medidas).toEqual(medidas);
    expect(r[1].listingTypeId).toBeNull();
    expect(r[1].medidas).toBeNull();
  });
});

describe('buscarComponentesKitVirtual — cadeia local em paralelo à paginação do ML', () => {
  it('ponte e catálogo local rodam antes da busca no ML terminar', async () => {
    let liberarML!: () => void;
    const mlPendente = new Promise<void>((r) => { liberarML = r; });
    const ordem: string[] = [];
    const deps: BuscarComponentesDeps = {
      buscarPagina: async () => { await mlPendente; ordem.push('ml'); return { produtos: [], searchAfterHash: null }; },
      listarItemIdsLocais: async () => ['MLB1'],
      buscarUserProductIds: async () => {
        ordem.push('ponte');
        return [{ itemId: 'MLB1', userProductId: 'UP1', precoAtualML: null, categoriaMlId: null, listingTypeId: null }];
      },
      buscarCatalogoLocal: async () => { ordem.push('catalogo'); return []; },
    };
    const resultado = buscarComponentesKitVirtual(deps);
    await new Promise((r) => setTimeout(r, 0));
    expect(ordem).toEqual(['ponte', 'catalogo']);
    liberarML();
    await resultado;
    expect(ordem).toEqual(['ponte', 'catalogo', 'ml']);
  });
});

// Medido em 30/12/2026: sem termo o ML encerra em 804 candidatos e omite anúncios aptos antigos;
// com termo devolve, mas só reconhece título e MLB, nunca o SKU da casa.
describe('busca pelo código do produto', () => {
  it('só dígitos (4+) conta como código', () => {
    expect(['02844303', '5807'].map(pareceCodigo)).toEqual([true, true]);
    expect(['lápis', '12', 'MLB7165227732', '4/6 600g'].map(pareceCodigo)).toEqual([false, false, false, false]);
  });

  it('busca cada MLB no ML e junta os candidatos sem repetir', async () => {
    const buscar = vi.fn(async (mlb: string) => ({
      produtos: [candidato({ userProductId: 'UP-comum' }), candidato({ userProductId: `UP-${mlb}` })], searchAfterHash: null,
    }));
    const r = await buscarComponentesDosItens(['MLB1', 'MLB2'], buscar);
    expect(buscar.mock.calls.map((c) => c[0])).toEqual(['MLB1', 'MLB2']);
    expect(r.produtos.map((p) => p.userProductId)).toEqual(['UP-comum', 'UP-MLB1', 'UP-MLB2']);
    expect(r.completo).toBe(true);
  });

  it('um MLB que falha vira lista incompleta; todos falhando sobe o erro', async () => {
    const buscar = async (mlb: string) => {
      if (mlb === 'MLB2') throw new Error('ML 500');
      return { produtos: [candidato({ userProductId: 'UP-1' })], searchAfterHash: null };
    };
    const r = await buscarComponentesDosItens(['MLB1', 'MLB2'], buscar);
    expect(r).toMatchObject({ completo: false, produtos: [{ userProductId: 'UP-1' }] });
    await expect(buscarComponentesDosItens(['MLB2'], buscar)).rejects.toThrow('ML 500');
  });

  it('soma o achado por código ao da busca por texto', async () => {
    const r = await buscarComponentesKitVirtual({
      buscarPagina: async () => ({ produtos: [candidato({ userProductId: 'UP-texto' })], searchAfterHash: null }),
      buscarPorCodigo: async () => ({
        produtos: [candidato({ userProductId: 'UP-texto' }), candidato({ userProductId: 'UP-codigo' })], completo: true,
      }),
      listarItemIdsLocais: async () => [], buscarUserProductIds: async () => [], buscarCatalogoLocal: async () => [],
    });
    expect(r.elegiveis.map((c) => c.userProductId)).toEqual(['UP-texto', 'UP-codigo']);
    expect(r.listaIncompleta).toBe(false);
  });
});
