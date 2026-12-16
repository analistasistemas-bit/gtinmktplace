// ADR-0223: a base de um kit vinculado está no Full? Lê os itens publicados da base e o `shipping` deles no ML.
// `'erro'` = não deu para saber (leitura local ou do ML falhou): o chamador não pode presumir "fora do Full".
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { ehFull } from './full.ts';
import { caminhoMultiget, comoEnvelopeAntigo } from './multiget.ts';

type Linha = { code?: number; body?: { id?: unknown; shipping?: { logistic_type?: unknown }; item_relations?: unknown; user_product_id?: unknown } };
const API = 'https://api.mercadolibre.com';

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
    const r = await itemNoFullML([...ids], getToken, fetchLike, baseCodigoPai);
    return r === 'erro' ? 'erro' : r !== null;
  } catch (e) {
    console.error('base_full_leitura_falhou', baseCodigoPai, String(e));
    return 'erro';
  }
}

/**
 * ADR-0223 §5: algum destes itens está no Full? Cobre o `shipping` dos itens, das cópias de catálogo (item_relations)
 * e os locais do UP (`meli_facility`). Devolve o id do item (ou do UP) no Full, null se nenhum, 'erro' se não deu para
 * saber. `upConhecido` (a saga já sabe o UP do item): o `/stock` dele é lido mesmo que o item venha sem
 * `user_product_id`; item que informa outro UP é leitura inconclusiva ('erro').
 */
export async function itemNoFullML(
  ids: string[], getToken: () => Promise<string>, fetchLike: typeof fetch = fetch, rotulo = '', upConhecido?: string,
): Promise<string | null | 'erro'> {
  try {
    const auth = async () => ({ headers: { Authorization: `Bearer ${await getToken()}` } });
    // ADR-0223 §5: a cópia de catálogo (item_relations) e os locais do UP (meli_facility) também contam.
    const relacionados = new Set<string>();
    const ups = new Set<string>();
    /** id no Full; 'erro' = algum id não lido; null = nenhum. */
    const lerItens = async (lista: string[], atributos: string): Promise<string | null | 'erro'> => {
      for (let i = 0; i < lista.length; i += 20) {
        const bloco = lista.slice(i, i + 20);
        const r = await fetchLike(`${API}${caminhoMultiget(bloco, atributos)}`, await auth());
        if (!r.ok) return 'erro';
        const linhas = comoEnvelopeAntigo(await r.json(), bloco);
        if (!Array.isArray(linhas)) return 'erro';
        const lidos = new Set<string>();
        for (const l of linhas as Linha[]) {
          if (l?.code !== 200 || !l.body?.id) continue;
          lidos.add(String(l.body.id));
          // UP do item divergente do conhecido não prova nada sobre o kit: reagenda antes de decidir pelo Full (R2).
          const upItem = l.body.user_product_id;
          if (upConhecido && typeof upItem === 'string' && upItem && upItem !== upConhecido) {
            console.warn('itens_full_up_divergente', { rotulo, upConhecido, doItem: [upItem] });
            return 'erro';
          }
          const lt = l.body.shipping?.logistic_type;
          if (ehFull(typeof lt === 'string' ? lt : null)) return String(l.body.id);
          if (typeof l.body.user_product_id === 'string' && l.body.user_product_id) ups.add(l.body.user_product_id);
          for (const rel of Array.isArray(l.body.item_relations) ? l.body.item_relations : []) {
            const id = (rel as { id?: unknown } | null)?.id;
            if (typeof id === 'string' && id && !ids.includes(id)) relacionados.add(id);
          }
        }
        const ausentes = bloco.filter((id) => !lidos.has(id));
        if (ausentes.length > 0) {
          console.error('base_full_itens_nao_lidos', rotulo, ausentes.join(','));
          return 'erro';
        }
      }
      return null;
    };
    const principais = await lerItens([...ids], 'id,shipping,item_relations,user_product_id');
    if (principais !== null) return principais;
    if (upConhecido) {
      const outros = [...ups].filter((u) => u !== upConhecido);
      if (outros.length > 0) {
        console.warn('itens_full_up_divergente', { rotulo, upConhecido, doItem: outros });
        return 'erro';
      }
      ups.add(upConhecido);
    }
    const copias = await lerItens([...relacionados], 'id,shipping');
    if (copias !== null) return copias;
    for (const up of ups) {
      const r = await fetchLike(`${API}/user-products/${encodeURIComponent(up)}/stock`, await auth());
      if (!r.ok) {
        console.warn('stock_nao_lido', { up, http: r.status });
        return 'erro';
      }
      const locais = (await r.json() as { locations?: unknown } | null)?.locations;
      // 200 com estrutura ilegível (sem array ou local sem `type` texto não vazio) é leitura inconclusiva, não "fora do Full".
      if (!Array.isArray(locais) || locais.some((l) => !tipoLegivel((l as { type?: unknown } | null)?.type))) {
        console.warn('stock_nao_lido', { up, http: r.status });
        return 'erro';
      }
      if (locais.some((l) => (l as { type: string }).type === 'meli_facility')) return up;
    }
    return null;
  } catch (e) {
    console.error('itens_full_leitura_falhou', rotulo, String(e));
    return 'erro';
  }
}

const tipoLegivel = (t: unknown) => typeof t === 'string' && t.trim() !== '';
