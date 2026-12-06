// ADR-0218/0219: views salvas de qualquer tela (tabela telas_views). A config guarda o estado da tela no
// formato da URL dela (query string) + a Exibição de colunas; cada tela normaliza a própria config.
import type { Exibicao } from '@/lib/colunas';

export interface ConfigView<Id extends string = string> {
  v: 1;
  /** Estado da tela como query string, sem busca, página nem view. */
  q: string;
  exibicao: Exibicao<Id>;
}

export interface ViewSalva<Id extends string = string> {
  id: string;
  nome: string;
  config: ConfigView<Id>;
  favorita: boolean;
}

/** Mesmo limite do CHECK da tabela (telas_views.nome). */
export const LIMITE_NOME = 60;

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

/** Tela sem nenhum estado de view? Busca, aba e deep links (fora de `paramsDeEstado`) não contam. */
export function semEstadoDeView(sp: URLSearchParams, paramsDeEstado: readonly string[]): boolean {
  return paramsDeEstado.every((k) => !sp.has(k));
}

/** Aplica a view na URL trocando só os parâmetros de estado: busca, aba e deep links ficam.
 *  Lista de permitidos: a config é JSON gravável pelo usuário, então só chaves de `paramsDeEstado` (menos
 *  `view`, que vem do `id`) saem dela para a URL. */
export function paramsComView(
  atual: URLSearchParams, cfg: ConfigView, id: string | null, paramsDeEstado: readonly string[], paramView = 'view',
): URLSearchParams {
  const out = new URLSearchParams(atual);
  paramsDeEstado.forEach((k) => out.delete(k));
  out.delete(paramView);
  new URLSearchParams(cfg.q).forEach((v, k) => { if (k !== paramView && paramsDeEstado.includes(k)) out.append(k, v); });
  if (id) out.set(paramView, id);
  return out;
}
