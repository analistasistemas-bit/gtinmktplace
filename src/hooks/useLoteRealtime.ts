import { useEffect } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { QK } from '@/lib/queries';

// Uma ação em massa (ex.: "Atualizar estoque" de 152 famílias) gera um evento por família.
// Recarregar a cada evento derrubou o banco em 16/12/2026: ~136 cópias simultâneas de
// `familias + variacoes(*)` esgotaram o pool e o sistema todo deu 504 por ~10 min.
// Por isso os eventos são agrupados numa janela e a recarga não cancela a que está em voo
// (cancelar só aborta no navegador; a consulta segue rodando no Postgres).
// 17/12/2026: mesmo agrupada, 1 recarga de `familias + variacoes(*)` (~5 s) por janela saturou o banco
// Micro num lote de 171 famílias. ADR-0227: só `lotes` está no realtime (o trigger dos contadores gera
// 1 UPDATE de lote por mudança de família); o evento recarrega só lote + status das famílias (leves). As
// pesadas só ficam marcadas como velhas: a recarga de fim de trânsito é só de `useStatusFamilias`, que vê
// a mudança no status recarregado aqui (recarregar daqui também dava 2 cargas da pesada no fim).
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
    const pesadas = [QK.familias(loteId), QK.familiasResumo(loteId)];

    const channel = supabase
      .channel(`lote-${loteId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'lotes',
          filter: `id=eq.${loteId}`,
        },
        () => {
          for (const queryKey of pesadas) qc.invalidateQueries({ queryKey, refetchType: 'none' });
          agendar(QK.lote(loteId), QK.statusFamilias(loteId));
        },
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
