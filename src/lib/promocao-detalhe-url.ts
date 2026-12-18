// ADR-0219 F4: estado do detalhe da campanha na URL (visão, semáforo, PAI). A view guarda visão e semáforo; PAI
// (específico da campanha) e busca (`q`) ficam. Ver docs/superpowers/plans/2026-12-06-telas-views-f4-promocao-detalhe.md.
import { casaFaceta, escreverFacetas, lerFaceta, type DefFacetaUrl, type FiltroValores } from '@/lib/faceta';
import type { Exibicao } from '@/lib/colunas';
import type { ConfigView } from '@/lib/views';
import { corDeReferencia, marcacaoValida, naVisao, type ItemPromocao, type Marcacao, type PaiDoItem, type SemaforoPromo, type VisaoParticipacao } from '@/lib/promocoes';
import type { AcaoPromocao } from '@/lib/operacoes';
import { casaBusca, paiDoItem } from '@/lib/promocao-simulacao';
import { calcularMarkup } from '@/lib/markup';
import { REGISTRO_PROMO, type ColunaPromo } from '@/lib/promocao-detalhe-colunas';

export { palavrasBusca } from '@/lib/promocao-simulacao';

export type FacetaPromo = 'semaforo' | 'pai';
export interface EstadoPromo {
  visao: VisaoParticipacao;
  filtros: { semaforo: FiltroValores<SemaforoPromo> | null; pai: FiltroValores | null };
  /** Faixa de markup em % inteiro (como a coluna mostra), limites inclusivos; null = sem filtro. */
  markup: FaixaMarkup | null;
}
export interface FaixaMarkup { min: number | null; max: number | null }

export const SEMAFOROS: readonly SemaforoPromo[] = ['vermelho', 'amarelo', 'verde', 'indisponivel'];
const VISOES: readonly VisaoParticipacao[] = ['todos', 'convidados', 'participando'];
// PAI tem o "não é" em `naopai`: `nao` é da view e abrir view o troca inteiro (paramsComView).
const DEF_SEMAFORO: DefFacetaUrl<FacetaPromo> = { faceta: 'semaforo', param: 'semaforo', validos: SEMAFOROS };
const DEF_PAI: DefFacetaUrl<FacetaPromo> = { faceta: 'pai', param: 'pai', paramNao: 'naopai' };

/** O que uma view controla (inclui `view`); `pai`, `naopai` e `q` ficam. */
export const PARAMS_DE_ESTADO_PROMO = ['visao', 'semaforo', 'nao', 'mkmin', 'mkmax', 'view'] as const;

const numOuNull = (v: string | null) => { if (v == null || v.trim() === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
/** Faixa vazia vira null; min > max troca (o operador digitou ao contrário). */
export function normalizarFaixa(min: number | null, max: number | null): FaixaMarkup | null {
  if (min == null && max == null) return null;
  return min != null && max != null && min > max ? { min: max, max: min } : { min, max };
}

/** Markup da linha em % inteiro, o mesmo número da coluna (cor de referência). null = sem custo/líquido. */
export function markupPctDoItem(i: ItemPromocao): number | null {
  const c = corDeReferencia(i);
  if (!c || c.custo == null || c.liquido == null) return null;
  return Math.round(calcularMarkup(c.liquido, c.custo).markup * 100);
}

export function lerEstadoPromo(sp: URLSearchParams): EstadoPromo {
  const v = sp.get('visao') as VisaoParticipacao;
  return {
    visao: VISOES.includes(v) ? v : 'todos',
    filtros: { semaforo: lerFaceta<SemaforoPromo>(sp, DEF_SEMAFORO), pai: lerFaceta(sp, DEF_PAI) },
    markup: normalizarFaixa(numOuNull(sp.get('mkmin')), numOuNull(sp.get('mkmax'))),
  };
}

/** Troca só o estado da tela em `atual` (`q` e `view` ficam). Padrões são omitidos. */
export function escreverEstadoPromo(atual: URLSearchParams, e: EstadoPromo): URLSearchParams {
  const p = new URLSearchParams(atual);
  ['visao', 'semaforo', 'nao', 'pai', 'naopai', 'mkmin', 'mkmax'].forEach((k) => p.delete(k));
  if (e.visao !== 'todos') p.set('visao', e.visao);
  escreverFacetas(p, e.filtros, [DEF_SEMAFORO, DEF_PAI]);
  if (e.markup?.min != null) p.set('mkmin', String(e.markup.min));
  if (e.markup?.max != null) p.set('mkmax', String(e.markup.max));
  return p;
}

/** Predicado único da tabela, das contagens e do aviso "fora do filtro". `palavras` de `palavrasBusca`. */
export function casaItemPromo(i: ItemPromocao, e: EstadoPromo, palavras: string[], mapa: Map<string, PaiDoItem>, exceto?: FacetaPromo): boolean {
  if (!naVisao(i, e.visao) || !casaBusca(i, palavras)) return false;
  if (exceto !== 'semaforo' && !casaFaceta(e.filtros.semaforo, (v) => v === i.pior_semaforo)) return false;
  if (exceto !== 'pai' && e.filtros.pai) {
    const pai = paiDoItem(i, mapa)?.codigo_pai;
    if (!casaFaceta(e.filtros.pai, (v) => v === pai)) return false;
  }
  if (e.markup) {
    // Sem markup (sem custo/líquido) não está em faixa nenhuma: sai enquanto a faixa estiver ativa.
    const m = markupPctDoItem(i);
    if (m == null || (e.markup.min != null && m < e.markup.min) || (e.markup.max != null && m > e.markup.max)) return false;
  }
  return true;
}

/** Contagem por anúncio (linha): cada faceta com visão, busca e as outras facetas, nunca ela mesma. */
export function contagensPromo(
  itens: ItemPromocao[], e: EstadoPromo, palavras: string[], mapa: Map<string, PaiDoItem>,
): Record<FacetaPromo, Map<string, number>> {
  const semaforo = new Map<string, number>();
  const pai = new Map<string, number>();
  const somar = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const i of itens) {
    if (casaItemPromo(i, e, palavras, mapa, 'semaforo')) somar(semaforo, i.pior_semaforo);
    const c = paiDoItem(i, mapa)?.codigo_pai;
    if (c && casaItemPromo(i, e, palavras, mapa, 'pai')) somar(pai, c);
  }
  return { semaforo, pai };
}

// ── Views (tela `promocao-detalhe`): visão + semáforo + Exibição; nunca o PAI ──
export const TELA_PROMO = 'promocao-detalhe';
const qDoEstado = (e: EstadoPromo) =>
  escreverEstadoPromo(new URLSearchParams(), { ...e, filtros: { ...e.filtros, pai: null } }).toString();

export function configDoEstadoPromo(e: EstadoPromo, exibicao: Exibicao<ColunaPromo>): ConfigView<ColunaPromo> {
  return { v: 1, q: qDoEstado(e), exibicao: REGISTRO_PROMO.normalizar(exibicao) };
}

/** Leitura tolerante: JSON estranho vira a Padrão; PAI e valor inválido somem. */
export function normalizarConfigPromo(raw: unknown): ConfigView<ColunaPromo> {
  const r = (raw ?? {}) as Partial<ConfigView>;
  const q = typeof r.q === 'string' ? qDoEstado(lerEstadoPromo(new URLSearchParams(r.q))) : '';
  return { v: 1, q, exibicao: REGISTRO_PROMO.normalizar(r.exibicao) };
}

export const CONFIG_PADRAO_PROMO: ConfigView<ColunaPromo> = { v: 1, q: '', exibicao: REGISTRO_PROMO.padrao };

/** Chave do "modificada": valores como conjunto, parâmetros ordenados, exibição normalizada. */
export function chaveConfigPromo(c: ConfigView<ColunaPromo>): string {
  const e = lerEstadoPromo(new URLSearchParams(c.q));
  const s = e.filtros.semaforo;
  const ordenado = { ...e, filtros: { semaforo: s && { ...s, valores: [...s.valores].sort() }, pai: null } };
  const params = [...new URLSearchParams(qDoEstado(ordenado)).entries()]
    .sort(([a, x], [b, y]) => a.localeCompare(b) || x.localeCompare(y));
  return JSON.stringify([params, REGISTRO_PROMO.normalizar(c.exibicao)]);
}

// ── Confirmação pendente (preview): o que o operador viu ao abrir é o que pode ser enviado ──
/** Rota + estado da URL sem `view` (escrita assíncrona de view não invalida), parâmetros ordenados. */
export function chaveUrlPromo(pathname: string, search: string): string {
  const sp = new URLSearchParams(search);
  sp.delete('view');
  sp.sort();
  return `${pathname}?${sp}`;
}

/** Digital do item do sync (sem simulação) + preço simulado usado: muda → a confirmação não vale mais. */
const digital = (i: ItemPromocao, simulado: number | undefined) =>
  [i.status, i.pior_semaforo, i.preco_avaliado, i.preco_min, i.preco_max, !!i.convite_aberto, simulado ?? ''].join('|');

export interface SnapshotPreview {
  url: string; acao: AcaoPromocao; digitais: Map<string, string>;
  /** Alvos que já estavam fora do filtro ao abrir (abriram desmarcados). */
  fora: ReadonlySet<string>;
}

export function criarSnapshot(
  url: string, acao: AcaoPromocao, ids: string[], base: ReadonlyMap<string, ItemPromocao>, simulados: ReadonlyMap<string, number> | undefined,
  fora: ReadonlySet<string>,
): SnapshotPreview {
  const digitais = new Map<string, string>();
  for (const id of ids) { const i = base.get(id); if (i) digitais.set(id, digital(i, simulados?.get(id))); }
  return { url, acao, digitais, fora };
}

/** Motivo para recusar o envio (texto ao operador) ou null. `url` = localização efetiva do router agora. */
export function motivoSnapshotInvalido(s: SnapshotPreview, atual: {
  url: string; base: ReadonlyMap<string, ItemPromocao>; selecionados: ReadonlyMap<string, Marcacao>; simulados?: ReadonlyMap<string, number>;
  /** Marcados fora do filtro agora (mesma URL, mas o sync ou o vínculo PAI mudou quem passa). */
  fora: ReadonlySet<string>;
}): string | null {
  if (atual.url !== s.url) return 'O filtro da tela mudou. Revise e abra a confirmação de novo.';
  for (const id of s.digitais.keys()) {
    if (atual.fora.has(id) && !s.fora.has(id)) return 'O filtro da tela mudou. Revise e abra a confirmação de novo.';
  }
  const esperada = s.acao === 'aderir' ? 'aderir' : 'sair';
  for (const [id, d] of s.digitais) {
    const i = atual.base.get(id);
    const m = atual.selecionados.get(id);
    if (!i || !m || m.acao !== esperada || !marcacaoValida(i, m)) return 'A seleção mudou. Revise e abra a confirmação de novo.';
    if (digital(i, atual.simulados?.get(id)) !== d) return 'Os dados da campanha foram atualizados. Revise e abra a confirmação de novo.';
  }
  return null;
}
