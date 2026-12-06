import { describe, expect, it } from 'vitest';
import { agruparPorPedido, calcularKpisPedidos } from '@/lib/pedidos-faturamento';
import type { Venda } from '@/lib/faturamento';
import {
  CONFIG_PADRAO_VENDAS, PARAMS_DE_ESTADO_VENDAS, chaveConfigVendas, configDoEstadoVendas, escreverEstadoVendas,
  agruparPorOrigem, lerEstadoVendas, normalizarConfigVendas, recorteVendas as recorteAg,
} from '@/lib/vendas-url';
import { REGISTRO_VENDAS } from '@/lib/vendas-colunas';

const venda = (over: Partial<Venda>): Venda => ({
  id: 'x', order_id: 1, pack_id: null, status: 'paid', status_detail: null,
  date_closed: '2026-06-20T00:00:00Z', date_created: '2026-06-20T00:00:00Z',
  comprador_id: null, comprador_nick: null, comprador_nome: null, total_amount: 100, paid_amount: null,
  sale_fee_total: 0, frete_vendedor: null, liquido: 80, estorno: null, money_release_date: null,
  sacado_em: null, sacado_por: null,
  currency: 'BRL', shipping_id: null, shipping_status: 'delivered', shipping_substatus: null,
  shipping_logistic: null, tracking_number: null, is_publiai: false, tem_devolucao: false,
  uf: null, cidade: null, itens: [], atualizado_em: '2026-06-20T00:00:00Z', ...over,
});
const item = (codigo: string, titulo: string) => ({
  id: codigo, ml_item_id: 'MLB' + codigo, variation_id: null, titulo, codigo, cor: null, ean: null,
  quantity: 1, unit_price: 100, sale_fee: 0, is_publiai: false, cupom_vendedor: null,
});
const agrupar = (vs: Venda[]) => agruparPorPedido(vs);
// Atalho dos testes: agrupa e recorta (a aba memoiza o agrupamento).
const recorteVendas = (vs: Venda[], e: Parameters<typeof recorteAg>[1], busca: string, ag: typeof agrupar) =>
  recorteAg(agruparPorOrigem(vs, ag), e, busca);
const ENTREGUE = 'entregue';
const ENVIADO = 'enviado';

// Pack 9: order 1 PubliAI (a caminho, item AZUL) + order 2 Fora (entregue, item VERDE). Pedido 3: PubliAI entregue. Pedido 4: Fora a caminho.
const VENDAS: Venda[] = [
  venda({ id: 'a', order_id: 1, pack_id: 9, is_publiai: true, shipping_status: 'shipped', total_amount: 100, liquido: 70, frete_vendedor: 20, itens: [item('1', 'Camisa Azul') as never] }),
  venda({ id: 'b', order_id: 2, pack_id: 9, is_publiai: false, shipping_status: 'delivered', total_amount: 50, liquido: 30, frete_vendedor: 20, itens: [item('2', 'Camisa Verde') as never] }),
  venda({ id: 'c', order_id: 3, is_publiai: true, shipping_status: 'delivered' }),
  venda({ id: 'd', order_id: 4, is_publiai: false, shipping_status: 'shipped' }),
];

describe('vendas-url: estado na URL (ADR-0219 F5)', () => {
  it('lê e escreve com prefixo `v`; origem inválida some; "não é" em `vnao`', () => {
    const e = lerEstadoVendas(new URLSearchParams('vorigem=publiai&vorigem=xx&venvio=entregue&vnao=envio&origem=importado&nao=origem'));
    expect(e.filtros.origem).toEqual({ valores: ['publiai'] });
    expect(e.filtros.envio).toEqual({ valores: ['entregue'], negar: true });
    const out = escreverEstadoVendas(new URLSearchParams('origem=importado&nao=origem&view=sku1&q=x&vq=y&vview=v1&aba=vendas'), e);
    expect(out.getAll('vorigem')).toEqual(['publiai']);
    expect(out.getAll('vnao')).toEqual(['envio']);
    // parâmetros da aba SKU, buscas, view e aba ficam
    expect([out.get('origem'), out.get('nao'), out.get('view'), out.get('q'), out.get('vq'), out.get('vview'), out.get('aba')])
      .toEqual(['importado', 'origem', 'sku1', 'x', 'y', 'v1', 'vendas']);
  });

  it('view controla só os parâmetros da aba Vendas', () => {
    expect(PARAMS_DE_ESTADO_VENDAS).toEqual(['vorigem', 'venvio', 'vnao', 'vview']);
  });
});

describe('vendas-url: recorte por order antes do agrupamento', () => {
  it('sem filtro: todos os pedidos; contagem do pack misto entra nas duas origens', () => {
    const r = recorteVendas(VENDAS, lerEstadoVendas(new URLSearchParams()), '', agrupar);
    expect(r.pedidos.map((p) => p.chave).sort()).toEqual(['3', '4', '9']);
    expect(r.total).toBe(3);
    expect(r.contagens.origem.get('publiai')).toBe(2);
    expect(r.contagens.origem.get('fora')).toBe(2);
  });

  it('PubliAI: pack misto fica só com a order PubliAI (status, busca, líquido = filtro do servidor de hoje)', () => {
    const e = lerEstadoVendas(new URLSearchParams('vorigem=publiai'));
    const r = recorteVendas(VENDAS, e, '', agrupar);
    const pack = r.pedidos.find((p) => p.chave === '9')!;
    const servidor = agrupar(VENDAS.filter((v) => v.is_publiai)).find((p) => p.chave === '9')!;
    expect(pack.shipping_status).toBe('shipped');
    expect(pack.itens.map((i) => i.codigo)).toEqual(['1']);
    expect([pack.liquido, pack.markup, pack.bruto]).toEqual([servidor.liquido, servidor.markup, servidor.bruto]);
    expect(calcularKpisPedidos(r.pedidos)).toEqual(calcularKpisPedidos(agrupar(VENDAS.filter((v) => v.is_publiai))));
    // busca só pelos itens retidos
    expect(recorteVendas(VENDAS, e, 'verde', agrupar).pedidos).toHaveLength(0);
    expect(recorteVendas(VENDAS, e, 'azul', agrupar).pedidos.map((p) => p.chave)).toEqual(['9']);
  });

  it('pack com custo e duas orders PubliAI retidas dividindo o frete: líquido e markup fixos (mesmo agrupamento das orders filtradas)', () => {
    const custo20 = (vs: Venda[]) => agruparPorPedido(vs, () => 20);
    const vs = [
      venda({ id: 'p1', order_id: 11, pack_id: 7, is_publiai: true, total_amount: 100, liquido: 70, frete_vendedor: 20, itens: [item('1', 'A') as never] }),
      venda({ id: 'p2', order_id: 12, pack_id: 7, is_publiai: true, total_amount: 60, liquido: 40, frete_vendedor: 20, itens: [item('2', 'B') as never] }),
      venda({ id: 'p3', order_id: 13, pack_id: 7, is_publiai: false, total_amount: 50, liquido: 30, frete_vendedor: 20, itens: [item('3', 'C') as never] }),
    ];
    const [pack] = recorteVendas(vs, lerEstadoVendas(new URLSearchParams('vorigem=publiai')), '', custo20).pedidos;
    const servidor = custo20(vs.filter((v) => v.is_publiai))[0];
    expect(pack.orderIds).toEqual(servidor.orderIds);
    expect([pack.liquido, pack.custo, pack.markup]).toEqual([servidor.liquido, servidor.custo, servidor.markup]);
    expect(pack.markup).not.toBeNull();
    expect([pack.liquido, pack.custo, pack.markup]).toEqual([140, 40, 2.5]);
  });

  it('`venvio` só aceita chave canônica: rótulo (`Entregue`) e status cru com chave própria (`pending`) saem', () => {
    expect(lerEstadoVendas(new URLSearchParams('venvio=Entregue&venvio=entregue&venvio=pending&venvio=status_novo')).filtros.envio)
      .toEqual({ valores: ['entregue', 'status_novo'] });
  });

  it('"não é PubliAI" = Fora; as duas marcadas = sem filtro', () => {
    const nao = recorteVendas(VENDAS, lerEstadoVendas(new URLSearchParams('vorigem=publiai&vnao=origem')), '', agrupar);
    const fora = recorteVendas(VENDAS, lerEstadoVendas(new URLSearchParams('vorigem=fora')), '', agrupar);
    expect(nao.pedidos).toEqual(fora.pedidos);
    const ambas = recorteVendas(VENDAS, lerEstadoVendas(new URLSearchParams('vorigem=publiai&vorigem=fora')), '', agrupar);
    expect(ambas.pedidos).toEqual(agrupar(VENDAS));
  });

  it('envio filtra o pedido; contagem de envio ignora o próprio envio e segue origem + busca', () => {
    const e = lerEstadoVendas(new URLSearchParams(`venvio=${encodeURIComponent(ENTREGUE)}&vorigem=publiai`));
    const r = recorteVendas(VENDAS, e, '', agrupar);
    expect(r.pedidos.map((p) => p.chave)).toEqual(['3']);
    expect(r.contagens.envio.get(ENTREGUE)).toBe(1);
    expect(r.contagens.envio.get(ENVIADO)).toBe(1); // pack 9 retido como PubliAI = a caminho
    // contagem de origem ignora a origem e segue o envio
    expect(r.contagens.origem.get('fora')).toBe(0 + 1); // pack 9 só com a order Fora = entregue
    expect(r.contagens.origem.get('publiai')).toBe(1);
    // "não é Entregue"
    const nao = recorteVendas(VENDAS, lerEstadoVendas(new URLSearchParams(`venvio=${encodeURIComponent(ENTREGUE)}&vnao=envio`)), '', agrupar);
    expect(nao.pedidos.map((p) => p.chave).sort()).toEqual(['4', '9']);
  });

  it('opções de Envio incluem status que só aparece ao filtrar a origem (pack misto) e os da URL', () => {
    const vs = [
      venda({ id: 'a', order_id: 1, pack_id: 9, is_publiai: true, shipping_status: 'shipped' }),
      venda({ id: 'b', order_id: 2, pack_id: 9, is_publiai: false, shipping_status: 'delivered' }),
    ];
    const r = recorteVendas(vs, lerEstadoVendas(new URLSearchParams('venvio=sumiu')), '', agrupar);
    expect([...r.opcoesEnvio].sort()).toEqual([ENTREGUE, ENVIADO, 'sumiu'].sort());
  });

  it('"não é" vazio: as duas origens negadas não mostram nada', () => {
    const r = recorteVendas(VENDAS, lerEstadoVendas(new URLSearchParams('vorigem=publiai&vorigem=fora&vnao=origem')), '', agrupar);
    expect(r.pedidos).toEqual([]);
  });
});

describe('vendas-url: views', () => {
  it('config guarda origem, envio e exibição; chave ignora ordem dos valores; JSON estranho vira Padrão', () => {
    const e = lerEstadoVendas(new URLSearchParams('vorigem=fora&venvio=b&venvio=a'));
    const c = configDoEstadoVendas(e, REGISTRO_VENDAS.padrao);
    expect(new URLSearchParams(c.q).getAll('venvio')).toEqual(['b', 'a']);
    const c2 = configDoEstadoVendas(lerEstadoVendas(new URLSearchParams('venvio=a&venvio=b&vorigem=fora')), REGISTRO_VENDAS.padrao);
    expect(chaveConfigVendas(c)).toBe(chaveConfigVendas(c2));
    expect(normalizarConfigVendas('lixo')).toEqual(CONFIG_PADRAO_VENDAS);
    expect(normalizarConfigVendas({ q: 'vorigem=zz&vq=busca&view=x' }).q).toBe('');
  });
});
