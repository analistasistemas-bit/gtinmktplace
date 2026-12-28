import { describe, expect, it } from 'vitest';
import { devolucoesConcluidasNoPeriodo, type Devolucao } from '@/lib/devolucoes';
import {
  foiPostado, fretePerdidoPorVenda, grupoDe, linhasDaJanela, montarLinhas, ranking, resumir, serieDevolucoes, situacaoDe, taxaDevolucao,
} from '@/lib/analise-devolucoes';
import {
  casaLinhaDev, chaveConfigDev, contagensDev, escreverEstadoDev, lerEstadoDev, normalizarConfigDev,
} from '@/lib/analise-devolucoes-url';
import type { Venda } from '@/lib/faturamento';
import type { ItemPedido } from '@/lib/pedidos-faturamento';

const dev = (o: Partial<Devolucao>): Devolucao => ({
  id: String(o.claim_id ?? 1), claim_id: 1, order_id: 10, enriquecido_em: '2026-11-11T12:00:00Z', stage: 'claim', status: 'closed', type: 'returns', reason_texto: 'Defeito',
  valor_em_jogo: null, return_status: 'delivered', return_status_money: 'refunded', acoes_pendentes: null, return_id: 5,
  aberto_em: '2026-11-01T12:00:00Z', fechado_em: '2026-11-10T12:00:00Z', valor_estornado: 100, ...o,
});
const venda = (o: Partial<Venda>) => ({ id: String(o.order_id ?? 10), itens: [], order_id: 10, shipping_status: 'delivered', status: 'refunded', total_amount: 100, cupom_vendedor: 0, estorno: 100, date_closed: '2026-11-02T12:00:00Z', ...o }) as Venda;
const item = (o: Partial<ItemPedido> = {}) => ({ codigo: 'A1', titulo: 'Tapete', cor: 'Azul', quantity: 2, custo: 30, imagem_path: null, ...o }) as ItemPedido;
const montar = (ds: Devolucao[], v: Venda[] = [venda({})], its: ItemPedido[] = [item()]) =>
  montarLinhas(ds, new Map(v.map((x) => [x.order_id, x])), new Map(v.map((x) => [x.order_id, its])));
const NOV = { desde: '2026-11-01T03:00:00Z', ate: '2026-12-01T02:59:59Z' };

describe('grupos', () => {
  it('separa devolução, mediação com devolução e reembolso sem devolução; o resto fica fora', () => {
    expect(grupoDe(dev({}))).toBe('devolucao');
    expect(grupoDe(dev({ return_status_money: 'retained' }))).toBeNull();
    expect(grupoDe(dev({ type: 'mediations' }))).toBe('mediacao');
    expect(grupoDe(dev({ type: 'mediations', return_status_money: 'retained', return_status: 'shipped' }))).toBe('mediacao');
    expect(grupoDe(dev({ type: 'mediations', return_status_money: 'retained', return_status: 'cancelled' }))).toBe('sem_devolucao');
    expect(grupoDe(dev({ type: 'mediations', return_status_money: 'retained', valor_estornado: 0 }))).toBeNull();
    expect(grupoDe(dev({ type: 'mediations', return_id: null, return_status_money: null }))).toBe('sem_devolucao');
    expect(grupoDe(dev({ type: 'mediations', return_id: null, valor_estornado: null }))).toBeNull();
    expect(grupoDe(dev({ type: 'cancel_purchase' }))).toBeNull();
  });

  it('o grupo Devolução bate com o card do Dashboard no mesmo período', () => {
    const ds = [
      dev({ claim_id: 1, order_id: 10 }), dev({ claim_id: 2, order_id: 11, valor_estornado: 40 }),
      dev({ claim_id: 3, order_id: 12, type: 'mediations' }), dev({ claim_id: 4, order_id: 13, fechado_em: '2026-12-05T12:00:00Z' }),
    ];
    const r = resumir(linhasDaJanela(montar(ds), NOV).filter((l) => l.grupo === 'devolucao'));
    expect({ qtd: r.pedidos, valor: r.valor }).toEqual(devolucoesConcluidasNoPeriodo(ds, NOV.desde, NOV.ate));
  });

  it('dois claims no mesmo pedido somam o estorno uma vez, no grupo de maior prioridade em qualquer ordem', () => {
    const a = dev({ claim_id: 1 });
    const b = dev({ claim_id: 2, type: 'mediations', return_id: null, fechado_em: '2026-11-20T12:00:00Z' });
    for (const ds of [[a, b], [b, a]]) {
      const ls = montar(ds);
      expect(ls).toHaveLength(1);
      expect(ls[0]).toMatchObject({ grupo: 'devolucao', claimId: 1, valor: 100 });
    }
  });
});

it('claim sem pedido entra na contagem (como no Dashboard), sem valor inventado', () => {
  const ls = montar([dev({ order_id: null, valor_estornado: null }), dev({ claim_id: 2 })]);
  expect(ls).toHaveLength(2);
  expect(ls.find((l) => l.orderId == null)).toMatchObject({ valor: null, codigo: null, custoNaoRecuperado: 0 });
  expect(resumir(ls)).toMatchObject({ pedidos: 2, valor: 100 });
});

describe('retorno e custo não recuperado', () => {
  const chegou = { recebida_em: '2026-11-08T12:00:00Z', retorno_destino: 'vendedor' as const };
  it('situação do retorno; antes do rastreio (01/10) é não informado, não "a caminho"', () => {
    expect(situacaoDe(dev(chegou))).toBe('chegou');
    expect(situacaoDe(dev({ ...chegou, retorno_destino: 'outro' }))).toBe('outro_destino');
    expect(situacaoDe(dev({ type: 'mediations', return_id: null }))).toBe('sem_retorno');
    expect(situacaoDe(dev({ return_id: null }))).toBe('nao_informado');
    expect(situacaoDe(dev({ retorno_checado_em: '2026-11-09T00:00:00Z' }))).toBe('nao_voltou');
    expect(situacaoDe(dev({}))).toBe('a_caminho');
    expect(situacaoDe(dev({ return_status: 'expired' }))).toBe('nao_voltou');
    expect(situacaoDe(dev({ return_status: 'label_generated' }))).toBe('nao_informado');
    expect(situacaoDe(dev({ return_status: 'not_delivered' }))).toBe('nao_voltou');
    expect(situacaoDe(dev({ return_status: 'status_novo_do_ml' }))).toBe('nao_informado');
    expect(situacaoDe(dev({ aberto_em: '2026-09-01T00:00:00Z' }))).toBe('nao_informado');
  });

  it('conta o custo só em reembolso integral sem retorno; desconhecido é null', () => {
    const custo = (d: Partial<Devolucao>, v: Partial<Venda> = {}, its = [item()]) => montar([dev(d)], [venda(v)], its)[0].custoNaoRecuperado;
    expect(custo(chegou)).toBe(0);
    expect(custo({})).toBe(0);
    expect(custo({ type: 'mediations', return_id: null })).toBe(30);
    expect(custo({ type: 'mediations', return_id: null }, { estorno: 20 })).toBe(0);
    expect(custo({ type: 'mediations', return_id: null }, { estorno: 90, cupom_vendedor: 10 })).toBe(30);
    expect(custo({ type: 'mediations', return_id: null }, { status: 'cancelled', estorno: null })).toBe(30);
    expect(custo({ type: 'mediations', return_id: null }, { status: 'partially_refunded' })).toBe(0);
    expect(custo({ type: 'mediations', return_id: null }, { status: 'cancelled', shipping_status: 'cancelled' })).toBeNull();
    expect(custo({ return_status: 'not_delivered' }, { status: 'cancelled' })).toBe(30);
    expect(custo({ return_id: null }, { status: 'partially_refunded' })).toBe(0);
    expect(custo({ type: 'mediations', return_id: null, enriquecido_em: null }, { status: 'cancelled' })).toBeNull();
    expect(custo({ type: 'mediations', return_id: null }, { estorno: null })).toBeNull();
    expect(custo({ type: 'mediations', return_id: null }, {}, [item({ custo: null })])).toBeNull();
    expect(custo({ type: 'mediations', return_id: null }, {}, [])).toBeNull();
    expect(custo({ aberto_em: '2026-09-01T00:00:00Z' })).toBeNull();
    expect(montarLinhas([dev({ type: 'mediations', return_id: null })], new Map(), new Map())[0].custoNaoRecuperado).toBeNull();
  });
});

const chegouEm = { recebida_em: '2026-11-08T12:00:00Z', retorno_destino: 'vendedor' as const };
describe('frete perdido (fatura do ML, ADR-0231)', () => {
  const fat = (o = {}) => ({ cobrado: 20, cancelado: 0, devolucao: 12, com_venda: false, ...o });
  const v = (id: string, o: Partial<Venda>) => venda({ id, order_id: Number(id), status: 'cancelled', shipping_id: 1, frete_vendedor: 20, itens: [], ...o });
  const SEM = new Map<number, boolean | null>();
  it('envio todo devolvido: ida efetiva mais tarifa, dividida uma vez entre os pedidos', () => {
    const m = fretePerdidoPorVenda([v('1', { frete_fatura: fat() }), v('2', { frete_fatura: fat() })], SEM);
    expect((m.get('1') ?? 0) + (m.get('2') ?? 0)).toBe(32);
    expect(fretePerdidoPorVenda([v('1', { frete_fatura: fat({ cancelado: 20 }) })], SEM).get('1')).toBe(12);
  });
  it('envio que ainda tem venda: só a tarifa; cancelado sem cobrança: zero; fatura não lida: null', () => {
    expect(fretePerdidoPorVenda([v('1', { frete_fatura: fat({ com_venda: true }) })], new Map([[1, true]])).get('1')).toBe(12);
    expect(fretePerdidoPorVenda([v('1', { status: 'partially_refunded', frete_fatura: fat({ com_venda: true, devolucao: 0 }) })], SEM).get('1')).toBe(0);
    expect(fretePerdidoPorVenda([v('1', { frete_fatura: fat({ cobrado: 0, devolucao: 0 }) })], SEM).get('1')).toBe(0);
    expect(fretePerdidoPorVenda([v('1', { frete_fatura: null })], SEM).get('1')).toBeNull();
  });
  it('envio com venda: a tarifa vai só para quem devolveu, não para o reembolso sem retorno', () => {
    const f = { frete_fatura: fat({ com_venda: true }) };
    const m = fretePerdidoPorVenda([v('1', f), v('2', { ...f, status: 'partially_refunded' })], new Map([[1, true], [2, false]]));
    expect([m.get('1'), m.get('2')]).toEqual([12, 0]);
  });
  it('estornos do mesmo envio em meses diferentes: cada mês leva a sua parte, em qualquer ordem de leitura', () => {
    const ds = [dev({}), dev({ claim_id: 2, order_id: 11, fechado_em: '2026-07-10T12:00:00Z' })];
    const vs = [v('10', { frete_fatura: fat({ devolucao: 12.01 }) }), v('11', { frete_fatura: fat({ devolucao: 12.01 }) })];
    const nov = (xs: Venda[]) => resumir(linhasDaJanela(montar(ds, xs), NOV)).frete;
    expect(nov(vs)).toBe(16.01);
    expect(nov([...vs].reverse())).toBe(16.01);
    expect(resumir(montar(ds, vs)).frete).toBe(32.01);
  });
  it('dado que falta vira null, nunca zero nem palpite', () => {
    // sem a base do frete de ida; tarifa sem dono conhecido; devolução ainda sem return_id
    expect(fretePerdidoPorVenda([v('1', { frete_vendedor: null, frete_fatura: fat({ cobrado: 30, cancelado: 15, devolucao: 0 }) })], SEM).get('1')).toBeNull();
    expect(fretePerdidoPorVenda([v('1', { frete_fatura: fat({ com_venda: true }) })], SEM).get('1')).toBeNull();
    expect(montar([dev({ return_id: null })], [venda({ status: 'cancelled' })])[0].custoNaoRecuperado).toBeNull();
  });
  it('postagem do retorno: só o que o ML confirma', () => {
    expect(foiPostado(dev({ return_status: 'delivered' }))).toBe(true);
    expect(foiPostado(dev({ return_status: 'label_generated' }))).toBe(false);
    expect(foiPostado(dev({ return_id: null, return_status: 'closed' }))).toBeNull();
    expect(foiPostado(dev({ type: 'mediations', return_id: null }))).toBe(false);
    expect(foiPostado(dev({ type: 'mediations', return_id: null, enriquecido_em: null }))).toBeNull();
    const m = fretePerdidoPorVenda([v('1', { frete_fatura: fat({ com_venda: true }) }), v('2', { frete_fatura: fat({ com_venda: true }) })], new Map([[1, true], [2, null]]));
    expect([m.get('1'), m.get('2')]).toEqual([null, null]);
  });
  it('irmão sem data divide o frete mesmo sem aparecer; claim fora da análise não atrai tarifa', () => {
    const f = { frete_fatura: fat() };
    const ls = montar([dev({}), dev({ claim_id: 2, order_id: 11, fechado_em: null, aberto_em: null })], [v('10', f), v('11', f)]);
    expect(ls.map((l) => l.fretePerdido)).toEqual([16]);
    const g = { frete_fatura: fat({ com_venda: true }) };
    const m = montar([dev({}), dev({ claim_id: 2, order_id: 11, type: 'mediations', return_id: null }),
      dev({ claim_id: 3, order_id: 11, return_status_money: 'retained' })], [v('10', g), v('11', { ...g, status: 'partially_refunded' })]);
    expect(Object.fromEntries(m.map((l) => [l.orderId, l.fretePerdido]))).toEqual({ 10: 12, 11: 0 });
  });
  it('nenhuma fatura lida: frete null, não zero; sem devolução: zero', () => {
    expect(resumir(montar([dev(chegouEm)]))).toMatchObject({ custo: 0, frete: null, perda: 0, incompletos: 1 });
    expect(resumir([])).toMatchObject({ custo: 0, frete: 0, perda: 0, incompletos: 0 });
  });
  it('a perda soma produto e frete e conta o que falta', () => {
    const ls = montar([dev({ return_id: null, type: 'mediations' }), dev({ claim_id: 2, order_id: 11 })],
      [venda({ id: 'a', status: 'cancelled', frete_vendedor: 20, frete_fatura: fat(), itens: [] }), venda({ id: 'b', order_id: 11, status: 'cancelled', itens: [] })]);
    expect(resumir(ls)).toMatchObject({ custo: 30, frete: 32, perda: 62, incompletos: 1 });
  });
});

describe('agregações', () => {
  it('taxa por coorte: vendidos no período; cancelado fora da base; reembolso sem devolução não conta', () => {
    const vendas = [
      venda({ order_id: 10, status: 'cancelled' }), venda({ order_id: 11, status: 'paid' }), venda({ order_id: 12, status: 'cancelled' }),
      venda({ order_id: 13, status: 'paid' }), venda({ order_id: 14, status: 'paid', date_closed: '2026-10-01T12:00:00Z' }),
    ];
    const ls = montar([dev({}), dev({ claim_id: 2, order_id: 13, type: 'mediations', return_id: null })], vendas);
    expect(taxaDevolucao(vendas, ls, NOV)).toEqual({ taxa: 1 / 3, devolvidos: 1, base: 3 });
    expect(taxaDevolucao([], ls, NOV).taxa).toBeNull();
  });

  it('série soma o mesmo total das linhas e ranking ordena por pedidos', () => {
    const ds = [dev({}), dev({ claim_id: 2, order_id: 11, valor_estornado: 40, fechado_em: '2026-11-25T12:00:00Z', reason_texto: null })];
    const ls = linhasDaJanela(montar(ds, [venda({}), venda({ order_id: 11 })]), NOV);
    const serie = serieDevolucoes(ls, NOV, 'semana', new Date('2027-01-01'));
    expect(serie.reduce((s, p) => s + p.total, 0)).toBe(140);
    expect(serie.filter((p) => p.pedidos).length).toBe(2);
    expect(ranking(ls, (l) => l.codigo)).toMatchObject([{ chave: 'A1', pedidos: 2, valor: 140 }]);
    expect(ranking(ls, (l) => l.motivo).map((r) => r.chave)).toEqual(['Defeito', 'Não informado']);
  });
});

describe('URL', () => {
  it('ida e volta sem tocar nos parâmetros das outras abas; valor inválido some', () => {
    const sp = new URLSearchParams('aba=analise-devolucoes&periodo=mes_atual&origem=nacional&dgrupo=mediacao&dgrupo=xx&dnao=grupo&dview=v1');
    const e = lerEstadoDev(sp);
    expect(e.filtros.grupo).toEqual({ valores: ['mediacao'], negar: true });
    const volta = escreverEstadoDev(sp, { filtros: {} });
    expect(volta.toString()).toBe('aba=analise-devolucoes&periodo=mes_atual&origem=nacional&dview=v1');
  });

  it('filtro, busca e contagens usam o mesmo predicado; view tolera lixo', () => {
    const ls = montar([dev({}), dev({ claim_id: 2, order_id: 11, type: 'mediations' })], [venda({}), venda({ order_id: 11 })]);
    const e = { filtros: { grupo: { valores: ['mediacao'] } } };
    expect(ls.filter((l) => casaLinhaDev(l, e, '')).map((l) => l.orderId)).toEqual([11]);
    expect(ls.filter((l) => casaLinhaDev(l, { filtros: {} }, 'tapete azul'))).toHaveLength(2);
    expect(ls.filter((l) => casaLinhaDev(l, { filtros: {} }, 'cortina'))).toHaveLength(0);
    expect([...contagensDev(ls, e, '').grupo]).toEqual(expect.arrayContaining([['devolucao', 1], ['mediacao', 1]]));
    expect(chaveConfigDev(normalizarConfigDev('x'))).toBe(chaveConfigDev(normalizarConfigDev(null)));
  });
});
