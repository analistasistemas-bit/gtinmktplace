import type { SeloAtacado } from './atacado-publicados';
import type { TipoAviamento } from './tipos-dominio';
import { normalizarParaBusca } from './texto';
import type { KitVinculado } from './queries';
import type { KitVariacaoResumo } from './kit-variacao-edge';

export type StatusPublicado =
  | 'ativo'
  | 'pausado'
  | 'encerrado'
  | 'moderado'
  | 'inativo'
  | 'indisponivel';

export interface PublicadoItem {
  familiaId: string;
  codigoPai: string;
  /** EAN/GTIN representativo do anúncio (variação principal, ou a 1ª publicável). null se ausente. */
  gtin: string | null;
  /** Códigos e GTINs de todas as variações incluídas — a busca casa por qualquer um deles. */
  identificadores?: string[];
  titulo: string;
  fornecedor: string | null;
  /** Tipo interno (enum de aviamento). Grosso: tudo fora dos 4 aviamentos é 'outro'. */
  tipo: TipoAviamento | null;
  /** Categoria-folha real do ML resolvida pela IA/preditor (ex.: "Alfinetes de Segurança"). */
  categoria: string | null;
  precoPublicacao: number;
  /**
   * ADR-0160 — maior preço entre as cores incluídas. Igual a `precoPublicacao` quando uniforme.
   *
   * `precoPublicacao` é o MENOR preço, e sozinho ele mente numa família com preço por variação:
   * a tela anunciava "R$ 19,90" para um produto cuja cor mais cara sai por R$ 34,50. Com os dois
   * campos a coluna mostra a faixa, e a ordenação segue pelo menor (comportamento anterior).
   */
  precoPublicacaoMax: number;
  descricao: string | null;
  mlItemId: string;
  mlPermalink: string | null;
  publicadoEm: string | null;
  // preenchidos pelo status ao vivo (merge no hook):
  /** Canal do anúncio (E6/ADR-0061). Vem do status ao vivo; sem ele, assume 'mercado_livre'. */
  canal?: string;
  status?: StatusPublicado;
  estoque?: number | null;
  precoAtual?: number | null;
  /** Preço "de" quando o anúncio está em promoção; `precoAtual` é então o promocional. */
  precoOriginal?: number | null;
  /** UP: quantos SKUs da família estão em promoção (ausente se nenhum); `semEstoque` = SKUs fora dela com
   *  estoque 0 (o ML pausa e não deixa participar — Zaven 03/11). */
  variacoesEmPromocao?: { em: number; total: number; semEstoque: number };
  motivo?: string | null;
  /** Modo do anúncio no ML (ao vivo): 'classico' (gold_special) / 'premium' (gold_pro). null se indisponível. */
  listingType?: 'classico' | 'premium' | null;
  // preenchidos pelas métricas de venda do período (merge por mlItemId):
  unidadesVendidas?: number | null;
  valorVendido?: number | null;
  /** Quantidade de variações publicadas neste anúncio (excluídas da publicação não contam). */
  qtdVariacoes?: number;
  /** ADR-0151: TODAS as linhas de `variacoes` da família (excluídas da publicação incluídas) —
   *  o mesmo sinal que `criar-kit-vinculado` usa pra `base_multivariacao` (D-10). Não confundir
   *  com `qtdVariacoes` (só as publicadas no ML): o gating de "Criar kit" precisa do total. */
  qtdVariacoesFamilia?: number;
  /** Foto da miniatura (mesma regra do Estoque): storage path da família mais recente do codigo_pai —
   *  capa, senão foto da variação; no kit virtual, a foto própria. */
  capaPath?: string | null;
  /** Picture id do ML (mesma ordem): fallback da miniatura quando não há foto no storage. */
  capaMlPictureId?: string | null;
  /** Alguma variação/item publicado sem vínculo de catálogo num estado que o botão ↻ reavalia:
   *  `erro`, `nao_elegivel`, `sem_produto` ou `pendente` (ver STATUS_CATALOGO_RETENTAVEL). */
  catalogRetentavel?: boolean;
  /** Prontidão de emissão do ML (ADR-0135 D-10) — `familias.can_invoice`. null = ainda não verificado. */
  canInvoice?: boolean | null;
  /** M3/A8: causa da pendência (`familias.can_invoice_causa`); no kit virtual, a do 1º componente `false`. */
  canInvoiceCausa?: string | null;
  /** ADR-0151: codigo_pai do produto-base, quando este anúncio É um kit vinculado. null = não é kit. */
  kitBaseCodigoPai?: string | null;
  /** ADR-0154: true quando esta linha é um Kit Virtual (produtos distintos agrupados pelo ML),
   *  não um produto. `familiaId`/`codigoPai` são sentinelas sem significado — nunca usar como
   *  chave de agrupamento (repPorCodigo/ehKitVinculado); a tela renderiza este item numa linha
   *  própria, sem Pausar/Reativar/Remover (Publicados.tsx, ADR-0154 D-2/D-14). */
  ehKitVirtual?: boolean;
  /**
   * O anúncio EXISTE no ML mas a publicação não concluiu — `familias.ml_item_id` vazio com item vivo
   * lá fora (incidente 2026-09-10, adendo do ADR-0088). Sem esta linha o produto sumia da tela e
   * seguia vendendo sem baixar estoque. A tela pinta em vermelho e oferece só "Remover": republicar
   * daqui duplicaria o anúncio (a adoção da saga UP só vale por ~1h), e as demais ações pressupõem
   * publicação concluída.
   */
  publicacaoIncompleta?: boolean;
  /** ADR-0154: `kits_virtuais.id` — necessário para "Refazer kit" (encerrar-kit-virtual). Só
   *  presente quando `ehKitVirtual` é true. */
  kitVirtualId?: string;
  /** codigo_pai dos componentes do kit virtual (nulos fora). Só presente quando `ehKitVirtual`. */
  kitVirtualComponentes?: string[];
  /** Componentes do kit virtual (um por SKU, na ordem do kit) — popover de Publicados. Só com `ehKitVirtual`. */
  kitVirtualItens?: ComponenteKitVirtual[];
  /** ADR-0161: migração para preço por variação em andamento no ML — trava
   *  Migrar/Pausar/Reativar/Remover desta linha. Durante a migração o ML recusa qualquer alteração
   *  no anúncio. `undefined` = false. */
  migracaoEmAndamento?: boolean;
  /** ADR-0161 (J10): o produto está publicado como VÁRIOS anúncios (split por faixa de preço,
   *  ADR-0048/0078) e por isso não pode migrar. A rotina de adoção zera o vínculo de todas as cores
   *  da família, inclusive das que vivem na partição que continua ativa — o UPDATE seguinte as
   *  trataria como novas e duplicaria variações num anúncio real. A edge function também recusa;
   *  aqui o botão simplesmente não aparece, para não oferecer o que vai ser negado. */
  produtoDividido?: boolean;
  /** Linha de partição >0 de produto dividido (ADR-0048): herda o `familiaId` da partição 0, então
   *  ações por família (ex.: retentar catálogo) agiriam no anúncio errado. */
  particaoSplit?: boolean;
  /** ADR-0196 emenda 2026-11-15: configuração de atacado do produto (PubliAI, não o ML). Ausente = sem atacado. */
  atacado?: SeloAtacado;
  /** ADR-0185: família publicada mais nova do grupo (a `familiaId` é a mais antiga, publicação
   *  original). Ações que copiam dados do produto (Criar kit) usam esta. */
  familiaIdVigente?: string;
  /** ADR-0088: produto em User Products (cada cor = um MLB próprio). O reajuste em massa (I5) manda
   *  a FAMÍLIA, que o servidor expande em todos os SKUs; a linha mostra um MLB só. `undefined` = Legacy. */
  userProducts?: boolean;
  /** ADR-0088: MLBs de todos os SKUs da família User Products. A linha agrega status/estoque deles
   *  (agregarStatusUP) — `mlItemId` é um SKU só, que o ML pausa sozinho quando zera. */
  mlItemIdsUP?: string[];
}

/**
 * Status/estoque de uma família User Products a partir dos N itens (1 por SKU). Ativo se QUALQUER
 * SKU está ativo (o anúncio vende); estoque é a soma. Demais campos (preço, motivo) seguem do item
 * principal — o preço já é rotulado "(1ª cor)" na tela.
 */
export function agregarStatusUP<S extends { status: StatusPublicado; estoque: number | null; preco?: number | null; precoOriginal?: number | null }>(
  principal: S | undefined, filhos: S[],
): (S & { variacoesEmPromocao?: { em: number; total: number; semEstoque: number } }) | undefined {
  if (filhos.length === 0) return principal;
  // Principal fora da promoção (ex.: zerado) e irmãos dentro: preço/"de" vêm do menor preço promocional
  // — senão a linha mostra o preço cheio com o selo "Em promoção" (Zaven 16/11, Black Friday).
  const promoMenor = filhos.filter((f) => f.precoOriginal != null && f.preco != null)
    .sort((a, b) => (a.preco as number) - (b.preco as number))[0];
  const p0 = principal ?? filhos[0];
  const base = p0.precoOriginal == null && promoMenor ? { ...p0, preco: promoMenor.preco, precoOriginal: promoMenor.precoOriginal } : p0;
  const conhecidos = filhos.filter((f) => f.estoque != null);
  // Promoção é por SKU no ML: o principal pode estar fora e um irmão dentro (Avil 02/11, Ponge).
  const em = filhos.filter((f) => f.precoOriginal != null).length;
  const semEstoque = filhos.filter((f) => f.precoOriginal == null && f.estoque === 0).length;
  return {
    ...base,
    status: filhos.some((f) => f.status === 'ativo') ? 'ativo' : base.status,
    estoque: conhecidos.length ? conhecidos.reduce((s, f) => s + (f.estoque as number), 0) : null,
    ...(em > 0 ? { variacoesEmPromocao: { em, total: filhos.length, semEstoque } } : {}),
  };
}

/** MLBs que Pausar/Reativar atingem (emenda ADR-0060): UP, todos os SKUs não retirados — pausar só
 *  o principal deixava os irmãos vendendo e a linha seguia "Ativo"; Legacy, o próprio anúncio. */
export function alvosStatus(item: Pick<PublicadoItem, 'mlItemId' | 'mlItemIdsUP'>): string[] {
  return item.mlItemIdsUP?.length ? item.mlItemIdsUP : [item.mlItemId];
}

/** Atalho "ML" de família UP: a página /up/ mostra todas as cores/tamanhos; o permalink de um SKU
 *  (familias.ml_permalink) só mostra aquele item — e pausado se zerou. O ML completa o slug sozinho.
 *  Prefere o 1º SKU com estoque: /up/ de SKU zerado abre como "indisponível". */
export function linkPaginaUP(
  itens: { sku: string; userProductId: string | null }[] | undefined,
  estoquePorSku: Map<string, number>,
): string | null {
  const comUP = (itens ?? []).filter((i) => i.userProductId).sort((a, b) => a.sku.localeCompare(b.sku));
  const alvo = comUP.find((i) => (estoquePorSku.get(i.sku) ?? 0) > 0) ?? comUP[0];
  return alvo ? `https://www.mercadolivre.com.br/up/${alvo.userProductId}` : null;
}

/** Vendas da linha: UP soma todos os SKUs (par do status/estoque agregados — senão a família
 *  "ativa" com 0 vendas no SKU principal caía em Encalhados); Legacy, o próprio item. */
export function vendasDoAnuncio<V extends { unidades: number; valor: number }>(
  porItem: Record<string, V>, mlItemId: string, mlItemIdsUP: string[] | undefined,
): { unidades: number; valor: number } | undefined {
  if (!mlItemIdsUP?.length) return porItem[mlItemId];
  const vendas = mlItemIdsUP.flatMap((id) => porItem[id] ?? []);
  if (vendas.length === 0) return undefined;
  return vendas.reduce((a, v) => ({ unidades: a.unidades + v.unidades, valor: a.valor + v.valor }), { unidades: 0, valor: 0 });
}

/** "Azul Claro (P, M, G) · Bege Cru (P, M)" — uma entrada por cor, na ordem em que aparecem. */
export function resumirVariacoesPorCor(
  variacoes: Array<{ cor: string; tamanho: string | null; codigo: string }>,
): string {
  const porCor = new Map<string, string[]>();
  for (const v of variacoes) {
    const chave = v.cor || v.codigo;
    const tamanhos = porCor.get(chave) ?? [];
    if (v.tamanho && !tamanhos.includes(v.tamanho)) tamanhos.push(v.tamanho);
    porCor.set(chave, tamanhos);
  }
  return [...porCor].map(([cor, t]) => (t.length ? `${cor} (${t.join(', ')})` : cor)).join(' · ');
}

/**
 * Primeira palavra do fornecedor para exibição (ex.: "DETALLIA FITAS TEXTEIS LTDA" →
 * "DETALLIA"). Só visual — filtro/ordenação seguem pelo nome completo. Retorna null se vazio.
 */
export function primeiroNome(fornecedor: string | null | undefined): string | null {
  if (!fornecedor) return null;
  const trim = fornecedor.trim();
  if (!trim) return null;
  return trim.split(/\s+/)[0];
}

// Um anúncio no ML = um ml_item_id, mas após ciclos de UPDATE há VÁRIAS linhas em
// `familias` com o mesmo ml_item_id (uma por lote). A tela Publicados lista 1 por anúncio:
// agrupa por mlItemId e escolhe o representante (publicado real primeiro — publicadoEm não
// nulo; entre eles o mais antigo = publicação original). Preenche o fornecedor de qualquer
// linha do grupo que o tenha (lotes antigos podem não ter a coluna).
export function dedupePublicados(itens: PublicadoItem[]): PublicadoItem[] {
  const grupos = new Map<string, PublicadoItem[]>();
  for (const it of itens) {
    const arr = grupos.get(it.mlItemId);
    if (arr) arr.push(it);
    else grupos.set(it.mlItemId, [it]);
  }
  const out: PublicadoItem[] = [];
  for (const grupo of grupos.values()) {
    const rep = [...grupo].sort((a, b) => {
      if (a.publicadoEm && !b.publicadoEm) return -1;
      if (!a.publicadoEm && b.publicadoEm) return 1;
      if (a.publicadoEm && b.publicadoEm) return a.publicadoEm.localeCompare(b.publicadoEm);
      return 0;
    })[0];
    const fornecedor = rep.fornecedor ?? grupo.find((g) => g.fornecedor)?.fornecedor ?? null;
    // União dos identificadores de todos os ciclos: o representante é o mais antigo, mas a busca
    // precisa achar o anúncio por qualquer código/GTIN de variação (inclusive de ciclos de UPDATE).
    const identificadores = [...new Set(grupo.flatMap((g) => g.identificadores ?? []))];
    // Mesmo critério da edge `retentar-catalogo`: a família publicada mais nova (variações vigentes).
    const maisNova = [...grupo].filter((g) => g.publicadoEm)
      .sort((a, b) => b.publicadoEm!.localeCompare(a.publicadoEm!))[0] ?? rep;
    const catalogRetentavel = !!maisNova.catalogRetentavel;
    // A1 (auditoria fiscal 19/10): semáforo do produto = pior caso entre as versões no ar (o rep é
    // a mais antiga e podia mostrar "pronto" com a versão nova pendente). Sem publicadas → rep.
    const noAr = grupo.filter((g) => g.publicadoEm);
    const canInvoice = noAr.length === 0 ? rep.canInvoice
      : noAr.some((g) => g.canInvoice === false) ? false
      : noAr.some((g) => g.canInvoice == null) ? null : true;
    // M3: a causa exibida é a da versão `false` que pôs o semáforo em Pendente (null se não pendente).
    const canInvoiceCausa = canInvoice === false
      ? noAr.find((g) => g.canInvoice === false)?.canInvoiceCausa ?? rep.canInvoiceCausa ?? null
      : null;
    out.push({ ...rep, fornecedor, identificadores, catalogRetentavel, canInvoice, canInvoiceCausa, familiaIdVigente: maisNova.familiaId });
  }
  return out;
}

/**
 * A8 (auditoria fiscal 19/10): prontidão fiscal do kit virtual = pior caso dos produtos componentes
 * (cada um fatura com o próprio fiscal). Sem produto no catálogo → `false` (não dá para provar).
 * `produtos` vem já deduplicado, indexado por `codigoPai`.
 */
export function fiscalDoKitVirtual(
  codigosPai: Array<string | null>,
  produtos: Map<string, Pick<PublicadoItem, 'canInvoice' | 'canInvoiceCausa'>>,
): { canInvoice: boolean | null; canInvoiceCausa: string | null } {
  let algumNull = false;
  for (const cod of codigosPai) {
    const p = cod ? produtos.get(cod) : undefined;
    if (!p) return { canInvoice: false, canInvoiceCausa: `componente fora do catálogo${cod ? ` (${cod})` : ''}` };
    if (p.canInvoice === false) return { canInvoice: false, canInvoiceCausa: p.canInvoiceCausa ?? null };
    if (p.canInvoice == null) algumNull = true;
  }
  return { canInvoice: algumNull || codigosPai.length === 0 ? null : true, canInvoiceCausa: null };
}

// Rótulo grosso do tipo interno (fallback quando não há categoria real do ML).
const NOME_TIPO: Record<TipoAviamento, string> = {
  linha: 'Linha', fita: 'Fita', botao: 'Botão', cola: 'Cola', cursor: 'Cursor', outro: 'Outro',
};

/** Rótulo grosso do tipo de aviamento. null → "—". */
export function nomeTipo(tipo: TipoAviamento | null): string {
  return tipo ? NOME_TIPO[tipo] : '—';
}

/**
 * Rótulo de "Tipo" exibido na Publicados: a categoria-folha real do ML que a IA já resolveu
 * (ex.: "Alfinetes de Segurança"); na falta dela, o tipo interno grosso; senão "—".
 * Fonte única para coluna, filtro e ordenação (ficam sempre consistentes).
 */
export function rotuloTipo(item: Pick<PublicadoItem, 'categoria' | 'tipo'>): string {
  return item.categoria ?? nomeTipo(item.tipo);
}

/** Status que compõem o "comProblema" do Dashboard/cockpit — pendências acionáveis do anúncio. */
export const STATUS_PROBLEMA: ReadonlySet<StatusPublicado> = new Set<StatusPublicado>([
  'moderado',
  'inativo',
]);

/** Filtro facetado (ADR-0218): OU entre os valores; `negar` = "não é" (nenhum dos valores). Lista vazia = inativo. */
export interface FiltroValores<T extends string = string> {
  valores: T[];
  negar?: boolean;
}

export type FacetaPublicados = 'fornecedor' | 'status' | 'tipo' | 'kit' | 'atacado';

export interface FiltroPublicados {
  fornecedor?: FiltroValores | null;
  /** Encerrado só aparece marcado com "é" (ou com busca digitada) — ver filtrarPublicados. */
  status?: FiltroValores<StatusPublicado> | null;
  /** Rótulo exibido de tipo (categoria real do ML, ou o rótulo grosso como "Outro"). */
  tipo?: FiltroValores | null;
  busca?: string;
  /** Só "encalhados": anúncios ativos sem nenhuma venda no período (candidatos a revisão). */
  somenteEncalhados?: boolean;
  /** Só publicações incompletas (anúncio vivo no ML sem publicação concluída) — o chip vermelho. */
  somenteIncompletos?: boolean;
  /** Só os que têm vínculo de catálogo pendente e retentável — os que exibem o botão ↻.
   *  Sem este filtro, achar o botão exigia varrer a lista linha a linha: foi assim que o Centrum
   *  passou um mês em `sem_produto` com o catálogo já ativo no ML sem ninguém notar. */
  somenteSemCatalogo?: boolean;
  /** Filtro por kits: qualquer marca, um tipo (papel "tem" ou "é") ou nenhuma marca. */
  kit?: FiltroValores<FiltroKit> | null;
  /** 'com' = qualquer selo de atacado (faixas, por cor ou entre lotes). */
  atacado?: FiltroValores<FiltroAtacado> | null;
}

/** "A, B" ou "≠ A, B" — rótulo de uma faceta para relatório/botão. */
export function textoFaceta(f: FiltroValores, rotulo: (v: string) => string = (v) => v): string {
  const lista = f.valores.map(rotulo).join(', ');
  return f.negar ? `≠ ${lista}` : lista;
}

/** Filtro com pelo menos um valor marcado. */
export const filtroAtivo = (f: FiltroValores | null | undefined): f is FiltroValores => !!f && f.valores.length > 0;

export type FiltroAtacado = 'com' | 'sem';

/** 'virtual' = o próprio kit virtual; 'compoe_virtual' = produto que é componente de um kit virtual. */
export type FiltroKit = 'qualquer' | TipoKit | 'compoe_virtual' | 'sem';

/** Anúncio encalhado: ativo e sem nenhuma venda no período. */
export function ehEncalhado(i: PublicadoItem): boolean {
  return i.status === 'ativo' && (i.unidadesVendidas ?? 0) === 0;
}

/** Cadastro fiscal incompleto no ML (ADR-0135 D-10) — false explícito, não null/undefined (ainda não verificado). */
export function fiscalPendente(i: Pick<PublicadoItem, 'canInvoice'>): boolean {
  return i.canInvoice === false;
}

export type TipoKit = 'vinculado' | 'variacao' | 'virtual';
export type EstadoKit = 'normal' | 'aguardando' | 'montando' | 'falha';
export interface MarcaKit {
  tipo: TipoKit;
  /** 'tem' = produto-base (ou componente, no virtual); 'e' = o anúncio é o próprio kit. */
  papel: 'tem' | 'e';
  /** Pior estado entre os kits da marca: falha > montando > aguardando > normal. */
  estado: EstadoKit;
  rotulo: string;
  detalhe: string;
}
export type IndiceKits = ReadonlyMap<string, MarcaKit[]>; // chave: PublicadoItem.codigoPai

const GRAVIDADE: EstadoKit[] = ['normal', 'aguardando', 'montando', 'falha'];
const pior = (estados: EstadoKit[]): EstadoKit =>
  estados.reduce((a, b) => (GRAVIDADE.indexOf(b) > GRAVIDADE.indexOf(a) ? b : a), 'normal');

function estadoVinculado(k: Pick<KitVinculado, 'status' | 'mlItemId'>): EstadoKit {
  if (k.status === 'erro') return 'falha';
  if (k.status === 'publicando' || k.status === 'pendente' || k.status === 'processando') return 'montando';
  if (k.status === 'pronto' && !k.mlItemId) return 'aguardando';
  return 'normal';
}
const PALAVRA: Record<EstadoKit, string> = {
  normal: 'ativo', aguardando: 'aguardando publicação', montando: 'processando', falha: 'falhou',
};
export const PALAVRA_ESTADO_KIT = PALAVRA;

const estadoVar = (s: string): EstadoKit =>
  s === 'erro' ? 'falha' : s === 'publicando' || s === 'encerrando' ? 'montando' : 'normal';

/** Kit vinculado vivo por (base, tamanho): o mais recente (ciclos de UPDATE deixam linhas antigas). */
function vinculadosVivos<K extends Pick<KitVinculado, 'kitBaseCodigoPai' | 'multiplicador' | 'criadoEm'>>(vinculados: K[]): K[] {
  const vivos = new Map<string, K>();
  for (const k of vinculados) {
    if (!k.kitBaseCodigoPai) continue;
    const chave = `${k.kitBaseCodigoPai}|${k.multiplicador}`;
    const atual = vivos.get(chave);
    if (!atual || k.criadoEm > atual.criadoEm) vivos.set(chave, k);
  }
  return [...vivos.values()];
}

/** Popover "Tem kit vinculado": kits vivos da base, por tamanho, com o estado de cada um. */
export function kitsVinculadosDaBase(vinculados: KitVinculado[], codigoBase: string): { kit: KitVinculado; estado: EstadoKit }[] {
  return vinculadosVivos(vinculados)
    .filter((k) => k.kitBaseCodigoPai === codigoBase)
    .sort((a, b) => a.multiplicador - b.multiplicador)
    .map((kit) => ({ kit, estado: estadoVinculado(kit) }));
}

/** Popover "Tem kit com variação": kits não encerrados da base, por nº de peças, com o estado. */
export function kitsVariacaoDaBase(kits: KitVariacaoResumo[], codigoBase: string): { kit: KitVariacaoResumo; estado: EstadoKit }[] {
  return kits
    .filter((k) => k.codigoPaiBase === codigoBase && k.status !== 'encerrado')
    .sort((a, b) => a.pecasPorKit - b.pecasPorKit)
    .map((kit) => ({ kit, estado: estadoVar(kit.status) }));
}

/**
 * Marcas de kit por produto em Publicados (badges + filtro). Chave = `codigoPai` do item.
 * Uma marca por (tipo, papel) por código; ordem: vinculado, variação, virtual.
 */
export function indiceKits(
  itens: PublicadoItem[],
  vinculados: Array<Pick<KitVinculado, 'codigoPai' | 'kitBaseCodigoPai' | 'multiplicador' | 'status' | 'mlItemId' | 'criadoEm'>>,
  variacao: Array<Pick<KitVariacaoResumo, 'codigoPaiBase' | 'codigoPaiKit' | 'pecasPorKit' | 'status'>>,
): IndiceKits {
  const idx = new Map<string, MarcaKit[]>();
  const add = (codigo: string, m: MarcaKit) => {
    const l = idx.get(codigo);
    if (l) l.push(m); else idx.set(codigo, [m]);
  };

  // Vinculado: dedupe por (base, multiplicador) pelo criadoEm mais recente (ciclos de UPDATE).
  const vivos = vinculadosVivos(vinculados);
  const porBase = new Map<string, (typeof vinculados)[number][]>();
  for (const k of vivos) {
    const l = porBase.get(k.kitBaseCodigoPai as string);
    if (l) l.push(k); else porBase.set(k.kitBaseCodigoPai as string, [k]);
  }
  for (const [base, ks] of porBase) {
    ks.sort((a, b) => a.multiplicador - b.multiplicador);
    const estados = ks.map(estadoVinculado);
    add(base, {
      tipo: 'vinculado', papel: 'tem', estado: pior(estados), rotulo: 'Tem kit vinculado',
      detalhe: `Kit vinculado: ${ks.map((k, i) => `Kit ${k.multiplicador} (${PALAVRA[estados[i]]})`).join(', ')}`,
    });
  }
  for (const it of itens) {
    if (!it.kitBaseCodigoPai) continue;
    const kit = vivos.find((k) => k.codigoPai === it.codigoPai);
    add(it.codigoPai, {
      tipo: 'vinculado', papel: 'e', estado: kit ? estadoVinculado(kit) : 'normal',
      rotulo: kit ? `Kit ×${kit.multiplicador}` : 'Kit vinculado',
      detalhe: `Este anúncio é um kit vinculado de ${it.kitBaseCodigoPai}`,
    });
  }

  // Variação: encerrado não acende. A base recebe a marca mesmo sem o kit estar em `itens`.
  const ativos = variacao.filter((k) => k.status !== 'encerrado');
  const varPorBase = new Map<string, typeof ativos>();
  for (const k of ativos) {
    const l = varPorBase.get(k.codigoPaiBase);
    if (l) l.push(k); else varPorBase.set(k.codigoPaiBase, [k]);
  }
  for (const [base, ks] of varPorBase) {
    add(base, {
      tipo: 'variacao', papel: 'tem', estado: pior(ks.map((k) => estadoVar(k.status))),
      rotulo: 'Tem kit com variação',
      detalhe: `Kit com variação: ${ks.map((k) => `Kit ${k.pecasPorKit} · ${k.codigoPaiKit}`).join(', ')}`,
    });
  }
  for (const k of ativos) {
    add(k.codigoPaiKit, {
      tipo: 'variacao', papel: 'e', estado: estadoVar(k.status), rotulo: 'Kit com variação',
      detalhe: `Este anúncio é um kit com variação de ${k.codigoPaiBase}`,
    });
  }

  // Virtual: o próprio kit e, agregados por título, os componentes.
  const titulos = new Map<string, string[]>();
  for (const it of itens) {
    if (!it.ehKitVirtual) continue;
    add(it.codigoPai, { tipo: 'virtual', papel: 'e', estado: 'normal', rotulo: 'Kit Virtual', detalhe: 'Kit virtual' });
    for (const c of it.kitVirtualComponentes ?? []) {
      if (!c) continue;
      const l = titulos.get(c);
      if (l) l.push(it.titulo); else titulos.set(c, [it.titulo]);
    }
  }
  for (const [codigo, ts] of titulos) {
    add(codigo, {
      tipo: 'virtual', papel: 'tem', estado: 'normal', rotulo: 'Compõe kit virtual',
      detalhe: `Compõe o kit virtual: ${ts.join(', ')}`,
    });
  }
  return idx;
}

/** Filtro de kit que vale na tela: 'variacao' sem o módulo `kit_variacao` (ex.: `?comkit=1` antigo) não filtra. */
export function filtroKitEfetivo(
  kit: FiltroValores<FiltroKit> | null | undefined,
  temKitVariacao: boolean,
): FiltroValores<FiltroKit> | null {
  if (!filtroAtivo(kit)) return null;
  const valores = temKitVariacao ? kit.valores : kit.valores.filter((v) => v !== 'variacao');
  return valores.length > 0 ? { ...kit, valores } : null;
}

/** Índice da tela, ou undefined enquanto alguma leitura necessária carrega ou falhou (o filtro então não esconde nada).
 *  Módulo `kit_variacao` desligado: a lista de variação não é lida e vale `[]`. */
export function indiceKitsDaTela(
  itens: PublicadoItem[],
  vinculados: Parameters<typeof indiceKits>[1] | undefined,
  variacao: Parameters<typeof indiceKits>[2] | undefined,
  /** undefined = módulos da org ainda carregando (desconhecido): sem índice, como nas outras leituras. */
  temKitVariacao: boolean | undefined,
): IndiceKits | undefined {
  if (!vinculados || temKitVariacao === undefined) return undefined;
  if (temKitVariacao && !variacao) return undefined;
  return indiceKits(itens, vinculados, temKitVariacao ? variacao ?? [] : []);
}

/** Faceta inativa → passa; "é" → algum valor casa; "não é" → nenhum casa. */
function casaFaceta<T extends string>(f: FiltroValores<T> | null | undefined, casa: (v: T) => boolean): boolean {
  if (!filtroAtivo(f)) return true;
  return f.valores.some(casa) !== !!f.negar;
}

function casaKit(marcas: MarcaKit[], v: FiltroKit): boolean {
  switch (v) {
    case 'sem': return marcas.length === 0;
    case 'qualquer': return marcas.length > 0;
    case 'compoe_virtual': return marcas.some((m) => m.tipo === 'virtual' && m.papel === 'tem');
    case 'virtual': return marcas.some((m) => m.tipo === 'virtual' && m.papel === 'e');
    default: return marcas.some((m) => m.tipo === v);
  }
}

const TODOS_STATUS: StatusPublicado[] = ['ativo', 'pausado', 'encerrado', 'moderado', 'inativo', 'indisponivel'];

/** Contagem por opção de uma faceta: aplica todos os filtros MENOS a própria faceta (padrão facetado).
 *  Status conta com todos os status liberados (inclui encerrado). Kit conta por predicado: um item
 *  pode somar em várias opções. Valor sem item não entra no mapa. */
export function contarFaceta(
  itens: PublicadoItem[],
  f: FiltroPublicados,
  faceta: FacetaPublicados,
  kits?: IndiceKits,
): Map<string, number> {
  const base = filtrarPublicados(
    itens,
    { ...f, [faceta]: faceta === 'status' ? { valores: TODOS_STATUS } : null },
    kits,
  );
  const out = new Map<string, number>();
  const soma = (v: string | null | undefined) => { if (v) out.set(v, (out.get(v) ?? 0) + 1); };
  const OPCOES_KIT: FiltroKit[] = ['qualquer', 'vinculado', 'variacao', 'virtual', 'compoe_virtual', 'sem'];
  for (const i of base) {
    if (faceta === 'fornecedor') soma(i.fornecedor);
    else if (faceta === 'status') soma(i.status);
    else if (faceta === 'tipo') soma(rotuloTipo(i));
    else if (faceta === 'atacado') soma(i.atacado ? 'com' : 'sem');
    else if (kits) for (const k of OPCOES_KIT) if (casaKit(kits.get(i.codigoPai) ?? [], k)) soma(k);
  }
  return out;
}

export function filtrarPublicados(
  itens: PublicadoItem[],
  f: FiltroPublicados,
  /** undefined = kits ainda carregando ou leitura falhou: o filtro de kit não esconde nada. */
  kits?: IndiceKits,
): PublicadoItem[] {
  // "MLB-7168683146" (como o ML exibe) → "MLB7168683146" (como guardamos).
  const queryStr = normalizarParaBusca(f.busca).replace(/\b(mlbu?)-(?=\d)/g, '$1');
  const termosBusca = queryStr ? queryStr.split(/\s+/) : [];

  return itens.filter((i) => {
    if (!casaFaceta(f.fornecedor, (v) => i.fornecedor === v)) return false;
    // Status: item sem status não casa com "é"; com "não é" passa (não é nenhum dos marcados).
    if (filtroAtivo(f.status) && !f.status.negar && !i.status) return false;
    if (!casaFaceta(f.status, (v) => i.status === v)) return false;
    // Sem "é Encerrado" e sem busca, encerrados ficam ocultos (com venda não podem ser removidos — ADR-0168);
    // busca digitada ainda os acha (código, foco vindo de pedido). Vale também para "não é".
    if (i.status === 'encerrado' && termosBusca.length === 0 && !(filtroAtivo(f.status) && !f.status.negar)) return false;
    if (!casaFaceta(f.tipo, (v) => rotuloTipo(i) === v)) return false;
    if (f.somenteEncalhados && !ehEncalhado(i)) return false;
    if (f.somenteIncompletos && !i.publicacaoIncompleta) return false;
    if (f.somenteSemCatalogo && !i.catalogRetentavel) return false;
    if (!casaFaceta(f.atacado, (v) => (v === 'com') === !!i.atacado)) return false;
    if (kits && !casaFaceta(f.kit, (v) => casaKit(kits.get(i.codigoPai) ?? [], v))) return false;

    if (termosBusca.length > 0) {
      const textoBuscavel = normalizarParaBusca([
        i.titulo,
        i.codigoPai,
        i.fornecedor ?? '',
        i.gtin ?? '',
        i.mlItemId,
        ...(i.mlItemIdsUP ?? []),
        ...(i.identificadores ?? []),
      ].join(' '));

      // O texto buscável do item precisa conter TODOS os termos (ordem não importa)
      const matchBusca = termosBusca.every((termo) => textoBuscavel.includes(termo));
      if (!matchBusca) return false;
    }

    return true;
  });
}

// ── Ordenação por coluna ────────────────────────────────────────────────────

export type ColunaOrdenavel =
  | 'titulo'
  | 'fornecedor'
  | 'tipo'
  | 'precoPublicacao'
  | 'estoque'
  | 'precoAtual'
  | 'unidadesVendidas'
  | 'valorVendido'
  | 'status'
  | 'publicadoEm';

export interface OrdenacaoPublicados {
  coluna: ColunaOrdenavel;
  dir: 'asc' | 'desc';
}

// Severidade do status para a ordenação "Status" ser previsível (ativo→indisponível),
// em vez de alfabética do rótulo.
const STATUS_ORDEM: Record<StatusPublicado, number> = {
  ativo: 0, pausado: 1, encerrado: 2, moderado: 3, inativo: 4, indisponivel: 5,
};

function chaveOrdenacao(i: PublicadoItem, coluna: ColunaOrdenavel): string | number | null {
  switch (coluna) {
    case 'titulo': return i.titulo;
    case 'fornecedor': return i.fornecedor;
    case 'tipo': return rotuloTipo(i);
    case 'precoPublicacao': return i.precoPublicacao;
    case 'estoque': return i.estoque ?? null;
    case 'precoAtual': return i.precoAtual ?? null;
    case 'unidadesVendidas': return i.unidadesVendidas ?? null;
    case 'valorVendido': return i.valorVendido ?? null;
    case 'status': return STATUS_ORDEM[i.status ?? 'indisponivel'];
    case 'publicadoEm': return i.publicadoEm; // ISO 8601 ordena lexicograficamente
  }
}

// Ordena por coluna sem mutar a entrada. Valores nulos/vazios vão sempre para o fim,
// independente da direção. Strings comparam em pt-BR (acento/caixa-insensível, numérico).
export function ordenarPublicados(
  itens: PublicadoItem[],
  ord: OrdenacaoPublicados | null,
): PublicadoItem[] {
  if (!ord) return itens;
  const fator = ord.dir === 'asc' ? 1 : -1;
  return [...itens].sort((a, b) => {
    const va = chaveOrdenacao(a, ord.coluna);
    const vb = chaveOrdenacao(b, ord.coluna);
    const na = va == null || va === '';
    const nb = vb == null || vb === '';
    if (na && nb) return 0;
    if (na) return 1;
    if (nb) return -1;
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * fator;
    return String(va).localeCompare(String(vb), 'pt-BR', { numeric: true, sensitivity: 'base' }) * fator;
  });
}

// ============================================================================
// Popover do Kit Virtual (Publicados): produto → kits e kit → componentes.
// ============================================================================

/** Um SKU componente de Kit Virtual (`kits_virtuais_componentes`). `codigoPai` null = fora do PubliAI. */
export interface ComponenteKitVirtual {
  codigoPai: string | null;
  codigo: string | null;
  quantidade: number;
  userProductId: string | null;
  itemExternoId: string | null;
}

/** Status ao vivo de um MLB, como a linha da tabela mostra. */
export interface DadosAoVivo {
  status: StatusPublicado;
  estoque: number | null;
  precoAtual: number | null;
  listingType?: 'classico' | 'premium' | null;
}

/** Kits virtuais publicados que levam este produto, por título; quantidade = soma dos SKUs do produto no kit. */
export function kitsVirtuaisDoProduto(itens: PublicadoItem[], codigoPai: string): { kit: PublicadoItem; quantidade: number }[] {
  const r: { kit: PublicadoItem; quantidade: number }[] = [];
  for (const kit of itens) {
    if (!kit.ehKitVirtual) continue;
    const quantidade = (kit.kitVirtualItens ?? [])
      .filter((c) => c.codigoPai === codigoPai)
      .reduce((s, c) => s + c.quantidade, 0);
    if (quantidade > 0) r.push({ kit, quantidade });
  }
  return r.sort((a, b) => a.kit.titulo.localeCompare(b.kit.titulo, 'pt-BR'));
}

/**
 * Componentes do kit, cada um com a linha da tabela onde ele mora (`destino`). Casa pelo MLB exato do SKU
 * (inclui SKU de família UP, que é uma linha só); sem MLB, pelo código pai. Só anúncios do ML concluídos.
 * `destino` null = sem anúncio no PubliAI.
 */
export function componentesDoKitVirtual(
  itens: PublicadoItem[], kit: PublicadoItem,
): { chave: string; componente: ComponenteKitVirtual; destino: PublicadoItem | null }[] {
  const candidatos = itens.filter((i) => !i.ehKitVirtual && !i.publicacaoIncompleta && (i.canal ?? 'mercado_livre') === 'mercado_livre');
  return (kit.kitVirtualItens ?? []).map((c, idx) => {
    const id = c.itemExternoId;
    // Com MLB, só o casamento exato vale: cair no código pai focaria outro anúncio (outra partição/canal).
    const destino = (id
      ? candidatos.find((i) => i.mlItemId === id || i.mlItemIdsUP?.includes(id))
      : c.codigoPai ? candidatos.find((i) => i.codigoPai === c.codigoPai) : undefined) ?? null;
    return { chave: `${idx}-${c.codigo ?? c.codigoPai ?? ''}`, componente: c, destino };
  });
}

/**
 * Números do SKU componente: o status ao vivo do MLB exato; sem ele, os da linha só quando ela é de um MLB
 * (linha UP agrega cores — estoque/preço seriam da família, não do SKU do kit; consultor, 30/11).
 */
export function dadosDoComponente(
  c: ComponenteKitVirtual, destino: PublicadoItem | null, aoVivo: ReadonlyMap<string, DadosAoVivo>,
): DadosAoVivo | null {
  const exato = c.itemExternoId ? aoVivo.get(c.itemExternoId) : undefined;
  if (exato) return exato;
  if (!destino?.status || (destino.mlItemIdsUP?.length ?? 0) > 1) return null;
  return { status: destino.status, estoque: destino.estoque ?? null, precoAtual: destino.precoAtual ?? null, listingType: destino.listingType ?? null };
}
