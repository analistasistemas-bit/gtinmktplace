// ADR-0236: confere ao vivo, só leitura, o que o Mercado Livre anuncia das peças de um plano.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { lerAnuncios, lerSaldos } from '../conferir-estoque-ml/deps.ts';
import { compararAnuncio } from '../_shared/estoque/divergencia.ts';
import { lerReservasFull, vendavel } from '../_shared/estoque/reserva-full.ts';
import type { EstoqueItem } from '../_shared/ml/ler-estoque-itens.ts';

export type MotivoMl = 'acima' | 'abaixo' | 'sem_leitura';

/**
 * SKUs reprovados. `saiu` (despachar): ML acima do vendável; vender menos é seguro. `igual` (reservar): ML diferente do
 * vendável, porque o envio da reserva escreve por cima e devolveria à venda peça já vendida e ainda sem baixa aqui.
 * Item não lido ou sem vínculo reprova nos dois, como `sem_leitura`.
 */
export async function reprovadosNoMl(
  regra: 'saiu' | 'igual',
  admin: SupabaseClient, orgId: string, codigos: string[],
  ler: (ids: string[]) => Promise<Record<string, EstoqueItem | 'erro'>>,
): Promise<Map<string, MotivoMl>> {
  const alvo = new Set(codigos);
  const anuncios = (await lerAnuncios(admin, orgId)).anuncios.filter((a) => a.skus.some((s) => alvo.has(s.codigo)));
  const [saldos, reservas, lido] = await Promise.all([
    lerSaldos(admin, orgId, [...new Set(anuncios.flatMap((a) => a.skus.map((s) => s.codigo)))]),
    lerReservasFull(admin, orgId),
    ler(anuncios.map((a) => a.itemId)),
  ]);
  const ok = new Set<string>();
  const ruim = new Map<string, MotivoMl>();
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
      if (c.tipo === 'fora' || (s && (regra === 'igual' ? s.igual : s.saldoMl <= s.saldoLocal))) ok.add(codigo);
      // Em mais de um anúncio, o pior manda: abaixo = venda sem baixa, e um envio a devolveria.
      else {
        const m: MotivoMl = !s ? 'sem_leitura' : s.saldoMl > s.saldoLocal ? 'acima' : 'abaixo';
        if (m !== 'acima' || !ruim.has(codigo)) ruim.set(codigo, m);
      }
    }
  }
  for (const c of codigos) if (!ok.has(c) && !ruim.has(c)) ruim.set(c, 'sem_leitura');
  return ruim;
}
