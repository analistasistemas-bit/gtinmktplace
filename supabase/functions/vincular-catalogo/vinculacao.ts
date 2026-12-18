// ADR-0088 Fase 2 — roteamento da vinculação de catálogo: família User Products (N itens filhos,
// cada cor um item ML separado) vs. Legacy (1 item, N variações). Detecta UP pela presença de
// linhas em `anuncios_externos_itens` (mesmo padrão de guard de remover-publicado) e roteia para
// `vincularItensCatalogoUP` (por item) ou `vincularVariacoesCatalogo` (por variação). O GTIN dos
// itens filhos NÃO é duplicado no schema: é lido aqui, via join com `variacoes`.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import {
  vincularItensCatalogoUP,
  vincularVariacoesCatalogo,
  type ItemCatalogoRow,
  type ResumoCatalogo,
  type VarCatalogoRow,
} from '../_shared/ml/catalogo.ts';

export interface FilhoCatalogoUP extends ItemCatalogoRow {
  variacao_id: string | null;
  sku: string;
  cor: string | null; // join com variacoes; alerta no-match (ADR-0036) e trava de cor da ficha (ADR-0228)
}

/** GTIN do filho por variacao_id (quando presente no mapa), com fallback por sku. null se nenhum. */
export function resolverGtinFilho(
  filho: { variacao_id: string | null; sku: string },
  porVariacaoId: Map<string, string | null>,
  porSku: Map<string, string | null>,
): string | null {
  if (filho.variacao_id && porVariacaoId.has(filho.variacao_id)) return porVariacaoId.get(filho.variacao_id) ?? null;
  return porSku.get(filho.sku) ?? null;
}

/**
 * Carrega os itens filhos UP NÃO retirados de uma família (join raiz→filhos por
 * org_id+codigo_pai+canal) com gtin+cor resolvidos via `variacoes`. Família Legacy (sem linhas em
 * `anuncios_externos_itens`) → []. É a detecção que decide o roteamento em `rodarVinculacaoCatalogo`.
 */
export async function carregarFilhosCatalogoUP(
  admin: SupabaseClient,
  args: { orgId: string; codigoPai: string; canal: string; familiaId: string },
): Promise<FilhoCatalogoUP[]> {
  // Partição 0: hoje é a única que a saga UP escreve (o split, publicar-split-ml, ainda não está
  // integrado — ADR-0088 Fase 2). Trava explícita pra não misturar filhos de partições diferentes
  // no dia em que o split for wireado (revisão de código, achado #3).
  const { data: raizes, error: errRaizes } = await admin.from('anuncios_externos')
    .select('id').eq('org_id', args.orgId).eq('codigo_pai', args.codigoPai).eq('canal', args.canal).eq('particao', 0);
  if (errRaizes) throw new Error(`carregarFilhosCatalogoUP (raízes): ${errRaizes.message}`);
  const rootIds = (raizes ?? []).map((r: { id: string }) => r.id);
  if (rootIds.length === 0) return [];

  const { data: itens, error: errItens } = await admin.from('anuncios_externos_itens')
    .select('id, item_externo_id, variacao_id, sku, catalog_product_id, catalog_listing_id, catalog_status, catalog_erro')
    .in('anuncio_externo_id', rootIds).eq('retirado', false);
  if (errItens) throw new Error(`carregarFilhosCatalogoUP (itens): ${errItens.message}`);
  if (!itens || itens.length === 0) return [];

  // Sem as variações, GTIN e cor viram null e a trava de cor deixa de valer (ADR-0228, revisão r2):
  // propaga para o retry do worker em vez de avaliar os filhos às cegas.
  const { data: variacoes, error: errVariacoes } = await admin.from('variacoes')
    .select('id, codigo, gtin, cor').eq('familia_id', args.familiaId);
  if (errVariacoes) throw new Error(`carregarFilhosCatalogoUP (variações): ${errVariacoes.message}`);
  const porVariacaoId = new Map<string, string | null>();
  const porSku = new Map<string, string | null>();
  const corPorSku = new Map<string, string | null>();
  const corPorId = new Map<string, string | null>();
  for (const v of (variacoes ?? []) as Array<{ id: string; codigo: string; gtin: string | null; cor: string | null }>) {
    porVariacaoId.set(v.id, v.gtin);
    porSku.set(v.codigo, v.gtin);
    corPorSku.set(v.codigo, v.cor);
    corPorId.set(v.id, v.cor);
  }
  // Mesma resolução do GTIN (variacao_id, depois sku); sem nenhuma, o filho fica pendente (ADR-0228).
  const casa = (variacaoId: string | null, sku: string) =>
    (variacaoId != null && porVariacaoId.has(variacaoId)) || porSku.has(sku);
  const corDe = (variacaoId: string | null, sku: string) =>
    variacaoId != null && corPorId.has(variacaoId) ? corPorId.get(variacaoId) ?? null : corPorSku.get(sku) ?? null;

  return (itens as Array<Record<string, unknown>>).map((it) => ({
    id: it.id as string,
    item_externo_id: (it.item_externo_id as string | null) ?? null,
    variacao_id: (it.variacao_id as string | null) ?? null,
    sku: it.sku as string,
    cor: corDe((it.variacao_id as string | null) ?? null, it.sku as string),
    sem_variacao_local: !casa((it.variacao_id as string | null) ?? null, it.sku as string),
    catalog_status: (it.catalog_status as string | null) ?? null,
    catalog_erro: (it.catalog_erro as string | null) ?? null,
    gtin: resolverGtinFilho({ variacao_id: (it.variacao_id as string | null) ?? null, sku: it.sku as string }, porVariacaoId, porSku),
    catalog_product_id: (it.catalog_product_id as string | null) ?? null,
    catalog_listing_id: (it.catalog_listing_id as string | null) ?? null,
  }));
}

/**
 * ADR-0151 D-5: kit vinculado publica sem GTIN por design, então o catálogo SEMPRE o
 * classifica como divergente (sem_produto/nao_elegivel). Alertar aqui seria ruído garantido,
 * uma vez por publicação de kit. Risco aceito e registrado no ADR: em categoria onde o ML
 * EXIGE catálogo, ele pode pausar o kit sem aviso nosso.
 *
 * Checado ANTES de qualquer vinculação/alerta (o worker chama isto logo após carregar a
 * família, antes de resolver conexão/token). `null` = não é kit, segue o fluxo normal.
 */
export function guardKitVinculado(
  familia: { kit_multiplicador: number | null },
): { status: number; body: { ok: true; skip: string } } | null {
  if (familia.kit_multiplicador == null) return null;
  return { status: 200, body: { ok: true, skip: 'kit vinculado — sem catálogo por design' } };
}

/**
 * Anúncio de SKU único (sem variação no ML): Legacy item plano (ADR-0084: a única variação guarda o
 * próprio ml_item_id) ou família UP com 1 item só. O alerta no-match deixa de falar em "variação X"
 * — a cor ali vem da foto, não de uma variação que o operador consiga achar na UI do ML.
 */
export function anuncioSemVariacao(
  a:
    | { tipo: 'legacy'; mlItemId: string; variacoes: Array<{ ml_variation_id: string | null; excluida_da_publicacao?: boolean | null }> }
    | { tipo: 'up'; mlItemId: string; qtdItensUP: number },
): boolean {
  if (a.tipo === 'up') return a.qtdItensUP === 1;
  // Mesmo recorte da vinculação: linha excluída da publicação não existe no anúncio.
  const publicadas = a.variacoes.filter((v) => !v.excluida_da_publicacao);
  return publicadas.length === 1 && publicadas[0].ml_variation_id === a.mlItemId;
}

/**
 * ADR-0195: o espelho do catálogo grava na partição 0. Em família dividida, só os SKUs do mapa dela:
 * reinserir os das outras partições poluía o mapa e a ancoragem.
 */
export function variacoesDoEspelho<T extends { codigo: string }>(
  variacoes: T[],
  particoes: Array<{ particao: number; variacoes_externas: Record<string, unknown> | null }>,
): T[] {
  if (particoes.length < 2) return variacoes;
  const mapa = particoes.find((p) => p.particao === 0)?.variacoes_externas ?? {};
  return variacoes.filter((v) => v.codigo in mapa);
}

export interface RodarVinculacaoDeps {
  vincularUP?: typeof vincularItensCatalogoUP;
  vincularLegacy?: typeof vincularVariacoesCatalogo;
}

export type ResultadoVinculacao =
  | { tipo: 'up'; resumo: ResumoCatalogo; filhos: FilhoCatalogoUP[] }
  | { tipo: 'legacy'; resumo: ResumoCatalogo }
  | { tipo: 'sem_variacoes' };

/**
 * Roteia a vinculação: se a família tem itens filhos UP, vincula por item; senão, cai no caminho
 * Legacy por variação (exatamente como antes). Carrega os filhos ANTES de qualquer lógica por
 * variação — uma família UP tem `variacoes.ml_variation_id = null`, então rodar o Legacy nela
 * marcaria todas as cores como não-elegíveis em silêncio (ADR-0088 §5).
 */
export async function rodarVinculacaoCatalogo(
  admin: SupabaseClient,
  token: string,
  familia: { id: string; org_id: string; codigo_pai: string; ml_item_id: string },
  canal: string,
  deps: RodarVinculacaoDeps = {},
): Promise<ResultadoVinculacao> {
  const vincularUP = deps.vincularUP ?? vincularItensCatalogoUP;
  const vincularLegacy = deps.vincularLegacy ?? vincularVariacoesCatalogo;

  const filhos = await carregarFilhosCatalogoUP(admin, {
    orgId: familia.org_id, codigoPai: familia.codigo_pai, canal, familiaId: familia.id,
  });
  if (filhos.length > 0) {
    const resumo = await vincularUP(token, admin, filhos);
    return { tipo: 'up', resumo, filhos };
  }

  const { data: variacoes, error: errVariacoes } = await admin.from('variacoes')
    .select('id, codigo, gtin, cor, ml_variation_id, catalog_product_id, catalog_listing_id, catalog_status, catalog_erro')
    .eq('familia_id', familia.id).eq('excluida_da_publicacao', false);
  // Falha de leitura não é "sem variações": propaga para o retry do worker (ADR-0228, revisão r4).
  if (errVariacoes) throw new Error(`variações da família ${familia.id}: ${errVariacoes.message}`);
  if (!variacoes || variacoes.length === 0) return { tipo: 'sem_variacoes' };

  const resumo = await vincularLegacy(token, admin, familia.ml_item_id, variacoes as unknown as VarCatalogoRow[]);
  return { tipo: 'legacy', resumo };
}
