// Worker do tópico `items` (ADR-0229). Consome QStash. Job: { org_id, item_id, evento }.
// Confere SÓ a cópia de catálogo avisada (ADR-0228: `conferirFicha`) e, se a ficha divergir, grava
// `ficha_divergente` e alerta "encerre só a cópia". Nunca faz opt-in nem escreve no ML.
import { corsHeaders } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { verificarAssinatura } from '../_shared/queue.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { resolverConexaoEstrita } from '../_shared/canais/conexao.ts';
import { buscarEsperadoDoItem, conferirFicha } from '../_shared/ml/catalogo.ts';
import { notificarCategoria } from '../_shared/notificacoes/config.ts';
import { montarMensagemCatalogoVinculoDivergente } from '../_shared/notificacoes/telegram.ts';
import { relacaoDaCopia, resolverAlvo, escritaDivergente, type CopiaLida } from './conferencia.ts';

interface Job { org_id?: string; item_id?: string; evento?: string }

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  const body = await req.text();
  if (!(await verificarAssinatura(req, body))) return new Response('Invalid signature', { status: 401, headers: corsHeaders });
  let job: Job;
  try { job = JSON.parse(body); } catch { return new Response('Bad JSON', { status: 400, headers: corsHeaders }); }
  if (!job.org_id || !job.item_id || !/^MLB\d+$/.test(job.item_id)) return new Response('org_id/item_id obrigatórios', { status: 400, headers: corsHeaders });
  const orgId = job.org_id;
  const itemId = job.item_id;

  const admin = adminClient();
  // Desfecho definitivo marca o aviso como processado; sem a marca, o próximo aviso do mesmo MLB
  // reenfileira (ml-webhook), então falha transitória nunca silencia a cópia.
  const concluir = async (resultado: Record<string, unknown>) => {
    if (job.evento) {
      await admin.from('ml_webhook_eventos').update({ processado_em: new Date().toISOString() })
        .eq('topic', 'items').eq('resource', job.evento);
    }
    return json({ ok: true, item: itemId, ...resultado });
  };

  try {
    const conexao = await resolverConexaoEstrita(admin, orgId, 'mercado_livre');
    if (!conexao?.contaExternaId) return await concluir({ ignorado: 'org sem conexão ML' });
    const token = await getValidAccessTokenConexao(conexao);

    const r = await fetch(
      `https://api.mercadolibre.com/items/${itemId}?attributes=id,seller_id,catalog_listing,catalog_product_id,item_relations`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) },
    );
    if (r.status === 404 || r.status === 403) return await concluir({ ignorado: `item ${r.status}` });
    if (!r.ok) return json({ ok: false, transiente: true, status: r.status }, 502);

    const rel = relacaoDaCopia(await r.json() as CopiaLida, conexao.contaExternaId);
    if (rel === 'nao_copia') return await concluir({ ignorado: 'não é cópia de catálogo do vendedor' });
    if (rel === 'incompleta') return json({ ok: false, transiente: true, motivo: 'cópia sem ficha/relação ainda' }, 502);
    const alvo = await resolverAlvo(admin, orgId, rel);
    if (!alvo) {
      console.warn(`conferir-item-catalogo: cópia ${itemId} de ${rel.principal}/${rel.variationId} sem variação local única`);
      return await concluir({ ignorado: 'sem variação local' });
    }

    // Leitura que falha lança (buscarEsperadoDoItem) ou volta sem_leitura → 502, o QStash tenta de novo.
    const esperado = { ...(await buscarEsperadoDoItem(token, rel.principal)), cor: alvo.cor };
    const c = await conferirFicha(token, rel.cpid, esperado, alvo.gtin);
    if (c.status === 'sem_leitura') return json({ ok: false, transiente: true, motivo: 'ficha não lida' }, 502);
    if (c.status === 'ok') return await concluir({ conferida: 'ok' });

    // Alerta ANTES de gravar, com chave por cópia+ficha (ADR-0173: in-app exatamente uma vez, Telegram
    // só na 1ª): nova tentativa não duplica, e uma 2ª cópia errada da mesma cor ganha o próprio alerta.
    const { data: fam } = await admin.from('familias').select('nome_pai').eq('id', alvo.familiaId).maybeSingle();
    const enviados = await notificarCategoria(admin, orgId, 'moderacao', montarMensagemCatalogoVinculoDivergente({
      titulo: fam?.nome_pai ?? null,
      itens: [{ sku: alvo.sku, cor: alvo.cor, catalogo: c.cpid, corFicha: c.corFicha, motivo: c.motivo, copia: itemId, incerta: c.incerta }],
    }), { chave: `catalogo-copia:${itemId}:${c.cpid}` });
    const { error } = await admin.from(alvo.tabela).update(escritaDivergente(alvo, c)).eq('id', alvo.id);
    if (error) throw new Error(`gravar ${alvo.tabela}: ${error.message}`);
    console.log(`conferir-item-catalogo: cópia ${itemId} DIVERGENTE (${c.motivo}) → ${alvo.tabela}/${alvo.id}, telegram ${enviados}`);
    return await concluir({ conferida: 'divergente' });
  } catch (e) {
    console.error(`conferir-item-catalogo ${itemId}:`, (e as Error).message);
    return json({ ok: false, transiente: true }, 502);
  }
});
