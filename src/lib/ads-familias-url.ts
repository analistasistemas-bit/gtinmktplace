// ADR-0219 F8: ranking de famílias do Ads (aba Desempenho) — estado na URL com prefixo `f`, recorte e views
// (tela 'ads-familias'). Plano: docs/superpowers/plans/2026-12-06-telas-views-f8-ads.md. `fq`, `aba` e período ficam
// fora da view; a outra tabela (prefixo `c`) nunca é tocada.
import { casaFaceta, escreverFacetas, lerFaceta, type DefFacetaUrl, type FiltroValores } from '@/lib/faceta';
import { criarRegistroColunas, type DefColuna, type Exibicao } from '@/lib/colunas';
import type { ConfigView } from '@/lib/views';
import type { FamiliaPainel } from '@/lib/ads-painel';
import { buscarFamiliasAds } from '@/lib/ads-apresentacao';

export type FaixaAds = 'acima' | 'dentro' | 'sem_referencia';
export const FAIXAS: readonly FaixaAds[] = ['acima', 'dentro', 'sem_referencia'];
export interface EstadoFamilias { faixa: FiltroValores<FaixaAds> | null }

const FACETA: DefFacetaUrl<'faixa'> = { faceta: 'faixa', param: 'ffaixa', validos: FAIXAS, paramNao: 'fnao' };
export const PARAM_BUSCA_FAMILIAS = 'fq';
export const PARAM_VIEW_FAMILIAS = 'fview';
/** O que a view controla (inclui `fview`); `fq`, `aba`, período e a outra tabela ficam. */
export const PARAMS_DE_ESTADO_FAMILIAS = ['ffaixa', 'fnao', PARAM_VIEW_FAMILIAS] as const;

/** Faixa de uma família: "acima" inclui sem espaço (equilíbrio ≤ 0), como o card; semáforo desligado = sem referência. */
export function faixaDe(f: FamiliaPainel, liberado: boolean): FaixaAds {
  const s = liberado ? f.semaforo : null;
  return s === 'acima' || s === 'sem_espaco' ? 'acima' : s === 'dentro' ? 'dentro' : 'sem_referencia';
}

export function lerEstadoFamilias(sp: URLSearchParams): EstadoFamilias {
  return { faixa: lerFaceta<FaixaAds>(sp, FACETA) };
}

export function escreverEstadoFamilias(atual: URLSearchParams, e: EstadoFamilias): URLSearchParams {
  const p = new URLSearchParams(atual);
  PARAMS_DE_ESTADO_FAMILIAS.forEach((k) => { if (k !== PARAM_VIEW_FAMILIAS) p.delete(k); });
  escreverFacetas(p, e, [FACETA]);
  return p;
}

export interface RecorteFamilias {
  familias: FamiliaPainel[];
  /** Contagem por faixa com a busca aplicada (nunca a própria faceta). */
  contagens: Map<string, number>;
}

export function recorteFamilias(familias: readonly FamiliaPainel[], e: EstadoFamilias, busca: string, liberado: boolean): RecorteFamilias {
  const contagens = new Map<string, number>();
  const lista: FamiliaPainel[] = [];
  for (const f of buscarFamiliasAds(familias, busca)) {
    const faixa = faixaDe(f, liberado);
    contagens.set(faixa, (contagens.get(faixa) ?? 0) + 1);
    if (casaFaceta(e.faixa, (v) => v === faixa)) lista.push(f);
  }
  return { familias: lista, contagens };
}

/** "Ver famílias acima do equilíbrio": uma escrita — Desempenho, Faixa só acima ("é"), sem busca (a contagem do
 *  atalho é do período inteiro). View, período e campanhas ficam. */
export function urlVerAcima(atual: URLSearchParams): URLSearchParams {
  const p = escreverEstadoFamilias(atual, { faixa: { valores: ['acima'] } });
  p.delete(PARAM_BUSCA_FAMILIAS);
  p.set('aba', 'desempenho');
  return p;
}

/** "Ver desempenho" (de Campanhas): a família focada precisa aparecer — limpa faixa e busca do ranking. */
export function urlVerDesempenho(atual: URLSearchParams): URLSearchParams {
  const p = escreverEstadoFamilias(atual, { faixa: null });
  p.delete(PARAM_BUSCA_FAMILIAS);
  p.set('aba', 'desempenho');
  return p;
}

// Colunas (Família fixa no início, Detalhes no fim). `peso` = largura atual da tabela (soma 66%).
export type ColunaFamilias = 'investimento' | 'acos_direto' | 'equilibrio' | 'resultado';
export interface DefColunaFamilias extends DefColuna<ColunaFamilias> { peso: number }
export const REGISTRO_FAMILIAS = criarRegistroColunas<ColunaFamilias, DefColunaFamilias>([
  { id: 'investimento', rotulo: 'Investimento', peso: 13 },
  { id: 'acos_direto', rotulo: 'ACOS direto', peso: 17 },
  { id: 'equilibrio', rotulo: 'Equilíbrio observado', peso: 15 },
  { id: 'resultado', rotulo: 'Resultado após Ads', peso: 21 },
], []);
export const CHAVE_EXIBICAO_FAMILIAS = 'ads-familias.exibicao';

/** Largura (%) de cada métrica visível: os 66% das métricas divididos pelos pesos das visíveis. */
export function largurasFamilias(colunas: readonly ColunaFamilias[]): Record<string, string> {
  const total = colunas.reduce((s, c) => s + REGISTRO_FAMILIAS.def(c).peso, 0);
  return Object.fromEntries(colunas.map((c) => [c, `${((REGISTRO_FAMILIAS.def(c).peso / total) * 66).toFixed(2)}%`]));
}

// Views (telas_views, tela 'ads-familias').
export const TELA_FAMILIAS = 'ads-familias';
const qDoEstado = (e: EstadoFamilias) => escreverEstadoFamilias(new URLSearchParams(), e).toString();

export function configDoEstadoFamilias(e: EstadoFamilias, exibicao: Exibicao<ColunaFamilias>): ConfigView<ColunaFamilias> {
  return { v: 1, q: qDoEstado(e), exibicao: REGISTRO_FAMILIAS.normalizar(exibicao) };
}

export function normalizarConfigFamilias(raw: unknown): ConfigView<ColunaFamilias> {
  const r = (raw ?? {}) as Partial<ConfigView>;
  const q = typeof r.q === 'string' ? qDoEstado(lerEstadoFamilias(new URLSearchParams(r.q))) : '';
  return { v: 1, q, exibicao: REGISTRO_FAMILIAS.normalizar(r.exibicao) };
}

export const CONFIG_PADRAO_FAMILIAS: ConfigView<ColunaFamilias> = { v: 1, q: '', exibicao: REGISTRO_FAMILIAS.padrao };

export function chaveConfigFamilias(c: ConfigView<ColunaFamilias>): string {
  const f = lerEstadoFamilias(new URLSearchParams(c.q)).faixa;
  const q = qDoEstado({ faixa: f && { ...f, valores: [...f.valores].sort() } });
  const exib = REGISTRO_FAMILIAS.normalizar(c.exibicao);
  return JSON.stringify([q, { ...exib, ocultas: [...exib.ocultas].sort() }]);
}
