// Leituras do worker `conferir-estoque-ml` (ADR-0234). Toda falha lança: lista vazia por erro fecharia casos.
// Só import de tipo do jsr, para o vitest carregar. Toda lista é paginada com ordem única.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { paginarTudo } from '../_shared/pagina.ts';
import type { Caso } from '../_shared/estoque/divergencia.ts';

export interface Anuncio {
  itemId: string;
  codigoPai: string;
  /** `codigoPai` por SKU: o mesmo item pode vir de duas raízes. */
  skus: { codigo: string; variacaoId: string | null; codigoPai: string }[];
}

/** Saldo, nome, produto e kit vinculado da família canônica do SKU (mesma âncora de `ajustar_estoque`). */
export interface SaldoLocal {
  estoque: number; codigoPai: string; produto: string | null; kitVinculado: boolean; emRevisao: boolean;
}

/** Planilha ainda não publicada: a família nova já é a canônica, mas o saldo dela não foi ao ML. */
const EM_REVISAO = ['pendente', 'processando', 'pronto', 'publicando'];

export const emLotes = <T>(itens: T[], tamanho = 200): T[][] =>
  Array.from({ length: Math.ceil(itens.length / tamanho) }, (_, i) => itens.slice(i * tamanho, (i + 1) * tamanho));

interface LinhaPai {
  id: string; status: string; codigo_pai: string; item_externo_id: string | null;
  variacoes_externas: Record<string, { variation_id?: string | number | null }> | null;
}
interface LinhaFilho {
  anuncio_externo_id: string; sku: string; item_externo_id: string | null; retirado: boolean; status: string;
}
/** Filho no meio de uma operação: o item pode ou não existir no ML. */
const FILHO_EM_TRANSICAO = ['remocao_pendente', 'compensacao_pendente', 'criacao_incerta', 'pendente', 'erro'];

/**
 * Anúncios do ML que o envio de estoque alcança: `anuncios_externos` e os filhos (User Products: pai com filhos não
 * entra pelo próprio id, cada filho vivo é um item plano).
 * `emTransicao` = item cuja linha segue lá, mas fora de publicado: não é lido e não fecha caso.
 */
export async function lerAnuncios(
  admin: SupabaseClient, orgId: string,
): Promise<{ anuncios: Anuncio[]; emTransicao: Set<string> }> {
  const pais = await paginarTudo<LinhaPai>((de, ate) => admin.from('anuncios_externos')
    .select('id, status, codigo_pai, item_externo_id, variacoes_externas')
    .eq('org_id', orgId).eq('canal', 'mercado_livre').order('id').range(de, ate));
  // Retirados vêm junto: pai com todos os filhos retirados não volta a ser tratado como legado.
  const filhos = await paginarTudo<LinhaFilho>((de, ate) => admin.from('anuncios_externos_itens')
    .select('anuncio_externo_id, sku, item_externo_id, retirado, status').eq('org_id', orgId).order('id').range(de, ate));
  const porId = new Map(pais.map((p) => [p.id, p]));
  const comFilhos = new Set<string>();
  const anuncios = new Map<string, Anuncio>(); // um item_externo_id só uma vez
  const emTransicao = new Set<string>();

  const juntar = (itemId: string, codigoPai: string, skus: [string, string | null][]) => {
    const a = anuncios.get(itemId) ?? { itemId, codigoPai, skus: [] };
    // Duas origens no mesmo item: une os SKUs (repetido contaria como vínculo ambíguo).
    for (const [codigo, variacaoId] of skus) {
      if (!a.skus.some((s) => s.codigo === codigo)) a.skus.push({ codigo, variacaoId, codigoPai });
    }
    anuncios.set(itemId, a);
  };

  for (const f of filhos) {
    comFilhos.add(f.anuncio_externo_id);
    const pai = porId.get(f.anuncio_externo_id);
    if (!pai || f.retirado || !f.item_externo_id) continue;
    if (pai.status !== 'publicado' || FILHO_EM_TRANSICAO.includes(f.status)) emTransicao.add(f.item_externo_id);
    else if (!anuncios.has(f.item_externo_id)) juntar(f.item_externo_id, pai.codigo_pai, [[f.sku, null]]);
  }
  const dosFilhos = new Set(anuncios.keys());
  for (const p of pais) {
    if (!p.item_externo_id || comFilhos.has(p.id) || dosFilhos.has(p.item_externo_id)) continue;
    if (p.status !== 'publicado') { emTransicao.add(p.item_externo_id); continue; }
    juntar(p.item_externo_id, p.codigo_pai, Object.entries(p.variacoes_externas ?? {}).map(
      ([codigo, v]) => [codigo, v?.variation_id == null ? null : String(v.variation_id)],
    ));
  }
  return { anuncios: [...anuncios.values()], emTransicao };
}

interface LinhaVariacao {
  codigo: string; estoque: number;
  familias: {
    id: string; criado_em: string; status: string; codigo_pai: string; nome_pai: string | null; kit_multiplicador: number | null;
  };
}

/** SKU sem variação local não aparece no mapa. */
export async function lerSaldos(admin: SupabaseClient, orgId: string, codigos: string[]): Promise<Map<string, SaldoLocal>> {
  const canonica = new Map<string, LinhaVariacao>();
  for (const lote of emLotes(codigos)) {
    const linhas = await paginarTudo<LinhaVariacao>((de, ate) => admin.from('variacoes')
      .select('codigo, estoque, familias!inner(id, criado_em, status, codigo_pai, nome_pai, kit_multiplicador)')
      .eq('org_id', orgId).in('codigo', lote).order('id').range(de, ate) as never);
    for (const l of linhas) {
      const atual = canonica.get(l.codigo)?.familias;
      // criado_em comparado como texto (mesmo formato do PostgREST): Date perderia os microssegundos.
      const f = l.familias;
      if (!atual || f.criado_em > atual.criado_em || (f.criado_em === atual.criado_em && f.id > atual.id)) {
        canonica.set(l.codigo, l);
      }
    }
  }
  return new Map([...canonica].map(([codigo, l]) => [codigo, {
    estoque: l.estoque, codigoPai: l.familias.codigo_pai, produto: l.familias.nome_pai, kitVinculado: l.familias.kit_multiplicador != null,
    emRevisao: EM_REVISAO.includes(l.familias.status),
  }]));
}

export async function lerCasosAbertos(admin: SupabaseClient, orgId: string): Promise<Caso[]> {
  const linhas = await paginarTudo<{
    id: string; item_externo_id: string; codigo: string;
    primeira_rodada: string; ultima_rodada: string; avisada_em: string | null;
  }>((de, ate) => admin.from('estoque_divergencias')
    .select('id, item_externo_id, codigo, primeira_rodada, ultima_rodada, avisada_em')
    .eq('org_id', orgId).is('resolvida_em', null).order('id').range(de, ate));
  return linhas.map((l) => ({
    id: l.id, itemId: l.item_externo_id, codigo: l.codigo,
    primeiraRodada: l.primeira_rodada, ultimaRodada: l.ultima_rodada, avisadaEm: l.avisada_em,
  }));
}

/** SKUs movimentados desde `desde` e produtos com push ainda não entregue (`lerPushPendente` engole erro e corta em 200). */
export async function lerAdiados(admin: SupabaseClient, orgId: string, desde: string) {
  const recentes = await paginarTudo<{ codigo: string }>((de, ate) => admin.from('estoque_movimentos')
    .select('codigo').eq('org_id', orgId).gte('criado_em', desde).order('id').range(de, ate));
  const pendentes = await paginarTudo<{ codigo_pai: string }>((de, ate) => admin.from('estoque_movimentos')
    .select('codigo_pai').eq('org_id', orgId).is('push_enfileirado_em', null).neq('codigo_pai', '')
    .order('id').range(de, ate));
  return {
    skus: new Set(recentes.map((m) => m.codigo)),
    produtos: new Set(pendentes.map((m) => m.codigo_pai)),
  };
}
