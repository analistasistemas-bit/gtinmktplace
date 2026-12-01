// Leitura multiget de buscar-componentes-kit-virtual, extraída de index.ts para teste (ADR-0177).
// Movida sem alteração: mesma semântica de antes.
import { mlGet } from '../_shared/ml/http.ts';
import { caminhoMultiget, comoEnvelopeAntigo } from '../_shared/ml/multiget.ts';
import type { ItemBridge } from './processar.ts';

const API = 'https://api.mercadolibre.com';

// Multiget em lotes de 20 (limite do ML), mesmo padrão de _shared/ml/pedidos.ts:buscarGtinsDosItens
// — bloco que falha é ignorado (aqueles itens locais só não entram na ponte, não derrubam a busca).
// `price`/`category_id` viajam no MESMO multiget (Gap 1 do plano de entrega): preview-kit-virtual
// exige os dois por componente, e esta é a fonte confiável (service_role, org-scoped) pra eles —
// nunca o catálogo local, que não guarda preço nem categoria do ML.
// ponytail: 4 blocos em paralelo (era 1 por vez) — teto baixo p/ não estourar 429; subir se medir folga.
const BLOCOS_PARALELOS = 4;

export async function buscarUserProductIdsML(token: string, itemIds: string[]): Promise<ItemBridge[]> {
  const blocos: string[][] = [];
  for (let i = 0; i < itemIds.length; i += 20) blocos.push(itemIds.slice(i, i + 20));
  const ler = (bloco: string[]) =>
    mlGet(`${API}${caminhoMultiget(bloco, 'id,user_product_id,price,category_id,listing_type_id')}`, token)
      .then((r) => comoEnvelopeAntigo(r, bloco));
  const respostas: unknown[] = [];
  const falhos: string[][] = [];
  for (let i = 0; i < blocos.length; i += BLOCOS_PARALELOS) {
    const grupo = blocos.slice(i, i + BLOCOS_PARALELOS);
    const lidos = await Promise.all(grupo.map(ler));
    lidos.forEach((arr, j) => (Array.isArray(arr) ? respostas.push(arr) : falhos.push(grupo[j])));
  }
  // Bloco que falhou na onda paralela (429 em rajada) ganha mais uma chance, um por vez.
  for (const bloco of falhos) respostas.push(await ler(bloco));
  const out: ItemBridge[] = [];
  for (const arr of respostas) {
    if (!Array.isArray(arr)) continue;
    for (const entry of arr as {
      code?: number;
      body?: { id?: string; user_product_id?: string | null; price?: number | null; category_id?: string | null; listing_type_id?: string | null };
    }[]) {
      if (entry?.code !== 200 || !entry.body?.id) continue;
      out.push({
        itemId: entry.body.id,
        userProductId: entry.body.user_product_id ?? null,
        precoAtualML: typeof entry.body.price === 'number' ? entry.body.price : null,
        categoriaMlId: entry.body.category_id ?? null,
        listingTypeId: entry.body.listing_type_id ?? null,
      });
    }
  }
  return out;
}
