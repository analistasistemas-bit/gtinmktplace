// ADR-0231 — lê na fatura do ML o frete cancelado e a tarifa de devolução das vendas devolvidas.
// Um agendamento do QStash por hora para TODAS as lojas, em fila única: o limite de 5 chamadas/min do ML é do aplicativo.
// Sem fan-out de propósito. O que não couber na rodada fica para a próxima.
import { corsHeaders } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { verificarAssinatura } from '../_shared/queue.ts';
import { resolverConexaoEstrita } from '../_shared/canais/conexao.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { lerFaturas, type EnvioPendente } from '../_shared/faturamento/fatura-frete.ts';

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  const body = await req.text();
  if (!(await verificarAssinatura(req, body))) return new Response('Invalid signature', { status: 401, headers: corsHeaders });

  const admin = adminClient();
  try {
    // Venda cancelada ou reaberta desde a última rodada: avisa caches e telas pelos pedidos irmãos.
    const { error: errRevisar } = await admin.rpc('frete_fatura_revisar');
    if (errRevisar) throw new Error(`frete_fatura_revisar: ${errRevisar.message}`);
    const r = await lerFaturas({
      async pendentes(excluir) {
        const { data, error } = await admin.rpc('frete_fatura_pendentes', { p_excluir: excluir, p_limite: 20 });
        if (error) throw new Error(`frete_fatura_pendentes: ${error.message}`);
        return (data ?? []) as EnvioPendente[];
      },
      async token(orgId) {
        try {
          const cx = await resolverConexaoEstrita(admin, orgId, 'mercado_livre');
          return cx ? await getValidAccessTokenConexao(cx) : null;
        } catch {
          return null; // conexão caída: a loja fica para depois, as outras seguem
        }
      },
      async fatura(token, orderIds) {
        const resp = await fetch(
          `https://api.mercadolibre.com/billing/integration/group/ML/order/details?order_ids=${orderIds.join(',')}`,
          { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) },
        );
        return { status: resp.status, body: await resp.json().catch(() => null) };
      },
      async gravar(orgId, linhas, falha) {
        const { error } = await admin.rpc('frete_fatura_gravar', { p_org: orgId, p_linhas: linhas, p_falha: falha });
        if (error) throw new Error(`frete_fatura_gravar: ${error.message}`);
      },
    });
    console.log(JSON.stringify({ fn: 'ler-frete-fatura', ...r }));
    return json({ ok: true, ...r });
  } catch (e) {
    console.error(JSON.stringify({ fn: 'ler-frete-fatura', erro: (e as Error).message }));
    return json({ ok: false, erro: (e as Error).message }, 500);
  }
});
