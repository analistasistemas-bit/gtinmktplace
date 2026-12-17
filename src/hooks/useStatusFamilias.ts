import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { QK, fetchStatusFamilias } from '@/lib/queries';

type StatusFamilias = { status: string }[];
const NOVA_TENTATIVA_MS = 5_000;

/**
 * Polling leve (só `familias.status`) no lugar de pollar as consultas pesadas do lote: em 17/12/2026 o
 * polling/realtime de `familias + variacoes(*)` (~5 s cada) saturou o banco num lote de 171 famílias.
 * As `pesadas` recarregam quando a contagem por status muda e a última carga tem mais de `idadeMinMs`,
 * e uma vez quando o trânsito acaba (dado final na tela). `soNoFim`: pesadas que a tela só usa com o
 * trânsito encerrado — não recarregam durante ele, só uma vez no fim. É o único dono da recarga final:
 * o realtime só recarrega o lote e este status, e a mudança detectada aqui dispara a carga (uma só).
 */
export function useStatusFamilias(loteId: string | undefined, { emTransito, intervaloMs, idadeMinMs, pesadas, soNoFim = [] }: {
  emTransito: (status: StatusFamilias) => boolean;
  intervaloMs: number;
  idadeMinMs: number;
  pesadas: QueryKey[];
  soNoFim?: QueryKey[];
}) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: QK.statusFamilias(loteId ?? ''),
    queryFn: () => fetchStatusFamilias(loteId!),
    enabled: !!loteId,
    refetchInterval: (q) => (emTransito(q.state.data ?? []) ? intervaloMs : false),
  });
  const transito = emTransito(query.data ?? []);
  const contagem = query.data && JSON.stringify(query.data.map((f) => f.status).sort());
  const anterior = useRef({ contagem, transito });
  // Recarga adiada pelo teto (uma só pendente): sem ela, mudança com a pesada nova e contagem estável depois
  // deixava a lista velha além do teto prometido.
  const adiada = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(adiada.current), []);

  useEffect(() => {
    const ant = anterior.current;
    anterior.current = { contagem, transito };
    const acabou = ant.transito && !transito;
    let alvoPesadas = pesadas;
    let alvoSoNoFim = soNoFim;
    // 1ª leitura leve: não há transição observada, mas a pesada em cache pode ser anterior a ela (ex.: o
    // trânsito acabou entre a carga da pesada e esta leitura, e o polling já para aqui). Compara as contagens.
    const primeira = ant.contagem === undefined && contagem !== undefined;
    if (primeira && !acabou) {
      const diverge = (queryKey: QueryKey) => {
        const d = qc.getQueryData<{ status: string }[]>(queryKey);
        return Array.isArray(d) && JSON.stringify(d.map((f) => f.status).sort()) !== contagem;
      };
      alvoPesadas = pesadas.filter(diverge);
      alvoSoNoFim = soNoFim.filter(diverge);
      if (alvoPesadas.length + alvoSoNoFim.length === 0) return;
    } else if (!acabou && ant.contagem === contagem) return;
    // Fim do trânsito com a pesada em voo: espera ela terminar e recarrega (senão o resultado dela,
    // anterior ao fim, ficaria como o final — o polling já parou e nada mais corrigiria).
    // Se falhar (sem retry e sem polling depois), mais 1 tentativa atrasada; senão a tela fica velha até o F5.
    const recarregarNoFim = (queryKey: QueryKey, novaTentativa = true) => {
      if (qc.isFetching({ queryKey }) > 0) return void setTimeout(() => recarregarNoFim(queryKey, novaTentativa), 1_000);
      void qc.invalidateQueries({ queryKey }, { cancelRefetch: false }).then(() => {
        const st = qc.getQueryState(queryKey);
        if (novaTentativa && st && st.errorUpdatedAt > st.dataUpdatedAt) {
          setTimeout(() => recarregarNoFim(queryKey, false), NOVA_TENTATIVA_MS);
        }
      });
    };
    // Idade pela última TENTATIVA (sucesso ou falha): com o banco saturado a carga falha, `dataUpdatedAt`
    // não anda, e sem isto cada mudança de contagem disparava outra pesada.
    const idade = (queryKey: QueryKey) => {
      const st = qc.getQueryState(queryKey);
      return Date.now() - Math.max(st?.dataUpdatedAt ?? 0, st?.errorUpdatedAt ?? 0);
    };
    clearTimeout(adiada.current);
    // Fim (observado, ou já encerrado na 1ª leitura com pesada divergente): recarga única, com 1 nova tentativa.
    if (acabou || (primeira && !transito)) {
      alvoPesadas.forEach((k) => recarregarNoFim(k));
      alvoSoNoFim.forEach((k) => recarregarNoFim(k));
      return;
    }
    const novas = alvoPesadas.filter((k) => idade(k) < idadeMinMs);
    for (const queryKey of alvoPesadas) {
      if (!novas.includes(queryKey)) qc.invalidateQueries({ queryKey }, { cancelRefetch: false });
    }
    if (novas.length === 0) return;
    const pesadasAdiadas = [...alvoPesadas];
    adiada.current = setTimeout(() => {
      // Só as que seguem sem tentativa desde então (outra mudança pode já ter recarregado).
      for (const queryKey of pesadasAdiadas) {
        if (idade(queryKey) >= idadeMinMs) qc.invalidateQueries({ queryKey }, { cancelRefetch: false });
      }
    }, Math.max(...novas.map((k) => idadeMinMs - idade(k))));
    // `pesadas`/`soNoFim` mudam de identidade a cada render; a comparação com `anterior` torna essas reexecuções inócuas.
  }, [contagem, transito, pesadas, soNoFim, idadeMinMs, qc]);

  return query;
}
