// ADR-0170 — leitura das promoções do ML. SÓ GET: este arquivo não tem nenhum outro verbo HTTP.
import type { ItemML, ItemPromocaoML, PromocaoML, VariacaoML } from './tipos.ts';
import { caminhoMultiget, comoEnvelopeAntigo } from '../ml/multiget.ts';

type Obj = Record<string, unknown>;
export type GetJson = (path: string) => Promise<unknown>;
export class SemAcessoPromocoes extends Error {}
export const TIPOS_CUPOM = new Set(['SELLER_COUPON_CAMPAIGN']);

const API = 'https://api.mercadolibre.com';
const LIMITE = 50;
const ATRIBUTOS_ITEM = 'id,title,thumbnail,secure_thumbnail,permalink,listing_type_id,category_id,seller_custom_field,attributes,variations,catalog_listing,item_relations,date_created,user_product_id';

const num = (x: unknown): number | null => {
  const n = Number(x);
  return x == null || x === '' || !Number.isFinite(n) ? null : n;
};
const str = (x: unknown): string | null => (typeof x === 'string' && x !== '' ? x : null);
const lista = (x: unknown): Obj[] => (Array.isArray(x) ? (x as Obj[]) : []);
const atributo = (attrs: unknown, id: string): string | null => str(lista(attrs).find((a) => a.id === id)?.value_name);

const unidades = (x: string | null): number | null => {
  const n = Number(x);
  return x != null && Number.isInteger(n) && n >= 1 ? n : null;
};

// 409 "internal capacity constraints", 429 e 5xx do ML são transitórios (01/12/2026: convites da Relâmpago sem faixa).
const TRANSITORIO = new Set([409, 429, 500, 502, 503, 504]);
const TENTATIVAS = 3;
const pausa = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function criarGetJson(token: string, f: typeof fetch = fetch, esperar = pausa): GetJson {
  return async (path) => {
    const rota = path.split('?')[0];
    for (let i = 1; ; i++) {
      const r = await f(`${API}${path}`, { method: 'GET', headers: { Authorization: `Bearer ${token}` } });
      if (r.status === 401 || r.status === 403) throw new SemAcessoPromocoes(`ML ${r.status} em ${rota}`);
      if (r.ok) return r.json();
      if (!TRANSITORIO.has(r.status) || i === TENTATIVAS) throw new Error(`ML ${r.status} em ${rota}`);
      await r.body?.cancel();
      await esperar(1000 * i);
    }
  };
}

export function normalizarPromocao(raw: Obj): PromocaoML | null {
  const id = str(raw.id);
  if (!id) return null;
  return {
    id, tipo: str(raw.type) ?? 'DESCONHECIDO', nome: str(raw.name), status: str(raw.status) ?? 'desconhecido',
    inicio: str(raw.start_date), fim: str(raw.finish_date), prazo_adesao: str(raw.deadline_date),
    beneficios: raw.benefits && typeof raw.benefits === 'object' ? (raw.benefits as Obj) : null,
    bruto: raw,
  };
}

export function normalizarItemPromocao(raw: Obj): ItemPromocaoML | null {
  const id = str(raw.id);
  if (!id) return null;
  const stock = raw.stock && typeof raw.stock === 'object' ? (raw.stock as Obj) : null;
  return {
    ml_item_id: id, status: str(raw.status) ?? 'desconhecido',
    preco_original: num(raw.original_price), preco_promo: num(raw.price),
    preco_min: num(raw.min_discounted_price), preco_max: num(raw.max_discounted_price),
    preco_sugerido: num(raw.suggested_discounted_price),
    ml_pct: num(raw.meli_percentage), vendedor_pct: num(raw.seller_percentage),
    estoque_min: num(stock?.min), estoque_max: num(stock?.max),
  };
}

export function normalizarItemML(raw: Obj): ItemML {
  const variacoes: VariacaoML[] = lista(raw.variations)
    .map((v) => ({
      variation_id: Number(v.id),
      cor: atributo(v.attribute_combinations, 'COLOR'),
      sku: str(v.seller_custom_field) ?? atributo(v.attributes, 'SELLER_SKU'),
      gtin: atributo(v.attributes, 'GTIN'),
      unidades: unidades(atributo(v.attributes, 'UNITS_PER_PACK')),
      user_product_id: str(v.user_product_id),
    }))
    .filter((v) => Number.isFinite(v.variation_id));
  return {
    id: String(raw.id), titulo: str(raw.title), criado_em: str(raw.date_created),
    thumbnail: (str(raw.secure_thumbnail) ?? str(raw.thumbnail))?.replace(/^http:\/\//, 'https://') ?? null, permalink: str(raw.permalink),
    listing_type_id: str(raw.listing_type_id), categoria: str(raw.category_id),
    sku: str(raw.seller_custom_field) ?? atributo(raw.attributes, 'SELLER_SKU'),
    gtin: atributo(raw.attributes, 'GTIN'),
    unidades: unidades(atributo(raw.attributes, 'UNITS_PER_PACK')),
    formato_kit: atributo(raw.attributes, 'SALE_FORMAT')?.toLowerCase() === 'kit',
    variacoes,
    catalogo: raw.catalog_listing === true,
    user_product_id: str(raw.user_product_id),
    // Relação por variação (Legacy) não é o par do User Product: o catálogo cobre uma variação só.
    relacionados: lista(raw.item_relations).filter((r) => r.variation_id == null).map((r) => str(r.id))
      .filter((x): x is string => x != null),
    relacoesVariacao: lista(raw.item_relations)
      .map((r) => ({ id: str(r.id), variation_id: Number(r.variation_id) }))
      .filter((r): r is { id: string; variation_id: number } => r.id != null && Number.isSafeInteger(r.variation_id) && r.variation_id > 0),
  };
}

export async function listarPromocoes(get: GetJson, mlUserId: string): Promise<PromocaoML[]> {
  const out: PromocaoML[] = [];
  let lidos = 0;
  for (let offset = 0; offset < 10_000; offset += LIMITE) {
    const r = (await get(`/seller-promotions/users/${mlUserId}?app_version=v2&limit=${LIMITE}&offset=${offset}`)) as Obj;
    const res = lista(r.results);
    lidos += res.length;
    for (const x of res) {
      const p = normalizarPromocao(x);
      if (p) out.push(p);
    }
    if (res.length < LIMITE) {
      const total = num(r.paging && typeof r.paging === 'object' ? (r.paging as Obj).total : null);
      if (total != null && lidos < total) throw new Error(`promoções do usuário ${mlUserId}: lidas ${lidos} de ${total}`);
      return out;
    }
  }
  throw new Error(`paginação das promoções do usuário ${mlUserId} não terminou em 10000 registros`);
}

export async function listarItensPromocao(get: GetJson, p: PromocaoML): Promise<ItemPromocaoML[]> {
  const out: ItemPromocaoML[] = [];
  const base = `/seller-promotions/promotions/${encodeURIComponent(p.id)}/items?promotion_type=${encodeURIComponent(p.tipo)}&app_version=v2&limit=${LIMITE}`;
  let cursor: string | null = null;
  for (let pagina = 0; pagina < 400; pagina++) {
    const r = (await get(cursor ? `${base}&search_after=${encodeURIComponent(cursor)}` : base)) as Obj;
    const res = lista(r.results);
    for (const x of res) {
      const it = normalizarItemPromocao(x);
      if (it) out.push(it);
    }
    const paging = r.paging && typeof r.paging === 'object' ? (r.paging as Obj) : {};
    const prox = str(paging.searchAfter) ?? str(paging.search_after);
    if (!prox || res.length === 0 || prox === cursor) return out;
    cursor = prox;
  }
  throw new Error(`paginação dos itens da promoção ${p.id} não terminou em 400 páginas`);
}

export interface OfertaRelampago { preco_min: number | null; preco_max: number | null; preco_sugerido: number | null }

/** Visão por item (lista das promoções do anúncio): só ela traz max e sugerido da Relâmpago. */
export async function lerOfertaRelampago(get: GetJson, promocaoId: string, itemId: string): Promise<OfertaRelampago | null> {
  const da = lista(await get(`/seller-promotions/items/${encodeURIComponent(itemId)}?app_version=v2`))
    .filter((p) => p.id === promocaoId && p.type === 'LIGHTNING');
  // Uma oferta por horário: com um horário participando e outro convidado, a faixa é a do convite.
  const x = da.find((p) => p.status === 'candidate') ?? da[0];
  if (!x) return null;
  return { preco_min: num(x.min_discounted_price), preco_max: num(x.max_discounted_price), preco_sugerido: num(x.suggested_discounted_price) };
}

const STATUS_DESCOBERTA = new Set(['candidate', 'pending', 'started']);

/** Uma página do scan dos anúncios ativos da conta. Página vazia = fim (scrollId null). */
export async function listarAtivosPagina(get: GetJson, mlUserId: string, scrollId: string | null): Promise<{ ids: string[]; scrollId: string | null }> {
  const base = `/users/${mlUserId}/items/search?status=active&search_type=scan&limit=100`;
  const r = (await get(scrollId ? `${base}&scroll_id=${encodeURIComponent(scrollId)}` : base)) as Obj;
  const ids = Array.isArray(r.results) ? r.results.filter((x): x is string => typeof x === 'string') : [];
  return { ids, scrollId: ids.length ? str(r.scroll_id) : null };
}

/** Visão por anúncio: promoções com id (PRICE_DISCOUNT não tem) que não são cupom e estão abertas ou ativas. */
export async function promocoesDoAnuncio(get: GetJson, itemId: string): Promise<{ id: string; tipo: string }[]> {
  const out: { id: string; tipo: string }[] = [];
  for (const p of lista(await get(`/seller-promotions/items/${encodeURIComponent(itemId)}?app_version=v2`))) {
    const id = str(p.id), tipo = str(p.type);
    if (id && tipo && !TIPOS_CUPOM.has(tipo) && STATUS_DESCOBERTA.has(String(p.status))) out.push({ id, tipo });
  }
  return out;
}

/** Metadados de uma promoção fora da lista da conta. */
export async function lerPromocao(get: GetJson, id: string, tipo: string): Promise<PromocaoML | null> {
  const r = await get(`/seller-promotions/promotions/${encodeURIComponent(id)}?promotion_type=${encodeURIComponent(tipo)}&app_version=v2`);
  return r && typeof r === 'object' ? normalizarPromocao(r as Obj) : null;
}

export async function buscarItensML(get: GetJson, ids: string[]): Promise<Map<string, ItemML>> {
  const m = new Map<string, ItemML>();
  for (let i = 0; i < ids.length; i += 20) {
    const bloco = ids.slice(i, i + 20);
    const r = comoEnvelopeAntigo(await get(caminhoMultiget(bloco, ATRIBUTOS_ITEM, '&include_attributes=all')), bloco);
    for (const x of lista(r)) {
      if (x.code === 200 && x.body && typeof x.body === 'object') {
        const it = normalizarItemML(x.body as Obj);
        m.set(it.id, it);
      }
    }
  }
  return m;
}
