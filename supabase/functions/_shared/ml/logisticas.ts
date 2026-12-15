// ADR-0223: logistic_type de itens do ML por multiget (blocos de 20). Bloco que falha, code != 200 ou id ausente → 'erro'
// (logística ilegível: quem chama nunca presume "fora do Full"). `apagados` (opcional) recebe os ids que o ML respondeu
// 404 por item (anúncio apagado): continuam 'erro', só a mensagem ao operador muda.
import type { FetchLike } from './buscar-item.ts';
import { caminhoMultiget, comoEnvelopeAntigo } from './multiget.ts';

export async function lerLogisticasML(
  fetchLike: FetchLike, getToken: () => Promise<string>, itemIds: string[], apagados?: Set<string>,
): Promise<Record<string, string | null | 'erro'>> {
  const out: Record<string, string | null | 'erro'> = Object.fromEntries(itemIds.map((id) => [id, 'erro' as const]));
  for (let i = 0; i < itemIds.length; i += 20) {
    const bloco = itemIds.slice(i, i + 20);
    try {
      const r = await fetchLike(`https://api.mercadolibre.com${caminhoMultiget(bloco, 'id,shipping')}`,
        { headers: { Authorization: `Bearer ${await getToken()}` } });
      if (!r.ok) continue;
      const linhas = comoEnvelopeAntigo(await r.json(), bloco);
      for (const l of (Array.isArray(linhas) ? linhas : []) as Array<{ code?: number; body?: { id?: unknown; shipping?: { logistic_type?: unknown } } }>) {
        if (l?.code === 404 && typeof l.body?.id === 'string' && l.body.id in out) apagados?.add(l.body.id);
        if (l?.code !== 200 || !l.body?.id) continue;
        const lt = l.body.shipping?.logistic_type;
        out[String(l.body.id)] = typeof lt === 'string' ? lt : null;
      }
    } catch (e) {
      console.error(`lerLogisticas UP: bloco de ${bloco.length} falhou:`, String(e));
    }
  }
  return out;
}
