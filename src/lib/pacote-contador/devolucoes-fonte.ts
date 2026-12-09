// ADR-0181 (adendo) — fonte da seção Devoluções: ml_devolucoes da org (RLS por org), colunas explícitas, nunca `raw` inteiro.
import { supabase } from '@/lib/supabase';
import { buscarTodasPaginas } from '@/lib/paginacao-supabase';
import { limitesMesSP } from './compras-fonte';
import type { DevolucaoLida } from './devolucoes';

const COLS = 'claim_id, order_id, type, reason_texto, valor_em_jogo, return_id, return_status, return_status_money, return_shipment_id, '
  + 'aberto_em, fechado_em, recebida_em, recebida_detectada_em, retorno_destino, retorno_checado_em, nota_original, nota_checada_em, '
  + 'cobertura:raw->resolution->>applied_coverage, beneficiado:raw->resolution->>benefited, qtd:raw->>claimed_quantity';
/** Janela de abertura: a varredura segue o retorno até ele chegar ou o envio fechar, sem teto — 1 ano cobre com folga. */
const JANELA_MS = 365 * 86_400_000;

type Pagina = PromiseLike<{ data: DevolucaoLida[] | null; error: { message: string } | null }>;
export async function listarDevolucoesMes(mes: string, org: string): Promise<DevolucaoLida[]> {
  const { de, ate } = limitesMesSP(mes);
  const desde = new Date(Date.parse(de) - JANELA_MS).toISOString();
  return buscarTodasPaginas<DevolucaoLida>((ini, fim) => supabase.from('ml_devolucoes').select(COLS)
    .eq('org_id', org).in('type', ['returns', 'mediations']).gte('aberto_em', desde).lt('aberto_em', ate)
    .order('aberto_em').order('claim_id').range(ini, fim) as unknown as Pagina);
}
