// ADR-0212 E2 (revisão final, achado 6): a execução lê o modo da org UMA vez e o compartilha entre a trava
// (semaforoAtual) e a projeção exata — dois modos na mesma execução não podem acontecer.
import { describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ leituras: 0 }));
vi.mock('../../preco/modo-piso.ts', () => ({ lerModoPiso: async () => { m.leituras++; return 'preco_venda'; } }));
vi.mock('../../queue.ts', () => ({ qstashClient: () => ({ publishJSON: async () => ({}) }) }));
vi.mock('../../notificacoes/config.ts', () => ({ notificarCategoria: async () => {} }));
vi.mock('../../canais/registry.ts', () => ({ getConnector: () => ({}) }));
vi.mock('../../promocoes/deps.ts', () => ({
  criarTarifaEm: () => async () => ({ comissao: { percentual: 10, fixa: 0 }, frete: 0 }),
  lerAliquotas: async () => ({ nacional: 8, importado: 16 }),
  carregarCadastro: async (_a: unknown, _o: unknown, modo?: 'liquido' | 'preco_venda') => (await import('../../promocoes/cadastro.ts')).montarCadastro([{
    id: 'v1', custo: 10, preco: 30, cor: null, codigo: null, gtin: null, ml_variation_id: null, peso_gramas: 100,
    altura_cm: 1, largura_cm: 1, comprimento_cm: 1, atualizado_em: null, familias: { ml_item_id: 'MLB1', origem: 'nacional' },
  }], [], modo),
}));
vi.mock('../../promocoes/ml.ts', async (orig) => ({
  ...(await orig<typeof import('../../promocoes/ml.ts')>()),
  criarGetJson: () => vi.fn(),
  buscarItensML: async (_g: unknown, ids: string[]) => new Map(ids.map((id) => [id, {
    id, titulo: null, thumbnail: null, permalink: null, listing_type_id: 'gold_special', criado_em: null, categoria: 'MLB1',
    sku: null, gtin: null, unidades: null, formato_kit: false, variacoes: [], catalogo: false, relacionados: [],
  }])),
}));

import { depsExecutar } from '../deps.ts';

function admin() {
  const linha = {
    ml_item_id: 'MLB1', status: 'candidate', titulo: null, preco_original: 60, preco_min: null, preco_max: null,
    preco_sugerido: 50, preco_promo: 50, preco_avaliado: 50, projecao: [], convite_aberto: false,
  };
  const from = () => {
    const q: Record<string, unknown> = {
      select: () => q, eq: () => q, in: () => q, maybeSingle: () => q,
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: linha, error: null }).then(ok),
    };
    return q;
  };
  return { from, rpc: async () => ({ data: null, error: null }) } as never;
}

describe('depsExecutar — modo do piso lido uma vez', () => {
  it('trava e projeção exata usam a mesma leitura', async () => {
    const deps = depsExecutar(admin(), { orgId: 'O', mlUserId: 'u', token: 't' }, { id: 'OP', org_id: 'O' } as never, 'k');
    expect(await deps.semaforoAtual('P1', 'MLB1', 25)).toBe('amarelo'); // 25 < PRECO 30, líquido 20,5 ≥ custo 10
    expect(await deps.semaforoAtual('P1', 'MLB1', 31)).toBe('verde');
    expect(m.leituras).toBe(1);
  });
});
