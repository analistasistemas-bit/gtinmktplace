// ADR-0218 F3: views salvas da tela Publicados. A config guarda o estado da tela no MESMO formato da URL
// (query string), então a leitura de uma view antiga passa pela validação de paramsParaEstado: filtro ou
// valor desconhecido some sozinho, sem migração de JSON.
import { filtroKitEfetivo } from '@/lib/publicados';
import { estadoParaParams, paramsParaEstado, TAMANHO_PADRAO, type EstadoPublicados } from '@/lib/publicados-url';
import { EXIBICAO_PADRAO, normalizarExibicao, type Exibicao } from '@/lib/publicados-colunas';

export interface ConfigView {
  v: 1;
  /** Estado da tela como query string, sem busca, página nem view. */
  q: string;
  exibicao: Exibicao;
}

export interface ViewSalva {
  id: string;
  nome: string;
  config: ConfigView;
  favorita: boolean;
}

/** Estado da tela que a view guarda: tudo menos busca, página e a própria view. */
function semEfemero(e: EstadoPublicados): EstadoPublicados {
  return { filtro: { ...e.filtro, busca: undefined }, ord: e.ord, pagina: 1, tamanho: e.tamanho };
}

export function configDoEstado(e: EstadoPublicados, exibicao: Exibicao): ConfigView {
  return { v: 1, q: estadoParaParams(semEfemero(e)).toString(), exibicao: normalizarExibicao(exibicao) };
}

/** Leitura tolerante: JSON estranho vira a view padrão; filtro inválido some na validação da URL. */
export function normalizarConfig(raw: unknown): ConfigView {
  const r = (raw ?? {}) as Partial<ConfigView>;
  const q = typeof r.q === 'string' ? estadoParaParams(semEfemero(paramsParaEstado(new URLSearchParams(r.q)))).toString() : '';
  return { v: 1, q, exibicao: normalizarExibicao(r.exibicao) };
}

export const CONFIG_PADRAO: ConfigView = { v: 1, q: '', exibicao: EXIBICAO_PADRAO };

/** Chave canônica para "• modificada": valores como conjunto, kit já efetivo para a org, exibição normalizada. */
export function chaveConfig(c: ConfigView, temKitVariacao: boolean): string {
  const e = paramsParaEstado(new URLSearchParams(c.q));
  const filtro = { ...e.filtro, kit: filtroKitEfetivo(e.filtro.kit, temKitVariacao) };
  for (const k of ['fornecedor', 'status', 'tipo', 'kit', 'atacado'] as const) {
    const f = filtro[k];
    if (f) filtro[k] = { ...f, valores: [...f.valores].sort() } as never;
  }
  const params = estadoParaParams({ ...e, filtro, tamanho: e.tamanho || TAMANHO_PADRAO });
  const ordenados = [...params.entries()].sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y));
  const ex = normalizarExibicao(c.exibicao);
  return JSON.stringify([ordenados, ex.ordem, [...ex.ocultas].sort()]);
}

/** "Nome (cópia)", "Nome (cópia 2)"… sem colidir com os nomes existentes (comparação sem caixa). */
export function nomeDeCopia(nome: string, existentes: string[]): string {
  const usados = new Set(existentes.map((n) => n.trim().toLowerCase()));
  for (let i = 1; ; i++) {
    const candidato = `${nome} (cópia${i > 1 ? ` ${i}` : ''})`.slice(0, 60);
    if (!usados.has(candidato.toLowerCase())) return candidato;
  }
}
