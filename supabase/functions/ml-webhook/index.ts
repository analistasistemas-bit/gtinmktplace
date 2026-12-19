// Receiver de webhooks do ML (ADR-0037). Público (verify_jwt=false) — o ML chama sem auth.
// ACK 200 sempre e <500ms: faz o mínimo (parse, resolve user, dedup, enfileira) e devolve.
// NUNCA confia no corpo: o dado só entra após fetch autenticado feito pelo worker.
import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { qstashClient } from '../_shared/queue.ts';
import { parseWebhookNotification, extrairPackIdDeMensagem } from '../_shared/faturamento/venda.ts';
import { resolverIdentidade } from '../_shared/faturamento/io.ts';
import { deveThrottlar, JANELA_THROTTLE_MS } from '../_shared/ml/throttle-webhook.ts';
import { redisIncrComTTL } from '../_shared/redis/client.ts';
import { deveReenfileirarMensagens, classificarDedupWebhook, opcoesFilaWebhook, JANELA_REENFILEIRAR_ITEMS_MS } from '../_shared/ml/reenfileirar-mensagens.ts';

// topic → função worker + nome do campo do id no job.
const ROTA: Record<string, { fn: string; campo: string }> = {
  orders_v2: { fn: 'sync-venda', campo: 'order_id' },
  shipments: { fn: 'sync-venda', campo: 'shipping_id' },
  questions: { fn: 'sync-pergunta', campo: 'question_id' },
  claims: { fn: 'sync-devolucao', campo: 'claim_id' },
  messages: { fn: 'sync-mensagem', campo: 'pack_id' },
  // ADR-0229: cópia de catálogo nova criada pelo ML → conferência da ficha (ADR-0228).
  items: { fn: 'conferir-item-catalogo', campo: 'item_id' },
};

// `items` chega a cada envio nosso de estoque/preço: contador próprio, para nunca consumir o limite
// que protege pedidos, perguntas e devoluções (ADR-0229). Aviso descartado aqui não grava a linha de
// dedup, então o próximo aviso do mesmo MLB (a cópia muda a cada venda/estoque) passa.
const LIMITE_ITEMS_JANELA = 300;

const ok = () => new Response(JSON.stringify({ ok: true }), {
  status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleOptions();
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  let raw: unknown;
  try { raw = await req.json(); } catch { return ok(); } // corpo inválido: ack e ignora.

  const ev = parseWebhookNotification(raw);
  if (!ev) return ok();
  const rota = ROTA[ev.topic];
  if (!rota) return ok(); // tópico não tratado: ack e ignora.

  const admin = adminClient();
  const identidade = await resolverIdentidade(admin, ev.mlUserId);
  if (!identidade) return ok(); // vendedor desconhecido: ack e ignora.
  const { userId, orgId } = identidade;
  // Chave de dedup de `items` inclui conta e org: aviso forjado com outra conta não ocupa a chave do
  // legítimo, e a conta reconectada em outra org não herda a linha da antiga (ADR-0229).
  const chave = ev.topic === 'items' ? `${ev.resource}@${ev.mlUserId}@${orgId}` : ev.resource;

  // Throttle (INT-018/033): protege contra atacante que conhece o mlUserId público de um
  // vendedor e forja notificações para inflar a tabela + gasto de QStash. Falha na contagem
  // (Redis fora do ar etc.) NUNCA bloqueia o vendedor legítimo: cai no comportamento de hoje.
  //
  // O contador vive no Redis, não em `ml_webhook_eventos` (F10): contando linhas, um resource
  // que fizesse o INSERT falhar com erro != 23505 caía no fail-open logo abaixo e enfileirava
  // SEM gravar linha — ou seja, tráfego forjado que o contador nunca enxergava. Contando aqui,
  // toda requisição que chega a um vendedor conhecido conta, tenha o INSERT dado certo ou não.
  // Janela fixa de 60s (o TTL nasce no 1º evento), no lugar da janela deslizante da query.
  try {
    const janelaSeg = Math.floor(JANELA_THROTTLE_MS / 1000);
    // A janela entra NA CHAVE, não só no TTL. Se o EXPIRE falhar depois do INCR, a chave fica
    // sem TTL — com chave fixa ela seria imortal e, passando de 200, calaria os webhooks desse
    // vendedor para sempre (ACK 200, sem log, e perguntas/devoluções não têm backstop). Com a
    // janela na chave, o pior caso é vazar uma chave: a janela seguinte usa outra de qualquer jeito.
    const janela = Math.floor(Date.now() / JANELA_THROTTLE_MS);
    const itens = ev.topic === 'items';
    const recentes = await redisIncrComTTL(`throttle:${itens ? 'ml-webhook-items' : 'ml-webhook'}:${userId}:${janela}`, janelaSeg);
    // Acima do limite: dropa (ACK, sem insert/enqueue). `orders_v2`/`shipments` só voltam pelo
    // reconciliar (pedido criado há < 72h) ou backfill diário (< 7 dias); mais velho que isso, o
    // aviso se perde até o próximo. `questions`, `claims` e `messages` NÃO têm backstop
    // (ver comentário abaixo e reenfileirar-mensagens.ts) — para esses, o evento se perde.
    if (deveThrottlar(recentes, itens ? LIMITE_ITEMS_JANELA : undefined)) {
      console.warn(`ml-webhook: throttle ativo p/ user ${userId} (${recentes} eventos na janela), evento ${ev.topic} descartado`);
      return ok();
    }
  } catch (e) {
    // `items` é o único tópico que pode chegar em rajada (nossos envios de estoque): sem o contador,
    // descarta em vez de abrir a fila sem teto — a cópia volta no próximo aviso (ADR-0229).
    if (ev.topic === 'items') return ok();
    // fail-open: segue o fluxo normal abaixo. Loga porque um Redis fora do ar (ou UPSTASH_*
    // ausente) transforma o throttle num no-op permanente e silencioso.
    console.warn('ml-webhook: throttle indisponível, seguindo sem limite:', e instanceof Error ? e.message : String(e));
  }

  // Dedup: 1 evento por (topic, resource), via upsert `ON CONFLICT DO NOTHING` — duplicado é
  // 0 linhas retornadas, sem erro no Postgres. Duplicado de orders_v2/shipments/questions/claims
  // reenfileira (é mudança de estado no mesmo resource — ver classificarDedupWebhook). Exceção
  // `messages` (Step 4, plan 035): o resource é o mesmo para toda a conversa, então a linha de
  // dedup fica "viva" enquanto o worker não processa. Se ela for antiga e nunca processada, é
  // sinal de job perdido: reenfileira mesmo com o conflito (a linha de dedup permanece intacta).
  const { data: dupData, error: dupErr } = await admin.from('ml_webhook_eventos')
    .upsert({ user_id: userId, org_id: orgId, topic: ev.topic, resource: chave }, {
      onConflict: 'topic,resource', ignoreDuplicates: true,
    }).select('id');
  const inseriu = (dupData?.length ?? 0) > 0;
  const acaoDedup = classificarDedupWebhook({ erro: dupErr, inseriu }, ev.topic, ev.actions);
  if (acaoDedup === 'ignorar') return ok(); // duplicado real de topic ≠ messages.
  if (acaoDedup === 'checar-messages') {
    // `messages` e `items`: linha viva até o worker marcar processado; antiga e não processada = job
    // perdido (falha na fila, retries esgotados) → reenfileira.
    let consulta = admin.from('ml_webhook_eventos')
      .select('recebido_em, processado_em').eq('topic', ev.topic).eq('resource', chave);
    // `items`: a chave já tem conta e org; outro usuário da org reconectando a conta não prende a linha.
    if (ev.topic !== 'items') consulta = consulta.eq('user_id', userId);
    const { data: existente } = await consulta.maybeSingle();
    const itens = ev.topic === 'items';
    if (!deveReenfileirarMensagens(existente, Date.now(), itens ? JANELA_REENFILEIRAR_ITEMS_MS : undefined)) return ok();
    // `items`: reserva o reenfileiramento — os avisos seguintes esperam outra janela inteira.
    if (itens) {
      await admin.from('ml_webhook_eventos').update({ recebido_em: new Date().toISOString() })
        .eq('topic', ev.topic).eq('resource', chave);
    }
  } else if (dupErr) {
    // 'enfileirar' com erro no upsert (RLS/timeout/pool): NÃO engole o evento (perguntas/devoluções
    // não têm backstop). Loga e segue p/ enfileirar — o worker é idempotente.
    console.error('ml-webhook: erro não-duplicado ao gravar dedup, prossegue p/ enfileirar:', dupErr.message ?? dupErr.code);
  }

  // `messages`: o ML manda o id da mensagem (o worker resolve o pack); o formato antigo
  // `/messages/packs/{pack}/sellers/{seller}` segue aceito, com o pack como id do job.
  let campo = rota.campo;
  let idJob: string | null = ev.resourceId;
  if (ev.topic === 'messages') {
    const pack = extrairPackIdDeMensagem(ev.resource);
    if (pack) idJob = pack;
    else campo = 'message_id';
  }
  if (!idJob) return ok(); // resource sem id: ack e ignora.

  try {
    const target = `${Deno.env.get('SUPABASE_URL')}/functions/v1/${rota.fn}`;
    await qstashClient().publishJSON({
      url: target,
      // org_id já resolvido aqui: resolver de novo pelo usuário falha quando ele conectou contas em duas orgs.
      body: {
        user_id: userId, [campo]: idJob,
        ...(ev.topic === 'claims' || ev.topic === 'orders_v2' || ev.topic === 'shipments' ? { org_id: orgId } : {}),
        ...(ev.topic === 'items' ? { org_id: orgId, evento: chave } : {}),
      },
      retries: 3,
      ...opcoesFilaWebhook(ev.topic, String(ev.mlUserId), idJob, Date.now()),
      // `items`: entrega com paralelismo próprio e baixo, para a rajada inicial nunca ocupar a
      // capacidade de pedidos, perguntas e devoluções (ADR-0229).
      ...(ev.topic === 'items' ? { flowControl: { key: 'conferir-item-catalogo', parallelism: 2 } } : {}),
    });
  } catch (e) {
    // `items` não tem reconciliação: apaga a linha de dedup e devolve 500, para o reenvio do ML (ou o
    // próximo aviso da mesma cópia) passar de novo (ADR-0229).
    if (ev.topic === 'items') {
      await admin.from('ml_webhook_eventos').delete().eq('topic', ev.topic).eq('resource', chave);
      console.error(`ml-webhook: falha ao enfileirar items ${chave}:`, String(e));
      return new Response('enqueue failed', { status: 500 });
    }
    // Falha ao enfileirar: registra o erro mas ACK (a reconciliação recupera depois).
    await admin.from('ml_webhook_eventos').update({ erro: String(e) })
      .eq('topic', ev.topic).eq('resource', chave);
  }
  return ok();
});
