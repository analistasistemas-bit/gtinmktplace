import { useMemo } from 'react';
import { useVendas } from './useVendas';
import { useCustos } from './useCustos';
import { useAnuncioCanonico } from './useAnuncioCanonico';
import { useAliquotas } from '@/hooks/useConfiguracoes';
import { calcularResumo, type ResumoVendas } from '@/lib/resumo-vendas';
import { aliquotasDeVenda, montarCustoResolver, montarPesoResolver, montarAliquotaResolver } from '@/lib/custos';
import type { Janela } from '@/lib/metricas';
import type { CanalAtivo } from '@/lib/canal-ativo';

/** Nomeia a leitura que falhou. Vendas ok + alíquota/custo em erro não pode dizer "falha ao ler as vendas". */
export function mensagemFalhaLeitura(falhas: { vendas: boolean; aliquotas: boolean; custos: boolean }): string | null {
  const partes: string[] = [];
  if (falhas.vendas) partes.push('as vendas');
  if (falhas.aliquotas) partes.push('as alíquotas de imposto');
  if (falhas.custos) partes.push('os custos');
  if (partes.length === 0) return null;
  const lista = partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`;
  return `Falha ao ler ${lista}.`;
}

/**
 * Resumo financeiro do período a partir da tabela ml_vendas (fonte única — ADR-0038). Os menus
 * Faturamento, Financeiro e Publicados consomem isto, então mostram o mesmo número.
 */
export function useResumoVendas(janela: Janela, canal: CanalAtivo = 'todos'): {
  resumo: ResumoVendas;
  isFetching: boolean;
  refetch: () => void;
  error: boolean;
  /** Frase da leitura que falhou (`null` sem erro). Não atribui falha de alíquota ou custo às vendas. */
  erroMensagem: string | null;
  dataUpdatedAt: number;
  /** As vendas da chave já chegaram? Comparativo só com os dois lados carregados (na virada do dia a chave é nova). */
  carregado: boolean;
  /** O mapa canônico já assentou (sucesso ou erro)? Só `resumo.porItem` depende dele — enquanto
   *  for false, as vendas do anúncio de catálogo ainda estão na chave do MLB de catálogo, não na
   *  do anúncio dono. Quem exibe vendas POR ANÚNCIO deve segurar até aqui virar true, senão a
   *  linha mostra um parcial e depois salta (ver Publicados.tsx). Os KPIs agregados (bruto,
   *  líquido, unidades, pedidos) NÃO dependem do mapa — a canonização só muda em que chave as
   *  unidades caem — então não devem ser segurados por isto. */
  canonicoPronto: boolean;
} {
  const vendasQ = useVendas(janela, 'todos', canal);
  const custosQ = useCustos();
  const aliquotasQ = useAliquotas();
  // Vendas que entraram por um MLB que a tela não lista — anúncio de catálogo (ADR-0021/0045) ou
  // anúncio irmão legado (mesmo produto publicado no ML como N anúncios) — somam no anúncio dono.
  // Sem o mapa, essas unidades somem da linha do produto em Publicados.
  const canonicoQ = useAnuncioCanonico();
  // Default 8/16 só cobre o loading inicial (data ainda undefined, sem erro). Em `isError`
  // o resolver recebe null: nem 8/16 (1ª carga) nem o último `data` bom (TanStack Query não limpa
  // data em refetch com erro, e as vigências antigas podem ter mudado) — sem config resolvida o
  // resolver devolve null (sem imposto) em vez de um número possivelmente errado (ADR-0055/0208).
  const aliquotas = useMemo(
    () => aliquotasDeVenda({ data: aliquotasQ.data, isError: aliquotasQ.isError }),
    [aliquotasQ.data, aliquotasQ.isError],
  );
  const fiscalIndisponivel = aliquotasQ.isError || custosQ.isError;
  const resumo = useMemo(() => {
    const calculado = calcularResumo(
      vendasQ.data ?? [],
      montarCustoResolver(custosQ.data),
      montarPesoResolver(custosQ.data),
      undefined,
      montarAliquotaResolver(custosQ.data, aliquotas),
      canonicoQ.data,
    );
    // Central zera markup quando a config não está disponível. Aqui o mesmo: lucro/markup/margem
    // calculados com imposto 0 não podem sair como se o imposto tivesse sido aplicado (ADR-0208).
    if (!fiscalIndisponivel) return calculado;
    return { ...calculado, markup: null, margem: null, lucro: null };
  }, [vendasQ.data, custosQ.data, aliquotas, canonicoQ.data, fiscalIndisponivel]);
  const falhas = { vendas: vendasQ.isError, aliquotas: aliquotasQ.isError, custos: custosQ.isError };
  return {
    resumo,
    isFetching: vendasQ.isFetching,
    refetch: () => {
      void vendasQ.refetch();
      void custosQ.refetch();
      void aliquotasQ.refetch();
    },
    error: falhas.vendas || falhas.custos || falhas.aliquotas,
    erroMensagem: mensagemFalhaLeitura(falhas),
    dataUpdatedAt: vendasQ.dataUpdatedAt,
    carregado: vendasQ.data !== undefined,
    // isError conta como assentado: sem o mapa, `porItem` volta ao comportamento de antes (vendas
    // de catálogo na chave do MLB de catálogo) em vez de a coluna ficar "—" para sempre.
    canonicoPronto: canonicoQ.isSuccess || canonicoQ.isError,
  };
}
