// ADR-0219 F3: estado do Financeiro › Detalhe do líquido na URL. Faceta Liberação (`lib` + `nao=lib`), busca `q` e
// view `view`; o período (`periodo`/`dias`/`de`/`ate`) fica fora da view. Plano:
// docs/superpowers/plans/2026-12-06-telas-views-f3-financeiro-detalhe.md.
import { casaFaceta, escreverFacetas, filtroAtivo, lerFaceta, type DefFacetaUrl, type FiltroValores } from '@/lib/faceta';
import { pedidoCasaBusca, pedidoTemDevolucaoReal, type Pedido } from '@/lib/pedidos-faturamento';
import { statusLiberacao } from '@/lib/status-liberacao';
import { parseCanalAtivo, type CanalAtivo } from '@/lib/canal-ativo';
import { LISTA_CANAIS } from '@/lib/canais';
import type { Exibicao } from '@/lib/colunas';
import { periodoFromParams } from '@/lib/metricas';
import type { ConfigView } from '@/lib/views';
import { REGISTRO_FIN, type ColunaFin } from '@/lib/financeiro-detalhe-colunas';

export type StatusFin = 'aliberar' | 'liberado' | 'sacado' | 'sem_data' | 'cancelado' | 'devolvido';
export const STATUS_FIN: readonly StatusFin[] = ['aliberar', 'liberado', 'sacado', 'sem_data', 'cancelado', 'devolvido'];
export const ROTULO_STATUS_FIN: Record<StatusFin, string> = {
  aliberar: 'A liberar', liberado: 'Liberado', sacado: 'Sacado', sem_data: 'Sem data', cancelado: 'Cancelado',
  devolvido: 'Devolvido',
};

export type FacetaFin = 'lib';
export interface EstadoFin { filtros: Partial<Record<FacetaFin, FiltroValores<StatusFin> | null>> }

export const PARAM_VIEW_FIN = 'view';
const FACETAS: readonly DefFacetaUrl<FacetaFin>[] = [{ faceta: 'lib', param: 'lib', validos: STATUS_FIN }];
/** O que uma view controla (inclui o id da view). */
export const PARAMS_DE_ESTADO_FIN = ['lib', 'nao', PARAM_VIEW_FIN] as const;

export function lerEstadoFin(sp: URLSearchParams): EstadoFin {
  return { filtros: { lib: lerFaceta<StatusFin>(sp, FACETAS[0]) } };
}

/** Troca só os filtros em `atual`; view, busca e período ficam. */
export function escreverEstadoFin(atual: URLSearchParams, e: EstadoFin): URLSearchParams {
  const p = new URLSearchParams(atual);
  PARAMS_DE_ESTADO_FIN.forEach((k) => { if (k !== PARAM_VIEW_FIN) p.delete(k); });
  escreverFacetas(p, e.filtros, FACETAS);
  return p;
}

/** Régua de liberação para o faturável; cancelado/devolvido para o resto (ADR-0038: sem recebimento). */
export function statusDoPedido(p: Pedido, agoraMs: number, orderIdsDevolucao?: Set<number>): StatusFin {
  if (!p.faturavel) return pedidoTemDevolucaoReal(p, orderIdsDevolucao) ? 'devolvido' : 'cancelado';
  const s = statusLiberacao({
    money_release_date: p.money_release_date, sacado_em: p.sacado_em, temMembrosSemDataLiberacao: p.temMembrosSemDataLiberacao,
  }, agoraMs);
  return s === 'sem_direito' ? 'cancelado' : s;
}

export interface RecorteFin {
  /** Pedidos da tabela, totais, seleção e relatório. */
  pedidos: Pedido[];
  /** Status → pedidos do recorte da busca (a única outra condição). */
  contagens: Map<string, number>;
}

/** Tela de RECEBIMENTO: faceta inativa ou "não é" ficam nos faturáveis; cancelado/devolvido só entram por "é". */
export function recorteFinanceiro(
  pedidos: Pedido[], e: EstadoFin, busca: string, agoraMs: number, orderIdsDevolucao?: Set<number>,
): RecorteFin {
  const f = e.filtros.lib;
  const comBusca = pedidos.filter((p) => pedidoCasaBusca(p, busca));
  const contagens = new Map<string, number>();
  const saida: Pedido[] = [];
  for (const p of comBusca) {
    const s = statusDoPedido(p, agoraMs, orderIdsDevolucao);
    contagens.set(s, (contagens.get(s) ?? 0) + 1);
    const passa = filtroAtivo(f) && !f.negar ? f.valores.includes(s) : p.faturavel && casaFaceta(f, (x) => x === s);
    if (passa) saida.push(p);
  }
  return { pedidos: saida, contagens };
}

/** Chave do filtro que a confirmação de saque amarra: `lib` (conjunto), `nao` e `q` (o período entra em `chaveConfirmacaoFin`). */
export function chaveFiltroFin(sp: URLSearchParams): string {
  const f = lerEstadoFin(sp).filtros.lib;
  return JSON.stringify([f ? [...f.valores].sort() : [], !!f?.negar, sp.get('q') ?? '']);
}

/** Período normalizado (sem parâmetro = o padrão de `periodoFromParams`): só ele decide a janela da tela. */
export function chavePeriodoFin(sp: URLSearchParams): string {
  return JSON.stringify(periodoFromParams((k) => sp.get(k)));
}

/** Fila de recebimento sem período (ADR-0230): `?escopo=pendentes`. */
export function escopoPendentes(sp: URLSearchParams): boolean {
  return sp.get('escopo') === 'pendentes';
}

/** Canal da fila; valor que não é canal conhecido vira 'todos'. */
export function canalPendentes(sp: URLSearchParams): CanalAtivo {
  return parseCanalAtivo(sp.get('canal'), LISTA_CANAIS.map((c) => c.id));
}

/** De onde vêm as linhas: o período ou a fila pendente do canal. Trocar de origem descarta a seleção. */
export function chaveOrigemFin(sp: URLSearchParams): string {
  return escopoPendentes(sp) ? `pendentes:${canalPendentes(sp)}` : chavePeriodoFin(sp);
}

/** Identidade que a confirmação de saque amarra: origem, filtro e view (duas views com o mesmo filtro diferem). */
export function chaveConfirmacaoFin(sp: URLSearchParams): string {
  return JSON.stringify([chaveOrigemFin(sp), chaveFiltroFin(sp), sp.get(PARAM_VIEW_FIN) ?? '']);
}

// Views (telas_views, tela 'financeiro-detalhe'): q = filtros no formato da URL (sem view), exibição normalizada.
export const TELA_FIN = 'financeiro-detalhe';
const qDoEstado = (e: EstadoFin) => escreverEstadoFin(new URLSearchParams(), e).toString();

export function configDoEstadoFin(e: EstadoFin, exibicao: Exibicao<ColunaFin>): ConfigView<ColunaFin> {
  return { v: 1, q: qDoEstado(e), exibicao: REGISTRO_FIN.normalizar(exibicao) };
}

/** Leitura tolerante: JSON estranho vira a Padrão; valor inválido some. */
export function normalizarConfigFin(raw: unknown): ConfigView<ColunaFin> {
  const r = (raw ?? {}) as Partial<ConfigView>;
  const q = typeof r.q === 'string' ? qDoEstado(lerEstadoFin(new URLSearchParams(r.q))) : '';
  return { v: 1, q, exibicao: REGISTRO_FIN.normalizar(r.exibicao) };
}

export const CONFIG_PADRAO_FIN: ConfigView<ColunaFin> = { v: 1, q: '', exibicao: REGISTRO_FIN.padrao };

/** Chave do "modificada": valores como conjunto, exibição normalizada. */
export function chaveConfigFin(c: ConfigView<ColunaFin>): string {
  const f = lerEstadoFin(new URLSearchParams(c.q)).filtros.lib;
  return JSON.stringify([f ? [...f.valores].sort() : [], !!f?.negar, REGISTRO_FIN.normalizar(c.exibicao)]);
}
