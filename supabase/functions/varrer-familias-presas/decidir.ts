// ADR-0226: quando uma família em 'publicando' é dada como presa (nenhum job vai movê-la).
// Função pura: a edge lê banco e QStash; aqui só a regra. Dúvida = não marcar.

export const PRESA_APOS_MIN = 30;
export const FILA_PARADA_APOS_MIN = 15;

/** Estado somado das filas `publish-ml-<dono>` de todos os donos da org (o kit encadeado vai na fila do dono da
 * família base, que pode ser outro usuário). `ultimoEventoMs` = evento nos últimos 15 min, ou null. `null` = ilegível. */
export interface EstadoFila { lag: number; pausada: boolean; ultimoEventoMs: number | null }

export interface CandidataPresa { id: string; org_id: string; publicando_desde: string | null }

export function familiasPresas(
  candidatas: CandidataPresa[],
  ctx: { agora: number; filas: Map<string, EstadoFila | null>; adiadas: Set<string>; emComposicao: Set<string> },
): string[] {
  return candidatas.filter((f) => {
    if (!f.publicando_desde) return false;
    if (ctx.agora - Date.parse(f.publicando_desde) < PRESA_APOS_MIN * 60_000) return false;
    if (ctx.adiadas.has(f.id) || ctx.emComposicao.has(f.id)) return false;
    const fila = ctx.filas.get(f.org_id);
    if (!fila || fila.pausada || fila.lag > 0) return false;
    return fila.ultimoEventoMs === null || ctx.agora - fila.ultimoEventoMs >= FILA_PARADA_APOS_MIN * 60_000;
  }).map((f) => f.id);
}
