// E6b (ADR-0094): seleção e aplicação da baixa de estoque de uma venda paga.
// A venda é sagrada — nada aqui pode derrubar o sync-venda; o chamador envolve em try/catch.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { resolverOrigemEstoque } from './kit.ts';
import { resumirErro } from './infra-transitoria.ts';
import { classificarItensKit, gravarIdentidades } from '../kit-variacao/venda.ts';
import type { Logistica } from '../ml/full.ts';

export interface ItemVendaBaixa {
  codigo: string | null;
  quantity: number;
  ml_item_id?: string | null;
  /** ADR-0200: parte da identidade do item vendido (`kit_venda_identidade`). */
  variation_id?: number | string | null;
  titulo?: string | null;
}
export interface BaixaSelecionada { codigo: string; quantity: number }

/** Filtra itens sem SKU ou sem quantidade e agrega o mesmo SKU repetido no pedido. */
export function selecionarBaixas(itens: ItemVendaBaixa[]): BaixaSelecionada[] {
  const porCodigo = new Map<string, number>();
  for (const i of itens) {
    if (!i.codigo || i.quantity <= 0) continue;
    porCodigo.set(i.codigo, (porCodigo.get(i.codigo) ?? 0) + i.quantity);
  }
  return [...porCodigo].map(([codigo, quantity]) => ({ codigo, quantity }));
}

/**
 * Itens de venda paga que NÃO dá para baixar por falta de SKU resolvido.
 *
 * Incidente 2026-08-11: 12 unidades do NIVEA venderam na org DSA sem baixar nada, e sem deixar
 * rastro — `selecionarBaixas` descartava o item calado e nem o motivo de diagnóstico
 * `venda_sku_nao_encontrado` (que já existia no ledger, com 0 linhas em todo o banco) era
 * gravado. Um saldo que não desce é indistinguível de um produto que não vendeu.
 */
export function selecionarSemSku(itens: ItemVendaBaixa[]): ItemVendaBaixa[] {
  return itens.filter((i) => !i.codigo && i.quantity > 0);
}

/** Referência de idempotência do diagnóstico. Um por (pedido, item externo). */
export function refSemSku(canal: string, orderId: string | number, mlItemId: string | null): string {
  return `venda_sem_sku:${canal}:${orderId}:${mlItemId ?? 'sem-item'}`;
}

/** Referência de idempotência da baixa. Canal-agnóstica por construção. */
export function refBaixa(canal: string, orderId: string | number, codigo: string): string {
  return `${canal}:${orderId}:${codigo}`;
}

/** Movimento aplicado cujo push ao QStash ainda não foi confirmado (outbox no ledger). */
export interface MovimentoPendente {
  id: string;
  codigoPai: string;
  /** Intenção gravada no movimento. NUNCA fornecida pelo chamador. */
  canalOrigem: string | null;
  /** ADR-0111 — o movimento AUMENTA saldo (entrada, estorno). Habilita a reativação do anúncio. */
  reposicao: boolean;
  /**
   * SKU ao qual ESTE push deve se limitar, ou null para o produto inteiro (o normal).
   * Preenchido só na entrada do fluxo "Adicionar variação" (`referencia_externa` `addvar:…`):
   * o saldo da cor nova não pode arrastar as cores que já estão no anúncio — ver o campo `skus`
   * de `SincronizarEstoqueJob`.
   */
  skuRestrito: string | null;
}

export interface ResultadoBaixaVenda {
  /** Movimentos com push ainda não entregue ao QStash (outbox no ledger). */
  pendentesDePush: MovimentoPendente[];
  /** Venda pediu mais do que havia, mas ainda existia saldo (>0). Alerta por pedido. */
  vendaAcimaSaldo: Array<{
    codigo: string; pedido: number; anterior: number; aplicado: number;
    /** `codigo_pai` do kit quando a venda foi de kit; null em venda direta (ADR-0151). */
    kitCodigoPai: string | null;
    multiplicador: number;
  }>;
  /** ML vendeu com PubliAI já em zero. Dedupe por SKU/dia no caller. */
  desyncMl: Array<{
    codigo: string; pedido: number;
    /** `codigo_pai` do kit quando a venda foi de kit; null em venda direta (ADR-0151). */
    kitCodigoPai: string | null;
    multiplicador: number;
  }>;
  /** RPCs que erraram. Nunca vazio em silêncio: o chamador notifica. */
  falhas: Array<{ codigo: string; mensagem: string }>;
  /** Itens da venda paga que ficaram SEM baixa por não ter SKU resolvido. */
  semSku: Array<{ titulo: string | null; mlItemId: string | null; quantidade: number }>;
  /** SKUs que vieram no pedido mas não existem no catálogo — a RPC recusa e nada é baixado. */
  skuDesconhecido: Array<{ codigo: string; quantidade: number }>;
  /** ADR-0200: itens sem identidade e com leitura incerta, sem prova de serem comuns. Não baixados; repetir. */
  adiados: ItemVendaBaixa[];
  /** ADR-0200: resolução desta execução diferente da identidade gravada. A baixa seguiu pela identidade. */
  divergentes: Array<{ mlItemId: string; resolvido: string; identidade: string }>;
  /** Itens pagos sem SKU desta execução, gravado ou não o diagnóstico (`semSku` só lista os gravados). */
  semCodigo: ItemVendaBaixa[];
  /** ADR-0223: logística do envio desconhecida, nada baixou. O chamador grava a obrigação durável. */
  aguardandoLogistica: boolean;
}

/**
 * Classifica o resultado da baixa de estoque em relação ao saldo:
 * - 'ok': quantidade aplicada atendeu todo o pedido (inclusive última unidade disponível).
 * - 'desync': ML vendeu com estoque já zerado no PubliAI (estoque_anterior === 0).
 * - 'parcial': venda pediu mais do que havia, mas ainda existia saldo (> 0).
 */
export function classificarBaixaSemSaldo(
  r: { estoque_anterior?: number; quantidade_aplicada?: number; quantidade_pedida?: number },
  pedidoFallback: number,
): 'ok' | 'parcial' | 'desync' {
  const pedida = r.quantidade_pedida ?? pedidoFallback;
  const aplicada = r.quantidade_aplicada ?? (r.estoque_anterior !== undefined ? Math.min(Math.max(0, r.estoque_anterior), pedida) : pedida);
  if (aplicada >= pedida) return 'ok';
  if ((r.estoque_anterior ?? 0) === 0) return 'desync';
  return 'parcial';
}

export async function registrarBaixaVenda(
  admin: SupabaseClient,
  p: { orgId: string; canal: string; orderId: string | number; itens: ItemVendaBaixa[]; logistica: Logistica },
  /** ADR-0200: org com o módulo `kit_variacao`. `incerto` = catálogo ou GTIN lidos pela metade. Ausente = como hoje. */
  opts: { kit?: { incerto: boolean } } = {},
): Promise<ResultadoBaixaVenda> {
  // ADR-0223: só logística própria debita. Full: o estoque é do ML. Desconhecida: o chamador grava a obrigação
  // durável e a reconciliação refaz com o envio relido. Antes de qualquer leitura ou escrita.
  if (p.logistica !== 'propria') {
    return {
      pendentesDePush: [], vendaAcimaSaldo: [], desyncMl: [], falhas: [], semSku: [], skuDesconhecido: [],
      adiados: [], divergentes: [], semCodigo: [], aguardandoLogistica: p.logistica !== 'fulfillment',
    };
  }
  let adiados: ItemVendaBaixa[] = [];
  let divergentes: ResultadoBaixaVenda['divergentes'] = [];

  // Decisão do Diego (08/12/2026): item que numa execução ANTERIOR virou "venda sem SKU" não baixa
  // depois que o anúncio é vinculado — o aviso mandou ajustar à mão, e a baixa tardia descontaria 2×.
  // Lido ANTES de gravar o diagnóstico desta execução e antes da identidade do kit (revisão Grok).
  // ponytail: a ref não tem variation_id; uma linha irmã (mesmo item, com código desde o início) que
  // cair aqui já foi baixada na 1ª execução (refBaixa idempotente) — só perderia a baixa se aquela
  // 1ª tentativa tivesse falhado. Ref por variação exige migrar as refs gravadas.
  const jaSemSku = await lerJaSemSku(admin, p);
  if (jaSemSku === null) {
    const falhas = selecionarBaixas(p.itens).map((b) => ({ codigo: b.codigo, mensagem: 'ler venda_sem_sku falhou' }));
    return { pendentesDePush: await lerPushPendente(admin, p.orgId), vendaAcimaSaldo: [], desyncMl: [], falhas, semSku: [], skuDesconhecido: [], adiados, divergentes, semCodigo: selecionarSemSku(p.itens), aguardandoLogistica: false };
  }
  if (jaSemSku.size > 0) {
    console.log('baixa_pulada_venda_sem_sku', { orderId: p.orderId, itens: [...jaSemSku] });
    p = { ...p, itens: p.itens.filter((i) => !(i.codigo && jaSemSku.has(refSemSku(p.canal, p.orderId, i.ml_item_id ?? null)))) };
  }

  if (opts.kit) {
    // Identidade estável por item: a primeira baixa grava o SKU, as seguintes usam o gravado. Leitura falha:
    // nada baixa nesta execução (o chamador repete), nunca uma referência nova.
    try {
      const c = await classificarItensKit(admin, { ...p, incerto: opts.kit.incerto });
      adiados = c.incertos;
      divergentes = c.divergentes;
      p = { ...p, itens: await gravarIdentidades(admin, { ...p, itens: c.certos }) };
    } catch (e) {
      console.error('kit_identidade_falhou', p.orderId, String(e));
      adiados = p.itens.filter((i) => i.quantity > 0);
      p = { ...p, itens: [] };
    }
  }

  // O diagnóstico do que NÃO dá para baixar vem primeiro e roda mesmo quando não há nenhuma
  // baixa possível — era exatamente esse o caminho que saía calado.
  const semSku = await registrarVendaSemSku(admin, p);

  const baixas = selecionarBaixas(p.itens);
  if (baixas.length === 0) {
    return { pendentesDePush: [], vendaAcimaSaldo: [], desyncMl: [], falhas: [], semSku, skuDesconhecido: [], adiados, divergentes, semCodigo: selecionarSemSku(p.itens), aguardandoLogistica: false };
  }

  const vendaAcimaSaldo: ResultadoBaixaVenda['vendaAcimaSaldo'] = [];
  const desyncMl: ResultadoBaixaVenda['desyncMl'] = [];
  const falhas: Array<{ codigo: string; mensagem: string }> = [];
  const skuDesconhecido: Array<{ codigo: string; quantidade: number }> = [];

  // O SKU vendido pode ser de um kit vinculado (ADR-0151 D-6): nesse caso quem tem saldo é a
  // BASE, e cada unidade de venda consome N unidades dela. Sem esta resolução, `baixar_estoque`
  // acha a linha do próprio kit (saldo 0) e aplica delta 0 em silêncio — a base nunca desce.
  for (const b of baixas) {
    const origem = await resolverOrigemEstoque(admin, p.orgId, b.codigo);
    // Origem não resolvida NÃO baixa: baixar no SKU do kit (saldo 0) grava movimento de
    // quantidade 0 e queima a referência de idempotência para sempre — o modo de falha do
    // incidente de 2026-09-08. Sem movimento, o próximo webhook do pedido retenta.
    if (origem.erro) {
      falhas.push({ codigo: b.codigo, mensagem: origem.erro });
      continue;
    }
    // A REFERÊNCIA continua no SKU VENDIDO, nunca no da base: `estornar_estoque` procura o
    // movimento só por `referencia_externa` e repõe na variação resolvida a partir do `codigo`
    // GRAVADO no movimento. Trocar a ref faria venda e estorno nunca se encontrarem.
    const ref = refBaixa(p.canal, p.orderId, b.codigo);
    const args = {
      p_org: p.orgId,
      p_codigo: origem.codigoCanonico,
      p_qtd: b.quantity * origem.multiplicador,
      p_canal: p.canal,
      p_ref: ref,
    };
    const { data, error } = await rpcEstoque(admin, 'baixar_estoque', args);
    if (error) {
      console.error('baixar_estoque_falhou', { orderId: p.orderId, codigo: b.codigo, erro: error.message });
      falhas.push({ codigo: b.codigo, mensagem: resumirErro(error.message) });
      continue;
    }
    const r = data as {
      aplicado: boolean; motivo: string; codigo_pai?: string; movimento_id?: string;
      estoque_anterior?: number; quantidade_pedida?: number; quantidade_aplicada?: number;
    };
    if (!r.aplicado) {
      // SKU que o catálogo não conhece (incidente 2026-08-13): o pedido TROUXE o código, então
      // isto não é "venda sem SKU" e passava calado — `duplicata` e `cancelada_antes_da_baixa`
      // são caminhos normais, este não. O saldo não desceu e só o operador pode agir.
      if (r.motivo === 'sku_nao_encontrado') skuDesconhecido.push({ codigo: b.codigo, quantidade: b.quantity });
      continue;
    }
    await anotarOrigemDoMovimento(admin, r.movimento_id ?? null, {
      kitCodigoPai: origem.kitCodigoPai,
      multiplicador: origem.kitCodigoPai ? origem.multiplicador : null,
    });
    const classe = classificarBaixaSemSaldo(r, b.quantity * origem.multiplicador);
    if (classe === 'desync') {
      desyncMl.push({
        codigo: b.codigo,
        pedido: b.quantity * origem.multiplicador,
        kitCodigoPai: origem.kitCodigoPai,
        multiplicador: origem.multiplicador,
      });
    } else if (classe === 'parcial') {
      vendaAcimaSaldo.push({
        codigo: b.codigo,
        pedido: b.quantity * origem.multiplicador,
        anterior: r.estoque_anterior ?? 0,
        aplicado: r.quantidade_aplicada ?? 0,
        kitCodigoPai: origem.kitCodigoPai,
        multiplicador: origem.multiplicador,
      });
    }
  }

  // O que enfileirar NÃO vem do que esta execução aplicou, e sim do OUTBOX: todo
  // movimento com push ainda não entregue. É o que fecha o buraco em que a RPC
  // commita e o enfileiramento falha — no retry, `aplicado` seria false e o push
  // se perderia para sempre. Aqui ele é reencontrado.
  return { pendentesDePush: await lerPushPendente(admin, p.orgId), vendaAcimaSaldo, desyncMl, falhas, semSku, skuDesconhecido, adiados, divergentes, semCodigo: selecionarSemSku(p.itens), aguardandoLogistica: false };
}

/**
 * Anota, DEPOIS da RPC, que o débito veio da venda de um kit vinculado.
 *
 * Não vai por parâmetro da RPC de propósito: mudar a assinatura de `baixar_estoque` obrigaria
 * repetir a dança de owner/grants do `estoque_rpc_executor` (migration 20260804113000) num
 * caminho que já funciona. O preço é que a anotação NÃO é atômica com a baixa.
 *
 * É PURAMENTE auditoria (D-6): o ledger e o alerta de venda-acima-do-saldo passam a dizer
 * "3 kits de 3 = 9 unidades da base" em vez de um 9 sem explicação. Nenhuma decisão de push
 * depende disto — a Decisão 7 foi simplificada justamente para não haver plumbing de kit no
 * outbox. Falhar aqui custa uma linha de ledger sem atribuição, nada mais.
 */
async function anotarOrigemDoMovimento(
  admin: SupabaseClient,
  movimentoId: string | null,
  p: { kitCodigoPai: string | null; multiplicador: number | null },
): Promise<void> {
  if (!movimentoId) return;
  const { error } = await admin.from('estoque_movimentos').update({
    origem_kit_codigo_pai: p.kitCodigoPai,
    origem_kit_multiplicador: p.multiplicador,
  }).eq('id', movimentoId);
  if (error) console.error('anotar_origem_movimento_falhou', { movimentoId, erro: error.message });
}

/**
 * Grava no ledger, com `quantidade = 0`, o item de venda paga que não pôde ser baixado por
 * falta de SKU. Movimento informativo (o saldo não mudou), mas VISÍVEL: é a diferença entre
 * "esse produto não vendeu" e "vendeu e ninguém baixou".
 *
 * `codigo_pai` fica vazio de propósito — sem produto resolvido não há para onde empurrar
 * estoque, e o índice de outbox exige `codigo_pai <> ''`, então isto nunca vira push.
 */
async function registrarVendaSemSku(
  admin: SupabaseClient,
  p: { orgId: string; canal: string; orderId: string | number; itens: ItemVendaBaixa[] },
): Promise<ResultadoBaixaVenda['semSku']> {
  const itens = selecionarSemSku(p.itens);
  const registrados: ResultadoBaixaVenda['semSku'] = [];

  for (const i of itens) {
    const mlItemId = i.ml_item_id ?? null;
    const { error } = await admin.from('estoque_movimentos').insert({
      org_id: p.orgId,
      codigo: '',
      codigo_pai: '',
      quantidade: 0,
      quantidade_pedida: i.quantity,
      motivo: 'venda_sku_nao_encontrado',
      canal_origem: p.canal,
      referencia_externa: refSemSku(p.canal, p.orderId, mlItemId),
      observacao: `Venda sem SKU resolvido${i.titulo ? `: ${i.titulo}` : ''}${mlItemId ? ` (${mlItemId})` : ''}`,
      push_enfileirado_em: new Date().toISOString(),
    });
    // 23505 = já registrado numa execução anterior deste mesmo pedido. O sync roda várias vezes
    // (webhook de order + de shipment), então duplicata aqui é o caminho normal, não erro.
    if (error && error.code !== '23505') {
      console.error('registrar_venda_sem_sku_falhou', { orderId: p.orderId, mlItemId, erro: error.message });
      continue;
    }
    registrados.push({ titulo: i.titulo ?? null, mlItemId, quantidade: i.quantity });
  }
  return registrados;
}

/** Refs `venda_sem_sku` já gravadas para os itens COM código deste pedido. null = leitura falhou. */
async function lerJaSemSku(
  admin: SupabaseClient,
  p: { orgId: string; canal: string; orderId: string | number; itens: ItemVendaBaixa[] },
): Promise<Set<string> | null> {
  const refs = p.itens.filter((i) => i.codigo && i.quantity > 0).map((i) => refSemSku(p.canal, p.orderId, i.ml_item_id ?? null));
  if (refs.length === 0) return new Set();
  let data: Array<{ referencia_externa: string }> | null = null;
  try {
    const r = await admin.from('estoque_movimentos').select('referencia_externa')
      .eq('org_id', p.orgId).in('referencia_externa', refs);
    if (r.error) throw new Error(r.error.message);
    data = r.data as Array<{ referencia_externa: string }> | null;
  } catch (e) {
    console.error('ler_venda_sem_sku_falhou', { orderId: p.orderId, erro: String(e) });
    return null;
  }
  return new Set((data ?? []).map((r: { referencia_externa: string }) => r.referencia_externa));
}

/**
 * ADR-0200: `canonica_trocou` = a cópia canônica do SKU de kit com variação trocou enquanto a RPC esperava o
 * lock. A RPC desfez tudo (nem a referência ficou), e repetir resolve a cópia nova. Até 3 tentativas; depois
 * vira falha comum, reaplicada no próximo evento do pedido.
 */
function rpcEstoque(admin: SupabaseClient, nome: string, args: Record<string, unknown>) {
  return comRetryConcorrencia(() => admin.rpc(nome, args));
}

/**
 * ADR-0200: 40001 (`canonica_trocou`, inclusive do trigger de cópia de `variacoes`) e 40P01 (deadlock) já
 * desfizeram a transação inteira do statement; repetir a chamada é seguro. Até 3 tentativas, depois devolve o
 * último erro para o chamador falhar de forma retentável.
 */
export async function comRetryConcorrencia<T extends { error: { code?: string; message?: string } | null }>(
  f: () => PromiseLike<T>,
): Promise<T> {
  const retentavel = (e: T['error']) =>
    !!e && (e.code === '40001' || e.code === '40P01' || !!e.message?.startsWith('canonica_trocou'));
  let r = await f();
  for (let i = 1; i < 3 && retentavel(r.error); i++) r = await f();
  return r;
}

/**
 * Estorna, para um pedido cancelado, tudo que foi de fato baixado dele.
 * A checagem "houve baixa?" vive DENTRO da RPC (com advisory lock e FOR UPDATE no
 * movimento de venda) — fazer o check aqui e o estorno lá seria check-then-act não
 * atômico, e a quantidade do snapshot do pedido cancelado pode divergir da baixada.
 * Quando não há baixa, a RPC grava o tombstone que impede a baixa posterior.
 */
export async function estornarVendaCancelada(
  admin: SupabaseClient,
  p: { orgId: string; canal: string; orderId: string | number; itens: ItemVendaBaixa[] },
): Promise<{
  pendentesDePush: MovimentoPendente[];
  falhas: Array<{ codigo: string; mensagem: string }>;
  /** SKUs creditados NESTA execução (`aplicado`). Duplicata e tombstone ficam de fora. */
  aplicados: string[];
}> {
  const falhas: Array<{ codigo: string; mensagem: string }> = [];
  const aplicados: string[] = [];
  for (const b of selecionarBaixas(p.itens)) {
    const { data, error } = await rpcEstoque(admin, 'estornar_estoque', {
      p_org: p.orgId, p_canal: p.canal,
      p_ref_venda: refBaixa(p.canal, p.orderId, b.codigo),
      p_codigo: b.codigo,
    });
    if (error) {
      console.error('estornar_estoque_falhou', { orderId: p.orderId, codigo: b.codigo, erro: error.message });
      falhas.push({ codigo: b.codigo, mensagem: resumirErro(error.message) });
    } else if ((data as { aplicado?: boolean } | null)?.aplicado) {
      aplicados.push(b.codigo);
    }
    // O que enfileirar vem do outbox, não do retorno — mesma razão da baixa.
  }
  return { pendentesDePush: await lerPushPendente(admin, p.orgId), falhas, aplicados };
}

/** Movimentos aplicados cujo push ao QStash ainda não foi confirmado (outbox no ledger). */
export async function lerPushPendente(
  admin: SupabaseClient, orgId: string, limite = 200,
): Promise<MovimentoPendente[]> {
  const { data, error } = await admin.from('estoque_movimentos')
    .select('id, codigo, codigo_pai, push_canal_origem, quantidade, referencia_externa')
    .eq('org_id', orgId)
    .is('push_enfileirado_em', null)
    .neq('codigo_pai', '')
    .order('criado_em', { ascending: true })
    .limit(limite);
  if (error) {
    console.error('ler_push_pendente_falhou', error.message);
    return [];
  }
  return (data ?? []).map((m) => ({
    id: m.id as string,
    codigoPai: m.codigo_pai as string,
    canalOrigem: (m.push_canal_origem as string | null) ?? null,
    // Pelo SINAL, não pelo motivo: qualquer motivo que soma saldo é reposição (ADR-0111).
    // Um motivo novo entra na regra sozinho, sem precisar ser lembrado numa lista.
    reposicao: Number(m.quantidade ?? 0) > 0,
    // `addvar:<familia>:<codigo>` é a referência que `adicionar-variacoes-familia` grava na
    // entrada da cor nova. É o único caso em que o push vale só para um SKU.
    skuRestrito: String(m.referencia_externa ?? '').startsWith('addvar:') ? (m.codigo as string) : null,
  }));
}

/**
 * Houve baixa de estoque para este pedido? (ADR-0121)
 *
 * Existe para calar o aviso de cancelamento em pedido que nunca baixou nada: sem baixa não há
 * saldo devendo voltar, e o operador não tem o que conferir. Medido em 18/08/2026, na primeira
 * varredura com o novo gatilho: 26 pedidos cancelados — vários de 2021/2024, anteriores ao
 * ledger — dispararam o alerta de uma vez, in-app e no Telegram. O aviso é sobre estoque, então
 * a condição também tem que ser sobre estoque.
 *
 * `quantidade < 0` de propósito: um movimento com `quantidade = 0` é o registro de venda que o
 * saldo zerado não pôde atender (D-8) — nada desceu, nada volta.
 */
export async function houveBaixaDeVenda(
  admin: SupabaseClient,
  p: { orgId: string; canal: string; orderId: string | number; itens: ItemVendaBaixa[] },
): Promise<boolean> {
  const refs = selecionarBaixas(p.itens).map((b) => refBaixa(p.canal, p.orderId, b.codigo));
  if (refs.length === 0) return false;
  const { data, error } = await admin.from('estoque_movimentos')
    .select('id').eq('org_id', p.orgId).eq('motivo', 'venda')
    .in('referencia_externa', refs).lt('quantidade', 0).limit(1);
  // Falha de leitura NÃO cala o aviso: perder o alerta de um cancelamento real é pior que
  // repetir um alerta ruidoso, e o dedupe garante que ele sai no máximo uma vez.
  if (error) {
    console.error('houve_baixa_de_venda_falhou', p.orderId, error.message);
    return true;
  }
  return (data ?? []).length > 0;
}

export interface ResultadoDespacho { marcados: number; falhas: number }

/**
 * Enfileira o push de cada pendente e SÓ ENTÃO marca o outbox como entregue.
 *
 * O agrupamento é por `(codigoPai, canalOrigem)` — nunca só por produto. Movimentos
 * do mesmo produto podem ter políticas de propagação OPOSTAS: uma venda no ML exclui
 * o ML do push (ele já se decrementou), enquanto uma entrada precisa alcançar o ML.
 * Agrupar só por produto faria um despacho de venda drenar e marcar como entregue a
 * entrada, deixando o ML defasado com o saldo errado.
 *
 * A ordem enqueue → marca importa: marcar antes reintroduziria a perda que o outbox
 * existe para evitar. Marcar depois pode, no pior caso, enfileirar duas vezes — e push
 * absoluto é idempotente, então duplicar é inofensivo.
 */
export async function despacharPushPendente(
  admin: SupabaseClient,
  orgId: string,
  pendentes: MovimentoPendente[],
  enfileirar: (
    job: { org_id: string; codigo_pai: string; canal_origem: string | null; reativar?: boolean; skus?: string[] },
    orgId: string,
  ) => Promise<string>,
): Promise<ResultadoDespacho> {
  let marcados = 0;
  let falhas = 0;

  // `reposicao` entra na chave junto com o canal, pela mesma razão que ele: uma venda e uma
  // entrada do mesmo produto têm políticas OPOSTAS. Agrupá-las faria a entrada ser despachada
  // com a intenção da venda — e o anúncio pausado não voltaria (ADR-0111).
  // `skuRestrito` também entra na chave: agrupar a entrada de uma cor nova junto com um
  // movimento do produto inteiro faria o push voltar a ser do produto inteiro.
  const grupos = new Map<string, {
    codigoPai: string; canalOrigem: string | null; reposicao: boolean; skuRestrito: string | null; ids: string[];
  }>();
  for (const p of pendentes) {
    const chave = JSON.stringify([p.codigoPai, p.canalOrigem, p.reposicao, p.skuRestrito]);
    if (!grupos.has(chave)) {
      grupos.set(chave, {
        codigoPai: p.codigoPai, canalOrigem: p.canalOrigem, reposicao: p.reposicao,
        skuRestrito: p.skuRestrito, ids: [],
      });
    }
    grupos.get(chave)!.ids.push(p.id);
  }

  for (const g of grupos.values()) {
    try {
      await enfileirar(
        {
          org_id: orgId, codigo_pai: g.codigoPai, canal_origem: g.canalOrigem, reativar: g.reposicao,
          ...(g.skuRestrito ? { skus: [g.skuRestrito] } : {}),
        },
        orgId,
      );
      // supabase-js devolve o erro como valor, não lança. Ignorar aqui faria a função
      // aparentar sucesso e reenviar o mesmo push para sempre.
      const { error } = await admin.from('estoque_movimentos')
        .update({ push_enfileirado_em: new Date().toISOString() })
        .in('id', g.ids);
      if (error) {
        // Enqueue aceito mas marca falhou: o movimento CONTINUA pendente. Sinalizar a
        // falha é o que impede o chamador de reler e re-enfileirar o mesmo grupo em laço.
        falhas++;
        console.error('marcar_push_entregue_falhou', { orgId, codigoPai: g.codigoPai, erro: error.message });
      } else {
        marcados += g.ids.length;
      }
    } catch (e) {
      // Fica no outbox. A próxima execução do sync ou a reconciliação diária pega.
      falhas++;
      console.error('despachar_push_falhou', { orgId, codigoPai: g.codigoPai, erro: String(e) });
    }
  }
  return { marcados, falhas };
}

/**
 * ADR-0200: retomada durável da baixa adiada pelo portão (item sem identidade, leitura incerta, sem prova de ser
 * comum). O sync-venda grava a obrigação em `worker_pendencias` (`obrigatoria`); a etapa de pendências da
 * reconciliação relê o pedido e chama isto. Devolve true quando nada ficou para trás; senão renova a obrigação
 * (lança se não conseguir gravar: o chamador conta falha e repete).
 */
export async function refazerBaixaAdiada(
  admin: SupabaseClient,
  deps: {
    registrarPendenciaKit: (admin: SupabaseClient, orgId: string, orderId: string, erro: string) => Promise<void>;
    despachar: (pendentes: MovimentoPendente[]) => Promise<unknown>;
    /** Aviso durável ao operador (`notificarCategoria` com chave): só o operador resolve SKU ausente. */
    alertar: (texto: string, chave: string) => Promise<unknown>;
    /** ADR-0223: aviso de venda sem baixa da org sem kit, com a mesma reserva do sync-venda ({@link avisarVendaSemBaixa}). */
    avisarSemBaixa: DepsAvisoVendaSemBaixa;
  },
  p: {
    orgId: string; canal: string; orderId: string | number; itens: ItemVendaBaixa[]; incerto: boolean;
    /** ADR-0223: do envio relido agora. */
    logistica: Logistica;
    /** Org com o módulo `kit_variacao`: só então a identidade do kit entra (ADR-0200). */
    kitLigado: boolean;
  },
): Promise<boolean> {
  // ADR-0223: venda Full não baixa, a obrigação se encerra. Logística ainda desconhecida: renova, sem alerta.
  if (p.logistica === 'fulfillment') return true;
  if (p.logistica === 'desconhecida') {
    await deps.registrarPendenciaKit(admin, p.orgId, String(p.orderId), 'logistica_desconhecida: aguardando o envio do pedido');
    return false;
  }
  const r = await registrarBaixaVenda(admin, p, p.kitLigado ? { kit: { incerto: p.incerto } } : {});
  await deps.despachar(r.pendentesDePush);
  // Sem SKU ou SKU fora do catálogo: nada baixou. Mantém a obrigação e avisa; nunca some em silêncio.
  // ADR-0223: sem o módulo de kit, a obrigação veio só da logística, e o webhook (logística desconhecida) não avisou:
  // avisa aqui pela mesma reserva do sync-venda (sai uma vez só) e encerra, como hoje. Contá-los renovaria a
  // obrigação para sempre.
  if (!p.kitLigado) await avisarVendaSemBaixa(deps.avisarSemBaixa, { orderId: p.orderId, semSku: r.semSku, skuDesconhecido: r.skuDesconhecido });
  const operador = !p.kitLigado ? [] : [
    // `semCodigo`, não `semSku`: o diagnóstico pode não ter sido gravado, e o item continua sem débito.
    ...r.semCodigo.map((s) => `sem SKU: ${s.ml_item_id ?? s.titulo ?? 'item'}`),
    ...r.skuDesconhecido.map((s) => `SKU fora do catálogo: ${s.codigo}`),
  ];
  const resto = [
    ...r.adiados.map((i) => `adiado ${i.ml_item_id ?? i.codigo}`),
    ...r.falhas.map((f) => `${f.codigo}: ${f.mensagem}`),
    ...operador,
  ];
  if (resto.length === 0) return true;
  await deps.registrarPendenciaKit(admin, p.orgId, String(p.orderId), `kit_baixa_adiada: ${resto.join('; ')}`);
  if (operador.length > 0) {
    await deps.alertar(
      `⚠️ Baixa adiada do pedido ${p.orderId} não fecha sozinha\n\n${operador.map((o) => `• ${o}`).join('\n')}\n\n`
      + 'Vincule o anúncio a um produto do PubliAI (ou corrija o SKU). A baixa é refeita na próxima reconciliação.',
      `kit_baixa_adiada:${p.orderId}`,
    );
  }
  return false;
}

export interface DepsAvisoVendaSemBaixa {
  /** `reservarNotificacao(admin, org, user, entidade, chave)`: true só para quem reservou. */
  reservar: (entidade: string, chave: string) => Promise<boolean>;
  notificar: (texto: string) => Promise<unknown>;
}

/**
 * Venda paga que não baixou porque o item não tem SKU vinculado ou o SKU não existe no catálogo (incidentes de
 * 2026-08-11 e 2026-08-13): só o operador sabe qual produto é. Uma reserva por pedido e tipo, a mesma no sync-venda e
 * na retomada da reconciliação (ADR-0223), então o aviso sai uma vez só.
 */
export async function avisarVendaSemBaixa(
  deps: DepsAvisoVendaSemBaixa,
  p: { orderId: string | number; semSku: ResultadoBaixaVenda['semSku']; skuDesconhecido: ResultadoBaixaVenda['skuDesconhecido'] },
): Promise<void> {
  if (p.semSku.length > 0 && await deps.reservar('estoque_venda_sem_sku', String(p.orderId))) {
    const linhas = p.semSku
      .map((s) => `• ${s.titulo ?? s.mlItemId ?? 'item sem título'} — ${s.quantidade} un.`)
      .join('\n');
    await deps.notificar(
      `⚠️ Venda sem SKU reconhecido (pedido ${p.orderId})\n\n${linhas}\n\n`
      + 'O estoque NÃO foi baixado desses itens porque o anúncio não está vinculado a um '
      + 'produto do PubliAI. Confira o saldo em Estoque → Ajustar.',
    );
  }
  // O item TEM código, então não entra em `semSku`; a RPC recusa e o saldo não desce.
  if (p.skuDesconhecido.length > 0 && await deps.reservar('estoque_sku_desconhecido', String(p.orderId))) {
    const linhas = p.skuDesconhecido.map((s) => `• ${s.codigo} — ${s.quantidade} un.`).join('\n');
    await deps.notificar(
      `⚠️ Venda de SKU fora do catálogo (pedido ${p.orderId})\n\n${linhas}\n\n`
      + 'O estoque NÃO foi baixado: esse código não existe nos seus produtos. Confira se a '
      + 'variação foi removida do PubliAI enquanto o anúncio seguia no ar.',
    );
  }
}
