import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { enfileirarJobPublicacaoML, verificarAssinatura } from '../_shared/queue.ts';
import { acordarEscritaAdiada } from '../_shared/ml/trava-item.ts';
import { getConnector } from '../_shared/canais/registry.ts';
import { processarAtualizacaoFamilia, type Job } from './processar.ts';
// Incidente 17/12/2026: cada chamada ao Supabase tem 15 s (o abort vira `{ error }`).
import { adminClientComPrazo } from '../_shared/supabase-prazo.ts';

Deno.serve(async (req) => {
  // Rodada 3 (17/12): o orçamento de 150 s da edge conta do começo do request.
  const inicio = Date.now();
  if (req.method === 'OPTIONS') return handleOptions();
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  const body = await req.text();
  if (!(await verificarAssinatura(req, body))) {
    return new Response('Invalid signature', { status: 401, headers: corsHeaders });
  }

  let job: Job;
  try { job = JSON.parse(body); }
  catch { return new Response('Body inválido', { status: 400, headers: corsHeaders }); }

  const admin = adminClientComPrazo();
  const conn = getConnector('mercado_livre');
  const tentativas = Number(req.headers.get('Upstash-Retried') ?? '0');
  const json = (obj: unknown) => new Response(JSON.stringify(obj), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  // ADR-0201: mensagem de acordar (fora da fila serial): decide reagendar/enfileirar/encerrar. Nunca escreve no ML.
  if (job.acordar && typeof job.adiada_id === 'string') {
    try {
      await acordarEscritaAdiada(admin, job.adiada_id, {
        agora: new Date(), base: Deno.env.get('SUPABASE_URL')!,
        publicar: () => Promise.resolve([]), garantirFila: () => Promise.resolve(), enfileirar: enfileirarJobPublicacaoML,
      });
      return json({ acordar: true });
    } catch (e) {
      return new Response((e as Error).message, { status: 500, headers: corsHeaders });
    }
  }

  const r = await processarAtualizacaoFamilia({ admin, conn }, job, { tentativas, inicio });
  switch (r.tipo) {
    case 'familia_inexistente': return new Response('familia não encontrada', { status: 404, headers: corsHeaders });
    case 'skip': return json({ skip: true, status: r.status });
    case 'ok': return json({ ml_item_id: r.itemExternoId, atualizado: true, novas: r.novas });
    case 'erro': return json({ erro: r.mensagem });
    // ADR-0201: item travado; adiamento gravado. 200 para não segurar a fila serial.
    case 'adiado': return json({ adiado: true });
    // Transitório: 500 (texto) para o QStash retentar, mantendo a família 'publicando'.
    case 'retry': return new Response(r.mensagem, { status: 500, headers: corsHeaders });
  }
});
