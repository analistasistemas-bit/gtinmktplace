// ADR-0216 — Modelo (MODEL) do anúncio como termos de busca. Módulo puro: usado pelo process-familia
// (geração no CREATE), pela edge atributos-familia (salvar/sugerir, revalidação no servidor), pela
// publicação (revalida contra o título atual) e pela tela da Revisão (mesmas regras, mesmas mensagens).
import { DICIONARIO_CORES } from '../cor/dicionario.ts';

// Tipos estruturais (iguais aos de schema.ts/atributos.ts) para o front importar este módulo sem
// arrastar o cliente Redis do Deno que schema.ts importa.
type AtributoSchema = { id: string; valueType: string; valores: unknown[]; tags: string[]; maxLength?: number };
type AtributoML = { id: string; value_name?: string; value_id?: string };

export const MODELO_MAX_CHARS = 60;
export const MODELO_MIN_TERMOS = 3;
export const MODELO_MAX_TERMOS = 5;
const MAX_BUSCAS_GUARDADAS = 8;

/** Degrau da cascata (decisão 6) ou edição do operador. Gravado em `familias.modelo_busca`. */
export type OrigemModelo = 'buscas_ia' | 'ia' | 'titulo' | 'operador';
// `max`: limite de caracteres da categoria (decisão 7), para a tela validar sem ler o schema.
export interface ModeloBusca { origem: OrigemModelo; buscas: string[]; max?: number }
export interface ContextoModelo { titulo: string; marcas: (string | null | undefined)[]; max: number }

// Ligam termos sem ser termo: não contam no mínimo/máximo e não podem sobrar na ponta.
const LIGACOES = new Set([
  'de', 'da', 'do', 'das', 'dos', 'para', 'pra', 'com', 'e', 'em', 'a', 'o', 'as', 'os',
  'no', 'na', 'nos', 'nas', 'ao', 'aos', 'um', 'uma', 'por', 'pelo', 'pela', 'p/', 'c/',
]);
// Só cores de uma palavra: "Azul Marinho" já cai por "azul". Sinônimo composto ("verde limão") não
// vira bloqueio de palavra solta ("limão" pode ser aroma de cosmético).
const CORES = new Set(DICIONARIO_CORES.flatMap((c) => c.sinonimos).filter((s) => !s.includes(' ')).map(norm));

function norm(s: string): string {
  // Apóstrofos somem: "L’Oréal" e "L'Oréal" são a mesma marca (revisão Codex).
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’‘`´]/g, '');
}
/** Partes de palavra com hífen ("Anti-Idade" → anti, idade): o título indexa cada uma. */
const partes = (p: string) => p.split('-').filter(Boolean).map(norm);
function palavras(s: string): string[] {
  return s.split(/[\s,;|/]+/).map((p) => p.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);
}
const ehTermo = (p: string) => !LIGACOES.has(norm(p));
const contarTermos = (ps: string[]) => ps.filter(ehTermo).length;
function capitalizar(p: string): string {
  return ehTermo(p) ? p.charAt(0).toLocaleUpperCase('pt-BR') + p.slice(1) : p.toLowerCase();
}

/** Quanto cabe no Modelo, ou null quando a categoria não tem MODEL de texto livre editável (não preenche). */
export function limiteModelo(schema: AtributoSchema[]): number | null {
  const m = schema.find((a) => a.id === 'MODEL');
  if (!m || m.valueType !== 'string' || m.valores.length > 0) return null;
  if (m.tags.some((t) => t === 'hidden' || t === 'read_only' || t === 'fixed')) return null;
  return Math.min(MODELO_MAX_CHARS, m.maxLength ?? MODELO_MAX_CHARS);
}

/** Motivo de uma palavra não poder estar no Modelo, ou null. */
// Ligações ('de', 'do'…) de nome de marca não viram palavra proibida (Fable).
const palavrasDeMarca = (ms: ContextoModelo['marcas']) =>
  new Set(ms.flatMap((m) => (m ? palavras(m).map(norm) : [])).filter((n) => !LIGACOES.has(n)));

function motivoPalavra(p: string, ctx: ContextoModelo): string | null {
  const n = norm(p);
  if (/\d/.test(n)) return `Remova '${p}': medida não entra no modelo`;
  const marcas = palavrasDeMarca(ctx.marcas);
  if (marcas.has(n)) return `Remova '${p}': marca vai no campo Marca`;
  if (CORES.has(n)) return `Remova '${p}': cor fica na variação`;
  if (ehTermo(p)) {
    const doTitulo = new Set(palavras(ctx.titulo).flatMap(partes).filter((t) => !LIGACOES.has(t)));
    if (partes(p).some((x) => doTitulo.has(x))) return `'${p}' já está no título`;
  }
  return null;
}

/** Regras do texto (decisão 5 + 7). Lista vazia = válido. Mensagens prontas para a tela. */
export function errosModelo(texto: string, ctx: ContextoModelo): string[] {
  const ps = palavras(texto);
  if (ps.length === 0) return ['Informe os termos de busca'];
  const erros = [...new Set(ps.map((p) => motivoPalavra(p, ctx)).filter((m): m is string => !!m))];
  const vistos = new Map<string, number>();
  for (const p of ps.filter(ehTermo)) vistos.set(norm(p), (vistos.get(norm(p)) ?? 0) + 1);
  const repetidas = ps.filter((p, i) => ehTermo(p) && vistos.get(norm(p))! > 1 && ps.findIndex((q) => norm(q) === norm(p)) === i);
  erros.push(...repetidas.map((p) => `Termo repetido: '${p}'`));
  const n = vistos.size; // termos distintos: "Festa Festa Festa" é 1 termo
  if (n < MODELO_MIN_TERMOS) erros.push(`Mínimo ${MODELO_MIN_TERMOS} termos`);
  if (n > MODELO_MAX_TERMOS) erros.push(`Máximo ${MODELO_MAX_TERMOS} termos`);
  if (texto.trim().length > ctx.max) erros.push(`Máximo ${ctx.max} caracteres`);
  return erros;
}

function semLigacaoNasPontas(ps: string[]): string[] {
  let i = 0, j = ps.length;
  while (i < j && !ehTermo(ps[i])) i++;
  while (j > i && !ehTermo(ps[j - 1])) j--;
  return ps.slice(i, j);
}

/** Tira palavras proibidas e repetidas, corta em 5 termos e no limite de caracteres. */
export function limparModelo(texto: string, ctx: ContextoModelo): string {
  const vistos = new Set<string>();
  const saida: string[] = [];
  for (const p of palavras(texto)) {
    const n = norm(p);
    if (motivoPalavra(p, ctx) || (ehTermo(p) && vistos.has(n))) continue;
    if (ehTermo(p) && contarTermos(saida) >= MODELO_MAX_TERMOS) break;
    if ([...saida, p].join(' ').length > ctx.max) break;
    vistos.add(n);
    saida.push(capitalizar(p));
  }
  return semLigacaoNasPontas(saida).join(' ');
}

/** Degrau 3: o título sem a marca, cortado em palavra inteira. */
export function tituloSemMarca(titulo: string, marcas: ContextoModelo['marcas'], max: number): string {
  const proibidas = palavrasDeMarca(marcas);
  const saida: string[] = [];
  for (const p of titulo.split(/\s+/).filter(Boolean)) {
    if (proibidas.has(norm(p.replace(/[^\p{L}\p{N}]/gu, '')))) continue;
    if ([...saida, p].join(' ').length > max) break;
    saida.push(p);
  }
  return semLigacaoNasPontas(saida).join(' ');
}

export function montarPromptModelo(
  input: { nome: string; descricao?: string; titulo: string; buscas: string[] },
): string {
  const linhas = [
    'Escreva o campo "Modelo" de um anúncio do Mercado Livre usado como termos de busca.',
    `Produto (planilha): ${input.nome}`,
    input.descricao ? `Descrição: ${input.descricao.slice(0, 1200)}` : '',
    `Título do anúncio: ${input.titulo}`,
  ];
  if (input.buscas.length) {
    linhas.push(`Buscas mais feitas na categoria (dado real do Mercado Livre): ${input.buscas.join(' | ')}`);
    linhas.push('Escolha termos dessas buscas que sejam VERDADEIROS para este produto; ignore as que descrevem outro produto.');
  } else {
    linhas.push('Use sinônimos, usos e ocasiões que um comprador digitaria para achar este produto.');
  }
  linhas.push(
    `Regras: ${MODELO_MIN_TERMOS} a ${MODELO_MAX_TERMOS} palavras, até ${MODELO_MAX_CHARS} caracteres; NENHUMA palavra que já está no título;`,
    'nenhuma marca (nem a do produto nem de terceiros); sem cor, sem medida, sem números; nada que o produto não seja.',
    'Responda JSON: {"modelo": "...", "buscas_relevantes": ["buscas da lista que combinam com o produto"]}',
  );
  return linhas.filter(Boolean).join('\n');
}

/** Chamada à IA: recebe o prompt, devolve o texto JSON (ou null). */
export type LlmModelo = (prompt: string) => Promise<string | null>;

async function tentar(llm: LlmModelo, prompt: string): Promise<{ modelo: string; buscas: string[] } | null> {
  try {
    const raw = await llm(prompt);
    if (!raw) return null;
    const j = JSON.parse(raw) as { modelo?: unknown; buscas_relevantes?: unknown };
    if (typeof j.modelo !== 'string') return null;
    const buscas = Array.isArray(j.buscas_relevantes) ? j.buscas_relevantes.filter((b): b is string => typeof b === 'string') : [];
    return { modelo: j.modelo, buscas };
  } catch (e) {
    console.error('modelo_busca_llm_falhou', e instanceof Error ? e.message : e);
    return null;
  }
}

/** Cascata da decisão 6: buscas + IA → só IA → título sem marca. Nunca lança, nunca devolve o texto do ERP. */
export async function gerarModeloBusca(
  input: { nome: string; descricao?: string; titulo: string; buscas: string[] },
  ctx: ContextoModelo,
  llm: LlmModelo,
): Promise<{ valor: string; modeloBusca: ModeloBusca }> {
  if (input.buscas.length) {
    const r = await tentar(llm, montarPromptModelo(input));
    const valor = r ? limparModelo(r.modelo, ctx) : '';
    if (r && errosModelo(valor, ctx).length === 0) {
      // Só buscas que existem de verdade na lista do ML: a IA não inventa chip.
      const reais = new Map(input.buscas.map((b) => [norm(b), b]));
      const buscas = [...new Set(r.buscas.map((b) => reais.get(norm(b))).filter((b): b is string => !!b))]
        .slice(0, MAX_BUSCAS_GUARDADAS);
      return { valor, modeloBusca: { origem: 'buscas_ia', buscas } };
    }
  }
  const r = await tentar(llm, montarPromptModelo({ ...input, buscas: [] }));
  const valor = r ? limparModelo(r.modelo, ctx) : '';
  if (r && errosModelo(valor, ctx).length === 0) return { valor, modeloBusca: { origem: 'ia', buscas: [] } };
  return { valor: tituloSemMarca(ctx.titulo, ctx.marcas, ctx.max), modeloBusca: { origem: 'titulo', buscas: [] } };
}

/** Troca (ou inclui) o MODEL. Sai sem `value_id`: o valor é texto novo. */
export function aplicarModelo(attrs: AtributoML[], valor: string): AtributoML[] {
  if (!valor.trim()) return attrs; // título só de marca: não grava MODEL vazio (Fable)
  const novo = { id: 'MODEL', value_name: valor };
  return attrs.some((a) => a.id === 'MODEL') ? attrs.map((a) => (a.id === 'MODEL' ? novo : a)) : [...attrs, novo];
}

// ── Chips da Revisão ────────────────────────────────────────────────────────────────────────────

/** Palavras da busca que podem entrar no Modelo (sem ligação, sem proibidas). */
function palavrasUteis(busca: string, ctx: ContextoModelo): string[] {
  return palavras(busca).filter((p) => ehTermo(p) && !motivoPalavra(p, ctx));
}

export type EstadoBusca = { estado: 'no_modelo' } | { estado: 'disponivel' } | { estado: 'bloqueada'; motivo: string };

export function estadoBusca(valor: string, busca: string, ctx: ContextoModelo): EstadoBusca {
  const uteis = palavrasUteis(busca, ctx);
  if (uteis.length === 0) {
    const noTitulo = palavras(busca).some((p) => ehTermo(p) && motivoPalavra(p, ctx)?.endsWith('já está no título'));
    return { estado: 'bloqueada', motivo: noTitulo ? 'Já está no título' : 'Só tem marca, cor ou medida' };
  }
  const atuais = new Set(palavras(valor).map(norm));
  const novas = uteis.filter((p) => !atuais.has(norm(p)));
  if (novas.length === 0) return { estado: 'no_modelo' };
  const junto = [...palavras(valor), ...novas];
  if (contarTermos(junto) > MODELO_MAX_TERMOS) return { estado: 'bloqueada', motivo: `Passaria de ${MODELO_MAX_TERMOS} termos` };
  if (junto.join(' ').length > ctx.max) return { estado: 'bloqueada', motivo: `Passaria de ${ctx.max} caracteres` };
  return { estado: 'disponivel' };
}

/** Clique no chip: adiciona as palavras novas, ou remove as da busca se ela já está no Modelo. */
export function alternarBusca(valor: string, busca: string, ctx: ContextoModelo): { valor: string } | { motivo: string } {
  const e = estadoBusca(valor, busca, ctx);
  if (e.estado === 'bloqueada') return { motivo: e.motivo };
  const uteis = palavrasUteis(busca, ctx);
  if (e.estado === 'no_modelo') {
    const tirar = new Set(uteis.map(norm));
    return { valor: semLigacaoNasPontas(palavras(valor).filter((p) => !tirar.has(norm(p)))).join(' ') };
  }
  const atuais = new Set(palavras(valor).map(norm));
  return { valor: [...palavras(valor), ...uteis.filter((p) => !atuais.has(norm(p))).map(capitalizar)].join(' ') };
}

// ── process-familia ─────────────────────────────────────────────────────────────────────────────

/** Marcas que não podem estar no Modelo: as informadas + o BRAND/MANUFACTURER que vai ao ML. */
export function marcasProibidas(attrs: { id: string; value_name?: string | null }[], extras: ContextoModelo['marcas']): string[] {
  const doAnuncio = attrs.filter((a) => a.id === 'BRAND' || a.id === 'MANUFACTURER').map((a) => a.value_name);
  return [...new Set([...extras, ...doAnuncio].filter((m): m is string => !!m?.trim()))];
}

/** Decide o Modelo no processamento (CREATE). `modeloBusca`: undefined = preservar a coluna
 *  (schema não lido); null = categoria sem Modelo editável (limpa); objeto = gravar. */
export async function resolverModeloDaFamilia(
  a: {
    schema: AtributoSchema[] | null; atributos: AtributoML[]; titulo: string; nome: string; descricao?: string;
    marcas: ContextoModelo['marcas'];
    /** `travado`: algum item já foi ao ML (CREATE parcial) — o Modelo não pode mudar (PARENT_PK). */
    anterior: { atributos: AtributoML[] | null; modeloBusca: ModeloBusca | null; mesmaCategoria: boolean; travado?: boolean };
  },
  deps: { buscas: () => Promise<string[]>; llm: LlmModelo },
): Promise<{ atributos: AtributoML[]; modeloBusca: ModeloBusca | null | undefined }> {
  if (a.anterior.travado) {
    // Entrada inteira (value_id incluso), ou nenhuma se o 1º item saiu sem MODEL (Codex r5).
    // Linha nova (re-ingest, atributos null): não se sabe o que foi enviado → mantém o calculado (Fable).
    if (!a.anterior.atributos) return { atributos: a.atributos, modeloBusca: undefined };
    const enviado = a.anterior.atributos.find((x) => x.id === 'MODEL');
    const resto = a.atributos.filter((x) => x.id !== 'MODEL');
    return { atributos: enviado ? [...resto, enviado] : resto, modeloBusca: undefined };
  }
  // Schema vazio = leitura falhou (lerSchemaAtributos devolve [] em erro HTTP): conta como não lido.
  if (!a.schema || a.schema.length === 0) {
    // Sem schema não dá para decidir; mantém o Modelo já gravado (senão o reprocessamento voltaria ao nome
    // do ERP que montarAtributos* põe no MODEL) e preserva a coluna (revisão Codex).
    const anterior = a.anterior.modeloBusca && a.anterior.mesmaCategoria
      ? a.anterior.atributos?.find((x) => x.id === 'MODEL')?.value_name : undefined;
    return { atributos: anterior ? aplicarModelo(a.atributos, anterior) : a.atributos, modeloBusca: undefined };
  }
  const max = limiteModelo(a.schema);
  if (max == null) return { atributos: a.atributos, modeloBusca: null };
  const doOperador = a.anterior.modeloBusca?.origem === 'operador' && a.anterior.mesmaCategoria
    ? a.anterior.atributos?.find((x) => x.id === 'MODEL')?.value_name : undefined;
  if (doOperador) return { atributos: aplicarModelo(a.atributos, doOperador), modeloBusca: { ...a.anterior.modeloBusca!, max } };
  const ctx = { titulo: a.titulo, marcas: marcasProibidas(a.atributos, a.marcas), max };
  const buscas = await deps.buscas().catch(() => []);
  const r = await gerarModeloBusca({ nome: a.nome, descricao: a.descricao, titulo: a.titulo, buscas }, ctx, deps.llm);
  return { atributos: aplicarModelo(a.atributos, r.valor), modeloBusca: { ...r.modeloBusca, max } };
}

// ── Publicação ──────────────────────────────────────────────────────────────────────────────────

/** Decisão 10: revalida contra o título de agora (o operador pode ter editado o título depois).
 *  Sem `modelo_busca` (família de antes do ADR-0216) ou origem 'titulo', não mexe. */
export function modeloParaPublicar(attrs: AtributoML[], mb: ModeloBusca | null | undefined, ctx: ContextoModelo): AtributoML[] {
  if (!mb || mb.origem === 'titulo') return attrs;
  const atual = attrs.find((a) => a.id === 'MODEL')?.value_name;
  if (!atual || errosModelo(atual, ctx).length === 0) return attrs;
  const limpo = limparModelo(atual, ctx);
  const valor = errosModelo(limpo, ctx).length === 0 ? limpo : tituloSemMarca(ctx.titulo, ctx.marcas, ctx.max);
  console.warn('modelo_busca_ajustado_na_publicacao', { de: atual, para: valor });
  return aplicarModelo(attrs, valor);
}
