// ADR-0219 F6: estado da Reposição › Sugestões na URL, recorte e views (tela 'reposicao').
// Plano: docs/superpowers/plans/2026-12-06-telas-views-f6-reposicao.md. `q` e `produto` ficam fora da view.
import { casaFaceta, escreverFacetas, lerFaceta, type DefFacetaUrl, type FiltroValores } from '@/lib/faceta';
import type { Exibicao } from '@/lib/colunas';
import type { ConfigView } from '@/lib/views';
import { coresForaDeLinha, familiaForaDeLinha, type FamiliaVisao } from '@/hooks/useReposicao';
import { REGISTRO_REPOSICAO, type ColunaReposicao } from '@/lib/reposicao-colunas';

export type UrgenciaFaceta = FamiliaVisao['urgencia'];
export type FacetaReposicao = 'urgencia' | 'fornecedor';

export interface EstadoReposicao {
  filtros: Record<FacetaReposicao, FiltroValores | null>;
  /** "Com sugestão de compra" (pedir > 0). */
  comprar: boolean;
  /** Mostrar em dia sem nada a pedir (oculto por padrão = tela "o que pedir hoje"). */
  emdia: boolean;
  /** Mostrar fora de linha (consulta: entra qualquer que seja a urgência). */
  fora: boolean;
}

export const URGENCIAS: readonly UrgenciaFaceta[] = ['ruptura', 'vai_faltar', 'pedir_agora', 'em_dia'];
export const SEM_FORNECEDOR = '__sem__';
const FACETAS: readonly DefFacetaUrl<FacetaReposicao>[] = [
  { faceta: 'urgencia', param: 'urgencia', validos: URGENCIAS },
  { faceta: 'fornecedor', param: 'fornecedor' },
];
/** O que uma view controla (inclui `view`); `q` e `produto` ficam. */
export const PARAMS_DE_ESTADO_REPOSICAO = ['urgencia', 'fornecedor', 'nao', 'comprar', 'emdia', 'fora', 'view'] as const;

/** Lê o estado; legado do Select único: `urgencia=precisa` (o padrão) some, `urgencia=comprar` vira o atalho. */
export function lerEstadoReposicao(sp: URLSearchParams): EstadoReposicao {
  return {
    filtros: { urgencia: lerFaceta(sp, FACETAS[0]), fornecedor: lerFaceta(sp, FACETAS[1]) },
    comprar: sp.get('comprar') === '1' || sp.getAll('urgencia').includes('comprar'),
    emdia: sp.get('emdia') === '1',
    fora: sp.get('fora') === '1',
  };
}

/** Troca só os parâmetros de estado em `atual` (`view`, `q` e `produto` ficam). Padrões são omitidos. */
export function escreverEstadoReposicao(atual: URLSearchParams, e: EstadoReposicao): URLSearchParams {
  const p = new URLSearchParams(atual);
  PARAMS_DE_ESTADO_REPOSICAO.forEach((k) => { if (k !== 'view') p.delete(k); });
  escreverFacetas(p, e.filtros, FACETAS);
  if (e.comprar) p.set('comprar', '1');
  if (e.emdia) p.set('emdia', '1');
  if (e.fora) p.set('fora', '1');
  return p;
}

export const fornecedorDe = (f: FamiliaVisao) => f.fornecedor.nome.trim() || SEM_FORNECEDOR;
const casaUrgencia = (f: FamiliaVisao, u: UrgenciaFaceta) =>
  (u === 'em_dia' ? f.urgencia === 'em_dia' : f.skus.some((s) => s.urgencia === u));
const emDiaSemNada = (f: FamiliaVisao) => f.urgencia === 'em_dia' && f.pedir === 0;
const temForaDeLinha = (f: FamiliaVisao) => familiaForaDeLinha(f) || coresForaDeLinha(f).size > 0;

function casaBusca(f: FamiliaVisao, q: string): boolean {
  return !q || f.nome.toLocaleLowerCase('pt-BR').includes(q) || f.codigoPai.includes(q) || f.skus.some((s) => s.tela.codigo.includes(q));
}

/** Casamento por mérito (o que conta nas facetas), sem a faceta `sem`. */
function casaMerito(f: FamiliaVisao, e: EstadoReposicao, q: string, sem?: FacetaReposicao): boolean {
  const urg = e.filtros.urgencia;
  // Em dia sem nada a pedir fica oculto, salvo o switch ou "é Em dia" marcado (a contagem de Urgência ignora o oculto).
  const ocultoEmDia = !e.emdia && emDiaSemNada(f) && sem !== 'urgencia'
    && !(urg && !urg.negar && urg.valores.includes('em_dia'));
  return !ocultoEmDia
    && (!e.comprar || f.pedir > 0)
    && (sem === 'urgencia' || casaFaceta(urg, (u) => casaUrgencia(f, u as UrgenciaFaceta)))
    && (sem === 'fornecedor' || casaFaceta(e.filtros.fornecedor, (v) => fornecedorDe(f) === v))
    && casaBusca(f, q);
}

export interface RecorteReposicao {
  familias: FamiliaVisao[];
  contagens: { urgencia: Map<string, number>; fornecedor: Map<string, number> };
}

/** Lista na ordem da visão. Ordem do predicado de hoje: (1) fora de linha sem `fora` some (vale para os fixos);
 *  (2) fixos (`?produto=`, expandidas) ficam; (3) mérito, ou consulta de fora de linha com `fora` (só fornecedor e
 *  busca valem). Contagens só por mérito, por família. */
export function recorteReposicao(familias: FamiliaVisao[], e: EstadoReposicao, busca: string, fixos: ReadonlySet<string>): RecorteReposicao {
  const q = busca.trim().toLocaleLowerCase('pt-BR');
  const urgencia = new Map<string, number>();
  const fornecedor = new Map<string, number>();
  const lista: FamiliaVisao[] = [];
  for (const f of familias) {
    const foraInteira = familiaForaDeLinha(f);
    if (!e.fora && foraInteira) continue;
    // Fora de linha inteira só aparece para consulta: nunca conta nas facetas (cor fora parcial conta).
    if (!foraInteira && casaMerito(f, e, q, 'urgencia')) for (const u of URGENCIAS) if (casaUrgencia(f, u)) urgencia.set(u, (urgencia.get(u) ?? 0) + 1);
    if (!foraInteira && casaMerito(f, e, q, 'fornecedor')) fornecedor.set(fornecedorDe(f), (fornecedor.get(fornecedorDe(f)) ?? 0) + 1);
    const consultaFora = e.fora && temForaDeLinha(f) && casaFaceta(e.filtros.fornecedor, (v) => fornecedorDe(f) === v) && casaBusca(f, q);
    if (fixos.has(f.codigoPai) || casaMerito(f, e, q) || consultaFora) lista.push(f);
  }
  return { familias: lista, contagens: { urgencia, fornecedor } };
}

/** Opções da faceta Fornecedor: todos da visão ∪ os da URL (view com fornecedor que sumiu continua removível).
 *  Ordem alfabética, "Sem fornecedor" no fim. */
export function opcoesFornecedor(familias: FamiliaVisao[], e: EstadoReposicao): string[] {
  return [...new Set([...familias.map(fornecedorDe), ...(e.filtros.fornecedor?.valores ?? [])])]
    .sort((a, b) => Number(a === SEM_FORNECEDOR) - Number(b === SEM_FORNECEDOR) || a.localeCompare(b, 'pt-BR'));
}

/** Reescreve o estado no formato canônico (legado `urgencia=comprar|precisa` sai na 1ª escrita). */
export const normalizarUrlReposicao = (sp: URLSearchParams) => escreverEstadoReposicao(sp, lerEstadoReposicao(sp));

// Views (telas_views, tela 'reposicao'): q = estado no formato da URL (sem `view`), exibição normalizada.
export const TELA_REPOSICAO = 'reposicao';
const qDoEstado = (e: EstadoReposicao) => escreverEstadoReposicao(new URLSearchParams(), e).toString();

export function configDoEstadoReposicao(e: EstadoReposicao, exibicao: Exibicao<ColunaReposicao>): ConfigView<ColunaReposicao> {
  return { v: 1, q: qDoEstado(e), exibicao: REGISTRO_REPOSICAO.normalizar(exibicao) };
}

/** Leitura tolerante: JSON estranho vira a Padrão; valor inválido e parâmetro fora do estado somem. */
export function normalizarConfigReposicao(raw: unknown): ConfigView<ColunaReposicao> {
  const r = (raw ?? {}) as Partial<ConfigView>;
  const q = typeof r.q === 'string' ? qDoEstado(lerEstadoReposicao(new URLSearchParams(r.q))) : '';
  return { v: 1, q, exibicao: REGISTRO_REPOSICAO.normalizar(r.exibicao) };
}

export const CONFIG_PADRAO_REPOSICAO: ConfigView<ColunaReposicao> = { v: 1, q: '', exibicao: REGISTRO_REPOSICAO.padrao };

/** Chave do "modificada": valores da faceta como conjunto, parâmetros ordenados, exibição normalizada. */
export function chaveConfigReposicao(c: ConfigView<ColunaReposicao>): string {
  const e = lerEstadoReposicao(new URLSearchParams(c.q));
  for (const { faceta } of FACETAS) {
    const f = e.filtros[faceta];
    if (f) e.filtros[faceta] = { ...f, valores: [...f.valores].sort() };
  }
  const params = [...escreverEstadoReposicao(new URLSearchParams(), e).entries()]
    .sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y));
  return JSON.stringify([params, REGISTRO_REPOSICAO.normalizar(c.exibicao)]);
}
