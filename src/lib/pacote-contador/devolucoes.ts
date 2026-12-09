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

export type BlocoDevolucao = 'voltou_no_mes' | 'chegou_antes' | 'outro_destino' | 'nota_cancelada'
  | 'sem_retorno_ml_cobriu' | 'sem_retorno_vendedor_arcou' | 'sem_retorno_conferir' | 'a_caminho';
export const BLOCOS: Array<[BlocoDevolucao, string]> = [
  ['voltou_no_mes', 'Voltou ao vendedor no mês'],
  ['chegou_antes', 'Chegou ao vendedor em mês anterior, registrada depois'],
  ['outro_destino', 'Voltou para outro destino'],
  ['nota_cancelada', 'Nota original cancelada — não emitir devolução'],
  ['sem_retorno_ml_cobriu', 'Reembolsado sem retorno — o ML cobriu'],
  ['sem_retorno_vendedor_arcou', 'Reembolsado sem retorno — o vendedor arcou'],
  ['sem_retorno_conferir', 'Reembolsado sem retorno — conferir quem arcou'],
  ['a_caminho', 'A caminho (informativo)'],
];

export interface ItemDevolucao extends NotaOriginalItem { quantidadeDevolvida: number | null }
export interface LinhaDevolucao {
  bloco: BlocoDevolucao; pedidos: string[]; claims: string[]; nota: NotaOriginal | null; motivo: string | null;
  chegadaEm: string | null; reembolsoC: number | null; itens: ItemDevolucao[];
  chaveParaDevolucao: string | null;   // chave que o contador referencia; null em nota cancelada
  jaTemDevolucao: string | null;       // chave da NF-e de devolução autorizada do zip que referencia a nota original
  conferir: string[];
}
export interface SecaoDevolucoes { mes: string; geradoEm: string; linhas: LinhaDevolucao[]; avisos: string[]; indisponivel?: string }

const mesDe = (iso: string | null) => (iso ? competenciaSP(Date.parse(iso)) : null);
const num = (v: unknown): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
/** Centavos exatos pelo texto do decimal (mesmo critério de ler.ts), sem float. */
function centavos(v: unknown): number | null {
  const n = num(v);
  const m = n == null || n < 0 ? null : /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(n));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}
const temRetorno = (d: DevolucaoLida) => d.return_id != null || d.return_shipment_id != null;

function reembolsado(d: DevolucaoLida): boolean {
  if (d.return_status_money === 'refunded') return true;
  try { return (JSON.parse(d.beneficiado ?? '[]') as string[]).includes('complainant'); } catch { return false; }
}

/** Lançamento da etapa `retornos`: a carga inicial (lida antes daqui) conta no mês da chegada — nenhum pacote anterior
 *  teve a seção. Depois disso, a chegada vista num mês posterior conta SÓ no mês em que foi vista (nunca em dois pacotes). */
export const LANCAMENTO_RETORNOS = '2026-12-11T03:00:00Z';
/** Mês em que a chegada entra no pacote: o da chegada, ou o da detecção quando ela veio depois (uma chegada, um mês). */
function mesDaChegada(d: DevolucaoLida): string {
  const m = mesDe(d.recebida_em)!;
  const det = d.recebida_detectada_em;
  if (!det || Date.parse(det) < Date.parse(LANCAMENTO_RETORNOS)) return m;
  const md = mesDe(det)!;
  return md > m ? md : m;
}

function blocoDe(d: DevolucaoLida, mes: string): BlocoDevolucao | null {
  if (d.recebida_em) {
    if (mesDaChegada(d) !== mes) return null;
    if (d.retorno_destino === 'outro') return 'outro_destino';
    return mesDe(d.recebida_em) === mes ? 'voltou_no_mes' : 'chegou_antes';
  }
  // Retorno ainda aberto: informativo, se o claim já existia no mês.
  if (temRetorno(d) && !d.retorno_checado_em) return (mesDe(d.aberto_em) ?? '9999') <= mes ? 'a_caminho' : null;
  // Não chegou ao vendedor (sem envio, ou envio encerrado sem entrega): conta pelo mês em que o dinheiro fechou — ou,
  // se o encerramento do envio foi visto depois (após o lançamento), no mês em que foi visto: estava "a caminho" antes.
  if (!reembolsado(d) || !d.fechado_em) return null;
  let m = mesDe(d.fechado_em)!;
  if (d.retorno_checado_em && Date.parse(d.retorno_checado_em) >= Date.parse(LANCAMENTO_RETORNOS)) {
    const mc = mesDe(d.retorno_checado_em)!;
    if (mc > m) m = mc;
  }
  if (m !== mes) return null;
  return d.cobertura === 'true' ? 'sem_retorno_ml_cobriu' : d.cobertura === 'false' ? 'sem_retorno_vendedor_arcou' : 'sem_retorno_conferir';
}

/** Monta a seção do mês. `refsDevolucao`: chave da nota original → chave da NF-e de devolução autorizada que a referencia (zip). */
export function montarSecaoDevolucoes(mes: string, linhas: DevolucaoLida[], refsDevolucao: Map<string, string>, agora: Date): SecaoDevolucoes {
  // Uma devolução por (pedido, envio de retorno). Claim do mesmo pedido sem envio (mediação, ou return ainda sem
  // shipment) junta ao 1º envio do pedido — nunca 2ª linha/nota. O bloco vem do claim mais avançado do grupo.
  const grupos = new Map<string, DevolucaoLida[]>();
  const primeiroEnvio = new Map<string, string>();
  for (const d of linhas) if (d.order_id != null && d.return_shipment_id != null && !primeiroEnvio.has(String(d.order_id)))
    primeiroEnvio.set(String(d.order_id), `${d.order_id}|${d.return_shipment_id}`);
  for (const d of linhas) {
    const k = d.order_id == null ? `c${d.claim_id}`
      : d.return_shipment_id != null ? `${d.order_id}|${d.return_shipment_id}` : primeiroEnvio.get(String(d.order_id)) ?? `${d.order_id}|-`;
    grupos.set(k, [...(grupos.get(k) ?? []), d]);
  }
  const ordem = new Map(BLOCOS.map(([b], i) => [b, i]));
  const saida: LinhaDevolucao[] = [];
  for (const ds of grupos.values()) {
    ds.sort((a, b) => Number(a.claim_id) - Number(b.claim_id));
    const d = ds.find((x) => x.recebida_em) ?? ds.find((x) => temRetorno(x) && !x.retorno_checado_em) ?? ds.find(temRetorno) ?? ds[0];
    // Reembolso e cobertura são do pedido: valem se qualquer claim do grupo os tiver.
    const b0 = blocoDe({ ...d, return_status_money: ds.some(reembolsado) ? 'refunded' : d.return_status_money,
      fechado_em: d.fechado_em ?? ds.find((x) => x.fechado_em)?.fechado_em ?? null,
      cobertura: d.cobertura ?? ds.find((x) => x.cobertura != null)?.cobertura ?? null }, mes);
    if (!b0) continue;
    const nota = ds.find((x) => x.nota_original)?.nota_original ?? null;
    const bloco: BlocoDevolucao = nota?.cancelada && b0 !== 'a_caminho' ? 'nota_cancelada' : b0;
    const conferir: string[] = [];
    if (!nota) conferir.push(ds.some((x) => x.nota_checada_em) ? 'nota não encontrada no Mercado Livre' : 'nota original ainda não lida');
    else if (nota.cancelada) conferir.push('nota original cancelada — não referenciar');
    else if (!nota.chave) conferir.push('chave da nota original ausente');
    const itensNota = nota?.itens ?? [];
    const qtds = [...new Set(ds.map((x) => num(x.qtd)))];
    const qtd = qtds.length === 1 ? qtds[0] : null;   // só de claimed_quantity; claims do mesmo envio divergentes → vazia
    if (itensNota.length > 1) conferir.push('conferir quantidade devolvida por item');
    else if (itensNota.length === 1 && qtd == null) conferir.push('conferir quantidade devolvida');
    const reembolsoC = ds.some(reembolsado) ? centavos(d.valor_em_jogo) : null;
    saida.push({
      bloco, nota, motivo: d.reason_texto, chegadaEm: d.recebida_em,
      pedidos: [...new Set(ds.map((x) => x.order_id).filter((x) => x != null).map(String))],
      claims: ds.map((x) => String(x.claim_id)),
      reembolsoC,
      itens: itensNota.map((i) => ({ ...i, quantidadeDevolvida: itensNota.length === 1 ? qtd : null })),
      chaveParaDevolucao: nota && !nota.cancelada ? nota.chave : null,
      jaTemDevolucao: nota?.chave ? refsDevolucao.get(nota.chave) ?? null : null,
      conferir,
    });
  }
  saida.sort((a, b) => ordem.get(a.bloco)! - ordem.get(b.bloco)!
    || (a.chegadaEm ?? '').localeCompare(b.chegadaEm ?? '') || a.pedidos.join().localeCompare(b.pedidos.join()));
  return {
    mes, geradoEm: agora.toISOString(), linhas: saida,
    avisos: [
      'Envio não entregue que voltou sem reclamação e cancelamento após a nota emitida não aparecem aqui.',
      `A caminho: posição de ${dataHoraBR(agora.getTime())} — muda se o pacote for gerado de novo.`,
      'O CFOP mostrado é o da venda original; o CFOP da devolução é decisão do contador.',
      '"Já tem nota de devolução" só enxerga as notas deste zip: devolução emitida fora deste pacote não é detectada e a linha se repete.',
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
      rotulo.get(l.bloco)!, l.pedidos.join(', '), l.claims.join(', '), l.chaveParaDevolucao ?? '', n?.numero ?? '', n?.serie ?? '', dataBR(n?.emissao ?? null),
      n?.destinatario.nome ?? '', n?.destinatario.documento ?? '', n?.destinatario.uf ?? '',
      i?.sku ?? '', i?.descricao ?? '', i?.ncm ?? '', i?.cfop ?? '', i?.csosn ?? '',
      numOuVazio(i?.quantidade ?? null), numOuVazio(i?.quantidadeDevolvida ?? null), reaisOuVazio(i?.valorC ?? null), reaisOuVazio(i?.descontoC ?? null),
      k === 0 ? reaisOuVazio(l.reembolsoC) : '',   // reembolso é do claim: só na 1ª linha, para não somar em dobro
      l.motivo ?? '', dataBR(l.chegadaEm), l.jaTemDevolucao ?? '', l.conferir.join('; '),
    ]));
  }
  return out;
}
