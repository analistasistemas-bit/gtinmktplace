// ADR-0214 §5 — `preview_pedido` (abertura) com a fiação real: portões, recálculo e preview do Reajustar sobre uma
// instância só. Mocks só na borda (ML, tarifa, cadastro, banco). Garante que nenhum recurso do ML é lido duas vezes,
// que a tarifa fresca sai uma vez por cor e que as leituras independentes ficam em voo juntas.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const io = vi.hoisted(() => {
  const chamadas: string[] = [];
  let ativos = 0;
  const pico = { max: 0 };
  /** Leitura de ML contada, que só termina no próximo macrotask: as que saem juntas ficam em voo juntas. */
  const ml = <T>(nome: string, v: () => T) => async (..._a: unknown[]) => {
    chamadas.push(nome);
    pico.max = Math.max(pico.max, ++ativos);
    await new Promise((r) => setTimeout(r, 5));
    ativos--;
    return v();
  };
  return { chamadas, pico, ml };
});

const D = { altura_cm: 10, largura_cm: 10, comprimento_cm: 10, peso_gramas: 100 };
const TARIFA = { comissao: { percentual: 12, fixa: 0 }, frete: 20 };

vi.mock('../../canais/conexao.ts', () => ({ resolverConexaoEstrita: async () => ({ id: 'm1', contaExternaId: '999' }) }));
vi.mock('../../ml/token.ts', () => ({ getValidAccessTokenConexao: async () => 'tok' }));
vi.mock('../../ml/preco-comprador.ts', () => ({
  criarLeitorPreco: () => ({
    lerPrecos: io.ml('precos', () => new Map([['MLB1', { preco: 100, precoTabela: 100, lidoEm: '2026-12-05T12:00:00Z' }]])),
  }),
}));
vi.mock('../../operacoes/reajuste/ml.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../operacoes/reajuste/ml.ts')>()),
  criarClienteReajusteML: () => ({
    lerVivo: io.ml('vivo', () => ({ preco: 100, variacoes: null, status: 'active', sub_status: [], catalog_listing: false, relacoes: [] })),
    lerOfertas: io.ml('ofertas', () => []),
    lerFaixas: io.ml('faixas', () => []),
    putPreco: () => { throw new Error('preview não escreve'); },
    gravarFaixas: () => { throw new Error('preview não escreve'); },
  }),
}));
vi.mock('../../promocoes/ml.ts', () => ({
  SemAcessoPromocoes: class extends Error {},
  criarGetJson: () => () => { throw new Error('GET direto fora do memo'); },
  buscarItensML: io.ml('item', () => new Map([['MLB1', { id: 'MLB1', variacoes: [], categoria: 'C', listing_type_id: 'gold' }]])),
}));
vi.mock('../../promocoes/deps.ts', () => ({
  carregarCadastro: async () => { io.chamadas.push('cadastro'); return { porId: new Map([['V1', { origem: 'nacional' }]]), modo: 'liquido' }; },
  lerAliquotas: async () => ({ nacional: 8, importado: 16 }),
  criarTarifaEm: (_cx: unknown, o?: { fresco?: boolean }) => io.ml(o?.fresco ? 'tarifa_fresca' : 'tarifa_cache', () => TARIFA),
}));
vi.mock('../../operacoes/deps.ts', () => ({ depsLaco: () => ({}), JANELA_PROPAGACAO_MS: 600_000 }));
vi.mock('../../preco/modo-piso.ts', () => ({ lerModoPiso: async () => 'liquido' }));
vi.mock('../deps-banco.ts', () => ({
  mlbsDoCadastro: async () => new Set(['MLB1']), criadorAdminAtivo: async () => true, orgAtivaComModulo: async () => true,
}));
// Margem do agente e projeção do Reajustar: cada uma consulta a tarifa da cor (mesma query) e devolve os mesmos insumos.
vi.mock('../../ads/campanhas.ts', () => ({
  detalheEquilibrioDoMlb: async (_it: unknown, preco: number, _c: unknown, _a: unknown, tarifa: (q: unknown) => Promise<unknown>) => {
    await tarifa({ preco, categoria: 'C', listingType: 'gold', dim: D });
    return { acosPct: 25, motivo: null, pior: { variacao_id: 'V1', sku: 'S', custo: 13, comissao: (preco * 12) / 100, frete: 20, imposto: 0, liquido: 0, margemPct: 25 } };
  },
}));
vi.mock('../../promocoes/sincronizar.ts', () => ({
  projetarItem: async (it: { preco_promo: number }, _ml: unknown, _c: unknown, _a: unknown, tarifa: (q: unknown) => Promise<unknown>) => {
    await tarifa({ preco: it.preco_promo, categoria: 'C', listingType: 'gold', dim: D });
    return { projecao: [{
      variation_id: null, sku: 'S', custo: 13, piso: 50, origem: 'nacional', aliquota_pct: 8, comissao_pct: 12, comissao_fixa: 0,
      frete: 20, liquido: 60, semaforo: 'verde', motivo: null, modo_piso: 'liquido',
    }] };
  },
}));

const { depsPortoesPedido, depsPreviewDoPedido } = await import('../pedido-preco-deps.ts');
const { abrirPedido } = await import('../../operacoes/reajuste/pedido-agente.ts');
const { montarPreview } = await import('../../operacoes/reajuste/preview.ts');

const ORG = 'O1';
const PEDIDO = {
  id: 'P1', conexao_id: 'C1', ml_item_id: 'MLB1', preco_pedido: 90, estado: 'pendente', motivo: null, expira_em: '2099-01-01T00:00:00Z',
  operacao_id: null,
  foto: {
    preco_comprador: 100, preco_base: 100, status: 'active', lido_em: 'x',
    cores: [{ variacao_id: 'V1', custo: 13, origem: 'nacional', aliquota_pct: 8, comissao: 10.8, frete: 20, margem_pct: 25 }],
  },
};
const UNICO: Record<string, unknown> = {
  agente_pedidos_preco: PEDIDO,
  agente_conexoes: { id: 'C1', org_id: ORG, expira_em: null, revogada_em: null, permissoes: ['pedir_preco'], criada_por: 'U0' },
};
const LISTAS: Record<string, unknown[]> = {
  variacoes: [{ id: 'V1', preco_publicacao: 100, preco_editado_pelo_operador: false, atacado: null, familias: { codigo_pai: 'P1' } }],
  familias: [{ id: 'F1', codigo_pai: 'P1', atacado: null, status: 'publicado', titulo_ml: 'T' }],
};
function admin() {
  const from = (t: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'in', 'or', 'order', 'range', 'limit', 'not', 'is', 'gt', 'lte', 'lt', 'update']) q[m] = () => q;
    q.maybeSingle = async () => ({ data: UNICO[t] ?? null, error: null });
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: LISTAS[t] ?? [], error: null }).then(ok);
    return q;
  };
  const rpc = async (nome: string) => ({
    data: nome === 'reajuste_codigo_pai' ? 'P1' : nome === 'reajuste_variacoes_do_mlb' ? [{ ml_variation_id: null, variacao_id: 'V1' }] : null,
    error: null,
  });
  return { from, rpc } as never;
}

beforeEach(() => { io.chamadas.length = 0; io.pico.max = 0; });

describe('preview_pedido (abertura) com a fiação real', () => {
  it('cada recurso do ML é lido uma vez; tarifa fresca uma vez por cor; item antes; leituras independentes em voo juntas', async () => {
    const a = admin();
    const portoes = depsPortoesPedido(a, ORG);
    const gravarRascunho = vi.fn(async () => ({ operacao_id: 'OP1', expira_em: 'x' }));
    const r = await abrirPedido('P1', ORG, {
      ...portoes,
      async montarPreview(mlb, preco, conexaoId) {
        const l = await portoes.leituras(conexaoId);
        l.preler(mlb);
        return montarPreview(
          { familias: [], ml_item_ids: [mlb], ajuste: { tipo: 'definir', sentido: '+', valor: preco }, origem_id: null },
          depsPreviewDoPedido(a, { orgId: ORG, mlUserId: '999', token: 'tok' }, l),
        );
      },
      gravarRascunho,
    });

    expect(r).toMatchObject({
      tipo: 'ok', operacao_id: 'OP1',
      pedido: { antes: { preco_brl: 100, margem_pct: 25 }, depois: { preco_brl: 90, margem_pct: 25 } },
    });
    expect(gravarRascunho).toHaveBeenCalledTimes(1);
    const vezes = io.chamadas.reduce<Record<string, number>>((m, c) => ({ ...m, [c]: (m[c] ?? 0) + 1 }), {});
    // Antes: vivo, ofertas, faixas, item, cadastro e tarifa fresca 2× cada (recálculo + preview do Reajustar).
    expect(vezes).toEqual({ vivo: 1, ofertas: 1, faixas: 1, item: 1, precos: 1, cadastro: 1, tarifa_fresca: 1, tarifa_cache: 1 });
    // O item (vendedor) vem antes de qualquer outra leitura no ML; depois vivo, ofertas, faixas e preço saem juntos.
    expect(io.chamadas.filter((c) => c !== 'cadastro')[0]).toBe('item');
    expect(io.pico.max).toBeGreaterThanOrEqual(4);
  });
});
