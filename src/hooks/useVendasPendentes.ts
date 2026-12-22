import { useQuery } from '@tanstack/react-query';
import { buscarVendasPendentes, type Venda } from '@/lib/faturamento';
import type { CanalAtivo } from '@/lib/canal-ativo';
import { useOrgEfetivaId } from '@/hooks/useOrgEfetivaId';

/** Prefixo 'vendas': `invalidateQueries(['vendas'])` (saque, Atualizar) alcança a fila também. */
export function chavePendentes(canal: CanalAtivo, orgId: string | null | undefined) {
  return ['vendas', 'pendentes', canal, orgId] as const;
}

/** Vendas a receber de qualquer data, com as irmãs do envio (ADR-0230). Sempre a fila inteira: o delta do ADR-0082 só
 *  acrescenta, e aqui a venda sacada precisa SAIR. Por isso também não há poll por tempo (egress, ADR-0081). */
export function useVendasPendentes(canal: CanalAtivo = 'todos', enabled = true) {
  const orgId = useOrgEfetivaId();
  return useQuery<Venda[], Error>({
    queryKey: chavePendentes(canal, orgId),
    queryFn: () => buscarVendasPendentes(orgId!, canal),
    enabled: enabled && orgId != null,
    staleTime: 5 * 60_000,
    // 'always': outra aba pode ter registrado saque há segundos.
    refetchOnWindowFocus: 'always',
  });
}
