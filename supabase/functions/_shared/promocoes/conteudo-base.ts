// Fora de cadastro.ts: o front importa aquele arquivo e não pode puxar categoria/ (Redis, Deno).
import { unidadesPorPack, type AtributoML } from '../categoria/atributos.ts';

/** Conteúdo que cada base de kit declara no ML (`unidadesPorPack`, a mesma leitura de quem publica o kit). Lotes da
 *  mesma base que divergem ou não declaram → fora do mapa (não sabido). */
export function conteudoDasBases(familiasBase: { codigo_pai: string; atributos_ml: unknown }[]): Map<string, number> {
  const m = new Map<string, number | null>();
  for (const f of familiasBase) {
    const n = Array.isArray(f.atributos_ml) ? unidadesPorPack(f.atributos_ml as AtributoML[]) ?? null : null;
    const pai = f.codigo_pai.trim();
    m.set(pai, m.has(pai) && m.get(pai) !== n ? null : n);
  }
  return new Map([...m].filter((e): e is [string, number] => e[1] != null));
}
