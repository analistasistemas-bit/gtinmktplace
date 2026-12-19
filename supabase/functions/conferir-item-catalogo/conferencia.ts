// ADR-0229: a cópia de catálogo nova que o ML cria é avisada pelo tópico `items`. Este módulo acha a
// variação dona da cópia e decide a escrita; a conferência da ficha é a do ADR-0228 (`conferirFicha`).
// Nunca faz opt-in: só confere a cópia avisada.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { mensagemVinculoDivergente } from '../_shared/ml/catalogo.ts';

export interface CopiaLida {
  id?: string;
  seller_id?: number | string | null;
  status?: string | null;
  catalog_listing?: boolean;
  catalog_product_id?: string | null;
  item_relations?: Array<{ id?: string | null; variation_id?: number | string | null }> | null;
}

export interface RelacaoCopia { principal: string; variationId: string | null; cpid: string }

/**
 * Cópia de catálogo do próprio vendedor com ficha e UMA relação → {principal, variação, ficha}.
 * 'nao_copia': anúncio comum, de outro vendedor ou com várias relações (nada a conferir).
 * 'encerrada': cópia já fechada (o próprio dono encerrou) — nada a conferir (ADR-0228 faz igual).
 * 'incompleta': de catálogo, sem ficha ou relação — cópia ainda sendo montada pelo ML ou item que já
 * nasce de catálogo (UP FLEX); o worker decide.
 */
export function relacaoDaCopia(item: CopiaLida, sellerId: string): RelacaoCopia | 'nao_copia' | 'encerrada' | 'incompleta' {
  if (item.catalog_listing !== true || String(item.seller_id) !== sellerId) return 'nao_copia';
  if (item.status === 'closed') return 'encerrada';
  const rels = (item.item_relations ?? []).filter((r) => !!r?.id);
  if (!item.catalog_product_id || rels.length === 0) return 'incompleta';
  if (rels.length > 1) return 'nao_copia';
  const v = rels[0].variation_id;
  return { principal: rels[0].id!, variationId: v == null ? null : String(v), cpid: item.catalog_product_id };
}

/** O item avisado é um anúncio nosso (raiz, partição ou filho UP)? Item que já nasce de catálogo é
 *  conferido pelo `vincular-catalogo` (ADR-0228, `auto_divergentes`), não aqui. Erro de banco lança. */
export async function ehAnuncioLocal(admin: SupabaseClient, orgId: string, itemId: string): Promise<boolean> {
  for (const [tabela, coluna] of [['anuncios_externos_itens', 'item_externo_id'], ['anuncios_externos', 'item_externo_id'], ['familias', 'ml_item_id']] as const) {
    const { data, error } = await admin.from(tabela).select('id').eq('org_id', orgId).eq(coluna, itemId).limit(1);
    falha(`${tabela} (local)`, error);
    if ((data ?? []).length > 0) return true;
  }
  return false;
}

export interface AlvoConferencia {
  tabela: 'variacoes' | 'anuncios_externos_itens';
  id: string;
  sku: string;
  cor: string | null;
  gtin: string | null;
  familiaId: string;
  catalog_status: string | null;
  catalog_erro: string | null;
}

const falha = (q: string, e: { message: string } | null) => { if (e) throw new Error(`${q}: ${e.message}`); };

/**
 * Reingest (UPDATE) copia a variação para uma família nova herdando `ml_variation_id`: várias linhas
 * apontam para a mesma variação do ML. Vale a da família publicada mais recente (mesma regra da galeria,
 * `carregarAnuncio`). Empate ou nenhuma publicada → null.
 */
async function daFamiliaVigente<T extends { familia_id: string }>(admin: SupabaseClient, orgId: string, linhas: T[]): Promise<T | null> {
  if (linhas.length <= 1) return linhas[0] ?? null;
  const { data: fams, error } = await admin.from('familias').select('id, publicado_em')
    .eq('org_id', orgId).in('id', [...new Set(linhas.map((l) => l.familia_id))]).not('publicado_em', 'is', null)
    .order('publicado_em', { ascending: false });
  falha('familias (vigente)', error);
  const vigente = (fams ?? [])[0] as { id: string } | undefined;
  if (!vigente) return null;
  const daVigente = linhas.filter((l) => l.familia_id === vigente.id);
  return daVigente.length === 1 ? daVigente[0] : null;
}

/**
 * Linha local dona da cópia, dentro da org. UP: o principal é um item filho (`anuncios_externos_itens`),
 * cor/GTIN vêm da variação dele. Legacy (inclusive partição): a variação pelo `ml_variation_id` da relação
 * (item plano: o sentinela = id do principal). Ambíguo ou ausente → null (nada é escrito). Erro de banco lança.
 */
export async function resolverAlvo(admin: SupabaseClient, orgId: string, rel: RelacaoCopia): Promise<AlvoConferencia | null> {
  const { data: filho, error: e1 } = await admin.from('anuncios_externos_itens')
    .select('id, sku, variacao_id, anuncio_externo_id, catalog_status, catalog_erro')
    .eq('org_id', orgId).eq('item_externo_id', rel.principal).maybeSingle();
  falha('anuncios_externos_itens', e1);
  if (filho) {
    const { data: raiz, error: e2 } = await admin.from('anuncios_externos')
      .select('codigo_pai').eq('id', filho.anuncio_externo_id).eq('org_id', orgId).maybeSingle();
    falha('anuncios_externos', e2);
    if (!raiz) return null; // item de outra org
    let q = admin.from('variacoes').select('id, familia_id, gtin, cor').eq('org_id', orgId);
    q = filho.variacao_id ? q.eq('id', filho.variacao_id) : q.eq('codigo', filho.sku);
    const { data: vars, error: e3 } = await q;
    falha('variacoes (UP)', e3);
    const v = await daFamiliaVigente(admin, orgId, (vars ?? []) as Array<{ id: string; familia_id: string; gtin: string | null; cor: string | null }>);
    if (!v) return null;
    return {
      tabela: 'anuncios_externos_itens', id: filho.id, sku: filho.sku, cor: v.cor ?? null, gtin: v.gtin ?? null,
      familiaId: v.familia_id, catalog_status: filho.catalog_status ?? null, catalog_erro: filho.catalog_erro ?? null,
    };
  }
  const { data: vars, error: e4 } = await admin.from('variacoes')
    .select('id, codigo, familia_id, gtin, cor, catalog_status, catalog_erro')
    .eq('org_id', orgId).eq('ml_variation_id', rel.variationId ?? rel.principal).eq('excluida_da_publicacao', false);
  falha('variacoes (Legacy)', e4);
  const v = await daFamiliaVigente(admin, orgId, (vars ?? []) as Array<{
    id: string; codigo: string; familia_id: string; gtin: string | null; cor: string | null; catalog_status: string | null; catalog_erro: string | null;
  }>);
  if (!v) return null;
  return {
    tabela: 'variacoes', id: v.id, sku: v.codigo, cor: v.cor ?? null, gtin: v.gtin ?? null, familiaId: v.familia_id,
    catalog_status: v.catalog_status ?? null, catalog_erro: v.catalog_erro ?? null,
  };
}

/** Escrita de uma cópia divergente (mesmo formato do ADR-0228). O alerta é deduplicado pela chave cópia+ficha. */
export function escritaDivergente(
  alvo: AlvoConferencia,
  c: { cpid: string; motivo: string; corFicha: string | null; incerta: boolean },
): { catalog_status: 'ficha_divergente'; catalog_product_id: string; catalog_erro: string } {
  return { catalog_status: 'ficha_divergente', catalog_product_id: c.cpid, catalog_erro: mensagemVinculoDivergente(c, alvo.cor) };
}
