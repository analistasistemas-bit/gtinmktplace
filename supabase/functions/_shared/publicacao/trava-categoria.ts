// Trava de categoria antes do CREATE no ML (ADR-0026, emenda 2026-12-11): anúncio em categoria que o ML considera
// errada é finalizado pela moderação ("Estava em uma categoria incorreta"). Confere só a categoria que nunca teve o
// aval do preditor: origem 'regex' (override sem confirmação) ou vazia (legado). preditor/ia/generico saíram da lista
// do preditor no processamento; 'manual' é a escolha do operador (confirmação humana). Pega "Corrigir e republicar",
// que volta a família a CREATE com a categoria antiga. Só CREATE sem nada no ML (retomada de saga e partição nova
// ficam fora). Recusa só quando todas as consultas (título e nome) responderam e nenhuma sugere a categoria;
// preditor lento, vazio ou com erro não trava. Limite: 8 candidatos por busca.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { resolverConexaoEstrita } from '../canais/conexao.ts';
import { pool } from '../concorrencia/pool.ts';
import { consultarDomainDiscovery, type CategoriaCandidata } from '../ml/domain-discovery.ts';
import { getValidAccessTokenConexao } from '../ml/token.ts';

export const PRAZO_CONSULTA_MS = 5_000;
export const ORCAMENTO_MS = 15_000;
const ORIGENS_SEM_AVAL = new Set<string | null>([null, 'regex']);

export interface FamiliaCategoria {
  id: string;
  categoria_ml_id: string | null;
  categoria_nome: string | null;
  tipo_origem: string | null;
  titulo_ml: string | null;
  nome_pai: string | null;
}

export function motivoCategoria(f: FamiliaCategoria, sugestao: CategoriaCandidata): string {
  const atual = f.categoria_nome ? `"${f.categoria_nome}"` : f.categoria_ml_id;
  const produto = (f.nome_pai ?? f.titulo_ml ?? '').trim();
  return `${produto ? `${produto}: ` : ''}o Mercado Livre não sugere a categoria ${atual} para este produto (sugere "${sugestao.categoriaNome}"). `
    + 'Anúncio em categoria errada é finalizado pelo Mercado Livre. Troque a categoria na Revisão; '
    + 'se a atual estiver certa, escolha-a de novo no seletor para confirmar.';
}

/** Puro. Nunca lança. Consulta que falha, vence o prazo ou volta vazia é inconclusiva: a família passa.
 *  O prazo de cada consulta e o orçamento total chegam ao preditor como AbortSignal (a requisição é cancelada). */
export async function recusasPorCategoria(
  familias: FamiliaCategoria[], preditor: (q: string, signal: AbortSignal) => Promise<CategoriaCandidata[]>,
  prazoMs = PRAZO_CONSULTA_MS, orcamento: AbortSignal = AbortSignal.timeout(ORCAMENTO_MS),
): Promise<{ familia_id: string; motivo: string }[]> {
  const alvos = familias.filter((f) => f.categoria_ml_id && ORIGENS_SEM_AVAL.has(f.tipo_origem));
  if (!alvos.length) return [];
  const consultar = async (q: string): Promise<CategoriaCandidata[] | null> => {
    if (orcamento.aborted) return null;
    const signal = AbortSignal.any([orcamento, AbortSignal.timeout(prazoMs)]);
    const abortado = new Promise<null>((ok) => signal.addEventListener('abort', () => ok(null), { once: true }));
    try {
      const r = await Promise.race([preditor(q, signal), abortado]);
      return r && r.length > 0 ? r : null;
    } catch {
      return null;
    }
  };
  const res = await pool(5, alvos, async (f) => {
    // Título e nome precisam existir: com um só, a família é inconclusiva (não recusa com meia evidência).
    const titulo = f.titulo_ml?.trim(), nome = f.nome_pai?.trim();
    if (!titulo || !nome) return null;
    const consultas = [...new Set([titulo, nome])];
    const listas = await Promise.all(consultas.map(consultar));
    if (listas.some((l) => l === null)) return null;
    const candidatos = (listas as CategoriaCandidata[][]).flat();
    if (candidatos.some((c) => c.categoriaId === f.categoria_ml_id)) return null;
    return { familia_id: f.id, motivo: motivoCategoria(f, candidatos[0]) };
  });
  return res.filter((r): r is { familia_id: string; motivo: string } => r !== null);
}

/** Famílias do lote que vão a CREATE no ML sem nada publicado. Sem conexão ou token → não trava. */
export async function recusasCategoriaDoLote(
  admin: SupabaseClient, orgId: string, familiaIds: string[],
): Promise<{ familia_id: string; motivo: string }[]> {
  // Orçamento conta da entrada: conexão e token lentos também liberam a publicação.
  const orcamento = AbortSignal.timeout(ORCAMENTO_MS);
  // Etapa só começa dentro do prazo; a que perde a corrida é abandonada (leituras do banco são canceladas via abortSignal;
  // ponytail: a renovação do token não aceita sinal e termina em segundo plano, sem efeito na publicação).
  const noPrazo = <T>(etapa: () => Promise<T>): Promise<T | null> => orcamento.aborted ? Promise.resolve(null)
    : Promise.race([etapa(), new Promise<null>((ok) => orcamento.addEventListener('abort', () => ok(null), { once: true }))]);
  if (!familiaIds.length) return [];
  const lidas = await noPrazo(async () => await admin.from('familias')
    .select('id, codigo_pai, categoria_ml_id, categoria_nome, tipo_origem, titulo_ml, nome_pai, operacao, status, ml_item_id')
    .in('id', familiaIds).eq('org_id', orgId).abortSignal(orcamento));
  if (!lidas) return [];
  const { data, error } = lidas;
  if (error) throw new Error(`carregar famílias: ${error.message}`);
  type Linha = FamiliaCategoria & { codigo_pai: string; operacao: string; status: string; ml_item_id: string | null };
  let creates = ((data ?? []) as Linha[]).filter((f) =>
    f.operacao === 'CREATE' && !f.ml_item_id && ['pronto', 'erro'].includes(f.status) && ORIGENS_SEM_AVAL.has(f.tipo_origem));
  if (!creates.length) return [];

  // Retomada de CREATE parcial (UP com filhos já criados) ou anúncio existente: fora da trava.
  const pais = [...new Set(creates.map((f) => f.codigo_pai))];
  const lidosA = await noPrazo(async () => await admin.from('anuncios_externos')
    .select('id, codigo_pai, item_externo_id').eq('org_id', orgId).eq('canal', 'mercado_livre').in('codigo_pai', pais)
    .abortSignal(orcamento));
  if (!lidosA) return [];
  const { data: anuncios, error: eA } = lidosA;
  if (eA) throw new Error(`carregar anúncios: ${eA.message}`);
  const linhas = (anuncios ?? []) as Array<{ id: string; codigo_pai: string; item_externo_id: string | null }>;
  const comFilho = new Set<string>();
  if (linhas.length) {
    const lidosF = await noPrazo(async () => await admin.from('anuncios_externos_itens')
      .select('anuncio_externo_id, item_externo_id, status').in('anuncio_externo_id', linhas.map((l) => l.id))
      .abortSignal(orcamento));
    if (!lidosF) return [];
    const { data: filhos, error: eF } = lidosF;
    if (eF) throw new Error(`carregar itens: ${eF.message}`);
    // Mesmo critério de temItemNoML (item-no-ml.ts), que o seletor usa para dar 409: só pendente/erro garantem que não há item.
    for (const x of (filhos ?? []) as Array<{ anuncio_externo_id: string; item_externo_id: string | null; status: string }>) {
      if (x.item_externo_id || !['pendente', 'erro'].includes(x.status)) comFilho.add(x.anuncio_externo_id);
    }
  }
  const noML = new Set(linhas.filter((l) => l.item_externo_id || comFilho.has(l.id)).map((l) => l.codigo_pai));
  creates = creates.filter((f) => !noML.has(f.codigo_pai));
  if (!creates.length) return [];

  const conexao = await noPrazo(() => resolverConexaoEstrita(admin, orgId, 'mercado_livre').catch((e: Error) => e));
  if (conexao instanceof Error || !conexao) {
    console.error('trava de categoria: sem conexão', conexao instanceof Error ? conexao.message : '');
    return [];
  }
  let token: string | null;
  try { token = await noPrazo(() => getValidAccessTokenConexao(conexao)); } catch (e) {
    console.error('trava de categoria: token', (e as Error).message);
    return [];
  }
  if (!token) return [];
  const tk = token;
  return recusasPorCategoria(creates, (q, signal) => consultarDomainDiscovery(tk, q, signal), PRAZO_CONSULTA_MS, orcamento);
}
