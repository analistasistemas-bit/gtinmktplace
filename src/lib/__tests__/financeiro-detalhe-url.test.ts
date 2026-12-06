import { describe, expect, it } from 'vitest';
import { agruparPorPedido, type Pedido } from '@/lib/pedidos-faturamento';
import type { Venda } from '@/lib/faturamento';
import {
  CONFIG_PADRAO_FIN, PARAMS_DE_ESTADO_FIN, chaveConfigFin, chaveConfirmacaoFin, chaveFiltroFin, configDoEstadoFin, escreverEstadoFin,
  lerEstadoFin, normalizarConfigFin, recorteFinanceiro, statusDoPedido,
} from '@/lib/financeiro-detalhe-url';
import { REGISTRO_FIN } from '@/lib/financeiro-detalhe-colunas';

const AGORA = Date.parse('2026-12-06T15:00:00Z');
const venda = (over: Partial<Venda>): Venda => ({
  id: 'x', order_id: 1, pack_id: null, status: 'paid', status_detail: null,
  date_closed: '2026-12-01T12:00:00Z', date_created: '2026-12-01T12:00:00Z',
  comprador_id: null, comprador_nick: null, comprador_nome: null, total_amount: 100, paid_amount: null,
  sale_fee_total: 0, frete_vendedor: null, liquido: 80, estorno: null, money_release_date: null,
  sacado_em: null, sacado_por: null,
  currency: 'BRL', shipping_id: null, shipping_status: 'delivered', shipping_substatus: null,
  shipping_logistic: null, tracking_number: null, is_publiai: false, tem_devolucao: false,
  uf: null, cidade: null, itens: [], atualizado_em: '2026-12-01T12:00:00Z', ...over,
});

// 1 liberado · 2 a liberar · 3 sacado · 4 sem data · 5 cancelado · 6 devolvido (comprador "Bia")
const VENDAS: Venda[] = [
  venda({ id: 'v1', order_id: 1, money_release_date: '2026-12-02T00:00:00Z', comprador_nome: 'Ana' }),
  venda({ id: 'v2', order_id: 2, money_release_date: '2026-12-20T00:00:00Z', comprador_nome: 'Ana' }),
  venda({ id: 'v3', order_id: 3, money_release_date: '2026-12-02T00:00:00Z', sacado_em: '2026-12-03T00:00:00Z' }),
  venda({ id: 'v4', order_id: 4 }),
  venda({ id: 'v5', order_id: 5, status: 'cancelled' }),
  venda({ id: 'v6', order_id: 6, status: 'cancelled', tem_devolucao: true, comprador_nome: 'Bia' }),
];
const PEDIDOS: Pedido[] = agruparPorPedido(VENDAS);
const DEVOL = new Set<number>([6]); // devolução real (type=returns) do pedido 6, como `useDevolucoes` entrega
const chaves = (ps: Pedido[]) => ps.map((p) => p.chave).sort();
const recorte = (q: string, busca = '') => recorteFinanceiro(PEDIDOS, lerEstadoFin(new URLSearchParams(q)), busca, AGORA, DEVOL);

describe('financeiro-detalhe-url (ADR-0219 F3)', () => {
  it('status do pedido: régua de liberação para faturável; cancelado/devolvido para o resto', () => {
    const st = Object.fromEntries(PEDIDOS.map((p) => [p.chave, statusDoPedido(p, AGORA, DEVOL)]));
    expect(st).toEqual({ 1: 'liberado', 2: 'aliberar', 3: 'sacado', 4: 'sem_data', 5: 'cancelado', 6: 'devolvido' });
  });

  it('lê e escreve `lib` + `nao=lib`; inválido some; período, busca e view ficam', () => {
    const sp = new URLSearchParams('dias=30&q=ana&view=abc&lib=liberado&lib=xyz&lib=sacado&nao=lib');
    const e = lerEstadoFin(sp);
    expect(e.filtros.lib).toEqual({ valores: ['liberado', 'sacado'], negar: true });
    const escrito = escreverEstadoFin(sp, { filtros: { lib: { valores: ['aliberar'] } } });
    expect(escrito.toString()).toBe('dias=30&q=ana&view=abc&lib=aliberar');
    expect(escreverEstadoFin(sp, { filtros: {} }).toString()).toBe('dias=30&q=ana&view=abc');
    expect(PARAMS_DE_ESTADO_FIN).toEqual(['lib', 'nao', 'view']);
  });

  it('faceta inativa = só faturáveis (o "Todos" de antes); "é" escolhe status, inclusive cancelado/devolvido', () => {
    expect(chaves(recorte('').pedidos)).toEqual(['1', '2', '3', '4']);
    expect(chaves(recorte('lib=liberado&lib=aliberar').pedidos)).toEqual(['1', '2']);
    expect(chaves(recorte('lib=cancelado').pedidos)).toEqual(['5']);
    expect(chaves(recorte('lib=devolvido&lib=sacado').pedidos)).toEqual(['3', '6']);
  });

  it('"não é" fica entre os faturáveis: cancelado/devolvido só entram por "é"', () => {
    expect(chaves(recorte('lib=sacado&nao=lib').pedidos)).toEqual(['1', '2', '4']);
    expect(chaves(recorte('lib=cancelado&nao=lib').pedidos)).toEqual(['1', '2', '3', '4']);
  });

  it('contagem por status sobre o recorte da busca (todos os status, faturáveis ou não)', () => {
    expect(Object.fromEntries(recorte('lib=liberado').contagens)).toEqual({
      liberado: 1, aliberar: 1, sacado: 1, sem_data: 1, cancelado: 1, devolvido: 1,
    });
    const comBusca = recorte('', 'ana');
    expect(chaves(comBusca.pedidos)).toEqual(['1', '2']);
    expect(Object.fromEntries(comBusca.contagens)).toEqual({ liberado: 1, aliberar: 1 });
  });

  it('chave do filtro: lib (conjunto), nao e q — sem período nem view', () => {
    const a = chaveFiltroFin(new URLSearchParams('dias=30&lib=sacado&lib=liberado&q=ana&view=1'));
    const b = chaveFiltroFin(new URLSearchParams('dias=7&lib=liberado&lib=sacado&q=ana'));
    expect(a).toBe(b);
    expect(chaveFiltroFin(new URLSearchParams('lib=liberado'))).not.toBe(chaveFiltroFin(new URLSearchParams('lib=liberado&nao=lib')));
    expect(chaveFiltroFin(new URLSearchParams('q=ana'))).not.toBe(chaveFiltroFin(new URLSearchParams('q=bia')));
  });

  it('identidade da confirmação: período normalizado + filtro + view', () => {
    const c = (q: string) => chaveConfirmacaoFin(new URLSearchParams(q));
    expect(c('')).toBe(c('dias=30'));
    expect(c('dias=30')).not.toBe(c('dias=7'));
    expect(c('lib=liberado&view=a')).not.toBe(c('lib=liberado&view=b'));
    expect(c('lib=liberado&lib=sacado&q=x')).toBe(c('q=x&lib=sacado&lib=liberado'));
    expect(c('lib=liberado')).not.toBe(c('lib=liberado&q=x'));
  });

  it('view: config do estado, leitura tolerante e chave do "modificada"', () => {
    const e = lerEstadoFin(new URLSearchParams('lib=sacado&lib=liberado'));
    const c = configDoEstadoFin(e, REGISTRO_FIN.padrao);
    expect(c).toEqual({ v: 1, q: 'lib=sacado&lib=liberado', exibicao: REGISTRO_FIN.padrao });
    expect(normalizarConfigFin({ q: 'lib=zzz&lib=sacado', exibicao: { ordem: ['bruto'], ocultas: [] } }).q).toBe('lib=sacado');
    expect(normalizarConfigFin('lixo')).toEqual(CONFIG_PADRAO_FIN);
    const invertida = configDoEstadoFin(lerEstadoFin(new URLSearchParams('lib=liberado&lib=sacado')), REGISTRO_FIN.padrao);
    expect(chaveConfigFin(c)).toBe(chaveConfigFin(invertida));
    expect(chaveConfigFin(c)).not.toBe(chaveConfigFin(CONFIG_PADRAO_FIN));
  });

  it('colunas: as 6 configuráveis (Liberação é fixa), todas visíveis por padrão', () => {
    expect(REGISTRO_FIN.padrao).toEqual({
      ordem: ['produtos', 'unidades', 'bruto', 'retido', 'liquido', 'markup'], ocultas: [],
    });
  });
});
