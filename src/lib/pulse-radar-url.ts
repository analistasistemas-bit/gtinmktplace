// ADR-0219 F7: estado do Pulse › Radar na URL, abas e views (tela 'pulse-radar').
// Plano: docs/superpowers/plans/2026-12-06-telas-views-f7-pulse-radar.md. `q` e `tab` ficam fora da view.
import { escreverFacetas, lerFaceta, type DefFacetaUrl } from '@/lib/faceta';
import type { Exibicao } from '@/lib/colunas';
import type { ConfigView } from '@/lib/views';
import { FOCOS, SITUACOES, type FiltrosPulse } from '@/lib/pulse-filtros';
import { REGISTRO_RADAR, type ColunaRadar } from '@/lib/pulse-radar-colunas';

export type EstadoRadar = Pick<FiltrosPulse, 'situacao' | 'foco'>;
export type AbaPulse = 'radar' | 'sonar' | 'alertas';

const FACETAS: readonly DefFacetaUrl<keyof EstadoRadar>[] = [
  { faceta: 'situacao', param: 'situacao', validos: SITUACOES },
  { faceta: 'foco', param: 'foco', validos: FOCOS },
];
/** O que uma view controla (inclui `view`); `q` e `tab` ficam. */
export const PARAMS_DE_ESTADO_RADAR = ['situacao', 'foco', 'nao', 'view'] as const;

/** Aba ativa de uma URL (a renderizada ou a viva): única regra da página. Valor desconhecido = Radar. */
export function abaDoPulse(sp: URLSearchParams): AbaPulse {
  const t = sp.get('tab');
  return t === 'sonar' || t === 'alertas' ? t : 'radar';
}

export function lerEstadoRadar(sp: URLSearchParams): EstadoRadar {
  return { situacao: lerFaceta(sp, FACETAS[0]), foco: lerFaceta(sp, FACETAS[1]) } as EstadoRadar;
}

/** Troca só o estado em `atual` (`view`, `q` e `tab` ficam). */
export function escreverEstadoRadar(atual: URLSearchParams, e: EstadoRadar): URLSearchParams {
  const p = new URLSearchParams(atual);
  PARAMS_DE_ESTADO_RADAR.forEach((k) => { if (k !== 'view') p.delete(k); });
  escreverFacetas(p, e, FACETAS);
  return p;
}

/** Atalho "Ver no Radar" dos Alertas: sai da aba e mostra os mais caros, mantendo situação e busca. */
export function irParaRadarMaisCaro(atual: URLSearchParams): URLSearchParams {
  const p = escreverEstadoRadar(atual, { ...lerEstadoRadar(atual), foco: { valores: ['mais_caro'] } });
  p.delete('tab');
  return p;
}

// Views (telas_views, tela 'pulse-radar'): q = estado no formato da URL (sem `view`), exibição normalizada.
export const TELA_RADAR = 'pulse-radar';
const qDoEstado = (e: EstadoRadar) => escreverEstadoRadar(new URLSearchParams(), e).toString();

export function configDoEstadoRadar(e: EstadoRadar, exibicao: Exibicao<ColunaRadar>): ConfigView<ColunaRadar> {
  return { v: 1, q: qDoEstado(e), exibicao: REGISTRO_RADAR.normalizar(exibicao) };
}

/** Leitura tolerante: JSON estranho vira a Padrão; valor inválido e parâmetro fora do estado somem. */
export function normalizarConfigRadar(raw: unknown): ConfigView<ColunaRadar> {
  const r = (raw ?? {}) as Partial<ConfigView>;
  const q = typeof r.q === 'string' ? qDoEstado(lerEstadoRadar(new URLSearchParams(r.q))) : '';
  return { v: 1, q, exibicao: REGISTRO_RADAR.normalizar(r.exibicao) };
}

export const CONFIG_PADRAO_RADAR: ConfigView<ColunaRadar> = { v: 1, q: '', exibicao: REGISTRO_RADAR.padrao };

/** Chave do "modificada": valores como conjunto, parâmetros ordenados, exibição normalizada. */
export function chaveConfigRadar(c: ConfigView<ColunaRadar>): string {
  const e = lerEstadoRadar(new URLSearchParams(c.q));
  const ord = <T extends { valores: string[] } | null>(f: T): T => (f ? { ...f, valores: [...f.valores].sort() } : f);
  const params = [...escreverEstadoRadar(new URLSearchParams(), { situacao: ord(e.situacao), foco: ord(e.foco) }).entries()]
    .sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y));
  // Ocultas são conjunto: ocultar A e B em outra ordem é a mesma tela.
  const exib = REGISTRO_RADAR.normalizar(c.exibicao);
  return JSON.stringify([params, { ...exib, ocultas: [...exib.ocultas].sort() }]);
}
