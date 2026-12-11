import { redisGet, redisSet } from '../redis/client.ts';
import { ehCategoriaMlValida } from '../categoria/schema.ts';

// Preditor nativo de categoria do ML (ADR-0026 / E3). domain_discovery devolve um array
// ORDENADO por relevância; o topo é a melhor categoria-folha. Validado com token real (probe
// 2026-06-14): caneta→MLB44014, furadeira→MLB189007, shampoo→MLB1265, caderno→MLB105305.
export interface CategoriaCandidata {
  domainId: string;
  domainName: string;
  categoriaId: string;
  categoriaNome: string;
}

/** Mapeia a resposta do domain_discovery (preserva a ordem; descarta item sem category_id). */
export function parseDomainDiscovery(body: unknown): CategoriaCandidata[] {
  if (!Array.isArray(body)) return [];
  return body
    .filter(
      (x): x is Record<string, string> =>
        !!x && typeof (x as { category_id?: unknown }).category_id === 'string' &&
        (x as { category_id: string }).category_id.length > 0,
    )
    .map((x) => ({
      domainId: String(x.domain_id ?? ''),
      domainName: String(x.domain_name ?? ''),
      categoriaId: x.category_id,
      categoriaNome: String(x.category_name ?? ''),
    }));
}

const TTL_S = 30 * 24 * 60 * 60; // 30d — categorização muda raro; cache verificável (reprocessar invalida).

function chaveCache(q: string): string {
  const norm = q.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
  return `dd:${norm.slice(0, 120)}`;
}

/** Valida um ID MLB diretamente na API oficial; null indica que a query é texto comum. */
export async function buscarCategoriaDireta(
  query: string,
  fetchFn: typeof fetch = fetch,
): Promise<CategoriaCandidata[] | null> {
  const categoriaId = (query ?? '').trim().toUpperCase();
  if (!/^MLB\d+$/.test(categoriaId)) return null;

  try {
    const r = await fetchFn(`https://api.mercadolibre.com/categories/${categoriaId}`);
    if (!r.ok) return [];
    const json = await r.json().catch(() => null) as { id?: unknown; name?: unknown } | null;
    if (json?.id !== categoriaId || typeof json.name !== 'string' || !json.name.trim()) return [];
    return [{
      domainId: '',
      domainName: '',
      categoriaId,
      categoriaNome: json.name.trim(),
    }];
  } catch {
    return [];
  }
}

/** domain_discovery direto no ML, sem cache (a trava de categoria não pode recusar com lista velha). Lança em erro de rede/abort. */
export async function consultarDomainDiscovery(token: string, q: string, signal?: AbortSignal): Promise<CategoriaCandidata[]> {
  const r = await fetch(
    `https://api.mercadolibre.com/sites/MLB/domain_discovery/search?limit=8&q=${encodeURIComponent(q)}`,
    { headers: { Authorization: `Bearer ${token}` }, signal },
  );
  if (!r.ok) return [];
  return parseDomainDiscovery(await r.json().catch(() => null));
}

/** Busca a categoria prevista pelo ML. Resiliente: rede/4xx → []. Cacheado no Redis. */
export async function buscarCategoriaPreditor(token: string, query: string): Promise<CategoriaCandidata[]> {
  const q = (query ?? '').trim();
  if (!q) return [];
  const direta = await buscarCategoriaDireta(q);
  if (direta !== null) return direta;
  const key = chaveCache(q);
  const cached = await redisGet(key).catch(() => null);
  // [] nunca vem do cache: resposta vazia pode ser falha do ML e calaria a trava de categoria por 30 dias.
  if (cached) {
    const lista = JSON.parse(cached) as CategoriaCandidata[];
    if (lista.length > 0) return lista;
  }

  const candidatos = await consultarDomainDiscovery(token, q).catch(() => [] as CategoriaCandidata[]);
  if (candidatos.length > 0) await redisSet(key, JSON.stringify(candidatos), TTL_S).catch(() => {});
  return candidatos;
}

const TTL_NOME_S = 30 * 24 * 60 * 60; // mesmo TTL de buscarCategoriaPreditor — nome de categoria muda raro.

/**
 * Nome humano de uma categoria pelo ID (GET /categories/{id}). Usado só para a sugestão do
 * concorrente (ADR-0057) — os resultados de busca já trazem o nome via domain_discovery.
 * Resiliente: rede/4xx → null (sugestão simplesmente não aparece). Cacheado no Redis.
 */
export async function buscarNomeCategoria(
  token: string,
  categoriaId: string,
  fetchFn: typeof fetch = fetch,
): Promise<string | null> {
  // Guard de SSRF (achado F4, CLAUDE-SECURITY-20260822-113640): categoriaId chega de
  // familias.concorrencia_categoria_id, coluna livre pro cliente escrever, e é interpolada
  // aqui numa URL chamada com o token do vendedor — mesmo guard que os irmãos já aplicam.
  if (!ehCategoriaMlValida(categoriaId)) return null;
  const key = `catnome:${categoriaId}`;
  const cached = await redisGet(key).catch(() => null);
  if (cached) return cached;

  const r = await fetchFn(`https://api.mercadolibre.com/categories/${categoriaId}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) return null;
  const json = await r.json().catch(() => null) as { name?: string } | null;
  const nome = json?.name ?? null;
  if (nome) await redisSet(key, nome, TTL_NOME_S).catch(() => {});
  return nome;
}


const TTL_DOMINIO_S = 30 * 24 * 60 * 60; // mesmo TTL do nome — domínio de categoria muda raro.

/**
 * Domínio de catálogo de uma categoria (`GET /categories/{id}` → `settings.catalog_domain`).
 * Contrato confirmado com token real (2026-08-22): MLB277750 → MLB-BABY_CREAMS_AND_OINTMENTS,
 * MLB1262 → MLB-BODY_SKIN_CARE_PRODUCTS — mesmo formato do `domain_id` das fichas, comparável
 * por igualdade de string. Resiliente: rede/4xx/campo ausente → null. Cacheado no Redis.
 */
export async function buscarDominioCategoria(
  token: string,
  categoriaId: string,
  fetchFn: typeof fetch = fetch,
): Promise<string | null> {
  // Mesmo guard de SSRF de buscarNomeCategoria (achado F4): id vira URL com token do vendedor.
  if (!ehCategoriaMlValida(categoriaId)) return null;
  const key = `catdom:${categoriaId}`;
  const cached = await redisGet(key).catch(() => null);
  if (cached) return cached;

  const r = await fetchFn(`https://api.mercadolibre.com/categories/${categoriaId}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) return null;
  const json = await r.json().catch(() => null) as { settings?: { catalog_domain?: string } } | null;
  const dominio = json?.settings?.catalog_domain ?? null;
  if (dominio) await redisSet(key, dominio, TTL_DOMINIO_S).catch(() => {});
  return dominio;
}

const TTL_CAMINHO_S = 30 * 24 * 60 * 60; // mesmo TTL de catnome/catdom — árvore de categorias muda raro.

/** Resolve com `fallback` se `p` não resolver em `ms` (o timer é limpo em seguida). */
function comPrazo<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), ms); });
  return Promise.race([p, prazo]).finally(() => clearTimeout(timer));
}

export interface DepsCaminhoCategoria {
  fetchFn?: typeof fetch;
  cacheGet?: (chave: string) => Promise<string | null>;
  cacheSet?: (chave: string, valor: string, ttlSegundos: number) => Promise<void>;
  /** Orçamento TOTAL do enriquecimento (as leituras correm em paralelo). */
  timeoutMs?: number;
}

/**
 * Caminho completo de cada categoria (`GET /categories/{id}` público → `path_from_root[].name`
 * unido por " > ", ex. "Bebês > Roupas de Bebê > Shorts"), p/ o desempate por IA distinguir
 * categorias-irmãs por público (ADR-0026 emenda 2026-10-17). Best-effort e isolado por id:
 * cache miss/rede/4xx/timeout → o id simplesmente fica fora do mapa. Nunca lança. Toda espera é
 * limitada: leitura do Redis com prazo próprio, fetch com AbortSignal e cada id com o orçamento
 * total, então o conjunto devolve em ~timeoutMs mesmo com rede ou Redis pendurados.
 */
export async function buscarCaminhosCategorias(
  ids: string[],
  deps: DepsCaminhoCategoria = {},
): Promise<Record<string, string>> {
  const fetchFn = deps.fetchFn ?? fetch;
  const cacheGet = deps.cacheGet ?? redisGet;
  const cacheSet = deps.cacheSet ?? redisSet;
  const orcamento = deps.timeoutMs ?? 3_000;
  const prazoRedis = Math.min(500, Math.floor(orcamento / 3));

  const um = async (id: string): Promise<string | null> => {
    // Guard de SSRF: o id vira caminho de URL (mesmo guard de buscarNomeCategoria).
    if (!ehCategoriaMlValida(id)) return null;
    const key = `catpath:${id}`;
    const cached = await comPrazo(cacheGet(key).catch(() => null), prazoRedis, null);
    if (cached) return cached;
    const r = await fetchFn(`https://api.mercadolibre.com/categories/${id}`, { signal: AbortSignal.timeout(orcamento) });
    if (!r.ok) return null;
    const json = await r.json().catch(() => null) as { path_from_root?: Array<{ name?: unknown }> } | null;
    const nomes = (json?.path_from_root ?? [])
      .map((n) => (typeof n?.name === 'string' ? n.name.trim() : ''))
      .filter(Boolean);
    if (nomes.length === 0) return null;
    const caminho = nomes.join(' > ');
    // Gravação não segura a resposta: falha/lentidão do Redis só perde o cache.
    cacheSet(key, caminho, TTL_CAMINHO_S).catch(() => {});
    return caminho;
  };

  const unicos = [...new Set(ids)];
  const lidos = await Promise.all(unicos.map((id) => comPrazo(um(id).catch(() => null), orcamento, null)));
  const out: Record<string, string> = {};
  unicos.forEach((id, i) => { const c = lidos[i]; if (c) out[id] = c; });
  return out;
}
