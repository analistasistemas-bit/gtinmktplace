import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QK_REPOSICAO, chamar } from '@/hooks/useReposicao';
import type { PlanoFull } from '@/lib/planos-full';
import { supabase } from '@/lib/supabase';

const QK = ['reposicao-planos-full'] as const;

/** ADR-0235: planos de envio ao Full ainda abertos. Leitura direta (RLS por org); escrita só pela edge. */
export function usePlanosFull() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: QK,
    queryFn: async () => {
      const { data, error } = await supabase.from('envios_full')
        .select('id, numero, status, versao, remessa_ml, criado_em, reservado_em, itens:envios_full_itens(codigo, codigo_pai, produto, cor, tamanho, item_externo_id, quantidade, separado_em, conferido_em)')
        .neq('status', 'cancelado').order('numero', { ascending: false });
      if (error) throw new Error(error.message);
      const planos = data as PlanoFull[];
      if (!planos.length) return { planos, estoque: new Map<string, number>(), anuncio: new Map<string, string | null>() };
      // Junto com os planos: uma venda no meio da separação precisa virar alerta sem ninguém recarregar a tela.
      const e = await supabase.rpc('envio_full_situacao_atual');
      if (e.error) throw new Error(e.error.message);
      const agora = Object.entries(e.data as Record<string, { estoque: number; anuncio: string | null }>);
      return { planos, estoque: new Map(agora.map(([c, v]) => [c, v.estoque])), anuncio: new Map(agora.map(([c, v]) => [c, v.anuncio])) };
    },
    // Mais de uma pessoa separa e confere ao mesmo tempo.
    staleTime: 0, refetchInterval: (q) => (q.state.data?.planos.length ? 20_000 : 60_000),
  });
  const mut = useMutation({
    mutationFn: (body: Record<string, unknown>) => chamar<{ id?: string; numero?: number }>(body),
    // Também no erro: a recusa costuma ser "outra pessoa mudou" ou "vendeu", e a tela precisa mostrar isso.
    onSettled: () => qc.invalidateQueries({ queryKey: QK }),
    onError: () => { void qc.invalidateQueries({ queryKey: QK_REPOSICAO }); },
  });
  return {
    planos: query.data?.planos, estoque: query.data?.estoque, anuncio: query.data?.anuncio, carregando: query.isLoading, falhou: query.isError, refetch: query.refetch, pendente: mut.isPending,
    salvar: (itens: { codigo: string; quantidade: number }[], rascunhoId: string | null) => mut.mutateAsync({ action: 'envio_full_salvar', itens, rascunhoId }),
    acao: (envioId: string, acao: 'reservar' | 'quantidade' | 'separar' | 'conferir' | 'remessa' | 'anuncios' | 'cancelar' | 'despachar' | 'desfazer_despacho', dados: Record<string, unknown> = {}) =>
      mut.mutateAsync({ action: 'envio_full_acao', envioId, acao, dados }),
  };
}
