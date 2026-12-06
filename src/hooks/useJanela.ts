import { useCallback, useEffect, useMemo, useState } from 'react';
import { queryClient } from '@/lib/query-client';
import { resolverJanela, type Janela, type Periodo } from '@/lib/metricas';

/** Janela do período que ANDA com a tela aberta (decisão do Diego, 06/12; emenda 2026-12-06b do ADR-0082): relógio
 *  de 60 s, parado com a aba oculta (sem carga na virada do dia sem ninguém olhando) e acertado ao voltar a ela.
 *  Range não depende do relógio. `avancar()` acerta na hora e marca as vendas como velhas (Atualizar/Sincronizar): na
 *  virada do dia o `refetch` da tela ainda vai na chave antiga, e a chave nova já em cache não buscaria de novo. */
export function useJanela(periodo: Periodo): { janela: Janela; agora: number; avancar: () => void } {
  const [agora, setAgora] = useState(() => Date.now());
  const avancar = useCallback(() => {
    setAgora(Date.now());
    void queryClient.invalidateQueries({ queryKey: ['vendas'] });
  }, []);
  useEffect(() => {
    const tick = () => { if (!document.hidden) setAgora(Date.now()); };
    const id = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, []);
  const relogio = periodo.tipo === 'range' ? null : agora;
  const janela = useMemo(() => resolverJanela(periodo, relogio ?? Date.now()), [periodo, relogio]);
  return { janela, agora, avancar };
}
