// ADR-0214 §5 — pedidos de preço de agentes na tela Publicados (só administrador, sem suporte; a edge revalida).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Confirmacao, ItemPreview } from '@/lib/reajuste';
import { ErroOperacao, QK_OPERACOES, type RecusaItem } from '@/hooks/useOperacoes';

export const QK_PEDIDOS_AGENTE = ['pedidos-agente'] as const;

export interface PedidoAgenteLinha {
  id: string; ml_item_id: string; preco_pedido: number; estado: string; motivo: string | null;
  criado_em: string; expira_em: string; conexao_nome: string | null;
}
/** "Você recebe por venda" no preço do ponto (R$); null = sem número. */
export interface DetalhePontoPedido {
  custo: number; comissao: number; imposto: number; aliquota_pct: number; frete: number; recebe: number; lucro: number;
}
export interface PontoPedido { preco_brl: number; margem_pct: number | null; roas_minimo: number | null; detalhe?: DetalhePontoPedido | null }
export interface RespostaPreviewPedido {
  operacao_id: string; itens: ItemPreview[]; expira_em: string;
  pedido: { id: string; mlb: string; preco_pedido: number; antes: PontoPedido; depois: PontoPedido; aviso_cupom: string };
}

/** Erro da edge com o `estado` do pedido (409: vencido, desatualizado, cancelado...), que o texto sozinho não traz. */
export class ErroPedido extends ErroOperacao {
  estado?: string;
  constructor(mensagem: string, itens?: RecusaItem[], estado?: string) {
    super(mensagem, itens);
    this.estado = estado;
  }
}
async function lerErroPedido(error: unknown, fallback: string): Promise<ErroPedido> {
  const c = (await (error as { context?: Response }).context?.json().catch(() => null)) as
    { erro?: string; itens?: RecusaItem[]; estado?: string } | null;
  return new ErroPedido(c?.erro ?? fallback, c?.itens, c?.estado);
}

async function chamar<T>(body: Record<string, unknown>, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke('operacoes-massa', { body });
  if (error) throw await lerErroPedido(error, fallback);
  return data as T;
}

/** Pendentes e decididos dos últimos 7 dias; `habilitado` falso (não administrador) nem chama a edge. */
export function usePedidosAgente(habilitado: boolean) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: QK_PEDIDOS_AGENTE,
    enabled: habilitado,
    staleTime: 30_000,
    queryFn: async () => {
      const { pedidos } = await chamar<{ pedidos: PedidoAgenteLinha[] }>({ etapa: 'listar_pedidos' }, 'Não foi possível ler os pedidos de agentes.');
      // A lista já fechou vencidos e de chave revogada: o badge do menu passa a valer ela, sem esperar o próprio refetch.
      const agora = Date.now();
      qc.setQueryData([...QK_PEDIDOS_AGENTE, 'pendentes'], pedidos.filter((p) => p.estado === 'pendente' && Date.parse(p.expira_em) > agora).length);
      return pedidos;
    },
  });
}

/** Contagem barata (direto no banco, RLS por org) dos pedidos pendentes e ainda não vencidos, para o badge do menu.
 *  A chave começa por QK_PEDIDOS_AGENTE: aprovar/recusar/abrir já a invalidam junto com a lista. */
export function usePedidosAgentePendentes(habilitado: boolean) {
  return useQuery({
    queryKey: [...QK_PEDIDOS_AGENTE, 'pendentes'] as const,
    enabled: habilitado,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: 1,
    queryFn: async () => {
      const { count, error } = await supabase
        .from('agente_pedidos_preco')
        .select('id', { count: 'exact', head: true })
        .eq('estado', 'pendente')
        .gt('expira_em', new Date().toISOString());
      if (error) throw new Error(error.message);
      return count ?? 0;
    },
  });
}

/** Abrir = recalcular + gravar o rascunho ligado ao pedido; pedido que não passa fica fechado no servidor (lista recarrega). */
export function usePreviewPedido() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (pedido_id: string) => chamar<RespostaPreviewPedido>({ etapa: 'preview_pedido', pedido_id }, 'Não foi possível abrir o pedido.'),
    onSettled: () => { qc.invalidateQueries({ queryKey: QK_PEDIDOS_AGENTE }); },
  });
}

export function useAprovarPedido() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { pedido_id: string; operacao_id: string; confirmacoes: Confirmacao[] }) =>
      chamar<{ operacao_id: string }>({ etapa: 'aprovar_pedido', ...a }, 'Não foi possível aprovar o pedido.'),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: QK_PEDIDOS_AGENTE });
      qc.invalidateQueries({ queryKey: QK_OPERACOES });
    },
  });
}

export function useRecusarPedido() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { pedido_id: string; motivo?: string }) =>
      chamar<{ ok: true }>({ etapa: 'recusar_pedido', pedido_id: a.pedido_id, motivo: a.motivo?.trim() || null }, 'Não foi possível recusar o pedido.'),
    onSettled: () => { qc.invalidateQueries({ queryKey: QK_PEDIDOS_AGENTE }); },
  });
}
