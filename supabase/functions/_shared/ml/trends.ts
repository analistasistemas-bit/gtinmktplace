import { redisGet, redisSet } from '../redis/client.ts';
import { ehCategoriaMlValida } from '../categoria/schema.ts';

// ADR-0216 — buscas mais feitas da categoria (GET /trends/MLB/{categoria}, autenticado). O ML devolve
// até ~50 termos que mudam por semana; cache de 1 dia. Resiliente: rede/4xx/formato → [] (a cascata
// do Modelo cai para "só IA").
const TTL_S = 24 * 60 * 60;

export function parseTrends(body: unknown): string[] {
  if (!Array.isArray(body)) return [];
  return body
    .map((t) => (t && typeof (t as { keyword?: unknown }).keyword === 'string' ? (t as { keyword: string }).keyword.trim() : ''))
    .filter(Boolean);
}

export async function lerBuscasCategoria(token: string, categoriaId: string): Promise<string[]> {
  if (!ehCategoriaMlValida(categoriaId)) return [];
  const key = `trends:v1:${categoriaId}`;
  const cached = await redisGet(key).catch(() => null);
  if (cached) {
    try { return JSON.parse(cached) as string[]; } catch { /* cache corrompido: relê */ }
  }
  try {
    const r = await fetch(`https://api.mercadolibre.com/trends/MLB/${categoriaId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!r.ok) return [];
    const buscas = parseTrends(await r.json().catch(() => null));
    if (buscas.length) await redisSet(key, JSON.stringify(buscas), TTL_S).catch(() => {});
    return buscas;
  } catch (e) {
    console.error('trends_falhou', categoriaId, e instanceof Error ? e.message : e);
    return [];
  }
}
