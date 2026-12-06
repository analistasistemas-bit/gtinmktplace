// ADR-0218 F3: views salvas da tela Publicados. A config guarda o estado da tela no MESMO formato da URL
// (query string), então a leitura de uma view antiga passa pela validação de paramsParaEstado: filtro ou
// valor desconhecido some sozinho, sem migração de JSON.
import { filtroKitEfetivo } from '@/lib/publicados';
import { estadoParaParams, paramsParaEstado, PARAMS_DE_ESTADO, TAMANHO_PADRAO, type EstadoPublicados } from '@/lib/publicados-url';
import { EXIBICAO_PADRAO, normalizarExibicao, type ColunaId, type Exibicao } from '@/lib/publicados-colunas';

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

/** Chave canônica para "• modificada": valores como conjunto, kit já efetivo e só as colunas que a org
 *  consegue mostrar (Fiscal sem o módulo não conta) — duas configs com a mesma tela dão a mesma chave. */
export function chaveConfig(c: ConfigView, temKitVariacao: boolean, disponivel: (id: ColunaId) => boolean): string {
  const e = paramsParaEstado(new URLSearchParams(c.q));
  const filtro = { ...e.filtro, kit: filtroKitEfetivo(e.filtro.kit, temKitVariacao) };
  for (const k of ['fornecedor', 'status', 'tipo', 'kit', 'atacado'] as const) {
    const f = filtro[k];
    if (f) filtro[k] = { ...f, valores: [...f.valores].sort() } as never;
  }
  const params = estadoParaParams({ ...e, filtro, tamanho: e.tamanho || TAMANHO_PADRAO });
  const ordenados = [...params.entries()].sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y));
  // Ordem e visibilidade de todas as colunas que a org tem (mover uma oculta também é mudança).
  const ex = normalizarExibicao(c.exibicao);
  return JSON.stringify([ordenados, ex.ordem.filter(disponivel), ex.ocultas.filter(disponivel).sort()]);
}

/** "Nome (cópia)", "Nome (cópia 2)"… sem colidir com os nomes existentes (comparação sem caixa). */
export function nomeDeCopia(nome: string, existentes: string[]): string {
  const usados = new Set(existentes.map((n) => n.trim().toLowerCase()));
  for (let i = 1; ; i++) {
    // Corta o nome, não o sufixo: com o nome no limite (60), cortar o fim repetia o mesmo candidato para sempre.
    const sufixo = ` (cópia${i > 1 ? ` ${i}` : ''})`;
    // Por ponto de código (como char_length no banco): slice por unidade UTF-16 partiria um emoji.
    const candidato = `${Array.from(nome).slice(0, LIMITE_NOME - Array.from(sufixo).length).join('').trimEnd()}${sufixo}`;
    if (!usados.has(candidato.toLowerCase())) return candidato;
  }
}

/** Mesmo limite do CHECK da tabela (publicados_views.nome). */
export const LIMITE_NOME = 60;

/** Tela sem nenhum estado de view (filtro, atalho, ordenação, tamanho)? Busca, aba e deep links não contam. */
export function semEstadoDeView(sp: URLSearchParams): boolean {
  return PARAMS_DE_ESTADO.every((k) => !sp.has(k));
}

/** Aplica a view na URL trocando só os parâmetros de estado: busca (`q`), `aba` e deep links ficam. */
export function paramsComView(atual: URLSearchParams, cfg: ConfigView, id: string | null): URLSearchParams {
  const out = new URLSearchParams(atual);
  PARAMS_DE_ESTADO.forEach((k) => out.delete(k));
  new URLSearchParams(cfg.q).forEach((v, k) => { if (k !== 'q') out.append(k, v); });
  if (id) out.set('view', id);
  return out;
}
