import { describe, expect, it, vi } from 'vitest';
import {
  buscarConexaoPorHash, buscarPorTitulo, chamarPreparar, criadorAdminAtivo, gravarChamada, itemDaOperacao, lerContaAds, lerGruposAds,
  lerLoja, lerPedidos, lerSyncAds, listarMlbs, marcarUso, mlbsDoCadastro, nomesDasFamilias, orgAtivaComModulo, vinculos,
} from '../deps-banco.ts';

const ORG = 'org-A';
type Op = [string, ...unknown[]];
type Chamada = { tabela: string; ops: Op[] };
type Res = { data: unknown; error: { message: string } | null };

/** Cliente Supabase falso: registra cada operação encadeada e responde, por tabela, na ordem da fila. */
function fake(filas: Record<string, (Res | ((c: Chamada) => Res))[]>) {
  const chamadas: Chamada[] = [];
  const admin = {
    from(tabela: string) {
      const c: Chamada = { tabela, ops: [] };
      chamadas.push(c);
      const b: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'not', 'in', 'gt', 'order', 'limit', 'range', 'or', 'ilike', 'gte', 'lte', 'maybeSingle', 'update', 'insert']) {
        b[m] = (...a: unknown[]) => { c.ops.push([m, ...a]); return b; };
      }
      b.then = (ok: (r: Res) => unknown, falha: (e: unknown) => unknown) => {
        const prox = filas[tabela]?.shift();
        if (!prox) return Promise.reject(new Error(`sem resposta para ${tabela}`)).then(ok, falha);
        return Promise.resolve(typeof prox === 'function' ? prox(c) : prox).then(ok, falha);
      };
      return b;
    },
    /** RPC responde pela fila `rpc:<nome>`; os argumentos ficam em `['rpc', args]`. */
    rpc(nome: string, args: unknown) {
      const b = admin.from(`rpc:${nome}`);
      chamadas[chamadas.length - 1].ops.push(['rpc', args]);
      return b;
    },
  };
  return { admin: admin as never, chamadas };
}
/** Resposta que aplica eq / not-is-null / in / gt da chamada sobre linhas em memória (embed por `tabela.coluna`). */
const valor = (r: unknown, k: string): unknown => k.split('.').reduce<unknown>((o, p) => {
  const x = Array.isArray(o) ? o[0] : o;
  return x == null ? undefined : (x as Record<string, unknown>)[p];
}, r);
const filtrar = (linhas: unknown[]) => (c: Chamada): Res => ({
  error: null,
  data: linhas.filter((r) => c.ops.every(([m, k, a]) => {
    if (!['eq', 'not', 'in', 'gt', 'gte', 'lte'].includes(m)) return true;
    const v = valor(r, k as string);
    if (m === 'eq') return v === a;
    if (m === 'not') return v != null;
    if (m === 'in') return (a as unknown[]).includes(v);
    if (m === 'gt') return typeof v === 'string' && v > (a as string);
    if (m === 'gte') return typeof v === 'string' && v >= (a as string);
    if (m === 'lte') return typeof v === 'string' && v <= (a as string);
    return true;
  })),
});
const tem = (c: Chamada, ...op: Op) => c.ops.some((o) => JSON.stringify(o) === JSON.stringify(op));
const ok = (data: unknown): Res => ({ data, error: null });
const ERRO: Res = { data: null, error: { message: 'fora' } };

describe('vinculos', () => {
  it('MLB: filhos publicados da org + anúncio pai legado, ambos filtrados por org, deduplicados por MLB', async () => {
    const { admin, chamadas } = fake({
      anuncios_externos_itens: [ok([{ item_externo_id: 'MLB1', user_product_id: 'MLBU9', family_id: '123', sku: 'S1', anuncios_externos: { codigo_pai: 'P1' } }])],
      anuncios_externos: [ok([{ item_externo_id: 'MLB1', codigo_pai: 'P1' }, { item_externo_id: 'MLB1', codigo_pai: 'P1' }])],
    });
    expect(await vinculos(admin, ORG, { mlb: 'MLB1' })).toEqual([
      { mlb: 'MLB1', mlbu: 'MLBU9', familia_ml: '123', sku: 'S1', codigo_pai: 'P1' },
    ]);
    const [itens, pais] = chamadas;
    for (const c of [itens, pais]) {
      expect(tem(c, 'eq', 'org_id', ORG)).toBe(true);
      expect(tem(c, 'eq', 'item_externo_id', 'MLB1')).toBe(true);
      expect(tem(c, 'limit', 200)).toBe(true);
    }
    expect(tem(itens, 'eq', 'retirado', false)).toBe(true);
    expect(tem(itens, 'not', 'item_externo_id', 'is', null)).toBe(true);
    expect(tem(itens, 'eq', 'anuncios_externos.status', 'publicado')).toBe(true);
    expect(tem(itens, 'eq', 'anuncios_externos.canal', 'mercado_livre')).toBe(true);
    expect(tem(pais, 'eq', 'status', 'publicado')).toBe(true);
    expect(tem(pais, 'eq', 'canal', 'mercado_livre')).toBe(true);
  });

  it('MLB de user product: pai com MLB nulo, só o filho ativo da org casa', async () => {
    const pai = { id: 'a1', codigo_pai: 'P1', canal: 'mercado_livre', status: 'publicado', item_externo_id: null };
    const filho = (mlb: string, retirado: boolean, org = ORG) => ({
      org_id: org, retirado, item_externo_id: mlb, user_product_id: `U${mlb}`, family_id: 'F', sku: `S${mlb}`, anuncios_externos: pai,
    });
    // org-B com MLB, MLBU, SKU e família próprios: a deduplicação por MLB não pode esconder um vazamento.
    const linhas = [filho('MLB1', false), filho('MLB2', true), { ...filho('MLB8', false, 'org-B'), family_id: 'FB' }];
    const paiA = { ...pai, org_id: ORG };
    const { admin } = fake({
      anuncios_externos_itens: Array.from({ length: 7 }, () => filtrar(linhas)),
      anuncios_externos: Array.from({ length: 5 }, () => filtrar([paiA])),
      variacoes: [ok([])],
    });
    expect(await vinculos(admin, ORG, { mlb: 'MLB1' })).toEqual([
      { mlb: 'MLB1', mlbu: 'UMLB1', familia_ml: 'F', sku: 'SMLB1', codigo_pai: 'P1' },
    ]);
    expect(await vinculos(admin, ORG, { mlb: 'MLB2' })).toEqual([]);
    expect(await vinculos(admin, ORG, { mlb: 'MLB8' })).toEqual([]);
    expect(await vinculos(admin, ORG, { mlbu: 'UMLB8' })).toEqual([]);
    expect(await vinculos(admin, ORG, { familia_ml: 'FB' })).toEqual([]);
    expect(await vinculos(admin, ORG, { sku: 'SMLB8' })).toEqual([]);
  });

  it('SKU: filho (UP), código pai (legado) e variação legada, deduplicado por MLB e só publicados da org', async () => {
    const { admin, chamadas } = fake({
      anuncios_externos_itens: [ok([{ item_externo_id: 'MLB1', user_product_id: 'U1', family_id: 'F1', sku: 'X', anuncios_externos: { codigo_pai: 'P1' } }])],
      anuncios_externos: [
        ok([{ item_externo_id: 'MLB2', codigo_pai: 'X' }]),
        // publicados da org entre os MLBs das variações: MLB9 (fora da org / não publicado) fica de fora
        ok([{ item_externo_id: 'MLB3' }, { item_externo_id: 'MLB2' }]),
      ],
      variacoes: [ok([
        { codigo: 'X', familias: { ml_item_id: 'MLB3', codigo_pai: 'P3' } },
        { codigo: 'X', familias: { ml_item_id: 'MLB9', codigo_pai: 'P9' } },
        { codigo: 'X', familias: { ml_item_id: 'MLB2', codigo_pai: 'X' } },
      ])],
    });
    expect(await vinculos(admin, ORG, { sku: 'X' })).toEqual([
      { mlb: 'MLB1', mlbu: 'U1', familia_ml: 'F1', sku: 'X', codigo_pai: 'P1' },
      { mlb: 'MLB2', mlbu: null, familia_ml: null, sku: 'X', codigo_pai: 'X' },
      { mlb: 'MLB3', mlbu: null, familia_ml: null, sku: 'X', codigo_pai: 'P3' },
    ]);
    const [itens, pais, vars, publicados] = chamadas;
    expect(chamadas.map((c) => c.tabela)).toEqual(['anuncios_externos_itens', 'anuncios_externos', 'variacoes', 'anuncios_externos']);
    for (const c of chamadas) {
      expect(tem(c, 'eq', 'org_id', ORG)).toBe(true);
      expect(c.ops.some(([m]) => m === 'ilike')).toBe(false);
    }
    expect(tem(itens, 'eq', 'sku', 'X')).toBe(true);
    expect(tem(pais, 'eq', 'codigo_pai', 'X')).toBe(true);
    expect(tem(pais, 'eq', 'status', 'publicado')).toBe(true);
    expect(tem(pais, 'not', 'item_externo_id', 'is', null)).toBe(true);
    expect(tem(vars, 'eq', 'codigo', 'X')).toBe(true);
    expect(tem(vars, 'not', 'familias.ml_item_id', 'is', null)).toBe(true);
    expect(tem(publicados, 'in', 'item_externo_id', ['MLB3', 'MLB9', 'MLB2'])).toBe(true);
    expect(tem(publicados, 'eq', 'status', 'publicado')).toBe(true);
  });

  it('SKU sem variação legada não consulta publicados', async () => {
    const { admin, chamadas } = fake({ anuncios_externos_itens: [ok([])], anuncios_externos: [ok([])], variacoes: [ok([])] });
    expect(await vinculos(admin, ORG, { sku: 'Y' })).toEqual([]);
    expect(chamadas).toHaveLength(3);
  });

  it.each([
    [{ mlbu: 'MLBU5' }, 'user_product_id', 'MLBU5'],
    [{ familia_ml: '999999999999' }, 'family_id', '999999999999'],
  ])('%j: só os filhos, comparação exata e filtro de org', async (filtro, coluna, valor) => {
    const { admin, chamadas } = fake({ anuncios_externos_itens: [ok([])] });
    expect(await vinculos(admin, ORG, filtro)).toEqual([]);
    expect(chamadas).toHaveLength(1);
    expect(tem(chamadas[0], 'eq', 'org_id', ORG)).toBe(true);
    expect(tem(chamadas[0], 'eq', coluna, valor)).toBe(true);
    expect(chamadas[0].ops.some(([m]) => m === 'ilike')).toBe(false);
  });

  it('erro de leitura lança', async () => {
    const { admin } = fake({ anuncios_externos_itens: [ERRO], anuncios_externos: [ok([])], variacoes: [ok([])] });
    await expect(vinculos(admin, ORG, { sku: 'X' })).rejects.toThrow();
  });
});

describe('buscarPorTitulo', () => {
  const pub = (id: string, codigo_pai: string, item_externo_id: string | null, o: object = {}) =>
    ({ id, org_id: ORG, canal: 'mercado_livre', status: 'publicado', codigo_pai, item_externo_id, ...o });
  const fam = (codigo_pai: string, nome_pai: string, o: object = {}) =>
    ({ org_id: ORG, codigo_pai, nome_pai, titulo_ml: null, criado_em: '2026-10-01', ...o });
  const filho = (anuncio_externo_id: string, sku: string, item_externo_id: string, o: object = {}) =>
    ({ org_id: ORG, retirado: false, anuncio_externo_id, sku, item_externo_id, ...o });
  const vari = (codigo: string, codigo_pai: string, cor: string | null, tamanho: string | null, o: object = {}) =>
    ({ org_id: ORG, codigo, nome: cor, cor, tamanho, familias: { org_id: ORG, codigo_pai, ml_item_id: null }, ...o });
  const VAZIA = { candidatos: [], lista_cortada: false };
  const duas = (l: unknown[]) => [filtrar(l), filtrar(l)];

  it('texto sem palavra de 3 caracteres não consulta o banco', async () => {
    const { admin, chamadas } = fake({});
    for (const t of ['***', 'G M', '4']) expect(await buscarPorTitulo(admin, ORG, t)).toEqual(VAZIA);
    expect(chamadas).toHaveLength(0);
  });

  it('sem anúncio publicado não lê cadastro', async () => {
    const { admin, chamadas } = fake({ anuncios_externos: [ok([])] });
    expect(await buscarPorTitulo(admin, ORG, 'Camisa')).toEqual(VAZIA);
    expect(chamadas).toHaveLength(1);
  });

  it('título: os dois modelos, do mais recente ao mais antigo, com o nome mais recente; título bastando não lê variações', async () => {
    const { admin, chamadas } = fake({
      anuncios_externos: [filtrar([pub('a1', 'P1', 'MLB1'), pub('a2', 'P2', null), pub('a3', 'P3', 'MLB3')])],
      familias: [ok([fam('P2', 'Camisa UP', { criado_em: '2026-10-03' }), fam('P1', 'Camisa nova', { criado_em: '2026-10-02' }), fam('P1', 'Camisa velha'),
        fam('P3', 'Calça', { titulo_ml: 'Calça e Camisa' })])],
      anuncios_externos_itens: [filtrar([filho('a2', 's5', 'MLB5'), filho('a2', 's6', 'MLB6'), filho('a2', 's7', 'MLB7', { retirado: true })])],
    });
    expect(await buscarPorTitulo(admin, ORG, 'camisa')).toEqual({
      candidatos: [
        { codigo_pai: 'P2', titulo: 'Camisa UP', mlbs: ['MLB5', 'MLB6'] },
        { codigo_pai: 'P1', titulo: 'Camisa nova', mlbs: ['MLB1'] },
        { codigo_pai: 'P3', titulo: 'Calça', mlbs: ['MLB3'] },
      ], lista_cortada: false,
    });
    expect(chamadas.some((c) => c.tabela === 'variacoes')).toBe(false);
    for (const c of chamadas) {
      expect(tem(c, 'eq', 'org_id', ORG)).toBe(true);
      expect(c.ops.some(([m]) => m === 'range')).toBe(true);
    }
    const [pais] = chamadas;
    expect(tem(pais, 'eq', 'status', 'publicado')).toBe(true);
    expect(tem(pais, 'eq', 'canal', 'mercado_livre')).toBe(true);
    // pai de user products tem MLB nulo: não pode ser excluído
    expect(pais.ops.some(([m]) => m === 'not')).toBe(false);
    const itens = chamadas.find((c) => c.tabela === 'anuncios_externos_itens')!;
    expect(tem(itens, 'eq', 'retirado', false)).toBe(true);
    expect(tem(itens, 'in', 'anuncio_externo_id', ['a1', 'a2', 'a3'])).toBe(true);
  });

  it('cor e tamanho: user products pelo SKU do filho ativo; legado pelo MLB publicado da família', async () => {
    const { admin, chamadas } = fake({
      anuncios_externos: [filtrar([pub('a1', 'UP', null), pub('a2', 'LEG', 'MLB9')])],
      familias: [ok([fam('UP', 'Conjunto'), fam('LEG', 'Fita')])],
      anuncios_externos_itens: [filtrar([filho('a1', 's1', 'MLB1'), filho('a1', 's2', 'MLB2', { retirado: true })])],
      variacoes: duas([
        vari('s1', 'UP', 'Estampa Neon', '4'),
        vari('s1', 'UP', 'Neon lote velho', '6'), // mesmo SKU em lote antigo: vale a primeira (mais recente)
        vari('s2', 'UP', 'Estampa Neon', '6'), // filho retirado
        vari('s3', 'UP', 'Estampa Neon', '8'), // nunca publicada
        vari('c1', 'LEG', 'Neon', null, { familias: { org_id: ORG, codigo_pai: 'LEG', ml_item_id: 'MLB9' } }),
        vari('c2', 'LEG', 'Neon', null, { familias: { org_id: ORG, codigo_pai: 'LEG', ml_item_id: 'MLB8' } }), // outro anúncio
        vari('c3', 'LEG', 'Neon', null), // lote nunca publicado
      ]),
    });
    expect(await buscarPorTitulo(admin, ORG, 'neon')).toEqual({
      candidatos: [
        { codigo_pai: 'UP', titulo: 'Conjunto', mlbs: ['MLB1'], variacoes: [{ sku: 's1', cor: 'Estampa Neon', tamanho: '4', mlb: 'MLB1' }] },
        { codigo_pai: 'LEG', titulo: 'Fita', mlbs: ['MLB9'], variacoes: [{ sku: 'c1', cor: 'Neon', tamanho: null, mlb: 'MLB9' }] },
      ], lista_cortada: false,
    });
    const [v, vigentes] = chamadas.filter((c) => c.tabela === 'variacoes');
    for (const c of [v, vigentes]) {
      expect(tem(c, 'eq', 'org_id', ORG)).toBe(true);
      expect(tem(c, 'eq', 'familias.org_id', ORG)).toBe(true);
      expect(tem(c, 'order', 'criado_em', { ascending: false })).toBe(true);
    }
    expect(tem(vigentes, 'in', 'codigo', ['s1', 'c1'])).toBe(true);
    expect(vigentes.ops.some(([m]) => m === 'or')).toBe(false);
    expect(tem(v, 'in', 'familias.codigo_pai', ['UP', 'LEG'])).toBe(true);
    expect(tem(v, 'or', 'cor.ilike.%n__n%,nome.ilike.%n__n%,tamanho.ilike.%n__n%')).toBe(true);
    expect(tem(v, 'order', 'criado_em', { ascending: false })).toBe(true);
  });

  it('vale a variação vigente: cor que só existe num lote antigo do mesmo SKU não é achada', async () => {
    const velha = vari('s1', 'P1', 'Neon', '4');
    const nova = vari('s1', 'P1', 'Azul', '6');
    const { admin } = fake({
      anuncios_externos: [ok([pub('a1', 'P1', null)])], familias: [ok([fam('P1', 'Conjunto')])],
      anuncios_externos_itens: [ok([filho('a1', 's1', 'MLB1')])],
      // O filtro de texto do banco só devolve o lote velho; a segunda leitura traz os dois, o mais recente antes.
      variacoes: [ok([velha]), ok([nova, velha])],
    });
    expect(await buscarPorTitulo(admin, ORG, 'conjunto neon 4')).toEqual(VAZIA);
  });

  it('pai com MLB próprio e filho ativo do mesmo SKU: os dois anúncios aparecem', async () => {
    const { admin } = fake({
      anuncios_externos: [ok([pub('a1', 'P1', 'MLB100')])], familias: [ok([fam('P1', 'Fita')])],
      anuncios_externos_itens: [ok([filho('a1', 's1', 'MLB200')])],
      variacoes: duas([vari('s1', 'P1', 'Azul', null, { familias: { org_id: ORG, codigo_pai: 'P1', ml_item_id: 'MLB100' } })]),
    });
    expect((await buscarPorTitulo(admin, ORG, 'azul')).candidatos).toMatchObject([{ mlbs: ['MLB200', 'MLB100'] }]);
  });

  it('teto global de leituras por busca: para e avisa', async () => {
    const pais = Array.from({ length: 5000 }, (_, i) => pub(`a${i}`, `P${i}`, `MLB${i}`));
    const { admin, chamadas } = fake({
      anuncios_externos: Array.from({ length: 5 }, (_, i) => ok(pais.slice(i * 1000, (i + 1) * 1000))),
      familias: Array.from({ length: 60 }, () => ok([])), anuncios_externos_itens: Array.from({ length: 60 }, () => ok([])),
    });
    expect((await buscarPorTitulo(admin, ORG, 'neon')).lista_cortada).toBe(true);
    expect(chamadas.length).toBeLessThanOrEqual(40);
  });

  it('isolamento: outra organização não aparece em nenhuma fonte, nem com o mesmo código e SKU', async () => {
    const X = { org_id: 'org-B' };
    const { admin } = fake({
      anuncios_externos: [filtrar([pub('a1', 'P1', null), pub('b1', 'P1', 'MLBX', X), pub('b2', 'P2', 'MLBY', X), pub('a3', 'P3', 'MLB3', { status: 'erro' })])],
      familias: [filtrar([fam('P1', 'Conjunto'), fam('P1', 'Conjunto Neon alheio', X), fam('P2', 'Neon alheio', X)])],
      anuncios_externos_itens: [filtrar([filho('a1', 's1', 'MLB1'), filho('a1', 's9', 'MLBZ', X)])],
      variacoes: duas([
        vari('s9', 'P1', 'Neon', '4', { ...X, familias: { org_id: 'org-B', codigo_pai: 'P1', ml_item_id: 'MLBX' } }),
        vari('s1', 'P1', 'Neon', '4', { familias: { org_id: 'org-B', codigo_pai: 'P1', ml_item_id: null } }),
      ]),
    });
    expect(await buscarPorTitulo(admin, ORG, 'neon')).toEqual(VAZIA);
  });

  it('lê em páginas de 1000 e blocos de 100 códigos', async () => {
    const pais = Array.from({ length: 1001 }, (_, i) => pub(`a${i}`, `P${i}`, `MLB${i}`));
    const { admin, chamadas } = fake({
      anuncios_externos: [ok(pais.slice(0, 1000)), ok(pais.slice(1000))],
      familias: Array.from({ length: 11 }, () => filtrar(pais.map((p) => fam(p.codigo_pai, `Item ${p.id}`)))),
      anuncios_externos_itens: Array.from({ length: 11 }, () => ok([])),
    });
    const r = await buscarPorTitulo(admin, ORG, 'item');
    expect(r.candidatos).toHaveLength(10);
    expect(r.lista_cortada).toBe(true);
    const ps = chamadas.filter((c) => c.tabela === 'anuncios_externos');
    expect(ps.map((c) => c.ops.find(([m]) => m === 'range'))).toEqual([['range', 0, 999], ['range', 1000, 1999]]);
    for (const c of chamadas) for (const [m, , l] of c.ops) if (m === 'in') expect((l as unknown[]).length).toBeLessThanOrEqual(100);
  });

  it('teto de leitura de variações: avisa que a lista foi cortada, mesmo sem candidato', async () => {
    const cheia = ok(Array.from({ length: 1000 }, (_, i) => vari(`v${i}`, 'P1', 'Nada', null)));
    const { admin, chamadas } = fake({
      anuncios_externos: [ok([pub('a1', 'P1', 'MLB1')])], familias: [ok([fam('P1', 'Fita')])], anuncios_externos_itens: [ok([])],
      variacoes: Array.from({ length: 5 }, () => cheia),
    });
    expect(await buscarPorTitulo(admin, ORG, 'neon')).toEqual({ candidatos: [], lista_cortada: true });
    expect(chamadas.filter((c) => c.tabela === 'variacoes')).toHaveLength(5);
  });

  it('erro de leitura lança', async () => {
    await expect(buscarPorTitulo(fake({ anuncios_externos: [ERRO] }).admin, ORG, 'neon')).rejects.toThrow('agentes.titulo.pais');
  });
});

describe('listarMlbs', () => {
  it('distintos, crescentes como string, acima do cursor, das duas fontes da org', async () => {
    const { admin, chamadas } = fake({
      anuncios_externos: [ok([{ item_externo_id: 'MLB10' }, { item_externo_id: 'MLB9' }])],
      // Legado: várias cores com o mesmo MLB enchem a página; a próxima continua depois dele.
      anuncios_externos_itens: [
        ok([{ item_externo_id: 'MLB1' }, { item_externo_id: 'MLB1' }]),
        ok([{ item_externo_id: 'MLB2' }]),
      ],
    });
    expect(await listarMlbs(admin, ORG, 'MLB0', 2)).toEqual(['MLB1', 'MLB10']);
    for (const c of chamadas) {
      expect(tem(c, 'eq', 'org_id', ORG)).toBe(true);
      expect(tem(c, 'order', 'item_externo_id')).toBe(true);
      expect(tem(c, 'limit', 2)).toBe(true);
    }
    const [pais, filhos1, filhos2] = chamadas;
    expect(tem(pais, 'gt', 'item_externo_id', 'MLB0')).toBe(true);
    expect(tem(pais, 'eq', 'status', 'publicado')).toBe(true);
    expect(tem(filhos1, 'gt', 'item_externo_id', 'MLB0')).toBe(true);
    expect(tem(filhos1, 'eq', 'anuncios_externos.status', 'publicado')).toBe(true);
    expect(tem(filhos2, 'gt', 'item_externo_id', 'MLB1')).toBe(true);
  });

  it('cobre os dois modelos: pai legado com MLB e filhos de user products (pai sem MLB), retirado fora', async () => {
    const legado = { org_id: ORG, canal: 'mercado_livre', status: 'publicado', item_externo_id: 'MLB7' };
    const up = { org_id: ORG, canal: 'mercado_livre', status: 'publicado', item_externo_id: null, codigo_pai: 'P2' };
    const filhos = [
      { org_id: ORG, retirado: false, item_externo_id: 'MLB3', anuncios_externos: up },
      { org_id: ORG, retirado: true, item_externo_id: 'MLB4', anuncios_externos: up },
      { org_id: 'org-B', retirado: false, item_externo_id: 'MLB5', anuncios_externos: up },
    ];
    const { admin } = fake({ anuncios_externos: [filtrar([legado, up])], anuncios_externos_itens: [filtrar(filhos)] });
    expect(await listarMlbs(admin, ORG, null, 51)).toEqual(['MLB3', 'MLB7']);
  });

  it('sem cursor não filtra por gt', async () => {
    const { admin, chamadas } = fake({ anuncios_externos: [ok([])], anuncios_externos_itens: [ok([])] });
    expect(await listarMlbs(admin, ORG, null, 51)).toEqual([]);
    for (const c of chamadas) expect(c.ops.some(([m]) => m === 'gt')).toBe(false);
  });
});

describe('autenticação e auditoria', () => {
  it('buscarConexaoPorHash: busca só pelo hash; erro lança', async () => {
    const linha = { id: 'c1', org_id: ORG, expira_em: '2027-01-01T00:00:00Z', revogada_em: null };
    const { admin, chamadas } = fake({ agente_conexoes: [ok(linha), ok(null), ERRO] });
    expect(await buscarConexaoPorHash(admin, 'h')).toEqual(linha);
    expect(tem(chamadas[0], 'eq', 'hash', 'h')).toBe(true);
    expect(chamadas[0].ops.find(([m]) => m === 'select')?.[1]).toContain('permissoes');
    expect(chamadas[0].ops.find(([m]) => m === 'select')?.[1]).toContain('criada_por');
    expect(await buscarConexaoPorHash(admin, 'h')).toBeNull();
    await expect(buscarConexaoPorHash(admin, 'h')).rejects.toThrow();
  });

  it.each([
    ['admin ativo da mesma loja', { org_id: ORG, is_active: true, is_admin: true, is_super_admin: false }, true],
    ['rebaixado', { org_id: ORG, is_active: true, is_admin: false, is_super_admin: false }, false],
    ['inativo', { org_id: ORG, is_active: false, is_admin: true, is_super_admin: false }, false],
    ['admin de outra loja', { org_id: 'org-B', is_active: true, is_admin: true, is_super_admin: false }, false],
    ['suporte sem is_admin da loja', { org_id: ORG, is_active: true, is_admin: false, is_super_admin: true }, false],
    ['perfil inexistente', null, false],
  ])('criadorAdminAtivo: %s → %s, lendo o perfil pelo id do criador', async (_n, perfil, esperado) => {
    const { admin, chamadas } = fake({ profiles: [ok(perfil)] });
    expect(await criadorAdminAtivo(admin, ORG, 'u1')).toBe(esperado);
    expect(chamadas[0].tabela).toBe('profiles');
    expect(tem(chamadas[0], 'eq', 'id', 'u1')).toBe(true);
    expect(tem(chamadas[0], 'eq', 'org_id', ORG)).toBe(true);
  });

  it('criadorAdminAtivo: criador nulo → false sem consultar; erro de leitura → false', async () => {
    const { admin, chamadas } = fake({ profiles: [ERRO] });
    expect(await criadorAdminAtivo(admin, ORG, null)).toBe(false);
    expect(chamadas).toHaveLength(0);
    expect(await criadorAdminAtivo(admin, ORG, 'u1')).toBe(false);
  });

  it('criadorAdminAtivo: erro de leitura loga só o código fixo (Emenda 7)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { admin } = fake({ profiles: [ERRO] });
    await criadorAdminAtivo(admin, ORG, 'u1');
    expect(warn.mock.calls).toEqual([['[agentes] criador: verificacao_falhou']]);
    warn.mockRestore();
  });

  it.each([
    [{ modulos_habilitados: ['ads', 'agentes'], arquivada_em: null }, true],
    [{ modulos_habilitados: ['ads'], arquivada_em: null }, false],
    [{ modulos_habilitados: ['agentes'], arquivada_em: '2026-10-01T00:00:00Z' }, false],
    [null, false],
  ])('orgAtivaComModulo(%j) → %s, filtrando pelo id da org', async (linha, esperado) => {
    const { admin, chamadas } = fake({ organizations: [ok(linha)] });
    expect(await orgAtivaComModulo(admin, ORG)).toBe(esperado);
    expect(tem(chamadas[0], 'eq', 'id', ORG)).toBe(true);
  });

  it('orgAtivaComModulo: erro de leitura lança', async () => {
    const { admin } = fake({ organizations: [ERRO] });
    await expect(orgAtivaComModulo(admin, ORG)).rejects.toThrow();
  });

  it('marcarUso: atualiza só a conexão da org', async () => {
    const { admin, chamadas } = fake({ agente_conexoes: [ok(null)] });
    await marcarUso(admin, ORG, 'c1', new Date('2026-11-22T12:00:00Z'));
    expect(tem(chamadas[0], 'update', { ultimo_uso_em: '2026-11-22T12:00:00.000Z' })).toBe(true);
    expect(tem(chamadas[0], 'eq', 'org_id', ORG)).toBe(true);
    expect(tem(chamadas[0], 'eq', 'id', 'c1')).toBe(true);
  });

  it('gravarChamada: grava org e conexão; erro lança', async () => {
    const { admin, chamadas } = fake({ agente_chamadas: [ok(null), ERRO] });
    const linha = { orgId: ORG, conexaoId: 'c1', ferramenta: 'publiai_loja', alvo: null, resultado: 'ok' };
    await gravarChamada(admin, linha);
    expect(tem(chamadas[0], 'insert', {
      org_id: ORG, conexao_id: 'c1', ferramenta: 'publiai_loja', alvo: null, resultado: 'ok',
    })).toBe(true);
    await expect(gravarChamada(admin, linha)).rejects.toThrow();
  });
});

describe('lerLoja', () => {
  it('nome da org e apelido da conta ML da org', async () => {
    const { admin, chamadas } = fake({
      organizations: [ok({ nome: 'Loja A' })],
      marketplace_connections: [ok({ conta_label: 'LOJA_A', conta_externa_id: '123' })],
    });
    expect(await lerLoja(admin, ORG)).toEqual({ organizacao: 'Loja A', conta_ml: 'LOJA_A', conta_ml_id: '123' });
    expect(tem(chamadas[0], 'eq', 'id', ORG)).toBe(true);
    expect(tem(chamadas[1], 'eq', 'org_id', ORG)).toBe(true);
    expect(tem(chamadas[1], 'eq', 'canal', 'mercado_livre')).toBe(true);
  });

  it('sem apelido → conta_ml null (nunca o id); sem conexão → ambos null', async () => {
    const { admin } = fake({
      organizations: [ok({ nome: 'Loja A' }), ok({ nome: 'Loja A' })],
      marketplace_connections: [ok({ conta_label: null, conta_externa_id: '123' }), ok(null)],
    });
    expect(await lerLoja(admin, ORG)).toEqual({ organizacao: 'Loja A', conta_ml: null, conta_ml_id: '123' });
    expect(await lerLoja(admin, ORG)).toEqual({ organizacao: 'Loja A', conta_ml: null, conta_ml_id: null });
  });

  it('erro de leitura lança', async () => {
    const { admin } = fake({ organizations: [ERRO], marketplace_connections: [ok(null)] });
    await expect(lerLoja(admin, ORG)).rejects.toThrow();
  });
});

describe('leituras de Ads (Emenda 8): fechadas na loja', () => {
  const B = 'org-B';
  const dia = (org: string, ad_group_id: number, d: string, cost: number | string, coletado_em = `${d}T23:00:00Z`) => ({
    org_id: org, ad_group_id, dia: d, cost, clicks: 1, prints: 10, direct_amount: '10.50', indirect_amount: 0, total_amount: '20.00',
    direct_units: 1, units: 2, coletado_em,
  });
  const todasComOrg = (chamadas: Chamada[]) => {
    expect(chamadas.length).toBeGreaterThan(0);
    for (const c of chamadas) expect(tem(c, 'eq', 'org_id', ORG)).toBe(true);
  };
  const unico = (linhas: unknown[]) => (c: Chamada): Res => ({ error: null, data: (filtrar(linhas)(c).data as unknown[])[0] ?? null });

  it('lerSyncAds: só a loja pedida; sem linha → null; erro lança', async () => {
    const linhas = [
      { org_id: B, cobertura_desde: '2026-01-01', conta_cobertura_desde: '2026-01-01', ultimo_ok_em: 'x' },
      { org_id: ORG, cobertura_desde: '2026-11-01', conta_cobertura_desde: '2026-10-01', ultimo_ok_em: '2026-11-30T10:00:00Z', estado: 'ok' },
    ];
    const { admin, chamadas } = fake({ ml_ads_sync: [unico(linhas), unico(linhas.slice(0, 1))] });
    expect(await lerSyncAds(admin, ORG)).toEqual({ cobertura_desde: '2026-11-01', conta_cobertura_desde: '2026-10-01', ultimo_ok_em: '2026-11-30T10:00:00Z' });
    expect(await lerSyncAds(admin, ORG)).toBeNull();
    todasComOrg(chamadas);
    await expect(lerSyncAds(fake({ ml_ads_sync: [ERRO] }).admin, ORG)).rejects.toThrow('agentes.ads.sync');
  });

  it('lerContaAds: dias do período da loja, numeric convertido, paginado por range', async () => {
    const linhas = [dia(ORG, 0, '2026-11-01', '12.34'), dia(ORG, 0, '2026-10-31', 5), dia(B, 0, '2026-11-01', 99)];
    const { admin, chamadas } = fake({ ml_ads_conta_dia: [filtrar(linhas)] });
    expect(await lerContaAds(admin, ORG, '2026-11-01', '2026-11-30')).toEqual([
      { dia: '2026-11-01', cost: 12.34, direct_amount: 10.5, total_amount: 20, clicks: 1, prints: 10, coletado_em: '2026-11-01T23:00:00Z' },
    ]);
    todasComOrg(chamadas);
    expect(tem(chamadas[0], 'gte', 'dia', '2026-11-01')).toBe(true);
    expect(tem(chamadas[0], 'lte', 'dia', '2026-11-30')).toBe(true);
    expect(tem(chamadas[0], 'range', 0, 999)).toBe(true);
  });

  it('lerContaAds: mais de 1000 linhas lê a página seguinte', async () => {
    const cheia = ok(Array.from({ length: 1000 }, () => dia(ORG, 0, '2026-11-01', 1)));
    const { admin, chamadas } = fake({ ml_ads_conta_dia: [cheia, ok([dia(ORG, 0, '2026-11-02', 1)])] });
    expect(await lerContaAds(admin, ORG, '2026-11-01', '2026-11-30')).toHaveLength(1001);
    expect(chamadas.map((c) => c.ops.find(([m]) => m === 'range'))).toEqual([['range', 0, 999], ['range', 1000, 1999]]);
    await expect(lerContaAds(fake({ ml_ads_conta_dia: [ERRO] }).admin, ORG, 'a', 'b')).rejects.toThrow('agentes.ads.conta_dia');
  });

  it('lerGruposAds: duas lojas com o mesmo ad_group_id e a mesma família → só a pedida, com dias e membros dela', async () => {
    const dias = [
      dia(ORG, 7, '2026-11-01', '3.00'), dia(ORG, 7, '2026-11-02', 0, '2026-11-20T00:00:00Z'),
      dia(ORG, 8, '2026-11-01', 0), // sem gasto no período: não vem
      dia(ORG, 9, '2026-10-31', 50), // fora do período
      dia(B, 7, '2026-11-01', 100), dia(B, 7, '2026-11-03', 100), dia(B, 8, '2026-11-01', 100),
    ];
    const grupos = [
      { org_id: ORG, ad_group_id: 7, tipo: 'FAMILY', external_id: 'F1', campaign_id: 1, status: 'active' },
      { org_id: B, ad_group_id: 7, tipo: 'FAMILY', external_id: 'F1', campaign_id: 2, status: 'paused' },
    ];
    const itens = [
      { org_id: ORG, ad_group_id: 7, ml_item_id: 'MLB1' }, { org_id: ORG, ad_group_id: 7, ml_item_id: 'MLB2' },
      { org_id: B, ad_group_id: 7, ml_item_id: 'MLB1' }, { org_id: B, ad_group_id: 7, ml_item_id: 'MLBB' },
    ];
    const { admin, chamadas } = fake({ ml_ads_grupo_dia: [filtrar(dias)], ml_ads_grupo: [filtrar(grupos)], ml_ads_grupo_item: [filtrar(itens)] });
    expect(await lerGruposAds(admin, ORG, '2026-11-01', '2026-11-30')).toEqual([{
      ad_group_id: 7, tipo: 'FAMILY', status: 'active', familia_ml: 'F1',
      dias: [
        { dia: '2026-11-01', cost: 3, direct_amount: 10.5, total_amount: 20, coletado_em: '2026-11-01T23:00:00Z' },
        { dia: '2026-11-02', cost: 0, direct_amount: 10.5, total_amount: 20, coletado_em: '2026-11-20T00:00:00Z' },
      ],
      membros: ['MLB1', 'MLB2'],
    }]);
    todasComOrg(chamadas);
    expect(tem(chamadas[0], 'gte', 'dia', '2026-11-01')).toBe(true);
    expect(tem(chamadas[0], 'lte', 'dia', '2026-11-30')).toBe(true);
    for (const c of chamadas.slice(1)) expect(tem(c, 'in', 'ad_group_id', [7])).toBe(true);
  });

  it('lerGruposAds: sem gasto no período não consulta grupos; ITEM sem família', async () => {
    const { admin, chamadas } = fake({ ml_ads_grupo_dia: [ok([dia(ORG, 8, '2026-11-01', '0.00')])] });
    expect(await lerGruposAds(admin, ORG, '2026-11-01', '2026-11-30')).toEqual([]);
    expect(chamadas).toHaveLength(1);
    const { admin: a2 } = fake({
      ml_ads_grupo_dia: [ok([dia(ORG, 5, '2026-11-01', 1)])],
      ml_ads_grupo: [ok([{ ad_group_id: 5, tipo: 'ITEM', external_id: 'MLB5', status: 'active' }])],
      ml_ads_grupo_item: [ok([{ ad_group_id: 5, ml_item_id: 'MLB5' }])],
    });
    expect((await lerGruposAds(a2, ORG, '2026-11-01', '2026-11-30'))[0]).toMatchObject({ tipo: 'ITEM', familia_ml: null, membros: ['MLB5'] });
  });

  it('lerGruposAds: erro de leitura lança', async () => {
    await expect(lerGruposAds(fake({ ml_ads_grupo_dia: [ERRO] }).admin, ORG, '2026-11-01', '2026-11-30')).rejects.toThrow('agentes.ads.grupo_dia');
  });

  const pai = (org: string, extra: Record<string, unknown> = {}) => ({ org_id: org, canal: 'mercado_livre', status: 'publicado', codigo_pai: 'P1', ...extra });

  it('mlbsDoCadastro: mesmo MLB em duas lojas → só o publicado da pedida (pai legado e filho não retirado)', async () => {
    const pais = [pai(ORG, { item_externo_id: 'MLB7' }), pai(B, { item_externo_id: 'MLB8' }), pai(ORG, { item_externo_id: 'MLB9', status: 'erro' })];
    const filhos = [
      { org_id: ORG, retirado: false, item_externo_id: 'MLB1', anuncios_externos: pai(ORG) },
      { org_id: ORG, retirado: true, item_externo_id: 'MLB2', anuncios_externos: pai(ORG) },
      { org_id: B, retirado: false, item_externo_id: 'MLB3', anuncios_externos: pai(B) },
      { org_id: B, retirado: false, item_externo_id: 'MLB8', anuncios_externos: pai(B) },
    ];
    const { admin, chamadas } = fake({ anuncios_externos: [filtrar(pais)], anuncios_externos_itens: [filtrar(filhos)] });
    const r = await mlbsDoCadastro(admin, ORG, ['MLB1', 'MLB2', 'MLB3', 'MLB7', 'MLB8', 'MLB9']);
    expect([...r].sort()).toEqual(['MLB1', 'MLB7']);
    todasComOrg(chamadas);
    const p = chamadas.find((c) => c.tabela === 'anuncios_externos')!;
    const f = chamadas.find((c) => c.tabela === 'anuncios_externos_itens')!;
    expect(tem(p, 'eq', 'status', 'publicado')).toBe(true);
    expect(tem(f, 'eq', 'retirado', false)).toBe(true);
    expect(tem(f, 'eq', 'anuncios_externos.status', 'publicado')).toBe(true);
  });

  it('mlbsDoCadastro: blocos de 100; lista vazia não consulta', async () => {
    const mlbs = Array.from({ length: 250 }, (_, i) => `MLB${i}`);
    const { admin, chamadas } = fake({
      anuncios_externos: Array.from({ length: 3 }, () => ok([])), anuncios_externos_itens: Array.from({ length: 3 }, () => ok([])),
    });
    expect((await mlbsDoCadastro(admin, ORG, mlbs)).size).toBe(0);
    expect(chamadas).toHaveLength(6);
    const ins = chamadas.map((c) => c.ops.find(([m]) => m === 'in') as Op);
    for (const inn of ins) {
      expect(inn[1]).toBe('item_externo_id');
      expect((inn[2] as unknown[]).length).toBeLessThanOrEqual(100);
    }
    expect(ins.flatMap((inn) => inn[2] as string[])).toHaveLength(500);
    const vazio = fake({});
    expect((await mlbsDoCadastro(vazio.admin, ORG, [])).size).toBe(0);
    expect(vazio.chamadas).toHaveLength(0);
  });

  it('nomesDasFamilias: mesma família do ML em duas lojas → título da pedida (nome mais recente)', async () => {
    const filhos = [
      { org_id: ORG, retirado: false, item_externo_id: 'MLB1', family_id: 'F1', anuncios_externos: pai(ORG, { codigo_pai: 'PA' }) },
      { org_id: B, retirado: false, item_externo_id: 'MLB9', family_id: 'F1', anuncios_externos: pai(B, { codigo_pai: 'PB' }) },
      { org_id: B, retirado: false, item_externo_id: 'MLB8', family_id: 'F2', anuncios_externos: pai(B, { codigo_pai: 'PB' }) },
    ];
    // O banco ordena por criado_em desc; o fake devolve nessa ordem.
    const fams = [
      { org_id: B, codigo_pai: 'PA', nome_pai: 'Alheio', criado_em: '2026-11-03' },
      { org_id: B, codigo_pai: 'PB', nome_pai: 'Alheio B', criado_em: '2026-11-03' },
      { org_id: ORG, codigo_pai: 'PA', nome_pai: 'Conjunto novo', criado_em: '2026-11-02' },
      { org_id: ORG, codigo_pai: 'PA', nome_pai: 'Conjunto velho', criado_em: '2026-01-01' },
    ];
    const { admin, chamadas } = fake({ anuncios_externos_itens: [filtrar(filhos)], familias: [filtrar(fams)] });
    expect([...await nomesDasFamilias(admin, ORG, ['F1', 'F2'])]).toEqual([['F1', 'Conjunto novo']]);
    todasComOrg(chamadas);
    const [f, fm] = chamadas;
    expect(tem(f, 'eq', 'retirado', false)).toBe(true);
    expect(tem(f, 'eq', 'anuncios_externos.status', 'publicado')).toBe(true);
    expect(tem(f, 'in', 'family_id', ['F1', 'F2'])).toBe(true);
    expect(tem(fm, 'order', 'criado_em', { ascending: false })).toBe(true);
    const vazio = fake({});
    expect((await nomesDasFamilias(vazio.admin, ORG, [])).size).toBe(0);
    expect(vazio.chamadas).toHaveLength(0);
  });
});

describe('pedido de preço (ADR-0214)', () => {
  const FOTO = { preco_comprador: 99.9, preco_base: 99.9, status: 'active', lido_em: 'x', cores: [] };
  const RPC = 'rpc:agente_pedido_preparar';
  const resposta = (estado: string) => ok({ pedido_id: 'p1', estado, expira_em: '2026-12-06T12:00:00Z' });
  const ADMINS = [
    { id: 'u1', org_id: ORG, is_active: true, is_admin: true },
    { id: 'u2', org_id: ORG, is_active: false, is_admin: true },
    { id: 'u3', org_id: ORG, is_active: true, is_admin: false },
    { id: 'u4', org_id: 'org-B', is_active: true, is_admin: true },
    { id: 'u5', org_id: ORG, is_active: true, is_admin: true },
  ];
  const filtroAdmins = (c: Chamada): Res => ({
    error: null,
    data: ADMINS.filter((a) => c.ops.every(([m, k, v]) => m !== 'eq' || (a as Record<string, unknown>)[k as string] === v)),
  });

  it.each(['criado', 'substituiu'])('preparar %s: RPC com a org, a conexão e 24 h; notifica cada admin ativo da org', async (estado) => {
    const { admin, chamadas } = fake({ [RPC]: [resposta(estado)], profiles: [filtroAdmins], notificacoes: [ok(null)] });
    expect(await chamarPreparar(admin, ORG, 'c1', 'MLB1', 1234.5, FOTO))
      .toEqual({ pedido_id: 'p1', estado, expira_em: '2026-12-06T12:00:00Z' });
    expect(tem(chamadas[0], 'rpc', {
      p_org: ORG, p_conexao: 'c1', p_mlb: 'MLB1', p_preco: 1234.5, p_foto: FOTO, p_validade: '24 hours',
    })).toBe(true);
    const texto = 'Pedido de preço de um agente: MLB1 → R$ 1.234,50. Aprove ou recuse em Publicados.';
    const ins = chamadas.find((c) => c.tabela === 'notificacoes')!;
    expect(tem(ins, 'insert', [
      { user_id: 'u1', org_id: ORG, categoria: 'integracao', texto },
      { user_id: 'u5', org_id: ORG, categoria: 'integracao', texto },
    ])).toBe(true);
  });

  it('preparar sem_permissao (chave mudou durante a trava): não notifica', async () => {
    const { admin, chamadas } = fake({ [RPC]: [ok({ estado: 'sem_permissao' })] });
    expect(await chamarPreparar(admin, ORG, 'c1', 'MLB1', 10, FOTO)).toEqual({ estado: 'sem_permissao' });
    expect(chamadas.map((c) => c.tabela)).toEqual([RPC]);
  });

  it('preparar existente: não notifica', async () => {
    const { admin, chamadas } = fake({ [RPC]: [resposta('existente')] });
    expect((await chamarPreparar(admin, ORG, 'c1', 'MLB1', 10, FOTO)).estado).toBe('existente');
    expect(chamadas.map((c) => c.tabela)).toEqual([RPC]);
  });

  it('preparar: falha da notificação não derruba o pedido e não loga o erro cru; erro da RPC lança', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { admin } = fake({ [RPC]: [resposta('criado'), ERRO], profiles: [filtroAdmins], notificacoes: [{ data: null, error: { message: 'segredo' } }] });
    expect((await chamarPreparar(admin, ORG, 'c1', 'MLB1', 10, FOTO)).pedido_id).toBe('p1');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('segredo');
    await expect(chamarPreparar(admin, ORG, 'c1', 'MLB1', 10, FOTO)).rejects.toThrow();
    warn.mockRestore();
  });

  it('lerPedidos: filtra org E conexão (pedido de outra conexão = inexistente), mais novos primeiro, até 10, sem foto', async () => {
    const linhas = [
      { id: 'p1', org_id: ORG, conexao_id: 'c1', ml_item_id: 'MLB1', preco_pedido: '10.50', estado: 'pendente', criado_em: '2026-12-05', expira_em: 'x', decidido_em: null, motivo: null, operacao_id: null },
      { id: 'p2', org_id: ORG, conexao_id: 'c2', ml_item_id: 'MLB2', preco_pedido: '20', estado: 'pendente', criado_em: '2026-12-05', expira_em: 'x', decidido_em: null, motivo: null, operacao_id: null },
      { id: 'p3', org_id: 'org-B', conexao_id: 'c1', ml_item_id: 'MLB3', preco_pedido: '30', estado: 'pendente', criado_em: '2026-12-05', expira_em: 'x', decidido_em: null, motivo: null, operacao_id: null },
    ];
    const { admin, chamadas } = fake({ agente_pedidos_preco: [filtrar(linhas), filtrar(linhas), filtrar(linhas)] });
    const todos = await lerPedidos(admin, ORG, 'c1', null);
    expect(todos.map((p) => p.id)).toEqual(['p1']);
    expect(todos[0].preco_pedido).toBe(10.5);
    expect(await lerPedidos(admin, ORG, 'c1', 'p2')).toEqual([]);
    expect(await lerPedidos(admin, ORG, 'c1', 'p3')).toEqual([]);
    for (const c of chamadas) {
      expect(tem(c, 'eq', 'org_id', ORG)).toBe(true);
      expect(tem(c, 'eq', 'conexao_id', 'c1')).toBe(true);
      expect(tem(c, 'order', 'criado_em', { ascending: false })).toBe(true);
      expect(tem(c, 'limit', 10)).toBe(true);
      const sel = String(c.ops.find((o) => o[0] === 'select')![1]);
      expect(sel).not.toContain('foto');
      expect(sel).not.toContain('decidido_por');
    }
    expect(tem(chamadas[1], 'eq', 'id', 'p2')).toBe(true);
  });

  it('itemDaOperacao: item do Reajustar da org; ausente → null; erro lança', async () => {
    const itens = [
      { org_id: ORG, operacao_id: 'op1', ml_item_id: 'MLB1', status: 'aplicado', mensagem: null },
      { org_id: 'org-B', operacao_id: 'op1', ml_item_id: 'MLB1', status: 'erro', mensagem: 'x' },
    ];
    const um = (c: Chamada) => { const r = filtrar(itens)(c); return { error: null, data: (r.data as unknown[])[0] ?? null }; };
    const { admin, chamadas } = fake({ operacoes_massa_itens: [um, um, ERRO] });
    expect(await itemDaOperacao(admin, ORG, 'op1', 'MLB1')).toEqual({ status: 'aplicado', mensagem: null });
    expect(await itemDaOperacao(admin, ORG, 'op2', 'MLB1')).toBeNull();
    expect(tem(chamadas[0], 'eq', 'org_id', ORG)).toBe(true);
    await expect(itemDaOperacao(admin, ORG, 'op1', 'MLB1')).rejects.toThrow();
  });
});
