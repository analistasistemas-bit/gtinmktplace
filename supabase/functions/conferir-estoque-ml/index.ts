// ADR-0234: conferência do estoque do PubliAI contra o anúncio no ML. Só QStash (a cada 6 h), e só lê o ML.
//  - corpo vazio → 1 mensagem { org_id, rodada } por organização com conexão ML;
//  - { org_id, rodada } → confere a organização. Regra em processar.ts, leituras em deps.ts.
import { adminClient } from '../_shared/supabase.ts';
import { qstashClient, verificarAssinatura } from '../_shared/queue.ts';
import { resolverConexaoEstrita } from '../_shared/canais/conexao.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { lerEstoqueItens } from '../_shared/ml/ler-estoque-itens.ts';
import { notificarCategoria } from '../_shared/notificacoes/config.ts';
import { rodadaDe } from '../_shared/estoque/divergencia.ts';
import { listarOrgsArquivadas } from '../_shared/orgs-arquivadas.ts';
import { paginarTudo } from '../_shared/pagina.ts';
import { processarOrg } from './processar.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function fanout(): Promise<number> {
  const admin = adminClient();
  const [conexoes, arquivadas] = await Promise.all([
    paginarTudo<{ org_id: string }>((de, ate) => admin.from('marketplace_connections').select('org_id')
      .eq('canal', 'mercado_livre').not('conta_externa_id', 'is', null).order('id').range(de, ate)),
    listarOrgsArquivadas(admin),
  ]);
  const orgs = [...new Set(conexoes.map((c) => c.org_id))].filter((o) => !arquivadas.has(o));
  const rodada = rodadaDe(new Date());
  for (const org of orgs) {
    await qstashClient().publishJSON({
      url: `${Deno.env.get('SUPABASE_URL')}/functions/v1/conferir-estoque-ml`,
      body: { org_id: org, rodada },
      retries: 1,
      deduplicationId: `conferir-estoque:${org}:${rodada}`.replace(/[^A-Za-z0-9_-]/g, '_'), // QStash recusa ":"
    });
  }
  return orgs.length;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const body = await req.text();
  if (!(await verificarAssinatura(req, body))) return new Response('Invalid signature', { status: 401 });

  let job: { org_id?: unknown; rodada?: unknown };
  try {
    job = body ? JSON.parse(body) : {}; // o agendamento manda sem corpo
  } catch {
    return json({ ok: false, erro: 'corpo não é JSON' }, 400);
  }
  try {
    if (!job?.org_id) return json({ ok: true, orgs: await fanout() });
    if (typeof job.org_id !== 'string' || typeof job.rodada !== 'string' || Number.isNaN(Date.parse(job.rodada))) {
      return json({ ok: false, erro: 'mensagem inválida' }, 400);
    }
    const resultado = await processarOrg({
      admin: adminClient(),
      agora: () => new Date(),
      resolverConexao: resolverConexaoEstrita,
      getToken: getValidAccessTokenConexao,
      lerEstoqueItens,
      notificarCategoria,
    }, job.org_id, job.rodada);
    console.log('[conferir-estoque-ml]', job.org_id, JSON.stringify(resultado));
    return json({ ok: true, ...resultado });
  } catch (e) {
    console.error('[conferir-estoque-ml]', e instanceof Error ? e.message : e);
    return json({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500);
  }
});
