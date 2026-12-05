// ADR-0216 (revisão Fable): "a família já tem item no ML" = item criado de fato. A raiz UP nasce em
// anuncios_externos com item_externo_id null ANTES da saga e fica se o 1º POST falhar — linha sozinha
// não prova item. Conta: partição com item_externo_id, ou filho com item_externo_id ou status que pode
// ter item (criacao_incerta etc.; só 'pendente'/'erro' garantem que não há). Erro de leitura lança.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';

const SEM_ITEM = ['pendente', 'erro'];

export async function temItemNoML(sb: SupabaseClient, codigoPai: string, orgId?: string): Promise<boolean> {
  let q = sb.from('anuncios_externos').select('id, item_externo_id').eq('canal', 'mercado_livre').eq('codigo_pai', codigoPai);
  if (orgId) q = q.eq('org_id', orgId);
  const { data: raizes, error } = await q;
  if (error) throw new Error(`anuncios_externos: ${error.message}`);
  const linhas = (raizes ?? []) as { id: string; item_externo_id: string | null }[];
  if (linhas.some((r) => r.item_externo_id)) return true;
  if (linhas.length === 0) return false;
  const { data: filhos, error: fErr } = await sb.from('anuncios_externos_itens').select('item_externo_id, status')
    .in('anuncio_externo_id', linhas.map((r) => r.id));
  if (fErr) throw new Error(`anuncios_externos_itens: ${fErr.message}`);
  return ((filhos ?? []) as { item_externo_id: string | null; status: string }[])
    .some((f) => f.item_externo_id || !SEM_ITEM.includes(f.status));
}
