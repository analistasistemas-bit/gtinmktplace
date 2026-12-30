// ADR-0187 (+ lacuna D-7 do ADR-0135): o worker do split passa pelo gate fiscal ANTES de qualquer
// escrita no ML. NCM fora da tabela oficial → erro definitivo (200, família 'erro', sem retry);
// falha lendo a tabela → transitório (500, QStash retenta, família continua 'publicando').
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const f = vi.hoisted(() => ({
  serve: vi.fn(),
  ncm: 'vencido' as 'vigente' | 'vencido' | 'erro',
  escritas: [] as Array<{ tabela: string; payload: Record<string, unknown> }>,
  chamadasML: [] as string[],
  rpcs: [] as string[],
  variacoes: [] as Record<string, unknown>[],
  linhas: [] as Record<string, unknown>[],
  espelhos: [] as Array<Array<{ codigo: string }>>,
  conn: {} as Record<string, (...a: unknown[]) => unknown>,
  enfileirarFiscal: vi.fn(async (_id: string, _opts?: { split?: boolean }) => 'msg'),
  registrar: vi.fn(async (_admin: unknown, _a: { enviadoEm: string; itens: Array<Record<string, unknown>> }) => {}),
  agendar: vi.fn(async (_id: string, _versao: string) => {}),
}));

const FAMILIA = {
  id: 'fam-1', user_id: 'user-1', org_id: 'org-1', codigo_pai: '00000010', nome_pai: 'TECIDO',
  status: 'publicando', tipo_aviamento: 'outro', atributos_ml: [], categoria_ml_id: 'MLB1',
  atributos_faltantes: [], unidade: 'UN', origem: 'nacional', ncm: '39269090', cest: null,
  origem_nfe: 0, fci: null, ex_tipi: null, tributacao_icms: '102', tributacao_icms_regime: 'simples',
};

function builder(tabela: string) {
  let payload: Record<string, unknown> | null = null;
  const ler = () => {
    if (tabela === 'familias') return FAMILIA;
    if (tabela === 'organizations') return { modulos_habilitados: ['fiscal'] };
    if (tabela === 'empresa_fiscal') return { regime_tributario: 'simples' };
    if (tabela === 'variacoes') return f.variacoes; // vazio: gate passou → "Sem cores incluídas" (400)
    if (tabela === 'anuncios_externos') return f.linhas;
    return null;
  };
  const resolver = () => {
    if (payload) { f.escritas.push({ tabela, payload }); return { data: null, error: null }; }
    return { data: ler(), error: null };
  };
  const q: Record<string, unknown> = {
    select: () => q, eq: () => q, in: () => q, is: () => q, order: () => q, range: () => q,
    update: (p: Record<string, unknown>) => { payload = p; return q; },
    single: async () => resolver(),
    maybeSingle: async () => resolver(),
    then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(resolver()).then(ok, ko),
  };
  return q;
}

vi.mock('../../_shared/cors.ts', () => ({ corsHeaders: {}, handleOptions: () => new Response() }));
vi.mock('../../_shared/queue.ts', () => ({
  verificarAssinatura: vi.fn(async () => true),
  enfileirarVinculacaoCatalogo: vi.fn(async () => { f.chamadasML.push('enfileirarVinculacaoCatalogo'); }),
  enfileirarSincronizacaoFiscal: (id: string, opts?: { split?: boolean }) => f.enfileirarFiscal(id, opts),
}));
// Rodada 3 (17/12): o split usa o cliente com prazo; aqui é o mesmo fake do `adminClient`.
vi.mock('../../_shared/supabase-prazo.ts', async () => ({ adminClientComPrazo: (await import('../../_shared/supabase.ts')).adminClient }));
vi.mock('../../_shared/supabase.ts', () => ({
  adminClient: () => ({
    from: (t: string) => builder(t),
    rpc: async (nome: string, args: { p_codigos?: string[] }) => {
      f.rpcs.push(nome);
      // ADR-0201: trava de escrita por MLB sempre livre aqui (handler-trava.test.ts cobre o conflito).
      if (nome === 'ml_travar_itens' || nome === 'ml_estender_trava') return { data: true, error: null };
      if (nome !== 'ncm_consultar') return { data: null, error: null }; // reajuste_ativo_produto: nenhum
      if (f.ncm === 'erro') return { data: null, error: { message: 'fora do ar' } };
      return { data: (args.p_codigos ?? []).map((codigo) => ({ codigo, vigente: f.ncm === 'vigente' })), error: null };
    },
    storage: { from: () => ({ createSignedUrl: async () => { f.chamadasML.push('createSignedUrl'); return { data: null, error: null }; } }) },
  }),
}));
vi.mock('../../_shared/canais/conexao.ts', () => ({ resolverConexao: vi.fn(async () => ({ id: 'cx-1' })) }));
vi.mock('../../_shared/ml/token.ts', () => ({
  getValidAccessTokenConexao: vi.fn(async () => { f.chamadasML.push('getToken'); return 'tok'; }),
}));
vi.mock('../../_shared/ai/modelos.ts', () => ({ resolverModeloTexto: vi.fn(async () => 'modelo') }));
vi.mock('../../_shared/lote/finalizar.ts', () => ({ talvezFinalizarLote: vi.fn(async () => {}) }));
// Qualquer método do conector conta como chamada ao ML.
vi.mock('../../_shared/canais/registry.ts', () => ({
  getConnector: () => new Proxy({}, {
    get: (_t, nome: string) => async (...a: unknown[]) => {
      f.chamadasML.push(nome);
      if (f.conn[nome]) return f.conn[nome](...a);
      throw new Error(`ML chamado: ${nome}`);
    },
  }),
}));
vi.mock('../../_shared/anuncios/espelhar.ts', () => ({
  espelharAnuncioExterno: vi.fn(async (_a: unknown, _f: unknown, vars: Array<{ codigo: string }>) => { f.espelhos.push(vars); }),
}));
vi.mock('../../_shared/update/fluxo-add-variacao.ts', () => ({ ehFluxoAddVariacao: vi.fn(async () => false) }));
vi.mock('../../_shared/confirmacao/registrar.ts', async (original) => ({
  ...(await original<typeof import('../../_shared/confirmacao/registrar')>()),
  registrarConfirmacao: f.registrar,
  agendarConfirmacao: f.agendar,
}));

let handler: (req: Request) => Promise<Response>;
let fetchSpy: ReturnType<typeof vi.fn>;
beforeAll(async () => {
  vi.stubGlobal('Deno', { serve: f.serve, env: { get: () => 'http://localhost' } });
  await import('../index.ts');
  handler = f.serve.mock.calls[0][0] as (req: Request) => Promise<Response>;
});
beforeEach(() => {
  f.ncm = 'vencido'; f.escritas = []; f.chamadasML = []; f.rpcs = []; f.variacoes = []; f.linhas = []; f.conn = {}; f.espelhos = [];
  f.enfileirarFiscal = vi.fn(async () => 'msg');
  f.registrar.mockClear(); f.agendar.mockClear();
  fetchSpy = vi.fn(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetchSpy);
});

const post = (extra: Record<string, unknown> = {}) => handler(new Request('http://localhost', {
  method: 'POST', body: JSON.stringify({ familia_id: 'fam-1', lote_id: 'lote-1', ...extra }),
}));

// 100 cores já ancoradas na partição 0 (+ opcionalmente 1 nova, que exige partição nova).
const cor = (i: number) => ({
  id: `v${i}`, codigo: `C${i}`, cor: `Cor ${i}`, estoque: 1, preco_publicacao: 10, preco_publicado_ml: 10,
  ml_picture_id: `PIC${i}`, imagem_path: null, gtin: null, ml_variation_id: i < 100 ? `VAR${i}` : null,
});
function cenarioSomenteEstoque(comCorNova: boolean) {
  const ancoradas = Array.from({ length: 100 }, (_, i) => cor(i));
  f.variacoes = comCorNova ? [...ancoradas, cor(100)] : ancoradas;
  f.linhas = [{
    particao: 0, item_externo_id: 'MLB-P0', permalink: null, titulo: 'T', atacado_status: null,
    variacoes_externas: Object.fromEntries(ancoradas.map((v) => [v.codigo, { id: v.ml_variation_id }])),
  }];
}

describe('publicar-split-ml — gate fiscal / NCM na tabela oficial (ADR-0187)', () => {
  it('NCM vencido → erro definitivo (200, família erro com a copy), zero chamadas ao ML', async () => {
    const r = await post()
    expect(r.status).toBe(200);
    const erro = f.escritas.find((w) => w.tabela === 'familias' && w.payload.status === 'erro');
    expect(erro?.payload.erro_mensagem).toMatch(/NCM 39269090 não está mais vigente/);
    expect(f.chamadasML).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('erro lendo ncm_consultar → transitório (500), família não marcada erro, zero chamadas ao ML', async () => {
    f.ncm = 'erro';
    const r = await post()
    expect(r.status).toBe(500);
    expect(f.escritas).toEqual([]);
    expect(f.chamadasML).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('NCM vigente → gate passa (segue para as variações), sem chamar o ML até aí', async () => {
    f.ncm = 'vigente';
    const r = await post()
    expect(r.status).toBe(200);
    const erro = f.escritas.find((w) => w.tabela === 'familias' && w.payload.status === 'erro');
    expect(erro?.payload.erro_mensagem).toBe('Sem cores incluídas para publicar');
    expect(f.chamadasML).toEqual([]);
  });

  it('fix r1: somenteEstoque com cor nova (partição nova = CREATE) + NCM vencido → definitivo, zero chamadas ao ML', async () => {
    cenarioSomenteEstoque(true);
    const r = await post({ somenteEstoque: true });
    expect(r.status).toBe(200);
    const erro = f.escritas.find((w) => w.tabela === 'familias' && w.payload.status === 'erro');
    expect(erro?.payload.erro_mensagem).toMatch(/NCM 39269090 não está mais vigente/);
    expect(f.chamadasML).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('fix r1: somenteEstoque só com cores já ancoradas (nenhuma criação) → gate fiscal não roda', async () => {
    cenarioSomenteEstoque(false);
    await post({ somenteEstoque: true });
    expect(f.rpcs).not.toContain('ncm_consultar');
  });

  it('fix r1: somenteEstoque com cores ancoradas numa partição SEM item no ML (criação pendente) → gate roda', async () => {
    cenarioSomenteEstoque(false);
    f.linhas[0].item_externo_id = null;
    const r = await post({ somenteEstoque: true });
    expect(r.status).toBe(200);
    const erro = f.escritas.find((w) => w.tabela === 'familias' && w.payload.status === 'erro');
    expect(erro?.payload.erro_mensagem).toMatch(/NCM 39269090 não está mais vigente/);
    expect(f.chamadasML).toEqual([]);
  });
});

// C1 (auditoria fiscal 19/10): o split enfileira o push fiscal (cada SKU vai pro item da partição).
describe('publicar-split-ml — push fiscal pós-publicação (C1)', () => {
  const corP = (codigo: string) => ({
    id: `v-${codigo}`, codigo, cor: codigo, estoque: 1, preco_publicacao: 10, preco_publicado_ml: 10,
    ml_picture_id: 'PIC', imagem_path: null, gtin: null, ml_variation_id: `VAR-${codigo}`,
  });
  const linhaP = (particao: number, item: string, codigo: string) => ({
    particao, item_externo_id: item, permalink: null, titulo: 'T', atacado_status: null,
    variacoes_externas: { [codigo]: { id: `VAR-${codigo}` } },
  });
  const atualizarOk = async () => ({ ok: true, valor: { variacoesExternas: {}, precoVivo: null } });
  function cenario2Particoes() {
    f.ncm = 'vigente';
    f.variacoes = [corP('A'), corP('B')];
    f.linhas = [linhaP(0, 'MLB0', 'A'), linhaP(1, 'MLB1', 'B')];
  }

  it('partição no ar, UPDATE sem cor nova → publicado e enfileira o push fiscal', async () => {
    cenario2Particoes();
    f.conn.atualizarAnuncio = atualizarOk;
    const r = await post()
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true });
    expect(f.escritas.some((w) => w.tabela === 'familias' && w.payload.status === 'publicado')).toBe(true);
    expect(f.enfileirarFiscal).toHaveBeenCalledWith('fam-1', { split: true });
  });

  it('falha ao enfileirar não desfaz a publicação', async () => {
    cenario2Particoes();
    f.conn.atualizarAnuncio = atualizarOk;
    f.enfileirarFiscal = vi.fn(async () => { throw new Error('qstash fora'); });
    const r = await post()
    expect(await r.json()).toMatchObject({ ok: true });
    expect(f.escritas.some((w) => w.tabela === 'familias' && w.payload.status === 'publicado')).toBe(true);
  });

  it('somenteEstoque com toda cor ancorada em partição no ar (sem gate) → NÃO enfileira', async () => {
    cenario2Particoes();
    f.conn.atualizarAnuncio = atualizarOk;
    const r = await post({ somenteEstoque: true });
    expect(await r.json()).toMatchObject({ ok: true });
    expect(f.enfileirarFiscal).not.toHaveBeenCalled();
  });

  it('erro definitivo DEPOIS de uma partição atualizada, fiscal ativo → família erro E enfileira', async () => {
    cenario2Particoes();
    let n = 0;
    f.conn.atualizarAnuncio = async () => (++n === 1
      ? atualizarOk()
      : { ok: false, erro: { status: 400, retentavel: false, mensagemOperador: 'ML recusou' } });
    const r = await post()
    expect(r.status).toBe(200);
    const erro = f.escritas.find((w) => w.tabela === 'familias' && w.payload.status === 'erro');
    expect(erro?.payload.erro_mensagem).toMatch(/Confira o anúncio antes de clicar em Reenviar.*ML recusou/); // rodada 3: partição já escrita → sempre "confira"
    expect(f.enfileirarFiscal).toHaveBeenCalledWith('fam-1', { split: true });
  });

  it('C1 r1: cores novas B e C, conector devolve só B → erro, B espelhada ANTES do erro, push enfileirado', async () => {
    f.ncm = 'vigente';
    f.variacoes = [corP('A'), { ...corP('B'), ml_variation_id: null }, { ...corP('C'), ml_variation_id: null }];
    f.linhas = [{ ...linhaP(0, 'MLB0', 'A') }];
    f.conn.atualizarAnuncio = async () => ({ ok: true, valor: { variacoesExternas: { B: 'VAR-B' }, precoVivo: null } });
    await post();
    const erro = f.escritas.find((w) => w.tabela === 'familias' && w.payload.status === 'erro');
    expect(String(erro?.payload.erro_mensagem)).toMatch(/não vinculou as cores novas C/);
    expect(f.espelhos).toHaveLength(1);
    expect(f.espelhos[0].map((v) => v.codigo)).toContain('B');
    expect(f.enfileirarFiscal).toHaveBeenCalledWith('fam-1', { split: true });
  });

  it('erro definitivo ANTES de qualquer partição, fiscal ativo → família erro, NÃO enfileira', async () => {
    cenario2Particoes();
    f.conn.atualizarAnuncio = async () => ({ ok: false, erro: { status: 400, retentavel: false, mensagemOperador: 'ML recusou' } });
    await post();
    expect(f.escritas.some((w) => w.tabela === 'familias' && w.payload.status === 'erro')).toBe(true);
    expect(f.enfileirarFiscal).not.toHaveBeenCalled();
  });
});

describe('publicar-split-ml — conferência no ML (ADR-0195)', () => {
  const particao = (p: number, item: string, skus: string[]) => ({
    particao: p, item_externo_id: item, permalink: null, titulo: 'T', atacado_status: null,
    variacoes_externas: Object.fromEntries(skus.map((s) => [s, { id: `VAR-${s}` }])),
  });
  const corDe = (sku: string, estoque: number) => ({
    id: sku, codigo: sku, cor: sku, estoque, preco_publicacao: 10, preco_publicado_ml: 10,
    ml_picture_id: 'P', imagem_path: null, gtin: null, ml_variation_id: `VAR-${sku}`,
  });
  const ok = (sku: string, qtd: number) => ({
    ok: true,
    valor: {
      variacoesExternas: { [sku]: `VAR-${sku}` }, precoVivo: 10,
      enviados: { [sku]: { qtd, anterior: 1, variacao_id: `VAR-${sku}` } },
    },
  });
  const cenario = () => {
    f.variacoes = [corDe('A', 120000), corDe('B', 2)];
    f.linhas = [particao(0, 'MLB-P0', ['A']), particao(1, 'MLB-P1', ['B'])];
  };

  it('registra cada partição logo depois de escrita e agenda uma vez, com a mesma versão', async () => {
    cenario();
    f.conn.atualizarAnuncio = async (_ctx: unknown, a: unknown) => {
      const item = (a as { itemExternoId: string }).itemExternoId;
      return item === 'MLB-P0' ? ok('A', 99999) : ok('B', 2);
    };
    await post({ somenteEstoque: true });
    expect(f.registrar).toHaveBeenCalledTimes(2);
    const [p0, p1] = f.registrar.mock.calls.map((c) => c[1]);
    expect(p0.itens).toEqual([expect.objectContaining({ itemExternoId: 'MLB-P0', modelo: 'variacoes', capados: 1 })]);
    expect(p1.itens).toEqual([expect.objectContaining({ itemExternoId: 'MLB-P1', capados: 0 })]);
    expect(p1.enviadoEm).toBe(p0.enviadoEm);
    expect(f.agendar).toHaveBeenCalledTimes(1);
    expect(f.agendar).toHaveBeenCalledWith('fam-1', p0.enviadoEm);
  });

  it('erro definitivo depois de uma partição escrita: agenda no catch o que já foi', async () => {
    cenario();
    f.conn.atualizarAnuncio = async (_ctx: unknown, a: unknown) => (
      (a as { itemExternoId: string }).itemExternoId === 'MLB-P0'
        ? ok('A', 99999)
        : { ok: false, erro: { status: 400, retentavel: false, mensagemOperador: 'ML recusou' } }
    );
    await post({ somenteEstoque: true });
    expect(f.registrar).toHaveBeenCalledTimes(1);
    expect(f.agendar).toHaveBeenCalledTimes(1);
  });

  // Revisão 17/12: P0 já escrita nesta mensagem — retry repetiria o PUT absoluto dela. Erro (200) e a conferência de
  // P0 é agendada.
  it('erro retentável depois de uma partição escrita → erro (200), nunca retry; agenda a conferência', async () => {
    cenario();
    f.conn.atualizarAnuncio = async (_ctx: unknown, a: unknown) => (
      (a as { itemExternoId: string }).itemExternoId === 'MLB-P0'
        ? ok('A', 99999)
        : { ok: false, erro: { status: 503, retentavel: true, mensagemOperador: 'ML fora' } }
    );
    const r = await post({ somenteEstoque: true });
    expect(r.status).toBe(200);
    expect(f.agendar).toHaveBeenCalledTimes(1);
  });

  it('erro antes de escrever: nada registrado nem agendado', async () => {
    cenario();
    f.conn.atualizarAnuncio = async () => ({ ok: false, erro: { status: 400, retentavel: false, mensagemOperador: 'ML recusou' } });
    await post({ somenteEstoque: true });
    expect(f.registrar).not.toHaveBeenCalled();
    expect(f.agendar).not.toHaveBeenCalled();
  });
});
