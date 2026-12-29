import { supabase } from './supabase';
import type { ModeloBusca } from '../../supabase/functions/_shared/categoria/modelo-busca';
import { buscarTodasPaginas } from './paginacao-supabase';
import { signedUrl } from './storage';
import { effectiveOrgId } from '@/stores/support-store';
import { STATUS_RISCO, type FamiliaRiscoRow } from '@/lib/catalogo-risco';
import type { Database } from './database.types';
import type { PisoPlanilha } from './semaforo';
import type { VigenciaAliquota } from '../../supabase/functions/_shared/platform-admin/sales-costs';
import type {
  Lote,
  Familia,
  FamiliaStatus,
  Variacao,
  LoteStatus,
  OperacaoML,
  EstrategiaPreco,
  Concorrencia,
  AnaliseMercado,
  AtributoMl,
  CampoFaltante,
  CategoriaCandidata,
} from './tipos-dominio';
import { parseAnomalias, parseMudancaEstrutural } from './tipos-dominio';
import type { FaixaAtacado } from './atacado';
import type { PublicadoItem, StatusPublicado } from './publicados';
import { dedupePublicados, fiscalDoKitVirtual, linkPaginaUP } from './publicados';
import { selosAtacado, type SeloAtacado } from './atacado-publicados';
import {
  catalogStatusRetentavelEmEspelho,
  familiaTemCatalogoRetentavel,
  itemExternoCatalogoRetentavel,
} from './catalogo-retentavel';

export const QK = {
  lotes: (userId: string) => ['lotes', userId] as const,
  lote: (loteId: string) => ['lote', loteId] as const,
  familias: (loteId: string) => ['familias', loteId] as const,
  familiasResumo: (loteId: string) => ['familias-resumo', loteId] as const,
  statusFamilias: (loteId: string) => ['status-familias', loteId] as const,
  confirmacoesMl: (loteId: string) => ['confirmacoes-ml', loteId] as const,
  familia: (familiaId: string) => ['familia', familiaId] as const,
  publicados: ['publicados'] as const,
  notasCompra: ['notas-compra'] as const,
  vinculosFornecedor: (cnpj: string) => ['vinculos-fornecedor', cnpj] as const,
  statusPublicados: ['statusPublicados'] as const,
  catalogoRisco: ['catalogo-risco'] as const,
  conexoes: ['conexoes'] as const,
  canaisHabilitados: ['canais-habilitados'] as const,
  modulosHabilitados: ['modulos-habilitados'] as const,
  marcaOrg: (orgId: string | null) => ['marca-org', orgId] as const,
  tipoPessoaOrg: (orgId: string | null) => ['tipo-pessoa-org', orgId] as const,
  orgIdentidade: (orgId: string | null) => ['org-identidade', orgId] as const,
  marcaProduto: (orgId: string | null, codigoPai: string) => ['marca-produto', orgId, codigoPai] as const,
  tiposProdutoHabilitados: ['tipos-produto-habilitados'] as const,
  produtosEstoqueResumo: ['produtos-estoque-resumo'] as const,
  // ADR-0234: filha do resumo de propósito — toda escrita de saldo já a invalida.
  divergenciasEstoque: ['produtos-estoque-resumo', 'divergencias'] as const,
  // ADR-0129 D-11/D-8: status de atualização por produto (badge no card + pré-check "em voo").
  familiasNaoPublicadas: ['familias-nao-publicadas'] as const,
  canaisPorProduto: ['canais-por-produto'] as const,
  variacoesEstoque: (codigoPai: string) => ['variacoes-estoque', codigoPai] as const,
  // ADR-0151: kits vinculados existentes de um produto-base, por codigo_pai.
  kitsDoProduto: (codigoPai: string) => ['kits-do-produto', codigoPai] as const,
  // M-0: 1 query por página da Revisão (badge "kits aguardando"), em vez de 1 por família.
  kitsDaPagina: (codigosPai: string[]) => ['kits-do-produto', 'pagina', codigosPai] as const,
  // Prefixo de ambas as chaves acima — invalida a página da Revisão e qualquer produto aberto.
  kitsDoProdutoRaiz: ['kits-do-produto'] as const,
  // Todos os kits vinculados da org (badges/filtro de Publicados); fica sob a raiz acima.
  kitsVinculadosOrg: ['kits-do-produto', '__org'] as const,
  // Marcador client-side (nunca vai à rede, só setQueryData): SKUs da última submissão de
  // "Adicionar variação" p/ este produto — badge por linha (Publicado/Erro/Publicando).
  variacoesRecemAdicionadas: (codigoPai: string) => ['variacoes-recem-adicionadas', codigoPai] as const,
  // Marcador client-side (nunca vai à rede, só setQueryData): SKUs da última entrada de estoque
  // deste produto aguardando confirmação do canal — badge "atualizando no ML…" por linha.
  skusAguardandoMl: (codigoPai: string) => ['skus-aguardando-ml', codigoPai] as const,
  // Prefixo: invalida todas as páginas do produto de uma vez (ex.: após registrar uma entrada).
  movimentosEstoque: (codigoPai: string) => ['movimentos-estoque', codigoPai] as const,
  /** Página concreta. Estende o prefixo acima — invalidar o prefixo alcança todas as páginas. */
  movimentosEstoquePagina: (
    codigoPai: string, pagina: number, tamanho: number, filtro: unknown,
  ) => ['movimentos-estoque', codigoPai, pagina, tamanho, filtro] as const,
  /** Página concreta de perguntas. `['perguntas']` sozinho (usado em invalidateQueries) já é
   *  prefixo desta chave — invalidar o prefixo alcança todas as páginas/abas. */
  perguntasPagina: (
    pagina: number, tamanho: number, filtro: unknown,
  ) => ['perguntas', pagina, tamanho, filtro] as const,
  pulseProdutos: ['pulse', 'produtos'] as const,
  pulseDetalhe: (id: string) => ['pulse', 'detalhe', id] as const,
  /** Sem `pagina`: quem consome é um `useInfiniteQuery`, que guarda todas as páginas sob a mesma
   *  chave. Um parâmetro de página aqui prometeria um contrato que não existe. */
  pulseAlertas: (severidade: string) => ['pulse', 'alertas', 'lista', severidade] as const,
  pulseAlertasContagem: (severidade: string) => ['pulse', 'alertas', 'contagem', severidade] as const,
};

export type LoteRow = Database['public']['Tables']['lotes']['Row'];
export type FamiliaRow = Database['public']['Tables']['familias']['Row'];
export type VariacaoRow = Database['public']['Tables']['variacoes']['Row'];

async function fetchCategoriasUserProducts(categoriaIds: Array<string | null>): Promise<Set<string>> {
  const categorias = [...new Set(categoriaIds.filter((id): id is string => !!id))];
  if (categorias.length === 0) return new Set<string>();
  // Leitura protegida por RLS da organização, como as demais auxiliares desta tela.
  const { data } = await supabase
    .from('ml_formato_publicacao')
    .select('categoria_id')
    .eq('formato', 'user_products')
    .in('categoria_id', categorias);
  return new Set((data ?? []).map((r) => r.categoria_id));
}

export async function fetchLotes(): Promise<LoteRow[]> {
  const { data, error } = await supabase
    .from('lotes')
    .select('*')
    .order('criado_em', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function fetchLote(id: string): Promise<LoteRow | null> {
  const { data, error } = await supabase
    .from('lotes')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** Kit vinculado existente de um produto-base (ADR-0151). */
export interface KitVinculado {
  familiaId: string;
  codigoPai: string;
  multiplicador: number;
  status: FamiliaStatus;
  mlPermalink: string | null;
  /** ADR-0151 D-2: junto com `status`, é o sinal que a Revisão usa para o badge "aguardando
   *  a publicação deste produto" — `status='pronto' && mlItemId == null` é kit que ainda não
   *  foi ao ar (esperando a base ou aguardando reenvio após falha). */
  mlItemId: string | null;
  /** M-1: ciclos de UPDATE (ou recriar um tamanho que falhou, já que `listarKitsVivos` exclui
   *  'erro' do predicado de duplicata) podem deixar mais de uma linha para o mesmo
   *  multiplicador. `criadoEm` deixa quem consome decidir qual é a atual (a mais recente). */
  criadoEm: string;
  /** M-0: só preenchido por `fetchKitsDosProdutos` (busca multi-base) — o codigoPai acima é o
   *  do próprio kit (família-clone), não o da base; quem agrupa por produto-base precisa deste. */
  kitBaseCodigoPai?: string;
  /** Motivo da recusa do ML quando `status='erro'` — só `fetchKitsDoProduto` preenche. */
  erroMensagem?: string | null;
}

export async function fetchKitsDoProduto(codigoPai: string): Promise<KitVinculado[]> {
  const { data, error } = await supabase
    .from('familias')
    .select('id, codigo_pai, kit_multiplicador, status, ml_permalink, ml_item_id, criado_em, erro_mensagem')
    .eq('kit_base_codigo_pai', codigoPai)
    .not('kit_multiplicador', 'is', null)
    .order('kit_multiplicador', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    familiaId: r.id,
    codigoPai: r.codigo_pai,
    multiplicador: r.kit_multiplicador as number,
    status: r.status as FamiliaStatus,
    mlPermalink: r.ml_permalink,
    mlItemId: r.ml_item_id,
    criadoEm: r.criado_em as string,
    erroMensagem: r.erro_mensagem,
  }));
}

/** Mesmo select de `fetchKitsDoProduto`, para N produtos de uma vez (M-0: 1 query por página
 *  da Revisão, em vez de 1 por família exibida). */
export async function fetchKitsDosProdutos(codigosPai: string[]): Promise<KitVinculado[]> {
  if (codigosPai.length === 0) return [];
  const { data, error } = await supabase
    .from('familias')
    .select('id, codigo_pai, kit_base_codigo_pai, kit_multiplicador, status, ml_permalink, ml_item_id, criado_em')
    .in('kit_base_codigo_pai', codigosPai)
    .not('kit_multiplicador', 'is', null)
    .order('kit_multiplicador', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    familiaId: r.id,
    codigoPai: r.codigo_pai,
    // M-0: quem agrupa por produto-base precisa deste (codigoPai acima é o do próprio kit).
    kitBaseCodigoPai: r.kit_base_codigo_pai as string,
    multiplicador: r.kit_multiplicador as number,
    status: r.status as FamiliaStatus,
    mlPermalink: r.ml_permalink,
    mlItemId: r.ml_item_id,
    criadoEm: r.criado_em as string,
  }));
}

/** Mesmo select de `fetchKitsDosProdutos`, sem o `.in`: todos os kits vinculados da org (RLS filtra). */
export async function fetchKitsVinculadosDaOrg(): Promise<KitVinculado[]> {
  // Paginado (teto de 1000 linhas do PostgREST): truncar em silêncio faria kit saudável parecer falho.
  const data = await buscarTodasPaginas((de, ate) => supabase
    .from('familias')
    .select('id, codigo_pai, kit_base_codigo_pai, kit_multiplicador, status, ml_permalink, ml_item_id, criado_em')
    .not('kit_multiplicador', 'is', null)
    .order('id')
    .range(de, ate));
  return data.map((r) => ({
    familiaId: r.id,
    codigoPai: r.codigo_pai,
    kitBaseCodigoPai: r.kit_base_codigo_pai as string,
    multiplicador: r.kit_multiplicador as number,
    status: r.status as FamiliaStatus,
    mlPermalink: r.ml_permalink,
    mlItemId: r.ml_item_id,
    criadoEm: r.criado_em as string,
  }));
}

/** Anúncio (partição) de um produto em anuncios_externos — campos usados pela UI. */
export type AnuncioExternoLite = {
  codigo_pai: string;
  particao: number;
  permalink: string | null;
  titulo: string | null;
  /** ADR-0161: episódio de migração "preço por variação" em curso (`solicitada`/`em_andamento`). */
  migracao_pxv_status: string | null;
};

// Split (ADR-0048): um produto pode ter N anúncios (partições) em anuncios_externos;
// familias.ml_permalink só carrega a partição 0. Busca os demais por codigo_pai (RLS filtra
// pelo usuário) para a UI mostrar todos os anúncios do produto.
async function fetchAnunciosPorCodigoPai(codigosPai: string[]): Promise<Map<string, AnuncioExternoLite[]>> {
  const porCodigo = new Map<string, AnuncioExternoLite[]>();
  if (codigosPai.length === 0) return porCodigo;
  const { data: anuncios } = await supabase
    .from('anuncios_externos')
    .select('codigo_pai, particao, permalink, titulo, migracao_pxv_status')
    .eq('canal', 'mercado_livre')
    .in('codigo_pai', codigosPai);
  for (const a of (anuncios ?? []) as AnuncioExternoLite[]) {
    const lista = porCodigo.get(a.codigo_pai) ?? [];
    lista.push(a);
    porCodigo.set(a.codigo_pai, lista);
  }
  return porCodigo;
}

// ADR-0088 Fase 2: SKUs "casados no ML" de famílias User Products (cada cor = item ML próprio, com
// ml_variation_id=null). Espelha a detecção do backend (update-familia-ml/processar.ts, vinculacao.ts):
// raiz partição 0 em anuncios_externos → filhos NÃO-retirados COM item_externo_id em
// anuncios_externos_itens (só esses já existem no ML). Família Legacy: sem linhas filhas → Set vazio →
// nenhum efeito (a checagem cai em ml_variation_id, como antes). RLS org-scoped filtra por org.
// Família publicada mais recente por produto, mesmo critério da edge publicar-cores-pendentes
// (ADR-0129 adendo): só ela recebe cores novas; as anteriores ficam "superadas".
async function fetchPublicadaMaisRecente(codigosPai: string[]): Promise<Map<string, string>> {
  const porCodigo = new Map<string, string>();
  if (codigosPai.length === 0) return porCodigo;
  // Blocos de 200 (o `in` vai na URL, como em pulse.ts). Falha degrada para "nenhuma superada"
  // (comportamento anterior), sem derrubar a Revisão.
  for (let i = 0; i < codigosPai.length; i += 200) {
    const bloco = codigosPai.slice(i, i + 200);
    const linhas = await buscarTodasPaginas<{ id: string; codigo_pai: string }>((de, ate) => supabase
      .from('familias').select('id, codigo_pai')
      .in('codigo_pai', bloco).not('ml_item_id', 'is', null)
      .order('publicado_em', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).range(de, ate))
      .catch(() => []);
    for (const l of linhas) if (!porCodigo.has(l.codigo_pai)) porCodigo.set(l.codigo_pai, l.id);
  }
  return porCodigo;
}

async function fetchSkusAtivosUP(codigosPai: string[]): Promise<Map<string, Set<string>>> {
  const itens = await fetchItensAtivosUP(codigosPai);
  return new Map([...itens].map(([codigo, lista]) => [codigo, new Set(lista.map((i) => i.sku))]));
}

async function fetchItensAtivosUP(
  codigosPai: string[],
  { propagarErro = false }: { propagarErro?: boolean } = {},
): Promise<Map<string, { sku: string; itemId: string; userProductId: string | null }[]>> {
  const porCodigo = new Map<string, { sku: string; itemId: string; userProductId: string | null }[]>();
  if (codigosPai.length === 0) return porCodigo;
  // I5: Publicados passa TODOS os produtos publicados — paginar (teto de 1000 linhas do PostgREST), senão
  // produto UP além do teto parece Legacy e o reajuste pega só um SKU. Erro continua degradando para
  // "sem SKUs" (comportamento anterior dos outros chamadores).
  let raizes: { id: string; codigo_pai: string }[];
  let itens: { anuncio_externo_id: string; sku: string; item_externo_id: string | null; user_product_id: string | null }[];
  try {
    raizes = await buscarTodasPaginas((de, ate) => supabase
      .from('anuncios_externos')
      .select('id, codigo_pai')
      .eq('canal', 'mercado_livre')
      .eq('particao', 0)
      .in('codigo_pai', codigosPai)
      .order('id')
      .range(de, ate));
    const rootIdsPag = raizes.map((r) => r.id);
    itens = rootIdsPag.length === 0 ? [] : await buscarTodasPaginas((de, ate) => supabase
      .from('anuncios_externos_itens')
      .select('anuncio_externo_id, sku, item_externo_id, user_product_id')
      .in('anuncio_externo_id', rootIdsPag)
      .eq('retirado', false)
      .not('item_externo_id', 'is', null)
      .order('id')
      .range(de, ate));
  } catch (err) {
    // Publicados não pode degradar: sem os SKUs, a linha UP parece Legacy e Pausar/Reajustar
    // atingem só o MLB principal (incidente Zaven 18/10).
    if (propagarErro) throw err;
    return porCodigo;
  }
  const codigoPorRaiz = new Map<string, string>();
  for (const r of raizes) codigoPorRaiz.set(r.id, r.codigo_pai);
  for (const it of itens) {
    const codigoPai = codigoPorRaiz.get(it.anuncio_externo_id);
    if (!codigoPai || !it.item_externo_id) continue; // .not(null) na query; guarda só pro tipo
    const lista = porCodigo.get(codigoPai) ?? [];
    lista.push({ sku: it.sku, itemId: it.item_externo_id, userProductId: it.user_product_id });
    porCodigo.set(codigoPai, lista);
  }
  return porCodigo;
}

export async function fetchFamilias(
  loteId: string
): Promise<(FamiliaRow & {
  variacoes: VariacaoRow[];
  anuncios_externos: AnuncioExternoLite[];
  skus_ativos_up: Set<string>;
  formato_publicacao_ml: 'user_products' | null;
  superada: boolean;
})[]> {
  const { data, error } = await supabase
    .from('familias')
    .select('*, variacoes(*)')
    .eq('lote_id', loteId)
    .order('codigo_pai');
  if (error) throw error;
  const familias = (data ?? []) as (FamiliaRow & { variacoes: VariacaoRow[] })[];

  const codigosPai = [...new Set(familias.map((f) => f.codigo_pai))];
  const codigosPublicados = [...new Set(familias.filter((f) => f.status === 'publicado').map((f) => f.codigo_pai))];
  const [porCodigo, skusAtivos, categoriasUserProducts, publicadaMaisRecente] = await Promise.all([
    fetchAnunciosPorCodigoPai(codigosPai),
    fetchSkusAtivosUP(codigosPai),
    fetchCategoriasUserProducts(familias.map((f) => f.categoria_ml_id)),
    fetchPublicadaMaisRecente(codigosPublicados),
  ]);
  return familias.map((f) => ({
    ...f,
    superada: f.status === 'publicado' && (publicadaMaisRecente.get(f.codigo_pai) ?? f.id) !== f.id,
    anuncios_externos: (porCodigo.get(f.codigo_pai) ?? []).sort((a, b) => a.particao - b.particao),
    skus_ativos_up: skusAtivos.get(f.codigo_pai) ?? new Set<string>(),
    formato_publicacao_ml: categoriasUserProducts.has(f.categoria_ml_id ?? '') ? 'user_products' : null,
  }));
}

/** Campos mínimos p/ as telas de acompanhamento (Progresso/Relatorio) — poll de 2,5s durante
 *  processamento/publicação; o select enxuto corta ~98% do payload do tick. */
export type FamiliaResumo = {
  id: string; codigoPai: string; titulo: string; status: FamiliaStatus;
  erroMensagem: string | null; mlPermalink: string | null;
  anuncios: { particao: number; permalink: string | null; titulo: string | null }[];
};

type FamiliaResumoRow = Pick<FamiliaRow, 'id' | 'codigo_pai' | 'titulo_ml' | 'nome_pai' | 'status' | 'erro_mensagem' | 'ml_permalink'>;

export function familiaResumoFromRow(
  r: FamiliaResumoRow,
  anuncios: AnuncioExternoLite[],
  itensUp?: { sku: string; userProductId: string | null }[],
  estoquePorSku: Map<string, number> = new Map(),
): FamiliaResumo {
  return {
    id: r.id,
    codigoPai: r.codigo_pai,
    titulo: r.titulo_ml ?? r.nome_pai,
    status: r.status as FamiliaStatus,
    erroMensagem: r.erro_mensagem,
    // Família UP: página /up/ (todas as cores/tamanhos), igual a Publicados; Legacy segue o permalink.
    mlPermalink: linkPaginaUP(itensUp, estoquePorSku) ?? r.ml_permalink,
    anuncios: [...anuncios].sort((a, b) => a.particao - b.particao)
      .map((a) => ({ particao: a.particao, permalink: a.permalink, titulo: a.titulo })),
  };
}

/** Só o status de cada família do lote: base do contador de envio, barata o bastante para polling de 3 s. */
export async function fetchStatusFamilias(loteId: string): Promise<{ status: string }[]> {
  // Paginado: o PostgREST corta em 1000 linhas sem avisar (lote grande ficaria com contagem errada).
  return buscarTodasPaginas((de, ate) => supabase
    .from('familias')
    .select('status')
    .eq('lote_id', loteId)
    .order('id')
    .range(de, ate));
}

export async function fetchFamiliasResumo(loteId: string): Promise<FamiliaResumo[]> {
  const { data, error } = await supabase
    .from('familias')
    .select('id, codigo_pai, titulo_ml, nome_pai, status, erro_mensagem, ml_permalink')
    .eq('lote_id', loteId)
    .order('codigo_pai');
  if (error) throw error;
  const rows = (data ?? []) as FamiliaResumoRow[];
  const publicadas = rows.filter((r) => r.status === 'publicado');
  // Itens UP só das publicadas (é o que tem link).
  const codigosPublicados = [...new Set(publicadas.map((r) => r.codigo_pai))];
  const [porCodigo, itensUp] = await Promise.all([
    fetchAnunciosPorCodigoPai([...new Set(rows.map((r) => r.codigo_pai))]),
    fetchItensAtivosUP(codigosPublicados),
  ]);
  // Estoque só escolhe a cor do link /up/ (linkPaginaUP): lido só de quem tem item com User Product.
  // Estoque vigente = família mais recente do produto (criado_em desc), como em Publicados:
  // o saldo deste lote fica defasado depois de outro lote/venda (revisão Grok).
  const codigosUP = codigosPublicados.filter((c) => itensUp.get(c)?.some((i) => i.userProductId));
  const familiasEstoque = codigosUP.length === 0 ? [] : await buscarTodasPaginas<{
    codigo_pai: string; variacoes: { codigo: string; estoque: number | null }[] | null;
  }>((de, ate) => supabase.from('familias').select('codigo_pai, variacoes(codigo, estoque)')
    .in('codigo_pai', codigosUP).order('criado_em', { ascending: false }).order('id').range(de, ate));
  const estoqueVigente = new Map<string, Map<string, number>>();
  for (const f of familiasEstoque) {
    const porSku = estoqueVigente.get(f.codigo_pai) ?? new Map<string, number>();
    for (const v of f.variacoes ?? []) if (!porSku.has(v.codigo)) porSku.set(v.codigo, v.estoque ?? 0);
    estoqueVigente.set(f.codigo_pai, porSku);
  }
  return rows.map((r) => familiaResumoFromRow(
    r, porCodigo.get(r.codigo_pai) ?? [], itensUp.get(r.codigo_pai), estoqueVigente.get(r.codigo_pai),
  ));
}

/** Custo mais recente de cada SKU (`recentes` da linha mais nova para a mais antiga). Só o custo muda: a família
 *  aberta continua a mesma, então UPDATE parcial não tira cor do painel e piso/medidas/origem seguem como estão. */
export function comCustoRecente<V extends { codigo: string; custo: number | null }>(
  variacoes: V[], recentes: { codigo: string; custo: number | null }[],
): V[] {
  const porCodigo = new Map<string, number>();
  for (const r of recentes) if (r.custo != null && !porCodigo.has(r.codigo)) porCodigo.set(r.codigo, Number(r.custo));
  return variacoes.map((v) => ({ ...v, custo: porCodigo.get(v.codigo) ?? v.custo }));
}

// Carrega UMA família (com variações) por id e mapeia para o tipo de domínio. Usado pelo
// expandir de Publicados, que precisa da análise completa (estratégia, concorrência, custo).
export async function fetchFamiliaPublicada(familiaId: string): Promise<Familia> {
  const { data, error } = await supabase
    .from('familias')
    .select('*, variacoes(*)')
    .eq('id', familiaId)
    .single();
  if (error) throw error;
  const row = data as FamiliaRow & { variacoes: VariacaoRow[] };
  // ADR-0088: mesma resolução do sinal UP que fetchFamilias — o expand de Publicados renderiza
  // criticasVariacao; sem o set, cores UP (mlVariationId=null) apareceriam como "sem foto" à toa.
  const [skusAtivos, categoriasUserProducts] = await Promise.all([
    fetchSkusAtivosUP([row.codigo_pai]),
    fetchCategoriasUserProducts([row.categoria_ml_id]),
  ]);
  return familiaFromRow({
    ...row,
    skus_ativos_up: skusAtivos.get(row.codigo_pai) ?? new Set<string>(),
    formato_publicacao_ml: categoriasUserProducts.has(row.categoria_ml_id ?? '') ? 'user_products' : null,
  });
}

/** Leitura de análise (painel e exportação de Publicados). A linha aponta a família mais antiga do anúncio; o custo vigente
 *  mora no lote mais novo. Mesmo critério da Central (cadastro.ts): mais recente com custo, por SKU, no mesmo anúncio
 *  (kit tem anúncio próprio). Criar kit NÃO usa isto: a edge grava o custo da família-base. */
export async function fetchFamiliaComCustoRecente(familiaId: string): Promise<Familia> {
  const familia = await fetchFamiliaPublicada(familiaId);
  if (!familia.mlItemId) return familia;
  const recentes = await buscarTodasPaginas<{ codigo: string; custo: number | null }>((de, ate) => supabase.from('variacoes')
    .select('codigo, custo, familias!inner(ml_item_id)').eq('familias.ml_item_id', familia.mlItemId!).gt('custo', 0)
    .order('atualizado_em', { ascending: false }).order('id').range(de, ate) as never);
  return { ...familia, variacoes: comCustoRecente(familia.variacoes, recentes) };
}

// ============================================================================
// Adapters DB -> tipos do M1 (camelCase)
// ============================================================================

// O DB usa enums em lowercase (proprio, competitivo) e o M1 usa UPPERCASE
// (PROPRIO, COMPETITIVO). Mapeamento isolado abaixo.
function mapEstrategiaPreco(
  v: Database['public']['Enums']['estrategia_preco'] | null
): EstrategiaPreco {
  if (v === 'competitivo') return 'COMPETITIVO';
  // 'proprio' e 'manual' caem em PROPRIO como default seguro do M2
  return 'PROPRIO';
}

function mapConcorrenciaClasse(
  v: Database['public']['Enums']['classe_concorrencia'] | null
): Concorrencia {
  return v ?? 'sem';
}

export function loteFromRow(r: LoteRow): Lote {
  return {
    id: r.id,
    numero: r.numero_org ?? r.numero,
    criadoEm: r.criado_em,
    status: r.status as LoteStatus,
    totalFamilias: r.total_familias,
    totalPublicadas: r.total_publicadas,
    totalErros: r.total_erros,
    anomalias: parseAnomalias(r.anomalias_planilha),
    origem: r.origem === 'manual' ? 'manual' : 'planilha',
    userId: r.user_id,
  };
}

export function variacaoFromRow(r: VariacaoRow, skusAtivosUP?: Set<string>): Variacao {
  return {
    id: r.id,
    codigo: r.codigo,
    nome: r.nome ?? '',
    // ADR-0088: sinal "casada no ML" para família User Products. undefined quando o set não é passado
    // (fetchFamiliaPublicada sem itens, caminho Legacy) → checagem cai em mlVariationId, como antes.
    jaCasadaUP: skusAtivosUP?.has(r.codigo),
    cor: r.cor ?? '',
    tamanho: r.tamanho ?? null,
    corHex: r.cor_hex ?? '#cccccc',
    corOrigem: r.cor_origem,
    corEditadaPeloOperador: r.cor_editada_pelo_operador,
    preco: Number(r.preco),
    precoPublicacao: r.preco_publicacao != null ? Number(r.preco_publicacao) : null,
    precoPublicadoMl: r.preco_publicado_ml != null ? Number(r.preco_publicado_ml) : null,
    estoque: r.estoque,
    gtin: r.gtin,
    fotoPath: r.imagem_path ?? undefined,
    editadoPeloOperador: r.preco_editado_pelo_operador,
    excluidaDaPublicacao: r.excluida_da_publicacao,
    mlVariationId: r.ml_variation_id,
    estoqueAnterior: r.estoque_anterior,
    custo: r.custo != null ? Number(r.custo) : null,
    pesoGramas: r.peso_gramas != null ? Number(r.peso_gramas) : null,
    alturaCm: r.altura_cm != null ? Number(r.altura_cm) : null,
    larguraCm: r.largura_cm != null ? Number(r.largura_cm) : null,
    comprimentoCm: r.comprimento_cm != null ? Number(r.comprimento_cm) : null,
    atacado: Array.isArray(r.atacado) ? (r.atacado as unknown as FaixaAtacado[]) : null,
  };
}

// ============================================================================
// Mutations: edição inline persiste no banco
// ============================================================================

export async function updateVariacaoPreco(
  variacaoId: string,
  novoPreco: number
): Promise<void> {
  const { error } = await supabase
    .from('variacoes')
    .update({
      preco_publicacao: novoPreco,
      preco_editado_pelo_operador: true,
    })
    .eq('id', variacaoId);
  if (error) throw error;
}

/**
 * "Voltar ao automático" (D15 do reajuste em massa): remove a marca que faz o preço sobreviver ao
 * re-ingest; o valor atual fica e a cor volta a ser calculada no próximo lote. Só a flag — sem
 * `editado_em`: o padrão do ADR-0116 abaixo vale para `familias`; `variacoes` não tem a coluna.
 */
export async function voltarPrecoAutomatico(variacaoId: string): Promise<void> {
  const { error } = await supabase
    .from('variacoes')
    .update({ preco_editado_pelo_operador: false })
    .eq('id', variacaoId);
  if (error) throw error;
}

/**
 * `editado_em` é gravado junto com a flag, e não só a flag (ADR-0116).
 *
 * A coluna existia e nunca era preenchida por estes dois pontos — as duas únicas escritas de
 * edição manual do sistema. Consequência medida em 2026-08-12: investigando por que "Natal" havia
 * sumido de um título, as famílias de 29/07 e de 12/08 apareciam ambas com
 * `titulo_editado_pelo_operador = true, editado_em = null`, e não havia como distinguir "a IA
 * gerou assim" de "o operador reescreveu". A causa raiz teve de ser inferida por pistas indiretas.
 */
export async function updateFamiliaTitulo(
  familiaId: string,
  novoTitulo: string
): Promise<void> {
  const { error } = await supabase
    .from('familias')
    .update({
      titulo_ml: novoTitulo,
      titulo_editado_pelo_operador: true,
      editado_em: new Date().toISOString(),
    })
    .eq('id', familiaId);
  if (error) throw error;
}

export async function updateFamiliaDescricao(
  familiaId: string,
  novaDescricao: string
): Promise<void> {
  const { error } = await supabase
    .from('familias')
    .update({
      descricao_ml: novaDescricao,
      descricao_editada_pelo_operador: true,
      editado_em: new Date().toISOString(),
    })
    .eq('id', familiaId);
  if (error) throw error;
}

export async function updateVariacaoPrincipal(familiaId: string, codigo: string): Promise<void> {
  const { error } = await supabase
    .from('familias')
    .update({ variacao_principal_codigo: codigo })
    .eq('id', familiaId);
  if (error) throw error;
}

export async function updateVariacaoCor(
  variacaoId: string,
  codigo: string,
  novaCor: string
): Promise<void> {
  const { error } = await supabase
    .from('variacoes')
    .update({
      cor: novaCor,
      cor_origem: 'manual',
      cor_editada_pelo_operador: true,
    })
    .eq('id', variacaoId);
  if (error) throw error;

  // Invalida cache Redis (não bloqueante — se Redis falhar, log mas segue)
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
      await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/invalidar-cache-cor`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ codigo }),
        }
      );
    }
  } catch (e) {
    console.warn('Invalidação de cache falhou (não bloqueante):', e);
  }
}

export async function updateVariacaoGtin(
  variacaoId: string,
  gtin: string | null
): Promise<void> {
  const { error } = await supabase
    .from('variacoes')
    .update({ gtin })
    .eq('id', variacaoId);
  if (error) throw error;
}

// ============================================================================
// Storage helpers
// ============================================================================

/** Gera URL assinada (1h) para a capa de uma família. Retorna null se não há path. */
export async function urlCapaFamilia(capaStoragePath: string | null | undefined): Promise<string | null> {
  if (!capaStoragePath) return null;
  try {
    return await signedUrl('imagens', capaStoragePath, 60 * 60);
  } catch {
    return null;
  }
}

// Camada 2B (ADR-0052): fallback de atributos via edge function atributos-familia.
async function chamarAtributosFamilia(body: Record<string, unknown>): Promise<Response> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Não autenticado');
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/atributos-familia`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error((await res.text()) || `Erro ${res.status}`);
  return res;
}

export async function listarFaltantesAtributos(familiaId: string): Promise<CampoFaltante[]> {
  const res = await chamarAtributosFamilia({ action: 'faltantes', familia_id: familiaId });
  const json = await res.json() as { campos: CampoFaltante[] };
  return json.campos;
}

export async function salvarAtributoFamilia(familiaId: string, atributoId: string, valor: string): Promise<string[]> {
  const res = await chamarAtributosFamilia({ action: 'salvar', familia_id: familiaId, atributo_id: atributoId, valor });
  const json = await res.json() as { atributos_faltantes: string[] };
  return json.atributos_faltantes;
}

// ADR-0216: Modelo como termos de busca. 422 de salvar traz {erros: string[]} no corpo.
export async function salvarModeloFamilia(familiaId: string, valor: string): Promise<{ valor: string; modelo_busca: ModeloBusca }> {
  const res = await chamarAtributosFamilia({ action: 'salvar-modelo', familia_id: familiaId, valor });
  return res.json();
}

export async function sugerirModeloFamilia(familiaId: string): Promise<{ valor: string; modelo_busca: ModeloBusca }> {
  const res = await chamarAtributosFamilia({ action: 'sugerir-modelo', familia_id: familiaId });
  return res.json();
}

export async function buscarCategoriaML(
  familiaId: string, query: string,
): Promise<{ candidatos: CategoriaCandidata[]; sugestaoConcorrente: CategoriaCandidata | null }> {
  const res = await chamarAtributosFamilia({ action: 'buscar-categoria', familia_id: familiaId, query });
  return res.json();
}

export function familiaFromRow(
  r: FamiliaRow & {
    variacoes: VariacaoRow[];
    anuncios_externos?: AnuncioExternoLite[];
    // ADR-0088: SKUs ativos em anuncios_externos_itens (família User Products). Ausente → Legacy.
    skus_ativos_up?: Set<string>;
    superada?: boolean;
    // ponytail: coluna aditiva (ADR-0065) — database.types.ts ainda não regenerado (db push pendente).
    preco_reancorado_lider?: boolean;
    // Cache RLS-readable de ml_formato_publicacao, sintetizado nas queries acima.
    formato_publicacao_ml?: 'user_products' | null;
    // ponytail: colunas aditivas (spec 2026-08-22) — database.types.ts ainda não regenerado.
    catalogo_categoria_sugerida_id?: string | null;
    catalogo_categoria_sugerida_nome?: string | null;
    catalogo_categoria_sugerida_vendedores?: number | null;
  }
): Familia {
  const variacoes = r.variacoes.map((v) => variacaoFromRow(v, r.skus_ativos_up));
  const precos = variacoes.map((v) => v.preco);
  const precoMin = precos.length > 0 ? Math.min(...precos) : 0;
  const precoMax = precos.length > 0 ? Math.max(...precos) : 0;

  // Alerta de preço perigoso (gap §556): alguma variação cujo preço de publicação
  // ficou mais de 20% abaixo do preço da planilha.
  const precoAbaixo20pc = variacoes.some(
    (v) => v.precoPublicacao != null && v.preco > 0 && v.precoPublicacao < v.preco * 0.8
  );

  return {
    id: r.id,
    superada: r.superada ?? false,
    loteId: r.lote_id,
    codigoPai: r.codigo_pai,
    titulo: r.titulo_ml ?? r.nome_pai,
    nomePai: r.nome_pai,
    descricaoPai: r.descricao_pai ?? '',
    descricao: r.descricao_ml ?? r.descricao_pai ?? '',
    operacao: r.operacao as OperacaoML,
    estrategiaPreco: mapEstrategiaPreco(r.estrategia_preco),
    estrategiaMotivo: r.estrategia_motivo ?? '',
    precoReancoradoLider: r.preco_reancorado_lider ?? false,
    concorrencia: mapConcorrenciaClasse(r.concorrencia_classe),
    concorrenciaVendedores: r.concorrencia_vendedores,
    concorrenciaPrecoMin:
      r.concorrencia_preco_min != null ? Number(r.concorrencia_preco_min) : null,
    analiseMercado: (r.analise_mercado as AnaliseMercado | null) ?? null,
    tipoAviamento: r.tipo_aviamento,
    categoriaMlId: r.categoria_ml_id,
    formatoPublicacaoMl: formatoPublicacaoMlFromRow(r),
    categoriaNome: r.categoria_nome,
    tipoOrigem: r.tipo_origem,
    concorrenciaCategoriaId: r.concorrencia_categoria_id,
    catalogoCategoriaSugeridaId: r.catalogo_categoria_sugerida_id ?? null,
    catalogoCategoriaSugeridaNome: r.catalogo_categoria_sugerida_nome ?? null,
    catalogoCategoriaSugeridaVendedores: r.catalogo_categoria_sugerida_vendedores ?? null,
    origem: r.origem,
    atributosFaltantes: (r.atributos_faltantes as string[] | null) ?? null,
    atributosMl: (r.atributos_ml as AtributoMl[] | null) ?? [],
    modeloBusca: (r.modelo_busca as ModeloBusca | null) ?? null,
    marca: r.marca ?? null,
    fornecedor: r.fornecedor ?? null,
    atributosPorFoto: (r.atributos_por_foto as Familia['atributosPorFoto'] | null) ?? undefined,
    precoMin,
    precoMax,
    precoAbaixo20pc,
    fotoCapaPath: variacoes.find((v) => v.fotoPath)?.fotoPath,
    capaStoragePath: r.capa_storage_path,
    capa2StoragePath: r.capa2_storage_path,
    capa3StoragePath: r.capa3_storage_path,
    variacaoPrincipalCodigo: r.variacao_principal_codigo,
    variacoes,
    editadoPeloOperador:
      r.titulo_editado_pelo_operador || r.descricao_editada_pelo_operador,
    status: r.status as FamiliaStatus,
    tokensInput: r.tokens_input,
    tokensOutput: r.tokens_output,
    custoCentavos: r.custo_centavos,
    tituloEditadoPeloOperador: r.titulo_editado_pelo_operador,
    descricaoEditadaPeloOperador: r.descricao_editada_pelo_operador,
    // Selo "X sem cor" do pai: só conta o que vai virar variação no ML e precisa de
    // cor — estoque 0 (dorme até repor) e cores excluídas não geram pendência.
    variacoesSemCor: variacoes.filter((v) => !v.cor && v.estoque > 0 && !v.excluidaDaPublicacao).length,
    mlPermalink: r.ml_permalink,
    mlItemId: r.ml_item_id,
    // ADR-0151 D-2/D-10: preenchido só na família-clone de um kit — dispara o guard
    // "Este anúncio já é um kit vinculado" do botão Criar kits (mesmo caminho de Publicados).
    kitBaseCodigoPai: r.kit_base_codigo_pai,
    anuncios: (r.anuncios_externos ?? []).map((a) => ({
      particao: a.particao, permalink: a.permalink, titulo: a.titulo,
    })),
    mudancaEstrutural: parseMudancaEstrutural(r.mudanca_estrutural),
    erroMensagem: r.erro_mensagem,
    atacado: Array.isArray(r.atacado) ? (r.atacado as unknown as FaixaAtacado[]) : null,
    atacadoStatus: r.atacado_status ?? null,
    atacadoErro: r.atacado_erro ?? null,
    descricaoStatus: (r as { descricao_status?: string | null }).descricao_status ?? null,
    descricaoErro: (r as { descricao_erro?: string | null }).descricao_erro ?? null,
  };
}

export function formatoPublicacaoMlFromRow(
  r: { formato_publicacao_ml?: 'user_products' | null },
): Familia['formatoPublicacaoMl'] {
  return r.formato_publicacao_ml ?? null;
}

/** Normaliza o par (UF da empresa, alíquota interna) do ADR-0112. Os dois preenchidos ou os dois
 *  vazios — meia-configuração aplicaria imposto parcial em silêncio num caminho financeiro. */
export function normalizarAliquotaInterna(
  uf: string | null | undefined, pct: number | null | undefined,
): { ufEmpresa: string | null; internaPct: number | null } {
  const u = (uf ?? '').trim().toUpperCase();
  const temUf = u !== '';
  const temPct = pct != null && Number.isFinite(pct);
  if (!temUf && !temPct) return { ufEmpresa: null, internaPct: null };
  if (temUf !== temPct) throw new Error('alíquota interna exige UF e percentual juntos');
  if (!/^[A-Z]{2}$/.test(u)) throw new Error('UF da empresa deve ter 2 letras (ex.: PE)');
  if (pct! < 0 || pct! > 100) throw new Error('percentual da alíquota interna deve ficar entre 0 e 100');
  return { ufEmpresa: u, internaPct: pct! };
}

export async function fetchAliquotas(): Promise<{
  nacional: number; importado: number; confirmada: boolean;
  ufEmpresa: string | null; internaPct: number | null;
  /** Histórico de alíquotas (ADR-0208): venda antiga usa a vigente na data dela. `[]` = org nunca confirmou. */
  vigencias: VigenciaAliquota[];
}> {
  const orgId = effectiveOrgId();
  if (!orgId) return { nacional: 8, importado: 16, confirmada: false, ufEmpresa: null, internaPct: null, vigencias: [] };
  // Falha em QUALQUER das duas leituras lança: devolver `[]`/8-16/alíquotas atuais reaplicaria o
  // imposto de hoje às vendas antigas em silêncio (ADR-0208). O erro chega ao `isError` da query.
  const { data, error } = await supabase.from('configuracoes')
    .select('aliquota_nacional_pct, aliquota_importado_pct, aliquotas_confirmadas_em, uf_empresa, aliquota_interna_pct')
    .eq('org_id', orgId).maybeSingle();
  if (error) throw error;
  const { data: vig, error: vigErro } = await supabase.from('aliquotas_vigencia')
    .select('vigente_desde, nacional_pct, importado_pct, uf_empresa, interna_pct')
    .eq('org_id', orgId);
  if (vigErro) throw vigErro;
  const vigencias: VigenciaAliquota[] = (vig ?? []).map((r) => ({
    vigenteDesde: r.vigente_desde,
    nacional: Number(r.nacional_pct),
    importado: Number(r.importado_pct),
    ufEmpresa: r.uf_empresa ?? null,
    internaPct: r.interna_pct != null ? Number(r.interna_pct) : null,
  }));
  // ADR-0112: a alíquota interna só existe com os DOIS campos preenchidos — meio parâmetro é
  // tratado como parâmetro ausente (cai na regra por origem), nunca como percentual presumido.
  const ufEmpresa = data?.uf_empresa ?? null;
  const internaPct = data?.aliquota_interna_pct != null ? Number(data.aliquota_interna_pct) : null;
  const internaOk = ufEmpresa != null && internaPct != null;
  return {
    nacional: data?.aliquota_nacional_pct != null ? Number(data.aliquota_nacional_pct) : 8,
    importado: data?.aliquota_importado_pct != null ? Number(data.aliquota_importado_pct) : 16,
    // ADR-0086: só é "confirmada" com a flag setada (salvar em Configurações). Sem ela, o
    // process-familia bloqueia a publicação (LOUD) em vez de usar 8/16 em silêncio.
    confirmada: data?.aliquotas_confirmadas_em != null,
    ufEmpresa: internaOk ? ufEmpresa : null,
    internaPct: internaOk ? internaPct : null,
    vigencias,
  };
}

export async function upsertAliquotas(a: {
  nacional: number; importado: number;
  ufEmpresa?: string | null; internaPct?: number | null;
}): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  const orgId = effectiveOrgId();
  if (!user || !orgId) throw new Error('sem sessão');
  // Lança antes de gravar se vier meia-configuração (ADR-0112).
  const interna = normalizarAliquotaInterna(a.ufEmpresa, a.internaPct);
  const agora = new Date().toISOString();
  // Salvar as alíquotas = confirmá-las (ADR-0086): destrava o LOUD do process-familia, que exige
  // confirmação explícita antes de publicar (não precificar com o default 8/16 em silêncio).
  const { error } = await supabase.from('configuracoes')
    .upsert({
      org_id: orgId, user_id: user.id,
      aliquota_nacional_pct: a.nacional, aliquota_importado_pct: a.importado,
      uf_empresa: interna.ufEmpresa, aliquota_interna_pct: interna.internaPct,
      aliquotas_confirmadas_em: agora, atualizado_em: agora,
    }, { onConflict: 'org_id' });
  if (error) throw error;
}

// ── Cadastro fiscal da empresa (card "Empresa" em Configurações, ADR-0135) ────

export type EmpresaFiscalRow = Database['public']['Tables']['empresa_fiscal']['Row'];

export async function fetchEmpresaFiscal(): Promise<EmpresaFiscalRow | null> {
  const orgId = effectiveOrgId();
  if (!orgId) return null;
  const { data, error } = await supabase.from('empresa_fiscal')
    .select('*').eq('org_id', orgId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function upsertEmpresaFiscal(patch: Partial<EmpresaFiscalRow>): Promise<void> {
  const orgId = effectiveOrgId();
  if (!orgId) throw new Error('sem organização');
  const { error } = await supabase.from('empresa_fiscal')
    .upsert({ org_id: orgId, ...patch, atualizado_em: new Date().toISOString() }, { onConflict: 'org_id' });
  if (error) throw error;
}

export async function fetchDescontoConcorrenciaPct(): Promise<number> {
  const orgId = effectiveOrgId();
  if (!orgId) return 5;
  const { data } = await supabase.from('configuracoes')
    .select('desconto_concorrencia_pct').eq('org_id', orgId).maybeSingle();
  return data?.desconto_concorrencia_pct != null ? Number(data.desconto_concorrencia_pct) : 5;
}

export async function upsertDescontoConcorrenciaPct(pct: number): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  const orgId = effectiveOrgId();
  if (!user || !orgId) throw new Error('sem sessão');
  const { error } = await supabase.from('configuracoes')
    .upsert({ org_id: orgId, user_id: user.id, desconto_concorrencia_pct: pct, atualizado_em: new Date().toISOString() }, { onConflict: 'org_id' });
  if (error) throw error;
}

export async function fetchReancoraLiderAtiva(): Promise<boolean> {
  const orgId = effectiveOrgId();
  if (!orgId) return false;
  const { data } = await supabase.from('configuracoes')
    .select('reancora_lider_ativa').eq('org_id', orgId).maybeSingle();
  return data?.reancora_lider_ativa ?? false;
}

export async function upsertReancoraLiderAtiva(ativa: boolean): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  const orgId = effectiveOrgId();
  if (!user || !orgId) throw new Error('sem sessão');
  const { error } = await supabase.from('configuracoes')
    .upsert({ org_id: orgId, user_id: user.id, reancora_lider_ativa: ativa, atualizado_em: new Date().toISOString() }, { onConflict: 'org_id' });
  if (error) throw error;
}

export async function fetchMonitorFreteAtivo(): Promise<boolean> {
  const orgId = effectiveOrgId();
  if (!orgId) return false;
  const { data } = await supabase.from('configuracoes')
    .select('monitor_frete_ativo').eq('org_id', orgId).maybeSingle();
  return data?.monitor_frete_ativo ?? false;
}

export async function upsertMonitorFreteAtivo(ativo: boolean): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  const orgId = effectiveOrgId();
  if (!user || !orgId) throw new Error('sem sessão');
  const { error } = await supabase.from('configuracoes')
    .upsert({ org_id: orgId, user_id: user.id, monitor_frete_ativo: ativo, atualizado_em: new Date().toISOString() }, { onConflict: 'org_id' });
  if (error) throw error;
}

export async function fetchAlertasPromocoesAtivo(): Promise<boolean> {
  const orgId = effectiveOrgId();
  if (!orgId) return false;
  const { data } = await supabase.from('configuracoes')
    .select('alertas_promocoes_ativo').eq('org_id', orgId).maybeSingle();
  return data?.alertas_promocoes_ativo ?? false;
}

export async function upsertAlertasPromocoesAtivo(ativo: boolean): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  const orgId = effectiveOrgId();
  if (!user || !orgId) throw new Error('sem sessão');
  const { error } = await supabase.from('configuracoes')
    .upsert({ org_id: orgId, user_id: user.id, alertas_promocoes_ativo: ativo, atualizado_em: new Date().toISOString() }, { onConflict: 'org_id' });
  if (error) throw error;
}

export async function fetchMostrarLucroDashboard(): Promise<boolean> {
  const orgId = effectiveOrgId();
  if (!orgId) return false;
  const { data } = await supabase.from('configuracoes')
    .select('mostrar_lucro_dashboard').eq('org_id', orgId).maybeSingle();
  return data?.mostrar_lucro_dashboard ?? false;
}

export async function upsertMostrarLucroDashboard(ativo: boolean): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  const orgId = effectiveOrgId();
  if (!user || !orgId) throw new Error('sem sessão');
  const { error } = await supabase.from('configuracoes')
    .upsert({ org_id: orgId, user_id: user.id, mostrar_lucro_dashboard: ativo, atualizado_em: new Date().toISOString() }, { onConflict: 'org_id' });
  if (error) throw error;
}

export async function fetchModeloTexto(): Promise<string | null> {
  const orgId = effectiveOrgId();
  if (!orgId) return null;
  const { data } = await supabase.from('configuracoes')
    .select('ai_model_texto').eq('org_id', orgId).maybeSingle();
  return data?.ai_model_texto ?? null;
}

export async function upsertModeloTexto(slug: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  const orgId = effectiveOrgId();
  if (!user || !orgId) throw new Error('sem sessão');
  const { error } = await supabase.from('configuracoes')
    .upsert({ org_id: orgId, user_id: user.id, ai_model_texto: slug, atualizado_em: new Date().toISOString() }, { onConflict: 'org_id' });
  if (error) throw error;
}

export async function fetchModeloImagem(): Promise<string | null> {
  const orgId = effectiveOrgId();
  if (!orgId) return null;
  const { data } = await supabase.from('configuracoes')
    .select('ai_model_imagem').eq('org_id', orgId).maybeSingle();
  return data?.ai_model_imagem ?? null;
}

export async function upsertModeloImagem(slug: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  const orgId = effectiveOrgId();
  if (!user || !orgId) throw new Error('sem sessão');
  const { error } = await supabase.from('configuracoes')
    .upsert({ org_id: orgId, user_id: user.id, ai_model_imagem: slug, atualizado_em: new Date().toISOString() }, { onConflict: 'org_id' });
  if (error) throw error;
}

// Galeria da cor por IA: a escrita é só do super-admin (trigger configuracoes_proteger_ai_model_galeria).
export async function fetchModeloGaleria(): Promise<string | null> {
  const orgId = effectiveOrgId();
  if (!orgId) return null;
  const { data, error } = await supabase.from('configuracoes')
    .select('ai_model_galeria').eq('org_id', orgId).maybeSingle();
  if (error) throw error;
  return data?.ai_model_galeria ?? null;
}

export async function upsertModeloGaleria(slug: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  const orgId = effectiveOrgId();
  if (!user || !orgId) throw new Error('sem sessão');
  const { error } = await supabase.from('configuracoes')
    .upsert({ org_id: orgId, user_id: user.id, ai_model_galeria: slug, atualizado_em: new Date().toISOString() }, { onConflict: 'org_id' });
  if (error) throw error;
}

// Régua do piso da planilha (ADR-0212): escrita só pela Central (usuarios/set_piso_planilha_org). Linha ausente = 'liquido'.
export async function fetchPisoPlanilha(): Promise<PisoPlanilha> {
  const orgId = effectiveOrgId();
  if (!orgId) return 'liquido';
  const { data, error } = await supabase.from('configuracoes')
    .select('piso_planilha').eq('org_id', orgId).maybeSingle();
  if (error) throw error;
  return data?.piso_planilha === 'preco_venda' ? 'preco_venda' : 'liquido';
}

// ── Alertas no Telegram (configuração na tela Configurações) ──────────────────

export interface TelegramConfig {
  chatId: string;
  ativo: boolean;
  temToken: boolean;
  /** Bot vinculado à org (webhook registrado por "Ativar comandos no bot", ADR-0190 D-8). */
  comandosAtivos: boolean;
}

/** Lê o status via RPC (não devolve o token ao navegador). */
export async function fetchTelegramConfig(): Promise<TelegramConfig> {
  const { data, error } = await supabase.rpc('telegram_config_status');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : null;
  return {
    chatId: row?.chat_id ?? '',
    ativo: Boolean(row?.ativo),
    temToken: Boolean(row?.tem_token),
    comandosAtivos: Boolean(row?.comandos_ativos),
  };
}

/**
 * Salva chat_id e ativo; só grava o token quando informado (campo deixado vazio = mantém).
 *
 * O token vai num `update` separado, nunca no `upsert` (ON CONFLICT DO UPDATE): desde que
 * `telegram_bot_token` perdeu o grant de SELECT (achado de segurança F5, migration
 * 20260822131053), o Postgres passou a exigir SELECT na coluna pra resolver o `EXCLUDED.col`
 * do ON CONFLICT — um `update().eq('org_id', …)` só lê org_id (que continua com SELECT) e
 * escreve a coluna (UPDATE continua concedido), então não esbarra nisso.
 */
export async function salvarTelegramConfig(input: { chatId: string; ativo: boolean; botToken?: string }): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('sem sessão');
  const orgId = effectiveOrgId();
  if (!orgId) throw new Error('sem organização');
  const { error } = await supabase.from('configuracoes').upsert({
    org_id: orgId,
    user_id: user.id,
    telegram_chat_id: input.chatId || null,
    telegram_ativo: input.ativo,
    atualizado_em: new Date().toISOString(),
  }, { onConflict: 'org_id' });
  if (error) throw error;

  const tokenLimpo = input.botToken?.trim();
  if (tokenLimpo) {
    const { error: erroToken } = await supabase.from('configuracoes')
      .update({ telegram_bot_token: tokenLimpo, atualizado_em: new Date().toISOString() })
      .eq('org_id', orgId);
    if (erroToken) throw erroToken;
  }
}

async function invocarMonitorarModerados(payload: Record<string, unknown>): Promise<{ ok: boolean; novos?: number; erro?: string }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sem sessão');
  const resp = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/monitorar-moderados`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify(payload),
    },
  );
  const json = await resp.json().catch(() => ({ ok: false, erro: `Falha (${resp.status})` }));
  if (!resp.ok) throw new Error(json?.erro ?? `Falha (${resp.status})`);
  return json;
}

/** Dispara uma mensagem de teste pro Telegram. chatId opcional testa um destinatário
 * específico; sem ele, usa o chat_id salvo em Configurações. */
export function enviarTesteTelegram(chatId?: string): Promise<{ ok: boolean; erro?: string }> {
  return invocarMonitorarModerados({ teste: true, chatId });
}

/** Roda o monitor de moderados na hora, escopado ao usuário logado. */
export function verificarModeradosAgora(): Promise<{ ok: boolean; novos?: number }> {
  return invocarMonitorarModerados({});
}

export async function updateFamiliaAtacado(familiaId: string, faixas: FaixaAtacado[]): Promise<void> {
  const atacado = faixas.length > 0 ? (faixas as unknown as Database['public']['Tables']['familias']['Update']['atacado']) : null;
  const { error } = await supabase.from('familias')
    .update({ atacado, atacado_status: null, atacado_erro: null })
    .eq('id', familiaId);
  if (error) throw error;
}

export async function setAtacadoLote(loteId: string, faixas: FaixaAtacado[]): Promise<void> {
  const atacado = faixas.length > 0 ? (faixas as unknown as Database['public']['Tables']['familias']['Update']['atacado']) : null;
  const { error } = await supabase.from('familias')
    .update({ atacado, atacado_status: null, atacado_erro: null })
    .eq('lote_id', loteId);
  if (error) throw error;
}

// ADR-0078 F2: config POR FAIXA de preço — grava em TODAS as variações do grupo (a config
// viaja na variação; repreçar nunca a órfã). Desativar atacado = [] explícito (null
// significaria "herda a família" e pode virar LOUD no publish).
export async function setAtacadoGrupo(variacaoIds: string[], faixas: FaixaAtacado[]): Promise<void> {
  const { error } = await supabase.from('variacoes')
    .update({ atacado: faixas as unknown as Database['public']['Tables']['variacoes']['Update']['atacado'] })
    .in('id', variacaoIds);
  if (error) throw error;
}

// ============================================================================
// Publicados
// ============================================================================

type VariacaoPub = Pick<
  VariacaoRow,
  'codigo' | 'gtin' | 'preco_publicacao' | 'excluida_da_publicacao'
  | 'catalog_status' | 'catalog_listing_id' | 'ml_variation_id'
> & Partial<Pick<VariacaoRow, 'imagem_path' | 'ml_picture_id'>>;

export function publicadoFromRow(
  r: FamiliaRow & { variacoes: VariacaoPub[] },
  itensUpRetentaveis?: Array<{
    catalog_status?: string | null;
    catalog_listing_id?: string | null;
    item_externo_id?: string | null;
  }>,
): PublicadoItem {
  const incl = (r.variacoes ?? []).filter((v) => !v.excluida_da_publicacao);
  const base = incl.length > 0 ? incl : (r.variacoes ?? []);
  const precos = base
    .map((v) => Number(v.preco_publicacao))
    .filter((n) => !Number.isNaN(n) && n > 0);
  // EAN representativo do anúncio: a variação principal; senão a 1ª publicável com GTIN.
  const principal = base.find((v) => v.codigo === r.variacao_principal_codigo);
  const gtin = principal?.gtin ?? base.find((v) => v.gtin)?.gtin ?? null;
  // Códigos e GTINs de cada variação, para a busca achar o anúncio por qualquer um deles.
  const identificadores = base
    .flatMap((v) => [v.codigo, v.gtin])
    .filter((s): s is string => !!s);
  const catalogRetentavel = familiaTemCatalogoRetentavel(
    (r.variacoes ?? []).map((v) => ({
      catalog_status: v.catalog_status ?? null,
      catalog_listing_id: v.catalog_listing_id ?? null,
      ml_variation_id: v.ml_variation_id ?? null,
    })),
    itensUpRetentaveis,
    r.kit_multiplicador != null,
  );
  return {
    familiaId: r.id,
    codigoPai: r.codigo_pai,
    gtin,
    identificadores,
    titulo: r.titulo_ml ?? r.nome_pai ?? '(sem título)',
    fornecedor: r.fornecedor ?? null,
    tipo: r.tipo_aviamento ?? null,
    categoria: r.categoria_nome ?? null,
    precoPublicacao: precos.length ? Math.min(...precos) : 0,
    // ADR-0160: o par min/max descreve a família com preço por variação. O menor sozinho dizia
    // "R$ 19,90" num produto cuja cor mais cara custa R$ 34,50.
    precoPublicacaoMax: precos.length ? Math.max(...precos) : 0,
    descricao: r.descricao_ml ?? null,
    mlItemId: r.ml_item_id!,
    mlPermalink: r.ml_permalink ?? null,
    publicadoEm: r.publicado_em ?? null,
    catalogRetentavel,
    canInvoice: r.can_invoice ?? null,
    canInvoiceCausa: r.can_invoice_causa ?? null,
    kitBaseCodigoPai: r.kit_base_codigo_pai ?? null,
    // ADR-0151: total de linhas de `variacoes` da família, sem filtrar excluída_da_publicacao —
    // mesma contagem que `criar-kit-vinculado/processar.ts` usa pra recusar base_multivariacao.
    qtdVariacoesFamilia: (r.variacoes ?? []).length,
  };
}

/**
 * Famílias publicadas com variação PUBLICADA em status de risco de catálogo (spec 2026-08-12).
 * O `!inner` + filtros garantem no servidor a regra "ml_variation_id is not null" — sem ela a
 * tela mostraria 2.234 variações nunca publicadas (default 'pendente' da coluna).
 */
export async function fetchCatalogoEmRisco(): Promise<FamiliaRiscoRow[]> {
  const { data, error } = await supabase
    .from('familias')
    .select('id, ml_item_id, titulo_ml, nome_pai, variacoes!inner(catalog_status, ml_variation_id)')
    .not('ml_item_id', 'is', null)
    .not('variacoes.ml_variation_id', 'is', null)
    .in('variacoes.catalog_status', [...STATUS_RISCO]);
  if (error) throw error;
  return (data ?? []) as FamiliaRiscoRow[];
}

async function carregarItensUpRetentaveisPorCodigo(
  codigosPai: string[],
): Promise<Map<string, Array<{ catalog_status: string | null; catalog_listing_id: string | null; item_externo_id: string | null }>>> {
  const out = new Map<string, Array<{ catalog_status: string | null; catalog_listing_id: string | null; item_externo_id: string | null }>>();
  if (codigosPai.length === 0) return out;

  const { data: raizes, error: errRaizes } = await supabase
    .from('anuncios_externos')
    .select('id, codigo_pai')
    .in('codigo_pai', codigosPai)
    .eq('canal', 'mercado_livre')
    .eq('particao', 0);
  if (errRaizes) throw errRaizes;

  const raizPorCodigo = new Map<string, string[]>();
  for (const r of raizes ?? []) {
    const arr = raizPorCodigo.get(r.codigo_pai) ?? [];
    arr.push(r.id);
    raizPorCodigo.set(r.codigo_pai, arr);
  }
  const rootIds = (raizes ?? []).map((r) => r.id);
  if (rootIds.length === 0) return out;

  const { data: itens, error: errItens } = await supabase
    .from('anuncios_externos_itens')
    .select('anuncio_externo_id, item_externo_id, catalog_listing_id, catalog_status')
    .in('anuncio_externo_id', rootIds)
    .eq('retirado', false);
  if (errItens) throw errItens;

  const raizParaCodigo = new Map((raizes ?? []).map((r) => [r.id, r.codigo_pai]));
  for (const item of itens ?? []) {
    const codigo = raizParaCodigo.get(item.anuncio_externo_id);
    if (!codigo || !itemExternoCatalogoRetentavel(item)) continue;
    const arr = out.get(codigo) ?? [];
    arr.push({
      catalog_status: item.catalog_status ?? null,
      catalog_listing_id: item.catalog_listing_id ?? null,
      item_externo_id: item.item_externo_id ?? null,
    });
    out.set(codigo, arr);
  }
  return out;
}

/** ADR-0196 emenda 2026-11-15: selo de atacado por produto. Todos os lotes (inclusive sem MLB), como o servidor;
 *  null não muda a configuração, então só as linhas com atacado. RLS limita à org. */
async function fetchSelosAtacado(): Promise<Map<string, SeloAtacado>> {
  const [lotes, cores] = await Promise.all([
    buscarTodasPaginas<{ codigo_pai: string; atacado: unknown }>((de, ate) => supabase.from('familias')
      .select('codigo_pai, atacado').not('atacado', 'is', null).order('id').range(de, ate) as never),
    buscarTodasPaginas<{ familias: { codigo_pai: string } }>((de, ate) => supabase.from('variacoes')
      .select('familias!inner(codigo_pai)').not('atacado', 'is', null).order('id').range(de, ate) as never),
  ]);
  return selosAtacado(lotes, cores.map((c) => c.familias.codigo_pai));
}

type FamiliaFoto = Pick<FamiliaRow, 'codigo_pai' | 'criado_em' | 'capa_storage_path' | 'capa_ml_picture_id' | 'variacao_principal_codigo'>
  & { variacoes?: { codigo: string; imagem_path?: string | null; ml_picture_id?: string | null }[] | null };
type FotoPublicado = { capaPath: string | null; capaMlPictureId: string | null };

/** Foto da família na mesma ordem do Estoque (RPC de saldo, CTE `capa`): capa → variação principal →
 *  1ª variação com foto (por código); idem para o picture id do ML, usado quando não há foto no storage. */
function fotoDaFamilia(f: FamiliaFoto): FotoPublicado {
  const vs = [...(f.variacoes ?? [])].sort((a, b) => (a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0));
  const principal = vs.find((v) => v.codigo === f.variacao_principal_codigo);
  const pega = (k: 'imagem_path' | 'ml_picture_id') => principal?.[k] ?? vs.find((v) => v[k])?.[k] ?? null;
  return { capaPath: f.capa_storage_path ?? pega('imagem_path'), capaMlPictureId: f.capa_ml_picture_id ?? pega('ml_picture_id') };
}

/**
 * Miniatura do Publicados: foto da família MAIS RECENTE (criado_em) de cada codigo_pai que tenha foto —
 * o dedupe guarda a mais antiga, cuja capa fica velha após UPDATE. A comparação de string desempata os
 * microssegundos que o Date.parse perde ('…00.123+' < '…00.1231', pois '+' < dígito).
 */
function fotoMaisRecentePorPai(rows: FamiliaFoto[]): Map<string, FotoPublicado> {
  const melhor = new Map<string, FotoPublicado & { t: number; s: string }>();
  for (const r of rows) {
    const foto = fotoDaFamilia(r);
    if (!foto.capaPath && !foto.capaMlPictureId) continue;
    const t = Date.parse(r.criado_em), atual = melhor.get(r.codigo_pai);
    if (!atual || t > atual.t || (t === atual.t && r.criado_em > atual.s)) melhor.set(r.codigo_pai, { ...foto, t, s: r.criado_em });
  }
  return new Map([...melhor].map(([pai, { capaPath, capaMlPictureId }]) => [pai, { capaPath, capaMlPictureId }]));
}
const SEM_FOTO: FotoPublicado = { capaPath: null, capaMlPictureId: null };

export async function fetchPublicados(): Promise<PublicadoItem[]> {
  const { data, error } = await supabase
    .from('familias')
    .select('id, codigo_pai, variacao_principal_codigo, titulo_ml, nome_pai, fornecedor, tipo_aviamento, categoria_nome, descricao_ml, ml_item_id, ml_permalink, publicado_em, can_invoice, can_invoice_causa, kit_base_codigo_pai, kit_multiplicador, criado_em, capa_storage_path, capa_ml_picture_id, variacoes(codigo, imagem_path, ml_picture_id, gtin, preco_publicacao, excluida_da_publicacao, catalog_status, catalog_listing_id, ml_variation_id, estoque)')
    .not('ml_item_id', 'is', null)
    .order('publicado_em', { ascending: false });
  if (error) throw error;

  const rows = (data ?? []) as Array<FamiliaRow & { variacoes: (VariacaoPub & { estoque?: number | null })[] }>;
  const codigosPai = [...new Set(rows.map((r) => r.codigo_pai))];
  const itensUpPorCodigo = await carregarItensUpRetentaveisPorCodigo(codigosPai);
  // ADR-0161: quais produtos estão migrando para preço por variação. Durante a migração o ML recusa
  // qualquer alteração no anúncio, então a tela desabilita migrar/pausar/reativar/remover — as edge
  // functions também recusam (J13), mas deixar o botão clicável só entregaria um erro evitável.
  const [anunciosPorPai, itensUp, selos] = await Promise.all([fetchAnunciosPorCodigoPai(codigosPai), fetchItensAtivosUP(codigosPai, { propagarErro: true }), fetchSelosAtacado()]);
  const paisMigrando = new Set(
    [...anunciosPorPai.entries()]
      .filter(([, lista]) => lista.some(
        (a) => a.migracao_pxv_status === 'solicitada' || a.migracao_pxv_status === 'em_andamento',
      ))
      .map(([codigoPai]) => codigoPai),
  );

  // Estoque por SKU da família mais recente (rows vem por publicado_em desc): o dedupe abaixo mantém
  // a família mais antiga, cujo saldo fica defasado após UPDATE (achado da revisão Codex).
  const estoqueVigente = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const porSku = estoqueVigente.get(r.codigo_pai) ?? new Map<string, number>();
    for (const v of r.variacoes ?? []) if (!porSku.has(v.codigo)) porSku.set(v.codigo, v.estoque ?? 0);
    estoqueVigente.set(r.codigo_pai, porSku);
  }

  const fotoPorPai = fotoMaisRecentePorPai(rows);

  // 1 linha por anúncio (ml_item_id) — várias famílias compartilham o mesmo após ciclos de UPDATE.
  const principais = dedupePublicados(
    rows.map((r) => ({
      ...publicadoFromRow(r, itensUpPorCodigo.get(r.codigo_pai)),
      mlPermalink: linkPaginaUP(itensUp.get(r.codigo_pai), estoqueVigente.get(r.codigo_pai) ?? new Map())
        ?? r.ml_permalink ?? null,
      migracaoEmAndamento: paisMigrando.has(r.codigo_pai),
      produtoDividido: (anunciosPorPai.get(r.codigo_pai) ?? []).length > 1,
      userProducts: (itensUp.get(r.codigo_pai)?.length ?? 0) > 0,
      mlItemIdsUP: itensUp.get(r.codigo_pai)?.map((i) => i.itemId),
      atacado: selos.get(r.codigo_pai),
    })),
  );

  // Split (ADR-0048): anúncios de partições >0 vivem só em anuncios_externos (familias.ml_item_id
  // guarda só a partição 0). Adiciona-os como itens próprios, herdando os metadados do produto
  // (fornecedor/tipo/categoria/preço/gtin) da família representativa do mesmo codigo_pai. Status e
  // vendas são juntados por mlItemId no hook, então cada anúncio carrega os seus.
  const { data: anuncios } = await supabase
    .from('anuncios_externos')
    .select('codigo_pai, item_externo_id, permalink, titulo, publicado_em, variacoes_externas')
    .eq('canal', 'mercado_livre')
    .not('item_externo_id', 'is', null);

  // Fonte de verdade da qtd. de variações publicadas por anúncio: `variacoes_externas`
  // (mantido por dual-write dos workers). A família representativa é só a do 1º ciclo de
  // publicação — se o produto ganhou variações em ciclos de UPDATE depois, a contagem pelas
  // suas `variacoes` própria subconta o anúncio.
  const qtdPorAnuncio = new Map(
    (anuncios ?? [])
      .filter((a): a is typeof a & { item_externo_id: string } => !!a.item_externo_id)
      .map((a) => [a.item_externo_id, Object.keys((a.variacoes_externas as Record<string, unknown>) ?? {}).length]),
  );
  const comContagem = principais.map((p) => ({
    ...p, qtdVariacoes: qtdPorAnuncio.get(p.mlItemId) ?? 0, ...(fotoPorPai.get(p.codigoPai) ?? SEM_FOTO),
  }));

  const jaListados = new Set(principais.map((p) => p.mlItemId));
  const repPorCodigo = new Map(comContagem.map((p) => [p.codigoPai, p]));
  const extras: PublicadoItem[] = [];
  for (const a of anuncios ?? []) {
    if (!a.item_externo_id || jaListados.has(a.item_externo_id)) continue;
    const rep = repPorCodigo.get(a.codigo_pai);
    if (!rep) continue; // sem família representativa carregada — ignora
    jaListados.add(a.item_externo_id); // mlItemId é a key da linha: nunca repetir
    extras.push({
      ...rep,
      titulo: a.titulo ?? rep.titulo,
      mlItemId: a.item_externo_id,
      mlPermalink: a.permalink ?? null,
      // Partição de split é Legacy (vai por MLB); herdar `userProducts` do produto mandaria a família no
      // reajuste e o servidor expandiria SKUs UP não selecionados.
      userProducts: false,
      mlItemIdsUP: undefined, // idem: os SKUs UP são da partição 0, não desta linha
      particaoSplit: true,

      publicadoEm: a.publicado_em ?? rep.publicadoEm,
      qtdVariacoes: qtdPorAnuncio.get(a.item_externo_id) ?? 0,
      catalogRetentavel: catalogStatusRetentavelEmEspelho(
        (a.variacoes_externas as Record<string, {
          catalog_status?: string | null;
          catalog_listing_id?: string | null;
          variation_id?: string | null;
        }> | null) ?? null,
      ),
    });
  }

  // ADR-0154 D-2: Kit Virtual — 3ª fonte, tabela própria (não é `familias` nem
  // `anuncios_externos`). Adicionado DEPOIS de repPorCodigo/comContagem/extras acima estarem
  // fechados: um kit não tem codigo_pai/familiaId real, e `codigoPai` aqui é só sentinela —
  // nunca pode alcançar `repPorCodigo` (chave de agrupamento dos produtos) nem o loop de split.
  // A tela reconhece a linha por `ehKitVirtual`, nunca por codigoPai/familiaId.
  const { data: kitsVirtuais } = await supabase
    .from('kits_virtuais')
    .select('id, titulo, ml_item_id, ml_permalink, publicado_em, foto_storage_path, foto_ml_picture_id, kits_virtuais_componentes(codigo_pai, codigo, quantidade, ordem, user_product_id, item_externo_id)')
    .eq('status', 'publicado')
    .not('ml_item_id', 'is', null);
  // A8: semáforo fiscal do kit = pior caso dos componentes (produtos já deduplicados em repPorCodigo).
  const kits: PublicadoItem[] = (kitsVirtuais ?? []).map((k) => ({
    ...fiscalDoKitVirtual(
      ((k as { kits_virtuais_componentes?: Array<{ codigo_pai: string | null }> }).kits_virtuais_componentes ?? [])
        .map((c) => c.codigo_pai),
      repPorCodigo,
    ),
    familiaId: '',
    codigoPai: `kit-virtual:${k.id}`,
    gtin: null,
    titulo: k.titulo,
    fornecedor: null,
    tipo: null,
    categoria: null,
    precoPublicacao: 0,
    // Kit virtual é um bundle: um item do ML, um preço — nunca uma faixa (ADR-0160).
    precoPublicacaoMax: 0,
    descricao: null,
    mlItemId: k.ml_item_id as string,
    mlPermalink: k.ml_permalink ?? null,
    publicadoEm: k.publicado_em ?? null,
    ehKitVirtual: true,
    kitVirtualId: k.id,
    capaPath: k.foto_storage_path ?? null,
    capaMlPictureId: k.foto_ml_picture_id ?? null,
    kitVirtualComponentes: (
      (k as { kits_virtuais_componentes?: Array<{ codigo_pai: string | null }> }).kits_virtuais_componentes ?? []
    ).map((c) => c.codigo_pai).filter((c): c is string => !!c),
    kitVirtualItens: [...(k.kits_virtuais_componentes ?? [])]
      .sort((a, b) => a.ordem - b.ordem)
      .map((c) => ({
        codigoPai: c.codigo_pai, codigo: c.codigo, quantidade: c.quantidade,
        userProductId: c.user_product_id, itemExternoId: c.item_externo_id,
      })),
  }));

  const incompletas = await fetchPublicacoesIncompletas(new Set(rows.map((r) => r.codigo_pai)));

  // Incompleta também tem produto: sem o selo, o filtro "Sem atacado" a contaria errado.
  return [...comContagem, ...extras, ...kits, ...incompletas.map((i) => ({ ...i, atacado: selos.get(i.codigoPai) }))];
}

/**
 * Produtos cujo anúncio EXISTE no ML mas cuja publicação não concluiu — o estado que deixou o kit do
 * Ninho invisível no app enquanto vendia lá fora (incidente 2026-09-10, adendo do ADR-0088). Sem esta
 * consulta eles não aparecem em lugar nenhum: `fetchPublicados` exige `ml_item_id`, que em User
 * Products só é gravado quando a saga chega a `ativo`.
 *
 * `codigosPublicados` é o guard contra falso-alarme (revisão do Fable): um `codigo_pai` que TEM
 * família publicada está num ciclo de UPDATE normal — a linha sem `ml_item_id` ali é rotina, não
 * incidente. Só entra aqui quem não tem nenhuma família publicada.
 */
async function fetchPublicacoesIncompletas(codigosPublicados: Set<string>): Promise<PublicadoItem[]> {
  const { data: raizes, error } = await supabase
    .from('anuncios_externos')
    .select('codigo_pai, permalink, titulo, publicado_em, anuncios_externos_itens(sku, item_externo_id, permalink)')
    .eq('canal', 'mercado_livre');
  if (error) throw error;

  // SÓ filhos User Products (achado da revisão do Fable): `remover-publicado` aceita família sem
  // `ml_item_id` exatamente quando existe filho com `item_externo_id`. Uma linha montada a partir de
  // raiz Legacy sem filhos ganharia um "Remover" que o backend recusa com 400 — prometer ação que
  // não funciona é pior que não mostrar a linha.
  //
  // O id é o do filho de MENOR sku, determinístico de propósito: `mlItemId` é a key da linha, e
  // "o primeiro que vier" faria a linha trocar de identidade entre carregamentos.
  const remotoPorCodigo = new Map<string, { id: string; permalink: string | null; titulo: string | null; publicadoEm: string | null }>();
  for (const r of (raizes ?? []) as Array<{
    codigo_pai: string; permalink: string | null;
    titulo: string | null; publicado_em: string | null;
    anuncios_externos_itens?: Array<{ sku: string; item_externo_id: string | null; permalink: string | null }>;
  }>) {
    if (codigosPublicados.has(r.codigo_pai) || remotoPorCodigo.has(r.codigo_pai)) continue;
    const filhos = (r.anuncios_externos_itens ?? [])
      .filter((f): f is { sku: string; item_externo_id: string; permalink: string | null } => !!f.item_externo_id)
      .sort((a, b) => a.sku.localeCompare(b.sku));
    if (filhos.length === 0) continue;
    remotoPorCodigo.set(r.codigo_pai, {
      id: filhos[0].item_externo_id, permalink: filhos[0].permalink ?? r.permalink,
      titulo: r.titulo, publicadoEm: r.publicado_em,
    });
  }
  if (remotoPorCodigo.size === 0) return [];

  const { data: familias, error: famErr } = await supabase
    .from('familias')
    .select('id, codigo_pai, variacao_principal_codigo, titulo_ml, nome_pai, fornecedor, tipo_aviamento, categoria_nome, descricao_ml, ml_item_id, ml_permalink, publicado_em, can_invoice, kit_base_codigo_pai, kit_multiplicador, criado_em, capa_storage_path, capa_ml_picture_id, variacoes(codigo, imagem_path, ml_picture_id, gtin, preco_publicacao, excluida_da_publicacao, catalog_status, catalog_listing_id, ml_variation_id)')
    .in('codigo_pai', [...remotoPorCodigo.keys()])
    .is('ml_item_id', null)
    // Publicação EM VOO não é incidente (achado da revisão do Fable): na saga UP os filhos ganham
    // `item_externo_id` antes de `familias.ml_item_id`, e essa janela dura minutos. Sem este filtro
    // todo produto sendo publicado agora apareceria em vermelho como pendência.
    .neq('status', 'publicando');
  if (famErr) throw famErr;

  const porCodigo = new Map<string, FamiliaRow & { variacoes: VariacaoPub[] }>();
  for (const f of (familias ?? []) as Array<FamiliaRow & { variacoes: VariacaoPub[] }>) {
    if (!porCodigo.has(f.codigo_pai)) porCodigo.set(f.codigo_pai, f);
  }

  const fotoPorPai = fotoMaisRecentePorPai(familias ?? []);
  return [...porCodigo.entries()].map(([codigoPai, familia]) => {
    const remoto = remotoPorCodigo.get(codigoPai)!;
    return {
      ...publicadoFromRow(familia, undefined),
      mlItemId: remoto.id,
      mlPermalink: remoto.permalink,
      titulo: familia.titulo_ml ?? familia.nome_pai ?? remoto.titulo ?? codigoPai,
      publicadoEm: remoto.publicadoEm,
      publicacaoIncompleta: true,
      ...(fotoPorPai.get(codigoPai) ?? SEM_FOTO),
    };
  });
}

export interface StatusPublicadoItem {
  ml_item_id: string;
  /** Canal do anúncio (E6/ADR-0061). Default 'mercado_livre' na leitura para compat com
   *  respostas antigas (o backend sempre envia hoje; guarda defensiva no consumo). */
  canal?: string;
  status: StatusPublicado;
  motivo: string | null;
  estoque: number | null;
  preco: number | null;
  /** Preço "de" quando o anúncio está em promoção — aí `preco` é o promocional (/sale_price). */
  precoOriginal?: number;
  listingType?: 'classico' | 'premium' | null;
  /** Tag `catalog_forewarning` do ML — "prestes a ser pausado" por catálogo (Fase 3, 2026-08-13). */
  catalogForewarning?: boolean;
}

export interface ResultadoStatusPublicados {
  itens: StatusPublicadoItem[];
  semCredencialML?: boolean;
}

export async function fetchStatusPublicados(): Promise<ResultadoStatusPublicados> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sem sessão');
  const resp = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/status-publicados`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({}),
    }
  );
  const json = await resp.json().catch(() => ({ itens: [] }));
  if (!resp.ok) throw new Error(json?.erro ?? `Falha (${resp.status})`);
  return json as ResultadoStatusPublicados;
}

/** Conexões de canal da org (E7 marketplace_connections, RLS já escopa por org). */
export interface Conexao {
  canal: string;
  contaLabel: string | null;
}

export async function fetchConexoes(): Promise<Conexao[]> {
  const { data, error } = await supabase
    .from('marketplace_connections')
    .select('canal, conta_label');
  if (error) throw error;
  return (data ?? []).map((r) => ({ canal: r.canal, contaLabel: r.conta_label }));
}

export interface DivergenciaEstoque {
  codigo: string;
  itemId: string;
  saldoLocal: number;
  saldoMl: number;
  conferidaEm: string;
}

/** ADR-0234: diferenças de estoque já avisadas e abertas, por `codigo_pai`. */
export async function fetchDivergenciasEstoque(): Promise<Map<string, DivergenciaEstoque[]>> {
  // `{ get: true }`: RPC por POST ignora o Range (ver `fetchSkusEstoqueOrg`).
  const linhas = await buscarTodasPaginas((de, ate) => supabase
    .rpc('estoque_divergencias_abertas', undefined, { get: true })
    .order('item_externo_id').order('codigo').range(de, ate));
  const mapa = new Map<string, DivergenciaEstoque[]>();
  for (const l of linhas) {
    const lista = mapa.get(l.codigo_pai) ?? [];
    lista.push({
      codigo: l.codigo, itemId: l.item_externo_id,
      saldoLocal: l.saldo_local, saldoMl: l.saldo_ml, conferidaEm: l.conferida_em,
    });
    mapa.set(l.codigo_pai, lista);
  }
  return mapa;
}
