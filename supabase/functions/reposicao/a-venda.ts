// ADR-0236: confere ao vivo, só leitura, se o Mercado Livre já parou de vender as peças reservadas para o Full.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { lerAnuncios, lerSaldos } from '../conferir-estoque-ml/deps.ts';
import { compararAnuncio } from '../_shared/estoque/divergencia.ts';
import { lerReservasFull, vendavel } from '../_shared/estoque/reserva-full.ts';
import type { EstoqueItem } from '../_shared/ml/ler-estoque-itens.ts';

/** SKUs sem prova de que saíram da venda: ML acima do vendável, item não lido ou sem vínculo. Vender menos que o vendável é seguro. */
export async function aindaAVenda(
  admin: SupabaseClient, orgId: string, codigos: string[],
  ler: (ids: string[]) => Promise<Record<string, EstoqueItem | 'erro'>>,
): Promise<string[]> {
  const alvo = new Set(codigos);
  const anuncios = (await lerAnuncios(admin, orgId)).anuncios.filter((a) => a.skus.some((s) => alvo.has(s.codigo)));
  const [saldos, reservas, lido] = await Promise.all([
    lerSaldos(admin, orgId, [...new Set(anuncios.flatMap((a) => a.skus.map((s) => s.codigo)))]),
    lerReservasFull(admin, orgId),
    ler(anuncios.map((a) => a.itemId)),
  ]);
  const ok = new Set<string>();
  const ruim = new Set<string>();
  for (const a of anuncios) {
    const skus = a.skus.map((s) => {
      const casa = saldos.get(s.codigo)?.estoque;
      return { ...s, saldo: casa === undefined ? null : vendavel(reservas, s.codigo, casa) };
    });
    const c = compararAnuncio({ ...a, skus }, lido[a.itemId]);
    for (const { codigo } of a.skus) {
      if (!alvo.has(codigo)) continue;
      const s = c.tipo === 'comparado' ? c.skus.find((x) => x.codigo === codigo) : undefined;
      // `fora` = já no Full ou anúncio que não vende.
      if (c.tipo === 'fora' || (s && s.saldoMl <= s.saldoLocal)) ok.add(codigo); else ruim.add(codigo);
    }
  }
  return codigos.filter((c) => ruim.has(c) || !ok.has(c));
}
