import { describe, expect, it, vi } from 'vitest';
import type { OfertaVigente } from '../../operacoes/reajuste/tipos.ts';
import { MSG_PEDIDO_ILEGIVEL } from '../../operacoes/reajuste/executar.ts';
import {
  AVISO_CUPOM, consultarPedidos, type DepsPedido, estadoParaAgente, type FotoPedido, type LinhaPedidoLida, ONDE_APROVAR,
  prepararPedido,
} from '../pedido-preco.ts';

const foto = (over: Partial<FotoPedido> = {}): FotoPedido => ({
  preco_comprador: 100, preco_base: 100, status: 'active', lido_em: '2026-12-05T12:00:00.000Z',
  cores: [{ variacao_id: 'v1', custo: 40, origem: 'nacional', aliquota_pct: 8, comissao: 12, frete: 10, margem_pct: 20 }],
  ...over,
});

const oferta = (status: 'started' | 'pending', fim: string | null): OfertaVigente => ({
  chave: 'k', promocao_id: 'p', tipo: 'DEAL', status, preco: 90, offer_id: null, inicio: null, fim,
});

function deps(over: Partial<DepsPedido> = {}): DepsPedido {
  return {
    reservar: vi.fn(async () => 'ok' as const),
    doVendedor: vi.fn(async () => true),
    elegibilidade: vi.fn(async () => null),
    ofertasAoVivo: vi.fn(async () => []),
    margemNoPreco: vi.fn(async (_mlb: string, preco: number) =>
      preco === 100
        ? { foto: foto(), margem_pct: 20, roas_minimo: 5 }
        : { foto: foto(), margem_pct: 25, roas_minimo: 4 }),
    preparar: vi.fn(async () => ({ pedido_id: 'ped-1', estado: 'criado', expira_em: '2026-12-06T12:00:00.000Z' })),
    ...over,
  };
}

const args = { mlb: 'MLB123', preco_brl: 110 };

describe('prepararPedido: sucesso', () => {
  it.each(['criado', 'existente', 'substituiu'])('preparar %s → pendente com antes e depois', async (estado) => {
    const d = deps({ preparar: vi.fn(async () => ({ pedido_id: 'ped-1', estado, expira_em: '2026-12-06T12:00:00.000Z' })) });
    expect(await prepararPedido(args, d)).toEqual({
      estado: 'pendente', pedido_id: 'ped-1', mlb: 'MLB123',
      antes: { preco_brl: 100, margem_pct: 20, roas_minimo: 5 },
      depois: { preco_brl: 110, margem_pct: 25, roas_minimo: 4 },
      expira_em: '2026-12-06T12:00:00.000Z', aviso_cupom: AVISO_CUPOM, onde_aprovar: ONDE_APROVAR,
    });
    expect(d.margemNoPreco).toHaveBeenNthCalledWith(1, 'MLB123', 110, { fresca: true });
    expect(d.preparar).toHaveBeenCalledWith('MLB123', 110, foto());
  });

  it('textos fixos', () => {
    expect(AVISO_CUPOM).toBe('O cupom do vendedor não entra nesta conta: uma venda com cupom rende menos e pode dar prejuízo.');
    expect(ONDE_APROVAR).toBe('Um administrador da loja aprova ou recusa em Publicados › Pedidos de agentes.');
  });

  it('preço arredondado a 2 casas antes de tudo', async () => {
    const d = deps();
    await prepararPedido({ mlb: 'MLB123', preco_brl: 110.004 }, d);
    expect(d.preparar).toHaveBeenCalledWith('MLB123', 110, foto());
  });

  it('antes sem número → margem e ROAS nulos, pedido segue', async () => {
    const d = deps({
      margemNoPreco: vi.fn(async (_m: string, p: number) =>
        p === 100 ? { motivo: 'sem_custo' } : { foto: foto(), margem_pct: 25, roas_minimo: 4 }),
    });
    const r = await prepararPedido(args, d);
    expect(r).toMatchObject({ estado: 'pendente', antes: { preco_brl: 100, margem_pct: null, roas_minimo: null } });
  });
});

describe('prepararPedido: recusas na ordem da ADR §2', () => {
  it.each([['MLBU123'], ['camiseta azul'], ['mlb123'], [123], [null], ['MLB'], [' MLB123']])('alvo %j → alvo_nao_mlb, sem reservar', async (mlb) => {
    const d = deps();
    expect(await prepararPedido({ mlb, preco_brl: 110 }, d)).toEqual({ estado: 'alvo_nao_mlb' });
    expect(d.reservar).not.toHaveBeenCalled();
  });

  it.each([[0], [-1], ['110'], [NaN], [2_000_000]])('preço %j → preco_invalido, sem reservar', async (p) => {
    const d = deps();
    expect(await prepararPedido({ mlb: 'MLB1', preco_brl: p }, d)).toEqual({ estado: 'preco_invalido' });
    expect(d.reservar).not.toHaveBeenCalled();
  });

  it('teto: reservar limite → limite_pedidos, nada mais chamado', async () => {
    const d = deps({ reservar: vi.fn(async () => 'limite' as const) });
    expect(await prepararPedido(args, d)).toEqual({ estado: 'limite_pedidos' });
    expect(d.doVendedor).not.toHaveBeenCalled();
    expect(d.preparar).not.toHaveBeenCalled();
  });

  it('Redis fora: reservar falha → indisponivel, nada mais chamado', async () => {
    const d = deps({ reservar: vi.fn(async () => 'falha' as const) });
    expect(await prepararPedido(args, d)).toEqual({ estado: 'indisponivel' });
    expect(d.doVendedor).not.toHaveBeenCalled();
    expect(d.preparar).not.toHaveBeenCalled();
  });

  it('não é do vendedor → anuncio_indisponivel', async () => {
    const d = deps({ doVendedor: vi.fn(async () => false) });
    expect(await prepararPedido(args, d)).toEqual({ estado: 'anuncio_indisponivel' });
    expect(d.elegibilidade).not.toHaveBeenCalled();
    expect(d.preparar).not.toHaveBeenCalled();
  });

  it('inelegível → fora_do_escopo com motivo', async () => {
    const d = deps({ elegibilidade: vi.fn(async () => 'anúncio com mais de uma cor') });
    expect(await prepararPedido(args, d)).toEqual({ estado: 'fora_do_escopo', motivo: 'anúncio com mais de uma cor' });
    expect(d.ofertasAoVivo).not.toHaveBeenCalled();
    expect(d.preparar).not.toHaveBeenCalled();
  });

  it('oferta started ou pending → em_promocao com o fim mais tardio', async () => {
    const d = deps({
      ofertasAoVivo: vi.fn(async () => [oferta('started', '2026-12-10T00:00:00Z'), oferta('pending', '2026-12-20T00:00:00Z'), oferta('pending', null)]),
    });
    expect(await prepararPedido(args, d)).toEqual({ estado: 'em_promocao', promocao_fim: '2026-12-20T00:00:00.000Z' });
    expect(d.margemNoPreco).not.toHaveBeenCalled();
    expect(d.preparar).not.toHaveBeenCalled();
  });

  it('promocao_fim: data inválida é ignorada; a mais tardia válida sai em ISO', async () => {
    const d = deps({
      ofertasAoVivo: vi.fn(async () => [oferta('started', 'amanhã'), oferta('pending', '2026-12-20T00:00:00-03:00'), oferta('pending', 'zzz')]),
    });
    expect(await prepararPedido(args, d)).toEqual({ estado: 'em_promocao', promocao_fim: '2026-12-20T03:00:00.000Z' });
    const so = deps({ ofertasAoVivo: vi.fn(async () => [oferta('started', 'não é data')]) });
    expect(await prepararPedido(args, so)).toEqual({ estado: 'em_promocao', promocao_fim: null });
  });

  it('oferta sem fim → em_promocao com promocao_fim null', async () => {
    const d = deps({ ofertasAoVivo: vi.fn(async () => [oferta('pending', null)]) });
    expect(await prepararPedido(args, d)).toEqual({ estado: 'em_promocao', promocao_fim: null });
  });

  it('leitura de ofertas inconclusiva → indisponivel', async () => {
    const d = deps({ ofertasAoVivo: vi.fn(async () => null) });
    expect(await prepararPedido(args, d)).toEqual({ estado: 'indisponivel', motivo: 'Não foi possível conferir promoções.' });
    expect(d.preparar).not.toHaveBeenCalled();
  });

  it('insumo ausente → sem_numero com motivo', async () => {
    const d = deps({ margemNoPreco: vi.fn(async () => ({ motivo: 'origem ausente' })) });
    expect(await prepararPedido(args, d)).toEqual({ estado: 'sem_numero', motivo: 'origem ausente' });
    expect(d.preparar).not.toHaveBeenCalled();
  });

  it.each([0, -3.5])('margem %s → margem_nao_positiva com o número', async (m) => {
    const d = deps({ margemNoPreco: vi.fn(async () => ({ foto: foto(), margem_pct: m, roas_minimo: null as unknown as number })) });
    expect(await prepararPedido(args, d)).toEqual({ estado: 'margem_nao_positiva', margem_pct: m });
    expect(d.preparar).not.toHaveBeenCalled();
  });

  it('preço igual ao atual (centavos) → sem_alteracao', async () => {
    const d = deps();
    expect(await prepararPedido({ mlb: 'MLB123', preco_brl: 100.001 }, d)).toEqual({ estado: 'sem_alteracao' });
    expect(d.preparar).not.toHaveBeenCalled();
  });

  it('preço igual ao do comprador mas base diferente → segue', async () => {
    const d = deps({ margemNoPreco: vi.fn(async () => ({ foto: foto({ preco_base: 120 }), margem_pct: 20, roas_minimo: 5 })) });
    expect(await prepararPedido({ mlb: 'MLB123', preco_brl: 100 }, d)).toMatchObject({ estado: 'pendente' });
  });

  it('primeiro portão que falha vence', async () => {
    const d = deps({
      doVendedor: vi.fn(async () => false), elegibilidade: vi.fn(async () => 'x'), ofertasAoVivo: vi.fn(async () => null),
    });
    expect(await prepararPedido(args, d)).toEqual({ estado: 'anuncio_indisponivel' });
  });

  it('pedido recusado depois do formato consome reserva', async () => {
    for (const over of [
      { doVendedor: vi.fn(async () => false) },
      { ofertasAoVivo: vi.fn(async () => null) },
      { margemNoPreco: vi.fn(async () => ({ foto: foto(), margem_pct: 0, roas_minimo: 0 })) },
    ]) {
      const d = deps(over);
      await prepararPedido(args, d);
      expect(d.reservar).toHaveBeenCalledTimes(1);
    }
  });

  it('teto: 21º pedido → limite_pedidos', async () => {
    let n = 0;
    const d = deps({ reservar: vi.fn(async () => (++n <= 20 ? 'ok' as const : 'limite' as const)) });
    const r = [];
    for (let i = 0; i < 21; i++) r.push((await prepararPedido(args, d)).estado);
    expect(r).toEqual([...Array(20).fill('pendente'), 'limite_pedidos']);
  });
});

describe('prepararPedido: permissão removida durante a preparação', () => {
  it('RPC devolve sem_permissao → sem_permissao, sem números', async () => {
    const d = deps({ preparar: vi.fn(async () => ({ estado: 'sem_permissao' as const })) });
    expect(await prepararPedido(args, d)).toEqual({ estado: 'sem_permissao' });
  });
});

describe('estadoParaAgente', () => {
  const agora = new Date('2026-12-05T15:00:00.000Z');
  const linha = (over: Record<string, unknown> = {}) => ({
    id: 'ped-1', ml_item_id: 'MLB123', preco_pedido: 110, estado: 'pendente',
    criado_em: '2026-12-05T12:00:00.000Z', expira_em: '2026-12-06T12:00:00.000Z', decidido_em: null, motivo: null,
    foto: foto(), decidido_por: 'user-1', operacao_id: null, ...over,
  });

  it('pendente válido, sem foto nem decidido_por', () => {
    const r = estadoParaAgente(linha(), null, true, agora);
    expect(r).toEqual({
      pedido_id: 'ped-1', mlb: 'MLB123', preco_pedido: 110, estado: 'pendente',
      criado_em: '2026-12-05T12:00:00.000Z', expira_em: '2026-12-06T12:00:00.000Z', decidido_em: null, motivo: null,
    });
  });

  it('pendente vencido → expirado', () => {
    const r = estadoParaAgente(linha({ expira_em: '2026-12-05T14:00:00.000Z' }), null, true, agora);
    expect(r.estado).toBe('expirado');
    expect(r.motivo).toBeTruthy();
  });

  it.each([
    ['aplicado', 'confirmado_no_ml'], ['erro', 'erro_no_ml'], ['mudou', 'desatualizado'], ['bloqueado', 'nao_executado'],
    ['pendente', 'aprovado'], ['executando', 'aprovado'],
  ])('aprovado com item %s → %s', (status, esperado) => {
    const r = estadoParaAgente(linha({ estado: 'aprovado' }), { status, mensagem: 'texto do item' }, true, agora);
    expect(r.estado).toBe(esperado);
  });

  it('erro_no_ml traz a mensagem do item como motivo', () => {
    const r = estadoParaAgente(linha({ estado: 'aprovado' }), { status: 'erro', mensagem: 'O ML recusou o preço.' }, true, agora);
    expect(r.motivo).toBe('O ML recusou o preço.');
  });

  it('aprovado sem item → aprovado', () => {
    expect(estadoParaAgente(linha({ estado: 'aprovado' }), null, true, agora).estado).toBe('aprovado');
  });

  it.each(['cancelado', 'recusado', 'substituido', 'desatualizado', 'expirado'])('%s passa direto com motivo', (estado) => {
    const r = estadoParaAgente(linha({ estado, motivo: 'motivo do app' }), null, true, agora);
    expect(r).toMatchObject({ estado, motivo: 'motivo do app' });
  });

  it('com margens: motivo com número fica', () => {
    const r = estadoParaAgente(linha({ estado: 'desatualizado', motivo: 'margem caiu para -3,2%' }), null, true, agora);
    expect(r.motivo).toBe('margem caiu para -3,2%');
  });

  it('sem margens: nenhum número de margem em nenhum campo', () => {
    const casos = [
      estadoParaAgente(linha({ estado: 'desatualizado', motivo: 'margem caiu para -3,2% (ROAS 31)' }), null, false, agora),
      estadoParaAgente(linha({ estado: 'aprovado' }), { status: 'mudou', mensagem: 'margem 7,45% abaixo' }, false, agora),
      estadoParaAgente(linha({ estado: 'aprovado' }), { status: 'erro', mensagem: 'erro 400 margem 9' }, false, agora),
      estadoParaAgente(linha({ estado: 'pendente', expira_em: '2026-12-05T14:00:00.000Z' }), null, false, agora),
    ];
    for (const r of casos) {
      expect(r).not.toHaveProperty('foto');
      expect(r).not.toHaveProperty('decidido_por');
      expect(r.motivo).not.toMatch(/\d/);
      expect(r.motivo).toBeTruthy();
      const json = JSON.stringify(r);
      for (const n of ['3,2', '31', '7,45', '400', '20', '40', '12']) {
        const semDatasEIds = json.replace(/"(criado_em|expira_em|decidido_em|pedido_id|mlb)":"[^"]*"/g, '').replace(/"preco_pedido":\d+/, '');
        expect(semDatasEIds).not.toContain(n);
      }
    }
  });

  it('sem margens: motivo é sempre o texto fixo do estado (número por extenso não vaza)', () => {
    const r = estadoParaAgente(linha({ estado: 'recusado', motivo: 'custo de oitenta reais, margem de dez por cento' }), null, false, agora);
    expect(r.motivo).toBe('Um administrador recusou o pedido.');
    const m = estadoParaAgente(linha({ estado: 'aprovado' }), { status: 'mudou', mensagem: 'Frete mudou de dez para vinte' }, false, agora);
    expect(m.motivo).toBe('O anúncio mudou desde o pedido (preço, promoção, custos ou margem zero ou negativa).');
    expect(estadoParaAgente(linha(), null, false, agora).motivo).toBeNull();
  });

  it.each([true, false])('terminal sem motivo gravado recebe o texto padrão (margens=%s)', (temMargens) => {
    expect(estadoParaAgente(linha({ estado: 'recusado' }), null, temMargens, agora).motivo).toBe('Um administrador recusou o pedido.');
    const c = estadoParaAgente(linha({ estado: 'aprovado' }), { status: 'aplicado', mensagem: null }, temMargens, agora);
    expect(c).toMatchObject({ estado: 'confirmado_no_ml', motivo: expect.any(String) });
  });
});

describe('consultarPedidos', () => {
  const agora = new Date('2026-12-05T15:00:00.000Z');
  const linha = (over: Partial<LinhaPedidoLida> = {}): LinhaPedidoLida => ({
    id: 'ped-1', ml_item_id: 'MLB123', preco_pedido: 110, estado: 'pendente', criado_em: '2026-12-05T12:00:00.000Z',
    expira_em: '2026-12-06T12:00:00.000Z', decidido_em: null, motivo: null, operacao_id: null, ...over,
  });
  const d = (linhas: LinhaPedidoLida[], item: { status: string; mensagem: string | null } | null = null) => ({
    lerPedidos: vi.fn(async () => linhas), itemDaOperacao: vi.fn(async () => item), agora,
  });

  it('sem id: lista; com id inexistente (ou de outra conexão): nao_encontrado', async () => {
    expect(await consultarPedidos(null, true, d([]))).toEqual({ estado: 'ok', pedidos: [] });
    expect(await consultarPedidos('x', true, d([]))).toEqual({ estado: 'nao_encontrado' });
    const r = await consultarPedidos(null, true, d([linha()]));
    expect(r).toMatchObject({ estado: 'ok', pedidos: [{ pedido_id: 'ped-1', estado: 'pendente' }] });
  });

  it('aprovado: lê o item do Reajustar só com operacao_id; erro do ML nunca repassa o texto cru', async () => {
    const dep = d([linha({ estado: 'aprovado', operacao_id: 'op1' }), linha({ id: 'ped-2' })], { status: 'erro', mensagem: 'Item has invalid price' });
    const r = await consultarPedidos(null, true, dep);
    expect(dep.itemDaOperacao).toHaveBeenCalledTimes(1);
    expect(dep.itemDaOperacao).toHaveBeenCalledWith('op1', 'MLB123');
    expect(JSON.stringify(r)).not.toContain('invalid');
    expect(r).toMatchObject({ pedidos: [{ estado: 'erro_no_ml', motivo: 'O Mercado Livre recusou a alteração.' }, { pedido_id: 'ped-2' }] });
  });

  it.each([true, false])('aprovado, item em erro por releitura esgotada (sem PUT) → nao_executado, nada mudou (margens %s)', async (m) => {
    const r = await consultarPedidos(null, m, d([linha({ estado: 'aprovado', operacao_id: 'op1' })], { status: 'erro', mensagem: MSG_PEDIDO_ILEGIVEL }));
    expect(r).toMatchObject({ pedidos: [{ estado: 'nao_executado', motivo: 'Não foi possível conferir o anúncio antes de alterar; nada foi mudado.' }] });
  });

  it('aprovado e mudou: motivo do app segue (com margens)', async () => {
    const r = await consultarPedidos(null, true, d([linha({ estado: 'aprovado', operacao_id: 'op1' })], { status: 'mudou', mensagem: 'Entrou em promoção' }));
    expect(r).toMatchObject({ pedidos: [{ estado: 'desatualizado', motivo: 'Entrou em promoção' }] });
  });
});
