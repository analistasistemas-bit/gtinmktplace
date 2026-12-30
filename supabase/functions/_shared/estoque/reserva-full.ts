// ADR-0236: peça reservada num plano de envio ao Full não é anunciada. Fonte ÚNICA do desconto: quem lê `variacoes.estoque`
// para mandar ao canal (ou comparar com ele) passa por aqui, uma vez só. A casa não muda.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { paginarTudo } from '../pagina.ts';
import type { SincronizarEstoqueJob } from '../queue.ts';

/** Reservado por SKU na org (o banco garante no máximo um plano aberto por SKU). Falha lança: o worker repete sem enviar nada. */
export async function lerReservasFull(admin: SupabaseClient, orgId: string): Promise<Map<string, number>> {
  const linhas = await paginarTudo<{ codigo: string; quantidade: number }>((de, ate) => admin.from('envios_full_itens')
    .select('codigo, quantidade, envios_full!inner(status)')
    .eq('org_id', orgId).eq('aberto', true).in('envios_full.status', ['reservado', 'despachado'])
    .order('codigo').range(de, ate) as never);
  return new Map(linhas.map((l) => [l.codigo, l.quantidade]));
}

/** Quantidade à venda. SKU sem reserva sai como entrou. */
export function vendavel(reservas: ReadonlyMap<string, number>, codigo: string, casa: number): number {
  const r = reservas.get(codigo);
  return r ? Math.max(0, casa - r) : casa;
}

interface LinhaPush { org_id: string; codigo: string; codigo_pai: string; pedido_em: string }

/**
 * Enfileira o envio de estoque dos SKUs cuja reserva mudou, um job por produto e só com esses SKUs. O push é absoluto e
 * relê o saldo, então repetir é seguro. `pedido_em` na marcação: mudança feita no meio continua pendente.
 */
export async function despacharPushReservas(
  admin: SupabaseClient, enfileirar: (job: SincronizarEstoqueJob, orgId: string) => Promise<unknown>,
  f: { orgId?: string; foraOrgs?: string | null } = {},
): Promise<{ enfileirados: number; falhas: number }> {
  const linhas = await paginarTudo<LinhaPush>((de, ate) => {
    let q = admin.from('envios_full_push').select('org_id, codigo, codigo_pai, pedido_em').is('enfileirado_em', null);
    if (f.orgId) q = q.eq('org_id', f.orgId);
    if (f.foraOrgs) q = q.not('org_id', 'in', f.foraOrgs);
    return q.order('org_id').order('codigo').range(de, ate) as never;
  });
  const grupos = new Map<string, LinhaPush[]>();
  for (const l of linhas) grupos.set(`${l.org_id}|${l.codigo_pai}`, [...(grupos.get(`${l.org_id}|${l.codigo_pai}`) ?? []), l]);
  const r = { enfileirados: 0, falhas: 0 };
  for (const itens of grupos.values()) {
    const { org_id, codigo_pai } = itens[0];
    try {
      await enfileirar({ org_id, codigo_pai, canal_origem: null, skus: itens.map((i) => i.codigo) }, org_id);
      for (const i of itens) {
        const { error } = await admin.from('envios_full_push').update({ enfileirado_em: new Date().toISOString() })
          .eq('org_id', org_id).eq('codigo', i.codigo).eq('pedido_em', i.pedido_em);
        if (error) throw new Error(error.message);
      }
      r.enfileirados++;
    } catch (e) {
      console.error('reserva_full_push_falhou', org_id, codigo_pai, String(e)); // um produto nunca bloqueia outro
      r.falhas++;
    }
  }
  return r;
}
