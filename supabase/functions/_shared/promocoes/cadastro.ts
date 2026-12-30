// ADR-0170 — liga um anúncio da promoção à variação do cadastro. Mesma cadeia do custo vigente
// (_shared/faturamento/custo-vigente.ts: variação → anúncio → GTIN → código) com o vínculo de item
// filho UP na frente. Desempate: linha COM custo vence linha sem custo; entre iguais, a mais recente
// (ADR-0108). Diferença intencional: "anúncio" só resolve anúncio de cor única (o financeiro resolve
// uma venda; aqui cada cor precisa do próprio custo). Puro.
// ponytail: cópia enxuta — o custo-vigente devolve só o custo e é amarrado por paridade ao front;
// aqui precisamos de piso/origem/dimensões/cor.
import type { PisoPlanilha } from '../preco/tipo-piso.ts';
import { normGtin } from '../faturamento/venda.ts';
import { dimensoesValidas } from '../ml/pacote.ts';
import { centavosExatos, round2 } from '../dinheiro.ts';
import type { CadastroVariacao, MotivoKit, Origem } from './tipos.ts';

export interface LinhaVariacao {
  id: string; custo: unknown; preco: unknown; cor: string | null; codigo: string | null; gtin: string | null;
  ml_variation_id: string | number | null; peso_gramas: unknown; altura_cm: unknown; largura_cm: unknown;
  comprimento_cm: unknown; atualizado_em: unknown;
  familias: LinhaFamilia | LinhaFamilia[] | null;
}
type LinhaFamilia = {
  ml_item_id: string | null; origem: string | null; kit_multiplicador?: number | null;
  codigo_pai?: string | null; kit_base_codigo_pai?: string | null; id?: string; criado_em?: string | null;
};
export interface LinhaItemUp { item_externo_id: string; variacao_id: string }

export interface Cadastro {
  porId: Map<string, CadastroVariacao>;
  porItemUp: Map<string, string>;
  porVariacaoMl: Map<string, CadastroVariacao>;
  porCodigo: Map<string, CadastroVariacao>;
  porGtin: Map<string, CadastroVariacao>;
  porItem: Map<string, CadastroVariacao[]>;
  /** Kit Virtual (ml_item_id do kit) → cadastro composto, motivo, ou null (peça fora do cadastro). */
  porKitVirtual: Map<string, CadastroVariacao | MotivoKit | null>;
  /** User Product do kit → ml_item_id do kit: o anúncio de catálogo do kit compartilha o UP. */
  kitPorUp: Map<string, string>;
  /** Significado do PRECO da planilha na org (ADR-0212): `piso` é líquido mínimo ou preço mínimo de venda. */
  modo: PisoPlanilha;
}

const numOuNull = (x: unknown): number | null => {
  const n = Number(x);
  return x == null || x === '' || !Number.isFinite(n) ? null : n;
};
const instante = (x: unknown): number => {
  const t = typeof x === 'string' ? Date.parse(x) : NaN;
  return Number.isFinite(t) ? t : -Infinity;
};

/** Kit com variação: código do SKU do kit → peças (código da variação base e quantidade). */
export type ComposicaoKit = Map<string, { codigo: string; quantidade: number }[]>;
/** Kit Virtual: ml_item_id do kit → UP do kit e peças (PAI + código da variação e quantidade). Emenda ADR-0154 2026-12-16. */
export type ComposicaoKitVirtual = Map<string, {
  user_product_id: string | null; pecas: { codigo_pai: string; codigo: string; quantidade: number }[];
}>;
/** Toda família da org (com ou sem variação): define a família vigente de cada PAI. */
export interface LinhaFamiliaPai { id: string; codigo_pai: string | null; criado_em: string | null }

export function montarCadastro(
  variacoes: LinhaVariacao[], itensUp: LinhaItemUp[], modo: PisoPlanilha = 'liquido', composicao: ComposicaoKit = new Map(),
  kitsVirtuais: ComposicaoKitVirtual = new Map(), familias: LinhaFamiliaPai[] = [],
  conteudos: ReadonlyMap<string, number> = new Map(),
): Cadastro {
  const c: Cadastro = {
    porId: new Map(), porItemUp: new Map(), porVariacaoMl: new Map(),
    porCodigo: new Map(), porGtin: new Map(), porItem: new Map(), porKitVirtual: new Map(), kitPorUp: new Map(), modo,
  };
  const quando = new Map<CadastroVariacao, number>();
  // Mesmo anúncio subido em vários lotes = várias linhas do mesmo código: conta como uma cor só.
  const doItem = new Map<string, Map<string, CadastroVariacao>>();
  const recente = (m: Map<string, CadastroVariacao>, k: string, val: CadastroVariacao) => {
    const atual = m.get(k);
    const vence = !atual
      || (val.custo != null && atual.custo == null)
      || ((val.custo != null) === (atual.custo != null) && quando.get(val)! > quando.get(atual)!);
    if (vence) m.set(k, val);
  };

  // Kit criado no PubliAI (kit_base_codigo_pai): a criação grava o PREÇO DE VENDA em variacoes.preco.
  // Base reenviada em vários lotes: vale só a família mais recente (como estoque/kit.ts). `criado_em` comparado
  // como texto ISO do PostgREST (mantém os microssegundos que o Date.parse perde); id desempata.
  type PorFamilia = { fam: string; m: Map<string, CadastroVariacao> };
  const maisNova = (idx: Map<string, PorFamilia>, chave: string, fam: string, k: string, val: CadastroVariacao) => {
    const atual = idx.get(chave);
    if (!atual || fam > atual.fam) idx.set(chave, { fam, m: new Map([[k, val]]) });
    else if (fam === atual.fam) recente(atual.m, k, val);
  };
  const basePorPai = new Map<string, PorFamilia>();
  const kitsPubliai: { val: CadastroVariacao; base: string }[] = [];
  const exato = new Map<string, PorFamilia>();

  for (const r of variacoes) {
    const fam = Array.isArray(r.familias) ? r.familias[0] : r.familias;
    const custo = numOuNull(r.custo);
    const preco = numOuNull(r.preco);
    const origem: Origem = fam?.origem === 'nacional' || fam?.origem === 'importado' ? fam.origem : null;
    const altura = numOuNull(r.altura_cm), largura = numOuNull(r.largura_cm);
    const comprimento = numOuNull(r.comprimento_cm), peso = numOuNull(r.peso_gramas);
    const dimOk = [altura, largura, comprimento, peso].every((n) => n != null && n > 0);
    const val: CadastroVariacao = {
      variacao_id: r.id,
      custo: custo != null && custo > 0 ? custo : null,
      piso: preco != null && preco > 0 ? preco : null,
      origem,
      cor: r.cor,
      codigo: r.codigo,
      dim: dimOk ? { altura_cm: altura!, largura_cm: largura!, comprimento_cm: comprimento!, peso_gramas: peso! } : null,
      kit: Number(fam?.kit_multiplicador) >= 2 ? Number(fam!.kit_multiplicador) : 1,
      ml_item_id: fam?.ml_item_id ?? null,
    };
    if (val.kit > 1 && fam?.kit_base_codigo_pai) val.conteudo_base = conteudos.get(fam.kit_base_codigo_pai.trim()) ?? null;
    quando.set(val, instante(r.atualizado_em));
    const famChave = `${fam?.criado_em ?? ''}|${fam?.id ?? ''}`;
    const cod = r.codigo?.trim() || `id:${r.id}`;
    if (val.kit > 1 && fam?.kit_base_codigo_pai) kitsPubliai.push({ val, base: fam.kit_base_codigo_pai.trim() });
    else if (val.kit === 1 && fam?.codigo_pai) maisNova(basePorPai, fam.codigo_pai.trim(), famChave, cod, val);
    if (r.codigo?.trim()) maisNova(exato, cod, famChave, cod, val);
    c.porId.set(r.id, val);
    if (r.ml_variation_id != null) recente(c.porVariacaoMl, String(r.ml_variation_id), val);
    if (r.codigo) recente(c.porCodigo, normGtin(r.codigo.trim()), val);
    if (r.gtin) recente(c.porGtin, normGtin(r.gtin.trim()), val);
    if (fam?.ml_item_id) {
      const m = doItem.get(fam.ml_item_id) ?? new Map<string, CadastroVariacao>();
      recente(m, r.codigo ? normGtin(r.codigo.trim()) : `id:${r.id}`, val);
      doItem.set(fam.ml_item_id, m);
    }
  }
  // ADR-0212 item 6: mínimo do kit de N = N × PRECO da base (mesma cor; sem casar a cor, só se todas
  // as cores da base têm o mesmo PRECO). Sem base ou sem PRECO → null (⚪), nunca o preço de venda.
  for (const { val, base } of kitsPubliai) {
    const cores = [...(basePorPai.get(base)?.m.values() ?? [])];
    const norm = (s: string | null) => (s ?? '').trim().toLowerCase();
    const mesmaCor = cores.filter((b) => norm(b.cor) === norm(val.cor));
    const precos = new Set(cores.map((b) => b.piso));
    const unit = mesmaCor.length === 1 ? mesmaCor[0].piso : precos.size === 1 ? [...precos][0] : null;
    val.piso = unit == null ? null : Math.round(unit * val.kit * 100) / 100;
  }
  // Kit com variação (kits_variacao): mínimo = Σ quantidade × PRECO de cada peça; peça sem PRECO → null.
  // Código exato (sem normGtin): zeros à esquerda distinguem SKUs na planilha.
  const pecas = new Map([...composicao].map(([k, p]) => [k.trim(), p]));
  for (const val of c.porId.values()) {
    const p = val.codigo ? pecas.get(val.codigo.trim()) : undefined;
    if (!p?.length) continue;
    const unit = p.map((x) => (exato.get(x.codigo.trim())?.m.get(x.codigo.trim())?.piso ?? null));
    val.piso = unit.some((u) => u == null) ? null
      : Math.round(p.reduce((s, x, i) => s + x.quantidade * unit[i]!, 0) * 100) / 100;
  }
  // Kit Virtual (emenda ADR-0154 2026-12-16): o anúncio herda GTIN/SKU da peça principal; sem isto casava a peça 0.
  // Família vigente do PAI entre TODAS as famílias (sem variação ou reenviada como kit também): se não for a
  // família onde o código está, a peça fica sem cadastro — nunca o custo de uma família antiga (Astra rodada 3).
  const vigente = new Map<string, string>();
  for (const f of familias) {
    const pai = f.codigo_pai?.trim();
    const chave = `${f.criado_em ?? ''}|${f.id}`;
    if (pai && chave > (vigente.get(pai) ?? '')) vigente.set(pai, chave);
  }
  for (const [item, { user_product_id: up, pecas: p }] of kitsVirtuais) {
    // Dois kits no mesmo UP (refeito com composição diferente): ambíguo → o UP fica sem cadastro (Fable final).
    if (up) c.kitPorUp.set(up, c.kitPorUp.has(up) && c.kitPorUp.get(up) !== item ? '' : item);
    const k = kitVirtual(item, p.map((x) => {
      const pai = x.codigo_pai.trim(), cod = x.codigo.trim();
      // Peça = (PAI, código) na família VIGENTE do PAI (SKU solto existe em famílias diferentes; código que saiu
      // do PAI reenviado → sem cadastro). `basePorPai` só tem família que não é kit: peça que é kit vinculado
      // usaria o custo gravado no kit, que não acompanha a base (ADR-0151) → sem cadastro, nunca otimista.
      const b = pai && cod ? basePorPai.get(pai) : undefined;
      // Com famílias lidas, PAI fora da leitura também é sem cadastro (só os testes antigos não passam famílias).
      const atual = !b || (familias.length === 0 ? true : vigente.get(pai) === b.fam);
      return { q: x.quantidade, v: atual ? b?.m.get(cod) : undefined };
    }));
    c.porKitVirtual.set(item, k);
    if (k && typeof k !== 'string') c.porId.set(k.variacao_id, k);
  }
  for (const [item, m] of doItem) c.porItem.set(item, [...m.values()]);
  for (const u of itensUp) c.porItemUp.set(u.item_externo_id, u.variacao_id);
  return c;
}

/** Σ quantidade × peça; campo de peça faltante → nulo no kit; peça fora do cadastro → null; sem medidas → motivo. */
function kitVirtual(item: string, pecas: { q: number; v: CadastroVariacao | undefined }[]): CadastroVariacao | MotivoKit | null {
  // O kit tem 2 a 6 peças (schema); menos que 2 = leitura incompleta → sem cadastro, nunca soma parcial.
  if (pecas.length < 2 || pecas.some((p) => !p.v || !Number.isInteger(p.q) || p.q < 1)) return null;
  const ps = pecas as { q: number; v: CadastroVariacao }[];
  const soma = (f: (v: CadastroVariacao) => number | null) =>
    ps.some((p) => f(p.v) == null) ? null : ps.reduce((s, p) => s + p.q * f(p.v)!, 0);
  // Medida que o ML recusaria (placeholder 0,1 cm) viraria o pacote padrão de 300 g na cotação: recusa a peça.
  if (ps.some((p) => !p.v.dim || !dimensoesValidas(p.v.dim))) return 'kit_sem_dimensao';
  const origens = new Set(ps.map((p) => p.v.origem));
  return {
    variacao_id: `kit_virtual:${item}`,
    // Custo sem escala fixa (dinheiro.ts): não arredonda. Piso somado em centavos por peça (sem resíduo de float).
    custo: soma((v) => v.custo),
    piso: ps.some((p) => p.v.piso == null) ? null : ps.reduce((s, p) => s + p.q * centavosExatos(p.v.piso)!, 0) / 100,
    origem: origens.size === 1 ? [...origens][0] : null,
    cor: null, codigo: null, kit: 1, ml_item_id: item,
    // ponytail: estimativa conservadora (empilha as peças); conferir contra o frete real das vendas de kit.
    dim: {
      // Arredonda para CIMA: a cotação do ML usa inteiros e o arredondamento comum subestimaria o pacote.
      peso_gramas: Math.ceil(round2(soma((v) => v.dim!.peso_gramas)!)), altura_cm: Math.ceil(round2(soma((v) => v.dim!.altura_cm)!)),
      largura_cm: Math.ceil(Math.max(...ps.map((p) => p.v.dim!.largura_cm!))),
      comprimento_cm: Math.ceil(Math.max(...ps.map((p) => p.v.dim!.comprimento_cm!))),
    },
  };
}

/** Anúncio do Kit Virtual: o próprio item do kit ou qualquer anúncio do mesmo User Product (par de catálogo). */
function kitDoAnuncio(c: Cadastro, q: { item_id: string; user_product_id?: string | null }): string | undefined {
  if (c.porKitVirtual.has(q.item_id)) return q.item_id;
  return q.user_product_id != null && c.kitPorUp.has(q.user_product_id) ? c.kitPorUp.get(q.user_product_id) : undefined;
}

export function resolverCor(
  c: Cadastro,
  q: { item_id: string; variation_id: number | null; sku: string | null; gtin: string | null; user_product_id?: string | null },
): CadastroVariacao | null {
  const kit = kitDoAnuncio(c, q);
  if (kit != null) {
    const k = c.porKitVirtual.get(kit);
    return k && typeof k !== 'string' ? k : null;
  }
  const up = c.porItemUp.get(q.item_id);
  if (up && c.porId.has(up)) return c.porId.get(up)!;
  if (q.variation_id != null) {
    const r = c.porVariacaoMl.get(String(q.variation_id));
    if (r) return r;
  }
  const doItem = c.porItem.get(q.item_id);
  if (doItem && doItem.length === 1) return doItem[0];
  if (q.gtin) {
    const r = c.porGtin.get(normGtin(q.gtin.trim()));
    if (r) return r;
  }
  if (q.sku) {
    const r = c.porCodigo.get(normGtin(q.sku.trim()));
    if (r) return r;
  }
  return null;
}

const centavos = (x: number | null) => (x == null ? null : Math.round(x * 100));
const mesmoPacote = (a: CadastroVariacao, b: CadastroVariacao) =>
  a.origem === b.origem && centavos(a.custo) === centavos(b.custo)
  && JSON.stringify(a.dim && Object.values(a.dim).map(centavos)) === JSON.stringify(b.dim && Object.values(b.dim).map(centavos));

/**
 * Leva a variação a `n` unidades (ADR-0151). Kit próprio já nasce multiplicado no cadastro — nunca
 * multiplica de novo; unidade avulsa num anúncio de N escala custo/piso/peso/altura por N (D-4:
 * largura e comprimento seguem a base). Kit sem medidas não cota frete padrão (o ML cobra a maior).
 */
function paraPack(v: CadastroVariacao, n: number): CadastroVariacao | MotivoKit {
  if (v.kit === n) return n > 1 && !v.dim ? 'kit_sem_dimensao' : v;
  if (v.kit !== 1) return 'kit_divergente';
  if (!v.dim) return 'kit_sem_dimensao';
  const x = (y: number | null) => (y == null ? null : Math.round(y * n * 100) / 100);
  return {
    ...v, kit: n, custo: x(v.custo), piso: x(v.piso),
    dim: { ...v.dim, altura_cm: v.dim.altura_cm! * n, peso_gramas: v.dim.peso_gramas! * n }, // montarCadastro só cria dim com os 4 > 0
  };
}

type Lado = { v: CadastroVariacao; p: CadastroVariacao | MotivoKit };

/** Duas leituras do mesmo anúncio no pacote de `n`: precisam bater; empate vai para o cadastro nativo do pacote. */
function combinar(a: Lado, b: Lado, n: number): Lado | MotivoKit {
  if (typeof a.p === 'string' || typeof b.p === 'string') {
    // Um lado inválido: só serve o outro se ele já for o cadastro daquele pacote, completo.
    if (typeof b.p !== 'string' && b.v.kit === n) return b;
    if (typeof a.p !== 'string' && a.v.kit === n) return a;
    return (typeof a.p === 'string' ? a.p : b.p) as MotivoKit;
  }
  if (!mesmoPacote(a.p, b.p)) return 'kit_ambiguo';
  return b.v.kit === n && a.v.kit !== n ? b : a;
}

/**
 * resolverCor + nº de unidades do anúncio (`UNITS_PER_PACK`; null = o ML não informa → vale o cadastro).
 * O kit publica o GTIN da unidade (ADR-0151), então o GTIN casa a base mesmo quando o SKU ou o vínculo
 * apontam o kit próprio: com pacote, todo cadastro que o SKU e o GTIN casam precisa dar o mesmo custo,
 * medidas e origem que o resolvido — senão é ambíguo e nada é chutado. Consequência aceita: custo da base
 * reajustado sem refletir no kit (ADR-0151 não propaga) deixa o kit ⚪ até o cadastro ser alinhado.
 * `formatoKit` (SALE_FORMAT=Kit) sem quantidade e sem cadastro de kit → ⚪.
 *
 * Emenda 2026-10-20: no anúncio **próprio** da variação (ml_item_id da família, item filho UP dela, a própria
 * ml_variation_id, ou o par normal/catálogo — `relacionados` — de um desses) o custo cadastrado já é o do que o
 * anúncio vende (a planilha traz o custo do pacote inteiro): cadastro sem kit próprio nunca escala ali.
 *
 * Emenda 2026-12-30: em categoria só com "Pack", o kit que o PubliAI publica declara o conteúdo (4 caixas de 12 lápis
 * = 48). No anúncio próprio do kit (fora de SALE_FORMAT=Kit), `UNITS_PER_PACK` = conteúdo da base × N é o próprio kit de N; outro número diverge.
 */
export function resolverPack(
  c: Cadastro,
  q: { item_id: string; variation_id: number | null; sku: string | null; gtin: string | null; user_product_id?: string | null },
  unidadesMl: number | null,
  formatoKit = false,
  relacionados: readonly (string | { id: string; variation_id: number })[] = [],
): CadastroVariacao | MotivoKit | null {
  // Kit Virtual nunca passa pela cadeia GTIN/SKU nem pela lógica de pacote (o ML não manda UNITS_PER_PACK nele).
  // O par de catálogo do kit é achado pelo User Product, não por item_relations (relação pode ser múltipla ou de
  // mão única: Astra rodada 3).
  const kit = kitDoAnuncio(c, q); // '' = UP ambíguo → sem cadastro (nunca a cadeia comum)
  if (kit != null) return c.porKitVirtual.get(kit) ?? null;
  const r = resolverCor(c, q);
  if (!r) return null;
  // Par por variação (Legacy): o relacionado tem que ser o anúncio da família E a variação exata deste cadastro.
  const ehProprio = (v: CadastroVariacao) => [q.item_id, ...relacionados].some((x) => (typeof x === 'string'
    ? x === v.ml_item_id || c.porItemUp.get(x) === v.variacao_id
    : x.id === v.ml_item_id && c.porVariacaoMl.get(String(x.variation_id)) === v))
    || (q.variation_id != null && c.porVariacaoMl.get(String(q.variation_id)) === v);
  const casa = (m: Map<string, CadastroVariacao>, k: string | null) => (k ? m.get(normGtin(k.trim())) : undefined);
  const outros = [...new Set([casa(c.porCodigo, q.sku), casa(c.porGtin, q.gtin)])]
    .filter((o): o is CadastroVariacao => o != null && o !== r);
  // Pelo vínculo também: no par de catálogo o GTIN casa a base e o SKU pode faltar. SALE_FORMAT=Kit conta unidades de
  // venda, não conteúdo: ali a conta não se aplica.
  const vinculados = [q.item_id, ...relacionados].flatMap((x) => {
    const v = typeof x === 'string' ? c.porId.get(c.porItemUp.get(x) ?? '') : c.porVariacaoMl.get(String(x.variation_id));
    return [...(v ? [v] : []), ...(typeof x === 'string' ? c.porItem.get(x) ?? [] : [])];
  });
  const kitProprio = formatoKit ? undefined : [r, ...outros, ...vinculados].find((v) => v.kit > 1 && (v.conteudo_base ?? 1) > 1
    && unidadesMl === v.kit * v.conteudo_base! && ehProprio(v));
  if (kitProprio && kitProprio !== r && !outros.includes(kitProprio)) outros.push(kitProprio);
  const unidades = kitProprio ? kitProprio.kit : unidadesMl;
  // Não escala, mas pacote sem medidas segue recusado: o frete sairia do pacote padrão (adendo ADR-0170).
  if (r.kit === 1 && ehProprio(r)) return ((unidades ?? 1) > 1 || formatoKit) && !r.dim ? 'kit_sem_dimensao' : r;
  const n = unidades ?? Math.max(r.kit, ...outros.map((o) => o.kit));
  // Fora de pacote a cadeia do resolverCor vale como sempre (ADR-0108).
  if (n === 1) return r.kit !== 1 || (unidades == null && formatoKit) ? 'kit_divergente' : r;
  let atual: Lado = { v: r, p: paraPack(r, n) };
  for (const o of outros) {
    const x = combinar(atual, { v: o, p: paraPack(o, n) }, n);
    if (typeof x === 'string') return x;
    atual = x;
  }
  return atual.p;
}
