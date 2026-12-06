// ADR-0219 F5: estado da aba Faturamento › Vendas na URL. Mesma rota da Vendas SKU, por isso tudo com prefixo `v`
// (`vorigem`, `venvio`, `vnao`, `vq`, `vview`). Busca, período e ordenação ficam fora da view.
// Plano: docs/superpowers/plans/2026-12-06-telas-views-f5-faturamento-vendas.md.
import { casaFaceta, escreverFacetas, lerFaceta, type DefFacetaUrl, type FiltroValores } from '@/lib/faceta';
import { chaveStatusEnvio } from '@/lib/ml-status';
import { pedidoCasaBusca, type Pedido } from '@/lib/pedidos-faturamento';
import type { Venda } from '@/lib/faturamento';
import type { Exibicao } from '@/lib/colunas';
import type { ConfigView } from '@/lib/views';
import { REGISTRO_VENDAS, type ColunaVendas } from '@/lib/vendas-colunas';

export type FacetaVendas = 'origem' | 'envio';
export type OrigemFaceta = 'publiai' | 'fora';
export interface EstadoVendas { filtros: Partial<Record<FacetaVendas, FiltroValores | null>> }

export const ORIGENS_VENDA: readonly OrigemFaceta[] = ['publiai', 'fora'];
export const PARAM_VIEW_VENDAS = 'vview';
export const PARAM_BUSCA_VENDAS = 'vq';
const FACETAS: readonly DefFacetaUrl<FacetaVendas>[] = [
  { faceta: 'origem', param: 'vorigem', validos: ORIGENS_VENDA, paramNao: 'vnao' },
  { faceta: 'envio', param: 'venvio', paramNao: 'vnao' },
];
/** Só chave canônica de `chaveStatusEnvio` (snake_case, ponto fixo): rótulo (`Entregue`) e status cru que tem chave
 *  própria (`pending` → `preparando`) saem, senão viravam uma 2ª opção com o mesmo rótulo e contagem 0. */
const ehChaveEnvio = (v: string) => /^[a-z_]+$/.test(v) && chaveStatusEnvio(v) === v;
/** O que uma view da aba controla (inclui o id da view). */
export const PARAMS_DE_ESTADO_VENDAS = ['vorigem', 'venvio', 'vnao', PARAM_VIEW_VENDAS] as const;

export function lerEstadoVendas(sp: URLSearchParams): EstadoVendas {
  const filtros: EstadoVendas['filtros'] = Object.fromEntries(FACETAS.map((d) => [d.faceta, lerFaceta(sp, d)]));
  const envio = filtros.envio;
  if (envio) {
    const valores = envio.valores.filter(ehChaveEnvio);
    filtros.envio = valores.length ? { ...envio, valores } : null;
  }
  return { filtros };
}

/** Troca só os filtros da aba em `atual`; view, buscas, período, `aba` e parâmetros da SKU ficam. */
export function escreverEstadoVendas(atual: URLSearchParams, e: EstadoVendas): URLSearchParams {
  const p = new URLSearchParams(atual);
  PARAMS_DE_ESTADO_VENDAS.forEach((k) => { if (k !== PARAM_VIEW_VENDAS) p.delete(k); });
  escreverFacetas(p, e.filtros, FACETAS);
  return p;
}

/** Chave estável do status de envio do pedido (rótulo via `rotuloChaveEnvio`). */
export const envioDoPedido = (p: Pedido) => chaveStatusEnvio(p.shipping_status, p.shipping_substatus);
const origemDaVenda = (v: Venda): OrigemFaceta => (v.is_publiai ? 'publiai' : 'fora');

/** Os três agrupamentos possíveis (sem filtro, só PubliAI, só Fora): memoizar por dados e resolvers; busca e facetas
 *  os reutilizam sem reagrupar. A Origem filtra por order ANTES do agrupamento (pack misto mostra só as orders da
 *  origem, como o filtro do servidor de antes). */
export interface AgrupamentosVendas { todos: Pedido[]; publiai: Pedido[]; fora: Pedido[] }
export function agruparPorOrigem(vendas: Venda[], agrupar: (vs: Venda[]) => Pedido[]): AgrupamentosVendas {
  return {
    todos: agrupar(vendas),
    publiai: agrupar(vendas.filter((v) => origemDaVenda(v) === 'publiai')),
    fora: agrupar(vendas.filter((v) => origemDaVenda(v) === 'fora')),
  };
}

/** Domínio fechado de duas origens: todo filtro cai num dos agrupamentos (ou em nenhum). */
function pedidosDaOrigem(ag: AgrupamentosVendas, f: FiltroValores | null | undefined): Pedido[] {
  const passa = ORIGENS_VENDA.filter((o) => casaFaceta(f, (x) => x === o));
  return passa.length === 2 ? ag.todos : passa.length === 1 ? ag[passa[0]] : [];
}

export interface RecorteVendas {
  /** Pedidos da tabela, KPIs e relatório: origem (por order) + envio + busca. */
  pedidos: Pedido[];
  /** Pedidos do período sem nenhum filtro (o "de M"). */
  total: number;
  /** Por faceta: valor → pedidos que passam por todos os outros filtros (busca inclusa). */
  contagens: Record<FacetaVendas, Map<string, number>>;
  /** Chaves de envio dos agrupamentos geral, só PubliAI e só Fora (status do pack = 1ª order retida) + as da URL. */
  opcoesEnvio: string[];
}

/** Envio e busca filtram o pedido agrupado; a Origem escolhe o agrupamento (`agruparPorOrigem`). */
export function recorteVendas(ag: AgrupamentosVendas, e: EstadoVendas, busca: string): RecorteVendas {
  const casaEnvio = (p: Pedido) => casaFaceta(e.filtros.envio, (x) => envioDoPedido(p) === x);
  const comBusca = pedidosDaOrigem(ag, e.filtros.origem).filter((p) => pedidoCasaBusca(p, busca));

  const envio = new Map<string, number>();
  for (const p of comBusca) envio.set(envioDoPedido(p), (envio.get(envioDoPedido(p)) ?? 0) + 1);
  const origem = new Map<string, number>();
  const chaves = new Set([...ag.todos.map(envioDoPedido), ...(e.filtros.envio?.valores ?? [])]);
  for (const o of ORIGENS_VENDA) {
    ag[o].forEach((p) => chaves.add(envioDoPedido(p)));
    origem.set(o, ag[o].filter((p) => casaEnvio(p) && pedidoCasaBusca(p, busca)).length);
  }
  return { pedidos: comBusca.filter(casaEnvio), total: ag.todos.length, contagens: { origem, envio }, opcoesEnvio: [...chaves] };
}

// Views (telas_views, tela 'faturamento-vendas'): q = filtros no formato da URL (sem view), exibição normalizada.
export const TELA_VENDAS = 'faturamento-vendas';
const qDoEstado = (e: EstadoVendas) => escreverEstadoVendas(new URLSearchParams(), e).toString();

export function configDoEstadoVendas(e: EstadoVendas, exibicao: Exibicao<ColunaVendas>): ConfigView<ColunaVendas> {
  return { v: 1, q: qDoEstado(e), exibicao: REGISTRO_VENDAS.normalizar(exibicao) };
}

/** Leitura tolerante: JSON estranho vira a Padrão; valor inválido some na leitura. */
export function normalizarConfigVendas(raw: unknown): ConfigView<ColunaVendas> {
  const r = (raw ?? {}) as Partial<ConfigView>;
  const q = typeof r.q === 'string' ? qDoEstado(lerEstadoVendas(new URLSearchParams(r.q))) : '';
  return { v: 1, q, exibicao: REGISTRO_VENDAS.normalizar(r.exibicao) };
}

export const CONFIG_PADRAO_VENDAS: ConfigView<ColunaVendas> = { v: 1, q: '', exibicao: REGISTRO_VENDAS.padrao };

/** Chave do "modificada": valores como conjunto, parâmetros ordenados, exibição normalizada. */
export function chaveConfigVendas(c: ConfigView<ColunaVendas>): string {
  const e = lerEstadoVendas(new URLSearchParams(c.q));
  for (const { faceta } of FACETAS) {
    const f = e.filtros[faceta];
    if (f) e.filtros[faceta] = { ...f, valores: [...f.valores].sort() };
  }
  const params = [...escreverEstadoVendas(new URLSearchParams(), e).entries()]
    .sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y));
  return JSON.stringify([params, REGISTRO_VENDAS.normalizar(c.exibicao)]);
}
