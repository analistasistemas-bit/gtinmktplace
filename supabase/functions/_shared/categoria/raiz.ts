// Emenda ADR-0044 (2026-12-02): a trava de cor em categoria sem atributo de cor só vale para a
// raiz Beleza (MLB1246). A raiz vem de `GET /categories/{id}` (público) → `path_from_root[0].id`.
import { redisGet, redisSet } from '../redis/client.ts';
import { ehCategoriaMlValida } from './schema.ts';

const TTL_S = 30 * 24 * 60 * 60; // árvore de categorias muda raro (mesmo TTL de catpath).
const RE_ID = /^MLB\d+$/;

/**
 * Resolve com `fallback` se `p` não resolver em `ms`; rejeição também vira `fallback`.
 * Mesma ideia de domain-discovery.ts, mas engolindo a rejeição: quem chama quer "valor ou neutro".
 */
export function comPrazo<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), ms); });
  return Promise.race([p.catch(() => fallback), prazo]).finally(() => clearTimeout(timer));
}

export interface DepsRaiz {
  fetchFn?: typeof fetch;
  cacheGet?: (chave: string) => Promise<string | null>;
  cacheSet?: (chave: string, valor: string, ttlSegundos: number) => Promise<void>;
  /** Orçamento TOTAL da leitura. */
  timeoutMs?: number;
}

/** Id da categoria raiz (ex.: 'MLB1246'). Best-effort: qualquer falha ou atraso → null, nunca lança. */
export function lerRaizCategoria(categoriaId: string, deps: DepsRaiz = {}): Promise<string | null> {
  const fetchFn = deps.fetchFn ?? fetch;
  const cacheGet = deps.cacheGet ?? redisGet;
  const cacheSet = deps.cacheSet ?? redisSet;
  const orcamento = deps.timeoutMs ?? 3_000;

  const ler = async (): Promise<string | null> => {
    // Guard de SSRF: o id vira caminho de URL (mesmo guard de lerSchemaAtributos).
    if (!ehCategoriaMlValida(categoriaId)) return null;
    const key = `catraiz:${categoriaId}`;
    const cached = await comPrazo(cacheGet(key), Math.min(500, orcamento), null);
    if (cached && RE_ID.test(cached)) return cached;
    const r = await fetchFn(`https://api.mercadolibre.com/categories/${categoriaId}`, { signal: AbortSignal.timeout(orcamento) });
    if (!r.ok) return null;
    const json = await r.json().catch(() => null) as { path_from_root?: Array<{ id?: unknown }> } | null;
    const raiz = json?.path_from_root?.[0]?.id;
    if (typeof raiz !== 'string' || !RE_ID.test(raiz)) return null;
    // Gravação não segura a resposta; falha nunca é cacheada (só chega aqui id válido).
    cacheSet(key, raiz, TTL_S).catch(() => {});
    return raiz;
  };

  return comPrazo(ler(), orcamento, null);
}
