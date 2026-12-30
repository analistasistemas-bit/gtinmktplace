// Leituras do catálogo local de buscar-componentes-kit-virtual, extraídas de index.ts para teste.
// O PostgREST corta em 1000 linhas e recusa URL longa (400): toda consulta por lista vai em lotes.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { chunk } from '../_shared/faturamento/utils.ts';
import { paginarTudo } from '../_shared/pagina.ts';
import {
  chaveVariacao, escolherVariacaoPorCodigo, medidasDaLinha,
  type CatalogoLocalItem, type LinhaVariacaoPorCodigo,
} from './processar.ts';

// ponytail: 50 chaves × ~7 re-ingests por produto (Avil, 12/2026) = ~350 linhas, folga até o teto
// de 1000; se um produto passar de 20 re-ingests, paginar com `.range()`.
const LOTE = 50;

/** Consulta em lotes paralelos. Erro não derruba a busca (o item só fica sem custo), mas é logado. */
async function lerEmLotes<T>(
  rotulo: string, chaves: string[],
  consultar: (lote: string[]) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T[]> {
  const respostas = await Promise.all(chunk(chaves, LOTE).map((lote) => consultar(lote)));
  return respostas.flatMap(({ data, error }) => {
    if (error) console.error('buscar_componentes_leitura_local_falhou', { rotulo, erro: error.message });
    return (data ?? []) as T[];
  });
}

type LinhaVariacaoFamilia = {
  familia_id: string; codigo: string; custo: number | null;
  altura_cm: number | null; largura_cm: number | null; comprimento_cm: number | null; peso_gramas: number | null;
};

export async function listarItemIdsLocais(admin: SupabaseClient, orgId: string): Promise<string[]> {
  // `familias` repete o item a cada re-ingest e passa das 1000 linhas: sem paginar, some anúncio.
  const [fams, itens] = await Promise.all([
    paginarTudo<{ ml_item_id: string }>((de, ate) => admin.from('familias').select('ml_item_id')
      .eq('org_id', orgId).not('ml_item_id', 'is', null).order('id').range(de, ate)),
    paginarTudo<{ item_externo_id: string }>((de, ate) => admin.from('anuncios_externos_itens').select('item_externo_id')
      .eq('org_id', orgId).not('item_externo_id', 'is', null).order('id').range(de, ate)),
  ]);
  return [...new Set([...fams.map((f) => f.ml_item_id), ...itens.map((i) => i.item_externo_id)])];
}

/**
 * Anúncios (MLB) no ar de um código da casa: pai (item próprio ou todos os filhos), SKU de filho,
 * ou variação de família legada. Casa por trecho, como o filtro da tela (sem zeros à esquerda).
 * ponytail: teto de 20 anúncios por termo — trecho curto demais; digitar mais dígitos afina.
 */
export async function listarItemIdsPorCodigo(admin: SupabaseClient, orgId: string, codigo: string): Promise<string[]> {
  const trecho = `%${codigo}%`;
  const [pais, filhos, variacoes] = await Promise.all([
    admin.from('anuncios_externos').select('id, item_externo_id')
      .eq('org_id', orgId).eq('status', 'publicado').ilike('codigo_pai', trecho),
    admin.from('anuncios_externos_itens').select('item_externo_id')
      .eq('org_id', orgId).eq('retirado', false).ilike('sku', trecho).not('item_externo_id', 'is', null),
    admin.from('variacoes').select('familias!inner(ml_item_id)')
      .eq('org_id', orgId).ilike('codigo', trecho).not('familias.ml_item_id', 'is', null),
  ]);
  for (const r of [pais, filhos, variacoes]) if (r.error) throw new Error(`busca por código: ${r.error.message}`);
  type Pai = { id: string; item_externo_id: string | null };
  type Filho = { item_externo_id: string };
  type Variacao = { familias: { ml_item_id: string } | { ml_item_id: string }[] };
  const linhasPai = (pais.data ?? []) as Pai[];
  const filhosDosPais = await lerEmLotes<Filho>('filhos', linhasPai.map((p) => p.id), (ids) =>
    admin.from('anuncios_externos_itens').select('item_externo_id')
      .eq('org_id', orgId).eq('retirado', false).in('anuncio_externo_id', ids).not('item_externo_id', 'is', null));
  const ids = new Set<string>();
  for (const p of linhasPai) if (p.item_externo_id) ids.add(p.item_externo_id);
  for (const f of [...filhosDosPais, ...((filhos.data ?? []) as Filho[])]) ids.add(f.item_externo_id);
  for (const v of (variacoes.data ?? []) as unknown as Variacao[]) {
    for (const f of [v.familias].flat()) ids.add(f.ml_item_id);
  }
  return [...ids].slice(0, 20);
}

/**
 * Catálogo local dos item_ids que casaram na ponte, pelos dois caminhos que um user product
 * nativo pode ter vindo (D-12): família legacy single-item (`familias.ml_item_id`) ou item
 * plano do ADR-0088 (`anuncios_externos_itens.item_externo_id`). `codigo`/`custo` só saem
 * preenchidos quando a família tem exatamente 1 variação — item com `variations[]` no ML nunca
 * chega aqui, porque não tem `user_product_id` de item pra casar na ponte.
 */
export async function buscarCatalogoLocal(admin: SupabaseClient, orgId: string, itemIds: string[]): Promise<CatalogoLocalItem[]> {
  if (itemIds.length === 0) return [];
  const catalogo: CatalogoLocalItem[] = [];

  // Caminho A: família legacy single-item.
  type LinhaFamilia = {
    id: string; codigo_pai: string; origem: 'nacional' | 'importado'; kit_multiplicador: number | null; ml_item_id: string;
  };
  const todasFams = await lerEmLotes<LinhaFamilia>('familias', itemIds, (ids) =>
    admin.from('familias').select('id, codigo_pai, origem, kit_multiplicador, ml_item_id')
      .eq('org_id', orgId).in('ml_item_id', ids).order('criado_em', { ascending: false }));
  // Re-ingest repete o item: vale a família mais recente (mesma âncora da tela Estoque).
  const vigentePorItem = new Map<string, LinhaFamilia>();
  for (const f of todasFams) if (!vigentePorItem.has(f.ml_item_id)) vigentePorItem.set(f.ml_item_id, f);
  const fams = [...vigentePorItem.values()];
  const variacoesFam = await lerEmLotes<LinhaVariacaoFamilia>('variacoes', fams.map((f) => f.id), (ids) =>
    admin.from('variacoes').select('familia_id, codigo, custo, altura_cm, largura_cm, comprimento_cm, peso_gramas')
      .eq('org_id', orgId).in('familia_id', ids));
  const variacoesPorFamilia = new Map<string, LinhaVariacaoFamilia[]>();
  for (const v of variacoesFam) {
    const arr = variacoesPorFamilia.get(v.familia_id) ?? [];
    arr.push(v);
    variacoesPorFamilia.set(v.familia_id, arr);
  }
  for (const f of fams) {
    // Best-effort (D-12): só atribui codigo/custo quando a família tem exatamente 1 variação.
    const vs = variacoesPorFamilia.get(f.id) ?? [];
    const unica = vs.length === 1 ? vs[0] : null;
    catalogo.push({
      itemId: f.ml_item_id, codigo: unica?.codigo ?? null, codigoPai: f.codigo_pai,
      custo: unica?.custo ?? null, origem: f.origem, kitMultiplicador: f.kit_multiplicador,
      medidas: unica ? medidasDaLinha(unica) : null,
    });
  }

  // Caminho B: item plano (ADR-0088).
  const itens = await lerEmLotes<{ item_externo_id: string; sku: string; anuncio_externo_id: string }>('itens', itemIds, (ids) =>
    admin.from('anuncios_externos_itens').select('item_externo_id, sku, anuncio_externo_id')
      .eq('org_id', orgId).in('item_externo_id', ids));
  const anuncioIds = [...new Set(itens.map((i) => i.anuncio_externo_id))];
  // Ancorado pelo SKU, não por `variacao_id` (ADR-0088 "Ancoragem"; a coluna é nullable e está
  // NULL em 100% das linhas em produção). Ver `escolherVariacaoPorCodigo` para o desempate.
  const skus = [...new Set(itens.map((i) => i.sku))];
  // Embed da família na mesma query: origem/kit_multiplicador têm de sair da MESMA linha escolhida
  // (origem define a alíquota, ADR-0055), e o `codigo_pai` é o que desambigua o SKU duplicado.
  const [anuncios, variacoesItem] = await Promise.all([
    lerEmLotes<{ id: string; codigo_pai: string }>('anuncios', anuncioIds, (ids) =>
      admin.from('anuncios_externos').select('id, codigo_pai').eq('org_id', orgId).in('id', ids)),
    lerEmLotes<LinhaVariacaoPorCodigo>('variacoes_sku', skus, (codigos) =>
      admin.from('variacoes')
        .select('codigo, custo, altura_cm, largura_cm, comprimento_cm, peso_gramas, atualizado_em, familias!inner(codigo_pai, origem, kit_multiplicador)')
        .eq('org_id', orgId).in('codigo', codigos)),
  ]);
  const variacaoPorChave = escolherVariacaoPorCodigo(variacoesItem);

  const codigoPaiPorAnuncio = new Map(anuncios.map((a) => [a.id, a.codigo_pai]));

  for (const it of itens) {
    const codigoPai = codigoPaiPorAnuncio.get(it.anuncio_externo_id) ?? null;
    const variacao = codigoPai ? variacaoPorChave.get(chaveVariacao(codigoPai, it.sku)) : undefined;
    catalogo.push({
      itemId: it.item_externo_id,
      codigo: it.sku,
      codigoPai,
      custo: variacao?.custo ?? null,
      origem: variacao?.origem ?? null,
      kitMultiplicador: variacao?.kitMultiplicador ?? null,
      medidas: variacao?.medidas ?? null,
    });
  }

  return catalogo;
}
