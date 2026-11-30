import { beforeEach, describe, expect, it, vi } from 'vitest';

// Redis em memória: GET/SET EX/SET NX, o script do teto (INCRBY), a gravação condicionada à trava e o
// comparar-e-apagar da trava. Relógio simulado (`relogio`, ms): chave com TTL vence quando ele passa.
const r = vi.hoisted(() => ({
  kv: new Map<string, string>(),
  ttl: new Map<string, number>(),
  expira: new Map<string, number>(),
  relogio: 0,
  falha: { get: false, set: false, setnx: false, teto: false },
}));
const vencer = (k: string) => {
  const e = r.expira.get(k);
  if (e != null && e <= r.relogio) { r.kv.delete(k); r.expira.delete(k); }
};
vi.mock('../../redis/client.ts', () => ({
  redisGet: vi.fn(async (k: string) => {
    if (r.falha.get) throw new Error('redis fora');
    vencer(k);
    return r.kv.get(k) ?? null;
  }),
  redisSet: vi.fn(async (k: string, v: string, ttl?: number) => {
    if (r.falha.set) throw new Error('redis fora');
    r.kv.set(k, v);
    if (ttl) r.ttl.set(k, ttl);
  }),
  redisSetNX: vi.fn(async (k: string, v: string, ttl: number) => {
    if (r.falha.setnx) throw new Error('redis fora');
    vencer(k);
    if (r.kv.has(k)) return false;
    r.kv.set(k, v);
    r.ttl.set(k, ttl);
    r.expira.set(k, r.relogio + ttl * 1000);
    return true;
  }),
  redisEvalInteiro: vi.fn(async (script: string, chaves: string[], args: (string | number)[]) => {
    const [k] = chaves;
    if (script.includes('INCRBY')) {
      if (r.falha.teto) throw new Error('redis fora');
      const [n, teto] = args.map(Number);
      const atual = Number(r.kv.get(k) ?? 0);
      if (atual + n > teto) return -1;
      r.kv.set(k, String(atual + n));
      return atual + n;
    }
    if (script.includes("'SET'")) { // grava o cache só se a trava (KEYS[2]) ainda for deste token
      if (r.falha.set) throw new Error('redis fora');
      vencer(chaves[1]);
      if (r.kv.get(chaves[1]) !== String(args[0])) return 0;
      r.kv.set(k, String(args[1]));
      r.ttl.set(k, Number(args[2]));
      return 1;
    }
    vencer(k);
    if (r.kv.get(k) === String(args[0])) { r.kv.delete(k); return 1; }
    return 0;
  }),
}));

import { VolumeAcimaDoLimite } from '../../platform-admin/metrics-repository.ts';
import { reservarRecalculoVendas } from '../limite.ts';
import { permissoesEfetivas, type Permissao } from '../credencial.ts';
import { type Ferramentas, tratarMcp } from '../mcp.ts';
import { cacheVendas, type DepsVendas, diaDeOntem, meuDia, vendas } from '../vendas.ts';
import { janelaOntemAteAgora } from '../../notificacoes/gerencial/janelas.ts';
import type { SecoesResumo } from '../../notificacoes/gerencial/resumo-io.ts';
import type { LucroPeriodo } from '../../notificacoes/gerencial/resultado.ts';
import * as redis from '../../redis/client.ts';

const ORG = 'org-a';
const AGORA = new Date('2026-10-24T15:00:00Z'); // 12:00 BRT de 24/10
const k = (faturamento: number, pedidos: number, ticket: number) => ({ faturamento, pedidos, ticket });

const lucro = (extra: Partial<LucroPeriodo> = {}): LucroPeriodo => ({
  lucro: 164, motivo: null, pctVendaComLucro: 0.75, vendaSemCusto: 20, vendaSemImposto: 3, vendaCustoEstimado: 4,
  pedidosFreteNaoLido: 2, markup: 1.64, vendaFaturavel: 80, vendaComLucro: 60, custoComLucro: 100, itensComLucro: 3,
  itensSemLucro: 1, vendaFreteNaoLido: 5, ...extra,
});

const secoes = (extra: Partial<SecoesResumo> = {}): SecoesResumo => ({
  dia: '2026-10-23', ontem: k(263, 47, 23.25), mes: k(5521, 553, 1.25), anterior: k(5500, 500, 11), rotuloMes: 'Outubro',
  rotuloAnterior: '1–23/set', lucroOntem: lucro(),
  top: [{ titulo: 'Boa', lucro: 190 }],
  atencao: {
    abaixoMinimo: 4, prejuizo: 5, semCusto: 2,
    prejuizos: [
      { nome: 'Tênis Prejuízo', valor: -40, vendas: 1 }, { nome: 'B'.repeat(100), valor: -10, vendas: 2 },
      { nome: 'C', valor: -5, vendas: 1 }, { nome: 'D', valor: -1, vendas: 1 },
    ],
    abaixos: [{ nome: 'Camisa · Azul', valor: 14, vendas: 1 }],
  },
  estoque: [{ codigo: 'A', nome: 'Camisa · Azul', estoque: 0, porDia: 0.1, cobertura: 0, zerado: true, lucro30: 30 }],
  devolucoes: { estornado: 33.5, prazoProximo: 3, vencidas: 1, proximas48h: 2 },
  promocoes: { prejuizo: 2, prazo: 1 },
  frete: { pedidos: 7, titulos: ['Produto 1', 'Produto 2', 'Produto 4', 'Produto 5'] },
  secoes: { devolucoes: 'ok', frete: 'ok', pisos: 'ok', promocoes: 'ok', estoque: 'ok' },
  falhas: [],
  ...extra,
});

const consultaHoje = () => ({
  periodo: { desde: '2026-10-24T00:00:00-03:00', ate: '2026-10-25T00:00:00-03:00' }, fuso: 'America/Sao_Paulo' as const,
  apuradoEm: AGORA.toISOString(), k: { hoje: k(264, 48, 24.25), ontem: { kpis: k(143, 26, 5.5), rotulo: 'ontem até 12:00' } }, l: lucro(),
});
const consultaMes = () => ({
  periodo: { desde: '2026-10-01T00:00:00-03:00', ate: AGORA.toISOString() }, fuso: 'America/Sao_Paulo' as const,
  apuradoEm: AGORA.toISOString(),
  k: { mes: k(5641, 565, 1.25), anterior: k(5761, 577, 1.25), rotuloMes: 'Outubro', rotuloAnterior: '1–24/set' },
  l: lucro({ lucro: null, motivo: 'aliquota_nao_confirmada', markup: null }),
});

function deps(o: Partial<DepsVendas> & { org?: string } = {}): DepsVendas & { [x: string]: any } {
  const org = o.org ?? ORG;
  const agora = o.agora ?? AGORA;
  return {
    agora,
    cache: cacheVendas(org),
    reservar: vi.fn(() => reservarRecalculoVendas(org, agora)),
    lerSecoes: vi.fn(async () => secoes()),
    consultarHoje: vi.fn(async () => consultaHoje()),
    consultarMes: vi.fn(async () => consultaMes()),
    esperar: vi.fn(() => new Promise<void>((res) => setTimeout(res, 0))),
    ...o,
  };
}
const calculos = (d: ReturnType<typeof deps>) =>
  d.lerSecoes.mock.calls.length + d.consultarHoje.mock.calls.length + d.consultarMes.mock.calls.length;
const teto = (org = ORG) => Number(r.kv.get(`agt:vrc:v1:${org}:20261024`) ?? 0);

beforeEach(() => {
  r.kv.clear(); r.ttl.clear(); r.expira.clear(); r.relogio = 0;
  Object.assign(r.falha, { get: false, set: false, setnx: false, teto: false });
  vi.mocked(redis.redisGet).mockClear();
  vi.restoreAllMocks();
});

const LUCRO_ESPERADO = {
  lucro_brl: 164, motivo: null,
  cobertura: { venda_sem_custo_brl: 20, venda_sem_imposto_brl: 3, venda_custo_estimado_brl: 4, pedidos_frete_nao_lido: 2, pct_venda_com_lucro: 0.75, venda_frete_nao_lido_brl: 5 },
};
const kp = (faturamento_brl: number, pedidos: number, ticket_brl: number) => ({ faturamento_brl, pedidos, ticket_brl });
const ATENCAO_ESPERADA = [
  { secao: 'devolucao_vencida', estado: 'ok', quantidade: 1, valor_brl: null, itens: [] },
  { secao: 'devolucao_48h', estado: 'ok', quantidade: 2, valor_brl: null, itens: [] },
  { secao: 'estoque_acabando', estado: 'ok', quantidade: 1, valor_brl: null, itens: [{ nome: 'Camisa · Azul', sku: 'A' }] },
  { secao: 'venda_prejuizo', estado: 'ok', quantidade: 5, valor_brl: null, itens: [{ nome: 'Tênis Prejuízo', valor_brl: -40 }, { nome: 'B'.repeat(80), valor_brl: -10 }, { nome: 'C', valor_brl: -5 }] },
  { secao: 'promocao_prejuizo', estado: 'ok', quantidade: 2, valor_brl: null, itens: [] },
  { secao: 'promocao_prazo', estado: 'ok', quantidade: 1, valor_brl: null, itens: [] },
  { secao: 'abaixo_minimo', estado: 'ok', quantidade: 4, valor_brl: null, itens: [{ nome: 'Camisa · Azul', valor_brl: 14 }] },
  { secao: 'frete_subiu', estado: 'ok', quantidade: 7, valor_brl: null, itens: [{ nome: 'Produto 1' }, { nome: 'Produto 2' }, { nome: 'Produto 4' }] },
  { secao: 'sem_custo', estado: 'ok', quantidade: 2, valor_brl: null, itens: [] },
];
const MEU_DIA_ESPERADO = {
  estado: 'ok', periodo: { desde: '2026-10-23T00:00:00-03:00', ate: '2026-10-24T00:00:00-03:00' }, fuso: 'America/Sao_Paulo',
  apurado_em: AGORA.toISOString(), dia: '2026-10-23',
  ontem: kp(263, 47, 23.25), mes: kp(5521, 553, 1.25), anterior: kp(5500, 500, 11), rotulo_mes: 'Outubro', rotulo_anterior: '1–23/set',
  lucro_ontem: LUCRO_ESPERADO, atencao: ATENCAO_ESPERADA,
};

describe('meuDia — contrato e paridade', () => {
  it('objeto completo (allowlist): números iguais aos de lerSecoesResumo; o cache guarda o mesmo objeto', async () => {
    const d = deps();
    const resp = await meuDia(d);
    expect(resp).toStrictEqual(MEU_DIA_ESPERADO);
    expect(d.lerSecoes).toHaveBeenCalledWith('2026-10-23');
    const chave = `agt:vd:v1:${ORG}:meu_dia:2026-10-23`;
    expect(JSON.parse(r.kv.get(chave)!)).toStrictEqual(MEU_DIA_ESPERADO);
    expect(r.ttl.get(chave)).toBe(600);
    for (const proibida of ['orderId', 'packChave', 'markup', 'top', 'lucro30', 'porDia', 'estornado', 'prazoProximo']) {
      expect(r.kv.get(chave)).not.toContain(proibida);
      expect(JSON.stringify(resp)).not.toContain(proibida);
    }
  });

  it('lucro null com alíquota não confirmada, mapeado campo a campo', async () => {
    const d = deps({ lerSecoes: vi.fn(async () => secoes({ lucroOntem: lucro({ lucro: null, motivo: 'aliquota_nao_confirmada', markup: null }) })) });
    const resp = await meuDia(d) as any;
    expect(resp.lucro_ontem).toStrictEqual({ ...LUCRO_ESPERADO, lucro_brl: null, motivo: 'aliquota_nao_confirmada' });
  });

  it('cartões vazios quando nada foi detectado; sempre os 9, na ordem', async () => {
    const d = deps({
      lerSecoes: vi.fn(async () => secoes({
        atencao: { abaixoMinimo: 0, prejuizo: 0, semCusto: 0, prejuizos: [], abaixos: [] }, estoque: [],
        devolucoes: { estornado: 0, prazoProximo: 0, vencidas: 0, proximas48h: 0 }, promocoes: { prejuizo: 0, prazo: 0 },
        frete: { pedidos: 0, titulos: [] },
      })),
    });
    const resp = await meuDia(d) as any;
    expect(resp.atencao.map((c: any) => c.secao)).toEqual(ATENCAO_ESPERADA.map((c) => c.secao));
    for (const c of resp.atencao) expect(c).toStrictEqual({ secao: c.secao, estado: 'vazio', quantidade: 0, valor_brl: null, itens: [] });
  });

  it('nome com emoji é cortado em 80 caracteres sem partir o caractere', async () => {
    const nome = '😀'.repeat(100);
    const d = deps({ lerSecoes: vi.fn(async () => secoes({ atencao: { ...secoes().atencao, prejuizos: [{ nome, valor: -1, vendas: 1 }] } })) });
    const resp = await meuDia(d) as any;
    expect(resp.atencao[3].itens).toEqual([{ nome: '😀'.repeat(80), valor_brl: -1 }]);
  });

  const indisponivel = (secao: string) => ({ secao, estado: 'indisponivel', quantidade: null, valor_brl: null, itens: [] });
  it.each([
    ['devolucoes', ['devolucao_vencida', 'devolucao_48h']],
    ['estoque', ['estoque_acabando']],
    ['pisos', ['abaixo_minimo']],
    ['promocoes', ['promocao_prejuizo', 'promocao_prazo']],
    ['frete', ['frete_subiu']],
  ] as const)('seção %s indisponível: só os seus cartões; KPIs sobrevivem', async (secao, cartoes) => {
    const s = secoes();
    s.secoes = { ...s.secoes, [secao]: 'indisponivel' };
    if (secao === 'estoque') s.estoque = null;
    const resp = await meuDia(deps({ lerSecoes: vi.fn(async () => s) })) as any;
    expect(resp.ontem).toStrictEqual(kp(263, 47, 23.25));
    for (const c of resp.atencao) {
      expect(c).toStrictEqual((cartoes as readonly string[]).includes(c.secao) ? indisponivel(c.secao) : ATENCAO_ESPERADA.find((e) => e.secao === c.secao));
    }
  });

  it('módulo de promoções desligado → cartões de promoção vazios', async () => {
    const s = secoes({ promocoes: null });
    s.secoes = { ...s.secoes, promocoes: 'modulo_desligado' };
    const resp = await meuDia(deps({ lerSecoes: vi.fn(async () => s) })) as any;
    expect(resp.atencao[4]).toStrictEqual({ secao: 'promocao_prejuizo', estado: 'vazio', quantidade: 0, valor_brl: null, itens: [] });
    expect(resp.atencao[5]).toStrictEqual({ secao: 'promocao_prazo', estado: 'vazio', quantidade: 0, valor_brl: null, itens: [] });
  });

  it('VolumeAcimaDoLimite na leitura principal → volume_alto, que vai ao cache por 600 s (só o estado)', async () => {
    const d = deps({ lerSecoes: vi.fn(async () => { throw new VolumeAcimaDoLimite('6000'); }) });
    expect(await meuDia(d)).toEqual({ estado: 'volume_alto' });
    const chave = `agt:vd:v1:${ORG}:meu_dia:2026-10-23`;
    expect([...r.kv.keys()].filter((x) => x.startsWith('agt:vd:'))).toEqual([chave]);
    expect(JSON.parse(r.kv.get(chave)!)).toStrictEqual({ estado: 'volume_alto' });
    expect(r.ttl.get(chave)).toBe(600);
    const d2 = deps();
    expect(await meuDia(d2)).toEqual({ estado: 'volume_alto' });
    expect(calculos(d2)).toBe(0);
    expect(teto()).toBe(1);
  });

  it('limite_vendas e indisponivel não vão ao cache', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    r.kv.set(`agt:vrc:v1:${ORG}:20261024`, '200');
    expect(await meuDia(deps())).toEqual({ estado: 'limite_vendas' });
    r.kv.set(`agt:vrc:v1:${ORG}:20261024`, '0');
    expect(await meuDia(deps({ lerSecoes: vi.fn(async () => { throw new Error('x'); }) }))).toEqual({ estado: 'indisponivel' });
    expect([...r.kv.keys()].filter((x) => x.startsWith('agt:vd:'))).toEqual([]);
  });

  it('outra falha do cálculo → indisponivel, sem a mensagem, e a trava é liberada', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const d = deps({ lerSecoes: vi.fn(async () => { throw new Error('segredo do banco'); }) });
    expect(await meuDia(d)).toEqual({ estado: 'indisponivel' });
    expect([...r.kv.keys()].filter((x) => x.startsWith('agt:vd:'))).toEqual([]);
  });
});

describe('vendas — contrato e paridade', () => {
  it('hoje: atual, comparação com ontem até a mesma hora e lucro (objeto completo); periodo.ate = apurado_em', async () => {
    const d = deps();
    const resp = await vendas('hoje', d);
    const esperado = {
      estado: 'ok', periodo: { desde: '2026-10-24T00:00:00-03:00', ate: AGORA.toISOString() }, fuso: 'America/Sao_Paulo', apurado_em: AGORA.toISOString(), tipo: 'hoje',
      atual: kp(264, 48, 24.25), comparacao: { rotulo: 'ontem até 12:00', kpis: kp(143, 26, 5.5) }, lucro: LUCRO_ESPERADO,
    };
    expect(resp).toStrictEqual(esperado);
    expect(JSON.parse(r.kv.get(`agt:vd:v1:${ORG}:hoje:2026-10-24`)!)).toStrictEqual(esperado);
    expect(d.consultarMes).not.toHaveBeenCalled();
  });

  it('hoje: as duas janelas — atual de 00h até agora; comparação de ontem 00h até a mesma hora', async () => {
    const resp = await vendas('hoje', deps()) as any;
    expect(resp.periodo).toStrictEqual({ desde: '2026-10-24T00:00:00-03:00', ate: '2026-10-24T15:00:00.000Z' });
    expect(resp.periodo.ate).toBe(resp.apurado_em);
    // A comparação vem de consultarHoje (sem mudança, paridade com o /hoje do Telegram).
    expect(janelaOntemAteAgora(AGORA)).toStrictEqual({
      janela: { desde: '2026-10-23T00:00:00-03:00', ate: '2026-10-23T15:00:00.000Z' }, rotulo: 'ontem até 12:00',
    });
  });

  it('mes: mês corrente contra o anterior até o dia equivalente; lucro null mapeado', async () => {
    const resp = await vendas('mes', deps());
    expect(resp).toStrictEqual({
      estado: 'ok', periodo: consultaMes().periodo, fuso: 'America/Sao_Paulo', apurado_em: AGORA.toISOString(), tipo: 'mes',
      atual: kp(5641, 565, 1.25), comparacao: { rotulo: '1–24/set', kpis: kp(5761, 577, 1.25) },
      lucro: { ...LUCRO_ESPERADO, lucro_brl: null, motivo: 'aliquota_nao_confirmada' },
    });
    expect(r.kv.has(`agt:vd:v1:${ORG}:mes:2026-10-24`)).toBe(true);
  });

  it('período inválido → periodo_invalido, sem cache nem cálculo', async () => {
    const d = deps();
    expect(await vendas('ano', d)).toEqual({ estado: 'periodo_invalido' });
    expect(calculos(d)).toBe(0);
    expect(redis.redisGet).not.toHaveBeenCalled();
  });

  it('VolumeAcimaDoLimite → volume_alto', async () => {
    const d = deps({ consultarMes: vi.fn(async () => { throw new VolumeAcimaDoLimite('x'); }) });
    expect(await vendas('mes', d)).toEqual({ estado: 'volume_alto' });
  });
});

describe('cache, trava e teto', () => {
  it('acerto de cache responde sem debitar nem calcular', async () => {
    await meuDia(deps());
    const d2 = deps();
    expect(await meuDia(d2)).toStrictEqual(MEU_DIA_ESPERADO);
    expect(calculos(d2)).toBe(0);
    expect(teto()).toBe(1);
  });

  it('duas chamadas simultâneas da mesma loja: um cálculo e um débito', async () => {
    const a = deps(), b = deps();
    const [ra, rb] = await Promise.all([meuDia(a), meuDia(b)]);
    expect(ra).toStrictEqual(MEU_DIA_ESPERADO);
    expect(rb).toStrictEqual(MEU_DIA_ESPERADO);
    expect(calculos(a) + calculos(b)).toBe(1);
    expect(teto()).toBe(1);
    expect([...r.kv.keys()].some((x) => x.endsWith(':trava'))).toBe(false);
  });

  it('trava de 60 s com token; liberação e gravação só pelo dono', async () => {
    const d = deps();
    let durante: string | undefined;
    d.lerSecoes = vi.fn(async () => {
      durante = r.kv.get(`agt:vd:v1:${ORG}:meu_dia:2026-10-23:trava`);
      expect(r.ttl.get(`agt:vd:v1:${ORG}:meu_dia:2026-10-23:trava`)).toBe(60);
      r.kv.set(`agt:vd:v1:${ORG}:meu_dia:2026-10-23:trava`, 'outro-dono'); // trava expirou e outro pegou
      return secoes();
    });
    expect(await meuDia(d)).toStrictEqual(MEU_DIA_ESPERADO); // quem perdeu a posse ainda responde ao seu chamador
    expect(durante).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.kv.get(`agt:vd:v1:${ORG}:meu_dia:2026-10-23:trava`)).toBe('outro-dono');
    expect(r.kv.has(`agt:vd:v1:${ORG}:meu_dia:2026-10-23`)).toBe(false); // ...mas não publica no cache
  });

  it('cálculo do vencedor passa de 60 s: o perdedor pega a trava e calcula; o vencedor antigo não sobrescreve', async () => {
    const chave = `agt:vd:v1:${ORG}:meu_dia:2026-10-23`;
    let entrou!: () => void, soltar!: () => void;
    const dentro = new Promise<void>((res) => { entrou = res; });
    const portao = new Promise<void>((res) => { soltar = res; });
    const a = deps({ lerSecoes: vi.fn(async () => { entrou(); await portao; return secoes({ ontem: k(1, 1, 1) }); }) });
    const pa = meuDia(a);
    await dentro;
    r.relogio = 55_000; // o cálculo de A já dura 55 s
    const b = deps({ esperar: vi.fn(async (ms: number) => { r.relogio += ms; }) });
    expect(await meuDia(b)).toStrictEqual(MEU_DIA_ESPERADO);
    expect(b.esperar).toHaveBeenCalledTimes(10); // a trava de A só venceu aos 60 s
    expect(calculos(b)).toBe(1);
    soltar();
    expect(((await pa) as any).ontem).toStrictEqual(kp(1, 1, 1));
    expect(JSON.parse(r.kv.get(chave)!)).toStrictEqual(MEU_DIA_ESPERADO);
    expect(teto()).toBe(2);
  });

  it('volume_alto do vencedor é compartilhado com quem espera (sem calcular nem debitar)', async () => {
    let entrou!: () => void, soltar!: () => void;
    const dentro = new Promise<void>((res) => { entrou = res; });
    const portao = new Promise<void>((res) => { soltar = res; });
    const a = deps({ lerSecoes: vi.fn(async () => { entrou(); await portao; throw new VolumeAcimaDoLimite('6000'); }) });
    const pa = meuDia(a);
    await dentro;
    const b = deps({ esperar: vi.fn(async () => { soltar(); await pa; }) });
    expect(await meuDia(b)).toEqual({ estado: 'volume_alto' });
    expect(await pa).toEqual({ estado: 'volume_alto' });
    expect(calculos(b)).toBe(0);
    expect(teto()).toBe(1);
  });

  it('perdeu a trava e o cache não chega em 15 s → indisponivel, sem calcular nem debitar', async () => {
    r.kv.set(`agt:vd:v1:${ORG}:meu_dia:2026-10-23:trava`, 'outro');
    const d = deps({ esperar: vi.fn(async () => {}) });
    expect(await meuDia(d)).toEqual({ estado: 'indisponivel' });
    expect(d.esperar).toHaveBeenCalledTimes(30);
    expect(d.esperar).toHaveBeenCalledWith(500);
    expect(calculos(d)).toBe(0);
    expect(teto()).toBe(0);
  });

  it('trava liberada sem cache (vencedor caiu em limite/volume): o perdedor pega a trava e calcula', async () => {
    const trava = `agt:vd:v1:${ORG}:meu_dia:2026-10-23:trava`;
    r.kv.set(trava, 'outro');
    let n = 0;
    const d = deps({ esperar: vi.fn(async () => { if (++n === 3) r.kv.delete(trava); }) });
    expect(await meuDia(d)).toStrictEqual(MEU_DIA_ESPERADO);
    expect(d.esperar).toHaveBeenCalledTimes(3);
    expect(calculos(d)).toBe(1);
    expect(teto()).toBe(1);
    expect(r.kv.has(trava)).toBe(false);
  });

  it('cartões de promoção indisponíveis quando a leitura do módulo falhou', async () => {
    const s = secoes({ promocoes: null });
    s.secoes = { ...s.secoes, promocoes: 'indisponivel' };
    const resp = await meuDia(deps({ lerSecoes: vi.fn(async () => s) })) as any;
    expect(resp.atencao.filter((c: any) => c.estado === 'indisponivel').map((c: any) => c.secao)).toEqual(['promocao_prejuizo', 'promocao_prazo']);
  });

  it('duas lojas não compartilham cache', async () => {
    await meuDia(deps());
    const b = deps({ org: 'org-b' });
    await meuDia(b);
    expect(calculos(b)).toBe(1);
    expect(r.kv.has('agt:vd:v1:org-b:meu_dia:2026-10-23')).toBe(true);
    expect(teto('org-b')).toBe(1);
  });

  it('teto soma as duas ferramentas e duas conexões da loja: 200ª passa, 201ª recusada', async () => {
    r.kv.set(`agt:vrc:v1:${ORG}:20261024`, '198');
    const conexao1 = deps(), conexao2 = deps();
    expect(await meuDia(conexao1)).toMatchObject({ estado: 'ok' });
    expect(await vendas('hoje', conexao2)).toMatchObject({ estado: 'ok' });
    const d = deps();
    expect(await vendas('mes', d)).toEqual({ estado: 'limite_vendas' });
    expect(calculos(d)).toBe(0);
    expect(teto()).toBe(200);
  });

  it.each([['get'], ['setnx'], ['teto']] as const)('falha do Redis em %s → indisponivel e zero consultas financeiras', async (onde) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    r.falha[onde] = true;
    const d = deps();
    expect(await meuDia(d)).toEqual({ estado: 'indisponivel' });
    expect(calculos(d)).toBe(0);
  });

  it('gravação do cache falha → a resposta sai mesmo assim (log com código fixo)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    r.falha.set = true;
    expect(await meuDia(deps())).toStrictEqual(MEU_DIA_ESPERADO);
    expect(warn).toHaveBeenCalledWith('[agentes] vendas: cache_gravacao_falhou');
    expect(teto()).toBe(1);
  });

  it('virada do dia: as chaves meu_dia e mes mudam à meia-noite de São Paulo', async () => {
    const antes = new Date('2026-10-24T02:59:00Z'); // 23:59 BRT de 23/10
    const depois = new Date('2026-10-24T03:01:00Z'); // 00:01 BRT de 24/10
    await vendas('mes', deps({ agora: antes }));
    await vendas('mes', deps({ agora: depois }));
    await meuDia(deps({ agora: antes }));
    await meuDia(deps({ agora: depois }));
    const chaves = [...r.kv.keys()].filter((x) => x.startsWith('agt:vd:')).sort();
    expect(chaves).toEqual([
      `agt:vd:v1:${ORG}:mes:2026-10-23`, `agt:vd:v1:${ORG}:mes:2026-10-24`,
      `agt:vd:v1:${ORG}:meu_dia:2026-10-22`, `agt:vd:v1:${ORG}:meu_dia:2026-10-23`,
    ]);
    expect(diaDeOntem(antes)).toBe('2026-10-22');
    expect(diaDeOntem(depois)).toBe('2026-10-23');
  });
});

describe('MCP: ferramentas de vendas e autorização', () => {
  const rpc = (method: string, params?: unknown) => ({ jsonrpc: '2.0', id: 1, method, params });
  const chamar = (name: string, args?: unknown) => rpc('tools/call', { name, arguments: args });
  const texto = (res: { corpo: unknown }) => {
    const x = (res.corpo as { result: { content: { text: string }[]; isError: boolean } }).result;
    return { isError: x.isError, json: JSON.parse(x.content[0].text) };
  };
  const nomes = async (p: Permissao[], f: Ferramentas) =>
    ((await tratarMcp(rpc('tools/list'), f, vi.fn(), p)).corpo as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);

  function ferramentas(d: ReturnType<typeof deps>) {
    const ml = { loja: vi.fn(), margem: vi.fn(), catalogo: vi.fn(), simular: vi.fn(), comparar: vi.fn() };
    const f: Ferramentas = { ...ml, meuDia: () => meuDia(d), vendas: (p) => vendas(p, d), diaOntem: () => diaDeOntem(d.agora) };
    return { f, ml };
  }
  const tocouAlgo = (d: ReturnType<typeof deps>) => calculos(d) + vi.mocked(redis.redisGet).mock.calls.length;

  it('descrições e esquema das duas ferramentas', async () => {
    const { f } = ferramentas(deps());
    const r1 = await tratarMcp(rpc('tools/list'), f, vi.fn(), ['vendas']);
    const tools = (r1.corpo as { result: { tools: { name: string; description: string; inputSchema: any }[] } }).result.tools;
    expect(tools.map((t) => t.name)).toEqual(['publiai_loja', 'publiai_meu_dia', 'publiai_vendas']);
    expect(tools[1].description.startsWith('Já traz o que merece atenção: não chame outras ferramentas antes. Resumo do dia anterior (vendas, lucro e o que merece atenção), por seções. Requer permissão de vendas.')).toBe(true);
    expect(tools[2].description.startsWith('Faturamento, pedidos, ticket e lucro de hoje até agora ou do mês corrente, com a comparação. Requer permissão de vendas.')).toBe(true);
    expect(tools[2].inputSchema).toEqual({ type: 'object', properties: { periodo: { type: 'string', enum: ['hoje', 'mes'] } }, required: ['periodo'] });
  });

  it('chave margens+catalogo chamando direto as duas → sem_permissao, isError, auditada, zero cache/cálculo/ML', async () => {
    const d = deps();
    const { f, ml } = ferramentas(d);
    const auditar = vi.fn(async () => {});
    for (const [nome, args] of [['publiai_meu_dia', {}], ['publiai_vendas', { periodo: 'hoje' }]] as const) {
      expect(texto(await tratarMcp(chamar(nome, args), f, auditar, ['margens', 'catalogo']))).toEqual({ isError: true, json: { estado: 'sem_permissao' } });
    }
    expect(auditar.mock.calls).toEqual([['publiai_meu_dia', null, 'sem_permissao'], ['publiai_vendas', null, 'sem_permissao']]);
    expect(tocouAlgo(d)).toBe(0);
    for (const fn of Object.values(ml)) expect(fn).not.toHaveBeenCalled();
    expect(await nomes(['margens', 'catalogo'], f)).not.toContain('publiai_meu_dia');
  });

  it('criador rebaixado/inativo/de outra loja com o cache aquecido: some da lista e recusa antes do cache', async () => {
    await meuDia(deps()); // cache aquecido
    vi.mocked(redis.redisGet).mockClear();
    const d = deps();
    const { f, ml } = ferramentas(d);
    const permissoes = await permissoesEfetivas(['vendas'], async () => false);
    expect(permissoes).toEqual([]);
    expect(await nomes(permissoes, f)).toEqual(['publiai_loja']);
    const auditar = vi.fn(async () => {});
    expect(texto(await tratarMcp(chamar('publiai_meu_dia', {}), f, auditar, permissoes))).toEqual({ isError: true, json: { estado: 'sem_permissao' } });
    expect(auditar).toHaveBeenCalledWith('publiai_meu_dia', null, 'sem_permissao');
    expect(tocouAlgo(d)).toBe(0);
    for (const fn of Object.values(ml)) expect(fn).not.toHaveBeenCalled();
  });

  it('permissoesEfetivas: sem vendas não verifica; criador ok mantém; verificação que lança tira vendas com log fixo', async () => {
    const nunca = vi.fn(async () => true);
    expect(await permissoesEfetivas(['margens'], nunca)).toEqual(['margens']);
    expect(nunca).not.toHaveBeenCalled();
    expect(await permissoesEfetivas(['margens', 'vendas'], async () => true)).toEqual(['margens', 'vendas']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await permissoesEfetivas(['catalogo', 'vendas'], async () => { throw new Error('banco: segredo'); })).toEqual(['catalogo']);
    expect(warn).toHaveBeenCalledWith('[agentes] criador: verificacao_falhou');
  });

  it('chave com vendas e criador ativo: meu dia auditado como ontem:<dia>, vendas como o período', async () => {
    const d = deps();
    const { f, ml } = ferramentas(d);
    const auditar = vi.fn(async () => {});
    const r1 = texto(await tratarMcp(chamar('publiai_meu_dia', {}), f, auditar, ['vendas']));
    expect(r1).toEqual({ isError: false, json: MEU_DIA_ESPERADO });
    const r2 = texto(await tratarMcp(chamar('publiai_vendas', { periodo: 'mes' }), f, auditar, ['vendas']));
    expect(r2.json.tipo).toBe('mes');
    const r3 = texto(await tratarMcp(chamar('publiai_vendas', { periodo: 'ano' }), f, auditar, ['vendas']));
    expect(r3).toEqual({ isError: false, json: { estado: 'periodo_invalido' } });
    const r4 = texto(await tratarMcp(chamar('publiai_vendas', {}), f, auditar, ['vendas']));
    expect(r4).toEqual({ isError: true, json: { erro: 'argumento_invalido' } });
    expect(auditar.mock.calls).toEqual([
      ['publiai_meu_dia', 'ontem:2026-10-23', 'ok'], ['publiai_vendas', 'mes', 'ok'],
      ['publiai_vendas', null, 'periodo_invalido'], ['publiai_vendas', null, 'erro'],
    ]);
    for (const fn of Object.values(ml)) expect(fn).not.toHaveBeenCalled();
  });

  it('indisponivel do serviço sai com isError', async () => {
    r.falha.get = true;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { f } = ferramentas(deps());
    expect(texto(await tratarMcp(chamar('publiai_meu_dia', {}), f, vi.fn(async () => {}), ['vendas']))).toEqual({ isError: true, json: { estado: 'indisponivel' } });
  });
});
