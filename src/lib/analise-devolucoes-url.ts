// ADR-0232 / ADR-0219: estado da aba Devoluções na URL, com prefixo `d` (mesma rota de Vendas e Vendas SKU).
import { criarRegistroColunas, type DefColuna, type Exibicao } from '@/lib/colunas';
import { casaFaceta, escreverFacetas, lerFaceta, type DefFacetaUrl, type FiltroValores } from '@/lib/faceta';
import { normalizarParaBusca } from '@/lib/texto';
import type { ConfigView } from '@/lib/views';
import { GRUPOS, SITUACOES, type LinhaAnalise } from '@/lib/analise-devolucoes';

export type ColunaDev = 'grupo' | 'motivo' | 'valor' | 'retorno' | 'dias' | 'custo' | 'reputacao';
export const REGISTRO_DEV = criarRegistroColunas<ColunaDev, DefColuna<ColunaDev>>([
  { id: 'grupo', rotulo: 'Grupo' },
  { id: 'motivo', rotulo: 'Motivo' },
  { id: 'valor', rotulo: 'Estornado' },
  { id: 'retorno', rotulo: 'Retorno do produto' },
  { id: 'custo', rotulo: 'Custo não recuperado' },
  { id: 'dias', rotulo: 'Dias até chegar' },
  { id: 'reputacao', rotulo: 'Reputação' },
], ['dias', 'reputacao']);
export const CHAVE_EXIBICAO_DEV = 'faturamento-devolucoes.exibicao';
export const TELA_DEV = 'faturamento-devolucoes';
export const PARAM_VIEW_DEV = 'dview';
export const PARAM_BUSCA_DEV = 'dq';

export type FacetaDev = 'grupo' | 'motivo' | 'retorno' | 'reputacao';
export interface EstadoDev { filtros: Partial<Record<FacetaDev, FiltroValores | null>> }
export const REPUTACOES = ['afeta', 'nao_afeta', 'nao_informado'] as const;

export const FACETAS_DEV: readonly DefFacetaUrl<FacetaDev>[] = [
  { faceta: 'grupo', param: 'dgrupo', validos: GRUPOS, paramNao: 'dnao' },
  { faceta: 'motivo', param: 'dmotivo', paramNao: 'dnao' },
  { faceta: 'retorno', param: 'dretorno', validos: SITUACOES, paramNao: 'dnao' },
  { faceta: 'reputacao', param: 'dreputacao', validos: REPUTACOES, paramNao: 'dnao' },
];
export const PARAMS_DE_ESTADO_DEV = ['dgrupo', 'dmotivo', 'dretorno', 'dreputacao', 'dnao', PARAM_VIEW_DEV] as const;

export const lerEstadoDev = (sp: URLSearchParams): EstadoDev =>
  ({ filtros: Object.fromEntries(FACETAS_DEV.map((d) => [d.faceta, lerFaceta(sp, d)])) });

/** Troca só os filtros da aba; view, busca, período, `aba` e parâmetros das outras abas ficam. */
export function escreverEstadoDev(atual: URLSearchParams, e: EstadoDev): URLSearchParams {
  const p = new URLSearchParams(atual);
  PARAMS_DE_ESTADO_DEV.forEach((k) => { if (k !== PARAM_VIEW_DEV) p.delete(k); });
  escreverFacetas(p, e.filtros, FACETAS_DEV);
  return p;
}

export const reputacaoDe = (l: LinhaAnalise): (typeof REPUTACOES)[number] =>
  l.afetaReputacao == null ? 'nao_informado' : l.afetaReputacao ? 'afeta' : 'nao_afeta';
const valorDaFaceta = (l: LinhaAnalise, f: FacetaDev): string =>
  f === 'grupo' ? l.grupo : f === 'motivo' ? l.motivo : f === 'retorno' ? l.situacao : reputacaoDe(l);

/** Predicado único de cartões, gráficos, tabela e contagens. `q` já normalizado; `exceto` = faceta ignorada. */
export function casaLinhaDev(l: LinhaAnalise, e: EstadoDev, q: string, exceto?: FacetaDev): boolean {
  if (q) {
    const texto = `${l.codigo ?? ''} ${l.titulo ?? ''} ${l.cor ?? ''} ${l.orderId ?? ''} ${l.packId ?? ''} ${l.claimId}`;
    if (!normalizarParaBusca(texto).includes(q)) return false;
  }
  return FACETAS_DEV.every(({ faceta }) => faceta === exceto
    || casaFaceta(e.filtros[faceta], (v) => valorDaFaceta(l, faceta) === v));
}

export function contagensDev(ls: LinhaAnalise[], e: EstadoDev, q: string): Record<FacetaDev, Map<string, number>> {
  const out: Record<FacetaDev, Map<string, number>> = { grupo: new Map(), motivo: new Map(), retorno: new Map(), reputacao: new Map() };
  for (const { faceta } of FACETAS_DEV) {
    for (const l of ls) {
      if (!casaLinhaDev(l, e, q, faceta)) continue;
      const v = valorDaFaceta(l, faceta);
      out[faceta].set(v, (out[faceta].get(v) ?? 0) + 1);
    }
  }
  return out;
}

const qDoEstado = (e: EstadoDev) => escreverEstadoDev(new URLSearchParams(), e).toString();
export const configDoEstadoDev = (e: EstadoDev, exibicao: Exibicao<ColunaDev>): ConfigView<ColunaDev> =>
  ({ v: 1, q: qDoEstado(e), exibicao: REGISTRO_DEV.normalizar(exibicao) });

/** Leitura tolerante: JSON estranho vira a Padrão; valor inválido some na leitura. */
export function normalizarConfigDev(raw: unknown): ConfigView<ColunaDev> {
  const r = (raw ?? {}) as Partial<ConfigView>;
  const q = typeof r.q === 'string' ? qDoEstado(lerEstadoDev(new URLSearchParams(r.q))) : '';
  return { v: 1, q, exibicao: REGISTRO_DEV.normalizar(r.exibicao) };
}
export const CONFIG_PADRAO_DEV: ConfigView<ColunaDev> = { v: 1, q: '', exibicao: REGISTRO_DEV.padrao };

export function chaveConfigDev(c: ConfigView<ColunaDev>): string {
  const params = [...escreverEstadoDev(new URLSearchParams(), lerEstadoDev(new URLSearchParams(c.q))).entries()]
    .sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y));
  return JSON.stringify([params, REGISTRO_DEV.normalizar(c.exibicao)]);
}
