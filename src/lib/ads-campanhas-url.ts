// ADR-0219 F8: tabela de campanhas do Ads — estado na URL com prefixo `c`, recorte e views (tela 'ads-campanhas').
// Sem Exibição livre: a Visão Resultado/Eficiência é o controle de colunas e vai na view (`cvisao`).
// Plano: docs/superpowers/plans/2026-12-06-telas-views-f8-ads.md.
import { casaFaceta, escreverFacetas, lerFaceta, type DefFacetaUrl, type FiltroValores } from '@/lib/faceta';
import type { ConfigView } from '@/lib/views';

export type VisaoCampanhas = 'resultado' | 'eficiencia';
export interface EstadoCampanhas { status: FiltroValores | null; visao: VisaoCampanhas }
interface CampanhaFiltravel { id: number; nome: string; statusAtual: string }

const FACETA: DefFacetaUrl<'status'> = { faceta: 'status', param: 'cstatus', paramNao: 'cnao' };
/** Status vem do ML (domínio aberto): só aceita identificador curto, nunca texto livre da URL como rótulo. */
const STATUS_VALIDO = /^[a-z_]{1,30}$/;
export const PARAM_BUSCA_CAMPANHAS = 'cq';
export const PARAM_VIEW_CAMPANHAS = 'cview';
export const PARAMS_DE_ESTADO_CAMPANHAS = ['cstatus', 'cnao', 'cvisao', PARAM_VIEW_CAMPANHAS] as const;

export function lerEstadoCampanhas(sp: URLSearchParams): EstadoCampanhas {
  const limpo = new URLSearchParams(sp);
  limpo.delete('cstatus');
  sp.getAll('cstatus').filter((v) => STATUS_VALIDO.test(v)).forEach((v) => limpo.append('cstatus', v));
  return { status: lerFaceta(limpo, FACETA), visao: sp.get('cvisao') === 'eficiencia' ? 'eficiencia' : 'resultado' };
}

export function escreverEstadoCampanhas(atual: URLSearchParams, e: EstadoCampanhas): URLSearchParams {
  const p = new URLSearchParams(atual);
  PARAMS_DE_ESTADO_CAMPANHAS.forEach((k) => { if (k !== PARAM_VIEW_CAMPANHAS) p.delete(k); });
  escreverFacetas(p, e, [FACETA]);
  if (e.visao === 'eficiencia') p.set('cvisao', 'eficiencia');
  return p;
}

const casaBusca = (c: CampanhaFiltravel, termo: string) =>
  !termo || c.nome.toLocaleLowerCase('pt-BR').includes(termo) || String(c.id).includes(termo);

export function recorteCampanhas<C extends CampanhaFiltravel>(campanhas: readonly C[], e: EstadoCampanhas, busca: string) {
  const termo = busca.trim().toLocaleLowerCase('pt-BR');
  const contagens = new Map<string, number>();
  const linhas: C[] = [];
  for (const c of campanhas) {
    if (!casaBusca(c, termo)) continue;
    contagens.set(c.statusAtual, (contagens.get(c.statusAtual) ?? 0) + 1);
    if (casaFaceta(e.status, (v) => v === c.statusAtual)) linhas.push(c);
  }
  return { linhas, contagens };
}

/** Status presentes ∪ os da URL (um status que sumiu do período continua removível). */
export function opcoesStatus(campanhas: readonly CampanhaFiltravel[], e: EstadoCampanhas): string[] {
  // Mesmo formato da leitura: status fora dele seria descartado ao reler a URL (clicar não filtraria nada).
  return [...new Set([...campanhas.map((c) => c.statusAtual), ...(e.status?.valores ?? [])])].filter((v) => STATUS_VALIDO.test(v));
}

// Views (telas_views, tela 'ads-campanhas'). Sem colunas configuráveis: exibição vazia.
export const TELA_CAMPANHAS = 'ads-campanhas';
const SEM_EXIBICAO = { ordem: [] as never[], ocultas: [] as never[] };
const qDoEstado = (e: EstadoCampanhas) => escreverEstadoCampanhas(new URLSearchParams(), e).toString();

export const configDoEstadoCampanhas = (e: EstadoCampanhas): ConfigView<never> => ({ v: 1, q: qDoEstado(e), exibicao: SEM_EXIBICAO });

export function normalizarConfigCampanhas(raw: unknown): ConfigView<never> {
  const r = (raw ?? {}) as Partial<ConfigView>;
  return { v: 1, q: typeof r.q === 'string' ? qDoEstado(lerEstadoCampanhas(new URLSearchParams(r.q))) : '', exibicao: SEM_EXIBICAO };
}

export const CONFIG_PADRAO_CAMPANHAS: ConfigView<never> = { v: 1, q: '', exibicao: SEM_EXIBICAO };

export function chaveConfigCampanhas(c: ConfigView<never>): string {
  const e = lerEstadoCampanhas(new URLSearchParams(c.q));
  return qDoEstado({ ...e, status: e.status && { ...e.status, valores: [...e.status.valores].sort() } });
}
