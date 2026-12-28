// ADR-0233: logística dos itens do ML contando a cópia de catálogo (`item_relations`, ADR-0223 §5). Só leitura.
// Leitor próprio, e não um parâmetro em `lerLogisticasML`, para não mexer nas edges de publicação que o usam.
// ponytail: não lê `/user-products/{id}/stock` (seria uma chamada por variação); saldo `meli_facility` com o anúncio
// e a cópia fora do Full não é visto aqui. O espelho casa × CD (ADR-0224) é o caminho para isso.
import type { FetchLike } from '../ml/buscar-item.ts';
import { ehFull } from '../ml/full.ts';
import { caminhoMultiget, comoEnvelopeAntigo } from '../ml/multiget.ts';

type Logisticas = Record<string, string | null | 'erro'>;
type Linha = { code?: number; body?: { id?: unknown; shipping?: { logistic_type?: unknown }; item_relations?: unknown } };

export async function lerLogisticasComCatalogo(
  fetchLike: FetchLike, getToken: () => Promise<string>, itemIds: string[], apagados: Set<string>,
): Promise<Logisticas> {
  const copias = new Map<string, string[]>();
  const ler = async (ids: string[], sumidos: Set<string>): Promise<Logisticas> => {
    const out: Logisticas = Object.fromEntries(ids.map((id) => [id, 'erro' as const]));
    const blocos = Array.from({ length: Math.ceil(ids.length / 20) }, (_, i) => ids.slice(i * 20, i * 20 + 20));
    const lerBloco = async (bloco: string[]) => {
      try {
        const r = await fetchLike(`https://api.mercadolibre.com${caminhoMultiget(bloco, 'id,shipping,item_relations')}`,
          { headers: { Authorization: `Bearer ${await getToken()}` } });
        if (!r.ok) return;
        const linhas = comoEnvelopeAntigo(await r.json(), bloco);
        for (const l of (Array.isArray(linhas) ? linhas : []) as Linha[]) {
          const id = l?.body?.id;
          if (typeof id !== 'string' || !(id in out)) continue;
          if (l.code === 404) sumidos.add(id);
          if (l.code !== 200) continue;
          const lt = l.body!.shipping?.logistic_type;
          out[id] = typeof lt === 'string' ? lt : null;
          const rel = Array.isArray(l.body!.item_relations) ? l.body!.item_relations : [];
          copias.set(id, rel.map((x) => (x as { id?: unknown } | null)?.id).filter((x): x is string => typeof x === 'string' && !!x));
        }
      } catch (e) {
        console.error(`envio_full_logistica: bloco de ${bloco.length} falhou:`, String(e));
      }
    };
    // 5 blocos por vez: a loja piloto tem mais de 20.
    for (let i = 0; i < blocos.length; i += 5) await Promise.all(blocos.slice(i, i + 5).map(lerBloco));
    return out;
  };

  const itens = await ler(itemIds, apagados);
  const extras = [...new Set([...copias.values()].flat())].filter((id) => !(id in itens));
  const copiasApagadas = new Set<string>();
  const lidas: Logisticas = { ...itens, ...(extras.length ? await ler(extras, copiasApagadas) : {}) };
  return Object.fromEntries(itemIds.map((id) => {
    if (ehFull(itens[id])) return [id, itens[id]];
    const vivas = (copias.get(id) ?? []).filter((c) => !copiasApagadas.has(c) && !apagados.has(c));
    const full = vivas.find((c) => ehFull(lidas[c]));
    return [id, full ? lidas[full] : vivas.some((c) => lidas[c] === 'erro') ? 'erro' : itens[id]];
  }));
}
