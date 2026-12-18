import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { verificarAssinatura, enfileirarVinculacaoCatalogo, qstashClient, type VincularCatalogoJob } from '../_shared/queue.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { resolverConexao } from '../_shared/canais/conexao.ts';
import { decidirResultadoRodadaCatalogo, decidirMotivoAlertaCatalogo, normalizarTentativaCatalogo } from '../_shared/ml/catalogo.ts';
import { espelharAnuncioExterno } from '../_shared/anuncios/espelhar.ts';
import { montarMensagemCatalogoNoMatch, montarMensagemCatalogoAutoDivergente, montarMensagemCatalogoVinculoDivergente } from '../_shared/notificacoes/telegram.ts';
import { notificarCategoria } from '../_shared/notificacoes/config.ts';
import { rodarVinculacaoCatalogo, guardKitVinculado, anuncioSemVariacao, variacoesDoEspelho, type FilhoCatalogoUP } from './vinculacao.ts';

// `alertar` vive só no body do job (spec §1.4): estendido aqui por interseção para não tocar
// queue.ts — mudar o arquivo compartilhado arrastaria a frota QStash inteira para o redeploy.
type Job = VincularCatalogoJob & { alertar?: boolean };
const CANAL = 'mercado_livre';

// Cores das cores (itens) UP sem ficha equivalente, para o alerta no-match (ADR-0036). Re-lê o
// catalog_status persistido pela vinculação e mapeia sku→cor a partir dos filhos já carregados.
const NO_MATCH = new Set(['ficha_divergente', 'sem_produto', 'nao_elegivel', 'pendente']);
async function coresNoMatchUP(
  admin: ReturnType<typeof adminClient>, familia: { org_id: string; codigo_pai: string }, filhos: FilhoCatalogoUP[],
  // Itens do alerta de catálogo automático: a orientação do no-match ("Publicar no catálogo") não
  // serve para eles (revisão Codex — família mista).
  excluirItens: Set<string> = new Set(),
  excluirSkus: Set<string> = new Set(),
): Promise<string[]> {
  const { data: raizes } = await admin.from('anuncios_externos')
    .select('id').eq('org_id', familia.org_id).eq('codigo_pai', familia.codigo_pai).eq('canal', CANAL);
  const rootIds = (raizes ?? []).map((r: { id: string }) => r.id);
  if (rootIds.length === 0) return [];
  const { data: itens } = await admin.from('anuncios_externos_itens')
    .select('sku, catalog_status, item_externo_id, catalog_listing_id').in('anuncio_externo_id', rootIds).eq('retirado', false);
  const corPorSku = new Map(filhos.map((f) => [f.sku, f.cor]));
  return [...new Set((itens ?? [])
    .filter((i: { catalog_status: string | null; item_externo_id: string | null; sku: string; catalog_listing_id: string | null }) =>
      i.catalog_status != null && NO_MATCH.has(i.catalog_status) && !excluirItens.has(i.item_externo_id ?? '') &&
      !excluirSkus.has(i.sku) && !i.catalog_listing_id)
    .map((i: { sku: string }) => corPorSku.get(i.sku))
    .filter((c): c is string => !!c))];
}

// Worker do opt-in de catálogo (ADR-0021), deferido via QStash. A elegibilidade de catálogo do
// ML só fica pronta minutos (às vezes dias) após o CREATE; este job roda com delay e as variações
// `pendente` e opt-in recusado por `under_review` reagendam pelo mesmo backoff longo de
// `nao_elegivel` (1h/6h/24h/48h). O 500 fica só
// para falha real (token/rede/leitura de elegibilidade).
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleOptions();
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  const body = await req.text();
  if (!(await verificarAssinatura(req, body))) {
    return new Response('Invalid signature', { status: 401, headers: corsHeaders });
  }

  let job: Job;
  try { job = JSON.parse(body); }
  catch { return new Response('Body inválido', { status: 400, headers: corsHeaders }); }

  // Backfill silencioso (spec §1.4): alertar=false suprime SÓ o Telegram desta cadeia; job sem o
  // campo (todas as publicações normais) alerta como sempre. O campo é propagado no reagendar,
  // então o silêncio morre quando a cadeia termina — sem estado em tabela, sem flag para desligar.
  const silencioso = job.alertar === false;

  const admin = adminClient();
  const { data: familia, error: familiaError } = await admin.from('familias')
    .select('user_id, org_id, codigo_pai, nome_pai, ml_item_id, ml_permalink, publicado_em, catalogo_categoria_sugerida_id, catalogo_categoria_sugerida_nome, kit_multiplicador').eq('id', job.familia_id).single();
  // Sem item publicado não há o que vincular (família removida/erro) — encerra sem retry.
  if (!familia?.ml_item_id) {
    // I2 (revisão final de branch): erro real do select (ex.: 42703 se deployado antes da
    // migration das colunas catalogo_categoria_sugerida_*) some no skip silencioso sem isto.
    if (familiaError) console.error(`vincular-catalogo: select de família falhou para ${job.familia_id}:`, familiaError.message);
    return new Response(JSON.stringify({ skip: true }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  // ADR-0151 D-5 — kit vinculado nunca tem catálogo equivalente por design; ver guardKitVinculado.
  const guardKit = guardKitVinculado(familia);
  if (guardKit) {
    return new Response(JSON.stringify(guardKit.body), { status: guardKit.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  try {
    const conexao = await resolverConexao(admin, familia.org_id, 'mercado_livre');
    if (!conexao) throw new Error('Organização sem conexão com o Mercado Livre');
    const token = await getValidAccessTokenConexao(conexao);

    // ADR-0088 F2: roteia por presença de itens filhos UP. Família UP → vincula por item
    // (anuncios_externos_itens); Legacy → por variação (variacoes), exatamente como antes.
    const familiaVinc = { id: job.familia_id, org_id: familia.org_id, codigo_pai: familia.codigo_pai, ml_item_id: familia.ml_item_id };
    const vinc = await rodarVinculacaoCatalogo(admin, token, familiaVinc, CANAL);
    if (vinc.tipo === 'sem_variacoes') {
      return new Response(JSON.stringify({ skip: true, motivo: 'sem variações' }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }
    const resumo = vinc.resumo;
    console.log(`catálogo (job) ${familia.ml_item_id} [${vinc.tipo}]: ${JSON.stringify(resumo)}`);

    // Cópia vendendo o estoque de outro produto (ADR-0228): alerta na hora, mesmo que a rodada vá
    // reagendar por outro SKU; só as divergências NOVAS (as já gravadas não realertam).
    const novosDivergentes = (resumo.vinculos_divergentes ?? []).filter((d) => d.novo);
    if (novosDivergentes.length && !silencioso) {
      try {
        await notificarCategoria(admin, familia.org_id, 'moderacao',
          montarMensagemCatalogoVinculoDivergente({ titulo: familia.nome_pai ?? null, itens: novosDivergentes }));
      } catch (e) {
        console.error(`alerta vínculo de catálogo divergente falhou para ${familia.ml_item_id}:`, (e as Error).message);
      }
    }

    const tentativaAtual = normalizarTentativaCatalogo(job.tentativa as number);
    const resultado = decidirResultadoRodadaCatalogo(resumo, tentativaAtual);

    if (resultado.acao === 'reagendar') {
      if (silencioso) {
        // Publica direto para preservar `alertar: false` — enfileirarVinculacaoCatalogo não
        // conhece o campo de propósito (queue.ts intocado = deploy de 8 funções, não 24).
        await qstashClient().publishJSON({
          url: `${Deno.env.get('SUPABASE_URL')!}/functions/v1/vincular-catalogo`,
          body: { familia_id: job.familia_id, tentativa: resultado.proximaTentativa, alertar: false } satisfies Job,
          delay: resultado.delaySegundos,
          retries: 2,
        });
      } else {
        await enfileirarVinculacaoCatalogo(job.familia_id, resultado.delaySegundos, resultado.proximaTentativa, 2);
      }
      console.log(`catálogo (job) ${familia.ml_item_id}: espera na tentativa ${tentativaAtual} (nao_elegivel/pendente/under_review), reagendado p/ tentativa ${resultado.proximaTentativa} em +${resultado.delaySegundos}s`);
      return new Response(JSON.stringify({ reagendado: true, proximaTentativa: resultado.proximaTentativa }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // Alerta proativo (ADR-0036): sobrou item/variação sem ficha de catálogo equivalente (ficha de
    // kit etc.). A ação "Não encontro minha variação" só existe na UI do ML (sem endpoint OAuth),
    // então avisa o operador p/ resolver à mão ANTES de o ML pausar. Best-effort: falha de Telegram
    // não derruba o opt-in. Espelho variacoes_externas é Legacy-only: no UP o estado de catálogo já
    // vive granularmente em anuncios_externos_itens.catalog_* (não há um único ml_item_id/variação
    // para mapear); espelhar N itens num só ml_item_id fabricaria estrutura — pulado de propósito.
    // Cópias já no catálogo com ficha divergente têm alerta próprio (ADR-0228): ficam fora do no-match,
    // cuja orientação ("publicar no catálogo") não serve para elas.
    const skusVinculoDivergente = new Set((resumo.vinculos_divergentes ?? []).map((d) => d.sku));
    let cores: string[] = [];
    let semVariacao: boolean;
    if (vinc.tipo === 'legacy') {
      const { data: varsEspelho } = await admin.from('variacoes')
        .select('codigo, cor, ml_variation_id, catalog_product_id, catalog_listing_id, catalog_status, excluida_da_publicacao')
        .eq('familia_id', job.familia_id);
      const { data: particoes, error: errParticoes } = await admin.from('anuncios_externos')
        .select('particao, variacoes_externas')
        .eq('org_id', familia.org_id).eq('canal', CANAL).eq('codigo_pai', familia.codigo_pai);
      // ADR-0195: sem saber as partições não espelha. O espelho é best-effort; poluir o mapa não é.
      if (errParticoes) {
        console.error(`vincular-catalogo: leitura das partições falhou para ${job.familia_id}:`, errParticoes.message);
      } else {
        await espelharAnuncioExterno(admin, {
          user_id: familia.user_id,
          org_id: familia.org_id,
          codigo_pai: familia.codigo_pai,
          ml_item_id: familia.ml_item_id,
          ml_permalink: familia.ml_permalink ?? null,
          publicado_em: familia.publicado_em ?? null,
        }, variacoesDoEspelho(varsEspelho ?? [], particoes ?? []));
      }
      cores = [...new Set((varsEspelho ?? [])
        // Linha com cópia de catálogo já está no catálogo: "publicar no catálogo" nunca serve para ela.
        .filter((v) => !skusVinculoDivergente.has(v.codigo) && !v.catalog_listing_id)
        .filter((v) => v.catalog_status === 'ficha_divergente' || v.catalog_status === 'sem_produto' || v.catalog_status === 'nao_elegivel' || v.catalog_status === 'pendente')
        .map((v) => (v as { cor?: string | null }).cor)
        .filter((c): c is string => !!c))];
      semVariacao = anuncioSemVariacao({ tipo: 'legacy', mlItemId: familia.ml_item_id, variacoes: varsEspelho ?? [] });
    } else {
      cores = await coresNoMatchUP(admin, familia, vinc.filhos,
        new Set((resumo.auto_divergentes ?? []).map((a) => a.item)), skusVinculoDivergente);
      semVariacao = anuncioSemVariacao({ tipo: 'up', mlItemId: familia.ml_item_id, qtdItensUP: vinc.filhos.length });
    }

    if (resultado.deveAlertar && !silencioso) {
      try {
        // ml_item_id = 1º item da partição 0 no UP (representante §5); serve de âncora do alerta.
        await notificarCategoria(admin, familia.org_id, 'moderacao',
          montarMensagemCatalogoNoMatch({
            ml_item_id: familia.ml_item_id,
            titulo: familia.nome_pai ?? null,
            cores,
            motivo: decidirMotivoAlertaCatalogo(resumo),
            semVariacao,
            categoriaSugerida:
              resumo.ficha_divergente > 0 && familia.catalogo_categoria_sugerida_id && familia.catalogo_categoria_sugerida_nome
                ? { id: familia.catalogo_categoria_sugerida_id, nome: familia.catalogo_categoria_sugerida_nome }
                : null,
          }));
      } catch (e) {
        console.error(`alerta catálogo no-match falhou para ${familia.ml_item_id}:`, (e as Error).message);
      }
    }

    // Catálogo automático divergente (lote Hairfly, 27/10): alerta próprio — a ação é corrigir o
    // anúncio, não o opt-in. Fica de fora do `deveAlertar` acima para não misturar as duas mensagens.
    if (resumo.auto_divergentes?.length && !silencioso) {
      try {
        await notificarCategoria(admin, familia.org_id, 'moderacao',
          montarMensagemCatalogoAutoDivergente({ titulo: familia.nome_pai ?? null, itens: resumo.auto_divergentes }));
      } catch (e) {
        console.error(`alerta catálogo automático falhou para ${familia.ml_item_id}:`, (e as Error).message);
      }
    }

    return new Response(JSON.stringify({ item: familia.ml_item_id, tipo: vinc.tipo, resumo }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (err) {
    // Erro transitório (token/rede) → 500 p/ retry. O passo é best-effort e idempotente.
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`vincular-catalogo falhou para ${familia.ml_item_id}:`, msg);
    return new Response(msg, { status: 500, headers: corsHeaders });
  }
});
