// ADR-0154 Decisão 12: lista candidatos a componente de Kit Virtual — busca no ML
// (`POST /users/$SELLER_ID/kits/components/search`) enriquecida com o catálogo local
// (codigo/custo/origem/kit_multiplicador). Admin-only (mesmo gate de criar-kit-vinculado/
// index.ts), read-only e idempotente: não escreve nada.
import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { requireUserOrg } from '../_shared/auth.ts';
import { podeCriarKit } from '../_shared/auth-org.ts';
import { auditarOperacaoSuporte } from '../_shared/support-audit.ts';
import { resolverConexao } from '../_shared/canais/conexao.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import {
  buscarComponentesKitVirtual, chaveVariacao, escolherVariacaoPorCodigo, medidasDaLinha, parsePaginaML, urlBuscaComponentes,
  type BuscarComponentesDeps, type CatalogoLocalItem, type ComponenteEnriquecido,
  type LinhaVariacaoPorCodigo,
} from './processar.ts';
import { buscarUserProductIdsML } from './leitura-ml.ts';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

const API = 'https://api.mercadolibre.com';

// ─── Deps reais: ML ─────────────────────────────────────────────────────────

async function buscarPaginaML(
  token: string, sellerId: string, searchText: string | undefined, searchAfterHash: string | null,
): Promise<ReturnType<typeof parsePaginaML>> {
  const post = () => fetch(urlBuscaComponentes(API, sellerId, searchText, searchAfterHash), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({ active_channels: ['marketplace'] }),
  });
  let resp = await post();
  // Roda em paralelo com o multiget da ponte: um 429 ganha 1 nova tentativa (mesmo padrão de mlGet).
  if (resp.status === 429) {
    await new Promise((r) => setTimeout(r, 1500));
    resp = await post();
  }
  const respJson = await resp.json().catch(() => null);
  if (!resp.ok) throw new Error(`ML kits/components/search ${resp.status}: ${JSON.stringify(respJson)}`);
  return parsePaginaML(respJson);
}

// ─── Deps reais: catálogo local ────────────────────────────────────────────

type LinhaVariacaoFamilia = {
  familia_id: string; codigo: string; custo: number | null;
  altura_cm: number | null; largura_cm: number | null; comprimento_cm: number | null; peso_gramas: number | null;
};

async function listarItemIdsLocais(admin: SupabaseClient, orgId: string): Promise<string[]> {
  const [{ data: fams }, { data: itens }] = await Promise.all([
    admin.from('familias').select('ml_item_id').eq('org_id', orgId).not('ml_item_id', 'is', null),
    admin.from('anuncios_externos_itens').select('item_externo_id').eq('org_id', orgId).not('item_externo_id', 'is', null),
  ]);
  const ids = new Set<string>();
  for (const f of (fams ?? []) as { ml_item_id: string | null }[]) if (f.ml_item_id) ids.add(f.ml_item_id);
  for (const it of (itens ?? []) as { item_externo_id: string | null }[]) if (it.item_externo_id) ids.add(it.item_externo_id);
  return [...ids];
}

/**
 * Catálogo local dos item_ids que casaram na ponte, pelos dois caminhos que um user product
 * nativo pode ter vindo (D-12): família legacy single-item (`familias.ml_item_id`) ou item
 * plano do ADR-0088 (`anuncios_externos_itens.item_externo_id`). `codigo`/`custo` só saem
 * preenchidos quando a família tem exatamente 1 variação — item com `variations[]` no ML nunca
 * chega aqui, porque não tem `user_product_id` de item pra casar na ponte.
 */
async function buscarCatalogoLocal(admin: SupabaseClient, orgId: string, itemIds: string[]): Promise<CatalogoLocalItem[]> {
  if (itemIds.length === 0) return [];
  const catalogo: CatalogoLocalItem[] = [];

  // Caminho A: família legacy single-item.
  const { data: fams } = await admin.from('familias')
    .select('id, codigo_pai, origem, kit_multiplicador, ml_item_id')
    .eq('org_id', orgId).in('ml_item_id', itemIds) as {
      data: { id: string; codigo_pai: string; origem: 'nacional' | 'importado'; kit_multiplicador: number | null; ml_item_id: string }[] | null;
    };
  const familiaIds = (fams ?? []).map((f) => f.id);
  const { data: variacoesFam } = familiaIds.length
    ? await admin.from('variacoes').select('familia_id, codigo, custo, altura_cm, largura_cm, comprimento_cm, peso_gramas').eq('org_id', orgId).in('familia_id', familiaIds) as {
      data: (LinhaVariacaoFamilia)[] | null;
    }
    : { data: [] };
  const variacoesPorFamilia = new Map<string, LinhaVariacaoFamilia[]>();
  for (const v of variacoesFam ?? []) {
    const arr = variacoesPorFamilia.get(v.familia_id) ?? [];
    arr.push(v);
    variacoesPorFamilia.set(v.familia_id, arr);
  }
  for (const f of fams ?? []) {
    // Best-effort (D-12): só atribui codigo/custo quando a família tem exatamente 1 variação.
    const vs = variacoesPorFamilia.get(f.id) ?? [];
    const unica = vs.length === 1 ? vs[0] : null;
    catalogo.push({
      itemId: f.ml_item_id, codigo: unica?.codigo ?? null, codigoPai: f.codigo_pai,
      custo: unica?.custo ?? null, origem: f.origem, kitMultiplicador: f.kit_multiplicador,
      medidas: unica ? medidasDaLinha(unica) : null,
    });
  }

  // Caminho B: item plano (ADR-0088).
  const { data: itens } = await admin.from('anuncios_externos_itens')
    .select('item_externo_id, sku, anuncio_externo_id')
    .eq('org_id', orgId).in('item_externo_id', itemIds) as {
      data: { item_externo_id: string; sku: string; anuncio_externo_id: string }[] | null;
    };
  const anuncioIds = [...new Set((itens ?? []).map((i) => i.anuncio_externo_id))];
  // Ancorado pelo SKU, não por `variacao_id` (ADR-0088 "Ancoragem"; a coluna é nullable e está
  // NULL em 100% das linhas em produção). Ver `escolherVariacaoPorCodigo` para o desempate.
  const skus = [...new Set((itens ?? []).map((i) => i.sku))];
  const { data: anuncios } = anuncioIds.length
    ? await admin.from('anuncios_externos').select('id, codigo_pai').eq('org_id', orgId).in('id', anuncioIds) as {
      data: { id: string; codigo_pai: string }[] | null;
    }
    : { data: [] };
  // Embed da família na mesma query: origem/kit_multiplicador têm de sair da MESMA linha escolhida
  // (origem define a alíquota, ADR-0055), e o `codigo_pai` é o que desambigua o SKU duplicado.
  // Teto: PostgREST corta em 1000 linhas — ~156 skus × até 3 duplicatas hoje. Se a org crescer,
  // paginar com `.range()` (mesma exposição da consulta de famílias acima).
  const { data: variacoesItem } = skus.length
    ? await admin.from('variacoes')
      .select('codigo, custo, altura_cm, largura_cm, comprimento_cm, peso_gramas, atualizado_em, familias!inner(codigo_pai, origem, kit_multiplicador)')
      .eq('org_id', orgId).in('codigo', skus) as { data: LinhaVariacaoPorCodigo[] | null }
    : { data: [] };
  const variacaoPorChave = escolherVariacaoPorCodigo(variacoesItem ?? []);

  const codigoPaiPorAnuncio = new Map((anuncios ?? []).map((a) => [a.id, a.codigo_pai]));

  for (const it of itens ?? []) {
    const codigoPai = codigoPaiPorAnuncio.get(it.anuncio_externo_id) ?? null;
    const variacao = codigoPai ? variacaoPorChave.get(chaveVariacao(codigoPai, it.sku)) : undefined;
    catalogo.push({
      itemId: it.item_externo_id,
      codigo: it.sku,
      codigoPai,
      custo: variacao?.custo ?? null,
      origem: variacao?.origem ?? null,
      kitMultiplicador: variacao?.kitMultiplicador ?? null,
      medidas: variacao?.medidas ?? null,
    });
  }

  return catalogo;
}

// ─── HTTP handler ───────────────────────────────────────────────────────────

function toWire(c: ComponenteEnriquecido) {
  return {
    user_product_id: c.userProductId,
    item_id: c.itemId,
    title: c.title,
    type: c.type,
    thumbnail_url: c.thumbnailUrl,
    category_name: c.categoryName,
    estoque: c.estoque,
    reasons: c.reasons,
    codigo: c.codigo,
    codigo_pai: c.codigoPai,
    custo: c.custo,
    origem: c.origem,
    kit_multiplicador: c.kitMultiplicador,
    preco_atual_ml: c.precoAtualML,
    categoria_ml_id: c.categoriaMlId,
    listing_type_id: c.listingTypeId,
    medidas: c.medidas && {
      altura_cm: c.medidas.alturaCm, largura_cm: c.medidas.larguraCm,
      comprimento_cm: c.medidas.comprimentoCm, peso_gramas: c.medidas.pesoGramas,
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleOptions();
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  let context: Awaited<ReturnType<typeof requireUserOrg>>;
  try { context = await requireUserOrg(req); }
  catch (resp) { if (resp instanceof Response) return resp; throw resp; }
  const { orgId } = context;

  const admin = adminClient();

  // ADR-0222: admin, suporte full ou membro com a permissão criar_kits.
  if (!podeCriarKit(context)) {
    await auditarOperacaoSuporte(admin, context, { type: 'org', id: orgId }, 'denied');
    return json({ error: 'Sem permissão para criar kits. Peça a um administrador.' }, 403);
  }

  let body: { search_text?: unknown } = {};
  try { body = await req.json(); } catch { /* corpo vazio é válido — busca sem filtro */ }
  const searchText = typeof body.search_text === 'string' && body.search_text.trim() ? body.search_text.trim() : undefined;

  const conexao = await resolverConexao(admin, orgId, 'mercado_livre');
  if (!conexao || !conexao.contaExternaId) {
    return json({ error: 'Organização sem conexão com o Mercado Livre', motivo: 'sem_conexao_ml' }, 409);
  }
  const sellerId = conexao.contaExternaId;

  let token: string;
  try { token = await getValidAccessTokenConexao(conexao); }
  catch (e) {
    console.error('buscar_componentes_kit_virtual_token_falhou', { orgId, erro: String(e) });
    return json({ error: 'Falha ao renovar credencial do Mercado Livre' }, 502);
  }

  const deps: BuscarComponentesDeps = {
    buscarPagina: (hash) => buscarPaginaML(token, sellerId, searchText, hash),
    listarItemIdsLocais: () => listarItemIdsLocais(admin, orgId),
    buscarUserProductIds: (itemIds) => buscarUserProductIdsML(token, itemIds),
    buscarCatalogoLocal: (itemIds) => buscarCatalogoLocal(admin, orgId, itemIds),
  };

  try {
    const t0 = Date.now();
    const resultado = await buscarComponentesKitVirtual(deps);
    console.log('buscar_componentes_kit_virtual_ok', {
      orgId, ms: Date.now() - t0, candidatos: resultado.elegiveis.length + resultado.inelegiveis.length,
      listaIncompleta: resultado.listaIncompleta,
    });
    return json({
      ok: true,
      lista_incompleta: resultado.listaIncompleta,
      elegiveis: resultado.elegiveis.map(toWire),
      inelegiveis: resultado.inelegiveis.map(toWire),
    });
  } catch (e) {
    console.error('buscar_componentes_kit_virtual_falhou', { orgId, erro: String(e) });
    return json({ error: 'Falha ao buscar componentes no Mercado Livre' }, 502);
  }
});
