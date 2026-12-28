import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useJanela } from '@/hooks/useJanela';
import { useVendas } from '@/hooks/useVendas';
import { useCustos } from '@/hooks/useCustos';
import { useFotosProduto } from '@/hooks/useFotosProduto';
import { useCoresProduto } from '@/hooks/useCoresProduto';
import { useAnuncioCanonico } from '@/hooks/useAnuncioCanonico';
import { useDevolucoes } from '@/hooks/useDevolucoes';
import { useOrgEfetivaId } from '@/hooks/useOrgEfetivaId';
import { janelaAnterior, type Periodo } from '@/lib/metricas';
import { janelaEstendida, dentroDaJanela } from '@/lib/vendas-sku';
import { dataNoPeriodo } from '@/lib/devolucoes';
import { buscarVendasPorPedidos } from '@/lib/faturamento';
import { agruparPorPedido, type ItemPedido } from '@/lib/pedidos-faturamento';
import { montarCustoResolver, montarPesoResolver } from '@/lib/custos';
import { montarFotoResolver } from '@/lib/fotos-produto';
import { montarCorResolver } from '@/lib/cor-produto';
import { grupoDe, linhasDaJanela, montarLinhas, taxaDevolucao } from '@/lib/analise-devolucoes';

/** Dados da aba Devoluções (ADR-0232). A devolução entra pela data do estorno, então a venda dela pode ser de
 *  qualquer data: as vendas devolvidas são lidas por order_id; as do período só servem de base da taxa. */
export function useAnaliseDevolucoes(periodo: Periodo) {
  const orgId = useOrgEfetivaId();
  const { janela } = useJanela(periodo);
  const anterior = useMemo(() => janelaAnterior(janela, periodo), [janela, periodo]);
  const estendida = useMemo(() => janelaEstendida(janela, anterior), [janela, anterior]);
  const devQ = useDevolucoes();
  const vendasQ = useVendas(estendida, 'todos');
  const custosQ = useCustos();
  const { data: fotos } = useFotosProduto();
  const { data: cores } = useCoresProduto();
  const { data: canonico } = useAnuncioCanonico();

  const orderIds = useMemo(() => [...new Set((devQ.data ?? [])
    .filter((d) => grupoDe(d) && dentroDaJanela(dataNoPeriodo(d), estendida))
    .flatMap((d) => (d.order_id != null ? [d.order_id] : [])))].sort((a, b) => a - b), [devQ.data, estendida]);
  const devolvidasQ = useQuery({
    // Prefixo próprio: o delta de vendas (ADR-0082) mexe no que começa por 'vendas'.
    queryKey: ['devolucoes-vendas', orderIds, orgId],
    enabled: orgId != null && devQ.data != null,
    queryFn: () => buscarVendasPorPedidos(orderIds),
    staleTime: 60_000,
    // Outra lista de pedidos da MESMA org: mantém a tela enquanto lê. Troca de org nunca reaproveita.
    placeholderData: (ant, q) => (q?.queryKey[2] === orgId ? keepPreviousData(ant) : undefined),
  });

  const dados = useMemo(() => {
    // Sem os custos assentados todo produto sairia "sem custo" por um instante; com erro neles, é o honesto.
    if (!devQ.data || !vendasQ.data || !devolvidasQ.data || (!custosQ.data && !custosQ.isError)) return null;
    const itens = new Map<number, ItemPedido[]>();
    const pedidos = agruparPorPedido(devolvidasQ.data, montarCustoResolver(custosQ.data), montarPesoResolver(custosQ.data),
      montarFotoResolver(fotos, canonico), undefined, montarCorResolver(cores, canonico));
    for (const p of pedidos) for (const it of p.itens) itens.set(it.orderId, [...(itens.get(it.orderId) ?? []), it]);
    const todas = montarLinhas(devQ.data, new Map(devolvidasQ.data.map((v) => [v.order_id, v])), itens);
    return {
      janela,
      linhas: linhasDaJanela(todas, janela),
      anteriores: linhasDaJanela(todas, anterior),
      taxa: taxaDevolucao(vendasQ.data, todas, janela),
      taxaAnterior: taxaDevolucao(vendasQ.data, todas, anterior),
    };
  }, [devQ.data, vendasQ.data, devolvidasQ.data, custosQ.data, custosQ.isError, fotos, cores, canonico, janela, anterior]);

  return {
    dados,
    /** Sem os custos, "não informado" é falha de leitura, não falta de cadastro: a tela avisa. */
    custosErro: custosQ.isError && !custosQ.data,
    isError: devQ.isError || vendasQ.isError || devolvidasQ.isError,
    isFetching: devQ.isFetching || vendasQ.isFetching || devolvidasQ.isFetching,
    refetch: () => Promise.all([devQ.refetch(), vendasQ.refetch(), devolvidasQ.refetch(), custosQ.refetch()]),
  };
}
