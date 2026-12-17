import type { MLVariacaoAtual, VariacaoUpdate, VariacaoNovaPut } from './atualizar.ts';
import { humanizarErroML } from './erro-ml.ts';
import { parseStatusML, type ItemMLStatus } from './status.ts';
import { caminhoMultiget, comoEnvelopeAntigo } from './multiget.ts';
import { ehFull } from './full.ts';
import type { AtributoItem } from '../canais/contrato.ts';

export interface ItemMLAtual {
  id: string;
  variations: MLVariacaoAtual[];
  pictures: string[];
  // ADR-0084: só preenchidos em item plano (sem variations) — usados pra repor
  // estoque/preço direto no corpo raiz em vez de um PUT de variations.
  price: number | null;
  availableQuantity: number | null;
  // Estado do anúncio no ML (lote #45): sem isto o UPDATE tentava escrever em anúncio
  // closed/deleted e o erro cru mandava "revise os atributos da categoria" — ver
  // `anuncio-atualizavel.ts`.
  status: string | null;
  subStatus: string[];
  // ADR-0104: o ML migra categorias para User Products sozinho, em anúncios já publicados.
  // Um item que era Legacy amanhece plano (`variations: []`) com family_name/family_id na raiz.
  // Sem estes campos o UPDATE não consegue distinguir "item plano do ADR-0084" de "família que
  // o ML acabou de migrar" — e a detecção de UP no UPDATE é 100% GET-ao-vivo (ADR-0088).
  familyId: string | null;
  familyName: string | null;
  sellerId: string | null;
  // ADR-0105: quando o ML DISSOLVE a família (fecha o item Legacy e cria N itens novos), o item
  // morto não guarda family_id/family_name nem ponteiro nenhum para o sucessor. O título é a única
  // âncora de busca que sobra (`?q=`), e a categoria filtra os candidatos.
  titulo: string | null;
  categoriaId: string | null;
  // ADR-0160: tags do item. `variations_migration_pending` prova que o UPtin ("preço por variação")
  // está em andamento — PUT nessa janela é aceito com 200 e perdido. Ver `anuncio-atualizavel.ts`.
  tags: string[];
  // ADR-0168: vendas no ML — critério de bloqueio do Remover em Publicados.
  soldQuantity: number | null;
  // ADR-0223: shipping.logistic_type — 'fulfillment' = Mercado Envios Full (ver full.ts).
  logisticType: string | null;
}

const SUB_STATUS_MORTO = new Set(['deleted', 'forbidden']);

/** Revisão Fable (17/12/2026): sem prazo, um fetch preso segurava a edge até o corte de 150 s e a reentrega repetia o
 *  PUT absoluto. Estourado, o fetch rejeita sem `status`: antes do PUT vira retry; depois, ambíguo (= escrito). */
const PRAZO_FETCH_ML_MS = 20_000;

export function itemJaExcluidoML(item: Pick<ItemMLAtual, 'subStatus'>): boolean {
  return item.subStatus.some((s) => SUB_STATUS_MORTO.has(s));
}

/** `retryAfter`: header do 429 (rodada 3, 17/12) — a saga UP espera esse tempo antes de repetir o envio recusado. */
function erroML(status: number, json: unknown, retryAfter?: string | null): Error {
  const e = new Error(humanizarErroML(status, json));
  (e as { status?: number }).status = status;
  if (retryAfter) (e as { retryAfter?: string }).retryAfter = retryAfter;
  return e;
}

// Extrai o value_name do atributo COLOR das attribute_combinations do ML (null se ausente).
export function corDaVariacaoML(attributeCombinations: unknown): string | null {
  if (!Array.isArray(attributeCombinations)) return null;
  for (const a of attributeCombinations) {
    if (a && typeof a === 'object' && (a as { id?: string }).id === 'COLOR') {
      const nome = (a as { value_name?: string | null }).value_name;
      return nome != null && nome !== '' ? nome : null;
    }
  }
  return null;
}

// Estado real do anúncio: ids + seller_custom_field + estoque de cada variação.
export async function buscarItemML(accessToken: string, itemId: string): Promise<ItemMLAtual> {
  const url = `https://api.mercadolibre.com/items/${itemId}`
    + '?attributes=id,variations,pictures,price,available_quantity,status,sub_status,sold_quantity'
    + ',family_id,family_name,seller_id,title,category_id,tags,shipping';
  const resp = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(PRAZO_FETCH_ML_MS) });
  const json = await resp.json();
  if (!resp.ok) throw erroML(resp.status, json);
  const variations = (json.variations ?? []).map((v: Record<string, unknown>) => ({
    id: v.id as string | number,
    seller_custom_field: (v.seller_custom_field as string | null) ?? null,
    available_quantity: (v.available_quantity as number) ?? 0,
    // IDs reais das fotos no item (o ML re-hospeda; diferem dos IDs de upload cacheados).
    picture_ids: ((v.picture_ids as string[] | undefined) ?? []).filter(Boolean),
    // Cor (COLOR) atual no ML — p/ só reenviar COLOR quando o nome muda (ADR-0062).
    cor: corDaVariacaoML(v.attribute_combinations),
    // Preço de venda vivo (para cor nova adotar em "somente estoque", ADR-0078 F1).
    price: (v.price as number | null | undefined) ?? null,
  }));
  const pictures = (json.pictures ?? [])
    .map((p: Record<string, unknown>) => p.id as string)
    .filter(Boolean);
  return {
    id: String(json.id),
    variations,
    pictures,
    price: (json.price as number | null | undefined) ?? null,
    availableQuantity: (json.available_quantity as number | null | undefined) ?? null,
    status: (json.status as string | null | undefined) ?? null,
    subStatus: Array.isArray(json.sub_status)
      ? (json.sub_status as unknown[]).filter((s): s is string => typeof s === 'string')
      : [],
    familyId: json.family_id != null ? String(json.family_id) : null,
    familyName: (json.family_name as string | null | undefined) ?? null,
    sellerId: json.seller_id != null ? String(json.seller_id) : null,
    titulo: (json.title as string | null | undefined) ?? null,
    categoriaId: (json.category_id as string | null | undefined) ?? null,
    tags: Array.isArray(json.tags)
      ? (json.tags as unknown[]).filter((t): t is string => typeof t === 'string')
      : [],
    soldQuantity: (json.sold_quantity as number | null | undefined) ?? null,
    logisticType: (json.shipping?.logistic_type as string | null | undefined) ?? null,
  };
}

// ADR-0084: repõe estoque/preço de um item PLANO (categoria que exige family_name, sem
// sub-recurso variations) — PUT direto no corpo raiz do item, nunca em `variations`.
// `original_price` nunca é enviado: a ML rejeita esse campo pra categorias de item plano
// (mesma validação real que bloqueou no CREATE, ver ADR-0084).
export async function atualizarItemPlanoML(
  accessToken: string,
  itemId: string,
  // `attributes` só aparece quando há divergência a corrigir (ADR-0157) — o PUT de reposição
  // comum segue exatamente como era.
  patch: { price?: number; available_quantity?: number; attributes?: readonly AtributoItem[] },
): Promise<void> {
  const resp = await fetch(`https://api.mercadolibre.com/items/${itemId}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
    signal: AbortSignal.timeout(PRAZO_FETCH_ML_MS),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw erroML(resp.status, json, resp.headers?.get('retry-after'));
}

/** Corpo do PUT de fotos (galeria da cor): Legacy = pictures + todas as variations; UP/plano = só pictures. */
export interface CorpoFotosML {
  pictures: Array<{ id: string }>;
  variations?: Array<{ id: number; picture_ids: string[] }>;
}

// Galeria da cor: PUT só de fotos, corpo medido no ensaio da Task 1 ((b)/(d)). O corpo é remontado por lista
// branca: um `corpo_planejado` relido do banco nunca leva `price`, `status` nem `available_quantity` ao ML.
// Timeout explícito: a saga trata PUT sem resposta (abort, rede ou 5xx) como incerto e reconcilia por GET.
export async function atualizarFotosItemML(
  accessToken: string, itemId: string, corpo: CorpoFotosML, f: typeof fetch = fetch,
): Promise<void> {
  const body: CorpoFotosML = { pictures: corpo.pictures.map((p) => ({ id: p.id })) };
  if (corpo.variations) body.variations = corpo.variations.map((v) => ({ id: v.id, picture_ids: [...v.picture_ids] }));
  const resp = await f(`https://api.mercadolibre.com/items/${encodeURIComponent(itemId)}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw erroML(resp.status, json);
}

export interface ResultadoUpdate {
  variations: Array<{ id: string | number; seller_custom_field?: string | null }>;
}

// Atualiza variações existentes (com id, só estoque) e cria as novas (sem id).
// Opcionalmente reenvia atributos de item (ex.: BRAND) — só os passados; o ML mescla por id,
// preservando os demais atributos do anúncio.
// Retorna as variations do item (com ids) para casar as novas por seller_custom_field.
export async function atualizarItemML(
  accessToken: string,
  itemId: string,
  variations: Array<VariacaoUpdate | VariacaoNovaPut>,
  atributos?: Array<{ id: string; value_name?: string; value_id?: string }>,
  pictures?: string[],
): Promise<ResultadoUpdate> {
  const body: Record<string, unknown> = { variations };
  if (atributos && atributos.length > 0) body.attributes = atributos;
  // O ML exige que toda foto de variação esteja na lista de fotos do item. Ao criar
  // variação nova, reenvia o item.pictures = fotos atuais + as novas (por id).
  if (pictures && pictures.length > 0) body.pictures = pictures.map((id) => ({ id }));
  const resp = await fetch(`https://api.mercadolibre.com/items/${itemId}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(PRAZO_FETCH_ML_MS),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw erroML(resp.status, json, resp.headers?.get('retry-after'));
  return { variations: (json as { variations?: ResultadoUpdate['variations'] }).variations ?? [] };
}

// Pausa/reativa o anúncio (ADR-0060). PUT parcial: só o campo status, preserva o resto.
// `closed` entrou pelo ADR-0154 D-8 (encerrar Kit Virtual) — é TERMINAL no ML, não reversível;
// use só onde encerrar é a intenção declarada, nunca como "pausar mais forte".
export async function atualizarStatusML(accessToken: string, itemId: string, status: 'active' | 'paused' | 'closed'): Promise<void> {
  const resp = await fetch(`https://api.mercadolibre.com/items/${itemId}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
    signal: AbortSignal.timeout(PRAZO_FETCH_ML_MS),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw erroML(resp.status, json, resp.headers?.get('retry-after'));
}

// ADR-0060 (aditivo 2026-10-01): o anúncio de catálogo é OUTRO item (`item_relations`, estoque
// compartilhado) e o ML não propaga pausa/reativação entre eles. Só mexe no relacionado cujo
// status parseado é o oposto reversível (ativo↔pausado) — moderado (inclusive `paused` com
// sub_status de moderação), excluído e encerrado nunca são tocados (ADR-0111). Quem chama roda isto
// ANTES do PUT do item: se falhar, o item segue no status antigo e o retry (QStash/operador) repete
// tudo — ao contrário, `sincronizar-estoque` leria o item já ativo e nunca voltaria ao catálogo.
export async function propagarStatusRelacionadosML(
  accessToken: string, itemId: string, status: 'active' | 'paused', opts?: { pularFull?: boolean },
): Promise<void> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  const resp = await fetch(`https://api.mercadolibre.com/items/${itemId}?attributes=id,item_relations`, { headers });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw erroML(resp.status, json);
  const ids = ((json.item_relations ?? []) as Array<{ id?: string }>).map((r) => r.id).filter((id): id is string => !!id);
  if (ids.length === 0) return;

  const multi = await fetch(`https://api.mercadolibre.com${caminhoMultiget(ids, 'id,status,sub_status,shipping')}`, { headers });
  const lote = comoEnvelopeAntigo(await multi.json().catch(() => null), ids);
  if (!multi.ok) throw erroML(multi.status, lote);
  const porId = new Map<string, ItemMLStatus>();
  for (const r of (Array.isArray(lote) ? lote : []) as Array<{ code?: number; body?: ItemMLStatus }>) {
    if (r.code === 200 && r.body?.id) porId.set(r.body.id, r.body);
  }
  const oposto = status === 'active' ? 'pausado' : 'ativo';
  for (const id of ids) {
    const rel = porId.get(id);
    // Sem leitura confiável não dá para afirmar que o catálogo saiu do ar — falha alto.
    if (!rel) throw erroML(502, { message: `Não foi possível ler o anúncio de catálogo ${id} no Mercado Livre.` });
    if ((rel.sub_status ?? []).includes('deleted')) continue;
    if (opts?.pularFull && ehFull(rel.shipping?.logistic_type)) continue; // ADR-0223
    if (parseStatusML(rel).status === oposto) await atualizarStatusML(accessToken, id, status);
  }
}

/** ADR-0168: encerra (`closed`) e apaga (`deleted:"true"`) um item no ML, com retry curto em 409. */
export async function excluirItemML(
  accessToken: string,
  itemId: string,
  itemAtual?: ItemMLAtual,
): Promise<void> {
  const item = itemAtual ?? await buscarItemML(accessToken, itemId);
  if (itemJaExcluidoML(item)) return;

  if (item.status !== 'closed') {
    await atualizarStatusML(accessToken, itemId, 'closed');
  }

  const putDeleted = async () => {
    const resp = await fetch(`https://api.mercadolibre.com/items/${itemId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ deleted: 'true' }),
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) throw erroML(resp.status, json);
  };

  for (let tentativa = 0; tentativa < 3; tentativa++) {
    try {
      await putDeleted();
      break;
    } catch (e) {
      if (tentativa < 2 && (e as { status?: number }).status === 409) {
        await new Promise((r) => setTimeout(r, 200));
        continue;
      }
      throw e;
    }
  }

  try {
    const confirmado = await buscarItemML(accessToken, itemId);
    if (!itemJaExcluidoML(confirmado) && confirmado.status !== 'closed') {
      throw new Error(`item ${itemId} não confirmou exclusão no ML`);
    }
  } catch (e) {
    const st = (e as { status?: number }).status;
    if (st === 404 || st === 410) return;
    throw e;
  }
}
