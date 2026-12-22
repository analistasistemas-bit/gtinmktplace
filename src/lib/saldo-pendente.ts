// Fila de recebimento (ADR-0230): vendas não sacadas de qualquer data. Card, detalhe e confirmação de saque usam os
// mesmos pedidos e o mesmo status, para o número anunciado ser o que a lista mostra.
import { round2 } from './formato';
import type { Venda } from './faturamento';
import type { CorResolver } from './cor-produto';
import type { FotoResolver } from './fotos-produto';
import { agruparPorPedido, type Pedido } from './pedidos-faturamento';
import { ehFaturavel, ratearLiquidoPorFrete, type AliquotaResolver, type CustoResolver, type PesoResolver } from './resumo-vendas';
import { statusLiberacao } from './status-liberacao';

export const ehPendente = (v: Pick<Venda, 'status' | 'sacado_em'>): boolean => ehFaturavel(v.status) && v.sacado_em == null;

/** Pedidos só com as vendas pendentes. `vendas` traz também as irmãs do envio (já sacadas): entram no rateio do
 *  frete (ADR-0042) e saem do pedido — sem elas, a pendente pagaria o frete do envio inteiro. */
export function agruparPendentes(
  vendas: Venda[], custo?: CustoResolver, peso?: PesoResolver, foto?: FotoResolver, aliquota?: AliquotaResolver, cor?: CorResolver,
): Pedido[] {
  const rateio = ratearLiquidoPorFrete(vendas, peso);
  return agruparPorPedido(vendas.filter(ehPendente), custo, peso, foto, aliquota, cor, rateio);
}

export interface SaldoPendente {
  aSacar: number;
  /** Inclui `semData`: também ainda não dá para sacar. */
  aLiberar: number;
  /** Parte do `aLiberar` em que o MP não informou a data de alguma venda. */
  semData: number;
  proximaLiberacao: string | null;
}

/** Somas na base da coluna "Líquido" (sem descontar imposto). */
export function saldoPendente(pedidos: Pedido[], agoraMs: number): SaldoPendente {
  const s: SaldoPendente = { aSacar: 0, aLiberar: 0, semData: 0, proximaLiberacao: null };
  for (const p of pedidos) {
    const valor = p.liquido + p.imposto;
    const status = statusLiberacao(p, agoraMs);
    if (status === 'liberado') s.aSacar += valor;
    else if (status === 'sem_data') { s.semData += valor; s.aLiberar += valor; }
    else if (status === 'aliberar') {
      s.aLiberar += valor;
      const d = p.money_release_date!;
      if (s.proximaLiberacao == null || Date.parse(d) < Date.parse(s.proximaLiberacao)) s.proximaLiberacao = d;
    }
  }
  return { ...s, aSacar: round2(s.aSacar), aLiberar: round2(s.aLiberar), semData: round2(s.semData) };
}
