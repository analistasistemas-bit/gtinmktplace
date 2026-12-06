// Pulse (ADR-0119): filtros da lista do radar. Puro, sem I/O — os KPIs do topo são atalhos para
// estes mesmos filtros, então a contagem exibida e a lista filtrada precisam sair da MESMA regra.
// Duplicar a condição no card e na lista é como um KPI passa a mostrar 12 e a lista devolver 9.
import type { PulseProduto } from './pulse';
import { posicaoVsMercado, precoComparavel } from './pulse-formato';
import { normalizarParaBusca } from './texto';
import { casaFaceta, filtroAtivo, type FiltroValores } from './faceta';

/** Recortes dos KPIs, agora faceta (ADR-0219 F7): "é A, B" = qualquer; "não é" = nenhum. */
export type FocoPulse = 'mais_caro' | 'menor_preco' | 'sem_vinculo';
export const FOCOS: readonly FocoPulse[] = ['mais_caro', 'menor_preco', 'sem_vinculo'];

/**
 * Situação do NOSSO anúncio no Mercado Livre. Filtrar pela situação no radar (o pausar/reativar do
 * menu da linha) foi o pedido lido errado da primeira vez: nenhum produto jamais foi pausado ali,
 * então "só pausados" devolvia lista vazia enquanto o operador tinha metade dos anúncios pausados
 * no ML por estoque zerado. `nao_lida` fecha o domínio da faceta: sem o dado, não afirmamos nem uma nem outra.
 */
export type SituacaoAnuncio = 'ativo' | 'pausado' | 'nao_lida';
export const SITUACOES: readonly SituacaoAnuncio[] = ['ativo', 'pausado', 'nao_lida'];

export interface FiltrosPulse {
  busca: string;
  situacao: FiltroValores<SituacaoAnuncio> | null;
  foco: FiltroValores<FocoPulse> | null;
}

export const FILTROS_VAZIOS: FiltrosPulse = { busca: '', situacao: null, foco: null };

export function temFiltroAtivo(f: FiltrosPulse): boolean {
  return f.busca.trim() !== '' || filtroAtivo(f.situacao) || filtroAtivo(f.foco);
}

/** Foco de posição precisa do resumo de ofertas: antes dele, a lista seria vazia ("é") ou tudo ("não é"). */
export const focoDependeDoResumo = (f: FiltrosPulse) =>
  filtroAtivo(f.foco) && f.foco.valores.some((v) => v !== 'sem_vinculo');

function casaBusca(p: PulseProduto, termo: string): boolean {
  const t = normalizarParaBusca(termo);
  if (!t) return true;
  return normalizarParaBusca(p.titulo).includes(t)
    || (p.gtin ?? '').includes(t)
    || normalizarParaBusca(p.codigo_pai).includes(t);
}

function casaFoco(p: PulseProduto, foco: FocoPulse, menorRelevante: number | null): boolean {
  if (foco === 'sem_vinculo') return !!p.catalogo_status && p.catalogo_status !== 'vinculado';
  const pos = posicaoVsMercado(precoComparavel(p), menorRelevante);
  if (!pos) return false; // sem comparação não entra em recorte de posição — nem como "barato"
  // Mesmo limiar de "Empatado" da coluna Sua posição: diferença abaixo de 0,5% não é vantagem
  // nem problema, e contá-la encheria os dois recortes com produtos praticamente no mesmo preço.
  return foco === 'mais_caro' ? pos.deltaPct > 0.5 : pos.deltaPct < -0.5;
}

/**
 * "Ativo" é só `active`. Todo o resto que o ML devolve (`paused`, `closed`, `under_review`…) cai
 * em "pausado" — não estão à venda, que é o que a pergunta do operador significa.
 */
export function situacaoDe(p: PulseProduto): SituacaoAnuncio {
  if (!p.anuncio_status) return 'nao_lida';
  return p.anuncio_status === 'active' ? 'ativo' : 'pausado';
}

type Faceta = 'situacao' | 'foco';

function casa(p: PulseProduto, f: FiltrosPulse, menor: number | null, sem?: Faceta): boolean {
  return casaBusca(p, f.busca)
    && (sem === 'situacao' || casaFaceta(f.situacao, (v) => situacaoDe(p) === v))
    && (sem === 'foco' || casaFaceta(f.foco, (v) => casaFoco(p, v, menor)));
}

export interface RecorteRadar {
  produtos: PulseProduto[];
  /** Contagem de cada valor com os outros filtros aplicados (nunca a própria faceta). */
  contagens: Record<Faceta, Map<string, number>>;
}

export function recorteRadar(
  produtos: PulseProduto[],
  filtros: FiltrosPulse,
  /** `null` sem concorrente relevante: nunca cai no menor preço bruto ou em zero. */
  menorRelevanteDe: (p: PulseProduto) => number | null,
): RecorteRadar {
  const situacao = new Map<string, number>();
  const foco = new Map<string, number>();
  const lista: PulseProduto[] = [];
  for (const p of produtos) {
    const menor = menorRelevanteDe(p);
    if (casa(p, filtros, menor, 'situacao')) situacao.set(situacaoDe(p), (situacao.get(situacaoDe(p)) ?? 0) + 1);
    if (casa(p, filtros, menor, 'foco')) for (const v of FOCOS) if (casaFoco(p, v, menor)) foco.set(v, (foco.get(v) ?? 0) + 1);
    if (casa(p, filtros, menor)) lista.push(p);
  }
  return { produtos: lista, contagens: { situacao, foco } };
}

export const filtrarProdutos = (...a: Parameters<typeof recorteRadar>) => recorteRadar(...a).produtos;

export interface ContagensPulse {
  total: number;
  maisCaro: number;
  menorPreco: number;
  semVinculo: number;
  /** Quantos têm preço nosso E menor relevante — a base de comparação dos dois recortes. */
  comparaveis: number;
}

/**
 * Contagens dos KPIs, sobre a lista inteira. Derivadas de `casaFoco`, a mesma função que filtra — sem
 * outro filtro ativo, clicar num card de "12" devolve 12 linhas.
 */
export function contarPulse(
  produtos: PulseProduto[],
  menorRelevanteDe: (p: PulseProduto) => number | null,
): ContagensPulse {
  let maisCaro = 0, menorPreco = 0, semVinculo = 0, comparaveis = 0;
  for (const p of produtos) {
    const menor = menorRelevanteDe(p);
    if (casaFoco(p, 'sem_vinculo', menor)) semVinculo++;
    if (posicaoVsMercado(precoComparavel(p), menor)) comparaveis++;
    if (casaFoco(p, 'mais_caro', menor)) maisCaro++;
    if (casaFoco(p, 'menor_preco', menor)) menorPreco++;
  }
  return { total: produtos.length, maisCaro, menorPreco, semVinculo, comparaveis };
}
