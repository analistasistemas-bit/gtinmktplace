// ADR-0181 (adendo 09/12/2026) — seção Devoluções do pacote do contador: classifica as devoluções do mês em blocos.
// Puro: a leitura do banco fica em devolucoes-fonte.ts. Mês = chegada do retorno em America/Sao_Paulo.
import { competenciaSP } from './ler';
import { dataHoraBR } from './cabecalho';

// Espelho do backend (supabase/functions/_shared/faturamento/retorno-devolucao.ts), gravado em ml_devolucoes.nota_original.
export interface NotaOriginalItem {
  sku: string | null; descricao: string | null; ncm: string | null; cfop: string | null; csosn: string | null;
  quantidade: number | null; valorC: number | null; descontoC: number | null;
}
export interface NotaOriginal {
  chave: string | null; numero: string | null; serie: string | null; emissao: string | null; cancelada: boolean;
  destinatario: { nome: string | null; documento: string | null; uf: string | null };
  itens: NotaOriginalItem[];
}

/** Linha de ml_devolucoes como devolucoes-fonte.ts lê (colunas explícitas, sem `raw`). */
export interface DevolucaoLida {
  claim_id: number | string; order_id: number | string | null; type: string | null; reason_texto: string | null; valor_em_jogo: number | null;
  return_id: number | string | null; return_status: string | null; return_status_money: string | null; return_shipment_id: number | string | null;
  aberto_em: string | null; fechado_em: string | null;
  recebida_em: string | null; recebida_detectada_em: string | null; retorno_destino: 'vendedor' | 'outro' | null; retorno_checado_em: string | null;
  nota_original: NotaOriginal | null; nota_checada_em: string | null;
  cobertura: string | null;    // raw.resolution.applied_coverage ('true' = o ML cobriu)
  beneficiado: string | null;  // raw.resolution.benefited (JSON de array)
  qtd: number | string | null; // raw.claimed_quantity
}

export type BlocoDevolucao = 'voltou_no_mes' | 'chegou_antes' | 'outro_destino' | 'sem_retorno_ml_cobriu' | 'sem_retorno_vendedor_arcou' | 'a_caminho';
export const BLOCOS: Array<[BlocoDevolucao, string]> = [
  ['voltou_no_mes', 'Voltou ao vendedor no mês'],
  ['chegou_antes', 'Chegou em mês anterior, registrada depois'],
  ['outro_destino', 'Voltou para outro destino'],
  ['sem_retorno_ml_cobriu', 'Reembolsado sem retorno — o ML cobriu'],
  ['sem_retorno_vendedor_arcou', 'Reembolsado sem retorno — o vendedor arcou'],
  ['a_caminho', 'A caminho (informativo)'],
];

export interface ItemDevolucao extends NotaOriginalItem { quantidadeDevolvida: number | null }
export interface LinhaDevolucao {
  bloco: BlocoDevolucao; pedidos: string[]; claims: string[]; nota: NotaOriginal | null; motivo: string | null;
  chegadaEm: string | null; reembolsoC: number | null; itens: ItemDevolucao[];
  jaTemDevolucao: string | null;   // chave da NF-e de devolução do zip que referencia a nota original
  conferir: string[];
}
export interface SecaoDevolucoes { mes: string; geradoEm: string; linhas: LinhaDevolucao[]; avisos: string[]; indisponivel?: string }

const mesDe = (iso: string | null) => (iso ? competenciaSP(Date.parse(iso)) : null);
const num = (v: unknown): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

function reembolsado(d: DevolucaoLida): boolean {
  if (d.return_status_money === 'refunded') return true;
  try { return (JSON.parse(d.beneficiado ?? '[]') as string[]).includes('complainant'); } catch { return false; }
}

function blocoDe(d: DevolucaoLida, mes: string): BlocoDevolucao | null {
  if (d.recebida_em) {
    const m = mesDe(d.recebida_em)!;
    if (m === mes) return d.retorno_destino === 'outro' ? 'outro_destino' : 'voltou_no_mes';
    return m < mes && mesDe(d.recebida_detectada_em) === mes ? 'chegou_antes' : null;
  }
  const temRetorno = d.return_id != null || d.return_shipment_id != null;
  if (!temRetorno) {
    if (!reembolsado(d) || mesDe(d.fechado_em) !== mes) return null;
    return d.cobertura === 'true' ? 'sem_retorno_ml_cobriu' : 'sem_retorno_vendedor_arcou';
  }
  // Retorno ainda não chegou e não foi encerrado: informativo, se o claim já existia no mês.
  return !d.retorno_checado_em && (mesDe(d.aberto_em) ?? '9999') <= mes ? 'a_caminho' : null;
}

/** Monta a seção do mês. `refsDevolucao`: chave da nota original → chave da NF-e de devolução que a referencia (zip). */
export function montarSecaoDevolucoes(mes: string, linhas: DevolucaoLida[], refsDevolucao: Map<string, string>, agora: Date): SecaoDevolucoes {
  const grupos = new Map<string, { bloco: BlocoDevolucao; ds: DevolucaoLida[] }>();
  for (const d of linhas) {
    const bloco = blocoDe(d, mes);
    if (!bloco) continue;
    // Claims do mesmo pedido e do mesmo envio de retorno são UMA devolução (uma nota).
    const k = `${d.order_id ?? `c${d.claim_id}`}|${d.return_shipment_id ?? `c${d.claim_id}`}`;
    const g = grupos.get(k);
    if (g) g.ds.push(d); else grupos.set(k, { bloco, ds: [d] });
  }
  const ordem = new Map(BLOCOS.map(([b], i) => [b, i]));
  const saida: LinhaDevolucao[] = [...grupos.values()].map(({ bloco, ds }) => {
    ds.sort((a, b) => Number(a.claim_id) - Number(b.claim_id));
    const d = ds.find((x) => x.nota_original) ?? ds[0];
    const nota = d.nota_original;
    const conferir: string[] = [];
    if (!nota) conferir.push(ds.some((x) => x.nota_checada_em) ? 'nota não encontrada no Mercado Livre' : 'nota original ainda não lida');
    else {
      if (nota.cancelada) conferir.push('nota original cancelada');
      if (!nota.chave) conferir.push('chave da nota original ausente');
    }
    if (bloco === 'chegou_antes' && d.retorno_destino === 'outro') conferir.push('voltou para outro destino');
    const itensNota = nota?.itens ?? [];
    const qtd = num(d.qtd);
    if (itensNota.length > 1) conferir.push('conferir quantidade devolvida por item');
    else if (itensNota.length === 1 && qtd == null) conferir.push('conferir quantidade devolvida');
    const valor = num(d.valor_em_jogo);
    return {
      bloco, nota, motivo: d.reason_texto, chegadaEm: d.recebida_em,
      pedidos: [...new Set(ds.map((x) => x.order_id).filter((x) => x != null).map(String))],
      claims: ds.map((x) => String(x.claim_id)),
      reembolsoC: valor != null && reembolsado(d) ? Math.round(valor * 100) : null,
      itens: itensNota.map((i) => ({ ...i, quantidadeDevolvida: itensNota.length === 1 ? qtd : null })),
      jaTemDevolucao: nota?.chave ? refsDevolucao.get(nota.chave) ?? null : null,
      conferir,
    };
  });
  saida.sort((a, b) => ordem.get(a.bloco)! - ordem.get(b.bloco)!
    || (a.chegadaEm ?? '').localeCompare(b.chegadaEm ?? '') || a.pedidos.join().localeCompare(b.pedidos.join()));
  return {
    mes, geradoEm: agora.toISOString(), linhas: saida,
    avisos: [
      'Envio não entregue que voltou sem reclamação e cancelamento após a nota emitida não aparecem aqui.',
      `A caminho: posição de ${dataHoraBR(agora.getTime())} — muda se o pacote for gerado de novo.`,
      'O CFOP mostrado é o da venda original; o CFOP da devolução é decisão do contador.',
    ],
  };
}

export const CABECALHO_DEVOLUCOES = ['Bloco', 'Pedido(s)', 'Claim(s)', 'Chave da nota original', 'Número', 'Série', 'Emissão',
  'Destinatário', 'CPF/CNPJ', 'UF', 'SKU', 'Descrição', 'NCM', 'CFOP original', 'CSOSN',
  'Qtd vendida', 'Qtd devolvida', 'Valor do item', 'Desconto', 'Valor reembolsado',
  'Motivo', 'Chegada', 'Já tem nota de devolução', 'Conferir'] as const;
/** Colunas de dinheiro (reais, 2 casas) em CABECALHO_DEVOLUCOES. */
export const COLUNAS_DINHEIRO_DEVOLUCOES = [17, 18, 19];

const rotulo = new Map(BLOCOS);
const dataBR = (iso: string | null) => (iso ? dataHoraBR(Date.parse(iso)) : '');
const reaisOuVazio = (c: number | null): number | string => (c == null ? '' : c / 100);
const numOuVazio = (n: number | null): number | string => (n == null ? '' : n);

/** Uma linha por item da nota original (sem itens lidos: uma linha só). Texto onde zero à esquerda importa. */
export function linhasPlanilhaDevolucoes(s: SecaoDevolucoes): Array<Array<string | number>> {
  const out: Array<Array<string | number>> = [];
  for (const l of s.linhas) {
    const n = l.nota;
    const itens: Array<ItemDevolucao | null> = l.itens.length ? l.itens : [null];
    itens.forEach((i, k) => out.push([
      rotulo.get(l.bloco)!, l.pedidos.join(', '), l.claims.join(', '), n?.chave ?? '', n?.numero ?? '', n?.serie ?? '', dataBR(n?.emissao ?? null),
      n?.destinatario.nome ?? '', n?.destinatario.documento ?? '', n?.destinatario.uf ?? '',
      i?.sku ?? '', i?.descricao ?? '', i?.ncm ?? '', i?.cfop ?? '', i?.csosn ?? '',
      numOuVazio(i?.quantidade ?? null), numOuVazio(i?.quantidadeDevolvida ?? null), reaisOuVazio(i?.valorC ?? null), reaisOuVazio(i?.descontoC ?? null),
      k === 0 ? reaisOuVazio(l.reembolsoC) : '',   // reembolso é do claim: só na 1ª linha, para não somar em dobro
      l.motivo ?? '', dataBR(l.chegadaEm), l.jaTemDevolucao ?? '', l.conferir.join('; '),
    ]));
  }
  return out;
}
