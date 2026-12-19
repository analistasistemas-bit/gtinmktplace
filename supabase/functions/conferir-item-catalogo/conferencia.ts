// ADR-0229: a cópia de catálogo nova que o ML cria é avisada pelo tópico `items`. Este módulo acha a
// variação dona da cópia e decide a escrita; a conferência da ficha é a do ADR-0228 (`conferirFicha`).
// Nunca faz opt-in: só confere a cópia avisada.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { mensagemVinculoDivergente } from '../_shared/ml/catalogo.ts';

export interface CopiaLida {
  id?: string;
  seller_id?: number | string | null;
  catalog_listing?: boolean;
  catalog_product_id?: string | null;
  item_relations?: Array<{ id?: string | null; variation_id?: number | string | null }> | null;
}

export interface RelacaoCopia { principal: string; variationId: string | null; cpid: string }

/**
 * Cópia de catálogo do próprio vendedor com ficha e UMA relação → {principal, variação, ficha}.
 * 'nao_copia': anúncio comum, de outro vendedor ou com várias relações (nada a conferir).
 * 'incompleta': cópia do vendedor ainda sem ficha ou relação (o ML completa logo depois) → tentar de novo.
 */
export function relacaoDaCopia(item: CopiaLida, sellerId: string): RelacaoCopia | 'nao_copia' | 'incompleta' {
  if (item.catalog_listing !== true || String(item.seller_id) !== sellerId) return 'nao_copia';
  const rels = (item.item_relations ?? []).filter((r) => !!r?.id);
  if (!item.catalog_product_id || rels.length === 0) return 'incompleta';
  if (rels.length > 1) return 'nao_copia';
  const v = rels[0].variation_id;
  return { principal: rels[0].id!, variationId: v == null ? null : String(v), cpid: item.catalog_product_id };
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
    if (!vars || vars.length !== 1) return null;
    return {
      tabela: 'anuncios_externos_itens', id: filho.id, sku: filho.sku, cor: vars[0].cor ?? null, gtin: vars[0].gtin ?? null,
      familiaId: vars[0].familia_id, catalog_status: filho.catalog_status ?? null, catalog_erro: filho.catalog_erro ?? null,
    };
  }
  const { data: vars, error: e4 } = await admin.from('variacoes')
    .select('id, codigo, familia_id, gtin, cor, catalog_status, catalog_erro')
    .eq('org_id', orgId).eq('ml_variation_id', rel.variationId ?? rel.principal).eq('excluida_da_publicacao', false);
  falha('variacoes (Legacy)', e4);
  if (!vars || vars.length !== 1) return null;
  const v = vars[0];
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
