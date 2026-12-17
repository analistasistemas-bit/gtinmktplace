import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { adminClientComPrazo } from '../_shared/supabase-prazo.ts';
import { verificarAssinatura } from '../_shared/queue.ts';
import { getConnector } from '../_shared/canais/registry.ts';
import { processarFamiliaML, type Job } from './processar.ts';
import { desempatarAtributosLLM } from '../_shared/ai/atributos-llm.ts';
import { resolverModeloTexto } from '../_shared/ai/modelos.ts';

Deno.serve(async (req) => {
  const inicio = Date.now();
  if (req.method === 'OPTIONS') return handleOptions();
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  const body = await req.text();
  if (!(await verificarAssinatura(req, body))) {
    return new Response('Invalid signature', { status: 401, headers: corsHeaders });
  }

  let job: Job;
  try {
    job = JSON.parse(body);
  } catch {
    return new Response('Body inválido', { status: 400, headers: corsHeaders });
  }

  // Rodada 5 (17/12): cada chamada ao banco com 15 s (gravação depois do POST não pode passar dos 150 s da edge).
  const admin = adminClientComPrazo();
  const conn = getConnector('mercado_livre');
  const tentativas = Number(req.headers.get('Upstash-Retried') ?? '0');
  const json = (obj: unknown) => new Response(JSON.stringify(obj), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  // Kit vinculado: IA completa obrigatório novo da categoria (só é chamada se faltar algo).
  const llmParaOrg = (orgId: string) => async (...[entrada, alvos]: Parameters<typeof desempatarAtributosLLM>) =>
    desempatarAtributosLLM(entrada, alvos, await resolverModeloTexto(admin, orgId));
  const r = await processarFamiliaML({ admin, conn, llmParaOrg }, job, { tentativas, inicio });
  switch (r.tipo) {
    case 'familia_inexistente': return new Response('familia não encontrada', { status: 404, headers: corsHeaders });
    case 'ja_publicado': return json({ jaPublicado: true });
    case 'ok': return json({ ml_item_id: r.itemExternoId });
    case 'erro': return json({ erro: r.mensagem });
    // Transitório: 500 (texto) para o QStash retentar, mantendo a família 'publicando'.
    case 'retry': return new Response(r.mensagem, { status: 500, headers: corsHeaders });
  }
});
