// ADR-0217 — Envios: agenda de despacho (07:00 BRT), varredura horária (punição, aviso preventivo, reputação).
// Consome QStash (assinatura válida). Schedule → `{ tipo }` sem orgId → 1 job por org (ADR-0173);
// `{ orgId, tipo }` → processa a org. Erro → 500 para o QStash tentar de novo (chaves evitam duplicata).
import { corsHeaders } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { qstashClient, verificarAssinatura } from '../_shared/queue.ts';
import { enfileirarEmBlocos } from '../_shared/enfileirar-em-blocos.ts';
import { resolverConexaoEstrita } from '../_shared/canais/conexao.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { notificarCategoria } from '../_shared/notificacoes/config.ts';
import { processarJobEnvios, type DepsEnvios, type JobEnvios } from '../_shared/envios/io.ts';

const API = 'https://api.mercadolibre.com';
const ESPERAS_MS = [500, 1500];

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

function deps(admin: ReturnType<typeof adminClient>): DepsEnvios {
  return {
    async conta(orgId) {
      const cx = await resolverConexaoEstrita(admin, orgId, 'mercado_livre');
      if (!cx?.contaExternaId) return null;
      try {
        return { token: await getValidAccessTokenConexao(cx), contaId: cx.contaExternaId };
      } catch {
        return null;
      }
    },
    // GET com retry em 429/5xx (só leitura, idempotente).
    async mlGet(token, path) {
      for (let i = 0; ; i++) {
        const resp = await fetch(`${API}${path}`, {
          // x-format-new: o /history só devolve a lista de eventos (com dropped_off) no formato novo.
          headers: { Authorization: `Bearer ${token}`, 'x-format-new': 'true' }, signal: AbortSignal.timeout(15_000),
        });
        if ((resp.status !== 429 && resp.status < 500) || i >= ESPERAS_MS.length) {
          const body = await resp.json().catch(() => null);
          return { status: resp.status, body };
        }
        await resp.body?.cancel().catch(() => {});
        await new Promise((r) => setTimeout(r, ESPERAS_MS[i]));
      }
    },
    notificar: (orgId, texto, chave) => notificarCategoria(admin, orgId, 'envios', texto, { chave }),
    async publicar(jobs) {
      const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/envios-despacho`;
      await enfileirarEmBlocos(jobs, (j) => ({
        url, body: { orgId: j.orgId, tipo: j.tipo }, retries: 3, deduplicationId: j.dedupe,
      }), (msgs) => qstashClient().batchJSON(msgs));
    },
  };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  const body = await req.text();
  if (!(await verificarAssinatura(req, body))) return new Response('Invalid signature', { status: 401, headers: corsHeaders });
  let job: JobEnvios;
  try { job = body.trim() ? JSON.parse(body) : {}; } catch { return new Response('Bad JSON', { status: 400, headers: corsHeaders }); }

  const admin = adminClient();
  try {
    return json({ ok: true, ...(await processarJobEnvios(admin, job, new Date(), deps(admin))) });
  } catch (e) {
    console.error(JSON.stringify({ fn: 'envios-despacho', orgId: job.orgId, tipo: job.tipo, erro: (e as Error).message }));
    return json({ ok: false, erro: (e as Error).message }, 500);
  }
});
