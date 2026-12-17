// O PostgREST corta a leitura em 1000 linhas: um lote com mais variações que isso roteava o split
// (e preço divergente, versões de kit) com dado parcial. O handler pagina com ordem estável.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Linha = Record<string, unknown>;
const TETO_POSTGREST = 1000;
const f = vi.hoisted(() => ({
  serve: vi.fn(),
  create: [] as Array<Record<string, unknown>>,
  variacoes: [] as Array<Record<string, unknown>>,
  anuncios: [] as Array<Record<string, unknown>>,
  ordenou: {} as Record<string, string[]>,
  enfileirados: [] as Array<{ alvo: string; job: { familia_id: string } }>,
  // Rodada 3 (17/12): status anterior das famílias, gravações em `familias` e falha da paginação.
  familias: [] as Array<Record<string, unknown>>,
  updates: [] as Array<{ payload: Record<string, unknown>; filtros: Array<[string, unknown[]]> }>,
  falharVariacoes: false,
}));

/**
 * Fake do PostgREST que honra `in`, `order` e `range` e corta em 1000 linhas por resposta. Sem `order`, a ordem muda
 * entre as páginas (como no Postgres sem ORDER BY): paginar sem ordem estável perde ou repete linhas e o teste quebra.
 */
function builder(tabela: string) {
  let faixa: [number, number] | null = null;
  let ordem: string | null = null;
  let select = '';
  const filtros: Array<[string, unknown[]]> = [];
  let payload: Record<string, unknown> | null = null;
  const resolver = (): { data: unknown; error: { message: string } | null } => {
    if (payload) { f.updates.push({ payload, filtros }); return { data: null, error: null }; }
    if (tabela === 'variacoes' && f.falharVariacoes) return { data: null, error: { message: 'statement timeout' } };
    const base = tabela === 'variacoes' ? f.variacoes : tabela === 'anuncios_externos' ? f.anuncios
      : tabela === 'familias' ? f.familias : null;
    if (!base) return { data: [], error: null };
    let linhas = base.filter((l) => filtros.every(([c, vs]) => vs.includes(l[c])));
    // `!inner` do embed: só a raiz que tem itens técnicos.
    if (select.includes('anuncios_externos_itens!inner')) linhas = linhas.filter((l) => l.temItens);
    const [de, ate] = faixa ?? [0, Infinity];
    // Sem `order`, cada consulta pode vir numa ordem: aqui a 1ª página sai crescente e as seguintes decrescentes, então
    // paginar sem ordem repete linhas e perde as do fim. Com `order`, a ordem pedida.
    const c = ordem ?? 'id';
    const sentido = ordem || de === 0 ? 1 : -1;
    linhas = [...linhas].sort((a, b) => sentido * String(a[c]).localeCompare(String(b[c])));
    return { data: linhas.slice(de, Math.min(ate + 1, de + TETO_POSTGREST)), error: null };
  };
  const q: Record<string, unknown> = {
    select: (s: string) => { select = s; return q; },
    eq: () => q, abortSignal: () => q,
    update: (p: Record<string, unknown>) => { payload = p; return q; },
    in: (c: string, vs: unknown[]) => { filtros.push([c, vs]); return q; },
    order: (col: string) => { ordem = col; (f.ordenou[tabela] ??= []).push(col); return q; },
    range: (de: number, ate: number) => { faixa = [de, ate]; return q; },
    maybeSingle: async () => ({ data: null, error: null }),
    then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(resolver()).then(ok, ko),
  };
  return q;
}

vi.mock('../../_shared/cors.ts', () => ({ corsHeaders: {}, handleOptions: () => new Response() }));
vi.mock('../../_shared/auth.ts', () => ({
  requireUserOrg: vi.fn().mockResolvedValue({ userId: 'user-1', orgId: 'org-1', isAdmin: true, support: null }),
}));
vi.mock('../../_shared/support-audit.ts', () => ({ auditarOperacaoSuporte: vi.fn() }));
vi.mock('../../_shared/supabase.ts', () => ({
  adminClient: () => ({
    from: (t: string) => builder(t),
    rpc: async (_n: string, a: { p_operacao: string }) =>
      ({ data: a.p_operacao === 'CREATE' ? f.create : [], error: null }),
  }),
}));
vi.mock('../../_shared/queue.ts', () => ({
  garantirFilaSerial: vi.fn(async () => {}),
  enfileirarPublicacaoCanal: vi.fn(async () => 'm'),
  enfileirarPublicacoes: vi.fn(async (itens: Array<{ alvo: string; job: { familia_id: string } }>) => {
    f.enfileirados.push(...itens);
    return itens.map(() => 'm');
  }),
}));

let handler: (req: Request) => Promise<Response>;
beforeAll(async () => {
  vi.stubGlobal('Deno', { serve: f.serve, env: { get: () => 'http://localhost' } });
  await import('../index.ts');
  handler = f.serve.mock.calls[0][0] as (req: Request) => Promise<Response>;
});

const familia = (id: string) => ({ id, lote_id: 'lote-1', user_id: 'user-1', codigo_pai: id, motivo: null });
const cores = (familiaId: string, n: number, preco = (_i: number) => 10): Linha[] =>
  Array.from({ length: n }, (_, i) => ({ familia_id: familiaId, codigo: `${familiaId}-${i}`, preco_publicacao: preco(i), tamanho: null, estoque: 1 }));
/** Ids guardados em ordem DECRESCENTE: só a ordenação por `id` põe cada linha na posição esperada. */
const comIds = (linhas: Linha[], prefixo: string): Linha[] =>
  linhas.map((l, i) => ({ ...l, id: `${prefixo}-${String(i).padStart(5, '0')}` })).reverse();

// 15 famílias de 90 cores (abaixo do limite de 100) + 1 de 150 cores, que vem DEPOIS da linha 1000.
const PEQUENAS = Array.from({ length: 15 }, (_, i) => `fam-${String(i).padStart(2, '0')}`);
// 1100 produtos já publicados em User Products (1 partição cada): nas duas leituras de `anuncios_externos`, as
// raízes de `fam-part` e `fam-up` ficam depois da linha 1000.
const AVULSAS = Array.from({ length: 1100 }, (_, i) => `avulsa-${String(i).padStart(4, '0')}`);

beforeEach(() => {
  f.create = [...PEQUENAS, 'fam-grande', ...AVULSAS, 'fam-part', 'fam-up'].map(familia);
  f.variacoes = comIds([
    ...PEQUENAS.flatMap((id) => cores(id, 90)), ...cores('fam-grande', 150),
    ...AVULSAS.flatMap((id) => cores(id, 1)), ...cores('fam-part', 2), ...cores('fam-up', 2, (i) => 10 + i * 10),
  ], 'v');
  f.anuncios = comIds([
    ...AVULSAS.map((pai) => ({ codigo_pai: pai, particao: 0, temItens: true })),
    // Já dividida em 2 partições: só o split worker conhece as partições.
    { codigo_pai: 'fam-part', particao: 0, temItens: false }, { codigo_pai: 'fam-part', particao: 1, temItens: false },
    // User Products: preço divergente não divide (ADR-0160).
    { codigo_pai: 'fam-up', particao: 0, temItens: true },
  ], 'a');
  f.ordenou = {}; f.enfileirados = [];
  f.familias = []; f.updates = []; f.falharVariacoes = false;
});

describe('publicar-familias — leituras acima de 1000 linhas', () => {
  it('pagina variações e anúncios externos com ordem estável e roteia cada família certo', async () => {
    expect(f.variacoes.length).toBeGreaterThan(2000);
    expect(f.anuncios.length).toBeGreaterThan(1000);
    const r = await handler(new Request('http://localhost', {
      method: 'POST', headers: { Authorization: 'Bearer x' },
      body: JSON.stringify({ familia_ids: f.create.map((x) => x.id) }),
    }));
    expect(r.status).toBe(200);
    const alvo = Object.fromEntries(f.enfileirados.map((e) => [e.job.familia_id, e.alvo]));
    expect(f.enfileirados).toHaveLength(f.create.length);
    expect(alvo['fam-grande']).toBe('split');   // 150 cores, depois da linha 1000 de variações
    expect(alvo['fam-part']).toBe('split');     // 2ª partição depois da linha 1000 de anuncios_externos
    expect(alvo['fam-up']).toBe('publish');     // raiz UP depois da linha 1000; preço divergente não divide
    for (const id of [...PEQUENAS, ...AVULSAS]) expect(alvo[id]).toBe('publish');
    expect(f.ordenou.variacoes).toContain('id');
    expect(f.ordenou.anuncios_externos).toEqual(expect.arrayContaining(['id']));
  });
});

// Rodada 3 (17/12): a reserva põe as famílias em 'publicando'; uma falha antes de enfileirar as devolveria presas.
describe('publicar-familias — falha depois de reservar', () => {
  it('paginação das variações falha → 500, nada enfileirado e as reservas voltam ao status anterior', async () => {
    f.create = [familia('fam-a'), familia('fam-b')];
    f.familias = [
      { id: 'fam-a', status: 'pronto', erro_mensagem: null },
      { id: 'fam-b', status: 'erro', erro_mensagem: 'Falhou antes' },
    ];
    f.falharVariacoes = true;
    const r = await handler(new Request('http://localhost', {
      method: 'POST', headers: { Authorization: 'Bearer x' }, body: JSON.stringify({ familia_ids: ['fam-a', 'fam-b'] }),
    }));
    expect(r.status).toBe(500);
    expect(f.enfileirados).toEqual([]);
    const volta = (id: string) => f.updates.find((u) => u.filtros.some(([c, vs]) => c === 'id' && vs.includes(id)));
    expect(volta('fam-a')?.payload).toEqual({ status: 'pronto', erro_mensagem: null });
    expect(volta('fam-b')?.payload).toEqual({ status: 'erro', erro_mensagem: 'Falhou antes' });
  });
});
