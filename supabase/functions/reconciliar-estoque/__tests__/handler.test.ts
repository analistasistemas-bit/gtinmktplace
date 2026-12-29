// ADR-0234: ligação da trava no handler. Produto com diferença de estoque aberta sai só do reenvio (passo 2).
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Linha = Record<string, unknown>;

const f = vi.hoisted(() => ({
  serve: vi.fn(),
  tabelas: {} as Record<string, Record<string, unknown>[]>,
  erroCasos: false,
  enfileirar: vi.fn(async (_job: { codigo_pai: string }, _org: string) => {}),
  lerPendente: vi.fn(),
  despachar: vi.fn(),
  retomar: vi.fn(async () => 0),
  triar: vi.fn(async () => 0),
}));

/** PostgREST em memória com os filtros que o handler usa. */
const admin = {
  from: (tabela: string) => {
    const filtros: ((l: Linha) => boolean)[] = [];
    let faixa: [number, number] = [0, 999];
    const q = {
      select: () => q,
      order: () => q,
      gte: (c: string, v: string) => { filtros.push((l) => String(l[c]) >= v); return q; },
      neq: (c: string, v: unknown) => { filtros.push((l) => l[c] !== v); return q; },
      is: (c: string, v: unknown) => { filtros.push((l) => (l[c] ?? null) === v); return q; },
      range: (de: number, ate: number) => { faixa = [de, ate]; return q; },
      then: (ok: (r: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(
        f.erroCasos && tabela === 'estoque_divergencias'
          ? { data: null, error: { message: 'falhou' } }
          : { data: f.tabelas[tabela].filter((l) => filtros.every((x) => x(l))).slice(faixa[0], faixa[1] + 1), error: null },
      ).then(ok, erro),
    };
    return q;
  },
};

vi.mock('../../_shared/cors.ts', () => ({ corsHeaders: {}, handleOptions: vi.fn() }));
vi.mock('../../_shared/supabase.ts', () => ({ adminClient: () => admin }));
vi.mock('../../_shared/queue.ts', () => ({
  verificarAssinatura: async () => true, enfileirarSincronizacaoEstoque: f.enfileirar,
  enfileirarSaga: vi.fn(), enfileirarReposicao: vi.fn(),
}));
vi.mock('../../_shared/orgs-arquivadas.ts', () => ({ filtroNotIn: () => null, listarOrgsArquivadas: async () => new Set() }));
vi.mock('../../_shared/estoque/baixa.ts', () => ({ lerPushPendente: f.lerPendente, despacharPushPendente: f.despachar }));
vi.mock('../transferencias.ts', () => ({
  alertarPublicacoesParadas: async () => 0, conferirAtivacoesPendentes: async () => {},
  retomarTransferenciasParadas: f.retomar, triarParticipantes: f.triar,
}));
vi.mock('../../_shared/kit-variacao/reposicao.ts', () => ({ dispararReposicaoDiaria: async () => 0 }));
vi.mock('../../_shared/kit-variacao/ml-oferta.ts', () => ({ lerOferta: vi.fn() }));
vi.mock('../../_shared/kit-variacao/venda.ts', () => ({ avisarKitsZeradosDasOrgs: async () => 0 }));
vi.mock('../../_shared/kit-variacao/encerrar.ts', () => ({ avisarKitsEncerradosDasOrgs: async () => {} }));
vi.mock('../../_shared/kit-variacao/aviso-fim.ts', () => ({ avisarFinsPendentes: async () => 0 }));
vi.mock('../../_shared/canais/conexao.ts', () => ({ resolverConexaoEstrita: vi.fn() }));
vi.mock('../../_shared/ml/token.ts', () => ({ getValidAccessTokenConexao: vi.fn() }));
vi.mock('../../_shared/notificacoes/config.ts', () => ({ notificarCategoria: vi.fn() }));

let handler: (req: Request) => Promise<Response>;
beforeAll(async () => {
  vi.stubGlobal('Deno', { serve: f.serve, env: { get: () => undefined } });
  await import('../index.ts');
  handler = f.serve.mock.calls[0][0];
});

// Datas relativas: o handler usa o relógio real (24 h de movimento, 13 h de confirmação).
const horas = (h: number) => new Date(Date.now() - h * 60 * 60 * 1000).toISOString();
const mov = (codigo_pai: string, push_enfileirado_em: string | null = horas(1)) =>
  ({ org_id: 'o', codigo_pai, criado_em: horas(1), push_enfileirado_em });
const caso = (codigo_pai: string, resolvida_em: string | null = null) =>
  ({ org_id: 'o', codigo_pai, avisada_em: null, ultima_rodada: horas(2), resolvida_em });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  f.erroCasos = false;
  f.tabelas.estoque_movimentos = [mov('COM'), mov('SEM')];
  f.tabelas.estoque_divergencias = [caso('COM'), caso('SEM', horas(1))];
  f.lerPendente.mockReset().mockResolvedValue([]);
  f.despachar.mockReset().mockResolvedValue({ marcados: 1, falhas: 0 });
});

const chamar = async () => {
  const r = await handler(new Request('http://localhost', { method: 'POST' }));
  expect(r.status).toBe(200);
  return await r.json();
};
const reenviados = () => f.enfileirar.mock.calls.map(([job]) => job.codigo_pai);

describe('reconciliar-estoque (handler): trava por diferença de estoque', () => {
  it('não reenvia o produto com caso aberto; reenvia o que só tem caso resolvido', async () => {
    expect(await chamar()).toMatchObject({ enfileirados: 1, comCaso: 1 });
    expect(reenviados()).toEqual(['SEM']);
  });

  it('erro na leitura dos casos: zero reenvios, comCaso null e o passo 3 roda', async () => {
    f.erroCasos = true;
    expect(await chamar()).toMatchObject({ enfileirados: 0, comCaso: null });
    expect(reenviados()).toEqual([]);
    expect(f.retomar).toHaveBeenCalled();
    expect(f.triar).toHaveBeenCalled();
  });

  it('pendente com caso continua sendo drenado no passo 1', async () => {
    f.tabelas.estoque_movimentos = [mov('COM', null)];
    f.lerPendente.mockResolvedValueOnce([{ codigo_pai: 'COM' }]);
    expect(await chamar()).toMatchObject({ drenados: 1, enfileirados: 0 });
    expect(f.despachar).toHaveBeenCalledWith(admin, 'o', [{ codigo_pai: 'COM' }], f.enfileirar);
  });
});
