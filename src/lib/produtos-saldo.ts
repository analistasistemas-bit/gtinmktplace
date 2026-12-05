// E6b (ADR-0094): saldo por produto para a tela Estoque, e as chamadas das edges do módulo.
import { supabase } from '@/lib/supabase';
import { buscarTodasPaginas, buscarTodasPaginasParalelo } from '@/lib/paginacao-supabase';
import type { ResumoEstoque } from '@/lib/produtos-saldo-resumo';
import { buildStoragePath, uploadFile } from '@/lib/storage';
import { erroDaEdge, corpoDoErroDaEdge } from '@/lib/edge-erro';
import { compararCor } from '@/lib/cor';
import { ordenarVariacoesGrade } from '@/lib/rotulo-variacao';
import type { ProdutoEntrada } from '@/lib/produto-entrada';
import type { SugestaoDistribuicao } from '@/lib/notas-compra';

export interface LinhaVariacaoCrua {
  codigo: string; nome: string | null; cor: string | null; gtin: string | null;
  estoque: number; custo: number | null; preco: number;
  peso_gramas: number | null; altura_cm: number | null; largura_cm: number | null; comprimento_cm: number | null;
  imagem_path: string | null; ml_picture_id: string | null;
  familias: {
    codigo_pai: string; nome_pai: string; descricao_pai: string | null; criado_em: string;
    capa_storage_path: string | null; capa_ml_picture_id: string | null;
    variacao_principal_codigo: string | null; fornecedor: string | null;
    unidade: string | null; origem: string; ml_item_id: string | null;
  } | null;
}

/**
 * Miniatura pública de uma foto do Mercado Livre. Quase nenhum produto de planilha tem capa no
 * Storage (1 de 147 na org da AVIL em 2026-08-11) — a foto real vive no anúncio, e o que temos
 * aqui é o `ml_picture_id`. `-V` é a variante reduzida (~30 KB); `-O` é a original e pesa o
 * dobro sem ganho nenhum num thumb de 40px.
 */
export function urlFotoMl(pictureId: string | null | undefined, variante: 'V' | 'O' = 'V'): string | null {
  return pictureId ? `https://http2.mlstatic.com/D_${pictureId}-${variante}.jpg` : null;
}

/** Miniatura do ML (`…-I.jpg`, ~90px) → variante original (`…-O.jpg`) para a foto ampliada.
 *  URL fora do padrão volta como veio. */
export function urlMlGrande(url: string | null | undefined): string | null {
  return url ? url.replace(/-[A-Z]\.(jpe?g|png|webp)$/i, '-O.$1') : null;
}

/** Kit vinculado ativo sob este produto-base (ADR-0151 D-13). Saldo virtual calculado ao
 *  vivo pela RPC — nunca espelhado numa coluna (ADR-0129). */
export interface KitVinculado {
  codigoPai: string;
  multiplicador: number;
  disponivel: number;
}

export interface VariacaoComSaldo {
  codigo: string; nome: string | null; cor: string | null; gtin: string | null;
  estoque: number; custo: number | null; preco: number;
  pesoGramas: number | null; alturaCm: number | null; larguraCm: number | null; comprimentoCm: number | null;
  imagemPath: string | null;
  /** Foto no ML. Usada quando a variação não tem imagem no Storage — ver `urlFotoMl`. */
  mlPictureId: string | null;
  /** Anúncio do canal que vende ESTE SKU (User Products → partição do split → família).
   *  É a chave para casar a linha com o preço vivo de `status-publicados`. null = sem anúncio. */
  mlItemId: string | null;
  /** Kits vinculados a este produto-base. Vazio quando não há kit ativo. */
  kits: KitVinculado[];
  /** ADR-0166: null = variação sem eixo de tamanho. */
  tamanho: string | null;
}

/** Linha slim da lista Estoque — sem array de variações (carregadas sob demanda ao expandir). */
export interface ProdutoEstoqueResumo {
  codigoPai: string;
  nomePai: string;
  descricaoPai: string | null;
  saldoTotal: number;
  qtdSkus: number;
  capaStoragePath: string | null;
  capaMlPictureId: string | null;
  fornecedor: string | null;
  unidade: string | null;
  origem: string;
  mlItemId: string | null;
  criadoEm: string;
  /** GTINs agregados das variações canônicas — filtro client-side de busca. */
  gtins: string[];
  /** Códigos SKU das variações canônicas — filtro client-side de busca. */
  codigos: string[];
  /** Cores das variações canônicas — filtro client-side de busca. */
  cores: string[];
  /** Nomes das variações canônicas — filtro client-side de busca. */
  nomes: string[];
  /** Preenchido quando qtdSkus === 1 — pré-seleção no DialogEntrada. */
  skuUnico: string | null;
  /** ADR-0166: alguma variação da família canônica tem tamanho. */
  temTamanho: boolean;
  /** ADR-0135 D-9 — id real da família canônica, para a edição fiscal (T13). Opcional: os
   *  fixtures de teste de telas que não mexem com fiscal não precisam preenchê-lo. */
  familiaId?: string;
  ncm?: string | null;
  cest?: string | null;
  origemNfe?: number | null;
  fci?: string | null;
  tributacaoIcms?: string | null;
  tributacaoIcmsRegime?: string | null;
  /** Prontidão de emissão do ML (D-10) — `null` = ainda não verificado. */
  canInvoice?: boolean | null;
  /** ADR-0187: null = sem NCM; false = preenchido mas inexistente/vencido; true = vigente (SQL decide). */
  ncmVigente?: boolean | null;
}

export interface ProdutoComSaldo {
  codigoPai: string;
  nomePai: string;
  descricaoPai: string | null;
  variacoes: VariacaoComSaldo[];
  saldoTotal: number;
  capaStoragePath: string | null;
  /** Capa da família no ML. Fallback quando não há capa no Storage — ver `urlFotoMl`. */
  capaMlPictureId: string | null;
  fornecedor: string | null;
  unidade: string | null;
  origem: string;
  /** Fonte CANÔNICA de "publicado no ML". `anuncios_externos` é espelho best-effort e pode
   *  estar furado (espelhar.ts:117 só loga a falha) — ver §3.4 da spec. */
  mlItemId: string | null;
  criadoEm: string;
}

export interface ResumoEstoqueRpc {
  kpis: ResumoEstoque;
  produtos: ProdutoEstoqueResumo[];
}

export interface SkuEstoqueOrg {
  codigo: string;
  codigoPai: string;
  nome: string;
  cor: string | null;
  estoque: number;
  /** ADR-0166: null = SKU sem eixo de tamanho. */
  tamanho: string | null;
}

interface LinhaVariacaoRpc {
  codigo: string;
  nome: string | null;
  cor: string | null;
  gtin: string | null;
  estoque: number;
  custo: number | null;
  preco: number;
  peso_gramas: number | null;
  altura_cm: number | null;
  largura_cm: number | null;
  comprimento_cm: number | null;
  imagem_path: string | null;
  ml_picture_id: string | null;
  ml_item_id: string | null;
  kits: Array<{ codigo_pai: string; multiplicador: number; disponivel: number }> | null;
  tamanho?: string | null;
}

interface ProdutoResumoRpc {
  codigo_pai: string;
  nome_pai: string;
  descricao_pai: string | null;
  saldo_total: number;
  qtd_skus: number;
  capa_storage_path: string | null;
  capa_ml_picture_id: string | null;
  fornecedor: string | null;
  unidade: string | null;
  origem: string;
  ml_item_id: string | null;
  criado_em: string;
  gtins: string[];
  codigos: string[];
  cores: string[];
  nomes: string[];
  sku_unico: string | null;
  tem_tamanho?: boolean;
  familia_id: string;
  ncm: string | null;
  cest: string | null;
  origem_nfe: number | null;
  fci: string | null;
  tributacao_icms: string | null;
  tributacao_icms_regime: string | null;
  can_invoice: boolean | null;
  ncm_vigente?: boolean | null;
}

interface KpisRpc {
  produtos: number;
  skus: number;
  unidades: number;
  skus_sem_estoque: number;
  valor_em_estoque: number;
  skus_sem_custo: number;
}

interface ResumoRpcRaw {
  kpis: KpisRpc;
  produtos: ProdutoResumoRpc[];
}

/**
 * Item do ML que o botão "Ver anúncio" abre. Kit com variação (UP) tem um item por combinação e
 * o `ml_item_id` do produto é o primeiro criado — que pode estar pausado por falta de estoque.
 * Prefere o padrão se ainda tem saldo; senão o primeiro item com saldo; sem variações lidas, o padrão.
 */
export function itemParaVerAnuncio(
  padrao: string | null,
  variacoes: ReadonlyArray<{ estoque: number; mlItemId: string | null }> | undefined,
): string | null {
  const comSaldo = (variacoes ?? []).filter((v) => v.mlItemId && v.estoque > 0).map((v) => v.mlItemId);
  if (comSaldo.length === 0 || (padrao && comSaldo.includes(padrao))) return padrao;
  return comSaldo[0];
}

function mapVariacaoRpc(l: LinhaVariacaoRpc): VariacaoComSaldo {
  return {
    codigo: l.codigo, nome: l.nome, cor: l.cor, gtin: l.gtin, estoque: l.estoque,
    custo: l.custo, preco: l.preco,
    pesoGramas: l.peso_gramas, alturaCm: l.altura_cm, larguraCm: l.largura_cm,
    comprimentoCm: l.comprimento_cm, imagemPath: l.imagem_path, mlPictureId: l.ml_picture_id,
    mlItemId: l.ml_item_id ?? null,
    kits: (l.kits ?? []).map((k) => ({
      codigoPai: k.codigo_pai, multiplicador: k.multiplicador, disponivel: k.disponivel,
    })),
    tamanho: l.tamanho ?? null,
  };
}

/** Converte resposta bruta do RPC em tipos da UI. Exportado para testes. */
export function mapResumoEstoqueRpc(raw: ResumoRpcRaw): ResumoEstoqueRpc {
  const k = raw.kpis;
  return {
    kpis: {
      produtos: k.produtos,
      skus: k.skus,
      unidades: Number(k.unidades),
      skusSemEstoque: k.skus_sem_estoque,
      valorEmEstoque: Number(k.valor_em_estoque),
      skusSemCusto: k.skus_sem_custo,
    },
    produtos: (raw.produtos ?? []).map((p) => ({
      codigoPai: p.codigo_pai,
      nomePai: p.nome_pai,
      descricaoPai: p.descricao_pai,
      saldoTotal: Number(p.saldo_total),
      qtdSkus: p.qtd_skus,
      capaStoragePath: p.capa_storage_path,
      capaMlPictureId: p.capa_ml_picture_id,
      fornecedor: p.fornecedor,
      unidade: p.unidade,
      origem: p.origem,
      mlItemId: p.ml_item_id,
      criadoEm: p.criado_em,
      gtins: p.gtins ?? [],
      codigos: p.codigos ?? [],
      cores: p.cores ?? [],
      nomes: p.nomes ?? [],
      skuUnico: p.sku_unico,
      temTamanho: !!p.tem_tamanho,
      familiaId: p.familia_id,
      ncm: p.ncm,
      cest: p.cest,
      origemNfe: p.origem_nfe,
      fci: p.fci,
      tributacaoIcms: p.tributacao_icms,
      tributacaoIcmsRegime: p.tributacao_icms_regime,
      canInvoice: p.can_invoice,
      ncmVigente: p.ncm_vigente ?? null,
    })),
  };
}

export function mergeProdutoComVariacoes(
  resumo: ProdutoEstoqueResumo,
  variacoes: VariacaoComSaldo[],
): ProdutoComSaldo {
  return {
    codigoPai: resumo.codigoPai,
    nomePai: resumo.nomePai,
    descricaoPai: resumo.descricaoPai,
    variacoes,
    saldoTotal: resumo.saldoTotal,
    capaStoragePath: resumo.capaStoragePath,
    capaMlPictureId: resumo.capaMlPictureId,
    fornecedor: resumo.fornecedor,
    unidade: resumo.unidade,
    origem: resumo.origem,
    mlItemId: resumo.mlItemId,
    criadoEm: resumo.criadoEm,
  };
}

export function agruparProdutosComSaldo(linhas: LinhaVariacaoCrua[]): ProdutoComSaldo[] {
  // Só a família MAIS RECENTE de cada codigo_pai é canônica (âncora ADR-0025, a mesma que
  // baixar_estoque e o worker de push usam). Org de planilha tem N lotes do mesmo produto;
  // sem este corte a tela duplicaria variação e somaria saldo histórico.
  const maisRecentePorPai = new Map<string, string>();
  for (const l of linhas) {
    const f = l.familias;
    if (!f?.codigo_pai) continue;
    const atual = maisRecentePorPai.get(f.codigo_pai);
    if (atual === undefined || f.criado_em > atual) {
      maisRecentePorPai.set(f.codigo_pai, f.criado_em);
    }
  }

  const porPai = new Map<string, ProdutoComSaldo>();
  const principalPorPai = new Map<string, string>();
  for (const l of linhas) {
    const f = l.familias;
    if (!f?.codigo_pai) continue;
    const pai = f.codigo_pai;
    if (f.criado_em !== maisRecentePorPai.get(pai)) continue;
    if (!porPai.has(pai)) {
      porPai.set(pai, {
        codigoPai: pai, nomePai: f.nome_pai, descricaoPai: f.descricao_pai,
        variacoes: [], saldoTotal: 0,
        capaStoragePath: f.capa_storage_path, capaMlPictureId: f.capa_ml_picture_id,
        fornecedor: f.fornecedor,
        unidade: f.unidade, origem: f.origem, mlItemId: f.ml_item_id,
        criadoEm: f.criado_em,
      });
    }
    const p = porPai.get(pai)!;
    p.variacoes.push({
      codigo: l.codigo, nome: l.nome, cor: l.cor, gtin: l.gtin, estoque: l.estoque, custo: l.custo, preco: l.preco,
      pesoGramas: l.peso_gramas, alturaCm: l.altura_cm, larguraCm: l.largura_cm, comprimentoCm: l.comprimento_cm,
      // null de propósito: este caminho legado só enxerga `familias.ml_item_id`, que é o ÚLTIMO
      // degrau da precedência da RPC. Herdá-lo aqui faria toda cor de um produto User Products
      // mostrar o preço do mesmo anúncio — o bug que a RPC evita. Sem ponteiro, a linha cai no
      // preço local, que é sempre verdadeiro sobre si mesmo.
      imagemPath: l.imagem_path, mlPictureId: l.ml_picture_id, mlItemId: null,
      // ponytail: caminho legado (@deprecated), sem a RPC nova — nunca calcula kit nem tamanho.
      kits: [], tamanho: null,
    });
    p.saldoTotal += l.estoque;
    if (f.variacao_principal_codigo) principalPorPai.set(pai, f.variacao_principal_codigo);
  }

  // Capa herdada da variação. Produto de planilha nasce sem capa própria (1 de 147 tinha, na
  // AVIL em 2026-08-11), então o pai adota a foto da variação PRINCIPAL e, na falta dela, a da
  // primeira variação que tiver foto. Resolvido DEPOIS do loop porque a variação principal pode
  // aparecer em qualquer posição. Capa própria da família sempre vence.
  for (const p of porPai.values()) {
    const principal = p.variacoes.find((v) => v.codigo === principalPorPai.get(p.codigoPai));
    p.capaStoragePath ??= principal?.imagemPath
      ?? p.variacoes.find((v) => v.imagemPath)?.imagemPath ?? null;
    p.capaMlPictureId ??= principal?.mlPictureId
      ?? p.variacoes.find((v) => v.mlPictureId)?.mlPictureId ?? null;
  }
  return [...porPai.values()].sort((a, b) => a.nomePai.localeCompare(b.nomePai, 'pt-BR'));
}

/** KPIs + lista slim via RPC server-side (família canônica por codigo_pai). */
export async function fetchProdutosEstoqueResumo(): Promise<ResumoEstoqueRpc> {
  const { data, error } = await supabase.rpc('produtos_estoque_resumo');
  if (error) throw new Error(error.message);
  return mapResumoEstoqueRpc(data as unknown as ResumoRpcRaw);
}

/**
 * Variações de um produto — só da família canônica. Carregadas ao expandir o card.
 *
 * Ordem ALFABÉTICA POR COR, não a da RPC (`order by v.codigo`): quem lê a lista lê o nome
 * da cor, e card, ajuste e entrada de mercadoria mostram a MESMA lista — ordens diferentes
 * entre elas é convite a digitar quantidade na cor errada. Ordenar aqui, e não em cada
 * componente, é o que mantém as três iguais. Empate de cor cai na ordem da RPC (código),
 * porque `sort` é estável.
 */
export async function fetchVariacoesProduto(codigoPai: string): Promise<VariacaoComSaldo[]> {
  const { data, error } = await supabase.rpc('variacoes_estoque_produto', { p_codigo_pai: codigoPai });
  if (error) throw new Error(error.message);
  return ordenarVariacoesGrade(((data ?? []) as unknown as LinhaVariacaoRpc[]).map(mapVariacaoRpc).sort(compararCor));
}

/**
 * SKUs flat da org — picker do DialogEntrada (carrega ao abrir o diálogo).
 *
 * PAGINAÇÃO OBRIGATÓRIA: `max_rows` do PostgREST deste projeto é **1000** (confirmado na
 * Management API), e o filtro do picker é client-side — o que não foi baixado não existe. Com
 * 8.491 SKUs numa org, tudo que ordenava depois das primeiras 1000 linhas respondia "Nenhum SKU
 * encontrado" (relato do Diego 03/09/2026: 3.142 SKUs vinham antes do produto que ele procurava).
 *
 * `{ get: true }` NÃO é detalhe: medido contra o PostgREST real em 03/09/2026, uma RPC chamada
 * por **POST ignora o header `Range`** que o `.range()` gera (devolveu a lista inteira com
 * `content-range: 0-20/*`, ou seja, a paginação seria silenciosamente um no-op e cada página
 * traria as MESMAS 1000 primeiras linhas para sempre). Por GET o Range é respeitado
 * (`Range: 2-4` → 3 itens a partir do terceiro). A função é `stable`, então o GET é aceito.
 * A RPC tem `order by` próprio, o que torna as páginas estáveis.
 */
export async function fetchSkusEstoqueOrg(): Promise<SkuEstoqueOrg[]> {
  const data = await buscarTodasPaginasParalelo<{
    codigo: string; codigo_pai: string; nome: string; cor: string | null; estoque: number; tamanho?: string | null;
  }>((de, ate) => supabase.rpc('skus_estoque_org', undefined, { get: true }).range(de, ate) as unknown as PromiseLike<{
    data: Array<{ codigo: string; codigo_pai: string; nome: string; cor: string | null; estoque: number; tamanho?: string | null }> | null;
    error: { message: string } | null;
  }>);
  return data.map((s) => ({
    codigo: s.codigo,
    codigoPai: s.codigo_pai,
    nome: s.nome,
    cor: s.cor,
    estoque: s.estoque,
    tamanho: s.tamanho ?? null,
  }));
}

/**
 * @deprecated Preferir `fetchProdutosEstoqueResumo`. Mantido para testes de agrupamento legado.
 * Produtos com saldo da org. O agrupamento acontece no cliente, sobre um select simples com
 * RLS por org. PAGINAÇÃO OBRIGATÓRIA: o PostgREST trunca em ~1000 linhas, e truncar aqui é
 * pior que uma lista incompleta — o corte "família mais recente" escolheria uma família
 * HISTÓRICA como canônica se a atual caísse fora da página, mostrando saldo errado.
 */
export async function fetchProdutosComSaldo(): Promise<ProdutoComSaldo[]> {
  const data = await buscarTodasPaginas<Record<string, unknown>>((de, ate) => supabase
    .from('variacoes')
    .select('codigo, nome, cor, gtin, estoque, custo, preco, peso_gramas, altura_cm, largura_cm, comprimento_cm, imagem_path, ml_picture_id, familias!inner(codigo_pai, nome_pai, descricao_pai, criado_em, capa_storage_path, capa_ml_picture_id, variacao_principal_codigo, fornecedor, unidade, origem, ml_item_id)')
    .range(de, ate));
  return agruparProdutosComSaldo(data as unknown as LinhaVariacaoCrua[]);
}

export interface ResultadoEntrada {
  estoque: number | null;
  duplicada: boolean;
  /** false = saldo gravado, mas a propagação para os marketplaces falhou. NUNCA descartar. */
  pushOk: boolean;
}

export async function registrarEntrada(p: {
  codigo: string; quantidade: number; custo?: number | null;
  documento?: string | null; observacao?: string | null;
  /** uuid gerado UMA vez por submissão do formulário — não regenerar no retry. */
  ref: string;
  /** ADR-0207 §16: pedido de compra que esta entrada baixa. Ausente = entrada de sempre. */
  pedidoCompraId?: string;
}): Promise<ResultadoEntrada> {
  const { data, error } = await supabase.functions.invoke('entrada-estoque', { body: p });
  if (error) throw await erroDaEdge(error);
  const r = data as { estoque: number | null; duplicada?: boolean; pushOk?: boolean };
  return { estoque: r.estoque, duplicada: r.duplicada === true, pushOk: r.pushOk !== false };
}

export interface ResultadoEntradaItem {
  codigo: string;
  estoque: number | null;
  duplicada: boolean;
  erro?: string;
}

export interface ResultadoEntradaLote {
  resultados: ResultadoEntradaItem[];
  pushOk: boolean;
}

/** Entrada em VÁRIAS cores do mesmo produto numa submissão. Documento e custo valem para todos
 *  os itens (mesma nota); a edge deriva uma referência de idempotência por SKU. */
export async function registrarEntradaLote(p: {
  /** `pedidoCompraId` POR ITEM (ADR-0207 §16): só nas cores que estão no pedido escolhido. */
  itens: Array<{ codigo: string; quantidade: number; custo?: number | null; pedidoCompraId?: string }>;
  documento?: string | null;
  /** uuid gerado UMA vez por submissão do formulário — não regenerar no retry. */
  ref: string;
}): Promise<ResultadoEntradaLote> {
  const { data, error } = await supabase.functions.invoke('entrada-estoque', { body: p });
  if (error) throw await erroDaEdge(error);
  const r = data as { resultados?: ResultadoEntradaItem[]; pushOk?: boolean };
  return { resultados: r.resultados ?? [], pushOk: r.pushOk !== false };
}

export interface ResultadoAjusteItem {
  codigo: string;
  estoque: number | null;
  duplicada: boolean;
  erro?: string;
}

export interface ResultadoAjuste {
  resultados: ResultadoAjusteItem[];
  /** false = saldo gravado, mas a propagação para os marketplaces falhou. NUNCA descartar. */
  pushOk: boolean;
}

/**
 * Reduz ou zera saldo (ADR-0110). Aumentar é Entrada de mercadoria — a edge recusa, porque
 * entrada exige custo e é ele que alimenta markup e preço (ADR-0055).
 */
export async function ajustarEstoque(p: {
  ajustes: { codigo: string; novoSaldo: number }[];
  observacao?: string | null;
  /** uuid gerado UMA vez por submissão — não regenerar no retry, senão reaplica. */
  ref: string;
}): Promise<ResultadoAjuste> {
  const { data, error } = await supabase.functions.invoke('ajustar-estoque', {
    body: { ajustes: p.ajustes, observacao: p.observacao ?? null, ref: p.ref },
  });
  if (error) throw await erroDaEdge(error);
  const r = data as { resultados?: ResultadoAjusteItem[]; pushOk?: boolean };
  return { resultados: r.resultados ?? [], pushOk: r.pushOk !== false };
}

/** Produto já cadastrado: carrega os ids para a tela oferecer "abrir o produto". */
export class ProdutoJaExisteError extends Error {
  constructor(mensagem: string, readonly familiaId: string, readonly loteId: string) {
    super(mensagem);
    this.name = 'ProdutoJaExisteError';
  }
}

/** Resultado indeterminado — nem confirma nem nega a gravação (rede caiu antes da resposta,
 *  ou a edge devolveu um erro que não é 409 nem validação). Quem chama NÃO pode tratar como
 *  resolvido: a chave de idempotência do cadastro precisa sobreviver pro retry (D-9/ADR-0094),
 *  senão um segundo submit gera um segundo produto. */
export class CadastroResultadoAmbiguoError extends Error {}

export interface ResultadoCadastro {
  loteId: string;
  familiaId: string;
  /** ADR-0181: código do PAI gerado (ou o da família já gravada, no retry idempotente). */
  codigoPai: string;
  /** false = produto gravado, mas o enriquecimento por IA não foi enfileirado. */
  filaOk: boolean;
  falhasEstoque: string[];
  variacoes: Array<{ id: string; codigo: string }>;
  /** ADR-0181 (emenda 2026-10-17): sugestão gravada pela edge (null = sem; ausente = edge antiga). */
  sugestaoDistribuicao?: SugestaoDistribuicao | null;
}

export async function cadastrarProduto(produto: ProdutoEntrada): Promise<ResultadoCadastro> {
  const { data, error } = await supabase.functions.invoke('cadastrar-produto', { body: produto });
  if (error) {
    // Uma leitura só do corpo (Response.json não pode ser consumido duas vezes).
    const detalhe = await corpoDoErroDaEdge(error);
    if (detalhe?.status === 409 && typeof detalhe.corpo.familiaId === 'string') {
      throw new ProdutoJaExisteError(
        String(detalhe.corpo.error ?? 'Produto já existe.'),
        detalhe.corpo.familiaId as string,
        String(detalhe.corpo.loteId ?? ''),
      );
    }
    const erros = detalhe?.corpo.erros as Array<{ mensagem: string }> | undefined;
    if (erros?.length) throw new Error(erros.map((e) => e.mensagem).join('\n'));
    // Ambíguo: `detalhe === null` é falha de rede (sem resposta HTTP real); `detalhe !== null`
    // aqui é um corpo de erro que não bate com 409 nem validação. Os dois merecem o mesmo
    // tratamento no cliente — ver CadastroResultadoAmbiguoError.
    throw new CadastroResultadoAmbiguoError(String(detalhe?.corpo.error ?? (error as Error).message));
  }
  return data as ResultadoCadastro;
}

export type AlvoFoto =
  | { tipo: 'capa' | 'capa2' | 'capa3'; familiaId: string }
  | { tipo: 'variacao'; variacaoId: string };

/**
 * Grava a foto no bucket `imagens` e aponta a coluna certa para ela.
 * O path tem que começar por `auth.uid()` (policy do storage) — é o que `buildStoragePath` monta.
 */
export async function uploadFotoProduto(
  storageOwner: string, loteId: string, arquivo: File, alvo: AlvoFoto,
): Promise<void> {
  // Prefixo único por alvo: com D-1.1 vários produtos vivem no MESMO lote manual e o
  // operador escolhe o nome do arquivo — dois `capa.jpg` colidiriam no mesmo path e um
  // sobrescreveria a foto do outro.
  const idAlvo = alvo.tipo === 'variacao' ? alvo.variacaoId : `${alvo.familiaId}-${alvo.tipo}`;
  const path = buildStoragePath(storageOwner, loteId, `${idAlvo}-${arquivo.name}`);
  await uploadFile('imagens', path, arquivo);

  if (alvo.tipo === 'variacao') {
    const { error } = await supabase.from('variacoes').update({ imagem_path: path }).eq('id', alvo.variacaoId);
    if (error) throw error;
    return;
  }
  // Objeto por ramo em vez de chave dinâmica: o tipo gerado do Supabase rejeita
  // `{ [k: string]: string }` (não prova que a coluna existe).
  const patch = alvo.tipo === 'capa' ? { capa_storage_path: path }
    : alvo.tipo === 'capa2' ? { capa2_storage_path: path }
      : { capa3_storage_path: path };
  const { error } = await supabase.from('familias').update(patch).eq('id', alvo.familiaId);
  if (error) throw error;
}

/** Canais em que cada codigo_pai está publicado. Produto ainda não publicado não aparece no mapa. */
export async function fetchCanaisPorProduto(): Promise<Map<string, string[]>> {
  const data = await buscarTodasPaginasParalelo<Record<string, unknown>>((de, ate) => supabase
    .from('anuncios_externos')
    .select('codigo_pai, canal')
    .eq('status', 'publicado')
    .range(de, ate));
  const mapa = new Map<string, string[]>();
  for (const a of data) {
    const pai = a.codigo_pai as string;
    const canal = a.canal as string;
    const atual = mapa.get(pai) ?? [];
    if (!atual.includes(canal)) atual.push(canal);
    mapa.set(pai, atual);
  }
  return mapa;
}
