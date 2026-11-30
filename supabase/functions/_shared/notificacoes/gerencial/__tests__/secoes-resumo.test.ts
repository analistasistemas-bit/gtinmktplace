// Seções tolerantes a falha do resumo (Emenda 7 da ADR-0210): `lerSecoesResumo` marca a seção que falhou e segue;
// `montarDadosResumo` (Telegram) continua relançando a falha, com o mesmo texto.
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

import { VolumeAcimaDoLimite } from '../../../platform-admin/metrics-repository.ts';
import { lerSecoesResumo, montarDadosResumo } from '../resumo-io.ts';
import { abertasComPrazoAte, prazosDevolucao, type DevolucaoComEstorno } from '../devolucoes.ts';
import { janelaDia } from '../janelas.ts';
import { montarResumoDiario } from '../mensagens.ts';
import { fakeAdmin } from './fake-postgrest.ts';

const ORG = 'org-a';
const DIA = '2026-10-23';
const AGORA = new Date('2026-10-24T11:00:00Z');
const H = 3_600_000;
const kpis = { faturamento: 100, pedidos: 2, ticket: 50 };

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
];
const ITENS_30 = [1, 2, 3].map((orderId) => item({ orderId }));
const acao = (dueMs: number) => [{ action: 'x', due_date: new Date(dueMs).toISOString(), mandatory: true }];
const dev = (id: string, due: number) => ({
  org_id: ORG, id, order_id: 40, type: 'claim', status: 'opened', return_status_money: null,
  aberto_em: '2026-10-20T10:00:00Z', fechado_em: null, acoes_pendentes: acao(due),
});

const tabelas = (modulos = ['promocoes']) => ({
  organizations: [{ id: ORG, modulos_habilitados: modulos }],
  ml_notificacoes_enviadas: [1, 2, 3, 4, 5, 6, 7].map((n) => ({
    org_id: ORG, entidade: 'frete_subiu', chave: String(n), enviado_em: `2026-10-23T1${n}:00:00Z`,
  })),
  ml_vendas: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ org_id: ORG, order_id: n, itens: [{ titulo: `Produto ${n === 3 ? 2 : n}` }] })),
  ml_devolucoes: [dev('d1', AGORA.getTime() - H), dev('d2', AGORA.getTime() + 30 * H), dev('d3', AGORA.getTime() + 72 * H)],
  ml_promocoes: [{ org_id: ORG, promocao_id: 'P1', nome: 'P1', status: 'started', prazo_adesao: null, contagem: null }],
  ml_promocao_itens: [{ org_id: ORG, promocao_id: 'P1', ml_item_id: 'MLB1', status: 'started', pior_semaforo: 'vermelho' }],
  familias: [{ id: 'f1', org_id: ORG, nome_pai: 'Camisa', codigo_pai: 'PA', kit_multiplicador: null, criado_em: '2026-01-01T00:00:00Z' }],
  variacoes: [{ id: 'v1', org_id: ORG, codigo: 'A', nome: 'Azul', estoque: 0, familia_id: 'f1', preco: 100, atualizado_em: '2026-01-01T00:00:00Z' }],
});

/** Quebra a tabela inteira ou só a consulta cujo select contém `sel`. */
function quebrar(admin: any, tabela: string, sel?: string) {
  const from = admin.from;
  const falha: any = new Proxy({}, { get: (_, k) => (k === 'then' ? (r: any) => r({ data: null, error: { message: 'boom' } }) : () => falha) });
  admin.from = (t: string) => {
    const c = from(t);
    if (t !== tabela) return c;
    if (!sel) return falha;
    const select = c.select;
    c.select = (s: string, o?: unknown) => (s.includes(sel) ? falha : select(s, o));
    return c;
  };
  return admin;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  m.lerKpis.mockResolvedValue(kpis);
  m.carregarContexto.mockResolvedValue({ maps: undefined, rates: null, custosOk: true, configOk: true });
  m.lerVendasJanela.mockImplementation(async (_d: unknown, _o: string, j: { desde: string }) =>
    j.desde === janelaDia(DIA).desde ? V_ONTEM : V30);
  m.resultadoPorItem.mockImplementation((v: unknown) => (v === V_ONTEM ? ITENS_ONTEM : v === V30 ? ITENS_30 : []));
});
afterEach(() => vi.restoreAllMocks());

describe('lerSecoesResumo', () => {
  it('tudo lido: seções ok, sem falhas, números iguais aos do DadosResumo', async () => {
    const s = await lerSecoesResumo(fakeAdmin(tabelas()), ORG, DIA, AGORA);
    const d = await montarDadosResumo(fakeAdmin(tabelas()), ORG, DIA, AGORA);
    expect(s.secoes).toEqual({ devolucoes: 'ok', frete: 'ok', pisos: 'ok', promocoes: 'ok', estoque: 'ok' });
    expect(s.falhas).toEqual([]);
    for (const k of ['dia', 'ontem', 'mes', 'anterior', 'rotuloMes', 'rotuloAnterior', 'lucroOntem', 'top', 'atencao', 'estoque', 'promocoes'] as const) {
      expect(s[k]).toEqual(d[k]);
    }
    expect(s.devolucoes.estornado).toBe(d.devolucoes.estornado);
    expect(s.devolucoes.prazoProximo).toBe(d.devolucoes.prazoProximo);
  });

  it('devoluções: vencida e próximas 48 h separadas; a soma é o prazoProximo do Telegram', async () => {
    const s = await lerSecoesResumo(fakeAdmin(tabelas()), ORG, DIA, AGORA);
    const d = await montarDadosResumo(fakeAdmin(tabelas()), ORG, DIA, AGORA);
    expect(s.devolucoes).toMatchObject({ vencidas: 1, proximas48h: 1 });
    expect(s.devolucoes.vencidas + s.devolucoes.proximas48h).toBe(d.devolucoes.prazoProximo);
  });

  it('frete: total de pedidos com aviso e todos os títulos; o Telegram continua cortando em 5', async () => {
    const s = await lerSecoesResumo(fakeAdmin(tabelas()), ORG, DIA, AGORA);
    const d = await montarDadosResumo(fakeAdmin(tabelas()), ORG, DIA, AGORA);
    expect(s.frete).toEqual({ pedidos: 7, titulos: ['Produto 1', 'Produto 2', 'Produto 4', 'Produto 5', 'Produto 6', 'Produto 7'] });
    expect(d.freteSubiu).toEqual(['Produto 1', 'Produto 2', 'Produto 4', 'Produto 5', 'Produto 6']);
  });

  it('módulo de promoções desligado → modulo_desligado, sem consultar promoções', async () => {
    const admin = fakeAdmin(tabelas([]));
    const s = await lerSecoesResumo(admin, ORG, DIA, AGORA);
    expect(s.secoes.promocoes).toBe('modulo_desligado');
    expect(s.promocoes).toBeNull();
    expect(admin.consultas.some((c: any) => c.tabela.startsWith('ml_promoc'))).toBe(false);
  });

  it('leitura do módulo (organizations) falha: promoções indisponível, sem falha; o Telegram sai sem a seção', async () => {
    const admin = quebrar(fakeAdmin(tabelas()), 'organizations');
    const s = await lerSecoesResumo(admin, ORG, DIA, AGORA);
    expect(s.secoes).toEqual({ devolucoes: 'ok', frete: 'ok', pisos: 'ok', promocoes: 'indisponivel', estoque: 'ok' });
    expect(s.promocoes).toBeNull();
    expect(s.falhas).toEqual([]);
    expect(admin.consultas.some((c: any) => c.tabela.startsWith('ml_promoc'))).toBe(false);
    const d = await montarDadosResumo(quebrar(fakeAdmin(tabelas()), 'organizations'), ORG, DIA, AGORA);
    expect(d.promocoes).toBeNull();
    expect(montarResumoDiario(d)).not.toContain('Promoções');
  });

  it.each([
    ['devolucoes', (a: any) => quebrar(a, 'ml_devolucoes'), 'devoluções abertas: boom'],
    ['frete', (a: any) => quebrar(a, 'ml_notificacoes_enviadas'), 'avisos de frete: boom'],
    ['pisos', (a: any) => quebrar(a, 'variacoes', 'preco'), 'piso das variações: boom'],
    ['promocoes', (a: any) => quebrar(a, 'ml_promocoes'), 'promoções: boom'],
  ] as const)('falha real em %s: só ela indisponível, KPIs sobrevivem; o Telegram relança o mesmo erro', async (secao, q, msg) => {
    const s = await lerSecoesResumo(q(fakeAdmin(tabelas())), ORG, DIA, AGORA);
    expect(s.secoes).toEqual({ devolucoes: 'ok', frete: 'ok', pisos: 'ok', promocoes: 'ok', estoque: 'ok', [secao]: 'indisponivel' });
    expect(s.ontem).toEqual(kpis);
    expect(s.atencao.prejuizo).toBe(1);
    expect(s.atencao.semCusto).toBe(1);
    expect(s.falhas).toHaveLength(1);
    expect((s.falhas[0] as Error).message).toBe(msg);
    await expect(montarDadosResumo(q(fakeAdmin(tabelas())), ORG, DIA, AGORA)).rejects.toThrow(msg);
  });

  it('estoque com VolumeAcimaDoLimite: só o estoque indisponível; o Telegram segue saindo', async () => {
    m.lerVendasJanela.mockImplementation(async (_d: unknown, _o: string, j: { desde: string }) => {
      if (j.desde === janelaDia(DIA).desde) return V_ONTEM;
      throw new VolumeAcimaDoLimite('5001');
    });
    const s = await lerSecoesResumo(fakeAdmin(tabelas()), ORG, DIA, AGORA);
    expect(s.secoes).toEqual({ devolucoes: 'ok', frete: 'ok', pisos: 'ok', promocoes: 'ok', estoque: 'indisponivel' });
    expect(s.estoque).toBeNull();
    expect(s.falhas).toEqual([]);
    await expect(montarDadosResumo(fakeAdmin(tabelas()), ORG, DIA, AGORA)).resolves.toMatchObject({ estoque: null });
  });

  it('VolumeAcimaDoLimite na leitura principal propaga', async () => {
    m.lerVendasJanela.mockRejectedValue(new VolumeAcimaDoLimite('ontem'));
    await expect(lerSecoesResumo(fakeAdmin(tabelas()), ORG, DIA, AGORA)).rejects.toBeInstanceOf(VolumeAcimaDoLimite);
  });

  it('KPI que falha propaga (leitura principal)', async () => {
    m.lerKpis.mockRejectedValue(new Error('vendas_kpis_janela: x'));
    await expect(lerSecoesResumo(fakeAdmin(tabelas()), ORG, DIA, AGORA)).rejects.toThrow('vendas_kpis_janela: x');
  });
});

describe('prazosDevolucao', () => {
  const agora = AGORA.getTime();
  const d = (extra: Partial<DevolucaoComEstorno>): DevolucaoComEstorno => ({
    type: 'claim', status: 'opened', return_status_money: null, aberto_em: null, fechado_em: null, acoes_pendentes: null, valor_estornado: 0, ...extra,
  });
  const a = (...hs: number[]) => hs.map((h) => ({ action: 'x', due_date: new Date(agora + h * H).toISOString(), mandatory: true }));

  it('cada reclamação uma vez, pelo prazo mais próximo; soma = abertasComPrazoAte(agora + 48 h)', () => {
    const devs = [
      d({ acoes_pendentes: a(-2, 10) }), // vencida (e também em 10 h): conta uma vez, como vencida
      d({ acoes_pendentes: a(0) }), // exatamente agora: vencida
      d({ acoes_pendentes: a(48) }), // borda das 48 h: próxima
      d({ acoes_pendentes: a(49) }), // fora
      d({ acoes_pendentes: a(-5), status: 'closed' }), // fechada: fora
      d({ acoes_pendentes: [{ action: 'x', due_date: null, mandatory: true }] }), // sem data
    ];
    const p = prazosDevolucao(devs, agora, 48 * H);
    expect(p).toEqual({ vencidas: 2, proximas48h: 1 });
    expect(p.vencidas + p.proximas48h).toBe(abertasComPrazoAte(devs, new Date(agora + 48 * H).toISOString()));
  });
});
