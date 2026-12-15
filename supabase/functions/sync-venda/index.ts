// Worker de sincronização de venda (ADR-0037). Consome QStash (assinatura válida).
// Job: { user_id, order_id } (orders_v2) ou { user_id, shipping_id } (shipments).
// Faz fetch autenticado do pedido (+ shipment/frete), upsert e alerta Telegram em venda nova.
import { corsHeaders } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { verificarAssinatura, enfileirarSincronizacaoEstoque, enfileirarReposicao, qstashClient } from '../_shared/queue.ts';
import { registrarBaixaVenda, despacharPushPendente } from '../_shared/estoque/baixa.ts';
import { avisarKitsZerados } from '../_shared/kit-variacao/venda.ts';
import { dispararReposicao } from '../_shared/kit-variacao/reposicao.ts';
import { registrarPendenciaKit } from '../_shared/faturamento/pendencias.ts';
import { logisticaDaVenda } from '../_shared/ml/full.ts';
import { tratarLogisticaDaBaixa } from './baixa-logistica.ts';
import { envioParaTratamento, tratarPedidoCancelado } from '../_shared/estoque/cancelamento.ts';
import { lerNuncaSaiu } from '../_shared/estoque/nunca-saiu.ts';
import { depsCancelamento } from '../_shared/estoque/cancelamento-deps.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { resolverConexao, type ConexaoCanal } from '../_shared/canais/conexao.ts';
import {
  buscarPedido, buscarFreteVendedor, lerShipment, carregarCatalogo, upsertVenda, resolverOrgPorUserId,
} from '../_shared/faturamento/io.ts';
import { ehVendaDaConta, totalNovaVenda, freteEfetivo, SUBSTATUS_ENVIO_CARO, rotearJobEnvio } from '../_shared/faturamento/venda.ts';
import { reservarNotificacao } from '../_shared/faturamento/notificacoes-dedupe.ts';
import { verificarAltaFrete } from '../_shared/faturamento/monitor-frete.ts';
import { depsMonitorFrete } from '../_shared/faturamento/monitor-frete-deps.ts';
import { carregarLiquidoMPDoPedido, carregarGtinsDaVenda } from '../_shared/faturamento/enriquecimento.ts';
import { notificarCategoria } from '../_shared/notificacoes/config.ts';
import { registrarCarrinho } from '../_shared/notificacoes/gerencial/carrinho-io.ts';
import { montarMensagemNovaVenda, montarMensagemConexaoBloqueada, montarMensagemEnvioCaro } from '../_shared/notificacoes/telegram.ts';
import { linhaVendaAcimaSaldo, linhaDesyncMl } from '../_shared/notificacoes/estoque-kit.ts';
import { classificarErroML, MLApiError } from '../_shared/ml/erro-ml.ts';
import { registrarFalhaAuth, registrarSyncOk } from '../_shared/ml/liveness.ts';
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';

interface Job { user_id?: string; order_id?: string; shipping_id?: string; org_id?: string; na_hora?: boolean }

/** Classifica o erro (token ou fetch do recurso) e trata conforme a liveness (ADR-0069):
 * permanente-auth → registra + alerta (só na 1ª falha) e responde 200 (não re-tenta sozinho,
 * a conexão está morta); transiente → responde 502 pro QStash re-tentar. */
async function tratarFalha(
  admin: SupabaseClient, conexao: ConexaoCanal, orgId: string | null, e: unknown,
): Promise<Response> {
  const status = e instanceof MLApiError ? e.status : null;
  const oauthError = e instanceof MLApiError ? e.oauthError : null;
  const classe = classificarErroML(status, oauthError);
  if (classe === 'permanente-auth') {
    const { jaAlertado } = await registrarFalhaAuth(admin, conexao.id, (e as Error).message);
    if (!jaAlertado && orgId) {
      await notificarCategoria(admin, orgId, 'integracao', montarMensagemConexaoBloqueada(orgId, (e as Error).message));
    }
    return new Response(JSON.stringify({ ok: false, semCredencial: true }), { status: 200, headers: corsHeaders });
  }
  return new Response(JSON.stringify({ ok: false, transiente: true }), { status: 502, headers: corsHeaders });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  const body = await req.text();
  if (!(await verificarAssinatura(req, body))) {
    return new Response('Invalid signature', { status: 401, headers: corsHeaders });
  }
  let job: Job;
  try { job = JSON.parse(body); } catch { return new Response('Bad JSON', { status: 400, headers: corsHeaders }); }
  const userId = job.user_id;
  if (!userId) return new Response('user_id obrigatório', { status: 400, headers: corsHeaders });

  const admin = adminClient();
  // org_id vem do sync-devolucao (emenda 9): resolver por usuário falha com conexões em duas orgs.
  const orgId = job.org_id ?? await resolverOrgPorUserId(admin, userId);
  const conexao = orgId ? await resolverConexao(admin, orgId, 'mercado_livre') : null;
  if (!conexao) return new Response(JSON.stringify({ ok: false, semCredencial: true }), { status: 200, headers: corsHeaders });

  let token: string;
  try {
    token = await getValidAccessTokenConexao(conexao);
  } catch (e) {
    return await tratarFalha(admin, conexao, orgId, e);
  }

  // Resolve order_id: direto, ou via shipping_id (busca a venda já registrada com esse envio).
  let orderId = job.order_id ?? null;
  if (!orderId && job.shipping_id) {
    const { data, error } = await admin.from('ml_vendas')
      // user_id, não org_id: a escrita (upsertVenda) é por (user_id, order_id); filtrar por org acharia a
      // venda de outro conector após reconexão e a reescrita criaria uma 2ª linha (revisão Codex 08/12).
      .select('order_id').eq('user_id', userId).eq('shipping_id', Number(job.shipping_id));
    if (error) throw new Error(`ler pedidos do envio: ${error.message}`);   // 500 → QStash re-tenta
    const rota = rotearJobEnvio((data ?? []).map((r) => String(r.order_id)));
    if (rota.tipo === 'processar') orderId = rota.orderId;
    if (rota.tipo === 'espalhar') {
      // Carrinho: 1 job por pedido (cada um faz o sync completo). Dedup por janela evita repetir a rajada.
      const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/sync-venda`;
      const janela = Math.floor(Date.now() / 20_000);
      await Promise.all(rota.orderIds.map((id) => qstashClient().publishJSON({
        url, body: { user_id: userId, order_id: id, org_id: orgId }, retries: 3,
        deduplicationId: `envio-pedido-${conexao.contaExternaId}-${id}-${janela}`,
      })));
      return new Response(JSON.stringify({ ok: true, espalhado: rota.orderIds.length }), { status: 200, headers: corsHeaders });
    }
  }
  if (!orderId) return new Response(JSON.stringify({ ok: true, ignorado: true }), { status: 200, headers: corsHeaders });

  let pedido;
  try {
    pedido = await buscarPedido(token, orderId);
  } catch (e) {
    if (e instanceof MLApiError && classificarErroML(e.status) === 'nao-encontrado') {
      return new Response(JSON.stringify({ ok: false, naoEncontrado: true }), { status: 200, headers: corsHeaders });
    }
    return await tratarFalha(admin, conexao, orgId, e);
  }

  // O webhook `orders_v2` também notifica pedidos em que a conta é COMPRADORA. Sem esta guarda,
  // cada compra da empresa entrava em ml_vendas como venda e inflava o faturamento (23 linhas,
  // R$ 8.810,50 em `paid`, medido em 2026-08-12). 200 e não erro: ignorar é o resultado correto,
  // não uma falha — 4xx/5xx faria o QStash re-tentar para sempre.
  if (!ehVendaDaConta(pedido, conexao.contaExternaId)) {
    return new Response(
      JSON.stringify({ ok: true, ignorado: 'compra-da-conta', order_id: String(pedido.id) }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }

  const { idsPubliai, codigoResolver, eanResolver, infoPorGtin, custoVigenteResolver, incompleto, kitLigado } = await carregarCatalogo(admin, userId, orgId);
  const shippingId = pedido.shipping?.id ?? null;
  const [frete, leituraEnvio, liquidoPorPayment, { gtinPorItem, incerto: gtinFalhou }] = await Promise.all([
    buscarFreteVendedor(token, shippingId),
    lerShipment(token, shippingId),
    // Só os pagamentos deste pedido (1-2 requisições), não a varredura de 120 dias do MP.
    carregarLiquidoMPDoPedido(token, Number(conexao.contaExternaId),
      (pedido.payments ?? []).flatMap((p) => (p?.id != null ? [p.id] : []))),
    carregarGtinsDaVenda(token, [pedido], idsPubliai, kitLigado),
  ]);
  const shipment = leituraEnvio.envio;
  // ADR-0223: só logística própria baixa; Full não; desconhecida vira obrigação durável.
  const logistica = logisticaDaVenda(shipment);
  const { novaPaga, itens, compradorNome } = await upsertVenda(admin, userId, orgId, pedido, {
    freteVendedor: frete, shipment, idsPubliai, codigoResolver, eanResolver, infoPorGtin, gtinPorItem, custoVigenteResolver, contaExternaId: conexao.contaExternaId,
    liquidoPorPayment: liquidoPorPayment ?? undefined,
  });

  // Portão da Task 3 (ADR-0200): a referência da baixa inclui o SKU. Com o módulo ligado, cada item do pedido
  // baixa sob a identidade gravada na primeira baixa (`kit_venda_identidade`); sem ela e com leitura incerta, só
  // segue o item comprovadamente comum, o resto fica para depois (502, o QStash repete). Org sem módulo segue
  // tolerante, sem consulta nova.
  const leituraIncerta = kitLigado && (incompleto || gtinFalhou);
  let adiados: Array<{ codigo: string | null; ml_item_id?: string | null }> = [];
  let aguardandoLogistica = false;
  let obrigacaoNaoGravada = false;

  // Alerta de nova venda paga aos destinatários da categoria 'vendas'. Usa os itens já com EAN
  // resolvido (catálogo/GTIN) e o nome real do comprador já resolvido pelo upsert (nunca o
  // nickname). notificarCategoria respeita o interruptor-mestre da org.
  // reservarNotificacao garante 1 notificação por venda paga mesmo se novaPaga vier true em
  // execuções concorrentes do mesmo pedido (retry QStash) — só quem ganha o INSERT notifica.
  if (novaPaga && orgId && await reservarNotificacao(admin, orgId, userId, 'venda_paga', String(pedido.id))) {
    await notificarCategoria(admin, orgId, 'vendas', montarMensagemNovaVenda({
      order_id: Number(pedido.id),
      pack_id: pedido.pack_id != null ? Number(pedido.pack_id) : null,
      comprador: compradorNome,
      itens: itens.map((i) => ({ titulo: i.titulo, quantity: i.quantity, ean: i.ean })),
      // ADR-0180: valor que o comprador pagou — sem o cupom bancado pelo vendedor.
      total: totalNovaVenda(pedido, itens, liquidoPorPayment !== null),
      moeda: pedido.currency_id ?? 'BRL',
    }));
  }

  // E6b (ADR-0094): baixa de estoque. A venda é SAGRADA — nenhuma falha aqui pode
  // derrubar o sync.
  //
  // ATENÇÃO — a condição é `pedido pago`, NÃO `novaPaga`. `novaPaga` é one-shot
  // (calculado do status já persistido, io.ts:270): se a baixa falhasse no meio, o
  // retry veria novaPaga=false e a perda seria permanente. Gatear em "está pago" faz
  // o retry retomar naturalmente, e a idempotência vem do ledger: cada SKU já baixado
  // devolve `aplicado=false` e não é reaplicado.
  if (pedido.status === 'paid' && orgId) {
    try {
      const r = await registrarBaixaVenda(admin, {
        orgId, canal: 'mercado_livre', orderId: pedido.id, itens, logistica,
      }, kitLigado ? { kit: { incerto: leituraIncerta } } : {});
      const { pendentesDePush, vendaAcimaSaldo, desyncMl, falhas, semSku, skuDesconhecido } = r;
      adiados = r.adiados;
      aguardandoLogistica = r.aguardandoLogistica;
      // Durável: a etapa de pendências da reconciliação refaz a baixa (refazerBaixaAdiada), sem depender de
      // novo webhook. Se a gravação falhar, o 502 abaixo faz o QStash repetir.
      if (adiados.length > 0) {
        await registrarPendenciaKit(admin, orgId, String(pedido.id),
          `kit_baixa_adiada: ${adiados.map((i) => i.ml_item_id ?? i.codigo).join(', ')}`)
          .catch((e) => console.error('kit_baixa_adiada_pendencia_falhou', pedido.id, String(e)));
      }
      if (adiados.length > 0
        && await reservarNotificacao(admin, orgId, userId, 'estoque_baixa_adiada', String(pedido.id))) {
        await notificarCategoria(
          admin, orgId, 'vendas',
          `🚨 Baixa de estoque adiada (pedido ${pedido.id})\n\n${adiados.map((i) => `• ${i.codigo ?? i.ml_item_id}`).join('\n')}\n\n`
          + 'O catálogo não carregou por inteiro, e com kit com variação a baixa poderia sair no SKU errado. '
          + 'O PubliAI tenta de novo sozinho. Confira o saldo antes de ajustar manualmente em Estoque, para não descontar duas vezes.',
        );
      }
      if (r.divergentes.length > 0
        && await reservarNotificacao(admin, orgId, userId, 'estoque_identidade_divergente', String(pedido.id))) {
        await notificarCategoria(
          admin, orgId, 'vendas',
          `⚠️ SKU do pedido ${pedido.id} resolvido diferente da primeira baixa\n\n`
          + r.divergentes.map((d) => `• ${d.mlItemId}: agora ${d.resolvido}, baixado como ${d.identidade}`).join('\n')
          + '\n\nO estoque seguiu o SKU da primeira baixa (sem débito duplo). Confira o vínculo do anúncio.',
        );
      }
      // Despacha o OUTBOX, não só o que esta execução aplicou: assim um push que ficou
      // para trás numa execução anterior é reenviado aqui. O canal de origem NÃO é
      // passado — cada movimento carrega a própria intenção.
      await despacharPushPendente(admin, orgId, pendentesDePush, enfileirarSincronizacaoEstoque);

      // Venda pediu mais do que havia, mas ainda existia saldo (>0). Alerta por pedido.
      if (vendaAcimaSaldo.length > 0
        && await reservarNotificacao(admin, orgId, userId, 'estoque_sem_saldo', String(pedido.id))) {
        const linhas = vendaAcimaSaldo.map(linhaVendaAcimaSaldo).join('\n');
        await notificarCategoria(
          admin, orgId, 'vendas',
          `⚠️ Venda acima do saldo (pedido ${pedido.id})\n\n${linhas}\n\n`
          + 'O estoque foi zerado; confira se o anúncio no ML reflete o saldo real.',
        );
      }
      // ML vendeu com PubliAI já em zero: desync entre marketplace e saldo local. Dedupe por SKU/dia.
      if (desyncMl.length > 0) {
        const dataHoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
        const desyncParaNotificar: typeof desyncMl = [];
        for (const item of desyncMl) {
          if (await reservarNotificacao(admin, orgId, userId, 'estoque_desync_ml', `${item.codigo}:${dataHoje}`)) {
            desyncParaNotificar.push(item);
          }
        }
        if (desyncParaNotificar.length > 0) {
          const linhas = desyncParaNotificar.map(linhaDesyncMl).join('\n');
          await notificarCategoria(
            admin, orgId, 'vendas',
            `⚠️ ML vendeu com estoque zerado no PubliAI (pedido ${pedido.id})\n\n${linhas}\n\n`
            + 'O saldo interno já estava em zero; o anúncio no ML provavelmente ainda mostra unidades. Confira em Publicados ou pause o anúncio.',
          );
        }
      }
      // Venda paga que não achou SKU: o saldo NÃO desceu e antes isso não deixava rastro
      // nenhum (incidente de 2026-08-11, 12 unidades). Agora vira movimento informativo no
      // ledger + alerta, porque só o operador sabe qual produto é.
      if (semSku.length > 0
        && await reservarNotificacao(admin, orgId, userId, 'estoque_venda_sem_sku', String(pedido.id))) {
        const linhas = semSku
          .map((s) => `• ${s.titulo ?? s.mlItemId ?? 'item sem título'} — ${s.quantidade} un.`)
          .join('\n');
        await notificarCategoria(
          admin, orgId, 'vendas',
          `⚠️ Venda sem SKU reconhecido (pedido ${pedido.id})\n\n${linhas}\n\n`
          + 'O estoque NÃO foi baixado desses itens porque o anúncio não está vinculado a um '
          + 'produto do PubliAI. Confira o saldo em Estoque → Ajustar.',
        );
      }
      // SKU que veio no pedido mas não existe no catálogo (incidente 2026-08-13, cor Azul da
      // linha Xik): o item TEM código, então não entra em `semSku` e o alerta acima não cobre.
      // A RPC recusa e o saldo não desce — sem este alerta, some igual ao caso de 2026-08-11.
      if (skuDesconhecido.length > 0
        && await reservarNotificacao(admin, orgId, userId, 'estoque_sku_desconhecido', String(pedido.id))) {
        const linhas = skuDesconhecido.map((s) => `• ${s.codigo} — ${s.quantidade} un.`).join('\n');
        await notificarCategoria(
          admin, orgId, 'vendas',
          `⚠️ Venda de SKU fora do catálogo (pedido ${pedido.id})\n\n${linhas}\n\n`
          + 'O estoque NÃO foi baixado: esse código não existe nos seus produtos. Confira se a '
          + 'variação foi removida do PubliAI enquanto o anúncio seguia no ar.',
        );
      }
      // Falha de RPC é irrecuperável sozinha: o operador PRECISA saber para ajustar.
      if (falhas.length > 0
        && await reservarNotificacao(admin, orgId, userId, 'estoque_baixa_falhou', String(pedido.id))) {
        const linhas = falhas.map((f) => `• ${f.codigo}: ${f.mensagem}`).join('\n');
        await notificarCategoria(
          admin, orgId, 'vendas',
          `🚨 Falha ao baixar estoque do pedido ${pedido.id}\n\n${linhas}\n\n`
          + 'O saldo NÃO foi decrementado desses SKUs. Se a causa for corrigida, a baixa é '
          + 'reaplicada automaticamente no próximo evento deste pedido — confira o saldo antes '
          + 'de ajustar manualmente em Estoque, para não descontar duas vezes.',
        );
      }
      // ADR-0200: kit em modo manual que zerou. O evento é o movimento do ledger; o dedupe é por movimento, e
      // a importação da saga chama o mesmo despacho. Último do bloco: erro aqui não cala os alertas acima.
      if (kitLigado) {
        await avisarKitsZerados(admin, { notificar: notificarCategoria }, orgId);
        // Task 14: venda de kit em "Vender só em kit" dispara a reposição, agrupada por kit na fila.
        // ADR-0223: só com logística própria (venda Full não tirou nada da casa).
        if (logistica === 'propria') await dispararReposicao(admin, orgId, itens.map((i) => i.codigo).filter((c): c is string => !!c),
          (kitId) => enfileirarReposicao(orgId, kitId), { soAutomaticos: true })
          .catch((e) => console.error('kit_reposicao_disparo_falhou', pedido.id, String(e)));
      }
    } catch (e) {
      console.error('baixa_estoque_falhou', e);
    }
    try {
      await tratarLogisticaDaBaixa({ aguardandoLogistica }, () => registrarPendenciaKit(admin, orgId, String(pedido.id),
        'logistica_desconhecida: aguardando o envio do pedido'));
    } catch (e) {
      console.error('logistica_desconhecida_pendencia_falhou', pedido.id, String(e));
      obrigacaoNaoGravada = true;
    }
  }

  // ADR-0190 D-4 (depois da baixa de estoque: o GET /packs não pode atrasar a venda sagrada): notificação gerencial por carrinho. Gate em `pedido pago` (não `novaPaga`, que é
  // one-shot): a PK de notificacao_carrinho dá a idempotência e o retry após persistir continua
  // funcionando. Best-effort — registrarCarrinho nunca lança.
  if (pedido.status === 'paid' && orgId) await registrarCarrinho(admin, token, orgId, pedido);

  // Cancelado ANTES do despacho: a mercadoria nunca saiu, então repõe (D-7). A decisão mora em
  // `_shared/estoque/cancelamento.ts` porque a reconciliação horária também precisa dela — este
  // worker só enxerga o cancelamento quando o ML reenvia o webhook, e ele nem sempre reenvia
  // (ADR-0121).
  let cancelamento: string | null = null;
  if (orgId) {
    cancelamento = await tratarPedidoCancelado(admin, depsCancelamento, {
      orgId, userId, canal: 'mercado_livre', orderId: pedido.id, itens,
      statusPedido: pedido.status ?? null,
      ...envioParaTratamento(shipment),
      lerNuncaSaiu: () => lerNuncaSaiu(token, shippingId!),
      temEnvio: pedido.shipping?.id != null,
      kitLigado, catalogoIncompleto: leituraIncerta,
      naHora: job.na_hora === true,
    });
  }

  // Envio mais caro que a venda: o ML cancela a etiqueta (substatus cost_exceeded) e o frete é
  // zerado em upsertVenda. Avisa 1× por pedido; best-effort, nunca derruba o sync.
  if (orgId && pedido.status === 'paid' && shipment?.substatus === SUBSTATUS_ENVIO_CARO) {
    try {
      if (await reservarNotificacao(admin, orgId, userId, 'envio_caro', String(pedido.id))) {
        await notificarCategoria(admin, orgId, 'financeiro', montarMensagemEnvioCaro({
          orderId: Number(pedido.id), packId: pedido.pack_id != null ? Number(pedido.pack_id) : null,
          titulo: itens[0]?.titulo ?? null, total: Number(pedido.total_amount ?? 0), frete: frete ?? 0,
        }));
      }
    } catch (e) {
      console.error(`alerta envio caro (order ${pedido.id}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // ADR-0169 — monitor de frete. SÓ aqui (não em backfill/reconciliação), para histórico nunca
  // virar avalanche de avisos. Fica no FIM de propósito (depois de alerta de venda, baixa e
  // cancelamento) e com prazo de 8 s checado antes da reserva do dedup. Best-effort.
  if (orgId) {
    try {
      await verificarAltaFrete({
        orgId, userId, orderId: Number(pedido.id), limiteMs: Date.now() + 8000,
        packId: pedido.pack_id != null ? Number(pedido.pack_id) : null,
        status: String(pedido.status ?? ''),
        freteVendedor: shipment ? freteEfetivo(frete, shipment.substatus, shipment.tags, shipment.status) : null, dataVenda: pedido.date_closed ?? pedido.date_created ?? null,
        itens: itens.map((i) => ({ ml_item_id: i.ml_item_id, variation_id: i.variation_id, quantity: i.quantity, titulo: i.titulo })),
      }, depsMonitorFrete(admin));
    } catch (e) {
      console.error(`monitor de frete (order ${pedido.id}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Leitura do MP falhou: a venda e o alerta já saíram (upsertVenda é idempotente e
  // preservarDadosMP manteve estorno/liberação anteriores), mas estorno/liberação podem estar
  // defasados. 502 para o QStash re-tentar; o retry não duplica alerta porque novaPaga é
  // recomputado do status já gravado. Não marca processado_em nem registrarSyncOk.
  if (liquidoPorPayment === null) {
    return new Response(JSON.stringify({ ok: false, mpIndisponivel: true }), { status: 502, headers: corsHeaders });
  }
  // GET /shipments falhou de forma transitória (429/5xx/rede; 403/404 não repetem, iriam p/ DLQ): o status
  // gravado foi preservado mas pode estar velho, e fora de 72h/7 dias não há backstop. Mesmo tratamento do MP.
  if (leituraEnvio.transitorio) {
    return new Response(JSON.stringify({ ok: false, envioIndisponivel: true }), { status: 502, headers: corsHeaders });
  }
  // ADR-0223: logística desconhecida sem obrigação gravada: só o retry do QStash garante a baixa.
  if (obrigacaoNaoGravada) {
    return new Response(JSON.stringify({ ok: false, obrigacaoNaoGravada: true }), { status: 502, headers: corsHeaders });
  }
  // ADR-0200: baixa adiada pelo portão do catálogo. Mesmo tratamento do MP: o QStash repete.
  if (adiados.length > 0 || cancelamento === 'repetir') {
    return new Response(JSON.stringify({ ok: false, catalogoIncompleto: true }), { status: 502, headers: corsHeaders });
  }

  // Marca o evento processado (best-effort).
  await admin.from('ml_webhook_eventos').update({ processado_em: new Date().toISOString() })
    .eq('topic', 'orders_v2').eq('resource', `/orders/${orderId}`);

  // Sucesso: registra liveness (reseta alerta de auth se a conexão tinha caído antes).
  await registrarSyncOk(admin, conexao.id);

  return new Response(JSON.stringify({ ok: true, novaPaga }), {
    status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
