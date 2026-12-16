import { useEffect } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { QK } from '@/lib/queries';

// Uma ação em massa (ex.: "Atualizar estoque" de 152 famílias) gera um evento por família.
// Recarregar a cada evento derrubou o banco em 16/12/2026: ~136 cópias simultâneas de
// `familias + variacoes(*)` esgotaram o pool e o sistema todo deu 504 por ~10 min.
// Por isso os eventos são agrupados numa janela e a recarga não cancela a que está em voo
// (cancelar só aborta no navegador; a consulta segue rodando no Postgres).
const JANELA_MS = 1_000;

export function useLoteRealtime(loteId: string | undefined) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!loteId) return;
    const pendentes = new Map<string, QueryKey>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const descarregar = () => {
      timer = undefined;
      for (const [id, queryKey] of pendentes) {
        // Em voo: espera terminar (senão o resultado dela, anterior ao evento, ficaria como "fresco").
        if (qc.isFetching({ queryKey }) > 0) continue;
        pendentes.delete(id);
        qc.invalidateQueries({ queryKey }, { cancelRefetch: false });
      }
      if (pendentes.size > 0) timer = setTimeout(descarregar, JANELA_MS);
    };
    const agendar = (...chaves: QueryKey[]) => {
      for (const k of chaves) pendentes.set(JSON.stringify(k), k);
      timer ??= setTimeout(descarregar, JANELA_MS);
    };

    const channel = supabase
      .channel(`lote-${loteId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'familias',
          filter: `lote_id=eq.${loteId}`,
        },
        () => agendar(QK.familias(loteId), QK.familiasResumo(loteId), QK.lote(loteId)),
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'lotes',
          filter: `id=eq.${loteId}`,
        },
        () => agendar(QK.lote(loteId)),
      )
      .subscribe();
    return () => {
      clearTimeout(timer);
      // Saiu da tela com evento pendente: só marca como velho (recarrega ao voltar), sem buscar agora.
      for (const queryKey of pendentes.values()) qc.invalidateQueries({ queryKey, refetchType: 'none' });
      supabase.removeChannel(channel);
    };
  }, [loteId, qc]);
}
