import { useQuery } from '@tanstack/react-query';
import { QK, fetchFamilias, familiaFromRow, fetchFamiliasResumo, type FamiliaResumo } from '@/lib/queries';
import type { Familia } from '@/lib/tipos-dominio';

// Consultas pesadas do lote: sem polling e sem retry (17/12/2026, ADR-0227). O andamento vem do polling
// leve de `useStatusFamilias`, que decide quando recarregar estas.
export function useFamilias(loteId: string | undefined) {
  return useQuery<Familia[]>({
    queryKey: QK.familias(loteId ?? ''),
    queryFn: async () => (await fetchFamilias(loteId!)).map(familiaFromRow),
    enabled: !!loteId,
    retry: false,
  });
}

export function useFamiliasResumo(loteId: string | undefined) {
  return useQuery<FamiliaResumo[]>({
    queryKey: QK.familiasResumo(loteId ?? ''),
    queryFn: () => fetchFamiliasResumo(loteId!),
    enabled: !!loteId,
    retry: false,
  });
}
