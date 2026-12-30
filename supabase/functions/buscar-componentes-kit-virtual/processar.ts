// ADR-0154 Decisão 12: candidatos a componente de Kit Virtual vêm do buscador do ML
// (`POST /users/$SELLER_ID/kits/components/search`), nunca de query local — só o ML sabe dizer
// COMPONENT_NOT_MIGRATED_TO_UP/OUT_OF_STOCK_ERROR/LOGISTIC_TYPE_MISMATCH. Este módulo é puro
// (sem fetch, sem Supabase) para ser testável sem HTTP; `index.ts` injeta as implementações reais
// (ML + banco) via `BuscarComponentesDeps`.
//
// Módulo isomórfico só nesse sentido — NÃO importa `jsr:`/`Deno`, então roda igual em vitest.

/** Um componente candidato, já normalizado do shape bruto do ML (ver `parsePaginaML`). */
export interface CandidatoBrutoML {
  userProductId: string;
  title: string;
  type: 'available' | 'non_available';
  thumbnailUrl: string | null;
  categoryName: string | null;
  /** Soma de `stock.locations[].quantity`. null quando o ML não devolveu estoque. */
  estoque: number | null;
  reasons: { id: string; message: string }[];
}

/** `completo: false` = o ML falhou no meio; o que veio vale como parcial. */
export interface CandidatosML {
  produtos: CandidatoBrutoML[];
  completo: boolean;
}

export interface PaginaComponentesML {
  produtos: CandidatoBrutoML[];
  searchAfterHash: string | null;
}

/** Ponte `user_product_id → item_id` de um item local (GET /items/bulk?ids=...&attributes=status_code,body.id,body.user_product_id,body.price,body.category_id; ADR-0177).
 *  `preco-kit-virtual`/`preview-kit-virtual` exigem preço e categoria por componente — esta é a
 *  fonte confiável (service_role, org-scoped) para os dois, lida no mesmo multiget que já resolve
 *  a ponte, então não custa uma chamada extra ao ML. */
export interface ItemBridge {
  itemId: string;
  /** null quando o item local tem `variations[]` (não migrado para User Products) — não casa nunca. */
  userProductId: string | null;
  /** Preço de venda ATUAL do item no ML. null quando o ML não devolveu `price` (nunca vira 0). */
  precoAtualML: number | null;
  /** `category_id` do item no ML. null quando o ML não devolveu (preview-kit-virtual exige isso do principal). */
  categoriaMlId: string | null;
  /** `listing_type_id` do item no ML. null quando o ML não devolveu. */
  listingTypeId: string | null;
}

/** Dimensões/peso da linha local de `variacoes` (mesmo formato de `DimensoesFrete` em `src/lib/tarifa.ts`). */
export interface MedidasFrete {
  alturaCm: number | null;
  larguraCm: number | null;
  comprimentoCm: number | null;
  pesoGramas: number | null;
}

export interface CatalogoLocalItem {
  itemId: string;
  codigo: string | null;
  codigoPai: string | null;
  /** `variacoes.custo` — NUNCA `familias.custo_centavos` (custo de token de IA, não de produto). */
  custo: number | null;
  origem: 'nacional' | 'importado' | null;
  /** ADR-0154 D-9: não-null quando o componente é ele mesmo um kit vinculado (ADR-0151). */
  kitMultiplicador: number | null;
  /** Da MESMA linha de `variacoes` que deu o custo. null quando não há linha local. */
  medidas: MedidasFrete | null;
}

export interface ComponenteEnriquecido extends CandidatoBrutoML {
  itemId: string | null;
  codigo: string | null;
  codigoPai: string | null;
  custo: number | null;
  origem: 'nacional' | 'importado' | null;
  kitMultiplicador: number | null;
  /** Vem da ponte (`ItemBridge`), não do catálogo local — null quando o candidato não casou com item local. */
  precoAtualML: number | null;
  /** Idem. `preview-kit-virtual` exige isto do principal; sem ele, o front não pode liderar com este componente. */
  categoriaMlId: string | null;
  /** `listing_type_id` do item no ML (ponte). null quando não casou com item local. */
  listingTypeId: string | null;
  /** Do catálogo local — null quando o candidato não casou com linha local. */
  medidas: MedidasFrete | null;
}

export interface BuscarComponentesDeps {
  /** Uma página do buscador do ML. `searchAfterHash` null = primeira página. */
  buscarPagina: (searchAfterHash: string | null) => Promise<PaginaComponentesML>;
  /** Só quando o termo é um código da casa: os anúncios daquele código, buscados no ML um a um. */
  buscarPorCodigo?: () => Promise<CandidatosML>;
  /** Ids de item ML publicados pela org (familias.ml_item_id ∪ anuncios_externos_itens.item_externo_id). */
  listarItemIdsLocais: () => Promise<string[]>;
  /** Ponte user_product_id → item_id, já em lotes de 20 (limite do multiget do ML). */
  buscarUserProductIds: (itemIds: string[]) => Promise<ItemBridge[]>;
  /** Catálogo local (custo/origem/codigo/kit_multiplicador) dos item_ids informados. */
  buscarCatalogoLocal: (itemIds: string[]) => Promise<CatalogoLocalItem[]>;
}

export interface ResultadoBuscarComponentes {
  elegiveis: ComponenteEnriquecido[];
  inelegiveis: ComponenteEnriquecido[];
  /** true quando a paginação parou por defesa (hash repetido, página sem id novo, teto) e não
   *  porque o ML encerrou a lista — o front avisa e não conclui nada sobre o catálogo inteiro. */
  listaIncompleta: boolean;
}

/** URL de uma página do buscador. O cursor vai na QUERY STRING: medido em produção em
 *  2026-12-15 (204 componentes, 4 páginas), em `body.paging` o ML o ignora e repete a página 1. */
export function urlBuscaComponentes(
  api: string, sellerId: string, searchText: string | undefined, searchAfterHash: string | null,
): string {
  const params = new URLSearchParams({ limit: '50' }); // 50 é o teto do ML (limit=100 devolve 50)
  if (searchText) params.set('searchText', searchText);
  if (searchAfterHash) params.set('search_after_hash', searchAfterHash);
  return `${api}/users/${sellerId}/kits/components/search?${params.toString()}`;
}

// Teto de segurança: o hash pode nunca repetir por bug do ML (medido no spike 036 — travou
// repetindo o mesmo hash, mas o inverso, nunca repetir, também é um jeito de vazar memória).
// Hairfly (2026-12): 204 componentes = 4 páginas de 50; 40 páginas (2000) é folga generosa.
const MAX_PAGINAS = 40;
// A edge tem ~150 s de espera por resposta; cada página leva ~5,5 s. Parar antes e devolver o
// parcial (lista_incompleta) em vez de estourar e perder tudo. Folga de 60 s cobre a página em
// curso no pior caso (2 × timeout de 15 s + espera do 429) e a autenticação antes do laço.
// ponytail: recomeça sempre da página 1 — catálogo acima de ~800 componentes nunca passa do
// prazo; aí continuar do último cursor ou buscar no ML pelo termo digitado.
const PRAZO_PAGINACAO_MS = 90_000;

/**
 * Pagina o buscador do ML até o hash se repetir, faltar hash, ou uma página não trazer id novo
 * (o `search_after_hash` já observado no spike 036 pode repetir sem aviso — nunca confiar só em
 * "página vazia"). Deduplica por `userProductId` porque o ML pode reenviar itens já vistos.
 */
export async function buscarTodosComponentes(
  buscarPagina: BuscarComponentesDeps['buscarPagina'],
  prazoMs = PRAZO_PAGINACAO_MS,
  agora: () => number = Date.now,
): Promise<{ produtos: CandidatoBrutoML[]; completo: boolean }> {
  const idsVistos = new Set<string>();
  const hashesVistos = new Set<string>();
  const produtos: CandidatoBrutoML[] = [];
  let hash: string | null = null;
  const limite = agora() + prazoMs;

  for (let i = 0; i < MAX_PAGINAS; i++) {
    if (i > 0 && agora() >= limite) break;
    let pagina: PaginaComponentesML;
    try {
      pagina = await buscarPagina(hash);
    } catch (e) {
      // Sem nada lido, o erro sobe (502 para o front). Depois da 1ª página, o lido vale como parcial.
      if (produtos.length === 0) throw e;
      console.warn('buscar_componentes_pagina_falhou', { pagina: i + 1, erro: String(e) });
      break;
    }
    let novos = 0;
    for (const p of pagina.produtos) {
      if (idsVistos.has(p.userProductId)) continue;
      idsVistos.add(p.userProductId);
      produtos.push(p);
      novos++;
    }
    const proximoHash = pagina.searchAfterHash;
    if (!proximoHash) return { produtos, completo: true }; // o ML encerrou a lista
    if (hashesVistos.has(proximoHash) || novos === 0) break;
    hashesVistos.add(proximoHash);
    hash = proximoHash;
  }
  return { produtos, completo: false };
}

/** O buscador do ML reconhece título e MLB, nunca o SKU da casa (medido em 30/12/2026). Todo
 *  código da casa é só dígitos; 4+ evita tratar "12" (de "12 cores") como código. */
export function pareceCodigo(termo: string): boolean {
  return /^\d{4,}$/.test(termo);
}

const ITENS_PARALELOS = 4; // mesmo teto do multiget da ponte (leitura-ml.ts), para não estourar 429

/** Uma busca por MLB. Falha parcial vira `completo: false`; se nada respondeu, o erro sobe. */
export async function buscarComponentesDosItens(
  itemIds: string[],
  buscar: (itemId: string) => Promise<PaginaComponentesML>,
): Promise<CandidatosML> {
  const porId = new Map<string, CandidatoBrutoML>();
  const falhas: unknown[] = [];
  for (let i = 0; i < itemIds.length; i += ITENS_PARALELOS) {
    const respostas = await Promise.allSettled(itemIds.slice(i, i + ITENS_PARALELOS).map((id) => buscar(id)));
    for (const r of respostas) {
      if (r.status === 'rejected') falhas.push(r.reason);
      else for (const p of r.value.produtos) porId.set(p.userProductId, p);
    }
  }
  if (falhas.length > 0) {
    if (falhas.length === itemIds.length) throw falhas[0];
    console.warn('buscar_componentes_por_codigo_parcial', { falhas: falhas.length, erro: String(falhas[0]) });
  }
  return { produtos: [...porId.values()], completo: falhas.length === 0 };
}

/** Família embutida na linha de `variacoes` (o supabase-js devolve objeto ou array conforme o embed). */
export interface FamiliaDaVariacao {
  codigo_pai: string;
  origem: 'nacional' | 'importado' | null;
  kit_multiplicador: number | null;
}

/** Linha crua de `variacoes` + família, para enriquecer um item plano UP. */
export interface LinhaVariacaoPorCodigo {
  codigo: string;
  custo: number | null;
  altura_cm?: number | null;
  largura_cm?: number | null;
  comprimento_cm?: number | null;
  peso_gramas?: number | null;
  atualizado_em: string | null;
  familias: FamiliaDaVariacao | FamiliaDaVariacao[] | null;
}

/** Variação já resolvida para um item plano, com os campos que o kit consome. */
export interface VariacaoResolvida {
  custo: number | null;
  origem: 'nacional' | 'importado' | null;
  kitMultiplicador: number | null;
  medidas: MedidasFrete;
}

/** Dimensões/peso de uma linha de `variacoes` (coluna ausente/NULL vira null, nunca 0). */
export function medidasDaLinha(
  r: Pick<LinhaVariacaoPorCodigo, 'altura_cm' | 'largura_cm' | 'comprimento_cm' | 'peso_gramas'>,
): MedidasFrete {
  const n = (v: number | null | undefined) => (typeof v === 'number' ? v : null);
  return {
    alturaCm: n(r.altura_cm), larguraCm: n(r.largura_cm), comprimentoCm: n(r.comprimento_cm), pesoGramas: n(r.peso_gramas),
  };
}

/** Chave de resolução do item plano UP: o par (produto, SKU), nunca o SKU sozinho. */
export function chaveVariacao(codigoPai: string, codigo: string): string {
  return `${codigoPai}\u0000${codigo}`;
}

const instante = (v: string | null) => (v ? Date.parse(v) : -Infinity);
const familiaDe = (f: LinhaVariacaoPorCodigo['familias']) => (Array.isArray(f) ? f[0] : f) ?? null;

/**
 * `(codigo_pai, codigo)` → variação vigente. Pura.
 *
 * O item plano UP é ancorado pelo SKU, não por `variacao_id`: o ADR-0088 ("Ancoragem",
 * `unique (anuncio_externo_id, sku)`) diz que o SKU é a identidade estável e que `variacao_id`
 * muda a cada re-ingest — por isso a coluna é nullable e, medido em 2026-09-10, está NULL em
 * 156/156 linhas em produção. Resolver por ela deixava todo componente UP sem custo, origem e
 * kit_multiplicador na tela de montagem do kit.
 *
 * Mas o SKU sozinho NÃO identifica: 136 dos 156 SKUs de filho UP têm mais de uma variação com o
 * mesmo código (re-ingest, ADR-0108). A desambiguação é o `codigo_pai` do anúncio vendido — o
 * mesmo par que o RPC de estoque usa para achar a família canônica. Desempatar só por
 * `atualizado_em` seria repetir o erro registrado em `docs/reference/edge-functions.md`: o código
 * `26705421` existe em duas famílias com `atualizado_em` IDÊNTICO, e a escolha caiu na errada,
 * gravando o GTIN de outro produto.
 *
 * Dentro do mesmo `codigo_pai` a duplicata é re-ingest do MESMO produto, e aí o desempate do
 * ADR-0108 é legítimo: vence `atualizado_em` mais recente; ausente perde de qualquer data; empate
 * mantém a primeira. Custo e origem saem SEMPRE da mesma linha escolhida — origem define a
 * alíquota (8%/16%, ADR-0055) e não pode vir de uma linha e o custo de outra.
 */
export function escolherVariacaoPorCodigo(
  rows: LinhaVariacaoPorCodigo[],
): Map<string, VariacaoResolvida> {
  const vencedora = new Map<string, LinhaVariacaoPorCodigo>();
  for (const r of rows) {
    const fam = familiaDe(r.familias);
    if (!fam?.codigo_pai) continue; // sem família não há como escopar — não entra no mapa
    const chave = chaveVariacao(fam.codigo_pai, r.codigo);
    const atual = vencedora.get(chave);
    if (!atual || instante(r.atualizado_em) > instante(atual.atualizado_em)) vencedora.set(chave, r);
  }
  const resolvida = new Map<string, VariacaoResolvida>();
  for (const [chave, r] of vencedora) {
    const fam = familiaDe(r.familias);
    resolvida.set(chave, {
      custo: r.custo,
      origem: fam?.origem ?? null,
      kitMultiplicador: fam?.kit_multiplicador ?? null,
      medidas: medidasDaLinha(r),
    });
  }
  return resolvida;
}

/** Enriquece cada candidato com o catálogo local, via a ponte user_product_id → item_id. */
export function enriquecerComponentes(
  candidatos: CandidatoBrutoML[],
  bridges: ItemBridge[],
  catalogo: CatalogoLocalItem[],
): ComponenteEnriquecido[] {
  const bridgePorUserProduct = new Map<string, ItemBridge>();
  for (const b of bridges) {
    if (b.userProductId) bridgePorUserProduct.set(b.userProductId, b);
  }
  const catalogoPorItemId = new Map(catalogo.map((c) => [c.itemId, c]));

  return candidatos.map((c): ComponenteEnriquecido => {
    const bridge = bridgePorUserProduct.get(c.userProductId) ?? null;
    const itemId = bridge?.itemId ?? null;
    const local = itemId ? catalogoPorItemId.get(itemId) ?? null : null;
    return {
      ...c,
      itemId,
      codigo: local?.codigo ?? null,
      codigoPai: local?.codigoPai ?? null,
      custo: local?.custo ?? null,
      origem: local?.origem ?? null,
      kitMultiplicador: local?.kitMultiplicador ?? null,
      precoAtualML: bridge?.precoAtualML ?? null,
      categoriaMlId: bridge?.categoriaMlId ?? null,
      listingTypeId: bridge?.listingTypeId ?? null,
      medidas: local?.medidas ?? null,
    };
  });
}

/** Orquestra busca no ML + ponte + catálogo local, e separa elegíveis de inelegíveis (D-12). */
export async function buscarComponentesKitVirtual(
  deps: BuscarComponentesDeps,
): Promise<ResultadoBuscarComponentes> {
  // A cadeia local (ids → ponte multiget → catálogo) não depende da busca no ML: roda inteira
  // em paralelo com a paginação (cursor, sequencial por natureza), em vez de esperar ela acabar.
  const cadeiaLocal = (async () => {
    const itemIdsLocais = await deps.listarItemIdsLocais();
    const bridges = itemIdsLocais.length ? await deps.buscarUserProductIds(itemIdsLocais) : [];
    const itemIdsComUserProduct = bridges.filter((b) => b.userProductId).map((b) => b.itemId);
    const catalogo = itemIdsComUserProduct.length
      ? await deps.buscarCatalogoLocal(itemIdsComUserProduct)
      : [];
    return { bridges, catalogo };
  })();
  const [porTexto, porCodigo, { bridges, catalogo }] = await Promise.all([
    buscarTodosComponentes(deps.buscarPagina),
    deps.buscarPorCodigo?.() ?? { produtos: [], completo: true },
    cadeiaLocal,
  ]);
  const candidatos = [...new Map([...porTexto.produtos, ...porCodigo.produtos].map((p) => [p.userProductId, p])).values()];

  const enriquecidos = enriquecerComponentes(candidatos, bridges, catalogo);
  return {
    elegiveis: enriquecidos.filter((c) => c.type === 'available'),
    inelegiveis: enriquecidos.filter((c) => c.type !== 'available'),
    listaIncompleta: !porTexto.completo || !porCodigo.completo,
  };
}

// ─── Parsing do shape bruto do ML ──────────────────────────────────────────

interface ProdutoMLRaw {
  id?: string | null;
  title?: string | null;
  type?: string | null;
  thumbnail?: { secure_url?: string | null } | null;
  category_name?: string | null;
  stock?: { locations?: { quantity?: number | null }[] | null } | null;
  reasons?: { id?: string | null; message?: string | null }[] | null;
}

interface PaginaMLRaw {
  products?: ProdutoMLRaw[] | null;
  paging?: { search_after_hash?: string | null } | null;
}

function somarEstoque(stock: ProdutoMLRaw['stock']): number | null {
  const locations = stock?.locations;
  if (!locations || locations.length === 0) return null;
  return locations.reduce((total, l) => total + (l.quantity ?? 0), 0);
}

/** Normaliza a resposta bruta de `POST /kits/components/search` — pura, sem I/O. */
export function parsePaginaML(raw: unknown): PaginaComponentesML {
  // Sem `products` não é "página vazia sem cursor" (= fim da lista): é resposta inválida.
  if (!Array.isArray((raw as PaginaMLRaw | null)?.products)) {
    throw new Error(`ML kits/components/search: resposta sem products: ${JSON.stringify(raw)?.slice(0, 200)}`);
  }
  const r = raw as PaginaMLRaw;
  const produtos: CandidatoBrutoML[] = (r.products ?? [])
    .filter((p): p is ProdutoMLRaw & { id: string } => typeof p?.id === 'string' && p.id.length > 0)
    .map((p) => ({
      userProductId: p.id,
      title: p.title ?? '',
      type: p.type === 'available' ? 'available' : 'non_available',
      thumbnailUrl: p.thumbnail?.secure_url ?? null,
      categoryName: p.category_name ?? null,
      estoque: somarEstoque(p.stock),
      reasons: (p.reasons ?? [])
        .filter((x): x is { id: string; message: string } => typeof x?.id === 'string' && typeof x?.message === 'string'),
    }));
  const hash = r.paging?.search_after_hash ?? null;
  if (hash !== null && (typeof hash !== 'string' || hash === '')) {
    throw new Error(`ML kits/components/search: cursor inválido: ${JSON.stringify(hash)}`);
  }
  return { produtos, searchAfterHash: hash };
}
