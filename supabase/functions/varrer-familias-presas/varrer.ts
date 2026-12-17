// ADR-0226: marca como 'erro' a família que ficou em 'publicando' sem nenhum job que a mova.
// Nunca escreve no ML. Leitura que falha lança (a QStash repete a rodada); fila ilegível = não marca.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { paginarTudo } from '../_shared/pagina.ts';
import { familiasPresas, PRESA_APOS_MIN, type EstadoFila } from './decidir.ts';

export const MENSAGEM_PRESA = 'Atualização interrompida: o processamento parou sem confirmar o resultado. O Mercado Livre '
  + 'pode ter recebido parte ou toda a alteração. Confira o anúncio antes de clicar em Reenviar.';

/** Rodada 4 (17/12): lote 'publicando' sem mudança há este tempo é reavaliado (o trigger update_lote_counters toca o lote,
 * e com ele `atualizado_em`, a cada mudança de status de família). */
export const LOTE_PARADO_APOS_MIN = 10;

// Blocos de 100 ids mantêm cada `.in()` abaixo do limite de ~16 KB da URL do PostgREST.
const BLOCO_IN = 100;

export interface DepsVarredura {
  admin: SupabaseClient;
  lerFila: (userId: string) => Promise<EstadoFila | null>;
  finalizarLote: (loteId: string) => Promise<void>;
  notificar: (orgId: string, texto: string) => Promise<unknown>;
  agora: number;
}

type Candidata = { id: string; org_id: string; lote_id: string; codigo_pai: string; publicando_desde: string };

/** Soma as filas de todos os donos: qualquer uma ilegível = org ilegível. */
function somarFilas(filas: Array<EstadoFila | null>): EstadoFila | null {
  if (filas.some((f) => f === null)) return null;
  const eventos = filas.map((f) => f!.ultimoEventoMs).filter((t): t is number => t !== null);
  return {
    lag: filas.reduce((s, f) => s + f!.lag, 0),
    pausada: filas.some((f) => f!.pausada),
    ultimoEventoMs: eventos.length ? Math.max(...eventos) : null,
  };
}

/** Donos de fila da org: membros atuais + quem é dono de alguma família (membro antigo ainda pode ter fila). */
async function donosDaOrg(admin: SupabaseClient, orgId: string): Promise<Set<string>> {
  const membros = await paginarTudo<{ id: string }>((de, ate) =>
    admin.from('profiles').select('id').eq('org_id', orgId).order('id').range(de, ate));
  const familias = await paginarTudo<{ user_id: string }>((de, ate) =>
    admin.from('familias').select('user_id').eq('org_id', orgId).order('id').range(de, ate));
  return new Set([...membros.map((m) => m.id), ...familias.map((f) => f.user_id)]);
}

/**
 * Rodada 4 (17/12): o worker que passa do corte de 130 s responde sem finalizar o lote; se era a última família, o lote
 * ficava 'publicando' para sempre. `finalizarLote` (talvezFinalizarLote) não mexe enquanto houver família publicando.
 */
async function reavaliarLotesParados(d: DepsVarredura): Promise<string[]> {
  const limite = new Date(d.agora - LOTE_PARADO_APOS_MIN * 60_000).toISOString();
  const lotes = await paginarTudo<{ id: string }>((de, ate) => d.admin.from('lotes')
    .select('id').eq('status', 'publicando').lt('atualizado_em', limite).order('id').range(de, ate))
    .catch((e: Error) => { throw new Error(`ler lotes parados: ${e.message}`); });
  const falhas: string[] = [];
  for (const l of lotes) {
    try { await d.finalizarLote(l.id); } catch (e) { falhas.push(`finalizar lote ${l.id}: ${(e as Error).message}`); }
  }
  return falhas;
}

export async function varrerFamiliasPresas(d: DepsVarredura): Promise<{ candidatas: number; marcadas: number }> {
  // Depois das famílias (as marcadas agora já entram na contagem do lote); roda mesmo se a parte das famílias falhar.
  const r = await varrerSoFamilias(d).catch((e: Error) => e);
  const falhasLotes = await reavaliarLotesParados(d);
  if (r instanceof Error) throw r;
  if (falhasLotes.length) throw new Error(`reavaliar lotes parados falhou: ${falhasLotes.join('; ')}`);
  return r;
}

async function varrerSoFamilias(d: DepsVarredura): Promise<{ candidatas: number; marcadas: number }> {
  const limite = new Date(d.agora - PRESA_APOS_MIN * 60_000).toISOString();
  // Todas as candidatas, sem corte: um corte antes da checagem de fila deixaria uma org bloqueada ocupar toda rodada.
  const candidatas = await paginarTudo<Candidata>((de, ate) => d.admin.from('familias')
    .select('id, org_id, lote_id, codigo_pai, publicando_desde')
    .eq('status', 'publicando').lt('publicando_desde', limite).order('id').range(de, ate))
    .catch((e: Error) => { throw new Error(`ler candidatas: ${e.message}`); });
  if (candidatas.length === 0) return { candidatas: 0, marcadas: 0 };

  const adiadas = new Set<string>();
  const emComposicao = new Set<string>();
  for (let i = 0; i < candidatas.length; i += BLOCO_IN) {
    const ids = candidatas.slice(i, i + BLOCO_IN).map((f) => f.id);
    const { data: a, error: errAdiadas } = await d.admin.from('ml_escritas_adiadas')
      .select('familia_id').in('familia_id', ids);
    if (errAdiadas) throw new Error(`ler escritas adiadas: ${errAdiadas.message}`);
    for (const r of a ?? []) adiadas.add(r.familia_id as string);
    const { data: raizes, error: errRaizes } = await d.admin.from('anuncios_externos')
      .select('mudando_composicao_familia_id').eq('mudando_composicao', true).in('mudando_composicao_familia_id', ids);
    if (errRaizes) throw new Error(`ler composição UP: ${errRaizes.message}`);
    for (const r of raizes ?? []) emComposicao.add(r.mudando_composicao_familia_id as string);
  }

  const filas = new Map<string, EstadoFila | null>();
  for (const org of new Set(candidatas.map((f) => f.org_id))) {
    const donos = await donosDaOrg(d.admin, org);
    const estados: Array<EstadoFila | null> = [];
    for (const dono of donos) estados.push(await d.lerFila(dono).catch(() => null));
    filas.set(org, somarFilas(estados));
  }
  const presas = new Set(familiasPresas(candidatas, { agora: d.agora, filas, adiadas, emComposicao }));

  // Guarda por família: status E o mesmo `publicando_desde` lido. Um Reenviar no meio renova o
  // `publicando_desde` (trigger), então uma rodada atrasada não derruba a tentativa nova.
  // Falha numa família não aborta as outras: as já marcadas precisam do lote finalizado e do aviso.
  const marcadas: Candidata[] = [];
  const falhas: string[] = [];
  for (const f of candidatas.filter((c) => presas.has(c.id))) {
    const { data: linha, error: errMarcar } = await d.admin.from('familias')
      .update({ status: 'erro', erro_mensagem: MENSAGEM_PRESA })
      .eq('id', f.id).eq('status', 'publicando').eq('publicando_desde', f.publicando_desde)
      .select('id');
    if (errMarcar) falhas.push(`${f.id}: ${errMarcar.message}`);
    else if (linha?.length) marcadas.push(f);
  }

  for (const lote of new Set(marcadas.map((f) => f.lote_id))) {
    try { await d.finalizarLote(lote); } catch (e) { falhas.push(`finalizar lote ${lote}: ${(e as Error).message}`); }
  }
  const porOrg = new Map<string, string[]>();
  for (const f of marcadas) porOrg.set(f.org_id, [...(porOrg.get(f.org_id) ?? []), f.codigo_pai]);
  for (const [org, codigos] of porOrg) {
    const lista = codigos.slice(0, 10).join(', ') + (codigos.length > 10 ? '…' : '');
    const texto = `⚠️ ${codigos.length} produto(s) parado(s) em "publicando" foram marcados como erro (${lista}). `
      + 'O Mercado Livre pode ter recebido a alteração: confira o anúncio antes de clicar em Reenviar na Revisão do lote.';
    try { await d.notificar(org, texto); }
    catch (e) { console.error(`aviso de famílias presas falhou (${org}):`, (e as Error).message); }
  }
  // Lança só depois de finalizar e avisar: a QStash repete a rodada e as que falharam voltam a ser avaliadas.
  if (falhas.length) throw new Error(`marcar presas falhou: ${falhas.join('; ')}`);
  return { candidatas: candidatas.length, marcadas: marcadas.length };
}
