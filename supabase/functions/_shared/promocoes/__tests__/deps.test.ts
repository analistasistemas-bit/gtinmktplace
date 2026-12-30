import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Só a fiação de cache de criarTarifaEm: Redis e ML mockados (o client real lê Deno.env).
const m = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), lp: vi.fn(), frete: vi.fn() }));
vi.mock('../../redis/client.ts', () => ({
  redisGet: (k: string) => m.get(k),
  redisSet: (k: string, v: string, ttl?: number) => m.set(k, v, ttl),
}));
vi.mock('../../ml/listing-prices.ts', () => ({
  buscarListingPriceComRetentativa: (_t: string, _p: number, _c: string, _l: string, esperas?: number[]) => m.lp(esperas),
  comissaoDeComProveniencia: (c: unknown) => ({ valor: c, proveniencia: 'official' }),
}));
vi.mock('../../ml/frete.ts', () => ({ buscarFreteVendedorComProveniencia: () => m.frete() }));
const publishJSON = vi.hoisted(() => vi.fn());
vi.mock('../../queue.ts', () => ({ qstashClient: () => ({ publishJSON }) }));
import { criarTarifaEm, depsDescoberta, depsLista, falharLeitura } from '../deps.ts';

const cx = { orgId: 'o', mlUserId: 'u', token: 't' };
const q = { preco: 100, categoria: 'MLB1', listingType: 'gold_special', dim: null } as never;

describe('criarTarifaEm', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    m.lp.mockResolvedValue({ percentual: 16, fixa: 0 });
    m.frete.mockResolvedValue({ valor: 20, proveniencia: 'official' });
  });

  it('padrão: hit no cache não consulta o ML', async () => {
    m.get.mockResolvedValue(JSON.stringify(7));
    expect(await criarTarifaEm(cx)(q)).toEqual({ comissao: 7, frete: 7 });
    expect(m.lp).not.toHaveBeenCalled();
    expect(m.frete).not.toHaveBeenCalled();
  });

  it('fresco: não lê o cache, consulta o ML e grava', async () => {
    m.get.mockResolvedValue(JSON.stringify(7));
    expect(await criarTarifaEm(cx, { fresco: true })(q)).toEqual({ comissao: { percentual: 16, fixa: 0 }, frete: 20 });
    expect(m.get).not.toHaveBeenCalled();
    expect(m.set).toHaveBeenCalledTimes(2);
  });

  it('disjuntor: retentativa esgotada uma vez → as próximas da execução falham sem esperar', async () => {
    m.get.mockResolvedValue(null);
    m.lp.mockRejectedValue(new Error('listing_prices gold_special 429: local_rate_limited'));
    const tarifaEm = criarTarifaEm(cx);
    await expect(tarifaEm(q)).rejects.toThrow(/429/);
    await expect(tarifaEm(q)).rejects.toThrow(/429/);
    expect(m.lp.mock.calls).toEqual([[undefined], [[]]]);
  });

  it('semRetentativa: já a primeira consulta de comissão sai sem esperas', async () => {
    m.get.mockResolvedValue(null);
    await criarTarifaEm(cx, { semRetentativa: true })(q);
    expect(m.lp.mock.calls).toEqual([[[]]]);
  });
});

describe('fila da leitura (546 na Anittaço, 29/12/2026)', () => {
  const leitura = { etapa: 'promocao' as const, org_id: 'o', promocao_id: 'P-1', tipo: 'DEAL', rodada: '2026-12-29T14:10:59.191Z', cursor: null };
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('Deno', { env: { get: () => 'https://x' } });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('leituras em fila única, com aviso quando esgota; a descoberta fica fora (o scroll_id vence em 5 min)', async () => {
    await depsLista({} as never, cx).enfileirar(leitura);
    await depsDescoberta({} as never, cx).continuar({ etapa: 'descoberta', org_id: 'o2', rodada: leitura.rodada, scroll_id: null, listadas: [], achadas: [], falhas: 0 });
    const [a, b] = publishJSON.mock.calls.map(([x]) => x);
    expect(a.flowControl).toEqual({ key: 'sincronizar-promocoes', parallelism: 1 });
    expect(b.flowControl).toBeUndefined();
    expect(a.failureCallback).toBe('https://x/functions/v1/sincronizar-promocoes');
    expect(b.failureCallback).toBeUndefined();
  });

  it('falharLeitura só solta a reserva da própria rodada', async () => {
    const eqs: unknown[][] = [];
    let gravado: unknown;
    const q = { eq: (...a: unknown[]) => { eqs.push(a); return q; }, then: (r: (v: unknown) => void) => r({ error: null }) };
    await falharLeitura({ from: () => ({ update: (v: unknown) => { gravado = v; return q; } }) } as never, leitura, 'x');
    expect(gravado).toEqual({ erro: 'x', rodada_em_curso: null });
    expect(eqs).toEqual([['org_id', 'o'], ['promocao_id', 'P-1'], ['rodada_em_curso', leitura.rodada]]);
  });
});

describe('carregarCadastro — Kit Virtual (emenda ADR-0154 2026-12-16)', () => {
  const fam = { ml_item_id: 'MLBPECA', origem: 'nacional', codigo_pai: 'P', kit_multiplicador: null, kit_base_codigo_pai: null, id: 'f', criado_em: '2026-01-01' };
  const lin = (id: string, codigo: string, custo: number, preco: number) => ({
    id, custo, preco, cor: null, codigo, gtin: '789', ml_variation_id: null, peso_gramas: 100, altura_cm: 5, largura_cm: 5,
    comprimento_cm: 5, atualizado_em: '2026-01-01', familias: fam,
  });
  const dados: Record<string, unknown[]> = {
    variacoes: [lin('a', '1', 10, 20), lin('b', '2', 3, 7)],
    anuncios_externos_itens: [], kit_variacao_skus: [], kit_variacao_componentes: [],
    familias: [{ id: 'f', codigo_pai: 'P', criado_em: '2026-01-01' }],
    kits_virtuais: [{ ml_item_id: 'MLBKIT', ml_user_product_id: 'UPK', kits_virtuais_componentes: [
      { codigo_pai: 'P', codigo: '1', quantidade: 1 }, { codigo_pai: 'P', codigo: '2', quantidade: 2 }] }],
  };
  const chamadas: { tabela: string; filtros: string[] }[] = [];
  const admin = {
    from(tabela: string) {
      const filtros: string[] = [];
      chamadas.push({ tabela, filtros });
      const b: Record<string, unknown> = {};
      for (const f of ['select', 'not', 'order']) b[f] = () => b;
      b.eq = (col: string, val: string) => { filtros.push(`${col}=${val}`); return b; };
      b.in = (col: string, vals: string[]) => { filtros.push(`${col} in ${vals.join()}`); return b; };
      b.is = (col: string, val: unknown) => { filtros.push(`${col} is ${val}`); return b; };
      let ini = '', fim = '~';
      b.gte = (_c: string, v: string) => { ini = v; return b; };
      b.lt = (_c: string, v: string) => { fim = v; return b; };
      b.range = async (de: number, ate: number) => ({
        data: (dados[tabela] as { id?: string }[]).filter((x) => tabela !== 'variacoes' || (x.id! >= ini && x.id! < fim)).slice(de, ate + 1), error: null,
      });
      return b;
    },
  };

  it('variações em faixas de id: todas, uma vez só, em ordem, inclusive nas bordas e com faixa de mais de uma página', async () => {
    const { carregarCadastro } = await import('../deps.ts');
    const h = '0123456789abcdef';
    const ids = [...[...h].flatMap((d) => [`${d}0000000-0000-0000-0000-000000000000`, `${d}fffffff-ffff-4fff-bfff-ffffffffffff`]),
      ...Array.from({ length: 1500 }, (_, i) => `3${String(i).padStart(7, '0')}-0000-4000-8000-000000000000`)].sort();
    const antes = dados.variacoes;
    dados.variacoes = [...new Set(ids)].map((id) => lin(id, id, 1, 2));
    try {
      const c = await carregarCadastro(admin as never, 'org1');
      expect([...c.porId.keys()].filter((k) => !k.startsWith('kit_virtual'))).toEqual([...new Set(ids)]);
    } finally { dados.variacoes = antes; }
  });

  it('lê o conteúdo só das bases de kit vinculado, na org e fora de família-kit', async () => {
    const { carregarCadastro } = await import('../deps.ts');
    const { resolverPack } = await import('../cadastro.ts');
    const antes = { v: dados.variacoes, f: dados.familias, k: dados.kits_virtuais };
    dados.kits_virtuais = [];
    dados.variacoes = [{ ...lin('k', '99', 17.88, 59.9), gtin: null, familias: { ...fam, ml_item_id: 'MLBK4', codigo_pai: '98', kit_multiplicador: 4, kit_base_codigo_pai: 'BASE' } }];
    dados.familias = [{ id: 'b', codigo_pai: 'BASE', atributos_ml: [{ id: 'UNITS_PER_PACK', value_name: '12' }] }];
    chamadas.length = 0;
    try {
      const c = await carregarCadastro(admin as never, 'org1');
      expect(resolverPack(c, { item_id: 'MLBK4', variation_id: null, sku: '99', gtin: null }, 48)).toMatchObject({ custo: 17.88, kit: 4 });
      expect(chamadas.filter((x) => x.tabela === 'familias').map((x) => x.filtros)).toEqual([['org_id=org1', 'codigo_pai in BASE', 'kit_multiplicador is null']]);
    } finally { dados.variacoes = antes.v; dados.familias = antes.f; dados.kits_virtuais = antes.k; }
  });

  it('compõe o kit com org em todas as tabelas e sem filtro de status', async () => {
    chamadas.length = 0;
    const { carregarCadastro } = await import('../deps.ts');
    const { resolverPack } = await import('../cadastro.ts');
    const c = await carregarCadastro(admin as never, 'org1');
    // org pequena: uma consulta só de variações (retrato único do cadastro)
    expect(chamadas.filter((x) => x.tabela === 'variacoes')).toHaveLength(1);
    expect(resolverPack(c, { item_id: 'MLBKIT', variation_id: null, sku: '1', gtin: '789' }, null))
      .toMatchObject({ custo: 16, piso: 34, origem: 'nacional' });
    const kv = chamadas.find((x) => x.tabela === 'kits_virtuais')!;
    expect(kv.filtros).toEqual(['org_id=org1']);
    for (const x of chamadas.filter((y) => y.tabela === 'variacoes')) expect(x.filtros).toEqual(['org_id=org1', 'familias.org_id=org1']);
    expect(chamadas.find((x) => x.tabela === 'familias')!.filtros).toEqual(['org_id=org1']);
    // catálogo do kit pelo User Product
    expect(resolverPack(c, { item_id: 'MLBCAT', variation_id: null, sku: '1', gtin: '789', user_product_id: 'UPK' }, null))
      .toMatchObject({ custo: 16 });
  });
});
