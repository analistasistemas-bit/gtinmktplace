// ADR-0236: peça reservada num plano de envio ao Full não é anunciada. Fonte ÚNICA do desconto: quem lê `variacoes.estoque`
// para mandar ao canal (ou comparar com ele) passa por aqui, uma vez só. A casa não muda.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { paginarTudo } from '../pagina.ts';
import type { SincronizarEstoqueJob } from '../queue.ts';

/** Reservado por SKU na org (o banco garante no máximo um plano aberto por SKU). Falha lança: o worker repete sem enviar nada. */
export async function lerReservasFull(admin: SupabaseClient, orgId: string): Promise<Map<string, number>> {
  // Página pelo último código, não por posição: plano cancelado no meio da leitura deslocaria as linhas e uma sumiria.
  const linhas: { codigo: string; quantidade: number }[] = [];
  for (let ultimo = ''; ;) {
    let q = admin.from('envios_full_itens').select('codigo, quantidade, envios_full!inner(status)')
      .eq('org_id', orgId).eq('aberto', true).in('envios_full.status', ['reservado', 'despachado']);
    if (ultimo) q = q.gt('codigo', ultimo);
    const { data, error } = await q.order('codigo').range(0, 999);
    if (error) throw new Error(`envios_full_itens: ${error.message}`);
    const lote = (data ?? []) as unknown as typeof linhas;
    linhas.push(...lote);
    if (lote.length < 1000) break;
    ultimo = lote[lote.length - 1].codigo;
  }
  return new Map(linhas.map((l) => [l.codigo, l.quantidade]));
}

/** Quantidade à venda. SKU sem reserva sai como entrou. */
export function vendavel(reservas: ReadonlyMap<string, number>, codigo: string, casa: number): number {
  const r = reservas.get(codigo);
  return r ? Math.max(0, casa - r) : casa;
}

/** Pedidos de envio ainda não confirmados destes SKUs. Ler ANTES das reservas: o que mudar depois fica sem confirmação. */
export async function lerPedidosPush(admin: SupabaseClient, orgId: string, codigos: string[]): Promise<Map<string, string>> {
  const { data, error } = await admin.from('envios_full_push').select('codigo, pedido_em')
    .eq('org_id', orgId).in('codigo', codigos).is('aplicado_em', null);
  if (error) throw new Error(`envios_full_push: ${error.message}`);
  return new Map((data ?? []).map((l) => [l.codigo as string, l.pedido_em as string]));
}

/** O canal aceitou a quantidade calculada para estes pedidos. Pedido refeito no meio não casa e segue pendente. */
export async function confirmarPush(admin: SupabaseClient, orgId: string, pedidos: ReadonlyMap<string, string>): Promise<void> {
  for (const [codigo, pedidoEm] of pedidos) {
    const { error } = await admin.from('envios_full_push').update({ aplicado_em: new Date().toISOString() })
      .eq('org_id', orgId).eq('codigo', codigo).eq('pedido_em', pedidoEm);
    if (error) throw new Error(`envios_full_push: ${error.message}`);
  }
}

interface LinhaPush { org_id: string; codigo: string; codigo_pai: string; pedido_em: string; enfileirado_em: string | null }

/**
 * Enfileira o envio de estoque dos SKUs cuja reserva mudou, um job por produto e só com esses SKUs. O push é absoluto e
 * relê o saldo, então repetir é seguro. `pedido_em` na marcação: mudança feita no meio continua pendente.
 * `naoAplicados`: também reenvia o que foi para a fila e nunca foi confirmado (reconciliação diária).
 * `comCaso` (`org|pai`): com o ML abaixo da casa em caso aberto (ADR-0234), só segue o que nunca foi para a fila.
 */
export async function despacharPushReservas(
  admin: SupabaseClient, enfileirar: (job: SincronizarEstoqueJob, orgId: string) => Promise<unknown>,
  f: { orgId?: string; foraOrgs?: string | null; naoAplicados?: boolean; comCaso?: ReadonlySet<string> } = {},
): Promise<{ enfileirados: number; falhas: number }> {
  const linhas = await paginarTudo<LinhaPush>((de, ate) => {
    let q = admin.from('envios_full_push').select('org_id, codigo, codigo_pai, pedido_em, enfileirado_em').is(f.naoAplicados ? 'aplicado_em' : 'enfileirado_em', null);
    if (f.orgId) q = q.eq('org_id', f.orgId);
    if (f.foraOrgs) q = q.not('org_id', 'in', f.foraOrgs);
    return q.order('org_id').order('codigo').range(de, ate) as never;
  });
  const grupos = new Map<string, LinhaPush[]>();
  for (const l of linhas) if (!l.enfileirado_em || !f.comCaso?.has(`${l.org_id}|${l.codigo_pai}`)) grupos.set(`${l.org_id}|${l.codigo_pai}`, [...(grupos.get(`${l.org_id}|${l.codigo_pai}`) ?? []), l]);
  const r = { enfileirados: 0, falhas: 0 };
  for (const itens of grupos.values()) {
    const { org_id, codigo_pai } = itens[0];
    try {
      await enfileirar({ org_id, codigo_pai, canal_origem: null, skus: itens.map((i) => i.codigo), reserva: true }, org_id);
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
