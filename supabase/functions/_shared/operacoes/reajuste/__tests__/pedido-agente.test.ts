// ADR-0214, Task 5 — abertura, aprovação e portões do pedido de preço por agente (núcleo puro).
import { describe, expect, it, vi } from 'vitest';
import type { FotoPedido } from '../../../agentes/pedido-preco.ts';
import type { DepsPedidoML } from '../../../agentes/pedido-preco-deps.ts';
import {
  abrirPedido, aprovarPedido, formaDoPreviewOk, MSG_SO_ADMIN_PEDIDO, portoesDoPedido, recalcularPedido,
  type DepsAbrir, type DepsAprovar, type PedidoAgente,
} from '../pedido-agente.ts';
import { MSG_CONFIRMAR_RISCO, MSG_EXPIRADO } from '../pedido.ts';
import type { ItemPreview } from '../preview.ts';
import type { CorAvaliada, OfertaVigente } from '../tipos.ts';

const ORG = 'O1';
const AGORA = new Date('2026-12-05T12:00:00Z');
const foto = (o: Partial<FotoPedido['cores'][0]> = {}, f: Partial<FotoPedido> = {}): FotoPedido => ({
  preco_comprador: 100, preco_base: 100, status: 'active', lido_em: '2026-12-05T11:00:00Z',
  cores: [{ variacao_id: 'V1', custo: 13, origem: 'nacional', aliquota_pct: 8, comissao: 10.8, frete: 20, margem_pct: 25, ...o }],
  ...f,
});
const pedido = (o: Partial<PedidoAgente> = {}): PedidoAgente => ({
  id: 'P1', conexao_id: 'C1', ml_item_id: 'MLB1', preco_pedido: 90, foto: foto(), estado: 'pendente', motivo: null,
  expira_em: '2026-12-06T10:00:00Z', operacao_id: null, ...o,
});
const conexao = (o: Record<string, unknown> = {}) => ({
  id: 'C1', org_id: ORG, expira_em: null, revogada_em: null, permissoes: ['margens', 'pedir_preco'], criada_por: 'U0', ...o,
});
const ml = (o: Partial<DepsPedidoML> = {}): DepsPedidoML => ({
  doVendedor: async () => true,
  elegibilidade: async () => null,
  ofertasAoVivo: async () => [],
  margemNoPreco: async (_mlb, preco) => ({ foto: foto(), margem_pct: preco === 90 ? 25 : 30, roas_minimo: 4 }),
  precosAgora: async () => ({ preco_base: 100, preco_comprador: 100 }),
  ...o,
});
const cor = (o: Partial<CorAvaliada> = {}): CorAvaliada => ({
  variation_id: '999', sku: 'S1', custo: 13, piso: 50, origem: 'nacional', aliquota_pct: 8, comissao_pct: 12, comissao_fixa: 0,
  frete: 20, liquido: 52, semaforo: 'verde', motivo: null, modo_piso: 'liquido', ...o,
});
const item = (o: Partial<ItemPreview> = {}, c: CorAvaliada = cor()): ItemPreview => ({
  ml_item_id: 'MLB1', codigo_pai: '0001', variacao_ids: ['V1'], titulo: 'T', sku: 'S1', preco_anterior: 100, preco: 90,
  avaliacao: { cores: [c], pior: c.semaforo, tem_vermelho: false, tem_sem_dado: c.semaforo === 'indisponivel' },
  precos_avaliados: null, restaurar: [], variacoes_ml: null, situacao: 'elegivel', motivo: null, incluido: true, aviso: null,
  ofertas: [], passos: [{ tipo: 'base', anterior: 100, alvo: 90, estado: 'pendente' }], faixas_anteriores: null, faixas_alvo: null,
  atacado_config: null, par_de: null, ...o,
});
const preview = (itens: ItemPreview[] = [item()]) => ({ ok: true as const, itens, executaveis: 1, atacado_familias: [] });
const oferta = (status: 'started' | 'pending'): OfertaVigente => ({
  chave: 'k', promocao_id: 'X', tipo: 'DEAL', status, preco: 80, offer_id: null, inicio: null, fim: null,
});

function deps(o: { pedido?: PedidoAgente | null; conexao?: ReturnType<typeof conexao> | null; ml?: DepsPedidoML;
  criador?: boolean; modulo?: boolean; preview?: ReturnType<typeof preview> | { ok: false; erro: string }; aprovar?: string[] } = {}) {
  let p = o.pedido === undefined ? pedido() : o.pedido;
  const respostas = [...(o.aprovar ?? ['ok'])];
  const d = {
    agora: () => AGORA,
    lerPedido: vi.fn(async (org: string, id: string) => (org === ORG && p?.id === id ? p : null)),
    lerConexao: vi.fn(async () => (o.conexao === undefined ? conexao() : o.conexao)),
    criadorAdminAtivo: vi.fn(async () => o.criador ?? true),
    orgAtivaComModulo: vi.fn(async () => o.modulo ?? true),
    ml: () => o.ml ?? ml(),
    fechar: vi.fn(async () => {}),
    montarPreview: vi.fn(async () => o.preview ?? preview()),
    gravarRascunho: vi.fn(async () => ({ operacao_id: 'OP1', expira_em: '2026-12-05T12:30:00Z' })),
    aprovar: vi.fn(async () => {
      const r = respostas.shift() ?? 'ok';
      if (r === 'ja_aprovado' && p) p = { ...p, estado: 'aprovado', operacao_id: 'OP_ANTIGA' };
      return r;
    }),
  };
  return d satisfies DepsAbrir & DepsAprovar;
}

describe('portoesDoPedido', () => {
  it('tudo ok → null; conexão sem validade (expira_em nulo) passa', async () => {
    expect(await portoesDoPedido('P1', ORG, deps())).toBeNull();
  });
  it('pedido de outra org → não encontrado', async () => {
    expect(await portoesDoPedido('P1', 'O2', deps())).toMatch(/não encontrado/);
  });
  it.each([
    ['revogada', { conexao: conexao({ revogada_em: '2026-12-05T00:00:00Z' }) }, /revogada ou vencida/],
    ['vencida', { conexao: conexao({ expira_em: '2026-12-05T11:00:00Z' }) }, /revogada ou vencida/],
    ['apagada', { conexao: null }, /revogada ou vencida/],
    ['sem pedir_preco', { conexao: conexao({ permissoes: ['margens'] }) }, /permissão/],
    ['criador deixou de ser admin', { criador: false }, /administrador/],
    ['módulo desligado', { modulo: false }, /agentes/],
    ['MLB de outra conta', { ml: ml({ doVendedor: async () => false }) }, /conta/],
  ])('%s → motivo', async (_n, o, re) => {
    expect(await portoesDoPedido('P1', ORG, deps(o as Parameters<typeof deps>[0]))).toMatch(re);
  });
});

describe('recalcularPedido', () => {
  it('sem mudança → ok com a foto fresca e a margem do pedido', async () => {
    const r = await recalcularPedido(pedido(), deps());
    expect(r).toEqual({ ok: true, foto: foto(), margem_pct: 25, roas_minimo: 4 });
  });
  it('tarifa fresca no preço do pedido', async () => {
    const margemNoPreco = vi.fn(ml().margemNoPreco);
    await recalcularPedido(pedido(), deps({ ml: ml({ margemNoPreco }) }));
    expect(margemNoPreco).toHaveBeenCalledWith('MLB1', 90, { fresca: true });
  });
  it.each([
    ['leitura inconclusiva', ml({ ofertasAoVivo: async () => null }), 'Não foi possível conferir promoções'],
    ['oferta pending', ml({ ofertasAoVivo: async () => [oferta('pending')] }), 'Entrou em promoção'],
    ['oferta started', ml({ ofertasAoVivo: async () => [oferta('started')] }), 'Entrou em promoção'],
    ['inelegível', ml({ elegibilidade: async () => 'Anúncio com atacado não entra no pedido de preço.' }), 'Anúncio com atacado não entra no pedido de preço.'],
    ['insumo ausente', ml({ margemNoPreco: async () => ({ motivo: 'Custo do produto ausente no cadastro.' }) }), 'Custo do produto ausente no cadastro.'],
  ])('%s → motivo', async (_n, m, motivo) => {
    expect(await recalcularPedido(pedido(), deps({ ml: m }))).toEqual({ ok: false, motivo });
  });
  it('margem ≤ 0 → motivo com o número', async () => {
    const r = await recalcularPedido(pedido(), deps({ ml: ml({ margemNoPreco: async () => ({ foto: foto(), margem_pct: -1.5, roas_minimo: null }) }) }));
    expect(r).toEqual({ ok: false, motivo: 'A margem do pedido ficou em -1,5%' });
  });
  it.each([
    ['custo', foto({ custo: 14 }), 'Custo mudou de R$ 13,00 para R$ 14,00'],
    ['frete', foto({ frete: 21.5 }), 'Frete mudou de R$ 20,00 para R$ 21,50'],
    ['comissão', foto({ comissao: 11 }), 'Comissão mudou de R$ 10,80 para R$ 11,00'],
    ['alíquota', foto({ aliquota_pct: 16 }), 'Alíquota mudou de 8% para 16%'],
    ['origem', foto({ origem: 'importado' }), 'Origem mudou de nacional para importado'],
    ['preço do comprador', foto({}, { preco_comprador: 95 }), 'Preço que o comprador paga mudou de R$ 100,00 para R$ 95,00'],
    ['preço base', foto({}, { preco_base: 105 }), 'Preço do anúncio mudou de R$ 100,00 para R$ 105,00'],
    ['cor', foto({ variacao_id: 'V2' }), 'As cores do anúncio mudaram'],
  ])('%s diferente da foto → desatualizado com o que mudou', async (_n, fresca, motivo) => {
    const r = await recalcularPedido(pedido(), deps({ ml: ml({ margemNoPreco: async () => ({ foto: fresca, margem_pct: 25, roas_minimo: 4 }) }) }));
    expect(r).toEqual({ ok: false, motivo });
  });
  it('centavos: diferença abaixo de meio centavo não conta; lido_em e status não contam', async () => {
    const fresca = foto({ custo: 13.001 }, { lido_em: 'outro', status: 'paused' });
    const r = await recalcularPedido(pedido(), deps({ ml: ml({ margemNoPreco: async () => ({ foto: fresca, margem_pct: 25, roas_minimo: 4 }) }) }));
    expect(r.ok).toBe(true);
  });
});

describe('formaDoPreviewOk', () => {
  const p = pedido();
  it('um item elegível com um passo base e os insumos da foto → null', () => {
    expect(formaDoPreviewOk(preview(), p)).toBeNull();
  });
  it('preco_venda sem PRECO (⚪, insumos presentes) → null: a margem do pedido decide', () => {
    expect(formaDoPreviewOk(preview([item({}, cor({ piso: null, semaforo: 'indisponivel', motivo: 'sem_preco_minimo', modo_piso: 'preco_venda' }))]), p)).toBeNull();
  });
  it('liquido sem PRECO (⚪ `sem_custo`, custo presente, sem tarifa) → null: custo e origem iguais bastam', () => {
    expect(formaDoPreviewOk(preview([item({}, cor({ piso: null, comissao_pct: null, comissao_fixa: null, frete: null, aliquota_pct: null,
      liquido: null, semaforo: 'indisponivel', motivo: 'sem_custo' }))]), p)).toBeNull();
  });
  it.each([
    ['par de catálogo', preview([item(), item({ ml_item_id: 'MLB2', par_de: 'MLB1' })])],
    ['linha-par sozinha', preview([item({ par_de: 'MLB9' })])],
    ['fora', preview([item({ situacao: 'fora', passos: null })])],
    ['sem alteração', preview([item({ situacao: 'sem_alteracao' })])],
    ['faixas', preview([item({ passos: [{ tipo: 'base', anterior: 100, alvo: 90, estado: 'pendente' },
      { tipo: 'faixas', anterior: [], alvo: [], config: null, estado: 'pendente' }] })])],
    ['saída de oferta', preview([item({ passos: [{ tipo: 'saida', oferta: oferta('started'), estado: 'pendente' }] })])],
    ['alvo diferente', preview([item({ passos: [{ tipo: 'base', anterior: 100, alvo: 91, estado: 'pendente' }] })])],
    ['preço anterior ≠ preço base da foto', preview([item({ preco_anterior: 101 })])],
    ['atacado da família', { ...preview(), atacado_familias: [{ familia_id: 'F' }] }],
    ['custo diferente', preview([item({}, cor({ custo: 14 }))])],
    ['frete diferente', preview([item({}, cor({ frete: 19 }))])],
    ['comissão diferente', preview([item({}, cor({ comissao_pct: 13 }))])],
    ['alíquota diferente', preview([item({}, cor({ aliquota_pct: 16 }))])],
    ['origem diferente', preview([item({}, cor({ origem: 'importado' }))])],
    ['sem_custo com custo nulo', preview([item({}, cor({ custo: null, piso: null, comissao_pct: null, comissao_fixa: null, frete: null, aliquota_pct: null, semaforo: 'indisponivel', motivo: 'sem_custo' }))])],
    ['sem_custo sem PRECO mas custo diferente', preview([item({}, cor({ custo: 14, piso: null, comissao_pct: null, comissao_fixa: null, frete: null, aliquota_pct: null, semaforo: 'indisponivel', motivo: 'sem_custo' }))])],
    ['tarifa nula sem ser o caso sem PRECO', preview([item({}, cor({ frete: null, comissao_pct: null, motivo: 'erro_tarifa' }))])],
    ['duas cores', preview([item({ avaliacao: { cores: [cor(), cor()], pior: 'verde', tem_vermelho: false, tem_sem_dado: false } })])],
  ])('%s → motivo', (_n, r) => {
    expect(formaDoPreviewOk(r as ReturnType<typeof preview>, p)).toEqual(expect.any(String));
  });
});

describe('abrirPedido (preview_pedido)', () => {
  it('caminho feliz: rascunho ligado ao pedido, definir no preço do pedido, antes/depois e aviso do cupom', async () => {
    const d = deps();
    const r = await abrirPedido('P1', ORG, d);
    expect(d.montarPreview).toHaveBeenCalledWith('MLB1', 90, 'C1');
    expect(d.gravarRascunho).toHaveBeenCalledWith(preview(), 'P1');
    expect(d.fechar).not.toHaveBeenCalled();
    expect(r).toEqual({
      tipo: 'ok', operacao_id: 'OP1', expira_em: '2026-12-05T12:30:00Z', itens: preview().itens,
      pedido: {
        id: 'P1', mlb: 'MLB1', preco_pedido: 90,
        antes: { preco_brl: 100, margem_pct: 30, roas_minimo: 4, detalhe: expect.any(Object) },
        depois: { preco_brl: 90, margem_pct: 25, roas_minimo: 4, detalhe: expect.any(Object) },
        aviso_cupom: expect.stringContaining('cupom'),
      },
    });
  });
  it('"antes" sem número não barra', async () => {
    const m = ml({ margemNoPreco: async (_m, preco) => (preco === 90 ? { foto: foto(), margem_pct: 25, roas_minimo: 4 } : { motivo: 'x' }) });
    const r = await abrirPedido('P1', ORG, deps({ ml: m }));
    expect(r).toMatchObject({ tipo: 'ok', pedido: { antes: { preco_brl: 100, margem_pct: null, roas_minimo: null, detalhe: null }, depois: { detalhe: expect.any(Object) } } });
  });
  it('detalhe "você recebe" nos dois lados e reconcilia com a margem (lucro ÷ preço)', async () => {
    // Fotos coerentes por preço: comissão 12 %, alíquota 8 %, frete 20, custo 13.
    const margem = (preco: number) => ((preco - (preco * 0.12) - preco * 0.08 - 20 - 13) * 100) / preco;
    const fotoEm = (preco: number) => foto({ comissao: preco * 0.12, margem_pct: margem(preco) });
    const m = ml({ margemNoPreco: async (_m, preco) => ({ foto: fotoEm(preco), margem_pct: margem(preco), roas_minimo: 4 }) });
    const r = await abrirPedido('P1', ORG, deps({ ml: m, pedido: pedido({ foto: fotoEm(90) }) }));
    if (r.tipo !== 'ok') throw new Error('esperava ok');
    for (const pt of [r.pedido.antes, r.pedido.depois]) {
      const d = pt.detalhe!;
      expect(d.recebe).toBeCloseTo(pt.preco_brl - d.comissao - d.imposto - d.frete, 6);
      expect(d.lucro).toBeCloseTo(d.recebe - d.custo, 6);
      expect(Math.abs((d.lucro / pt.preco_brl) * 100 - pt.margem_pct!)).toBeLessThan(0.01);
    }
    expect(r.pedido.depois.detalhe).toMatchObject({ imposto: 7.2, frete: 20, custo: 13, aliquota_pct: 8 });
    expect(r.pedido.depois.detalhe!.comissao).toBeCloseTo(10.8, 6);
  });
  it('detalhe usa o líquido exato: sinal do lucro = sinal da margem (R$ 39,90, 11 % + R$ 6, 9 %, frete 24,95, custo 0,97)', async () => {
    const preco = 39.9, comissao = preco * 0.11 + 6, liquido = preco - comissao - 24.95 - (preco * 9) / 100;
    const margem = ((liquido - 0.97) * 100) / preco;
    const f = foto({ custo: 0.97, comissao, frete: 24.95, aliquota_pct: 9, margem_pct: margem, liquido });
    const m = ml({ margemNoPreco: async () => ({ foto: f, margem_pct: margem, roas_minimo: 4 }) });
    const r = await abrirPedido('P1', ORG, deps({ ml: m, pedido: pedido({ foto: f, preco_pedido: preco }), preview: preview([item({ preco, preco_anterior: 100, passos: [{ tipo: 'base', anterior: 100, alvo: preco, estado: 'pendente' }] }, cor({ custo: 0.97, comissao_pct: 11, comissao_fixa: 6, aliquota_pct: 9, frete: 24.95 }))]) }));
    if (r.tipo !== 'ok') throw new Error('esperava ok: ' + JSON.stringify(r));
    expect(Math.sign(r.pedido.depois.detalhe!.lucro)).toBe(Math.sign(margem));
    expect(r.pedido.depois.detalhe!.lucro).toBeCloseTo(liquido - 0.97, 12);
  });
  it('custo diferente da foto → desatualizado, nada gravado em operacoes_massa', async () => {
    const d = deps({ ml: ml({ margemNoPreco: async () => ({ foto: foto({ custo: 14 }), margem_pct: 25, roas_minimo: 4 }) }) });
    const r = await abrirPedido('P1', ORG, d);
    expect(d.fechar).toHaveBeenCalledWith(ORG, 'P1', 'desatualizado', 'Custo mudou de R$ 13,00 para R$ 14,00');
    // O preview é lido em paralelo (só leitura), mas nada é gravado.
    expect(d.gravarRascunho).not.toHaveBeenCalled();
    expect(r).toEqual({ tipo: 'fechado', estado: 'desatualizado', motivo: 'Custo mudou de R$ 13,00 para R$ 14,00' });
  });
  it('oferta pending (mesmo com o preço acima) → desatualizado', async () => {
    const d = deps({ ml: ml({ ofertasAoVivo: async () => [oferta('pending')] }) });
    expect(await abrirPedido('P1', ORG, d)).toEqual({ tipo: 'fechado', estado: 'desatualizado', motivo: 'Entrou em promoção' });
    expect(d.gravarRascunho).not.toHaveBeenCalled();
  });
  it('preview com faixas ou par → desatualizado, nada gravado', async () => {
    for (const pv of [preview([item(), item({ ml_item_id: 'MLB2', par_de: 'MLB1' })]),
      preview([item({ passos: [{ tipo: 'base', anterior: 100, alvo: 90, estado: 'pendente' }, { tipo: 'faixas', anterior: [], alvo: [], config: null, estado: 'pendente' }] })])]) {
      const d = deps({ preview: pv });
      expect(await abrirPedido('P1', ORG, d)).toMatchObject({ tipo: 'fechado', estado: 'desatualizado' });
      expect(d.gravarRascunho).not.toHaveBeenCalled();
    }
  });
  it('preview recusado → desatualizado com o erro', async () => {
    const d = deps({ preview: { ok: false, erro: 'Anúncio não encontrado nesta organização' } });
    expect(await abrirPedido('P1', ORG, d)).toMatchObject({ tipo: 'fechado', estado: 'desatualizado', motivo: 'Anúncio não encontrado nesta organização' });
  });
  it('portão falha → cancelado com o motivo; as leituras adiantadas não decidem nem gravam', async () => {
    // Recálculo e preview leem em paralelo e até falham: o motivo é o do portão, como na ordem antiga.
    const d = deps({
      modulo: false, ml: ml({ ofertasAoVivo: async () => [oferta('started')], margemNoPreco: async () => { throw new Error('x'); } }),
      preview: { ok: false, erro: 'outro' },
    });
    expect(await abrirPedido('P1', ORG, d)).toEqual({ tipo: 'fechado', estado: 'cancelado', motivo: 'O acesso de agentes está desligado nesta loja' });
    expect(d.fechar).toHaveBeenCalledTimes(1);
    expect(d.fechar).toHaveBeenCalledWith(ORG, 'P1', 'cancelado', expect.stringMatching(/agentes/));
    expect(d.gravarRascunho).not.toHaveBeenCalled();
  });
  it('MLB fora do cadastro ou de outra conta: nenhuma outra leitura no ML, fecha com o motivo dos portões', async () => {
    const ofertasAoVivo = vi.fn(async () => []), elegibilidade = vi.fn(async () => null), margemNoPreco = vi.fn();
    const d = deps({ ml: ml({ doVendedor: async () => false, ofertasAoVivo, elegibilidade, margemNoPreco }) });
    expect(await abrirPedido('P1', ORG, d)).toMatchObject({ tipo: 'fechado', estado: 'cancelado', motivo: expect.stringMatching(/conta/) });
    for (const fn of [ofertasAoVivo, elegibilidade, margemNoPreco, d.montarPreview]) expect(fn).not.toHaveBeenCalled();
  });
  it('vendedor não confirmado mas portão anterior falha: o motivo é o do portão anterior', async () => {
    const d = deps({ modulo: false, ml: ml({ doVendedor: async () => { throw new Error('ML 429 em /items'); } }) });
    expect(await abrirPedido('P1', ORG, d)).toMatchObject({ estado: 'cancelado', motivo: expect.stringMatching(/agentes/) });
    expect(d.montarPreview).not.toHaveBeenCalled();
  });
  it('ordem do motivo mantida: ofertas antes de elegibilidade e margem, mesmo com tudo em paralelo', async () => {
    const d = deps({ ml: ml({
      ofertasAoVivo: async () => { await new Promise((r) => setTimeout(r, 5)); return [oferta('pending')]; },
      elegibilidade: async () => 'Anúncio com mais de uma cor não entra no pedido de preço.',
      margemNoPreco: async () => { throw new Error('não deveria decidir'); },
    }) });
    expect(await abrirPedido('P1', ORG, d)).toEqual({ tipo: 'fechado', estado: 'desatualizado', motivo: 'Entrou em promoção' });
  });
  it('erro de leitura depois de um motivo anterior não sobe (como antes, a leitura nem decidia)', async () => {
    const d = deps({ ml: ml({ elegibilidade: async () => 'fora', margemNoPreco: async () => { throw new Error('boom'); } }) });
    expect(await abrirPedido('P1', ORG, d)).toEqual({ tipo: 'fechado', estado: 'desatualizado', motivo: 'fora' });
  });
  it('vencido → expirado', async () => {
    const d = deps({ pedido: pedido({ expira_em: '2026-12-05T11:59:59Z' }) });
    expect(await abrirPedido('P1', ORG, d)).toEqual({ tipo: 'fechado', estado: 'expirado', motivo: 'Pedido vencido (24 h)' });
    expect(d.fechar).toHaveBeenCalledWith(ORG, 'P1', 'expirado', 'Pedido vencido (24 h)');
  });
  it('não pendente → fechado sem escrita; inexistente → nao_encontrado', async () => {
    const d = deps({ pedido: pedido({ estado: 'recusado', motivo: 'caro' }) });
    expect(await abrirPedido('P1', ORG, d)).toEqual({ tipo: 'fechado', estado: 'recusado', motivo: 'caro' });
    expect(d.fechar).not.toHaveBeenCalled();
    expect(await abrirPedido('P1', 'O2', deps())).toEqual({ tipo: 'nao_encontrado' });
  });
});

describe('aprovarPedido', () => {
  const args = { pedidoId: 'P1', operacaoId: 'OP1', userId: 'U1', confirmacoes: [] };
  it('ok → publica a operação do rascunho', async () => {
    const d = deps();
    expect(await aprovarPedido(args, ORG, d)).toEqual({ publicar: 'OP1' });
    expect(d.aprovar).toHaveBeenCalledWith(ORG, 'P1', 'OP1', 'U1', []);
  });
  it('repetido (ja_aprovado) → a mesma operação gravada no pedido', async () => {
    const d = deps({ aprovar: ['ja_aprovado'] });
    expect(await aprovarPedido({ ...args, operacaoId: 'OP2' }, ORG, d)).toEqual({ publicar: 'OP_ANTIGA' });
  });
  it('portão falha → cancelado, RPC não chamada', async () => {
    const d = deps({ criador: false });
    expect(await aprovarPedido(args, ORG, d)).toMatchObject({ status: 409, corpo: { erro: expect.stringMatching(/administrador/) } });
    expect(d.fechar).toHaveBeenCalledWith(ORG, 'P1', 'cancelado', expect.any(String));
    expect(d.aprovar).not.toHaveBeenCalled();
  });
  it('produto sem PRECO: aprovação exige sem_dado (mapeado como no confirmar), sem bloquear o pedido', async () => {
    const d = deps({ aprovar: ['confirmacao_faltando:MLB1'] });
    expect(await aprovarPedido(args, ORG, d)).toEqual({ status: 400, corpo: { erro: MSG_CONFIRMAR_RISCO, itens: [{ ml_item_id: 'MLB1', motivo: MSG_CONFIRMAR_RISCO }] } });
    expect(d.fechar).not.toHaveBeenCalled();
  });
  it.each([
    ['rascunho_expirado', 400, MSG_EXPIRADO],
    ['expirado', 409, 'O pedido venceu (24 h) sem decisão.'],
    ['cancelado', 409, 'O pedido foi cancelado.'],
    ['recusado', 409, 'O pedido já foi recusado.'],
    ['operacao_invalida', 400, 'Este preview não é o do pedido — abra o pedido de novo.'],
    ['nao_encontrado', 404, 'Pedido não encontrado.'],
    // Aprovador rebaixado ou desativado entre a autenticação e a RPC (F1).
    ['sem_permissao', 403, 'Só administradores aprovam pedidos de agentes.'],
  ])('%s → %s', async (r, status, erro) => {
    expect(await aprovarPedido(args, ORG, deps({ aprovar: [r] }))).toEqual({ status, corpo: { erro } });
  });
  it('pedido inexistente → 404 sem RPC', async () => {
    const d = deps({ pedido: null });
    expect(await aprovarPedido(args, ORG, d)).toEqual({ status: 404, corpo: { erro: 'Pedido não encontrado.' } });
    expect(d.aprovar).not.toHaveBeenCalled();
  });
  it('mensagem de 403 fixa', () => {
    expect(MSG_SO_ADMIN_PEDIDO).toBe('Só administradores aprovam pedidos de agentes.');
  });
});
