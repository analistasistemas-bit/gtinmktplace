// Acesso de agentes (ADR-0210, fatia 1): margem e ROAS mínimo por anúncio de UMA organização. Puro: todo IO chega
// pelas deps, já fechadas na organização da conexão (edge `agentes`); `orgId` só assina o cursor do catálogo.
// O cálculo é o do ACOS de equilíbrio da aba Campanhas (`detalheEquilibrioDoMlb`), sem fórmula própria.
import { detalheEquilibrioDoMlb, LimiteTarifa } from '../ads/campanhas.ts';
import type { PrecoComprador } from '../ml/preco-comprador.ts';
import type { Cadastro } from '../promocoes/cadastro.ts';
import { emParalelo, type QueryTarifa } from '../promocoes/sincronizar.ts';
import type { Aliquotas, ItemML, Tarifa } from '../promocoes/tipos.ts';
import { type DepsAlvo, resolverAlvo } from './alvo.ts';
import type { Candidato } from './busca.ts';

export interface DepsMargens {
  orgId: string;
  resolver: DepsAlvo;
  carregarCadastro(): Promise<Cadastro>;
  lerAliquotas(): Promise<Aliquotas | null>;
  buscarItensML(ids: string[]): Promise<Map<string, ItemML>>;
  /** Status do anúncio no ML (`active`, `paused`, `closed`...), multiget próprio; ausente = não lido, nunca bloqueia a margem. */
  lerStatus(ids: string[]): Promise<Map<string, string>>;
  /** Preço que o comprador paga (`/sale_price`), só de MLB que `buscarItensML` confirmou ser da conta. Ausente = não verificado. */
  lerPrecos(ids: string[]): Promise<Map<string, PrecoComprador>>;
  /** Fim da promoção vigente; ausente = não sabido. */
  lerFimPromocao(alvos: { mlb: string; priceId: string; preco: number }[]): Promise<Map<string, string>>;
  tarifaEm(q: QueryTarifa): Promise<Tarifa>;
  reservarTarifas(n: number): Promise<'ok' | 'limite' | 'falha'>;
  /** Leituras no ML: multigets de itens (20 por vez) e uma por preço ou fim de promoção. */
  reservarLeituras(n: number): Promise<'ok' | 'limite' | 'falha'>;
  listarMlbs(depois: string | null, limite: number): Promise<string[]>;
  agora: Date;
}

export type MargemAnuncio = {
  mlb: string; titulo: string | null; status: string | null; sku: string | null; preco_brl: number | null; preco_tabela_brl: number | null;
  em_promocao: boolean | null; promocao_tipo: string | null; preco_lido_em: string | null; custo_brl: number | null; comissao_brl: number | null; frete_brl: number | null;
  imposto_brl: number | null; liquido_brl: number | null; margem_pct: number | null; roas_minimo: number | null;
  motivo: string | null;
};
export type MargemSimulada = MargemAnuncio & { preco_atual_brl: number | null };
/** Só na consulta pontual: no catálogo seria uma leitura a mais por anúncio. */
export type MargemPontual = MargemAnuncio & { promocao_fim: string | null };
type Calculada = { saida: MargemSimulada; lido: PrecoComprador | null };
export type Referencia = { margem_pct: number | null; roas_minimo: number | null; mlb: string | null; motivo: string | null };
export type Falha = { estado: 'sem_aliquota' | 'limite_tarifas' | 'limite_leituras' | 'indisponivel' };
type Lido = { lido_em: string; tarifa_idade_max_horas: number };
export type RespostaAlvo<A = MargemPontual> =
  | ({ estado: 'ok'; anuncios: A[]; referencia: Referencia } & Lido)
  | { estado: 'candidatos'; candidatos: Candidato[]; lista_cortada: boolean }
  | { estado: 'nao_encontrado' | 'alvo_grande' }
  | Falha;
/** Contagens da página LIDA (antes do filtro): `anuncios` é o recorte, elas e `parcial` valem para a página inteira. */
type Contagens = { examinados: number; sem_numero_por_motivo: Record<string, number>; com_margem_ate_zero: number };
export type RespostaComparacao =
  | ({ estado: 'ok'; resultados: { preco_brl: number; anuncios: MargemSimulada[]; referencia: Referencia }[] } & Lido)
  | { estado: 'candidatos'; candidatos: Candidato[]; lista_cortada: boolean }
  | { estado: 'nao_encontrado' | 'alvo_grande' | 'preco_invalido' }
  | Falha;
export type RespostaCatalogo =
  | ({ estado: 'ok'; anuncios: MargemAnuncio[]; proximo_cursor: string | null; parcial: boolean; filtro: string | null } & Contagens & Lido)
  | { estado: 'cursor_invalido' }
  | Falha;

/** Comissão e frete vêm do cache `promo:` de `criarTarifaEm`, que dura até 8 horas. */
const TARIFA_IDADE_MAX_HORAS = 8;
const MAX_MLBS_ALVO = 60;
/** Consultas de tarifa por chamada de `compararPrecos` (Emenda 6): preços × cores × 2. */
const TETO_TARIFAS_COMPARACAO = 100;
const POR_PAGINA = 50;
const MULTIGET = 20;
const PRECO_MAX = 1_000_000;
const MLB_RE = /^MLB\d+$/;
const FALHA_LEITURA = new Set(['erro_tarifa', 'anuncio_indisponivel', 'preco_nao_verificado']);
const r2 = (x: number) => Math.round(x * 100) / 100;
const roas = (m: number | null) => (m != null && m > 0 ? 100 / m : null);
const espaco = (m: number | null) => (m != null && m <= 0 ? 'sem_espaco_para_ads' : null);
// Insumo ausente nunca vira zero: o cálculo compartilhado trata comissão nula como 0 e inflaria a margem.
const naoNeg = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const utilizavel = (p: unknown): p is number => typeof p === 'number' && Number.isFinite(p) && p > 0;
const obj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
export const aliquotasValidas = (a: unknown): a is Aliquotas => obj(a) && naoNeg(a.nacional) && naoNeg(a.importado);
export const tarifaValida = (t: unknown): t is Tarifa =>
  obj(t) && obj(t.comissao) && naoNeg(t.comissao.percentual) && naoNeg(t.comissao.fixa) && naoNeg(t.frete);

/**
 * Margem de cada MLB, na ordem pedida, uma lista por preço de `precosSimulados` (null = só o preço lido de cada um).
 * O preço simulado substitui o lido em todos. Alíquota, itens, status, preço lido e cadastro são lidos uma vez; a tarifa,
 * por preço (comissão e frete mudam por faixa). `tetoTarifas` (só na comparação) corta com `alvo_grande` depois do
 * multiget, antes de ler preços. `cortar` (só a varredura de Ads) escolhe, também depois do multiget, os MLBs que seguem
 * para preço, reserva e cálculo; o resultado traz só eles. Reserva o orçamento de tarifas uma vez, antes de calcular (2 consultas por cor e preço).
 * Sem item → `anuncio_indisponivel`; fora da simulação, sem o preço do comprador → `preco_nao_verificado` (nunca o `price` do item: emenda 5 da ADR-0210). A primeira `LimiteTarifa` para a fila: nada novo consulta tarifa depois dela.
 */
async function calcular(
  mlbs: string[], d: DepsMargens, precosSimulados: number[] | null, tetoTarifas = Infinity,
  cortar?: (cores: (mlb: string) => number) => string[],
): Promise<Calculada[][] | Falha | { estado: 'alvo_grande' }> {
  const aliq = await d.lerAliquotas();
  if (!aliquotasValidas(aliq)) return { estado: 'sem_aliquota' };
  // Orçamento de leituras antes de tocar o ML (com `cortar`, cobre a lista inteira, antes do corte): multigets de 20 (item e status) + um preço por MLB.
  const leituras = await d.reservarLeituras(2 * Math.ceil(mlbs.length / MULTIGET) + mlbs.length);
  if (leituras === 'limite') return { estado: 'limite_leituras' };
  if (leituras !== 'ok') return { estado: 'indisponivel' };
  const [itens, status] = await Promise.all([d.buscarItensML(mlbs), d.lerStatus(mlbs).catch(() => new Map<string, string>())]);
  const cores = (m: string) => { const it = itens.get(m); return it ? Math.max(1, it.variacoes.length) : 0; };
  const simulados = precosSimulados ?? [null];
  if (simulados.length * mlbs.reduce((s, m) => s + cores(m), 0) * 2 > tetoTarifas) return { estado: 'alvo_grande' };
  if (cortar) mlbs = cortar(cores);
  // Em sequência: o preço só é lido do MLB que o multiget confirmou ser da conta da conexão (emenda 2).
  const precos = await d.lerPrecos(mlbs.filter((m) => itens.has(m)));
  // 2 consultas por cor é teto real porque a edge desliga as retentativas de comissão (Tarefa 6).
  // Um só predicado decide reserva e cálculo: anúncio sem preço utilizável nunca consulta tarifa.
  const atualDe = (m: string) => { const p = precos.get(m)?.preco; return utilizavel(p) ? p : null; };
  const n = simulados.reduce<number>((s, sim) => mlbs.reduce((t, m) => ((sim ?? atualDe(m)) != null ? t + 2 * cores(m) : t), s), 0);
  if (n > 0) {
    const res = await d.reservarTarifas(n);
    if (res === 'limite') return { estado: 'limite_tarifas' };
    if (res !== 'ok') return { estado: 'indisponivel' };
  }
  const cad = await d.carregarCadastro();
  let parou = false;
  const tarifa = async (q: QueryTarifa): Promise<Tarifa> => {
    if (parou) throw new LimiteTarifa();
    let t: unknown;
    try {
      t = await d.tarifaEm(q);
    } catch (e) {
      if (e instanceof LimiteTarifa) parou = true;
      throw e;
    }
    // Erro comum: `detalheEquilibrioDoMlb` o converte em `erro_tarifa`.
    if (!tarifaValida(t)) throw new Error('tarifa_invalida');
    return t;
  };
  try {
    // Pares (anúncio, preço) com 4 de concorrência no total: MLB com muitas cores não fica sequencial.
    const pares = simulados.flatMap((sim) => mlbs.map((mlb) => ({ mlb, sim })));
    const feitos = await emParalelo(pares, 4, async ({ mlb, sim }): Promise<Calculada> => {
      if (parou) throw new LimiteTarifa();
      const ml = itens.get(mlb) ?? null;
      const lidoAgora = precos.get(mlb) ?? null;
      const atual = atualDe(mlb);
      const tabela = utilizavel(lidoAgora?.precoTabela) ? lidoAgora!.precoTabela : null;
      const preco = sim ?? atual;
      const base: MargemSimulada = {
        mlb, titulo: ml?.titulo ?? null, status: ml ? status.get(mlb) ?? null : null, sku: null, preco_brl: preco == null ? null : r2(preco),
        preco_tabela_brl: tabela == null ? null : r2(tabela),
        em_promocao: atual == null ? null : lidoAgora!.emPromocao,
        promocao_tipo: atual == null ? null : lidoAgora!.promocaoTipo, preco_lido_em: atual == null ? null : lidoAgora!.lidoEm,
        custo_brl: null, comissao_brl: null, frete_brl: null, imposto_brl: null, liquido_brl: null,
        margem_pct: null, roas_minimo: null, motivo: null, preco_atual_brl: atual == null ? null : r2(atual),
      };
      const com = (x: Partial<MargemSimulada>): Calculada => ({ saida: { ...base, ...x }, lido: atual == null ? null : lidoAgora });
      if (!ml) return com({ motivo: 'anuncio_indisponivel' });
      if (preco == null) return com({ motivo: 'preco_nao_verificado' });
      const det = await detalheEquilibrioDoMlb(ml, preco, cad, aliq, tarifa);
      const p = det.pior;
      if (det.motivo || !p || det.acosPct == null) return com({ motivo: det.motivo ?? 'sem_preco' });
      const finitos = [det.acosPct, p.custo, p.comissao, p.frete, p.imposto, p.liquido].every(Number.isFinite);
      if (!finitos) return com({ motivo: 'erro_calculo' });
      // Cada componente `_brl` é arredondado à parte (soma pode diferir 1–2 centavos); `margem_pct` vem do cálculo cru.
      return com({
        sku: p.sku, custo_brl: r2(p.custo), comissao_brl: r2(p.comissao), frete_brl: r2(p.frete),
        imposto_brl: r2(p.imposto), liquido_brl: r2(p.liquido),
        // Sem arredondar: quem compara com ACOS-alvo arredonda na tela.
        margem_pct: det.acosPct, roas_minimo: roas(det.acosPct), motivo: espaco(det.acosPct),
      });
    });
    return simulados.map((_, i) => feitos.slice(i * mlbs.length, (i + 1) * mlbs.length));
  } catch (e) {
    if (e instanceof LimiteTarifa) return { estado: 'limite_tarifas' };
    throw e;
  }
}

/** Menor margem só se todos têm número: mínimo parcial esconderia o anúncio que pode estar no prejuízo. */
function referenciaDe(anuncios: MargemAnuncio[]): Referencia {
  if (!anuncios.length || anuncios.some((a) => a.margem_pct == null)) {
    return { margem_pct: null, roas_minimo: null, mlb: null, motivo: 'anuncio_sem_numero' };
  }
  const pior = anuncios.reduce((a, b) => (b.margem_pct! < a.margem_pct! ? b : a));
  return { margem_pct: pior.margem_pct, roas_minimo: roas(pior.margem_pct), mlb: pior.mlb, motivo: espaco(pior.margem_pct) };
}

const lido = (d: DepsMargens): Lido => ({ lido_em: d.agora.toISOString(), tarifa_idade_max_horas: TARIFA_IDADE_MAX_HORAS });
const semAtual = ({ preco_atual_brl: _, ...a }: MargemSimulada): MargemAnuncio => a;

type NaoOk = Exclude<RespostaAlvo, { estado: 'ok' }>;
/** Resolve o alvo e calcula. Com teto (comparação), o primeiro corte vem antes de qualquer reserva ou leitura. */
async function calcularAlvo(
  identificador: string, d: DepsMargens, precos: number[] | null, tetoTarifas = Infinity,
): Promise<Calculada[][] | NaoOk> {
  const alvo = await resolverAlvo(identificador, d.resolver);
  if (alvo.tipo === 'candidatos') return { estado: 'candidatos', candidatos: alvo.candidatos, lista_cortada: alvo.lista_cortada };
  if (alvo.tipo === 'nao_encontrado') return { estado: 'nao_encontrado' };
  // Cada anúncio tem ao menos uma cor: preços × anúncios × 2 é o mínimo de consultas.
  if (alvo.mlbs.length > MAX_MLBS_ALVO || (precos?.length ?? 1) * alvo.mlbs.length * 2 > tetoTarifas) return { estado: 'alvo_grande' };
  return calcular(alvo.mlbs, d, precos, tetoTarifas);
}

async function doAlvo<A extends MargemAnuncio>(
  identificador: string, d: DepsMargens, precoSimulado: number | null, saida: (cs: Calculada[]) => A[] | Promise<A[]>,
): Promise<RespostaAlvo<A>> {
  const r = await calcularAlvo(identificador, d, precoSimulado == null ? null : [precoSimulado]);
  if (!Array.isArray(r)) return r;
  const anuncios = await saida(r[0]);
  return { estado: 'ok', ...lido(d), anuncios, referencia: referenciaDe(anuncios) };
}

export function margemDoAlvo(identificador: string, d: DepsMargens): Promise<RespostaAlvo> {
  return doAlvo(identificador, d, null, async (cs) => {
    const fins = await fimDasPromocoes(cs, d);
    return cs.map((c) => ({ ...semAtual(c.saida), promocao_fim: fins.get(c.saida.mlb) ?? null }));
  });
}

/** Complemento: sem cota ou com falha, o fim fica desconhecido e o preço continua valendo. */
async function fimDasPromocoes(cs: Calculada[], d: DepsMargens): Promise<Map<string, string>> {
  const alvos = cs.flatMap(({ saida, lido: l }) => (l?.emPromocao && l.priceId ? [{ mlb: saida.mlb, priceId: l.priceId, preco: l.preco }] : []));
  if (!alvos.length) return new Map();
  try {
    return await d.reservarLeituras(alvos.length) === 'ok' ? await d.lerFimPromocao(alvos) : new Map();
  } catch {
    return new Map();
  }
}

/** Mesmo retorno de `margemDoAlvo` com o preço informado em todos os anúncios; `preco_atual_brl` traz o lido. */
export function simularMargem(
  identificador: string, precoBrl: unknown, d: DepsMargens,
): Promise<RespostaAlvo<MargemSimulada> | { estado: 'preco_invalido' }> {
  const preco = precoValido(precoBrl);
  if (preco == null) return Promise.resolve({ estado: 'preco_invalido' });
  return doAlvo(identificador, d, preco, (cs) => cs.map((c) => c.saida));
}

/** O ML só aceita 2 casas: arredonda antes de validar, e `preco_brl` é exatamente o preço da conta. */
export function precoValido(p: unknown): number | null {
  const preco = typeof p === 'number' && Number.isFinite(p) ? r2(p) : NaN;
  return preco > 0 && preco <= PRECO_MAX ? preco : null;
}

/** De 2 a 5 preços numa chamada; cada linha de `resultados` é a simulação naquele preço, na ordem pedida.
 *  Repetidos depois do arredondamento viram um (sobrar um só é aceito); um inválido recusa tudo, sem reservar nada. */
export async function compararPrecos(identificador: string, precos: unknown, d: DepsMargens): Promise<RespostaComparacao> {
  if (!Array.isArray(precos) || precos.length < 2 || precos.length > 5) return { estado: 'preco_invalido' };
  const validos = precos.map(precoValido);
  if (validos.some((p) => p == null)) return { estado: 'preco_invalido' };
  const unicos = [...new Set(validos as number[])];
  const r = await calcularAlvo(identificador, d, unicos, TETO_TARIFAS_COMPARACAO);
  if (!Array.isArray(r)) return r;
  const resultados = unicos.map((preco_brl, i) => {
    const anuncios = r[i].map((c) => c.saida);
    return { preco_brl, anuncios, referencia: referenciaDe(anuncios) };
  });
  return { estado: 'ok', ...lido(d), resultados };
}

export type FiltroCatalogo = { abaixo_de_pct?: number; sem_numero?: true };
/** Ausente = `undefined` ou `null` (como o `cursor`); qualquer outro valor fora da faixa ou do tipo é inválido (nunca vira "sem filtro"). */
export function validarFiltro(a: { abaixo_de_pct?: unknown; sem_numero?: unknown }): FiltroCatalogo | 'invalido' {
  const { abaixo_de_pct: n, sem_numero: s } = a;
  if (n != null && !(typeof n === 'number' && Number.isFinite(n) && n >= -100 && n <= 100)) return 'invalido';
  if (s != null && s !== true) return 'invalido';
  return { ...(n != null && { abaixo_de_pct: n as number }), ...(s != null && { sem_numero: true as const }) };
}
/** Forma canônica do filtro (cursor e auditoria): `abaixo_de:<n>`, `sem_numero` ou `abaixo_de:<n>+sem_numero`. */
export function chaveFiltro(f: FiltroCatalogo): string | null {
  const partes = [f.abaixo_de_pct !== undefined ? `abaixo_de:${String(Number(f.abaixo_de_pct))}` : null, f.sem_numero ? 'sem_numero' : null]
    .filter((p) => p != null);
  return partes.length ? partes.join('+') : null;
}
/** Inverso de `chaveFiltro`, passando pelo mesmo validador dos argumentos; chave que não volta igual → null. */
function filtroDeChave(chave: string): FiltroCatalogo | null {
  const a: { abaixo_de_pct?: number; sem_numero?: true } = {};
  for (const p of chave.split('+')) {
    if (p === 'sem_numero') a.sem_numero = true;
    else if (p.startsWith('abaixo_de:')) a.abaixo_de_pct = Number(p.slice(10));
    else return null;
  }
  const f = validarFiltro(a);
  return f !== 'invalido' && chaveFiltro(f) === chave ? f : null;
}

// Cursor opaco, não secreto: o campo `o` amarra a página à organização da conexão; `f` (opcional) prende o filtro.
const b64url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const cursorDe = (orgId: string, ultimo: string, f: string | null) => b64url(JSON.stringify({ o: orgId, d: ultimo, ...(f && { f }) }));
function lerCursor(c: string, orgId: string): { depois: string; f: string | null } | null {
  if (!/^[A-Za-z0-9_-]+$/.test(c)) return null;
  try {
    const v: unknown = JSON.parse(atob(c.replace(/-/g, '+').replace(/_/g, '/')));
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
    const { o, d, f } = v as Record<string, unknown>;
    if (o !== orgId || typeof d !== 'string' || !MLB_RE.test(d)) return null;
    if (f === undefined) return { depois: d, f: null };
    return typeof f === 'string' && filtroDeChave(f) ? { depois: d, f } : null;
  } catch {
    return null;
  }
}

function contar(anuncios: MargemAnuncio[]): Contagens {
  const sem_numero_por_motivo: Record<string, number> = {};
  for (const a of anuncios) {
    if (a.margem_pct != null) continue;
    const m = a.motivo ?? 'sem_motivo';
    sem_numero_por_motivo[m] = (sem_numero_por_motivo[m] ?? 0) + 1;
  }
  return { examinados: anuncios.length, sem_numero_por_motivo, com_margem_ate_zero: anuncios.filter((a) => a.motivo === 'sem_espaco_para_ads').length };
}
/** União: entra quem atende a um dos filtros dados; sem filtro, todos. */
const recorte = (anuncios: MargemAnuncio[], f: FiltroCatalogo) => (f.abaixo_de_pct === undefined && !f.sem_numero ? anuncios
  : anuncios.filter((a) => a.margem_pct == null ? f.sem_numero === true : f.abaixo_de_pct !== undefined && a.margem_pct < f.abaixo_de_pct));

/** 50 MLBs por página, em ordem crescente de MLB. `parcial`: algum anúncio sem número por falha de leitura.
 *  O filtro corta `anuncios`, não a leitura; fica gravado no cursor, e chamada sem filtro herda o do cursor.
 *  `filtro` = chave canônica do filtro efetivamente aplicado (inclusive o herdado), para a auditoria. */
export async function margensDoCatalogo(
  cursor: string | null | undefined, d: DepsMargens, filtro: FiltroCatalogo = {},
): Promise<RespostaCatalogo> {
  let depois: string | null = null;
  let f = filtro;
  let chave = chaveFiltro(filtro);
  if (cursor != null) {
    const c = typeof cursor === 'string' ? lerCursor(cursor, d.orgId) : null;
    if (c == null) return { estado: 'cursor_invalido' };
    if (chave == null && c.f != null) { f = filtroDeChave(c.f)!; chave = c.f; }
    if (chave !== c.f) return { estado: 'cursor_invalido' };
    depois = c.depois;
  }
  const mlbs = await d.listarMlbs(depois, POR_PAGINA + 1);
  const pagina = mlbs.slice(0, POR_PAGINA);
  const proximo_cursor = mlbs.length > POR_PAGINA ? cursorDe(d.orgId, pagina[pagina.length - 1], chave) : null;
  if (!pagina.length) return { estado: 'ok', ...lido(d), anuncios: [], proximo_cursor, parcial: false, filtro: chave, ...contar([]) };
  const r = await calcular(pagina, d, null);
  // Sem teto, `calcular` nunca devolve `alvo_grande`.
  if (!Array.isArray(r)) return r as Falha;
  const todos = r[0].map((c) => semAtual(c.saida));
  const parcial = todos.some((a) => a.motivo != null && FALHA_LEITURA.has(a.motivo));
  return { estado: 'ok', ...lido(d), anuncios: recorte(todos, f), proximo_cursor, parcial, filtro: chave, ...contar(todos) };
}

/** Margem de um MLB (`publiai_ads_anuncio`): a mesma conta de `margemDoAlvo`, sem ler o fim da promoção. */
export async function margemDeUmMlb(mlb: string, d: DepsMargens): Promise<MargemAnuncio | Falha> {
  const r = await calcular([mlb], d, null);
  // Sem teto, `calcular` nunca devolve `alvo_grande`.
  return Array.isArray(r) ? semAtual(r[0][0].saida) : r as Falha;
}

/**
 * Referência (pior margem de agora) de cada grupo de MLBs, na ordem recebida (varredura de Ads, Emenda 8).
 * Corte por grupo inteiro: até `lim.mlbs` MLBs distintos e `lim.tarifas` reservas (2 × cores, somadas entre os lotes);
 * quem passaria fica `nao_avaliado`, e os seguintes também. Lotes de grupos inteiros com até `lim.lote` MLBs novos, um
 * `calcular` por lote; MLB repetido é calculado uma vez. Prazo vencido antes de um lote → ele e os seguintes
 * `nao_avaliado`. Falha de cota ou exceção no 1º lote → a falha (a exceção propaga); depois dele, as duas param a fila e
 * os lotes concluídos ficam. `interrompido`: algum `nao_avaliado` veio do prazo, de Falha ou de exceção (transitório), não só do teto.
 */
/** Referência do grupo na varredura de Ads: sem número, aponta o 1º MLB sem margem (ordem do grupo) e o motivo dele,
 *  em vez do genérico de `referenciaDe` (que segue intacto para margem_anuncio/comparar_precos). */
function referenciaDoGrupo(anuncios: MargemAnuncio[]): Referencia {
  const ref = referenciaDe(anuncios);
  const sem = anuncios.find((a) => a.margem_pct == null);
  return ref.margem_pct == null && sem ? { ...ref, mlb: sem.mlb, motivo: sem.motivo ?? ref.motivo } : ref;
}

export async function margensDeGrupos(
  grupos: string[][], d: DepsMargens, lim: { mlbs: number; tarifas: number; lote: number }, prazoAte: number,
): Promise<{ porGrupo: (Referencia | 'nao_avaliado')[]; margemLidaEm: string; interrompido: boolean } | Falha> {
  const distintos = grupos.map((g) => [...new Set(g)]);
  const vistos = new Set<string>();
  const lotes: number[][] = [];
  let novosNoLote = 0;
  for (let i = 0; i < distintos.length; i++) {
    const novos = distintos[i].filter((m) => !vistos.has(m));
    if (vistos.size + novos.length > lim.mlbs) break;
    if (!lotes.length || novosNoLote + novos.length > lim.lote) { lotes.push([]); novosNoLote = 0; }
    lotes[lotes.length - 1].push(i);
    novosNoLote += novos.length;
    novos.forEach((m) => vistos.add(m));
  }

  const margens = new Map<string, MargemAnuncio>();
  const porGrupo: (Referencia | 'nao_avaliado')[] = grupos.map(() => 'nao_avaliado');
  let tarifas = 0;
  let estourou = false;
  let interrompido = false;
  for (const [n, lote] of lotes.entries()) {
    if (estourou) break;
    if (Date.now() >= prazoAte) { interrompido = true; break; }
    const avaliados: number[] = [];
    const cortar = (cores: (mlb: string) => number) => {
      const fica = new Set<string>();
      for (const i of lote) {
        const novos = distintos[i].filter((m) => !margens.has(m) && !fica.has(m));
        const custo = novos.reduce((s, m) => s + 2 * cores(m), 0);
        if (tarifas + custo > lim.tarifas) { estourou = true; break; }
        tarifas += custo;
        novos.forEach((m) => fica.add(m));
        avaliados.push(i);
      }
      return [...fica];
    };
    const novos = [...new Set(lote.flatMap((i) => distintos[i]))].filter((m) => !margens.has(m));
    // Todo lote começa por um grupo com MLB novo; o desvio só cobre grupo vazio (ads.ts não manda).
    if (!novos.length) { lote.forEach((i) => (porGrupo[i] = referenciaDoGrupo(distintos[i].map((m) => margens.get(m)!)))); continue; }
    let r: Awaited<ReturnType<typeof calcular>>;
    try {
      r = await calcular(novos, d, null, Infinity, cortar);
    } catch (e) {
      if (n === 0) throw e;
      interrompido = true;
      break;
    }
    if (!Array.isArray(r)) {
      if (n === 0) return r as Falha;
      interrompido = true;
      break;
    }
    for (const c of r[0]) margens.set(c.saida.mlb, semAtual(c.saida));
    for (const i of avaliados) porGrupo[i] = referenciaDoGrupo(distintos[i].map((m) => margens.get(m)!));
  }
  return { porGrupo, margemLidaEm: d.agora.toISOString(), interrompido };
}
