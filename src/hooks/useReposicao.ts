// ADR-0207 — Reposição: leitura da edge `reposicao` (GET) e as ações (POST), mais a visão pura
// que a tela de Sugestões consome (cards, lista por família, mapa da grade).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FunctionRegion } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { montarBuscaMl, type AnuncioBusca } from '@/lib/envio-full';
import { buscarTodasPaginas } from '@/lib/paginacao-supabase';
import type { Urgencia } from '../../supabase/functions/_shared/reposicao/calculo';
import type { RespostaReposicao, RespostaSituacaoFull } from '../../supabase/functions/_shared/reposicao/tipos';
import type { FamiliaVisao } from '../../supabase/functions/_shared/reposicao/visao';

export const QK_REPOSICAO = ['reposicao'] as const;

const SEM_SERVIDOR = 'Não foi possível falar com o servidor. Confira a conexão e tente de novo.';

/** A edge devolve `{ error }` (não `erro`, como operacoes-massa). Falha de rede (`FunctionsFetchError`)
 *  não traz Response: cai na mensagem própria, nunca no texto cru em inglês do supabase-js. */
async function lerErro(error: unknown): Promise<Error> {
  const ctx = (error as { context?: unknown }).context as { json?: () => Promise<unknown> } | undefined;
  if (typeof ctx?.json === 'function') {
    try {
      const msg = ((await ctx.json()) as { error?: unknown } | null)?.error;
      if (typeof msg === 'string' && msg) return new Error(msg);
    } catch { /* corpo não-JSON: mensagem padrão */ }
  }
  return new Error(SEM_SERVIDOR);
}

async function chamar<T>(body?: Record<string, unknown>): Promise<T> {
  // us-east-1: perto do banco (mesmo motivo de platform-admin.ts).
  const { data, error } = await supabase.functions.invoke<T>('reposicao', body
    ? { body, region: FunctionRegion.UsEast1 }
    : { method: 'GET', region: FunctionRegion.UsEast1 });
  if (error) throw await lerErro(error);
  return data as T;
}

/** ADR-0233: situação de cada produto no ML (Full, kit), lida ao vivo. Só com a aba "Envio ao Full" aberta. */
export function useSituacaoFull() {
  return useQuery({
    // Fora de QK_REPOSICAO: salvar rascunho não muda a situação no ML, e cada leitura varre os anúncios da loja.
    queryKey: ['reposicao-situacao-full'] as const,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke<RespostaSituacaoFull>('reposicao?visao=full', { method: 'GET', region: FunctionRegion.UsEast1 });
      if (error) throw await lerErro(error);
      return data!.produtos;
    },
    staleTime: 5 * 60_000,
  });
}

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

export interface ItemRascunho { codigo: string; codigoPai: string; quantidade: number; sugerida?: number | null }

/** `enabled: false` = não busca (diálogos do Estoque, só com o módulo `reposicao` e abertos).
 *  `staleTime`: o Estoque usa 5 min (selo indicativo, sem refazer o cálculo a cada visita). */
export function useReposicao(opts: { enabled?: boolean; staleTime?: number } = {}) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: QK_REPOSICAO, queryFn: () => chamar<RespostaReposicao>(), staleTime: opts.staleTime ?? 60_000, enabled: opts.enabled ?? true,
  });
  const mut = useMutation({
    mutationFn: (body: Record<string, unknown>) => chamar<Record<string, unknown>>(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK_REPOSICAO }),
  });
  const acao = (action: string) => (p: Record<string, unknown> = {}) => mut.mutateAsync({ action, ...p });
  return {
    data: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    pendente: mut.isPending,
    salvarConfig: (p: { prazo: number; cobertura: number }) => acao('salvar_config')(p),
    salvarRascunho: (p: { fornecedorNome: string; itens: ItemRascunho[]; pedidoId?: string; previstoPara?: string | null }) => acao('salvar_rascunho')(p),
    // `ref` obrigatória, gerada UMA vez por submissão pelo chamador e reaproveitada em retentativa e
    // duplo clique: com a mesma ref a edge devolve `jaAprovado` em vez de 409.
    aprovar: (p: { pedidoId: string; ref: string }) => acao('aprovar')(p),
    marcarEnviado: (p: { pedidoId: string }) => acao('marcar_enviado')(p),
    editarPedido: (p: { pedidoId: string; previstoPara: string; itens: { codigo: string; quantidade: number }[] }) => acao('editar_pedido')(p),
    encerrarSaldo: (p: { pedidoId: string; codigos?: string[] }) => acao('encerrar_saldo')(p),
    reabrirSaldo: (p: { pedidoId: string; codigos?: string[] }) => acao('reabrir_saldo')(p),
    naoRepor: (p: { escopo: 'sku' | 'cor' | 'familia'; codigoPai: string; codigo?: string; cor?: string }) => acao('nao_repor')(p),
    removerNaoRepor: (id: string) => acao('remover_nao_repor')({ id }),
    // Só o Estoque marca "fora de linha" (produto ou cor); tira dos rascunhos os itens afetados.
    foraDeLinha: (p: { escopo: 'familia' | 'cor'; codigoPai: string; cor?: string }) => acao('fora_de_linha')(p),
    definirMultiplo: (p: { codigoPai: string; multiplo: number }) => acao('definir_multiplo')(p),
  };
}

/** Selo do card do Estoque (Task 8). */
export function urgenciaDoProduto(data: RespostaReposicao | undefined, codigoPai: string): Urgencia | null {
  return data?.resultado?.familias.find((f) => f.codigoPai === codigoPai)?.urgencia ?? null;
}

/** Fora de linha de um produto (Estoque): marca de família, cores com a marca de escopo `cor` e quanto do
 *  rascunho a marcação tiraria. null = produto fora da resposta. */
export function foraDeLinhaDoProduto(data: RespostaReposicao | undefined, codigoPai: string) {
  if (!data?.familias.some((f) => f.codigoPai === codigoPai)) return null;
  const skus = data.skus.filter((s) => s.codigoPai === codigoPai);
  const marcas = data.naoRepor.filter((n) => n.codigoPai === codigoPai);
  const cores: { cor: string; corHex: string | null; marcaId: string | null }[] = [];
  for (const s of skus) {
    if (!s.cor || cores.some((c) => c.cor === s.cor)) continue;
    cores.push({ cor: s.cor, corHex: s.corHex, marcaId: marcas.find((n) => n.escopo === 'cor' && n.cor === s.cor)?.id ?? null });
  }
  const corPor = new Map(skus.map((s) => [s.codigo, s.cor]));
  return {
    familiaId: marcas.find((n) => n.escopo === 'familia')?.id ?? null,
    cores,
    rascunho: (escopo: 'familia' | 'cor', cor?: string) => {
      let unidades = 0; let rascunhos = 0;
      for (const r of data.rascunhos) {
        const afetados = r.itens.filter((i) => i.codigoPai === codigoPai && (escopo === 'familia' || corPor.get(i.codigo) === cor));
        if (!afetados.length) continue;
        rascunhos += 1;
        unidades += afetados.reduce((a, i) => a + i.quantidade, 0);
      }
      return { unidades, rascunhos };
    },
  };
}

// ---------- visão da tela (pura): vive em _shared/reposicao/visao.ts ----------
export { montarVisao, ORDEM_URGENCIA } from '../../supabase/functions/_shared/reposicao/visao';
export type { SkuVisao, FamiliaVisao, CardFaixa, Visao } from '../../supabase/functions/_shared/reposicao/visao';

/** Cores fora de linha: marca de escopo `cor` (ou de produto, que vale para todas). Marca de tamanho (`sku`) só risca a célula. */
export function coresForaDeLinha(f: FamiliaVisao): Set<string> {
  if (f.naoReporFamiliaId) return new Set(f.skus.map((s) => s.tela.cor).filter((c): c is string => !!c));
  return new Set(f.coresMarcadas);
}
/** Escondida por padrão na Reposição: marca de produto, ou todas as linhas de cor fora de linha. */
export function familiaForaDeLinha(f: FamiliaVisao): boolean {
  if (f.naoReporFamiliaId) return true;
  const fora = coresForaDeLinha(f);
  return fora.size > 0 && f.skus.every((s) => !!s.tela.cor && fora.has(s.tela.cor));
}

