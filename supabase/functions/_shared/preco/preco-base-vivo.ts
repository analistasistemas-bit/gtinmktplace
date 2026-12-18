// Preço BASE (de tabela) vivo de itens do ML, ignorando promoção. Usado por "Adicionar variação"
// (ADR-0129): a cor nova nasce com o preço base das irmãs no ML, não com o `preco_publicacao`
// local — que nunca acompanhou o ML e fez 5 cores nascerem a R$ 58,90 em 12/11/2026 (base 69,90,
// oferta 64,00). Em promoção o ML devolve `price` = oferta e `original_price` = tabela.
// ponytail: só `original_price` vivo; se o ML não o devolver numa oferta de seller-promotions, cai
// no `price` (preço da oferta) — upgrade: cruzar com ml_promocao_itens.preco_original.
import { caminhoMultiget, comoEnvelopeAntigo } from '../ml/multiget.ts';

const API = 'https://api.mercadolibre.com';
const TIMEOUT_MS = 10_000;
const MAX_IDS = 20; // limite do /items/bulk por requisição

type Corpo = { id?: unknown; price?: unknown; original_price?: unknown; status?: unknown };

const positivo = (v: unknown): number | null => {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 0 ? n : null;
};

export function precoBaseDoItem(b: Pick<Corpo, 'price' | 'original_price'>): number | null {
  return positivo(b.original_price) ?? positivo(b.price);
}

/** Menor preço base entre os itens vivos lidos. `null` = não deu para ler (fail-closed): quem chama
 *  recusa em vez de cair em um preço local defasado. */
export async function lerPrecoBaseVivo(
  token: string, ids: string[], f: typeof fetch = fetch,
): Promise<number | null> {
  const unicos = [...new Set(ids)];
  if (unicos.length === 0) return null;
  try {
    // Todas as irmãs, em blocos (adendo 18/12): só as 20 primeiras perdia a mais barata. Bloco com erro → null.
    const bases: number[] = [];
    for (let i = 0; i < unicos.length; i += MAX_IDS) {
      const bloco = unicos.slice(i, i + MAX_IDS);
      const r = await f(`${API}${caminhoMultiget(bloco, 'id,price,original_price,status')}`, {
        headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!r.ok) return null;
      const envelope = comoEnvelopeAntigo(await r.json(), bloco);
      const linhas = Array.isArray(envelope) ? envelope : [];
      // Codex r1 #4: item ilegível (erro do ML dentro do 200) pode ser justo a irmã mais barata → null. 404 = item sumiu.
      // Codex r2 #4: bloco incompleto (irmã omitida ou 200 sem corpo) também não decide preço.
      // Codex r3 #5: cada linha é do id pedido na mesma posição; irmã aberta sem preço legível também não decide.
      if (linhas.length !== bloco.length) return null;
      for (const [k, l] of (linhas as { code?: number; body?: Corpo }[]).entries()) {
        if (l?.code === 404) continue;
        if (l?.code !== 200 || !l.body || l.body.id !== bloco[k]) return null;
        if (l.body.status === 'closed') continue;
        const p = precoBaseDoItem(l.body);
        if (p === null) return null;
        bases.push(p);
      }
    }
    return bases.length > 0 ? Math.min(...bases) : null;
  } catch (e) {
    console.error('preco-base-vivo: leitura falhou:', e);
    return null;
  }
}
