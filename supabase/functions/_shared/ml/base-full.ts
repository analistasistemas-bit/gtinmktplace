// ADR-0223: a base de um kit vinculado está no Full? Lê os itens publicados da base e o `shipping` deles no ML.
// `'erro'` = não deu para saber (leitura local ou do ML falhou): o chamador não pode presumir "fora do Full".
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { ehFull } from './full.ts';
import { caminhoMultiget, comoEnvelopeAntigo } from './multiget.ts';

type Linha = { code?: number; body?: { id?: unknown; shipping?: { logistic_type?: unknown } } };

export async function baseTemFullML(
  admin: SupabaseClient, orgId: string, baseCodigoPai: string,
  getToken: () => Promise<string>, fetchLike: typeof fetch = fetch,
): Promise<boolean | 'erro'> {
  try {
    const { data: anuncios, error } = await admin.from('anuncios_externos')
      .select('id, item_externo_id')
      .eq('org_id', orgId).eq('codigo_pai', baseCodigoPai).eq('canal', 'mercado_livre').eq('status', 'publicado');
    if (error) return 'erro';
    const ids = new Set<string>((anuncios ?? []).map((a) => a.item_externo_id as string | null).filter((x): x is string => !!x));
    const raizes = (anuncios ?? []).map((a) => a.id as string);
    if (raizes.length > 0) {
      const { data: filhos, error: e2 } = await admin.from('anuncios_externos_itens')
        .select('item_externo_id, retirado').eq('org_id', orgId).in('anuncio_externo_id', raizes);
      if (e2) return 'erro';
      for (const f of filhos ?? []) if (!f.retirado && f.item_externo_id) ids.add(f.item_externo_id as string);
    }
    const lista = [...ids];
    let achou = false;
    for (let i = 0; i < lista.length; i += 20) {
      const bloco = lista.slice(i, i + 20);
      const r = await fetchLike(`https://api.mercadolibre.com${caminhoMultiget(bloco, 'id,shipping')}`,
        { headers: { Authorization: `Bearer ${await getToken()}` } });
      if (!r.ok) return 'erro';
      const linhas = comoEnvelopeAntigo(await r.json(), bloco);
      if (!Array.isArray(linhas)) return 'erro';
      const lidos = new Set<string>();
      for (const l of linhas as Linha[]) {
        if (l?.code !== 200 || !l.body?.id) continue;
        lidos.add(String(l.body.id));
        const lt = l.body.shipping?.logistic_type;
        if (ehFull(typeof lt === 'string' ? lt : null)) achou = true;
      }
      if (achou) break;
      const ausentes = bloco.filter((id) => !lidos.has(id));
      if (ausentes.length > 0) {
        console.error('base_full_itens_nao_lidos', baseCodigoPai, ausentes.join(','));
        return 'erro';
      }
    }
    return achou;
  } catch (e) {
    console.error('base_full_leitura_falhou', baseCodigoPai, String(e));
    return 'erro';
  }
}
