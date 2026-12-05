// ADR-0214, Task 5 — ligação das etapas do pedido de preço de agente na edge (a regra está no núcleo, testada à parte):
// só administrador sem suporte, rascunho com `pedido_id`, nada gravado quando desatualiza, `confirmar` genérico recusa,
// `aprovar_pedido` repetido republica a mesma operação com o mesmo dedup.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const PID = '11111111-2222-4333-8444-555555555555';
const OP = '22222222-2222-4333-8444-555555555555';
const OP_ANTIGA = '33333333-2222-4333-8444-555555555555';

const f = vi.hoisted(() => ({
  serve: vi.fn(),
  ctx: {} as Record<string, unknown>,
  inserts: [] as { t: string; v: unknown }[],
  rpcs: [] as { nome: string; args: Record<string, unknown> }[],
  rpc: {} as Record<string, unknown>,
  publicados: [] as Record<string, unknown>[],
  fechar: vi.fn(),
  pedido: null as Record<string, unknown> | null,
  custo: 13,
  vendedor: true,
  /** Erro lançado pela elegibilidade (ex.: 429 do ML). */
  erroML: null as Error | null,
  op: null as Record<string, unknown> | null,
  updates: [] as { t: string; v: Record<string, unknown> }[],
  /** Filtros de cada update, na mesma ordem de `updates`. */
  filtros: [] as unknown[][][],
  /** Toda consulta (tabela e filtros), na ordem. */
  consultas: [] as { t: string; ops: unknown[][] }[],
  /** Linhas devolvidas por tabela quando a consulta é aguardada como lista. */
  linhas: {} as Record<string, unknown[]>,
}));

function builder(t: string) {
  const q: Record<string, unknown> = {};
  const ops: unknown[][] = [];
  let ehUpdate = false;
  f.consultas.push({ t, ops });
  for (const m of ['select', 'eq', 'in', 'or', 'order', 'limit', 'lte', 'lt', 'delete', 'is', 'not']) {
    q[m] = (...a: unknown[]) => { ops.push([m, ...a]); return q; };
  }
  q.insert = (v: unknown) => { f.inserts.push({ t, v }); return q; };
  q.update = (v: Record<string, unknown>) => { ehUpdate = true; f.updates.push({ t, v }); f.filtros.push(ops); return q; };
  q.maybeSingle = async () => ({
    data: t === 'marketplace_connections' ? { id: 'X', org_id: 'O', canal: 'mercado_livre', conta_externa_id: '123', expires_at: null }
      : t === 'operacoes_massa' ? f.op : null,
    error: null,
  });
  q.single = async () => ({ data: { id: OP }, error: null });
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: ehUpdate ? null : f.linhas[t] ?? [], error: null }).then(ok);
  return q;
}

vi.mock('../../_shared/cors.ts', () => ({ corsHeaders: {}, handleOptions: () => new Response() }));
vi.mock('../../_shared/supabase.ts', () => ({
  adminClient: () => ({
    from: (t: string) => builder(t),
    rpc: async (nome: string, args: Record<string, unknown>) => {
      f.rpcs.push({ nome, args });
      if (nome === 'reajuste_aprovar_pedido' && f.rpc[nome] === 'ja_aprovado' && f.pedido) {
        f.pedido = { ...f.pedido, estado: 'aprovado', operacao_id: OP_ANTIGA };
      }
      if (nome === 'reajuste_atacado_concluir') return { data: { pendentes: 0 }, error: null };
      return { data: f.rpc[nome] ?? null, error: null };
    },
  }),
}));
vi.mock('../../_shared/auth.ts', () => ({ requireUserOrg: async () => f.ctx }));
vi.mock('../../_shared/support-audit.ts', () => ({ auditarOperacaoSuporte: async () => {} }));
vi.mock('../../_shared/queue.ts', () => ({
  verificarAssinatura: async () => true,
  qstashClient: () => ({ publishJSON: async (m: Record<string, unknown>) => { f.publicados.push(m); return {}; } }),
}));
vi.mock('../../_shared/ml/token.ts', () => ({ getValidAccessTokenConexao: async () => 'tok' }));

const foto = (custo: number) => ({
  preco_comprador: 100, preco_base: 100, status: 'active', lido_em: 'x',
  cores: [{ variacao_id: 'V1', custo, origem: 'nacional', aliquota_pct: 8, comissao: 10.8, frete: 20, margem_pct: 25 }],
});
vi.mock('../../_shared/agentes/pedido-preco-deps.ts', () => ({
  SemConexaoML: class extends Error {},
  depsPortoesPedido: () => ({
    agora: () => new Date('2026-12-05T12:00:00Z'),
    lerPedido: async () => f.pedido,
    lerConexao: async () => ({ id: 'C1', org_id: 'O', expira_em: null, revogada_em: null, permissoes: ['pedir_preco'], criada_por: 'U0' }),
    criadorAdminAtivo: async () => true,
    orgAtivaComModulo: async () => true,
    ml: () => ({
      doVendedor: async () => f.vendedor, elegibilidade: async () => { if (f.erroML) throw f.erroML; return null; }, ofertasAoVivo: async () => [],
      margemNoPreco: async () => ({ foto: foto(f.custo), margem_pct: 25, roas_minimo: 4 }),
      precosAgora: async () => ({ preco_base: 100, preco_comprador: 100 }),
    }),
    fechar: f.fechar,
    leituras: async () => ({ preler: () => {} }),
  }),
  depsPreviewDoPedido: () => ({}),
}));
const cor = { variation_id: '9', sku: 'S', custo: 13, piso: 50, origem: 'nacional', aliquota_pct: 8, comissao_pct: 12, comissao_fixa: 0,
  frete: 20, liquido: 50, semaforo: 'verde', motivo: null, modo_piso: 'liquido' };
vi.mock('../../_shared/operacoes/reajuste/preview.ts', () => ({
  MAX_MLBS: 500,
  montarPreview: async () => ({
    ok: true, executaveis: 1, atacado_familias: [],
    itens: [{
      ml_item_id: 'MLB1', codigo_pai: '0001', variacao_ids: ['V1'], titulo: 'T', sku: 'S', preco_anterior: 100, preco: 90,
      avaliacao: { cores: [cor], pior: 'verde', tem_vermelho: false, tem_sem_dado: false }, precos_avaliados: null, restaurar: [],
      variacoes_ml: null, situacao: 'elegivel', motivo: null, incluido: true, aviso: null, ofertas: [],
      passos: [{ tipo: 'base', anterior: 100, alvo: 90, estado: 'pendente' }], faixas_anteriores: null, faixas_alvo: null,
      atacado_config: null, par_de: null,
    }],
  }),
}));

let handler: (req: Request) => Promise<Response>;
beforeAll(async () => {
  vi.stubGlobal('Deno', { serve: f.serve, env: { get: () => 'http://localhost' } });
  await import('../index.ts');
  handler = f.serve.mock.calls[0][0] as (req: Request) => Promise<Response>;
});

const ADMIN = { userId: 'U1', orgId: 'O', isAdmin: true, support: null };
beforeEach(() => {
  f.ctx = ADMIN; f.inserts = []; f.rpcs = []; f.rpc = {}; f.publicados = []; f.fechar.mockReset(); f.custo = 13;
  f.vendedor = true; f.erroML = null; f.op = null; f.updates = []; f.filtros = []; f.linhas = {}; f.consultas = [];
  f.pedido = { id: PID, conexao_id: 'C1', ml_item_id: 'MLB1', preco_pedido: 90, foto: foto(13), estado: 'pendente', motivo: null,
    expira_em: '2026-12-06T00:00:00Z', operacao_id: null };
});
const chamar = (body: Record<string, unknown>) => handler(new Request('http://localhost', { method: 'POST', body: JSON.stringify(body) }));
const ETAPAS = [
  { etapa: 'listar_pedidos' },
  { etapa: 'preview_pedido', pedido_id: PID },
  { etapa: 'aprovar_pedido', pedido_id: PID, operacao_id: OP, confirmacoes: [] },
  { etapa: 'recusar_pedido', pedido_id: PID },
];

describe('operacoes-massa: pedido de preço de agente', () => {
  it.each([
    ['suporte full', { userId: 'S', orgId: 'O', isAdmin: false, support: { requestId: 'r', scope: 'full' } }],
    ['admin em sessão de suporte', { userId: 'S', orgId: 'O', isAdmin: true, support: { requestId: 'r', scope: 'full' } }],
    ['membro', { userId: 'M', orgId: 'O', isAdmin: false, support: null }],
  ])('%s recebe 403 nas quatro etapas, sem RPC nem escrita', async (_n, ctx) => {
    f.ctx = ctx;
    for (const b of ETAPAS) {
      const r = await chamar(b);
      expect(r.status).toBe(403);
      expect(await r.json()).toEqual({ erro: 'Só administradores aprovam pedidos de agentes.' });
    }
    expect(f.rpcs).toEqual([]);
    expect(f.inserts).toEqual([]);
  });

  it('preview_pedido feliz: rascunho com pedido_id; resposta com o pedido', async () => {
    const r = await chamar({ etapa: 'preview_pedido', pedido_id: PID });
    expect(r.status).toBe(201);
    const op = f.inserts.find((i) => i.t === 'operacoes_massa')!.v as Record<string, unknown>;
    expect(op).toMatchObject({ org_id: 'O', acao: 'reajustar', status: 'rascunho', pedido_id: PID, origem_id: null, criado_por: 'U1' });
    expect(f.inserts.some((i) => i.t === 'operacoes_massa_itens')).toBe(true);
    expect(await r.json()).toMatchObject({ operacao_id: OP, pedido: { id: PID, mlb: 'MLB1', preco_pedido: 90, aviso_cupom: expect.any(String) } });
  });

  it('preview_pedido com 429 do ML → 503 pt-BR, pedido segue pendente, nada gravado', async () => {
    f.erroML = new Error('ML 429 ao ler o anúncio MLB1');
    const r = await chamar({ etapa: 'preview_pedido', pedido_id: PID });
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ erro: 'O Mercado Livre está ocupado. Tente abrir de novo em instantes.' });
    expect(f.fechar).not.toHaveBeenCalled();
    expect(f.inserts).toEqual([]);
  });
  it('preview_pedido com custo diferente da foto: desatualizado, nada em operacoes_massa', async () => {
    f.custo = 14;
    const r = await chamar({ etapa: 'preview_pedido', pedido_id: PID });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ erro: 'Custo mudou de R$ 13,00 para R$ 14,00', estado: 'desatualizado' });
    expect(f.fechar).toHaveBeenCalledWith('O', PID, 'desatualizado', 'Custo mudou de R$ 13,00 para R$ 14,00');
    expect(f.inserts).toEqual([]);
  });

  it('confirmar genérico em rascunho de pedido → 400, nada publicado', async () => {
    f.rpc.reajuste_confirmar = `pedido:${PID}`;
    const r = await chamar({ etapa: 'confirmar', operacao_id: OP, confirmacoes: [] });
    expect(r.status).toBe(400);
    expect((await r.json()).erro).toMatch(/pedido de agente/);
    expect(f.publicados).toEqual([]);
  });

  it('aprovar_pedido repetido → mesma operação do pedido, dedup executar_<op>_0', async () => {
    f.rpc.reajuste_aprovar_pedido = 'ja_aprovado';
    const r = await chamar({ etapa: 'aprovar_pedido', pedido_id: PID, operacao_id: OP, confirmacoes: [] });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ operacao_id: OP_ANTIGA });
    expect(f.publicados).toEqual([expect.objectContaining({
      body: { etapa: 'executar', operacao_id: OP_ANTIGA }, deduplicationId: `executar_${OP_ANTIGA}_0`,
    })]);
  });

  it('aprovar_pedido ok → publica a operação do rascunho com o usuário e as confirmações', async () => {
    f.rpc.reajuste_aprovar_pedido = 'ok';
    const conf = [{ ml_item_id: 'MLB1', risco: false, sem_dado: true }];
    const r = await chamar({ etapa: 'aprovar_pedido', pedido_id: PID, operacao_id: OP, confirmacoes: conf });
    expect(r.status).toBe(200);
    expect(f.rpcs[0]).toEqual({ nome: 'reajuste_aprovar_pedido', args: { p_org: 'O', p_pedido: PID, p_operacao: OP, p_user: 'U1', p_confirmacoes: conf } });
    expect(f.publicados[0]).toMatchObject({ deduplicationId: `executar_${OP}_0` });
  });

  it('retomar de op com pedido_id: suporte full → 403; portão falho → encerra sem escrita (mudou), sem publicar', async () => {
    f.op = { acao: 'reajustar', status: 'executando', atacado_familias: null, pedido_id: PID };
    f.ctx = { userId: 'S', orgId: 'O', isAdmin: false, support: { requestId: 'r', scope: 'full' } };
    let r = await chamar({ etapa: 'retomar', operacao_id: OP });
    expect(r.status).toBe(403);
    expect(f.publicados).toEqual([]);

    f.ctx = ADMIN; f.vendedor = false;
    r = await chamar({ etapa: 'retomar', operacao_id: OP });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ operacao_id: OP, encerrada: true, motivo: expect.stringMatching(/conta/) });
    expect(f.fechar).toHaveBeenCalledWith('O', PID, 'cancelado', expect.any(String));
    expect(f.updates).toContainEqual({ t: 'operacoes_massa_itens', v: expect.objectContaining({ status: 'mudou' }) });
    expect(f.publicados).toEqual([]);
  });

  it('retomar de op com pedido_id e portões ok → republica', async () => {
    f.op = { acao: 'reajustar', status: 'executando', atacado_familias: null, pedido_id: PID };
    const r = await chamar({ etapa: 'retomar', operacao_id: OP });
    expect(r.status).toBe(200);
    expect(f.publicados).toHaveLength(1);
    expect(f.updates.filter((u) => u.v.status === 'mudou')).toEqual([]);
  });

  it('aprovar_pedido: RPC diz sem_permissao (aprovador rebaixado) → 403, nada publicado', async () => {
    f.rpc.reajuste_aprovar_pedido = 'sem_permissao';
    const r = await chamar({ etapa: 'aprovar_pedido', pedido_id: PID, operacao_id: OP, confirmacoes: [] });
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ erro: 'Só administradores aprovam pedidos de agentes.' });
    expect(f.publicados).toEqual([]);
  });

  it('listar_pedidos: pendentes de conexão revogada ou vencida são cancelados (org e pendente no filtro)', async () => {
    // Parte dos pendentes da loja: só as conexões deles são consultadas (sem página de conexões mortas).
    f.linhas.agente_pedidos_preco = [{ conexao_id: 'C9' }, { conexao_id: 'C7' }, { conexao_id: 'C8' }, { conexao_id: 'C9' }];
    f.linhas.agente_conexoes = [{ id: 'C9' }, { id: 'C8' }];
    const r = await chamar({ etapa: 'listar_pedidos' });
    expect(r.status).toBe(200);
    const i = f.updates.findIndex((u) => u.t === 'agente_pedidos_preco' && u.v.estado === 'cancelado');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(f.updates[i].v).toMatchObject({ estado: 'cancelado', motivo: 'Conexão do agente revogada ou vencida', decidido_em: expect.any(String) });
    expect(f.filtros[i]).toEqual(expect.arrayContaining([
      ['eq', 'org_id', 'O'], ['eq', 'estado', 'pendente'], ['in', 'conexao_id', ['C9', 'C8']],
    ]));
    const cx = f.consultas.find((c) => c.t === 'agente_conexoes')!;
    expect(cx.ops).toEqual(expect.arrayContaining([['eq', 'org_id', 'O'], ['in', 'id', ['C9', 'C7', 'C8']]]));
  });

  it('listar_pedidos: nenhuma conexão revogada ou vencida → nada cancelado', async () => {
    f.linhas.agente_pedidos_preco = [{ conexao_id: 'C1' }];
    await chamar({ etapa: 'listar_pedidos' });
    expect(f.updates.filter((u) => u.v.estado === 'cancelado')).toEqual([]);
  });

  it('recusar_pedido → RPC com o motivo', async () => {
    f.rpc.reajuste_recusar_pedido = 'ok';
    const r = await chamar({ etapa: 'recusar_pedido', pedido_id: PID, motivo: 'caro' });
    expect(r.status).toBe(200);
    expect(f.rpcs).toEqual([{ nome: 'reajuste_recusar_pedido', args: { p_org: 'O', p_pedido: PID, p_user: 'U1', p_motivo: 'caro' } }]);
  });

  it('recusar_pedido: recusador rebaixado ou desativado (RPC sem_permissao) → 403', async () => {
    f.rpc.reajuste_recusar_pedido = 'sem_permissao';
    const r = await chamar({ etapa: 'recusar_pedido', pedido_id: PID });
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ erro: 'Só administradores aprovam pedidos de agentes.' });
  });
});
