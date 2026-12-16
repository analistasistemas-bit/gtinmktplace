// ADR-0226: varredura agendada (QStash, a cada 10 min) de famílias presas em 'publicando'. Só QStash chama.
import { corsHeaders } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { qstashClient, qstashReceiver } from '../_shared/queue.ts';
import { talvezFinalizarLote } from '../_shared/lote/finalizar.ts';
import { notificarCategoria } from '../_shared/notificacoes/config.ts';
import { varrerFamiliasPresas } from './varrer.ts';
import { FILA_PARADA_APOS_MIN, type EstadoFila } from './decidir.ts';

const URL_DESTA = `${Deno.env.get('SUPABASE_URL')}/functions/v1/varrer-familias-presas`;

async function lerFila(userId: string): Promise<EstadoFila | null> {
  const queueName = `publish-ml-${userId}`;
  // Fila inexistente (404 "queue ... not found") = dono que nunca publicou = parada. Outro erro lança (→ não marca).
  const fila = await qstashClient().queue({ queueName }).get().catch((e: Error) => {
    if (/not found/i.test(e.message)) return { lag: 0, paused: false };
    throw e;
  });
  // Só eventos da janela: qualquer um = fila ativa (retry loga a cada tentativa, < 3 min entre elas).
  const { logs } = await qstashClient().logs({
    filter: { queueName, fromDate: Date.now() - FILA_PARADA_APOS_MIN * 60_000 }, count: 1,
  });
  return { lag: fila.lag, pausada: fila.paused, ultimoEventoMs: logs[0]?.time ?? null };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  const body = await req.text();
  // Assinatura presa à URL desta edge: assinatura válida de outro endpoint da conta não dispara a varredura.
  const signature = req.headers.get('upstash-signature') ?? '';
  const ok = await qstashReceiver().verify({ signature, body, url: URL_DESTA }).catch(() => false);
  if (!ok) return new Response('Invalid signature', { status: 401, headers: corsHeaders });
  const admin = adminClient();
  try {
    const r = await varrerFamiliasPresas({
      admin, lerFila, agora: Date.now(),
      finalizarLote: (loteId) => talvezFinalizarLote(admin, loteId),
      notificar: (orgId, texto) => notificarCategoria(admin, orgId, 'integracao', texto),
    });
    console.log(JSON.stringify({ fn: 'varrer-familias-presas', ...r }));
    return new Response(JSON.stringify(r), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(JSON.stringify({ fn: 'varrer-familias-presas', erro: msg }));
    return new Response(msg, { status: 500, headers: corsHeaders });
  }
});
