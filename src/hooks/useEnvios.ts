// ADR-0217 — aba Envios: vendas com prazo de despacho, estado da conta (agenda/reputação) e badge por usuário.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Agenda } from '../../supabase/functions/_shared/envios/regras';

export const QK_ENVIOS = ['envios'] as const;
const JANELA_MS = 60 * 24 * 3600_000; // janela da reputação do ML (mesma do badge e da varredura)
const PAGINA = 1000;

export interface VendaEnvio {
  order_id: number; pack_id: number | null; date_created: string; venda_status: string;
  shipping_id: number; shipping_status: string | null; shipping_substatus: string | null; logistica: string | null;
  prazo: string | null; sla_status: string | null; entregue_em: string | null; punido_em: string | null;
  detectada_em: string | null; historico: boolean; cancelado: boolean; titulo: string | null;
  /** true = atraso não afeta a reputação; false = pode afetar; null = sem atraso ou ainda não classificado. */
  sem_impacto: boolean | null;
}

export interface ContaEnvios {
  agenda: Agenda | null;
  agenda_tipo: string | null;
  reputacao: { level_id: string | null; metrics: Record<string, { rate?: number; value?: number; period?: string; completed?: number }> } | null;
  reputacao_nivel: string | null;
  sincronizado_em: string | null;
  erro: string | null;
}

export function useVendasEnvio() {
  return useQuery({
    queryKey: [...QK_ENVIOS, 'vendas'],
    staleTime: 60_000,
    refetchOnMount: 'always', // abrir a aba relê: marcar como visto exige a lista atual
    queryFn: async (): Promise<VendaEnvio[]> => {
      // Paginado: o PostgREST corta em 1.000 linhas e o badge conta todas.
      const p_desde = new Date(Date.now() - JANELA_MS).toISOString();
      const todas: VendaEnvio[] = [];
      for (let de = 0; ; de += PAGINA) {
        const { data, error } = await supabase.rpc('envios_listar', { p_desde })
          .order('order_id').range(de, de + PAGINA - 1);
        if (error) throw new Error(error.message);
        todas.push(...((data ?? []) as unknown as VendaEnvio[]));
        if ((data ?? []).length < PAGINA) return todas;
      }
    },
  });
}

export function useContaEnvios() {
  return useQuery({
    queryKey: [...QK_ENVIOS, 'conta'],
    staleTime: 60_000,
    queryFn: async (): Promise<ContaEnvios | null> => {
      const { data, error } = await supabase.from('envios_conta')
        .select('agenda, agenda_tipo, reputacao, reputacao_nivel, sincronizado_em, erro').maybeSingle();
      if (error) throw new Error(error.message);
      return data as unknown as ContaEnvios | null;
    },
  });
}

/** Atrasos novos que podem afetar a reputação, desde a última visita deste usuário à aba (some ao abrir a aba). */
export function useEnviosBadge(): number {
  const q = useQuery({
    queryKey: [...QK_ENVIOS, 'badge'],
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('envios_badge');
      if (error) throw new Error(error.message);
      return data ?? 0;
    },
  });
  return q.data ?? 0;
}

/** Marca a aba como vista; devolve a visita anterior (null = primeira) para destacar as novas. */
export function useMarcarEnviosVisto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ate: string | null): Promise<string | null> => {
      const { data, error } = await supabase.rpc('envios_marcar_visto', { p_ate: ate as string });
      if (error) throw new Error(error.message);
      return data ?? null;
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: [...QK_ENVIOS, 'badge'] }); },
  });
}
