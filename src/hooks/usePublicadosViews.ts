import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useOrgEfetivaId } from '@/hooks/useOrgEfetivaId';
import { normalizarConfig, type ConfigView, type ViewSalva } from '@/lib/publicados-views';
import type { Json } from '@/lib/database.types';

// ADR-0218 F3: views salvas da Publicados. RLS restringe a usuário + org ativa; user_id e org_id vêm
// dos defaults da tabela (auth.uid(), current_org_id()), o cliente nunca os envia.

const chave = (orgId: string | null) => ['publicados-views', orgId] as const;

/** Mensagem pt-BR para o operador (nome repetido é o único erro esperado no uso normal). */
function erroView(e: { code?: string; message: string }): Error {
  if (e.code === '23505') return new Error('Já existe uma view com esse nome.');
  return new Error('Não foi possível salvar a view. Tente de novo.');
}

export function usePublicadosViews() {
  const orgId = useOrgEfetivaId();
  return useQuery<ViewSalva[]>({
    queryKey: chave(orgId),
    enabled: !!orgId,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('publicados_views')
        .select('id, nome, config, favorita')
        .order('criado_em');
      if (error) throw error;
      return (data ?? []).map((v) => ({ ...v, config: normalizarConfig(v.config) }));
    },
  });
}

export function useMutacoesViews() {
  const orgId = useOrgEfetivaId();
  const qc = useQueryClient();
  const recarregar = () => qc.invalidateQueries({ queryKey: chave(orgId) });

  const criar = useMutation({
    mutationFn: async ({ nome, config }: { nome: string; config: ConfigView }) => {
      const { data, error } = await supabase.from('publicados_views')
        .insert({ nome: nome.trim(), config: config as unknown as Json })
        .select('id').single();
      if (error) throw erroView(error);
      return data.id;
    },
    onSuccess: recarregar,
  });

  const atualizar = useMutation({
    mutationFn: async ({ id, ...campos }: { id: string; nome?: string; config?: ConfigView }) => {
      const { error } = await supabase.from('publicados_views').update({
        ...(campos.nome !== undefined ? { nome: campos.nome.trim() } : {}),
        ...(campos.config ? { config: campos.config as unknown as Json } : {}),
      }).eq('id', id);
      if (error) throw erroView(error);
    },
    onSuccess: recarregar,
  });

  const apagar = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('publicados_views').delete().eq('id', id);
      if (error) throw erroView(error);
    },
    onSuccess: recarregar,
  });

  /** Índice único parcial: desmarca a favorita atual antes de marcar a nova. id null = sem favorita. */
  const favoritar = useMutation({
    mutationFn: async (id: string | null) => {
      const { error: e1 } = await supabase.from('publicados_views').update({ favorita: false }).eq('favorita', true);
      if (e1) throw erroView(e1);
      if (!id) return;
      const { error: e2 } = await supabase.from('publicados_views').update({ favorita: true }).eq('id', id);
      if (e2) throw erroView(e2);
    },
    onSettled: recarregar,
  });

  return { criar, atualizar, apagar, favoritar };
}
