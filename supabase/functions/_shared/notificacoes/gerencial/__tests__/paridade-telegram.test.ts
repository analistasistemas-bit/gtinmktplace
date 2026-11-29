// Caracterização do texto do Telegram (Emenda 7 da ADR-0210): fixado ANTES da extração de `lerSecoesResumo` e do
// corte de RPCs de KPI. Resumo diário, /hoje e /mes têm de sair byte a byte iguais depois da refatoração.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  lerKpis: vi.fn(),
  carregarContexto: vi.fn(),
  lerVendasJanela: vi.fn(),
  resultadoPorItem: vi.fn(),
}));

vi.mock('../../../queue.ts', () => ({ qstashClient: () => ({ batchJSON: vi.fn() }) }));
vi.mock('../../config.ts', () => ({ notificarCategoria: vi.fn() }));
vi.mock('../kpis.ts', () => ({ lerKpis: m.lerKpis }));
vi.mock('../../../platform-admin/metrics-repository.ts', async (orig) => ({
  ...(await orig<object>()), carregarContexto: m.carregarContexto, lerVendasJanela: m.lerVendasJanela,
}));
vi.mock('../resultado.ts', async (orig) => ({ ...(await orig<object>()), resultadoPorItem: m.resultadoPorItem }));

import { montarDadosResumo } from '../resumo-io.ts';
import { consultarHoje, consultarMes } from '../consultas.ts';
import { montarHoje, montarMes, montarResumoDiario } from '../mensagens.ts';
import { janelaDia } from '../janelas.ts';
import { fakeAdmin } from './fake-postgrest.ts';

const ORG = 'org-a';
const DIA = '2026-10-23';
const AGORA = new Date('2026-10-24T11:00:00Z'); // 08:00 BRT
const H = 3_600_000;

/** KPI diferente por janela: janela errada muda o texto. */
const kpisDaJanela = (_a: unknown, _o: string, j: { desde: string; ate: string }) => {
  const horas = (Date.parse(j.ate) - Date.parse(j.desde)) / H;
  const dia = Number(j.desde.slice(8, 10));
  return Promise.resolve({ faturamento: horas * 10 + dia, pedidos: Math.round(horas) + dia, ticket: dia + 0.25 });
};

const item = (extra = {}) => ({
  orderId: 1, packChave: '1', codigo: 'A', titulo: 'Camisa Azul', quantidade: 1, venda: 20, liquido: 20, imposto: 0,
  impostoOk: true, custo: 5, custoEstimado: false, faturavel: true, freteNaoLido: false, lucro: 10, ...extra,
});
const V_ONTEM = [{ marca: 'ontem' }];
const V30 = [1, 2, 3].map((order_id) => ({ order_id, date_closed: `2026-10-2${order_id - 1}T15:00:00Z` }));
const ITENS_ONTEM = [
  item({ orderId: 9, codigo: 'P', titulo: 'Tênis Prejuízo', liquido: 10, custo: 50, lucro: -40 }),
  item({ orderId: 10, codigo: 'A', titulo: 'Camisa', liquido: 60, imposto: 6, custo: 40, lucro: 14 }),
  item({ orderId: 11, codigo: 'S', titulo: 'Sem custo', custo: null, lucro: null }),
  item({ orderId: 12, codigo: 'B', titulo: 'Boa', liquido: 200, custo: 10, lucro: 190 }),
];
const ITENS_30 = [1, 2, 3].map((orderId) => item({ orderId }));

const acao = (dueMs: number) => [{ action: 'x', due_date: new Date(dueMs).toISOString(), mandatory: true }];
const tabelas = () => ({
  organizations: [{ id: ORG, modulos_habilitados: ['promocoes'] }],
  ml_notificacoes_enviadas: [1, 2, 3, 4, 5, 6, 7].map((n) => ({
    org_id: ORG, entidade: 'frete_subiu', chave: String(n), enviado_em: `2026-10-23T1${n}:00:00Z`,
  })),
  ml_vendas: [
    ...[1, 2, 3, 4, 5, 6, 7].map((n) => ({ org_id: ORG, order_id: n, itens: [{ titulo: `Produto ${n === 3 ? 2 : n}` }] })),
    { org_id: ORG, order_id: 50, estorno: 33.5 },
  ],
  ml_devolucoes: [
    { org_id: ORG, id: 'd1', order_id: 40, type: 'claim', status: 'opened', return_status_money: null, aberto_em: '2026-10-20T10:00:00Z', fechado_em: null, acoes_pendentes: acao(AGORA.getTime() - H) },
    { org_id: ORG, id: 'd2', order_id: 41, type: 'claim', status: 'opened', return_status_money: null, aberto_em: '2026-10-21T10:00:00Z', fechado_em: null, acoes_pendentes: acao(AGORA.getTime() + 30 * H) },
    { org_id: ORG, id: 'd3', order_id: 42, type: 'claim', status: 'opened', return_status_money: null, aberto_em: '2026-10-21T10:00:00Z', fechado_em: null, acoes_pendentes: acao(AGORA.getTime() + 72 * H) },
    { org_id: ORG, id: 'd4', order_id: 50, type: 'returns', status: 'closed', return_status_money: 'refunded', aberto_em: '2026-10-20T10:00:00Z', fechado_em: '2026-10-23T15:00:00Z', acoes_pendentes: null },
  ],
  ml_promocoes: [
    { org_id: ORG, promocao_id: 'P1', nome: 'P1', status: 'started', prazo_adesao: null, contagem: null },
    { org_id: ORG, promocao_id: 'P3', nome: 'P3', status: 'pending', prazo_adesao: new Date(AGORA.getTime() + 24 * H).toISOString(), contagem: { convidados_verde: 2 } },
  ],
  ml_promocao_itens: [1, 2].map((i) => ({ org_id: ORG, promocao_id: 'P1', ml_item_id: `MLB${i}`, status: 'started', pior_semaforo: 'vermelho' })),
  familias: [{ id: 'f1', org_id: ORG, nome_pai: 'Camisa', codigo_pai: 'PA', kit_multiplicador: null, criado_em: '2026-01-01T00:00:00Z' }],
  variacoes: [
    { id: 'v1', org_id: ORG, codigo: 'A', nome: 'Azul', estoque: 0, familia_id: 'f1', preco: 100, atualizado_em: '2026-01-01T00:00:00Z' },
  ],
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('Deno', { env: { get: () => 'https://proj.supabase.co' } });
  m.lerKpis.mockImplementation(kpisDaJanela);
  m.carregarContexto.mockResolvedValue({ maps: undefined, rates: null, custosOk: true, configOk: true });
  m.lerVendasJanela.mockImplementation(async (_d: unknown, _o: string, j: { desde: string }) =>
    j.desde === janelaDia(DIA).desde ? V_ONTEM : V30);
  m.resultadoPorItem.mockImplementation((v: unknown) => (v === V_ONTEM ? ITENS_ONTEM : v === V30 ? ITENS_30 : []));
});
afterEach(() => vi.unstubAllGlobals());

describe('paridade do texto do Telegram', () => {
  it('resumo diário com todas as seções', async () => {
    const texto = montarResumoDiario(await montarDadosResumo(fakeAdmin(tabelas()), ORG, DIA, AGORA));
    expect(texto).toMatchInlineSnapshot(`
      "📊 Ontem · 23/10

      💰 Faturamento: R$ 263,00
      🧾 Pedidos: 47
      🎟️ Ticket médio: R$ 23,25
      💵 Lucro: R$ 164,00
      📈 Markup: 164,0%

      📆 Outubro
      R$ 5.521,00 · 553 pedidos
      Ticket médio: R$ 1,25
      📈 +0,0% vs 1–23/set

      📦 Estoque acabando
      • Camisa · Azul — zerado (vendia 0,1/dia)

      🏆 Top lucro
      1. Boa — R$ 190,00
      2. Camisa — R$ 14,00

      ⚠️ Atenção
      • Prejuízo: Tênis Prejuízo — −R$ 40,00 (1 venda)
      • Abaixo do mínimo: Camisa · Azul (1 venda)
      • 1 sem custo

      ↩️ Devoluções
      • R$ 33,50 estornados
      • 2 reclamações com prazo em até 48 h

      🏷️ Promoções
      • 2 com prejuízo
      • 1 oportunidade com adesão vencendo

      🚚 Frete subiu
      • Produto 1
      • Produto 2
      • Produto 4
      • Produto 5
      • Produto 6"
    `);
  });

  it('/hoje', async () => {
    m.lerVendasJanela.mockResolvedValue(V_ONTEM);
    const agora = new Date('2026-10-24T15:00:00Z'); // 12:00 BRT
    const r = await consultarHoje(fakeAdmin({}), ORG, agora);
    expect(montarHoje(r.k, r.l)).toMatchInlineSnapshot(`
      "📅 Hoje

      💰 Faturamento: R$ 264,00
      🧾 Pedidos: 48
      🎟️ Ticket médio: R$ 24,25
      📈 +84,6% vs ontem até 12:00
      💵 Lucro: R$ 164,00
      📈 Markup: 164,0%

      Lucro calculado em 75% das vendas
      • R$ 20,00 sem custo"
    `);
  });

  it('/mes (inclusive março contra fevereiro mais curto)', async () => {
    m.lerVendasJanela.mockResolvedValue(V_ONTEM);
    const r = await consultarMes(fakeAdmin({}), ORG, new Date('2026-10-24T15:00:00Z'));
    expect(montarMes(r.k, r.l)).toMatchInlineSnapshot(`
      "📆 Outubro

      💰 Faturamento: R$ 5.641,00
      🧾 Pedidos: 565
      🎟️ Ticket médio: R$ 1,25
      📉 −2,1% vs 1–24/set
      💵 Lucro: R$ 164,00
      📈 Markup: 164,0%

      Lucro calculado em 75% das vendas
      • R$ 20,00 sem custo"
    `);
    const marco = await consultarMes(fakeAdmin({}), ORG, new Date('2026-03-31T15:00:00Z'));
    expect(montarMes(marco.k, marco.l)).toMatchInlineSnapshot(`
      "📆 Março

      💰 Faturamento: R$ 7.321,00
      🧾 Pedidos: 733
      🎟️ Ticket médio: R$ 1,25
      📈 +8,9% vs 1–28/fev
      💵 Lucro: R$ 164,00
      📈 Markup: 164,0%

      Lucro calculado em 75% das vendas
      • R$ 20,00 sem custo"
    `);
  });
});
