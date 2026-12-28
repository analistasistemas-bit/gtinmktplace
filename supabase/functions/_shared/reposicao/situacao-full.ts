// ADR-0233 — situação de cada produto publicado para o envio ao Full, com a logística lida AO VIVO no ML
// (ADR-0223: não é guardada no banco). Só leitura.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { paginarTudo } from '../pagina.ts';
import { ehFull } from '../ml/full.ts';
import type { SituacaoFull } from './tipos.ts';

export type LerLogisticas = (itemIds: string[], apagados: Set<string>) => Promise<Record<string, string | null | 'erro'>>;

/** Pior caso primeiro: Full > kit > não lida > fora. Produto só com anúncio apagado no ML (404) fica ausente. */
export function classificarSituacao(
  anuncios: { codigoPai: string; itemId: string }[], paisComKit: ReadonlySet<string>,
  logisticas: Record<string, string | null | 'erro'>, apagados: ReadonlySet<string>,
): Record<string, SituacaoFull> {
  const porPai = new Map<string, (string | null)[]>();
  for (const a of anuncios) {
    if (apagados.has(a.itemId)) continue;
    const lida = logisticas[a.itemId];
    porPai.set(a.codigoPai, [...(porPai.get(a.codigoPai) ?? []), lida === 'erro' || !lida ? null : lida]);
  }
  return Object.fromEntries([...porPai].map(([pai, ls]): [string, SituacaoFull] => [
    pai, ls.some(ehFull) ? 'full' : paisComKit.has(pai) ? 'kit' : ls.some((l) => l === null) ? 'nao_lida' : 'fora',
  ]));
}

export async function lerSituacaoFull(
  admin: SupabaseClient, orgId: string, lerLogisticas: LerLogisticas,
): Promise<Record<string, SituacaoFull>> {
  const [anunciosRow, vinculados, comVariacao, virtuais] = await Promise.all([
    paginarTudo<{ codigo_pai: string; item_externo_id: string | null; anuncios_externos_itens: { item_externo_id: string | null; retirado: boolean }[] }>(
      (de, ate) => admin.from('anuncios_externos')
        .select('codigo_pai, item_externo_id, anuncios_externos_itens(item_externo_id, retirado)')
        .eq('org_id', orgId).eq('canal', 'mercado_livre').order('id').range(de, ate)),
    paginarTudo<{ codigo_pai: string; kit_base_codigo_pai: string }>((de, ate) => admin.from('familias')
      .select('codigo_pai, kit_base_codigo_pai').eq('org_id', orgId).not('kit_base_codigo_pai', 'is', null).order('id').range(de, ate)),
    paginarTudo<{ codigo_pai_base: string }>((de, ate) => admin.from('kits_variacao')
      .select('codigo_pai_base').eq('org_id', orgId).neq('status', 'encerrado').order('id').range(de, ate)),
    paginarTudo<{ kits_virtuais_componentes: { codigo_pai: string | null }[] }>((de, ate) => admin.from('kits_virtuais')
      .select('kits_virtuais_componentes(codigo_pai)').eq('org_id', orgId).eq('status', 'publicado').order('id').range(de, ate)),
  ]);

  const anuncios = anunciosRow.flatMap((a) => {
    const ids = [a.item_externo_id, ...a.anuncios_externos_itens.filter((i) => !i.retirado).map((i) => i.item_externo_id)];
    return [...new Set(ids)].filter((id): id is string => !!id).map((itemId) => ({ codigoPai: a.codigo_pai, itemId }));
  });
  const publicados = new Set(anuncios.map((a) => a.codigoPai));
  const paisComKit = new Set([
    // Kit vinculado só trava a base se o kit tem anúncio.
    ...vinculados.filter((k) => publicados.has(k.codigo_pai)).map((k) => k.kit_base_codigo_pai),
    ...comVariacao.map((k) => k.codigo_pai_base),
    ...virtuais.flatMap((k) => k.kits_virtuais_componentes.map((c) => c.codigo_pai)).filter((p): p is string => !!p),
  ]);
  const ids = [...new Set(anuncios.map((a) => a.itemId))];
  const apagados = new Set<string>();
  const logisticas = ids.length ? await lerLogisticas(ids, apagados) : {};
  return classificarSituacao(anuncios, paisComKit, logisticas, apagados);
}
