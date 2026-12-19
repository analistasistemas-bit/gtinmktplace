// Worker do tópico `items` (ADR-0229). Consome QStash. Job: { user_id, org_id, item_id }.
// Só LÊ o ML: se o item for cópia de catálogo do vendedor, enfileira o `vincular-catalogo` da família
// dona do anúncio principal — a conferência da ficha e o alerta são os do ADR-0228.
import { corsHeaders } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { verificarAssinatura, enfileirarVinculacaoCatalogo } from '../_shared/queue.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { resolverConexao } from '../_shared/canais/conexao.ts';
import { principaisDaCopia, familiasPorPrincipais, type ItemLido } from './conferencia.ts';

interface Job { user_id?: string; org_id?: string; item_id?: string }

const resposta = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

// Atraso curto: dá tempo de o ML propagar a ficha no User Product antes da conferência.
const ATRASO_CONFERENCIA_S = 60;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  const body = await req.text();
  if (!(await verificarAssinatura(req, body))) return new Response('Invalid signature', { status: 401, headers: corsHeaders });
  let job: Job;
  try { job = JSON.parse(body); } catch { return new Response('Bad JSON', { status: 400, headers: corsHeaders }); }
  if (!job.org_id || !job.item_id || !/^MLB\d+$/.test(job.item_id)) return new Response('org_id/item_id obrigatórios', { status: 400, headers: corsHeaders });

  const admin = adminClient();
  const conexao = await resolverConexao(admin, job.org_id, 'mercado_livre');
  if (!conexao?.contaExternaId) return resposta({ ok: false, semCredencial: true });

  try {
    const token = await getValidAccessTokenConexao(conexao);
    const r = await fetch(
      `https://api.mercadolibre.com/items/${job.item_id}?attributes=id,seller_id,catalog_listing,item_relations`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) },
    );
    // Item apagado ou de outra conta: nada a conferir. Qualquer outra falha → 502 (o QStash tenta de novo).
    if (r.status === 404 || r.status === 403) return resposta({ ok: true, ignorado: `item ${r.status}` });
    if (!r.ok) return resposta({ ok: false, transiente: true, status: r.status }, 502);
    const item = await r.json() as ItemLido;

    const principais = principaisDaCopia(item, conexao.contaExternaId);
    if (principais.length === 0) return resposta({ ok: true, ignorado: 'nao e copia de catalogo' });

    const familias = await familiasPorPrincipais(admin, job.org_id, principais);
    for (const f of familias) await enfileirarVinculacaoCatalogo(f, ATRASO_CONFERENCIA_S, 1);
    console.log(`conferir-item-catalogo: cópia ${job.item_id} de ${principais.join(',')} → ${familias.length} família(s) para conferência`);
    return resposta({ ok: true, copia: job.item_id, familias });
  } catch (e) {
    console.error(`conferir-item-catalogo ${job.item_id}:`, (e as Error).message);
    return resposta({ ok: false, transiente: true }, 502);
  }
});
