// ADR-0219 F9: filtro da Revisão na URL (sem views nem Exibição: a tela é por lote).
// Tipo e Situação são facetas (OU dentro, E entre); cores novas é um filtro em E à parte.
import { casaFaceta, escreverFacetas, lerFaceta, type DefFacetaUrl, type FiltroValores } from '@/lib/faceta';
import { familiaIncompleta } from '@/lib/publicavel';
import { temAlteracaoPreco } from '@/lib/preco-alterado';
import { coresNovasComEstoque } from '@/lib/revisao-variacoes';
import { corNovaPronta } from '@/lib/cores-novas';
import { normalizarParaBusca } from '@/lib/texto';
import type { Familia } from '@/lib/tipos-dominio';

export type TipoRevisao = 'CREATE' | 'UPDATE';
export type SituacaoRevisao = 'avisos' | 'incompletas' | 'preco_alterado';
/** Recorte das cores novas: todas, só famílias com cor pronta (foto + nome) ou com cor faltando imagem. */
export type CoresRevisao = 'novas' | 'prontas' | 'sem_foto';
export interface EstadoRevisao {
  tipo: FiltroValores<TipoRevisao> | null;
  situacao: FiltroValores<SituacaoRevisao> | null;
  cores: CoresRevisao | null;
}
export const CORES_REVISAO: readonly CoresRevisao[] = ['novas', 'prontas', 'sem_foto'];

export const TIPOS_REVISAO: readonly TipoRevisao[] = ['CREATE', 'UPDATE'];
export const SITUACOES_REVISAO: readonly SituacaoRevisao[] = ['avisos', 'incompletas', 'preco_alterado'];
const DEFS: readonly DefFacetaUrl<'tipo' | 'situacao'>[] = [
  { faceta: 'tipo', param: 'tipo', validos: TIPOS_REVISAO },
  { faceta: 'situacao', param: 'situacao', validos: SITUACOES_REVISAO },
];
const PARAM_CORES = 'cores';

export function lerEstadoRevisao(p: URLSearchParams): EstadoRevisao {
  return {
    tipo: lerFaceta<TipoRevisao>(p, DEFS[0]),
    situacao: lerFaceta<SituacaoRevisao>(p, DEFS[1]),
    cores: (CORES_REVISAO as readonly string[]).includes(p.get(PARAM_CORES) ?? '') ? p.get(PARAM_CORES) as CoresRevisao : null,
  };
}

/** Troca só o estado do filtro em `p` (a busca `q` e o resto ficam). */
export function escreverEstadoRevisao(p: URLSearchParams, e: EstadoRevisao): URLSearchParams {
  for (const k of ['tipo', 'situacao', 'nao', PARAM_CORES]) p.delete(k);
  escreverFacetas(p, { tipo: e.tipo, situacao: e.situacao }, DEFS);
  if (e.cores) p.set(PARAM_CORES, e.cores);
  return p;
}

/** Chave canônica do que filtra a lista (estado + busca): a confirmação de publicar é amarrada a ela. */
export function chaveFiltroRevisao(p: URLSearchParams): string {
  const e = lerEstadoRevisao(p);
  const f = (x: FiltroValores | null) => (x ? { v: [...x.valores].sort(), n: !!x.negar } : null);
  return JSON.stringify([f(e.tipo), f(e.situacao), e.cores, p.get('q') ?? '']);
}

const temSituacao = (f: Familia, s: SituacaoRevisao): boolean =>
  s === 'avisos' ? !!f.precoAbaixo20pc
  : s === 'incompletas' ? familiaIncompleta(f)
  : f.operacao === 'UPDATE' && temAlteracaoPreco(f);

const temCores = (f: Familia, c: CoresRevisao): boolean => {
  const novas = coresNovasComEstoque(f);
  return c === 'novas' ? novas.length > 0 : c === 'prontas' ? novas.some(corNovaPronta) : novas.some((v) => !corNovaPronta(v));
};

function casaBusca(f: Familia, buscaNorm: string): boolean {
  if (!buscaNorm) return true;
  return (
    normalizarParaBusca(f.titulo).includes(buscaNorm) ||
    normalizarParaBusca(f.codigoPai).includes(buscaNorm) ||
    f.variacoes.some((v) =>
      normalizarParaBusca(v.codigo).includes(buscaNorm) ||
      normalizarParaBusca(v.cor).includes(buscaNorm) ||
      normalizarParaBusca(v.gtin).includes(buscaNorm))
  );
}

/** Lista filtrada + contagens por opção (cada faceta conta com busca e as outras, sem ela mesma). */
export function recorteRevisao(familias: Familia[], e: EstadoRevisao, busca: string) {
  const b = normalizarParaBusca(busca);
  const base = familias.filter((f) => casaBusca(f, b));
  const casaTipo = (f: Familia) => casaFaceta(e.tipo, (t) => f.operacao === t);
  const casaSit = (f: Familia) => casaFaceta(e.situacao, (s) => temSituacao(f, s));
  const casaCores = (f: Familia) => !e.cores || temCores(f, e.cores);
  const semTipo = base.filter((f) => casaSit(f) && casaCores(f));
  const semSit = base.filter((f) => casaTipo(f) && casaCores(f));
  const semCores = base.filter((f) => casaTipo(f) && casaSit(f));
  return {
    visiveis: semCores.filter(casaCores),
    contagens: {
      tipo: new Map(TIPOS_REVISAO.map((t) => [t, semTipo.filter((f) => f.operacao === t).length])),
      situacao: new Map(SITUACOES_REVISAO.map((s) => [s, semSit.filter((f) => temSituacao(f, s)).length])),
      cores: new Map(CORES_REVISAO.map((c) => [c, semCores.filter((f) => temCores(f, c)).length])),
    },
  };
}
