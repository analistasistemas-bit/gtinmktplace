// ADR-0229: a cópia de catálogo nova que o ML cria é avisada pelo tópico `items`. Aqui só se descobre a
// família dona do anúncio principal; a conferência da ficha e o alerta são os do ADR-0228.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';

export interface ItemLido {
  id?: string;
  seller_id?: number | string | null;
  catalog_listing?: boolean;
  item_relations?: Array<{ id?: string | null }> | null;
}

/** Anúncios principais de uma cópia de catálogo do próprio vendedor; [] para qualquer outro item. */
export function principaisDaCopia(item: ItemLido, sellerId: string): string[] {
  if (item.catalog_listing !== true || String(item.seller_id) !== sellerId) return [];
  return [...new Set((item.item_relations ?? []).map((r) => r?.id).filter((id): id is string => !!id))];
}

/**
 * Famílias (da org) donas dos anúncios principais: Legacy pelo `familias.ml_item_id`, partição Legacy
 * pelo item da raiz em `anuncios_externos`, UP pelo item filho em `anuncios_externos_itens`. Erro de
 * banco lança (o worker devolve 502 e o QStash tenta de novo).
 */
export async function familiasPorPrincipais(admin: SupabaseClient, orgId: string, principais: string[]): Promise<string[]> {
  if (principais.length === 0) return [];
  const falha = (q: string, e: { message: string } | null) => { if (e) throw new Error(`${q}: ${e.message}`); };

  const { data: diretas, error: e1 } = await admin.from('familias')
    .select('id').eq('org_id', orgId).in('ml_item_id', principais);
  falha('familias', e1);

  const { data: filhos, error: e2 } = await admin.from('anuncios_externos_itens')
    .select('anuncio_externo_id').in('item_externo_id', principais);
  falha('anuncios_externos_itens', e2);
  const raizIds = (filhos ?? []).map((f: { anuncio_externo_id: string }) => f.anuncio_externo_id);

  const { data: raizesPorItem, error: e3 } = await admin.from('anuncios_externos')
    .select('codigo_pai').eq('org_id', orgId).eq('canal', 'mercado_livre').in('item_externo_id', principais);
  falha('anuncios_externos (item)', e3);
  let codigos = (raizesPorItem ?? []).map((r: { codigo_pai: string }) => r.codigo_pai);
  if (raizIds.length > 0) {
    const { data: raizes, error: e4 } = await admin.from('anuncios_externos')
      .select('codigo_pai').eq('org_id', orgId).eq('canal', 'mercado_livre').in('id', raizIds);
    falha('anuncios_externos (id)', e4);
    codigos = codigos.concat((raizes ?? []).map((r: { codigo_pai: string }) => r.codigo_pai));
  }

  let porCodigo: Array<{ id: string }> = [];
  if (codigos.length > 0) {
    const { data, error: e5 } = await admin.from('familias')
      .select('id').eq('org_id', orgId).in('codigo_pai', [...new Set(codigos)]).not('ml_item_id', 'is', null);
    falha('familias (codigo_pai)', e5);
    porCodigo = (data ?? []) as Array<{ id: string }>;
  }
  return [...new Set([...(diretas ?? []) as Array<{ id: string }>, ...porCodigo].map((f) => f.id))];
}
