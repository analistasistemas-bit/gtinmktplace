// Resultado por item / pedido / carrinho da notificação gerencial (ADR-0190 D-2/D-5).
// Porta fiel de `agruparPorPedido` (src/lib/pedidos-faturamento.ts) + `cascataDoPedido`
// (src/lib/cascata-pedido.ts): o "Lucro" do Telegram é o "Lucro (do pedido)" da tela, ao centavo.
// Única diferença deliberada: item faturável sem alíquota resolvida fica SEM lucro (a tela usa imposto 0).
// Todo consumidor (carrinho, período, top, atenção) lê só `item.lucro` — nenhuma conta nova aqui.
import { ehFaturavel, impostoDoItem, perdasDeDevolucao, ratearLiquidoPorFrete, ratearPorValor, valorDoItem } from '../../platform-admin/sales-summary.ts';
import { montarAliquotaResolver, montarCustoResolver, montarPesoResolver } from '../../platform-admin/sales-costs.ts';
import type { ContextoCalculo } from '../../platform-admin/metrics-repository.ts';
import type { Venda } from '../../platform-admin/sales-types.ts';
import { calcularSemaforo } from '../../preco/semaforo.ts';
import type { PisoPlanilha } from '../../preco/tipo-piso.ts';

const round2 = (v: number): number => Math.round(v * 100) / 100;

export type MotivoSemLucro = 'sem_custo' | 'frete_nao_lido' | 'aliquota_nao_confirmada';

export interface ResultadoItem {
  orderId: number;
  packChave: string;
  codigo: string | null;
  titulo: string | null;
  quantidade: number;
  /** `valorDoItem` (unit_price × qtd − cupom do vendedor). */
  venda: number;
  /** Fatia do líquido do pedido ANTES do imposto (a tela guarda `liquido − imposto` no item). */
  liquido: number;
  imposto: number;
  impostoOk: boolean;
  custo: number | null;
  custoEstimado: boolean;
  faturavel: boolean;
  freteNaoLido: boolean;
  lucro: number | null;
  /** Fatia do frete perdido em devolução total (ADR-0231); só presente quando > 0. Entra no lucro do período. */
  perda?: number;
  /** Venda de kit criado no PubliAI (`kit_item_id`); só presente quando true. No preco_venda nunca vira 🟡 (ADR-0212 E14). */
  kit?: true;
}

/** Porta de `agruparPorPedido`, item a item. */
export function resultadoPorItem(vendas: Venda[], ctx: ContextoCalculo): ResultadoItem[] {
  const custoResolver = montarCustoResolver(ctx.maps);
  // espelha metrics-repository.ts `summarize`: sem config confirmada, nenhum resolver de alíquota.
  const aliquotaResolver = ctx.configOk ? montarAliquotaResolver(ctx.maps, ctx.rates) : undefined;
  const rateio = ratearLiquidoPorFrete(vendas, montarPesoResolver(ctx.maps));
  // espelha pedidos-faturamento.ts:142
  const liquidoMembro = (v: Venda) => (ehFaturavel(v.status) ? rateio.get(v.id)?.liquido ?? v.liquido ?? 0 : 0);

  const grupos = new Map<string, Venda[]>();
  for (const v of vendas) {
    const chave = String(v.pack_id ?? v.order_id);
    const g = grupos.get(chave);
    if (g) g.push(v); else grupos.set(chave, [v]);
  }

  const perdas = perdasDeDevolucao(vendas);
  const out: ResultadoItem[] = [];
  for (const [chave, membros] of grupos) {
    membros.sort((a, b) => a.order_id - b.order_id);
    const liquido = round2(membros.reduce((s, v) => s + liquidoMembro(v), 0));
    const itensFlat = membros.flatMap((v) => v.itens.map((it) => ({ it, v, faturavel: ehFaturavel(v.status) })));
    const valorItensFaturaveis = itensFlat
      .filter(({ faturavel }) => faturavel)
      .reduce((s, { it }) => s + valorDoItem(it), 0);
    const liqItens = itensFlat.map(({ it, faturavel }) => (faturavel && valorItensFaturaveis > 0
      ? round2((liquido * valorDoItem(it)) / valorItensFaturaveis)
      : 0));
    const perdaItens = membros.flatMap((v) => (perdas.has(v.id)
      ? ratearPorValor(perdas.get(v.id)!, v.itens.map((it) => valorDoItem(it))) : v.itens.map(() => 0)));
    let idxMaior = -1;
    itensFlat.forEach(({ it, faturavel }, i) => {
      if (faturavel && (idxMaior < 0 || valorDoItem(it) > valorDoItem(itensFlat[idxMaior].it))) idxMaior = i;
    });
    // diverge de pedidos-faturamento.ts:190 (de propósito): lá, com a base dos itens zerada (cupom do
    // vendedor = valor dos itens) as fatias ficam 0, mas o pedido segue com o líquido inteiro
    // (frete/comissão ainda devidos) e a cascata desconta. Sem a trava `valorItensFaturaveis > 0`,
    // o resíduo (= líquido inteiro) cai no 1º item faturável e o Σ dos itens bate com a cascata.
    if (idxMaior >= 0) {
      liqItens[idxMaior] = round2(liqItens[idxMaior] + liquido - liqItens.reduce((s, x) => s + x, 0));
    }

    itensFlat.forEach(({ it, v, faturavel }, i) => {
      // espelha pedidos-faturamento.ts:122 (custoDoItem; o resolver já prefere custo_congelado)
      const unit = custoResolver(it);
      const custo = unit != null && unit > 0 ? round2(unit * it.quantity) : null;
      // Data da venda de ESTE pedido (não a do 1º do pack): a alíquota vigente muda no tempo (ADR-0208).
      const dataVenda = v.date_closed ?? v.date_created;
      const imposto = faturavel ? impostoDoItem(it, aliquotaResolver, v.uf, dataVenda) : 0;
      // diverge de pedidos-faturamento.ts:200 (de propósito): lá alíquota null vira imposto 0 e o
      // pedido segue com lucro; aqui o item fica sem lucro e o carrinho cai em `aliquota_nao_confirmada`.
      const impostoOk = ctx.configOk && aliquotaResolver != null && aliquotaResolver(it, v.uf, dataVenda) != null;
      // Frete do envio não lido ainda (shipping_id sem frete_vendedor): o líquido gravado não o desconta.
      const freteNaoLido = v.frete_vendedor == null && v.shipping_id != null;
      const liq = liqItens[i];
      out.push({
        orderId: v.order_id, packChave: chave, codigo: it.codigo, titulo: it.titulo, quantidade: it.quantity,
        venda: round2(valorDoItem(it)), liquido: liq, imposto, impostoOk, custo,
        custoEstimado: custo != null && it.custo_congelado == null, faturavel, freteNaoLido,
        // espelha cascata-pedido.ts:46 (margem = liquido − custo, com liquido já sem imposto)
        lucro: faturavel && impostoOk && custo != null && !freteNaoLido ? round2(liq - imposto - custo) : null,
        ...(perdaItens[i] > 0 ? { perda: perdaItens[i] } : {}),
        ...(v.kit_item_id != null ? { kit: true as const } : {}),
      });
    });
  }
  return out;
}

export interface ResultadoCarrinho {
  venda: number;
  itens: number;
  lucro: number | null;
  motivo: MotivoSemLucro | null;
  margemSobreVenda: number | null;
  markup: number | null;
  prejuizos: { titulo: string; valor: number }[];
  semCusto: string[];
}

/** Frete de devolução total (ADR-0231): está em itens NÃO faturáveis, então some de quem filtra antes de somar. */
export const somaPerda = (itens: ResultadoItem[]) => itens.reduce((s, it) => s + (it.perda ?? 0), 0);

const nomeItem = (it: ResultadoItem) => it.titulo ?? it.codigo ?? '';

/** Lucro do carrinho = Σ lucro dos itens faturáveis; vazio com motivo se algum item não fecha. */
export function resultadoCarrinho(itens: ResultadoItem[], configOk: boolean): ResultadoCarrinho {
  const fat = itens.filter((it) => it.faturavel);
  // `venda` = Σ valorDoItem; a tela (cascata-pedido.ts) usa brutoFaturavel = Σ (total_amount − cupom).
  // Iguais quando total_amount − cupom da order = Σ valorDoItem dos itens dela (paridade testada).
  const venda = round2(fat.reduce((s, it) => s + it.venda, 0));
  const motivo: MotivoSemLucro | null = !configOk || fat.some((it) => !it.impostoOk) ? 'aliquota_nao_confirmada'
    : fat.some((it) => it.freteNaoLido) ? 'frete_nao_lido'
    : fat.some((it) => it.custo == null) ? 'sem_custo'
    : null;
  const lucro = motivo == null && fat.length > 0 ? round2(fat.reduce((s, it) => s + (it.lucro ?? 0), 0) - somaPerda(itens)) : null;
  const custo = fat.reduce((s, it) => s + (it.custo ?? 0), 0);
  return {
    venda,
    itens: fat.length,
    lucro,
    motivo,
    margemSobreVenda: lucro != null && venda > 0 ? lucro / venda : null,
    markup: lucro != null && custo > 0 ? lucro / custo : null,
    prejuizos: fat.filter((it) => it.lucro != null && it.lucro < 0).map((it) => ({ titulo: nomeItem(it), valor: it.lucro! })),
    semCusto: fat.filter((it) => it.custo == null).map(nomeItem),
  };
}

export interface LucroPeriodo {
  lucro: number | null;
  motivo: 'aliquota_nao_confirmada' | null;
  pctVendaComLucro: number;
  vendaSemCusto: number;
  /** Venda faturável de itens com custo mas sem alíquota resolvida (fora do lucro por imposto). */
  vendaSemImposto: number;
  vendaCustoEstimado: number;
  pedidosFreteNaoLido: number;
  markup: number | null;
  /** ADR-0193 (relatório mensal): base da cobertura e do markup, do MESMO conjunto de itens. */
  vendaFaturavel: number;
  vendaComLucro: number;
  custoComLucro: number;
  itensComLucro: number;
  /** Itens faturáveis sem lucro calculável (inclui item de faturamento zero). */
  itensSemLucro: number;
  /** Venda dos itens com custo e alíquota, mas frete do envio ainda não lido. */
  vendaFreteNaoLido: number;
}

/** Lucro de período = Σ dos itens com lucro calculável, com a cobertura para a linha de rodapé. */
export function lucroDoPeriodo(itens: ResultadoItem[], configOk: boolean): LucroPeriodo {
  const fat = itens.filter((it) => it.faturavel);
  const comLucro = fat.filter((it) => it.lucro != null);
  const soma = (xs: ResultadoItem[], f: (it: ResultadoItem) => number) => round2(xs.reduce((s, it) => s + f(it), 0));
  const vendaTotal = soma(fat, (it) => it.venda);
  const lucro = round2(soma(comLucro, (it) => it.lucro!) - somaPerda(itens));
  const custo = soma(comLucro, (it) => it.custo!);
  return {
    lucro: configOk ? lucro : null,
    motivo: configOk ? null : 'aliquota_nao_confirmada',
    pctVendaComLucro: vendaTotal > 0 ? soma(comLucro, (it) => it.venda) / vendaTotal : 0,
    vendaSemCusto: soma(fat.filter((it) => it.custo == null), (it) => it.venda),
    vendaSemImposto: soma(fat.filter((it) => it.custo != null && !it.impostoOk), (it) => it.venda),
    vendaCustoEstimado: soma(fat.filter((it) => it.custo != null && it.custoEstimado), (it) => it.venda),
    pedidosFreteNaoLido: new Set(fat.filter((it) => it.freteNaoLido).map((it) => it.packChave)).size,
    markup: configOk && custo > 0 ? lucro / custo : null,
    vendaFaturavel: vendaTotal,
    vendaComLucro: soma(comLucro, (it) => it.venda),
    custoComLucro: custo,
    itensComLucro: comLucro.length,
    itensSemLucro: fat.length - comLucro.length,
    vendaFreteNaoLido: soma(fat.filter((it) => it.custo != null && it.impostoOk && it.freteNaoLido), (it) => it.venda),
  };
}

/** Top N produtos por lucro (só itens com lucro calculável; grupo com lucro ≤ 0 fica de fora), agrupados por código (ou título). */
export function topPorLucro(itens: ResultadoItem[], n: number): { titulo: string; lucro: number }[] {
  const porChave = new Map<string, { titulo: string; lucro: number }>();
  for (const it of itens) {
    if (it.lucro == null && !it.perda) continue;
    const chave = it.codigo ?? it.titulo ?? '';
    const acc = porChave.get(chave) ?? { titulo: nomeItem(it), lucro: 0 };
    acc.lucro += (it.lucro ?? 0) - (it.perda ?? 0);
    porChave.set(chave, acc);
  }
  return [...porChave.values()]
    .map((t) => ({ titulo: t.titulo, lucro: round2(t.lucro) }))
    .filter((t) => t.lucro > 0)
    .sort((a, b) => b.lucro - a.lucro)
    .slice(0, n);
}

/** Ordem asc com null por último (desempate determinístico). */
const cmpNulo = (a: string | null, b: string | null) =>
  a === b ? 0 : a == null ? 1 : b == null ? -1 : a < b ? -1 : 1;

export interface PrejuizoSku { codigo: string | null; titulo: string | null; valor: number; vendas: number }

/** Itens que pedem atenção: abaixo do piso, prejuízo (semáforo ADR-0020 por unidade) e sem custo. `prejuizos` nomeia os vermelhos por SKU (ou título). */
export function contarAtencao(
  itens: ResultadoItem[], pisoPorCodigo: Map<string, number>, modo: PisoPlanilha = 'liquido',
): { abaixoMinimo: number; prejuizo: number; semCusto: number; prejuizos: PrejuizoSku[]; abaixos: PrejuizoSku[] } {
  let abaixoMinimo = 0, prejuizo = 0, semCusto = 0;
  type Acc = { codigo: string | null; titulo: string | null; valor: number; pedidos: Set<number> };
  const vermelhos = new Map<string, Acc>();
  const amarelos = new Map<string, Acc>();
  const acumular = (grupos: Map<string, Acc>, it: ResultadoItem, lucro: number) => {
    // Espaços de chave separados: código, título e "sem identificação" nunca colidem.
    // Vazio/só espaços = ausente.
    const codigo = it.codigo?.trim() || null;
    const titulo = it.titulo?.trim() || null;
    const chave = codigo != null ? `c:${codigo}` : titulo != null ? `t:${titulo}` : 's:';
    const acc = grupos.get(chave) ?? { codigo, titulo, valor: 0, pedidos: new Set<number>() };
    acc.valor += lucro;
    acc.pedidos.add(it.orderId);
    grupos.set(chave, acc);
  };
  for (const it of itens) {
    if (!it.faturavel) continue;
    if (it.custo == null) { semCusto++; continue; }
    if (it.lucro == null) continue;
    // ponytail: sem piso cadastrado, piso 0 — só o prejuízo conta (liquido ≥ 0 nunca é "abaixo").
    const piso = (it.codigo != null ? pisoPorCodigo.get(it.codigo) : undefined) ?? 0;
    // preco_venda: régua em centavos do total (venda × qtd · PRECO), sem divisão — 95,05 ÷ 5 < 19,01 em ponto flutuante.
    const pv = modo === 'preco_venda';
    const s = calcularSemaforo((it.liquido - it.imposto) / it.quantidade, pv ? Math.round(piso * 100) * it.quantidade : piso,
      it.custo / it.quantidade, pv ? { modo, preco: Math.round(it.venda * 100) } : undefined);
    if (s === 'vermelho') { prejuizo++; acumular(vermelhos, it, it.lucro); }
    else if (s === 'amarelo' && !(pv && it.kit)) { abaixoMinimo++; acumular(amarelos, it, it.lucro); }
  }
  // Menor lucro primeiro (o pior); empate por código e título.
  const lista = (grupos: Map<string, Acc>): PrejuizoSku[] => [...grupos.values()]
    .map((p) => ({ codigo: p.codigo, titulo: p.titulo, valor: round2(p.valor), vendas: p.pedidos.size }))
    .sort((a, b) => a.valor - b.valor || cmpNulo(a.codigo, b.codigo) || cmpNulo(a.titulo, b.titulo));
  return { abaixoMinimo, prejuizo, semCusto, prejuizos: lista(vermelhos), abaixos: lista(amarelos) };
}
