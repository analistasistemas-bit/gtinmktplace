import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useOrgEfetivaId } from '@/hooks/useOrgEfetivaId';
import type { ConfigView, ViewSalva } from '@/lib/views';
import type { Json } from '@/lib/database.types';

// ADR-0218/0219: views salvas de uma tela (telas_views). Toda operação leva a tela e a org que a tela exibe
// (orgId): a RLS só aceita a org ativa, então uma aba desatualizada (suporte trocado em outra aba) não lê nem
// grava views de outra org. id e user_id são do banco (grants por coluna).

const chave = (tela: string, orgId: string | null) => ['telas-views', tela, orgId] as const;

/** Mensagem pt-BR para o operador; texto cru do banco nunca chega à tela. */
export function erroView(e: { code?: string; message?: string }): Error {
  if (e.code === '23505' && e.message?.includes('telas_views_nome_uidx')) return new Error('Já existe uma view com esse nome.');
  if (e.code === '23505') return new Error('Outra aba acabou de mudar a favorita. Tente de novo.');
  if (e.code === 'P0002' || e.code === 'PGRST116') return new Error('Esta view não existe mais. Recarregue a página.');
  if (e.code === '42501') return new Error('Sem permissão para alterar views nesta organização.');
  return new Error('Não foi possível salvar a view. Tente de novo.');
}

/** `normalizar` é da tela (leitura tolerante da config) e roda no queryFn: referência estável entre renders. */
export function useViews<Id extends string>(tela: string, normalizar: (raw: unknown) => ConfigView<Id>) {
  const orgId = useOrgEfetivaId();
  return useQuery<ViewSalva<Id>[]>({
    queryKey: chave(tela, orgId),
    enabled: !!orgId,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('telas_views')
        .select('id, nome, config, favorita')
        .eq('tela', tela)
        .eq('org_id', orgId!)
        .order('criado_em');
      if (error) throw error;
      return (data ?? []).map((v) => ({ ...v, config: normalizar(v.config) }));
    },
  });
}

export function useMutacoesViews(tela: string) {
  const orgId = useOrgEfetivaId();
  const qc = useQueryClient();
  // A org vai junto em cada mutação: o refetch é o da org em que a operação rodou.
  const recarregar = (org: string) => qc.invalidateQueries({ queryKey: chave(tela, org) });
  const exigirOrg = () => {
    if (!orgId) throw new Error('Organização não carregada. Recarregue a página.');
    return orgId;
  };

  const criar = useMutation({
    mutationFn: async ({ nome, config }: { nome: string; config: ConfigView }) => {
      const org = exigirOrg();
      const { data, error } = await supabase.from('telas_views')
        .insert({ org_id: org, tela, nome: nome.trim(), config: config as unknown as Json })
        .select('id').single();
      if (error) throw erroView(error);
      await recarregar(org);
      return data.id;
    },
  });

  /** UPDATE/DELETE com zero linhas (apagada, ou invisível pela RLS) é erro, não sucesso silencioso. */
  const atualizar = useMutation({
    mutationFn: async ({ id, ...campos }: { id: string; nome?: string; config?: ConfigView }) => {
      const org = exigirOrg();
      const { data, error } = await supabase.from('telas_views').update({
        ...(campos.nome !== undefined ? { nome: campos.nome.trim() } : {}),
        ...(campos.config ? { config: campos.config as unknown as Json } : {}),
      }).eq('id', id).eq('tela', tela).eq('org_id', org).select('id');
      if (error) throw erroView(error);
      if (!data?.length) throw erroView({ code: 'P0002' });
      await recarregar(org);
    },
  });

  const apagar = useMutation({
    mutationFn: async (id: string) => {
      const org = exigirOrg();
      const { data, error } = await supabase.from('telas_views').delete()
        .eq('id', id).eq('tela', tela).eq('org_id', org).select('id');
      if (error) throw erroView(error);
      if (!data?.length) throw erroView({ code: 'P0002' });
      await recarregar(org);
    },
  });

  /** Troca atômica no banco (RPC serializada por usuário + org + tela). id null = nenhuma favorita. */
  const favoritar = useMutation({
    mutationFn: async (id: string | null) => {
      const org = exigirOrg();
      const { error } = await supabase.rpc('telas_view_favoritar', { p_org: org, p_tela: tela, p_id: id });
      await recarregar(org);
      if (error) throw erroView(error);
    },
  });

  return { criar, atualizar, apagar, favoritar };
}
