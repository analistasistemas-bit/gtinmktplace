// IO do módulo Faturamento (ADR-0037): chamadas à API do ML e persistência.
// Usa Deno/supabase-js; a lógica pura fica em venda.ts. Só `upsertVenda` tem teste de vitest
// (io.test.ts, com um fake do client) — é o caminho que grava estorno/liberação.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { ehVendaDaConta, mapearPedidoParaVenda, normGtin, extrairGeo, extrairReceiverNome, escolherCompradorNome, preservarDadosMP, ratearCupomNosItens, calcularLiquido, freteEfetivo, type PedidoML, type VendaItemRow, type DadosPagamentoMP } from './venda.ts';
import { round2 } from '../dinheiro.ts';
import { MLApiError } from '../ml/erro-ml.ts';
import { fundirItensUP } from './catalogo-up.ts';
import { fundirAnunciosMigrados } from './anuncios-migrados.ts';
import { montarMapasCustoVigente, resolverCustoVigente, type LinhaCusto, type ItemParaCusto } from './custo-vigente.ts';
import { chunk } from './utils.ts';
import { EMBED_MODULOS, kitLigado } from '../kit-variacao/politica.ts';

const API = 'https://api.mercadolibre.com';

/** Resolve user_id (criado_por) + org_id a partir do ml_user_id (vendedor no ML), via
 *  marketplace_connections (E7 — ml_credentials está congelada). null se desconhecido. */
export async function resolverIdentidade(
  admin: SupabaseClient, mlUserId: number | string,
): Promise<{ userId: string; orgId: string } | null> {
  const { data } = await admin.from('marketplace_connections')
    .select('criado_por, org_id').eq('canal', 'mercado_livre').eq('conta_externa_id', String(mlUserId)).maybeSingle();
  if (!data?.criado_por) return null;
  return { userId: data.criado_por as string, orgId: data.org_id as string };
}

/** Resolve org_id a partir do user_id local (criado_por da conexão ML). null se sem conexão. */
export async function resolverOrgPorUserId(admin: SupabaseClient, userId: string): Promise<string | null> {
  const { data } = await admin.from('marketplace_connections')
    .select('org_id').eq('canal', 'mercado_livre').eq('criado_por', userId).maybeSingle();
  return (data?.org_id as string | undefined) ?? null;
}

export interface Catalogo {
  idsPubliai: Set<string>;
  codigoResolver: (itemId: string | null, varId: number | null) => string | null;
  eanResolver: (itemId: string | null, varId: number | null) => string | null;
  /** normGtin → {codigo, ean} do catálogo — casa vendas de catálogo por GTIN. */
  infoPorGtin: Map<string, { codigo: string | null; ean: string | null }>;
  /** ADR-0109 — custo vigente do item, para congelar na venda. null = não casou no catálogo. */
  custoVigenteResolver: (item: ItemParaCusto) => number | null;
  /** ADR-0200: modo tolerante e alguma página falhou. O código resolvido pode divergir do de uma leitura completa. */
  incompleto: boolean;
  /** ADR-0200: módulo `kit_variacao` da org. Com `incompleto` e módulo ilegível, `true` (conservador). */
  kitLigado: boolean;
}

/** Lê todas as páginas de uma query, evitando o teto padrão (~1000 linhas) do PostgREST —
 *  equivalente Deno de `buscarTodasPaginas` (src/lib/paginacao-supabase.ts). Sem isso, contas com
 *  mais de 1000 variações perdem produtos silenciosamente no casamento por GTIN/código. */
async function paginarTudo<T>(
  pagina: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error?: { message: string } | null }>,
  estrito = false,
  aoFalhar?: () => void,
): Promise<T[]> {
  const tamanho = 1000;
  const todas: T[] = [];
  for (let de = 0; ; de += tamanho) {
    const { data, error } = await pagina(de, de + tamanho - 1);
    if (estrito && error) throw new Error(`carregar catálogo: ${error.message}`);
    if (error) aoFalhar?.();
    const lote = data ?? [];
    todas.push(...lote);
    if (lote.length < tamanho) break;
  }
  return todas;
}

/**
 * Resolvedores (código/EAN) por (ml_item_id, variation_id) + conjunto de ids do PubliAI.
 *
 * ESCOPO É A ORGANIZAÇÃO, não o usuário. O `userId` recebido é o `criado_por` da conexão do
 * canal, e filtrar o catálogo por ele deixava de fora todo produto cadastrado por OUTRO membro
 * da mesma org — o dado é org-scoped desde o E7/ADR-0027. Incidente 2026-08-11: o NIVEA da org
 * DSA foi cadastrado por um usuário e a conexão do ML pertence a outro; as vendas vinham com
 * `is_publiai = false` e SEM código, então 12 unidades venderam sem baixar estoque.
 * Só cai de volta para o `user_id` quando não há conexão para resolver a org.
 *
 * `estrito`: erro em qualquer página lança, em vez de devolver catálogo incompleto. Quem deriva a
 * referência de baixa precisa dele: sem o catálogo o código cai no SKU do pedido, e o mesmo pedido
 * ganha outra referência.
 */
export async function carregarCatalogo(
  admin: SupabaseClient, userId: string, orgConhecida?: string | null, opts: { estrito?: boolean } = {},
): Promise<Catalogo> {
  const estrito = opts.estrito ?? false;
  // `orgConhecida` (já resolvida pelo chamador) evita `resolverOrgPorUserId`, que falha quando o
  // mesmo criador tem conexões em duas orgs.
  const orgId = orgConhecida ?? await resolverOrgPorUserId(admin, userId);
  // Coluna+valor em variável, e não um helper genérico envolvendo o builder: o genérico faz o
  // supabase-js estourar a inferência (`TS2589: type instantiation excessively deep`).
  const colEscopo = orgId ? 'org_id' : 'user_id';
  const valEscopo = orgId ?? userId;
  let incompleto = false;
  const marcar = () => { incompleto = true; };

  // ADR-0200: o módulo vem embutido nesta leitura (`EMBED_MODULOS`), sem consulta nova.
  const familias = await paginarTudo<{ id: string; ml_item_id: string | null; codigo_pai: string | null }>(
    (de, ate) => admin.from('familias')
      .select(`id, ml_item_id, codigo_pai, ${EMBED_MODULOS}`).eq(colEscopo, valEscopo)
      .not('ml_item_id', 'is', null).range(de, ate),
    estrito, marcar,
  );
  const famPorId = new Map<string, { mlItemId: string; codigoPai: string | null }>();
  const idsPubliai = new Set<string>();
  for (const f of familias) {
    famPorId.set(f.id as string, { mlItemId: f.ml_item_id as string, codigoPai: f.codigo_pai as string | null });
    idsPubliai.add(f.ml_item_id as string);
  }
  const variacoes = await paginarTudo<{ familia_id: string; codigo: string | null; gtin: string | null; ml_variation_id: string | null; catalog_listing_id: string | null; custo: unknown; atualizado_em: unknown }>(
    (de, ate) => admin.from('variacoes')
      // custo/atualizado_em: insumo do congelamento (ADR-0109) — atualizado_em é o tie-break
      // entre variações duplicadas por re-ingest (ADR-0108).
      // catalog_listing_id: o MLB do anúncio de catálogo (ADR-0021) — ver o bloco no loop abaixo.
      .select('familia_id, codigo, gtin, ml_variation_id, catalog_listing_id, custo, atualizado_em')
      .eq(colEscopo, valEscopo).range(de, ate),
    estrito, marcar,
  );
  // Linhas de custo montadas ANTES do filtro de família publicada abaixo: uma variação de família
  // ainda não publicada não tem ml_item_id, mas seu código/GTIN continuam válidos para casar a
  // venda — descartá-la aqui divergiria do frontend, que não filtra por publicação.
  const linhasCusto: LinhaCusto[] = variacoes.map((v) => ({
    custo: v.custo, atualizado_em: v.atualizado_em,
    ml_variation_id: v.ml_variation_id,
    ml_item_id: famPorId.get(v.familia_id as string)?.mlItemId ?? null,
    gtin: v.gtin, codigo: v.codigo,
  }));
  const mapasCusto = montarMapasCustoVigente(linhasCusto);
  // chave "itemId:varId" → valor da variação; fallback "itemId" → primeiro valor da família.
  const codPorVar = new Map<string, string>(), codPorItem = new Map<string, string>();
  const eanPorVar = new Map<string, string>(), eanPorItem = new Map<string, string>();
  const infoPorGtin = new Map<string, { codigo: string | null; ean: string | null }>();
  const eanPorCodigo = new Map<string, string>(); // codigo (=sku do filho UP) → gtin, p/ fundirItensUP
  for (const v of variacoes) {
    const fam = famPorId.get(v.familia_id as string);
    if (!fam) continue;
    const cod = v.codigo as string | null, ean = v.gtin as string | null;
    if (cod && v.ml_variation_id != null) codPorVar.set(`${fam.mlItemId}:${v.ml_variation_id}`, cod);
    if (cod && !codPorItem.has(fam.mlItemId)) codPorItem.set(fam.mlItemId, cod);
    if (ean && v.ml_variation_id != null) eanPorVar.set(`${fam.mlItemId}:${v.ml_variation_id}`, ean);
    if (ean && !eanPorItem.has(fam.mlItemId)) eanPorItem.set(fam.mlItemId, ean);
    if (ean && !infoPorGtin.has(normGtin(ean))) infoPorGtin.set(normGtin(ean), { codigo: cod, ean });
    if (cod && ean) eanPorCodigo.set(cod, ean);
    // ADR-0021 — vincular ao catálogo cria um anúncio SEPARADO, com MLB próprio
    // (`catalog_listing_id`), que NÃO é `familias.ml_item_id`. Sem esta linha a venda de catálogo
    // só é reconhecida pelo fallback de GTIN (venda.ts §2) — quem não tem EAN cadastrado fica sem
    // código e sem baixa de estoque. O anúncio é nosso, então entra em `idsPubliai` como qualquer
    // outro. É 1:1 com a variação (o item de catálogo não tem variação), então `set` direto: não
    // há a ambiguidade de "primeira variação da família" que obriga o guard nas linhas acima.
    const catId = v.catalog_listing_id as string | null;
    if (catId) {
      idsPubliai.add(catId);
      if (cod) codPorItem.set(catId, cod);
      if (ean) eanPorItem.set(catId, ean);
    }
  }
  for (const [, fam] of famPorId) {
    if (fam.codigoPai && !codPorItem.has(fam.mlItemId)) codPorItem.set(fam.mlItemId, fam.codigoPai);
  }

  // ADR-0088 §2: itens filhos User Products (cores 2..N, 1 item ML por SKU) — sem essa fusão, a
  // venda de uma cor 2..N não é reconhecida como PubliAI (fica de fora de idsPubliai/codPorItem).
  // Escopo por org_id direto (não pelo user_id da raiz anuncios_externos, que a saga UP não seta).
  if (orgId) {
    const itensUP = await paginarTudo<{ item_externo_id: string | null; sku: string; catalog_listing_id: string | null }>(
      (de, ate) => admin.from('anuncios_externos_itens')
        // catalog_listing_id: o MLB do anúncio de catálogo do filho (ADR-0021 no caminho UP). É a
        // única fonte dele — `variacoes.catalog_listing_id` não é escrito para família UP —, então
        // sem esta coluna a venda de catálogo do filho só seria reconhecida pelo fallback de GTIN
        // (venda.ts §2), que depende de um GET best-effort no ML.
        .select('item_externo_id, sku, catalog_listing_id')
        .eq('org_id', orgId).not('item_externo_id', 'is', null).range(de, ate),
      estrito, marcar,
    );
    fundirItensUP(
      { idsPubliai, codPorItem, eanPorItem, infoPorGtin },
      itensUP.map((i) => ({
        itemExternoId: i.item_externo_id as string, sku: i.sku,
        gtin: eanPorCodigo.get(i.sku) ?? null, catalogListingId: i.catalog_listing_id,
      })),
    );

    // ADR-0161 — anúncios ENCERRADOS pela migração "preço por variação".
    //
    // A migração re-aponta `familias.ml_item_id` para os anúncios novos, e o id antigo sumiria
    // deste conjunto. Um pedido feito ANTES da migração, se for reprocessado depois (reconciliação,
    // backfill, webhook atrasado), deixaria de ser reconhecido como venda do PubliAI: sem código,
    // sem custo, fora dos números do app — e disparando o alerta de "venda de SKU fora do
    // catálogo". É a mesma classe de falha que, em 2026-08-11, fez 12 unidades venderem sem baixar
    // estoque.
    //
    // O snapshot resolve também o código: `variations[]` do item ANTES da migração dá
    // `variation_id → sku`, então o pedido antigo continua resolvendo por variação mesmo que o ML
    // não tenha enviado o `seller_custom_field` no pedido.
    const migrados = await paginarTudo<{ ml_item_id_anterior: string | null; migracao_pxv_snapshot: unknown }>(
      (de, ate) => admin.from('anuncios_externos')
        .select('ml_item_id_anterior, migracao_pxv_snapshot')
        .eq('org_id', orgId).not('ml_item_id_anterior', 'is', null).range(de, ate),
      estrito, marcar,
    );
    fundirAnunciosMigrados(
      { idsPubliai, codPorVar, eanPorVar },
      migrados.map((m) => ({
        mlItemIdAnterior: m.ml_item_id_anterior as string | null,
        snapshot: m.migracao_pxv_snapshot,
      })),
      (sku) => eanPorCodigo.get(sku) ?? null,
    );
  }

  const mk = (porVar: Map<string, string>, porItem: Map<string, string>) =>
    (itemId: string | null, varId: number | null): string | null => {
      if (!itemId) return null;
      if (varId != null) { const x = porVar.get(`${itemId}:${varId}`); if (x) return x; }
      return porItem.get(itemId) ?? null;
    };
  let ligado = familias.length > 0 && kitLigado(familias[0]);
  // Só no caminho de falha: a página com o módulo pode ter sido a que falhou. Ilegível = ligado.
  if (incompleto && !ligado && orgId) {
    try {
      const { data, error } = await admin.from('organizations').select('modulos_habilitados').eq('id', orgId).maybeSingle();
      ligado = !!error || kitLigado({ organizations: data });
    } catch {
      ligado = true;
    }
  }
  return {
    idsPubliai, codigoResolver: mk(codPorVar, codPorItem), eanResolver: mk(eanPorVar, eanPorItem), infoPorGtin,
    custoVigenteResolver: (item: ItemParaCusto) => resolverCustoVigente(mapasCusto, item),
    incompleto, kitLigado: ligado,
  };
}

/**
 * Envelopa `carregarCatalogo` com memo por `userId`. O reconciliar-faturamento carrega o mesmo
 * catálogo DUAS vezes por org na mesma execução (passo de claims e passo de vendas) — e cada
 * carga pagina `familias` + `variacoes` + `anuncios_externos_itens` inteiras (5.395 variações =
 * 6 páginas de ~150 KB em 2026-08). Era ~metade dos GETs em /rest/v1/variacoes.
 *
 * O escopo é a INVOCAÇÃO, não o módulo: chame dentro do handler. Cache de módulo em edge function
 * vive por isolate e serviria catálogo velho — família publicada agora não apareceria enquanto o
 * isolate estivesse quente. Guarda a Promise, não o valor, para deduplicar chamadas concorrentes.
 */
export function memoCatalogo(admin: SupabaseClient): (userId: string, orgId?: string | null) => Promise<Catalogo> {
  const cache = new Map<string, Promise<Catalogo>>();
  return (userId: string, orgId?: string | null) => {
    const chave = `${orgId ?? ''}:${userId}`;
    let pendente = cache.get(chave);
    if (!pendente) {
      pendente = carregarCatalogo(admin, userId, orgId);
      cache.set(chave, pendente);
    }
    return pendente;
  };
}

/** GET /orders/{id}. Lança MLApiError(status) em erro (caller classifica via classificarErroML). */
export async function buscarPedido(token: string, orderId: string): Promise<PedidoML> {
  const resp = await fetch(`${API}/orders/${orderId}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!resp.ok) throw new MLApiError(resp.status, `ML /orders/${orderId} ${resp.status}`);
  return await resp.json() as PedidoML;
}

/** Custo de frete pago pelo vendedor via /shipments/{id}/costs. null em erro/ausente. */
export async function buscarFreteVendedor(token: string, shippingId: number | string | null): Promise<number | null> {
  if (shippingId == null) return null;
  try {
    const resp = await fetch(`${API}/shipments/${shippingId}/costs`, {
      headers: { Authorization: `Bearer ${token}`, 'x-format-new': 'true' },
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const senders = Array.isArray(data?.senders) ? data.senders : [];
    const soma = senders.reduce((acc: number, s: { cost?: number }) => acc + Number(s?.cost ?? 0), 0);
    return round2(soma);
  } catch {
    return null;
  }
}

const textoLogistica = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

export interface EnvioLido {
  status: string | null; substatus: string | null; tracking: string | null; logistic: string | null;
  cidade: string | null; uf: string | null; receiverNome: string | null; tags: string[];
}

/** Status do envio + geografia (cidade/UF do receiver_address) via /shipments/{id}. `transitorio`:
 *  a falha vale repetir (429, 5xx, rede) — 403/404 não melhoram com retry e iriam para a DLQ. */
export async function lerShipment(token: string, shippingId: number | string | null, f: typeof fetch = fetch): Promise<{ envio: EnvioLido | null; transitorio: boolean }> {
  if (shippingId == null) return { envio: null, transitorio: false };
  try {
    const resp = await f(`${API}/shipments/${shippingId}`, {
      headers: { Authorization: `Bearer ${token}`, 'x-format-new': 'true' },
    });
    if (!resp.ok) return { envio: null, transitorio: resp.status === 429 || resp.status >= 500 };
    const s = await resp.json();
    const geo = extrairGeo(s);
    return {
      envio: {
        status: s?.status ?? null,
        substatus: s?.substatus ?? null,
        tracking: s?.tracking_number ?? null,
        // ADR-0223: só texto não vazio é logística; formato inválido vira null (desconhecida, obrigação durável).
        // Como antes, `logistic_type` só vale quando `logistic.type` está ausente; presente e inválido não cai nele.
        logistic: textoLogistica(s?.logistic?.type == null ? s?.logistic_type : s.logistic.type),
        cidade: geo.cidade,
        uf: geo.uf,
        receiverNome: extrairReceiverNome(s),
        tags: Array.isArray(s?.tags) ? s.tags : [],
      },
      transitorio: false,
    };
  } catch {
    return { envio: null, transitorio: true };
  }
}

/** Mesmo que {@link lerShipment}, só o envio (null em erro). */
export async function buscarShipment(token: string, shippingId: number | string | null): Promise<EnvioLido | null> {
  return (await lerShipment(token, shippingId)).envio;
}

/** Teto de pedidos numa janela de varredura (ADR-0173): acima disso, `buscarPedidosPeriodoEstrito`
 *  lança em vez de paginar sem fim — o worker deve encurtar a janela, não gastar o CPU de 2s
 *  paginando uma organização com histórico grande. */
export const TETO_PEDIDOS_JANELA = 5000;

async function resolverSellerId(headers: Record<string, string>, f: typeof fetch): Promise<string> {
  const meResp = await f(`${API}/users/me`, { headers });
  if (!meResp.ok) throw new Error(`ML /users/me ${meResp.status}`);
  const seller = (await meResp.json())?.id;
  if (!seller) throw new Error('ML: seller id ausente');
  return String(seller);
}

function parsePaginaBusca(data: unknown): { pedidos: PedidoML[]; totalBruto: unknown } {
  const pedidos: PedidoML[] = Array.isArray((data as { results?: unknown })?.results)
    ? (data as { results: PedidoML[] }).results
    : [];
  const totalBruto = (data as { paging?: { total?: unknown } })?.paging?.total;
  return { pedidos, totalBruto };
}

/** Varre /orders/search do vendedor no período. Retorna pedidos completos. */
export async function buscarPedidosPeriodo(
  token: string,
  intervalo: { desde: string; ate: string },
): Promise<PedidoML[]> {
  const headers = { Authorization: `Bearer ${token}` };
  const seller = await resolverSellerId(headers, fetch);

  const pedidos: PedidoML[] = [];
  const limit = 50;
  let offset = 0;
  while (offset < 5000) {
    const params = new URLSearchParams({
      seller,
      'order.date_created.from': intervalo.desde,
      'order.date_created.to': intervalo.ate,
      sort: 'date_desc',
      offset: String(offset),
      limit: String(limit),
    });
    const resp = await fetch(`${API}/orders/search?${params}`, { headers });
    if (!resp.ok) {
      if (offset === 0) throw new Error(`ML /orders ${resp.status}: ${(await resp.text()).slice(0, 200)}`);
      break;
    }
    const { pedidos: results, totalBruto } = parsePaginaBusca(await resp.json());
    pedidos.push(...results);
    // Fallback sem paging.total: tamanho ACUMULADO já lido (pedidos.length pós-push) — semântica
    // original, preservada de propósito (byte-identical).
    const total = Number(totalBruto ?? pedidos.length);
    offset += limit;
    if (results.length === 0 || offset >= total) break;
  }
  return pedidos;
}

/** Mesma varredura de buscarPedidosPeriodo, mas com COBERTURA VERIFICÁVEL (ADR-0173): qualquer
 *  página não-2xx ou exceção lança; `paging.total` ausente/null/não numérico lança (cobertura não
 *  verificável — nunca usa o tamanho da página como se fosse o total); `paging.total` > TETO lança
 *  (janela grande demais — encurtar), verificado em TODA página, não só na 1ª; ao fim, deduplica
 *  por id e exige `ids únicos === paging.total` E total igual na 1ª e na última página. Divergência
 *  = reordenação entre páginas durante a leitura (o sort do ML é por date_closed) → lança; o retry
 *  da mensagem relê. Nunca devolve lista com buraco. */
export async function buscarPedidosPeriodoEstrito(
  token: string,
  intervalo: { desde: string; ate: string },
  f: typeof fetch = fetch,
): Promise<PedidoML[]> {
  const headers = { Authorization: `Bearer ${token}` };
  const seller = await resolverSellerId(headers, f);

  const pedidos: PedidoML[] = [];
  const limit = 50;
  let offset = 0;
  let totalPrimeira: number | null = null;
  let totalUltima = 0;
  for (;;) {
    const params = new URLSearchParams({
      seller,
      'order.date_created.from': intervalo.desde,
      'order.date_created.to': intervalo.ate,
      sort: 'date_desc',
      offset: String(offset),
      limit: String(limit),
    });
    const resp = await f(`${API}/orders/search?${params}`, { headers });
    if (!resp.ok) throw new Error(`ML /orders ${resp.status}: ${(await resp.text()).slice(0, 200)}`);
    const corpo = await resp.json();
    // `parsePaginaBusca` troca `results` ausente por lista vazia, e com `total: 0` isso seria "sem pedido".
    if (!Array.isArray(corpo?.results)) throw new Error('ML /orders: página sem results');
    const { pedidos: results, totalBruto } = parsePaginaBusca(corpo);
    // null/undefined (incl. explícito `paging.total: null`) ou não numérico: sem total confiável
    // não dá pra provar cobertura — lança em vez de aceitar a página como se fosse tudo.
    if (totalBruto == null || !Number.isFinite(Number(totalBruto))) {
      throw new Error('ML /orders: página sem paging.total (ou não numérico) — cobertura não verificável');
    }
    const total = Number(totalBruto);
    // Teto verificado em TODA página (não só na 1ª): um total inflado numa página tardia também
    // é janela grande demais para paginar dentro do CPU de 2s.
    if (total > TETO_PEDIDOS_JANELA) {
      throw new Error(`ML /orders: janela com ${total} pedidos, acima do teto de ${TETO_PEDIDOS_JANELA} — encurte o período`);
    }
    if (totalPrimeira === null) totalPrimeira = total;
    totalUltima = total;
    pedidos.push(...results);
    offset += limit;
    if (results.length === 0 || offset >= total) break;
  }

  if (totalPrimeira !== totalUltima) {
    throw new Error(`ML /orders: total mudou durante a varredura (${totalPrimeira} → ${totalUltima}) — pedido novo ou reordenação`);
  }
  const vistos = new Map<string, PedidoML>();
  for (const p of pedidos) vistos.set(String(p.id), p);
  if (vistos.size !== totalPrimeira) {
    throw new Error(`ML /orders: cobertura incompleta (${vistos.size} pedidos únicos, total ${totalPrimeira}) — reordenação entre páginas`);
  }
  return [...vistos.values()];
}

/** Upsert de uma venda + substituição dos itens. Idempotente por (user_id, order_id). */
export async function upsertVenda(
  admin: SupabaseClient,
  userId: string,
  orgId: string | null,
  pedido: PedidoML,
  opts: { freteVendedor?: number | null;
          idsPubliai: Set<string>; codigoResolver: (i: string | null, v: number | null) => string | null;
          eanResolver?: (i: string | null, v: number | null) => string | null;
          shipment?: { status: string | null; substatus: string | null; tracking: string | null; logistic: string | null; cidade: string | null; uf: string | null; receiverNome: string | null; tags?: string[] } | null;
          infoPorGtin?: Map<string, { codigo: string | null; ean: string | null }>;
          gtinPorItem?: Map<string, string>;
          liquidoPorPayment?: Map<string, DadosPagamentoMP>;
          /** ADR-0109 — custo vigente do item, congelado na venda. OBRIGATÓRIO de propósito: são
           *  4 callers (sync-venda, sync-devolucao, backfill-faturamento, reconciliar-faturamento)
           *  e o TS quebra a build de quem esquecer, em vez de a venda nascer sem custo. */
          custoVigenteResolver: (item: ItemParaCusto) => number | null;
          /** Conta ML conectada (`conexao.contaExternaId`). OBRIGATÓRIO de propósito, como o
           *  `custoVigenteResolver` acima: é o que separa venda de COMPRA da empresa, e são os
           *  mesmos 4 callers. Sem a trava aqui, travar só um deles não resolve — a guarda do
           *  `sync-venda` (ADR-0117) não impediu o `sync-devolucao` de recriar as 23 compras ao
           *  reprocessar o pedido de cada claim. */
          contaExternaId: string | null },
): Promise<{ vendaId: string | null; novaPaga: boolean; itens: VendaItemRow[]; compradorNome: string | null }> {
  // Compra da empresa não é venda: não grava e não devolve itens, então nenhum caller dispara
  // baixa de estoque, alerta de venda nova ou custo congelado.
  if (!ehVendaDaConta(pedido, opts.contaExternaId)) {
    return { vendaId: null, novaPaga: false, itens: [], compradorNome: null };
  }
  const { venda, itens } = mapearPedidoParaVenda(pedido, {
    idsPubliai: opts.idsPubliai, codigoResolver: opts.codigoResolver, eanResolver: opts.eanResolver,
    infoPorGtin: opts.infoPorGtin, gtinPorItem: opts.gtinPorItem, liquidoPorPayment: opts.liquidoPorPayment,
    // Frete só conta como lido com o envio E o custo lidos: com /shipments falhando, freteEfetivo não
    // vê cost_exceeded/pending e gravaria a cotação crua. Não lido → preservado abaixo.
    freteVendedor: opts.shipment
      ? freteEfetivo(opts.freteVendedor ?? null, opts.shipment.substatus, opts.shipment.tags, opts.shipment.status)
      : null,
  });
  // Estado anterior (para detectar "nova venda paga" e não realertar, não perder um comprador_nome
  // real já capturado — o ML é inconsistente e às vezes some com o buyer — e não apagar
  // estorno/liberação já gravados quando a leitura do MP falha ou não acha o pagamento).
  const { data: anterior, error: erroAnterior } = await admin.from('ml_vendas')
    .select('id, status, comprador_nome, estorno, money_release_date, cupom_vendedor, shipping_id, frete_vendedor, atualizado_em, sync_fp').eq('user_id', userId).eq('order_id', venda.order_id).maybeSingle();
  // Sem o estado anterior a preservação do MP (estorno, liberação, cupom) não funciona: falha o sync
  // para o QStash re-tentar, em vez de regravar o líquido sem o cupom.
  if (erroAnterior) throw new Error(`ler ml_vendas anterior: ${erroAnterior.message}`);

  // Webhook de envio reprocessa por semanas: um 429 no ML não pode apagar frete/status já gravados.
  // Só preserva no MESMO envio — envio trocado ou removido não herda nada do antigo.
  const mesmoEnvio = venda.shipping_id != null && anterior?.shipping_id != null
    && Number(anterior.shipping_id) === venda.shipping_id;
  const preservaFrete = venda.frete_vendedor == null && mesmoEnvio;
  if (preservaFrete) venda.frete_vendedor = (anterior.frete_vendedor as number | null) ?? null;
  // Preservar é ler-e-gravar: se outro job mudou a linha no meio (ex.: gravou um envio novo), gravar
  // por cima misturaria os dois envios. Nesse caso a gravação é condicionada à versão lida.
  // Só condiciona quando há algo a preservar: frete null sobre frete null (pending sem cotação) é a
  // corrida normal orders_v2 + shipments e não pode virar erro + retry (revisão Fable 08/12).
  const preservando = mesmoEnvio && ((preservaFrete && anterior.frete_vendedor != null) || !opts.shipment);

  // ADR-0180: o líquido e o rateio por item usam o cupom JÁ preservado — com o MP fora do ar o
  // mapeamento vem com cupom null, e recalcular daqui evita reinflar o líquido pelo cupom.
  const dadosMP = preservarDadosMP(venda, anterior ?? null);
  const cupomItens = ratearCupomNosItens(itens, dadosMP.cupom_vendedor);
  for (let i = 0; i < itens.length; i++) itens[i] = { ...itens[i], cupom_vendedor: cupomItens[i] };
  const row = {
    user_id: userId,
    org_id: orgId,
    ...venda,
    ...dadosMP,
    liquido: calcularLiquido(venda.total_amount, venda.sale_fee_total, venda.frete_vendedor, dadosMP.cupom_vendedor),
    comprador_nome: escolherCompradorNome(venda.comprador_nome, anterior?.comprador_nome ?? null, opts.shipment?.receiverNome ?? null),
    raw: pedido as unknown as Record<string, unknown>,
    // GET /shipments falhou no mesmo envio: colunas fora do upsert, o PostgREST mantém o gravado
    // em vez de apagar "Entregue" num 429. Venda nova, envio trocado ou sem envio: grava (ou null).
    ...(opts.shipment || !mesmoEnvio ? {
      shipping_status: opts.shipment?.status ?? null,
      shipping_substatus: opts.shipment?.substatus ?? null,
      tracking_number: opts.shipment?.tracking ?? null,
      shipping_logistic: opts.shipment?.logistic ?? null,
      cidade: opts.shipment?.cidade ?? null,
      uf: opts.shipment?.uf ?? null,
    } : {}),
    atualizado_em: new Date().toISOString(),
    // Marca única DESTE sync até venda, itens e mensagens gravarem (a impressão entra no fim, só se a
    // marca ainda estiver lá). Falha no meio → o retry não acha impressão igual e refaz tudo (incidente
    // 2026-09: pedido pago sem itens). Outro writer no meio → o trigger zera a marca → sem impressão.
    sync_fp: `p:${crypto.randomUUID()}`,
  };
  // Nada mudou desde a última sincronização completa: não regrava (Disk IO, 08/12/2026). O custo
  // congelado segue abaixo — ele depende do catálogo de agora, não do pedido.
  const { atualizado_em: _a, sync_fp: _f, ...conteudo } = row;
  const fp = await impressao({ conteudo, itens });
  // Pula só se o BANCO está nessa versão: a venda E cada item com esta impressão. Itens de outro
  // sync (corrida em que um job atrasado regrava os itens depois do outro gravar a impressão) não
  // batem, e esta execução corrige. Outro writer da venda zera sync_fp (trigger no banco).
  let semMudanca = false;
  if (anterior?.sync_fp === fp) {
    const { data: itensDb, error: itensDbErr } = await admin.from('ml_vendas_itens')
      .select('sync_fp').eq('venda_id', anterior.id);
    if (itensDbErr) throw new Error(`ler itens anteriores: ${itensDbErr.message}`);
    semMudanca = (itensDb ?? []).length === itens.length
      && (itensDb ?? []).every((i: { sync_fp: string | null }) => i.sync_fp === fp);
  }
  let vendaId: string;
  if (semMudanca) {
    vendaId = anterior!.id as string;   // semMudanca só é true com anterior lido
  } else if (preservando) {
    const { data: upd, error } = await admin.from('ml_vendas').update(row)
      // shipping_id também: barra a mistura de envios mesmo com 2 gravações no mesmo ms (atualizado_em vem
      // do relógio do cliente). Sugestão do GPT-6.2 Astra (08/12).
      .eq('id', anterior.id).eq('atualizado_em', anterior.atualizado_em).eq('shipping_id', anterior.shipping_id).select('id');
    if (error) throw new Error(`update ml_vendas: ${error.message}`);
    // 0 linhas = outro job gravou depois da leitura. Lança: o QStash repete com leitura nova.
    if (!upd?.length) throw new Error('ml_vendas mudou durante o sync — repetir');
    vendaId = upd[0].id as string;
  } else {
    const { data: up, error } = await admin.from('ml_vendas')
      .upsert(row, { onConflict: 'user_id,order_id' }).select('id').single();
    if (error) throw new Error(`upsert ml_vendas: ${error.message}`);
    vendaId = up!.id as string;
  }

  // O webhook de pedido pode chegar sem uma mensagem nova. Atualiza sempre o snapshot: se uma
  // tentativa anterior falhou depois do upsert da venda, o retry ainda precisa refazê-lo.
  const packId = pedido.pack_id ?? pedido.id;
  // Só as linhas cujo status mudou: UPDATE com o mesmo valor também regrava a tupla.
  const { error: mensagensError } = await admin.from('ml_mensagens')
    .update({ order_status: venda.status })
    .eq('user_id', userId)
    .or(`order_id.eq.${venda.order_id},pack_id.eq.${packId}`)
    .or(`order_status.is.null,order_status.neq.${venda.status}`);
  if (mensagensError) throw new Error(`atualizar status das mensagens: ${mensagensError.message}`);

  // Substitui os itens. Idempotente: unique (venda_id, ml_item_id, variation_id) impede
  // duplicata quando dois syncs do mesmo pedido correm concorrentes (ver plans/012).
  // Grava ANTES de apagar as sobras: apagando primeiro, a função derrubada por "CPU Time exceeded"
  // entre os dois passos deixava o pedido pago sem nenhum item (incidente 2026-09, 5 pedidos).
  let manter: string[] = [];
  if (!semMudanca && itens.length > 0) {
    const { data: gravados, error: itensErr } = await admin.from('ml_vendas_itens').upsert(
      itens.map((i: VendaItemRow) => ({ user_id: userId, org_id: orgId, venda_id: vendaId, ...i, sync_fp: fp })),
      { onConflict: 'venda_id,ml_item_id,variation_id' },
    ).select('id');
    if (itensErr) throw new Error(`upsert ml_vendas_itens: ${itensErr.message}`);
    manter = (gravados ?? []).map((r: { id: string }) => r.id);
    // Sem ids, o delete abaixo viraria "apaga tudo" — o mesmo estrago do incidente.
    if (manter.length === 0) throw new Error('upsert ml_vendas_itens voltou sem linhas');
  }
  if (!semMudanca) {
    let sobras = admin.from('ml_vendas_itens').delete().eq('venda_id', vendaId);
    if (manter.length > 0) sobras = sobras.not('id', 'in', `(${manter.join(',')})`);
    const { error: sobrasErr } = await sobras;
    if (sobrasErr) throw new Error(`limpar itens antigos: ${sobrasErr.message}`);
  }

  // ADR-0109 — congela o custo do produto no instante da venda. Fica FORA do delete/upsert acima
  // de propósito: `venda_item_custo` é outra tabela justamente para o DELETE dos itens não a
  // alcançar. `ignoreDuplicates` (ON CONFLICT DO NOTHING) é o insert-once — o primeiro sync grava,
  // os seguintes não tocam no valor; o trigger no banco garante o resto.
  const custosCongelar = itens
    .map((i: VendaItemRow) => ({
      i,
      custo: opts.custoVigenteResolver({
        variation_id: i.variation_id, ml_item_id: i.ml_item_id, ean: i.ean, codigo: i.codigo,
      }),
    }))
    .filter((x): x is { i: VendaItemRow; custo: number } => x.custo != null && x.custo > 0)
    .map(({ i, custo }) => ({
      user_id: userId, org_id: orgId, venda_id: vendaId,
      ml_item_id: i.ml_item_id, variation_id: i.variation_id, codigo: i.codigo,
      custo_unitario: custo, fonte: 'sync',
    }));
  if (custosCongelar.length > 0) {
    const { error: custoErr } = await admin.from('venda_item_custo').upsert(
      custosCongelar,
      { onConflict: 'venda_id,ml_item_id,variation_id', ignoreDuplicates: true },
    );
    // LOUD: caminho financeiro. Falhar aqui é melhor que a venda ficar sem custo em silêncio.
    if (custoErr) throw new Error(`congelar custo da venda: ${custoErr.message}`);
  }

  // Tudo gravou: guarda a impressão, só se a linha ainda tem a marca deste sync — outro job ou outro
  // writer (cancelamento, devolução, liberação) no meio troca ou zera a marca, e nenhuma impressão
  // valida dados que não são deste sync (revisão Fable 08/12).
  if (!semMudanca) {
    const { error: fpErr } = await admin.from('ml_vendas').update({ sync_fp: fp })
      .eq('id', vendaId).eq('sync_fp', row.sync_fp);
    if (fpErr) console.error('gravar_sync_fp_falhou', venda.order_id, fpErr.message);  // só perde a economia
  }

  const eraPaga = anterior?.status === 'paid';
  const novaPaga = venda.status === 'paid' && !eraPaga;
  return { vendaId, novaPaga, itens, compradorNome: row.comprador_nome };
}

/** sha-256 (hex) do JSON canônico (chaves ordenadas) do que seria gravado: a ordem dos campos que
 *  /orders/{id} e /orders/search devolvem não muda a impressão. */
async function impressao(v: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(jsonCanonico(v)));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Realinha `ml_vendas.money_release_date` com o Mercado Pago nas vendas da org que já saíram da
 * janela de 72h de `reconciliar-faturamento`. O MP ANTECIPA a liberação quando a entrega é
 * confirmada e não emite webhook de pedido — sem este passo a data fica congelada na estimativa
 * original (~D+30) e o Detalhe do líquido mostra como "a liberar" dinheiro que já caiu na conta
 * (medido em 2026-08-18 na org AVIL: 222/1157 vendas divergentes, R$ 3.136,21 já liberados).
 *
 * Só escreve quando o mapa TEM data para o pedido — nunca grava null por cima de dado bom, mesma
 * garantia que `preservarDadosMP` dá no caminho do upsert. Custo zero de rede: reaproveita a
 * varredura de 120 dias que `carregarLiquidoMP` já fez.
 *
 * `hojeBRT` (YYYY-MM-DD): quando a data corrigida cai num dia JÁ PASSADO e a venda nunca foi
 * notificada, marca `liberacao_notificada_em`. A notificação diária só olha o dia corrente, então
 * esse backlog nunca seria avisado; marcar impede que ele dispare de uma vez se a janela do
 * Telegram mudar depois.
 */
export async function reconciliarLiberacoes(
  admin: SupabaseClient,
  orgId: string,
  porOrder: Map<string, string>,
  hojeBRT: string,
): Promise<{ corrigidas: number; marcadas: number }> {
  if (porOrder.size === 0) return { corrigidas: 0, marcadas: 0 };

  const orderIds = [...porOrder.keys()].map(Number).filter((n) => Number.isFinite(n));
  let corrigidas = 0;
  let marcadas = 0;

  for (const bloco of chunk(orderIds, 300)) {
    const { data, error } = await admin.from('ml_vendas')
      .select('id, order_id, money_release_date, liberacao_notificada_em')
      .eq('org_id', orgId).in('order_id', bloco);
    if (error) throw new Error(`reconciliarLiberacoes select: ${error.message}`);

    const pendentes = (data ?? []).flatMap((v: {
      id: string;
      order_id: number;
      money_release_date: string | null;
      liberacao_notificada_em: string | null;
    }) => {
      const real = porOrder.get(String(v.order_id));
      if (!real) return [];
      if (v.money_release_date && Date.parse(v.money_release_date) === Date.parse(real)) return [];
      const patch: { money_release_date: string; liberacao_notificada_em?: string } = {
        money_release_date: real,
      };
      const diaReal = new Date(real).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
      if (v.liberacao_notificada_em == null && diaReal < hojeBRT) patch.liberacao_notificada_em = diaReal;
      return [{ id: v.id, lida: v.money_release_date, patch }];
    });

    for (const lote of chunk(pendentes, 5)) {
      await Promise.all(lote.map(async ({ id, lida, patch }) => {
        // atualizado_em: sem ele o poll incremental não vê a correção (ADR-0230). Só grava sobre a data que leu:
        // outro worker pode ter gravado uma mais nova no intervalo.
        const q = admin.from('ml_vendas').update({ ...patch, atualizado_em: new Date().toISOString() }).eq('id', id);
        const { data: gravada, error: errUp } = await (lida ? q.eq('money_release_date', lida) : q.is('money_release_date', null)).select('id');
        if (errUp) { console.error(`reconciliarLiberacoes update ${id}: ${errUp.message}`); return; }
        if (!gravada?.length) return;
        corrigidas += 1;
        if (patch.liberacao_notificada_em) marcadas += 1;
      }));
    }
  }

  return { corrigidas, marcadas };
}

export function jsonCanonico(v: unknown): string {
  return JSON.stringify(v, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, (x as Record<string, unknown>)[k]]))
      : x);
}
