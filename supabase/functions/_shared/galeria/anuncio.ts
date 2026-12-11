// Identidade da galeria = anúncio/partição (ADR-0201, Global Constraints do plano). Reusado pelas edges da galeria.
// `admin` entra por parâmetro (só tipo importado) para os testes não carregarem `supabase.ts`.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';

export interface VariacaoGaleria {
  codigo: string;
  cor: string | null;
  imagem_path: string | null;
  peso_gramas?: number | null;
  altura_cm?: number | null;
  largura_cm?: number | null;
  comprimento_cm?: number | null;
}

export interface FamiliaPublicada {
  id: string;
  publicado_em: string;
  categoria_ml_id?: string | null;
  nome_pai?: string | null;
  descricao_pai?: string | null;
  marca?: string | null;
  origem?: string | null;
  titulo_ml?: string | null;
  descricao_ml?: string | null;
  atributos_ml?: Array<{ id?: string; name?: string; value_name?: string | null; value_id?: string }> | null;
  variacoes: VariacaoGaleria[];
}

export interface AnuncioGaleria {
  anuncioId: string;
  codigoPai: string;
  /** SKUs vivos: `variacoes_externas` da partição ou filhos UP não retirados. */
  skus: string[];
  /** MLB de cada SKU vivo (Legacy: o da partição; UP: o do filho; ausente = filho UP sem MLB). */
  itemPorSku: Record<string, string>;
  /** Família de maior `publicado_em` do codigo_pai com pelo menos um SKU vivo: dados de família. */
  vigente: FamiliaPublicada;
  /** Dados por SKU: variação mais nova daquele SKU entre as famílias publicadas. */
  porSku: Record<string, VariacaoGaleria & { familia_id: string; publicado_em: string }>;
}

const COLUNAS_FAMILIA = 'id, publicado_em, categoria_ml_id, nome_pai, descricao_pai, marca, origem, titulo_ml, descricao_ml, atributos_ml, '
  + 'variacoes(codigo, cor, imagem_path, peso_gramas, altura_cm, largura_cm, comprimento_cm)';

/** MLB clicado → anúncio da org (partição Legacy ou pai de filho UP). Nenhum ou mais de um → anuncio_ambiguo. */
export async function resolverAnuncio(
  admin: SupabaseClient, orgId: string, mlItemId: string,
): Promise<{ anuncioId: string } | { erro: 'anuncio_ambiguo' }> {
  const [{ data: diretos, error: e1 }, { data: filhos, error: e2 }] = await Promise.all([
    admin.from('anuncios_externos').select('id').eq('org_id', orgId).eq('canal', 'mercado_livre').eq('item_externo_id', mlItemId),
    admin.from('anuncios_externos_itens').select('anuncio_externo_id').eq('org_id', orgId).eq('item_externo_id', mlItemId).eq('retirado', false),
  ]);
  if (e1 || e2) throw new Error((e1 ?? e2)!.message);
  const ids = new Set([
    ...(diretos ?? []).map((r: { id: string }) => r.id),
    ...(filhos ?? []).map((r: { anuncio_externo_id: string }) => r.anuncio_externo_id),
  ]);
  return ids.size === 1 ? { anuncioId: [...ids][0] } : { erro: 'anuncio_ambiguo' };
}

export async function carregarAnuncio(
  admin: SupabaseClient, orgId: string, anuncioId: string,
): Promise<AnuncioGaleria | { erro: 'anuncio_ambiguo' | 'sem_familia_vigente' }> {
  const { data: an, error } = await admin.from('anuncios_externos')
    .select('id, codigo_pai, item_externo_id, variacoes_externas').eq('id', anuncioId).eq('org_id', orgId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!an) return { erro: 'anuncio_ambiguo' };
  const { data: filhos, error: eF } = await admin.from('anuncios_externos_itens')
    .select('sku, item_externo_id').eq('anuncio_externo_id', anuncioId).eq('org_id', orgId).eq('retirado', false);
  if (eF) throw new Error(eF.message);

  const { data: fams, error: eFam } = await admin.from('familias').select(COLUNAS_FAMILIA)
    .eq('org_id', orgId).eq('codigo_pai', an.codigo_pai).not('publicado_em', 'is', null)
    .order('publicado_em', { ascending: false });
  if (eFam) throw new Error(eFam.message);
  const familias = (fams ?? []) as unknown as FamiliaPublicada[];

  // SKU vivo entra mesmo sem MLB (filho UP com item_externo_id nulo): conta para a ficha (R1.5),
  // só não tem foto no ML para ler.
  const itemPorSku: Record<string, string> = {};
  const vivos = (filhos ?? []) as Array<{ sku: string; item_externo_id: string | null }>;
  let skus: string[];
  if (vivos.length > 0) {
    skus = vivos.map((f) => f.sku);
    for (const f of vivos) if (f.item_externo_id) itemPorSku[f.sku] = f.item_externo_id;
  } else {
    const ve = an.variacoes_externas;
    skus = Object.keys(ve && typeof ve === 'object' && !Array.isArray(ve) ? ve : {});
    // Item plano Legacy (sem ml_variation_id, espelhar.ts grava `{}`): a linha é o SKU (ADR-0191) —
    // o SKU único da família publicada mais nova.
    const unico = familias[0]?.variacoes ?? [];
    if (skus.length === 0 && an.item_externo_id && unico.length === 1) skus = [unico[0].codigo];
    if (an.item_externo_id) for (const sku of skus) itemPorSku[sku] = an.item_externo_id;
  }
  skus = [...new Set(skus)].sort();

  const vivo = new Set(skus);
  const vigente = familias.find((f) => (f.variacoes ?? []).some((v) => vivo.has(v.codigo)));
  if (!vigente) return { erro: 'sem_familia_vigente' };
  // ADR-0201 (q): "Corrigir e republicar" recria o anúncio da mesma família; a galeria órfã dessa família volta.
  // Idempotente. Falha derruba a carga (a próxima tenta de novo): seguir deixaria "Gerar" criar roteiro novo e
  // o anúncio perderia a galeria órfã para sempre.
  const { error: eAd } = await admin.rpc('galeria_adotar_orfas', { p_org: orgId, p_anuncio: anuncioId, p_familia: vigente.id });
  if (eAd) throw new Error(`galeria_adotar_orfas: ${eAd.message}`);

  const porSku: AnuncioGaleria['porSku'] = {};
  for (const sku of skus) {
    for (const f of familias) {
      const v = (f.variacoes ?? []).find((x) => x.codigo === sku);
      if (v) { porSku[sku] = { ...v, familia_id: f.id, publicado_em: f.publicado_em }; break; }
    }
  }
  return { anuncioId, codigoPai: an.codigo_pai, skus, itemPorSku, vigente, porSku };
}

/** Chave da galeria para produto sem cor (todas as `variacoes.cor` vazias, ADR-0198). Nunca é gravada em `variacoes.cor`. */
export const COR_PRODUTO_UNICO = '(produto único)';

/** Todo SKU vivo tem dados e nenhum tem cor cadastrada. Um SKU sem dados em `porSku` desqualifica. */
export function ehProdutoSemCor(a: AnuncioGaleria): boolean {
  return a.skus.length > 0 && a.skus.every((s) => a.porSku[s] && (a.porSku[s].cor ?? '').trim() === '');
}

/** SKUs vivos da cor (comparação pelo nome cadastrado, sem espaços nas pontas). */
export function skusDaCor(a: AnuncioGaleria, cor: string): string[] {
  if (ehProdutoSemCor(a)) return cor.trim() === COR_PRODUTO_UNICO ? [...a.skus] : [];
  return a.skus.filter((s) => (a.porSku[s]?.cor ?? '').trim() === cor.trim());
}

/** Cores do anúncio (dos SKUs vivos com variação conhecida). */
export function coresDoAnuncio(a: AnuncioGaleria): string[] {
  if (ehProdutoSemCor(a)) return [COR_PRODUTO_UNICO];
  return [...new Set(a.skus.map((s) => (a.porSku[s]?.cor ?? '').trim()).filter((c) => c !== ''))];
}
