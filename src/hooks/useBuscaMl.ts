import { useQuery } from '@tanstack/react-query';
import { montarBuscaMl, type AnuncioBusca } from '@/lib/envio-full';
import { buscarTodasPaginas } from '@/lib/paginacao-supabase';
import { supabase } from '@/lib/supabase';

/** Título e número dos anúncios, para achar o produto no painel do ML. Só banco (RLS por org), sem chamar o ML. */
export function useBuscaMl() {
  return useQuery({
    queryKey: ['reposicao-busca-ml'] as const,
    queryFn: async () => montarBuscaMl(await buscarTodasPaginas<AnuncioBusca>((de, ate) => supabase.from('anuncios_externos')
      .select('codigo_pai, titulo, anuncios_externos_itens(sku, item_externo_id, retirado)')
      .eq('canal', 'mercado_livre').order('particao').order('id').range(de, ate))),
    staleTime: 5 * 60_000,
  });
}
