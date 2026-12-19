// Worker do tópico `items` (ADR-0229). Consome QStash. Job: { org_id, item_id, evento }.
// Confere SÓ a cópia de catálogo avisada (ADR-0228: `conferirFicha`) e, se a ficha divergir, grava
// `ficha_divergente` e alerta "encerre só a cópia". Nunca faz opt-in nem escreve no ML.
import { corsHeaders } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { verificarAssinatura, qstashClient } from '../_shared/queue.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { resolverConexaoEstrita } from '../_shared/canais/conexao.ts';
import { buscarEsperadoDoItem, conferirFicha } from '../_shared/ml/catalogo.ts';
import { notificarCategoria } from '../_shared/notificacoes/config.ts';
import { montarMensagemCatalogoVinculoDivergente } from '../_shared/notificacoes/telegram.ts';
import { relacaoDaCopia, resolverAlvo, escritaDivergente, ehAnuncioLocal, type CopiaLida } from './conferencia.ts';

interface Job { org_id?: string; item_id?: string; evento?: string; rodada?: number }

// O ml-webhook publica com retries: 3. Na última tentativa que falha, o worker se reagenda (sem
// varredura): até 4 rodadas de 30 min; esgotou, alerta para conferir à mão (ADR-0229).
const RETRIES_FILA = 3;
const MAX_RODADAS = 4;
const ATRASO_RODADA_S = 1800;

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

  const tentativa = Number(req.headers.get('Upstash-Retried') ?? '0');
  const ultimaTentativa = tentativa >= RETRIES_FILA;
  // Só depois de ler a cópia e confirmar que é nossa o caso merece reagendamento e alerta por MLB
  // (revisão Fable r4: token inválido ou ML fora do ar não pode virar um alerta por anúncio comum).
  let copiaConfirmada = false;

  // Pode ser só cedo demais (item recém-criado, vínculo local ainda gravando): tenta na fila; na
  // última tentativa conclui sem alerta.
  const tentarOuConcluir = async (motivo: string) =>
    ultimaTentativa ? await concluir({ ignorado: motivo }) : json({ ok: false, transiente: true, motivo }, 502);

  const transiente = async (motivo: string) => {
    if (!ultimaTentativa) return json({ ok: false, transiente: true, motivo }, 502);
    if (!copiaConfirmada) {
      // Aviso fica pendente (o próximo aviso do MLB reenfileira); um alerta por org por dia.
      console.error(`conferir-item-catalogo ${itemId}: ${motivo} — fila esgotada antes de ler a cópia`);
      await notificarCategoria(admin, orgId, 'moderacao',
        `Não consegui ler anúncios no Mercado Livre para conferir cópias de catálogo (${motivo}). Confira a conexão com o Mercado Livre.`,
        { chave: `catalogo-copia-falha:${orgId}:${new Date().toISOString().slice(0, 10)}` });
      return json({ ok: false, esgotado: true, motivo });
    }
    const rodada = job.rodada ?? 1;
    if (rodada < MAX_RODADAS) {
      // A reserva do webhook cobre a espera: avisos do mesmo MLB não abrem outra cadeia.
      if (job.evento) {
        await admin.from('ml_webhook_eventos').update({ recebido_em: new Date(Date.now() + ATRASO_RODADA_S * 1000).toISOString() })
          .eq('topic', 'items').eq('resource', job.evento).is('processado_em', null);
      }
      await qstashClient().publishJSON({
        url: `${Deno.env.get('SUPABASE_URL')}/functions/v1/conferir-item-catalogo`,
        body: { ...job, rodada: rodada + 1 }, retries: RETRIES_FILA, delay: ATRASO_RODADA_S,
        flowControl: { key: 'conferir-item-catalogo', parallelism: 2 },
      });
      console.warn(`conferir-item-catalogo ${itemId}: ${motivo} — reagendado (rodada ${rodada + 1})`);
      return json({ ok: false, reagendado: rodada + 1, motivo });
    }
    console.error(`conferir-item-catalogo ${itemId}: ${motivo} — tentativas esgotadas`);
    await notificarCategoria(admin, orgId, 'moderacao',
      `Não consegui conferir a cópia de catálogo ${itemId} no Mercado Livre (${motivo}). Confira à mão se a ficha é da cor certa.`,
      { chave: `catalogo-copia-falha:${itemId}` });
    return json({ ok: false, esgotado: true, motivo });
  };

  try {
    const conexao = await resolverConexaoEstrita(admin, orgId, 'mercado_livre');
    if (!conexao?.contaExternaId) return await concluir({ ignorado: 'org sem conexão ML' });
    const token = await getValidAccessTokenConexao(conexao);

    const r = await fetch(
      `https://api.mercadolibre.com/items/${itemId}?attributes=id,seller_id,status,catalog_listing,catalog_product_id,item_relations`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) },
    );
    if (r.status === 404 || r.status === 403) return await tentarOuConcluir(`item ${r.status}`);
    if (!r.ok) return await transiente(`leitura da cópia ${r.status}`);

    const rel = relacaoDaCopia(await r.json() as CopiaLida, conexao.contaExternaId);
    if (rel === 'nao_copia') return await concluir({ ignorado: 'não é cópia de catálogo do vendedor' });
    if (rel === 'encerrada') return await concluir({ ignorado: 'cópia encerrada' });
    if (rel === 'incompleta') {
      // Item nosso que já nasce de catálogo (UP FLEX): o vincular-catalogo confere (revisão Fable r4).
      if (await ehAnuncioLocal(admin, orgId, itemId)) return await concluir({ ignorado: 'anúncio próprio de catálogo' });
      return await tentarOuConcluir('cópia sem ficha ou vínculo ainda');
    }
    copiaConfirmada = true;
    const alvo = await resolverAlvo(admin, orgId, rel);
    if (!alvo) {
      console.warn(`conferir-item-catalogo: cópia ${itemId} de ${rel.principal}/${rel.variationId} sem variação local única`);
      return await tentarOuConcluir('sem variação local');
    }

    // Leitura que falha lança (buscarEsperadoDoItem) ou volta sem_leitura → 502, o QStash tenta de novo.
    const esperado = { ...(await buscarEsperadoDoItem(token, rel.principal)), cor: alvo.cor };
    const c = await conferirFicha(token, rel.cpid, esperado, alvo.gtin);
    if (c.status === 'sem_leitura') return await transiente('ficha não lida');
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
    try { return await transiente((e as Error).message.slice(0, 120)); } catch { return json({ ok: false, transiente: true }, 502); }
  }
});
