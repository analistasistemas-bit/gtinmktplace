// Sugere uma resposta via IA (ADR-0037). Chamada pelo frontend (JWT). NÃO envia ao ML.
import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { requireUserOrg } from '../_shared/auth.ts';
import { adminClient } from '../_shared/supabase.ts';
import { resolverModeloTexto } from '../_shared/ai/modelos.ts';
import { sugerirResposta } from '../_shared/ai/resposta-pergunta.ts';
import { buscarContextoAnuncios, type ContextoAnuncios } from '../_shared/ai/contexto-anuncio.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { mapearConexao } from '../_shared/canais/conexao.ts';

interface Body { pergunta?: string; item_titulo?: string | null; item_ids?: unknown[] }

/** Lê o(s) anúncio(s) com a conta ML da org. Sem conexão ou token, a sugestão segue só com o título. */
async function lerContexto(admin: ReturnType<typeof adminClient>, orgId: string, itemIds: unknown[]): Promise<ContextoAnuncios> {
  const vazio = { texto: '', completo: false };
  if (itemIds.length === 0) return vazio;
  try {
    const { data } = await admin.from('marketplace_connections')
      .select('id, org_id, canal, conta_externa_id, expires_at, criado_por')
      .eq('org_id', orgId).eq('canal', 'mercado_livre').maybeSingle();
    const conexao = mapearConexao(data ?? null);
    if (!conexao) return vazio;
    return await buscarContextoAnuncios(await getValidAccessTokenConexao(conexao), itemIds);
  } catch (e) {
    console.warn('sugerir-resposta-pergunta: anúncio não lido', (e as Error).message);
    return vazio;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleOptions();
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  let orgId: string;
  try { ({ orgId } = await requireUserOrg(req)); }
  catch (resp) { if (resp instanceof Response) return resp; throw resp; }

  let body: Body;
  try { body = await req.json(); } catch { return new Response('Bad JSON', { status: 400, headers: corsHeaders }); }
  const pergunta = (body.pergunta ?? '').trim();
  if (!pergunta) {
    return new Response(JSON.stringify({ ok: false, erro: 'pergunta obrigatória' }), {
      status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const admin = adminClient();
    const itemIds = Array.isArray(body.item_ids) ? body.item_ids : [];
    const [modeloTexto, contexto] = await Promise.all([
      resolverModeloTexto(admin, orgId), lerContexto(admin, orgId, itemIds),
    ]);
    const sugestao = await sugerirResposta({
      pergunta, itemTitulo: body.item_titulo ?? null,
      contexto: contexto.texto, contextoCompleto: contexto.completo, totalAnuncios: itemIds.length,
    }, modeloTexto);
    return new Response(JSON.stringify({ ok: true, sugestao }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, erro: (e as Error).message }), {
      status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
