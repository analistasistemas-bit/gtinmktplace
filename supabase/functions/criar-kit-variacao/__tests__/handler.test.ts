// ADR-0222: a permissão `criar_kits` libera só a criação; "Montar mais" e "Vender só em kit" seguem admin.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const f = vi.hoisted(() => ({
  serve: vi.fn(),
  ctx: { isAdmin: false, permissoes: ['criar_kits'] as string[], support: null as null | { requestId: string; scope: 'read' | 'full' } },
  criar: vi.fn(),
  adicionar: vi.fn(),
}));

vi.mock('../../_shared/cors.ts', () => ({ corsHeaders: {}, handleOptions: () => new Response() }));
vi.mock('../../_shared/auth.ts', () => ({
  requireUserOrg: vi.fn(async () => ({ userId: 'u1', orgId: 'org-1', ...f.ctx })),
}));
vi.mock('../../_shared/supabase.ts', () => ({ adminClient: () => ({}) }));
vi.mock('../../_shared/support-audit.ts', () => ({ auditarOperacaoSuporte: vi.fn(async () => undefined) }));
vi.mock('../../_shared/produto/modulo.ts', () => ({ exigirModulo: vi.fn(async () => true) }));
vi.mock('../../_shared/queue.ts', () => ({ enfileirarSaga: vi.fn() }));
vi.mock('../processar.ts', () => ({ criarKitVariacao: f.criar, adicionarAoKit: f.adicionar }));

let handler: (req: Request) => Promise<Response>;
beforeAll(async () => {
  vi.stubGlobal('Deno', { serve: f.serve, env: { get: () => 'http://localhost' } });
  await import('../index.ts');
  handler = f.serve.mock.calls[0][0] as (req: Request) => Promise<Response>;
});
beforeEach(() => {
  f.ctx = { isAdmin: false, permissoes: ['criar_kits'], support: null };
  f.criar.mockReset().mockResolvedValue({ ok: true, kit_id: 'k1' });
  f.adicionar.mockReset().mockResolvedValue({ ok: true });
});
const post = (body: unknown) => handler(new Request('http://localhost', { method: 'POST', body: JSON.stringify(body) }));
const criacao = (extra: Record<string, unknown> = {}) => ({
  familia_base_id: 'fam-1', cores: ['Azul'], pecas_por_kit: 2, preco: 50, quantidades: [], titulo: 't', descricao: 'd',
  fotos: {}, chave_cadastro: 'c1', ...extra,
});
const montarMais = { kit_id: 'k1', quantidades: [], chave_cadastro: 'c2' };

describe('criar-kit-variacao — gate ADR-0222', () => {
  it('membro com criar_kits cria', async () => {
    expect((await post(criacao())).status).toBe(200);
    expect(f.criar).toHaveBeenCalledOnce();
  });
  it('membro sem a permissão → 403', async () => {
    f.ctx.permissoes = [];
    expect((await post(criacao())).status).toBe(403);
    expect(f.criar).not.toHaveBeenCalled();
  });
  it('membro com criar_kits não liga "Vender só em kit"', async () => {
    expect((await post(criacao({ so_em_kit: true, meta: 3 }))).status).toBe(403);
    expect(f.criar).not.toHaveBeenCalled();
  });
  it('membro com criar_kits não faz "Montar mais"', async () => {
    expect((await post(montarMais)).status).toBe(403);
    expect(f.adicionar).not.toHaveBeenCalled();
  });
  it('admin faz "Montar mais" e liga "Vender só em kit"', async () => {
    f.ctx = { isAdmin: true, permissoes: [], support: null };
    expect((await post(montarMais)).status).toBe(200);
    expect((await post(criacao({ so_em_kit: true, meta: 3 }))).status).toBe(200);
  });
});
