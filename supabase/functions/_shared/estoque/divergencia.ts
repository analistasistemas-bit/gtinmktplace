// ADR-0234: regra pura do aviso de estoque diferente do Mercado Livre. Compara por SKU e decide o
// que fazer com o caso; não lê nem grava nada.
import type { EstoqueItem } from '../ml/ler-estoque-itens.ts';
import { caparEstoque, LIMITE_ESTOQUE_ML } from '../split/capar-estoque.ts';

export interface AnuncioConferivel {
  itemId: string;
  codigoPai: string;
  /** `saldo` nulo = sem variação local: conta no vínculo, mas não é comparado nem vai no envio. */
  skus: { codigo: string; variacaoId: string | null; saldo: number | null }[];
}

export interface Comparacao {
  itemId: string;
  codigoPai: string;
  codigo: string;
  saldoLocal: number;
  saldoMl: number;
  igual: boolean;
}

export function compararAnuncio(
  a: AnuncioConferivel, lido: EstoqueItem | 'erro' | undefined,
): { tipo: 'comparado'; skus: Comparacao[] } | { tipo: 'inconclusivo' } | { tipo: 'fora' } {
  if (!lido || lido === 'erro') return { tipo: 'inconclusivo' };
  // `inativo` não vende, e o ML move item moderado para lá.
  if (lido.full || ['moderado', 'encerrado', 'inativo'].includes(lido.status)) return { tipo: 'fora' };
  if (lido.status === 'indisponivel') return { tipo: 'inconclusivo' };

  const plano = Object.keys(lido.porVariacao).length === 0;
  // Item plano só tem o total: exige 1 SKU sem id de variação próprio (sentinela = id do item, ADR-0084).
  const semVariacao = (id: string | null) => id === null || id === a.itemId;
  if (plano && (a.skus.length !== 1 || !semVariacao(a.skus[0].variacaoId))) return { tipo: 'inconclusivo' };

  // Dois SKUs no mesmo id de variação é vínculo ambíguo: um deles sairia como diferença falsa.
  const ids = a.skus.map((s) => s.variacaoId);
  const casados = a.skus.flatMap((s) => {
    if (s.saldo === null) return [];
    if (s.variacaoId !== null && ids.indexOf(s.variacaoId) !== ids.lastIndexOf(s.variacaoId)) return [];
    const saldoMl = plano ? lido.total : lido.porVariacao[s.variacaoId ?? ''];
    // Variação que o anúncio não tem nunca vira "ML: 0".
    return saldoMl === undefined ? [] : [{ ...s, saldo: s.saldo, saldoMl }];
  });
  // O envio capa sobre TODAS as variações vivas (`mercado-livre.ts`). Se as não casadas podem levar a soma além do
  // teto, não dá para saber o número que o envio deixaria em cada uma.
  const idsCasados = new Set(casados.map((s) => s.variacaoId));
  const soltas = Object.entries(lido.porVariacao).filter(([id]) => !idsCasados.has(id));
  if (soltas.length > 0
    && soltas.reduce((n, [, q]) => n + q, casados.reduce((n, s) => n + s.saldo, 0)) > LIMITE_ESTOQUE_ML) {
    return { tipo: 'inconclusivo' };
  }
  // O teto de 99.999 é da soma do anúncio.
  const enviado = caparEstoque(casados.map((s) => ({ sku: s.codigo, estoque: s.saldo })));
  const skus: Comparacao[] = casados.map((s) => ({
    itemId: a.itemId, codigoPai: a.codigoPai, codigo: s.codigo,
    saldoLocal: s.saldo, saldoMl: s.saldoMl, igual: s.saldoMl === enviado.get(s.codigo),
  }));
  return { tipo: 'comparado', skus };
}

export interface Caso {
  id: string;
  itemId: string;
  codigo: string;
  primeiraRodada: string;
  ultimaRodada: string;
  avisadaEm: string | null;
}

export type Passo = 'abrir' | 'recomecar' | 'manter' | 'avisar' | 'fechar' | 'nada';

/** Maior intervalo entre duas leituras para a segunda confirmar a primeira: tolera uma rodada com erro. */
export const JANELA_CONFIRMACAO_MS = 13 * 60 * 60 * 1000;

/**
 * `recomecar` pede gravar primeira e última leitura na rodada atual. Datas por instante, não por texto.
 * `manter` também sai para rodada mais antiga que `ultimaRodada`: quem grava nunca pode retroceder a data.
 */
export function decidir(caso: Caso | null, igual: boolean, rodada: string): Passo {
  if (!caso) return igual ? 'nada' : 'abrir';
  const atual = Date.parse(rodada);
  const intervalo = atual - Date.parse(caso.ultimaRodada);
  if (intervalo < 0) return 'manter'; // mensagem atrasada
  if (igual) return 'fechar';
  if (caso.avisadaEm) return 'manter';
  // Mesma rodada só avisa se o caso já vinha de antes: é a retentativa de um envio que falhou.
  if (intervalo === 0) return Date.parse(caso.primeiraRodada) < atual ? 'avisar' : 'manter';
  return intervalo <= JANELA_CONFIRMACAO_MS ? 'avisar' : 'recomecar';
}

// Cron `45 5,11,17,23` UTC. O slot começa 30 min antes: disparo adiantado e retentativa ficam na mesma rodada.
const SLOT_MS = 6 * 60 * 60 * 1000;
const FOLGA_MS = 30 * 60 * 1000;
const ANCORA_MS = (5 * 60 + 45) * 60 * 1000;

/** Id da rodada: o horário do disparo a que o instante pertence. Retentativa antes do próximo disparo repete a rodada. */
export function rodadaDe(agora: Date): string {
  return new Date(Math.floor((agora.getTime() + FOLGA_MS - ANCORA_MS) / SLOT_MS) * SLOT_MS + ANCORA_MS).toISOString();
}
