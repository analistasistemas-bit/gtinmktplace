import { gtinAusente } from './publicar.ts';
import { parseItensProduto } from '../concorrencia/parse.ts';

// Vinculação ao Catálogo do ML (ADR-0021). Validado com token real (2026-06-10):
// aviamentos são `catalog_required` (não `catalog_only` → o anúncio de marketplace
// sobrevive ao opt-in). O opt-in é `POST /items/catalog_listings`, um POST por variação,
// e só funciona quando a variação está `READY_FOR_OPTIN`/`buy_box_eligible` na elegibilidade.
// Anúncios que agrupam cores de famílias de catálogo diferentes vêm `FAMILY_DIFF` (bloqueado).
//
// Revisão pós-incidente (2026-06-15): match por GTIN NÃO garante ficha equivalente — o catálogo
// do ML tem fichas de KIT ("Kit 5 Unidades", "10 cones") e de dimensão divergente carregando o
// GTIN da unidade avulsa. Antes do opt-in, `fichaEquivalente` confronta os atributos da ficha
// (SALE_FORMAT/UNITS_PER_PACK/LENGTH) com o nosso produto; ficha de kit/metragem divergente vira
// `ficha_divergente` (não vincula). WIDTH ficou de fora: é dado sujo nos dois lados.

const API = 'https://api.mercadolibre.com';
const TIMEOUT_MS = 15000;

export type AcaoCatalogo =
  | 'optin' | 'sem_produto' | 'family_diff' | 'nao_elegivel' | 'pendente' | 'pula' | 'ficha_divergente'
  | 'ja_vinculado';

export interface EligVar {
  id: string | number;
  status?: string | null;
  buy_box_eligible?: boolean | null;
  reason?: string | null;
  /** User Product da variação (vem na elegibilidade). Por ele se lê a ficha já ligada (ADR-0228). */
  user_product_id?: string | null;
}

export interface EstadoVariacaoCatalogo {
  catalogListingId: string | null;
  catalogProductId: string | null;
}

/** Atributos da ficha de catálogo relevantes para a trava de equivalência. */
export interface AtributosFicha {
  id: string;
  saleFormat: string | null;
  unitsPerPack: number | null;
  lengthM: number | null;
  /** Domínio da ficha. O opt-in exige que seja o MESMO do anúncio (o ML recusa com 400
   *  `catalog_product_id.invalid ... does not belong to domain`). */
  domainId?: string | null;
  /** `COLOR` da ficha (ADR-0228). */
  cor?: string | null;
  /** A ficha traz o NOSSO GTIN no atributo `GTIN` da busca (só a busca expõe; `/products/{id}` não). */
  gtinProvado?: boolean;
}

/** O que esperamos do NOSSO produto, para confrontar com a ficha. */
export interface EsperadoProduto {
  lengthM: number | null;
  /** `UNITS_PER_PACK`/`SALE_FORMAT` declarados pelo nosso item no ML. Ausentes (fitas/linhas, que
   *  não enviam esses atributos) → a comparação assume 1 unidade avulsa, como antes. */
  unitsPerPack?: number | null;
  saleFormat?: string | null;
  /** Domínio do nosso item publicado; confrontado com o da ficha (o ML só aceita opt-in dentro do
   *  mesmo domínio). Ausente → a comparação de domínio é pulada. */
  domainId?: string | null;
  /** Cor da NOSSA variação (`variacoes.cor`). Ausente (produto único) → cor não é comparada. */
  cor?: string | null;
}

export interface Equivalencia {
  ok: boolean;
  motivo: string | null;
}

// Metragem só é comparável acima deste piso: fichas reais trazem LENGTH lixo ("10 cm" em vez
// de "10 m"); abaixo de 1 m tratamos como dado inválido e ignoramos (não reprova).
const PISO_METRAGEM_M = 1;
// Tolerância de ±25% na razão de metragem (mesma fita publicada por sellers difere um pouco).
const RAZAO_MIN = 0.8;
const RAZAO_MAX = 1.25;

/**
 * Decisão pura por variação a partir do estado local + elegibilidade do ML.
 * `catalogProductId` é o valor já resolvido (após o lookup por GTIN quando elegível).
 * Conservador: qualquer dúvida que não seja READY_FOR_OPTIN+buy_box → não arrisca opt-in.
 *
 * `pendente` = a elegibilidade ainda NÃO foi computada pelo ML (item recém-criado: a
 * elegibilidade de catálogo leva alguns minutos após o `POST /items`). É um estado
 * RETENTÁVEL — o job de catálogo roda com delay/retry até o ML computar. Distinguir isso de
 * `nao_elegivel` (status explícito do ML) é o que evita marcar opt-in possível como impossível.
 */
/**
 * Status de elegibilidade que aceitam o `POST /items/catalog_listings`.
 *
 * `CATALOG_PRODUCT_ID_NULL` (+ `buy_box_eligible:false`) é o estado normal de um item plano
 * recém-publicado: o ML só está dizendo que o item ainda **não tem ficha associada** — que é
 * exatamente o que o opt-in resolve. Validado com token real em 2026-08-06 (`MLB5001755829` →
 * ficha `MLB36209242`): o POST foi aceito nesse status e criou o anúncio de catálogo
 * `MLB7343600804`. Tratar como não-elegível deixava todo item plano fora do catálogo.
 * A trava `fichaEquivalente` (ADR-0021 pós-incidente) continua valendo antes do POST.
 */
export function podeTentarOptin(elig: EligVar | undefined): boolean {
  if (!elig?.status) return false;
  if (elig.status === 'READY_FOR_OPTIN') return elig.buy_box_eligible === true;
  // `PRODUCT_INACTIVE` (reason `parent_product_v0_domain`) idem: validado com token real
  // (`MLB4982690837` → `MLB7343614472`). Os demais status seguem bloqueados — `FAMILY_DIFF` e
  // `NOT_ELIGIBLE` são recusas de negócio, não "falta associar a ficha".
  return elig.status === 'CATALOG_PRODUCT_ID_NULL' || elig.status === 'PRODUCT_INACTIVE';
}

export function decidirAcaoCatalogo(
  estado: EstadoVariacaoCatalogo,
  elig: EligVar | undefined,
  equivalencia?: Equivalencia,
): AcaoCatalogo {
  if (estado.catalogListingId) return 'pula';
  if (!elig || !elig.status) return 'pendente'; // sem entrada/sem status = ainda computando
  // Já competindo no catálogo (opt-in anterior, nosso ou manual do operador): não é falha de
  // elegibilidade — só falta o listing id local, resolvido via item_relations pelo orquestrador.
  // `FLEX_PRODUCT` (reason `catalog_convertible`, não documentado): o ML criou uma ficha `type:"flex"`
  // a partir do próprio item UP, que já vem `catalog_listing:true` e é a oferta dela — compete sem
  // opt-in. Medido em 2026-10-05 (MLB5322386919, MLB7736309520, MLB7731389424). Antes caía em
  // `nao_elegivel` e gerava alerta falso de "elegibilidade esgotada".
  if (elig.status === 'ALREADY_OPTED_IN' || elig.status === 'FLEX_PRODUCT') return 'ja_vinculado';
  if (podeTentarOptin(elig)) {
    if (!estado.catalogProductId) return 'sem_produto';
    // Trava de equivalência (ADR-0021 pós-incidente): só vincula a ficha equivalente. Sem avaliação
    // (busca sem ficha com o nosso GTIN) não há prova: o id salvo de uma rodada anterior podia ser de
    // uma ficha de outra cor (ADR-0228, incidente 18/12/2026).
    if (!equivalencia) return 'sem_produto';
    if (!equivalencia.ok) return 'ficha_divergente';
    return 'optin';
  }
  if (elig.status === 'FAMILY_DIFF') return 'family_diff';
  return 'nao_elegivel'; // status explícito do ML (NOT_ELIGIBLE etc.)
}

/** Converte um valor de comprimento do ML ("10 m", "10 cm", "150 mm", "1,5 m") para metros. */
export function normalizarComprimentoMetros(valueName: string | null): number | null {
  if (!valueName) return null;
  const m = valueName.trim().toLowerCase().match(/^([\d.,]+)\s*(mm|cm|m)$/);
  if (!m) return null;
  const num = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(num)) return null;
  const fator = m[2] === 'mm' ? 0.001 : m[2] === 'cm' ? 0.01 : 1;
  return num * fator;
}

/** Extrai id + atributos relevantes do 1º produto de `/products/search`. null se vazio. */
export function parseProdutoCatalogoBusca(json: unknown): AtributosFicha | null {
  const r = (json as { results?: Array<{ id?: string; domain_id?: string; attributes?: Array<{ id?: string; value_name?: string }> }> } | null)?.results?.[0];
  if (!r?.id) return null;
  const attr = (id: string): string | null =>
    r.attributes?.find((a) => a?.id === id)?.value_name ?? null;
  const unitsRaw = attr('UNITS_PER_PACK');
  const units = unitsRaw != null ? Number(unitsRaw) : null;
  return {
    id: r.id,
    saleFormat: attr('SALE_FORMAT'),
    unitsPerPack: units != null && Number.isFinite(units) ? units : null,
    lengthM: normalizarComprimentoMetros(attr('LENGTH')),
    domainId: typeof r.domain_id === 'string' ? r.domain_id : null,
    cor: attr('COLOR'),
  };
}

type ResultadoBusca = { id?: string; attributes?: Array<{ id?: string; value_name?: string | null; values?: Array<{ name?: string | null }> }> };

const soDigitos = (g: string): string => g.replace(/\D/g, '').replace(/^0+/, '');

/**
 * Fichas da busca que carregam o NOSSO GTIN no atributo `GTIN` (ADR-0228). A busca por
 * `product_identifier` do ML devolve fichas que não têm o GTIN pedido (medido: GTIN de fita 22 mm →
 * ficha de 15 mm; GTIN de uma cor → ficha de outra cor); confiar em `results[0]` ligou cores erradas.
 */
export function fichasComGtin(json: unknown, gtin: string): AtributosFicha[] {
  const alvo = soDigitos(gtin);
  if (!alvo) return [];
  const results = (json as { results?: ResultadoBusca[] } | null)?.results ?? [];
  return results.flatMap((r) => {
    const g = r.attributes?.find((a) => a?.id === 'GTIN');
    const valores = [g?.value_name, ...(g?.values ?? []).map((v) => v?.name)]
      .flatMap((v) => (v ?? '').split(/[,;|]+/))
      .map(soDigitos);
    if (!r.id || !valores.includes(alvo)) return [];
    const ficha = parseProdutoCatalogoBusca({ results: [r] });
    return ficha ? [{ ...ficha, gtinProvado: true }] : [];
  });
}

// Grafias da mesma cor vistas na conta (ADR-0228). Só o que foi medido; não é dicionário de cores.
const ALIAS_COR: Record<string, string> = { champagne: 'champanhe', bco: 'branco', turqueza: 'turquesa', dmasco: 'damasco' };
// Palavras que não dizem cor nenhuma: não servem de prova nem de divergência.
const SEM_SINAL_COR = new Set(['cor', 'de', 'do', 'da', 'e', 'ref', 'no', 'com', 'outra', 'outras', 'unica']);

function tokensCor(s: string): { codigos: Set<string>; palavras: Set<string> } {
  const t = s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z]+|\d+/g) ?? [];
  const codigos = new Set(t.filter((x) => /^\d+$/.test(x)).map((x) => x.replace(/^0+(?=\d)/, '')));
  const palavras = new Set(t.filter((x) => !/^\d/.test(x) && x.length > 1 && !SEM_SINAL_COR.has(x)).map((x) => ALIAS_COR[x] ?? x));
  return { codigos, palavras };
}

/**
 * A cor da ficha pode ser a da nossa variação? (ADR-0228). Reprova só com sinal positivo:
 *  - os dois com código numérico ("5807" × "2676") → os conjuntos de códigos precisam ser iguais;
 *  - sem código e ficha com GTIN provado → passa (o GTIN é a identidade; "Rosa" × "Goiaba");
 *  - sem código e sem prova → as palavras precisam ter interseção.
 * Cor ausente ou sem palavra útil ("Outra", "única") → não reprova.
 */
export function corCompativel(nossa: string | null | undefined, daFicha: string | null | undefined, gtinProvado: boolean): boolean {
  if (!nossa?.trim() || !daFicha?.trim()) return true;
  // Eixo de tamanho guardado em `variacoes.cor` ("TAM M") não é cor: nada a comparar (revisão r4).
  if (/^\s*tam(anho)?\b/i.test(nossa)) return true;
  const a = tokensCor(nossa);
  const b = tokensCor(daFicha);
  // Conjuntos IGUAIS: um número em comum ("linha 100") não prova a cor (revisão Codex r1).
  if (a.codigos.size > 0 && b.codigos.size > 0) {
    return a.codigos.size === b.codigos.size && [...a.codigos].every((c) => b.codigos.has(c));
  }
  if (gtinProvado) return true;
  if (a.palavras.size === 0 || b.palavras.size === 0) return true;
  return [...a.palavras].some((p) => b.palavras.has(p));
}

/**
 * Decide se a ficha de catálogo é equivalente ao nosso produto (1 unidade avulsa).
 * Conservador, mas só reprova com SINAL FORTE (evita falso-positivo em dado sujo):
 *  - kit: SALE_FORMAT ≠ "Unidade" OU UNITS_PER_PACK > 1;
 *  - metragem: ambos os comprimentos plausíveis (≥ 1 m) e fora da tolerância de ±25%.
 * WIDTH não entra (largura vem suja tanto no nosso item quanto nas fichas do ML).
 */
export function fichaEquivalente(ficha: AtributosFicha, esperado: EsperadoProduto): Equivalencia {
  // Domínio (incidente 2026-08-06): o opt-in de ficha de outro domínio é recusado pelo ML
  // (`400 catalog_product_id.invalid ... does not belong to domain`). Reprovar aqui evita o POST
  // inútil e, sobretudo, evita que o "conserto" pareça ser mudar a categoria do anúncio publicado
  // — o que re-dispara a moderação do ML e derrubou o Aquaphor por propriedade intelectual.
  // Só reprova com os DOIS domínios conhecidos: ausência de dado nunca bloqueia.
  if (ficha.domainId && esperado.domainId && ficha.domainId !== esperado.domainId) {
    return { ok: false, motivo: `dominio_${ficha.domainId}_vs_${esperado.domainId}` };
  }
  // A comparação é contra o que o NOSSO item declara; sem declaração, assume 1 unidade avulsa
  // (comportamento original — as fitas/linhas do incidente não enviam esses atributos). Isso
  // libera o kit legítimo (nosso Duo Pack 2un × ficha Kit/2un) sem afrouxar o caso do incidente.
  const unidadesNossas = esperado.unitsPerPack ?? 1;
  const unidadesFicha = ficha.unitsPerPack ?? 1;
  // Divergência de contagem em QUALQUER direção. O incidente VD MENTA (2026-06-15) era ficha de
  // kit × nossa unidade; o espelho apareceu com o kit vinculado que herda o GTIN da unidade
  // (ADR-0151 D-5 revisada): a ficha achada pelo GTIN é a da unidade avulsa, e vincular o kit de
  // 2un a ela engana o comprador do mesmo jeito. `null` dos dois lados = 1 unidade, como antes.
  if (unidadesFicha !== unidadesNossas) {
    const prefixo = unidadesFicha > 1 ? 'ficha_kit' : 'ficha';
    return { ok: false, motivo: `${prefixo}_${unidadesFicha}un_vs_${unidadesNossas}un` };
  }
  const fmt = ficha.saleFormat?.trim().toLowerCase();
  const fmtNosso = esperado.saleFormat?.trim().toLowerCase() ?? 'unidade';
  // Formato divergente também nos dois sentidos: em categoria que não expõe UNITS_PER_PACK, o
  // SALE_FORMAT é o único sinal de que o nosso item é pack e a ficha é da unidade.
  if (fmt && fmt !== fmtNosso) {
    return { ok: false, motivo: `ficha_formato_${fmt}` };
  }
  // Ficha sem SALE_FORMAT só reprova quando a contagem também não deu sinal (os dois lados em 1
  // unidade): com `UNITS_PER_PACK` batendo em >1, a equivalência do pack já está provada e exigir
  // o formato reprovaria o caso legítimo "nosso Duo Pack 2un × ficha Kit/2un sem SALE_FORMAT".
  if (!fmt && fmtNosso !== 'unidade' && unidadesNossas === 1) {
    return { ok: false, motivo: `ficha_sem_formato_vs_${fmtNosso}` };
  }
  const a = ficha.lengthM;
  const b = esperado.lengthM;
  if (a != null && b != null && a >= PISO_METRAGEM_M && b >= PISO_METRAGEM_M) {
    const razao = a / b;
    if (razao < RAZAO_MIN || razao > RAZAO_MAX) {
      return { ok: false, motivo: `metragem_divergente_${a}m_vs_${b}m` };
    }
  }
  // Cor (ADR-0228) por ÚLTIMO: ficha de outra cor vende o estoque da nossa cor pela cópia. Sendo o
  // último teste, motivo `cor_` garante que kit/formato/metragem já bateram — só a cor pode mudar
  // com a prova de GTIN, e uma busca que falha não esconde divergência de outro tipo (revisão r3).
  if (!corCompativel(esperado.cor, ficha.cor, ficha.gtinProvado === true)) {
    return { ok: false, motivo: `cor_${ficha.cor}_vs_${esperado.cor}` };
  }
  return { ok: true, motivo: null };
}

/**
 * `EsperadoProduto` PRÉ-publicação (spec 2026-08-22): não há item ML ainda, então a base de
 * comparação da trava anti-kit vem dos atributos que o próprio process-familia acabou de montar.
 * `domainId` fica deliberadamente null — a divergência de domínio é o SINAL da sugestão de
 * categoria, não motivo de reprova de equivalência.
 */
export function montarEsperadoPrePublicacao(
  atributos: Array<{ id: string; value_name?: string }>,
): EsperadoProduto {
  const val = (id: string) => atributos.find((a) => a.id === id)?.value_name ?? null;
  const unitsRaw = val('UNITS_PER_PACK');
  const units = unitsRaw != null ? Number(unitsRaw) : null;
  return {
    lengthM: normalizarComprimentoMetros(val('LENGTH')),
    unitsPerPack: units != null && Number.isFinite(units) ? units : null,
    saleFormat: val('SALE_FORMAT'),
    domainId: null,
  };
}

/**
 * Gate puro da sugestão de categoria pela ficha (spec 2026-08-22, estende ADR-0057): só sugere
 * quando os DOIS domínios são conhecidos e diferentes E a ficha passa na trava anti-kit.
 * Nunca aplicada sozinha (ADR-0054 Fase 2) — quem decide é o operador, no card.
 */
export function deveSugerirCategoriaPorFicha(
  ficha: AtributosFicha | null,
  esperado: EsperadoProduto,
  dominioCategoriaEscolhida: string | null,
): boolean {
  if (!ficha?.domainId || !dominioCategoriaEscolhida) return false;
  if (ficha.domainId === dominioCategoriaEscolhida) return false;
  // Defesa em profundidade: neutraliza domainId mesmo se o chamador vazar.
  return fichaEquivalente(ficha, { ...esperado, domainId: null }).ok;
}

export function montarBodyOptin(
  itemId: string,
  variationId: string | number,
  catalogProductId: string,
): { item_id: string; variation_id: number; catalog_product_id: string } {
  return { item_id: itemId, variation_id: Number(variationId), catalog_product_id: catalogProductId };
}

/**
 * Body do opt-in para um item User Products (SEM `variations[]`): o POST /items/catalog_listings
 * de um item sem variações NÃO leva `variation_id` — só `{item_id, catalog_product_id}` (validado
 * contra a doc oficial do ML). Distinto de `montarBodyOptin` (Legacy), que sempre leva variation_id.
 */
export function montarBodyOptinItem(
  itemId: string,
  catalogProductId: string,
): { item_id: string; catalog_product_id: string } {
  return { item_id: itemId, catalog_product_id: catalogProductId };
}

/**
 * Body do opt-in de uma linha de `variacoes`, escolhido pelo formato do `ml_variation_id`:
 * variação Legacy real tem id numérico; item PLANO (ADR-0084) guarda ali o próprio ml_item_id.
 * Sem essa distinção o item plano viraria `Number('MLB5001755829')` = NaN → `variation_id: null`.
 */
export function montarBodyOptinVariacao(
  itemId: string,
  variationId: string | number,
  catalogProductId: string,
): { item_id: string; variation_id?: number; catalog_product_id: string } {
  return /^\d+$/.test(String(variationId))
    ? montarBodyOptin(itemId, variationId, catalogProductId)
    : montarBodyOptinItem(itemId, catalogProductId);
}

/**
 * Elegibilidade de um anúncio Legacy indexada pela chave que `variacoes.ml_variation_id` guarda.
 * Item com `variations[]` → indexa por variation_id. Item PLANO (ADR-0084: categoria que exige
 * `family_name`, 1 SKU, sem sub-recurso `variations`) → o status vem na RAIZ do JSON e a variação
 * local guarda o próprio ml_item_id, então indexa por itemId. Sem isso, todo item plano caía em
 * `pendente` eterno: o mapa vinha vazio e `decidirAcaoCatalogo` lia "ainda computando" para sempre.
 */
export function indexarElegibilidadeAnuncio(body: unknown, itemId: string): Map<string, EligVar> {
  const m = indexarEligibility(body);
  if (m.size > 0) return m;
  const raiz = parseElegibilidadeItem(body, itemId);
  if (raiz) m.set(itemId, raiz);
  return m;
}

/** Indexa a resposta de `/catalog_listing_eligibility` por variation_id (string). */
export function indexarEligibility(body: unknown): Map<string, EligVar> {
  const vars = (body as { variations?: EligVar[] } | null)?.variations;
  const m = new Map<string, EligVar>();
  if (Array.isArray(vars)) {
    for (const v of vars) if (v?.id != null) m.set(String(v.id), v);
  }
  return m;
}

/**
 * Elegibilidade de um item SEM variações (User Products): `status`/`buy_box_eligible`/`reason`
 * vêm na RAIZ do JSON (o array `variations[]` vem vazio e NÃO deve ser indexado). Devolve o mesmo
 * shape `EligVar` do Legacy, com `id` = o próprio `itemId`. Sem `status` (ainda computando) →
 * undefined, tratado como `pendente` por `decidirAcaoCatalogo` (mesma semântica do Legacy).
 */
export function parseElegibilidadeItem(body: unknown, itemId: string): EligVar | undefined {
  const b = body as { status?: string | null; buy_box_eligible?: boolean | null; reason?: string | null; user_product_id?: string | null } | null;
  if (!b || !b.status) return undefined;
  const e: EligVar = { id: itemId, status: b.status, buy_box_eligible: b.buy_box_eligible ?? null, reason: b.reason ?? null };
  if (b.user_product_id) e.user_product_id = b.user_product_id;
  return e;
}

// ---- camada de rede (impura) — token/admin injetados; sem import acoplado ao Deno ----

async function mlGet(url: string, token: string): Promise<unknown | null> {
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!resp.ok) {
    console.warn(`ML GET ${resp.status}: ${url}`);
    return null;
  }
  return resp.json();
}

/**
 * Produto de catálogo exato por GTIN real, já com os atributos da ficha (a busca retorna
 * `attributes` inline — não custa chamada extra). GTIN ausente/3000* → null (validado: 1 resultado).
 */
export async function buscarProdutoCatalogoPorGtin(token: string, gtin: string | null): Promise<AtributosFicha | null> {
  if (gtinAusente(gtin)) return null;
  const json = await mlGet(
    `${API}/products/search?status=active&site_id=MLB&product_identifier=${encodeURIComponent(gtin!)}`,
    token,
  );
  return parseProdutoCatalogoBusca(json);
}

/** Fichas da busca por GTIN que PROVAM o nosso GTIN (ADR-0228). Base do opt-in; a sugestão de
 *  categoria segue em `buscarProdutoCatalogoPorGtin`, que não vincula nada. */
export async function buscarFichasCatalogoComGtin(token: string, gtin: string | null): Promise<AtributosFicha[] | null> {
  if (gtinAusente(gtin)) return [];
  // `null` = a leitura falhou (HTTP/rede): não é "sem ficha" — o chamador trata como pendente e não
  // limpa o id salvo (revisão Codex r1).
  try {
    const json = await mlGet(
      `${API}/products/search?status=active&site_id=MLB&product_identifier=${encodeURIComponent(gtin!)}`,
      token,
    );
    return json == null ? null : fichasComGtin(json, gtin!);
  } catch (e) {
    console.warn(`busca de ficha por GTIN falhou: ${(e as Error).message}`);
    return null;
  }
}

/**
 * Escolhe a ficha do opt-in entre as que provam o GTIN (ADR-0228). Uma equivalente → ela.
 * Nenhuma equivalente → a 1ª, com o motivo (vira `ficha_divergente`). Mais de uma → ambígua
 * (`ficha_divergente`): na dúvida, não vincula. Lista vazia → sem ficha (`sem_produto`).
 */
export function escolherFichaOptin(
  fichas: AtributosFicha[],
  esperado: EsperadoProduto,
): { ficha: AtributosFicha | null; equivalencia?: Equivalencia } {
  if (fichas.length === 0) return { ficha: null };
  const avaliadas = fichas.map((f) => ({ f, eq: fichaEquivalente(f, esperado) }));
  const ok = avaliadas.filter((a) => a.eq.ok);
  if (ok.length === 1) return { ficha: ok[0].f, equivalencia: ok[0].eq };
  if (ok.length > 1) return { ficha: ok[0].f, equivalencia: { ok: false, motivo: `fichas_ambiguas_${ok.map((a) => a.f.id).join(',')}`.slice(0, 200) } };
  return { ficha: avaliadas[0].f, equivalencia: avaliadas[0].eq };
}

export type ConferenciaVinculo =
  | { status: 'ok'; cpid: string }
  /** `incerta`: só a cor diverge, por grafia, sem código em conflito e sem prova de GTIN possível —
   *  o alerta pede para conferir, não manda encerrar (revisão r4). */
  | { status: 'divergente'; cpid: string; motivo: string; corFicha: string | null; ficha: AtributosFicha; incerta: boolean }
  | { status: 'sem_leitura' };

/**
 * Confere uma ficha já ligada (ADR-0228). `/products/{id}` não expõe GTIN, então a cor é o sinal; a
 * busca por GTIN entra só quando a cor reprova sem código, para provar que a ficha é a do nosso GTIN.
 * Qualquer leitura que falte → `sem_leitura` (o chamador conta pendente, nunca vincula às cegas).
 */
export async function conferirFicha(
  token: string,
  cpid: string,
  esperado: EsperadoProduto,
  gtin: string | null,
): Promise<ConferenciaVinculo> {
  const ficha = await buscarProdutoCatalogoPorId(token, cpid).catch(() => null);
  if (!ficha) return { status: 'sem_leitura' };
  let eq = fichaEquivalente(ficha, esperado);
  let avaliada = ficha;
  // Só consulta a busca quando a prova de GTIN pode mudar o resultado (códigos diferentes reprovam
  // de qualquer jeito): uma busca que falha não pode esconder divergência já provada (revisão r2).
  if (!eq.ok && eq.motivo?.startsWith('cor_') && corCompativel(esperado.cor, ficha.cor, true)) {
    const provadas = await buscarFichasCatalogoComGtin(token, gtin);
    if (provadas === null) return { status: 'sem_leitura' };
    if (provadas.some((f) => f.id === cpid)) {
      avaliada = { ...ficha, gtinProvado: true };
      eq = fichaEquivalente(avaliada, esperado);
    }
  }
  if (eq.ok) return { status: 'ok', cpid };
  const incerta = !!eq.motivo?.startsWith('cor_') && corCompativel(esperado.cor, ficha.cor, true);
  return { status: 'divergente', cpid, motivo: eq.motivo ?? 'ficha nao equivalente', corFicha: ficha.cor ?? null, ficha: avaliada, incerta };
}

/** Ficha ligada ao User Product da variação/item (`ALREADY_OPTED_IN`): UP → `catalog_product_id`. */
export async function conferirFichaVinculada(
  token: string,
  userProductId: string | null | undefined,
  esperado: EsperadoProduto,
  gtin: string | null,
): Promise<ConferenciaVinculo> {
  if (!userProductId) return { status: 'sem_leitura' };
  const up = await mlGet(`${API}/user-products/${encodeURIComponent(userProductId)}`, token).catch(() => null) as { catalog_product_id?: string | null } | null;
  if (!up?.catalog_product_id) return { status: 'sem_leitura' };
  return conferirFicha(token, up.catalog_product_id, esperado, gtin);
}

/** Ficha da cópia de catálogo já gravada (`catalog_listing_id`): a ficha vem do próprio item da cópia. */
export async function conferirCopiaCatalogo(
  token: string,
  listingId: string,
  esperado: EsperadoProduto,
  gtin: string | null,
  relacao: { itemId: string; variationId?: string | number | null },
): Promise<ConferenciaVinculo | { status: 'outra_relacao' }> {
  const j = await mlGet(`${API}/items/${encodeURIComponent(listingId)}?attributes=id,status,catalog_product_id,item_relations`, token).catch(() => null) as
    { status?: string; catalog_product_id?: string | null; item_relations?: Array<{ id?: string; variation_id?: number | string | null }> } | null;
  // Cópia encerrada (a remediação do incidente): o id gravado não vale mais; o fluxo normal decide
  // de novo, inclusive o opt-in na ficha certa (revisão r4).
  if (j?.status === 'closed') return { status: 'outra_relacao' };
  if (!j?.catalog_product_id) return { status: 'sem_leitura' };
  // A cópia gravada pode ser a de OUTRA variação (id antigo vindo de item_relations[0]): conferir a
  // ficha dela contra a nossa cor mandaria encerrar um anúncio legítimo (revisão r3). Relação vazia
  // não prova nada: segue para a conferência (revisão r4).
  const rels = j.item_relations ?? [];
  const nossa = rels.length === 0 || rels.some((r) => r?.id === relacao.itemId &&
    (relacao.variationId == null || String(r?.variation_id) === String(relacao.variationId)));
  if (!nossa) return { status: 'outra_relacao' };
  return conferirFicha(token, j.catalog_product_id, esperado, gtin);
}

/** Texto do `catalog_erro` de um vínculo existente que diverge (o operador lê no alerta). */
export function mensagemVinculoDivergente(c: { cpid: string; motivo: string; corFicha: string | null; incerta?: boolean }, nossaCor: string | null | undefined): string {
  return (c.motivo.startsWith('cor_')
    ? c.incerta
      ? `ficha ${c.cpid} ligada no ML diz cor "${c.corFicha}", a variação é "${nossaCor}" — sem confirmação pelo GTIN, confira a ficha`
      : `ficha ${c.cpid} ligada no ML é da cor "${c.corFicha}", a variação é "${nossaCor}"`
    : `ficha ${c.cpid} ligada no ML diverge: ${c.motivo}`).slice(0, 300);
}

export interface FichaBusca { nome: string; domainId: string; }

export function parseFichasBusca(json: unknown): FichaBusca[] {
  const results = (json as { results?: Array<{ name?: unknown; domain_id?: unknown }> } | null)?.results ?? [];
  return results.flatMap((r) =>
    typeof r.name === 'string' && typeof r.domain_id === 'string' ? [{ nome: r.name, domainId: r.domain_id }] : []);
}

/** Fichas de catálogo por texto. Serve só de pista de categoria: nunca para contar concorrentes (ADR-0014). */
export async function buscarFichasCatalogoPorTexto(token: string, nome: string): Promise<FichaBusca[]> {
  return parseFichasBusca(await mlGet(`${API}/products/search?status=active&site_id=MLB&q=${encodeURIComponent(nome)}`, token));
}

/** Lê o comprimento (LENGTH) do NOSSO item publicado — base de comparação da trava de metragem. */
export async function buscarEsperadoDoItem(token: string, itemId: string): Promise<EsperadoProduto> {
  const json = await mlGet(`${API}/items/${itemId}?include_attributes=all`, token);
  // HTTP que falha não é "item sem atributos": lança e o chamador degrada ou adia (revisão Codex r1).
  if (json == null) throw new Error(`leitura do item ${itemId} falhou`);
  // 200 sem a lista de atributos é leitura incompleta, não "item sem metragem" (ADR-0229, Codex r3).
  if (!Array.isArray((json as { attributes?: unknown }).attributes)) throw new Error(`item ${itemId} sem atributos na leitura`);
  return parseEsperadoItem(json);
}

/**
 * Item que o PRÓPRIO ML criou como anúncio de catálogo (sem opt-in nosso): `catalog_listing` e
 * `catalog_product_id` já vêm no item. Caso real (lote Hairfly, 27/10): ficha `flex` que
 * /products/search não acha. Uma leitura só (item + atributos). Falha de leitura ou item que não
 * é de catálogo → null, e o chamador segue o fluxo antigo — nunca compara com dado faltando.
 */
export async function lerCatalogoAutomatico(
  token: string, itemId: string,
): Promise<{ cpid: string; esperado: EsperadoProduto } | null> {
  const json = await mlGet(`${API}/items/${itemId}?include_attributes=all`, token);
  const item = json as { catalog_listing?: boolean; catalog_product_id?: string | null } | null;
  if (item?.catalog_listing !== true || !item.catalog_product_id) return null;
  return { cpid: item.catalog_product_id, esperado: parseEsperadoItem(json) };
}

/** Ficha de catálogo pelo id (`/products/{id}`), no mesmo formato da busca. null se a leitura falhar. */
export async function buscarProdutoCatalogoPorId(token: string, cpid: string): Promise<AtributosFicha | null> {
  const json = await mlGet(`${API}/products/${encodeURIComponent(cpid)}`, token);
  // Sem a lista de atributos a leitura está incompleta: null (o chamador trata como sem leitura).
  const p = json as { id?: string; attributes?: unknown } | null;
  return p?.id && Array.isArray(p.attributes) ? parseProdutoCatalogoBusca({ results: [json] }) : null;
}

/** "Kit, 2 unidades" / "Unidade, 1 unidade" — o que a ficha e o anúncio dizem, para o alerta. */
export function descreverFormato(saleFormat: string | null | undefined, unidades: number | null | undefined): string {
  const n = unidades ?? 1;
  return `${saleFormat ?? 'Unidade'}, ${n} ${n === 1 ? 'unidade' : 'unidades'}`;
}

export function parseEsperadoItem(json: unknown): EsperadoProduto {
  const item = json as { domain_id?: string; attributes?: Array<{ id?: string; value_name?: string }> } | null;
  const attrs = item?.attributes;
  const attr = (id: string) => attrs?.find((a) => a?.id === id)?.value_name ?? null;
  const units = attr('UNITS_PER_PACK');
  const unitsNum = units != null ? Number(units) : null;
  return {
    lengthM: normalizarComprimentoMetros(attr('LENGTH')),
    unitsPerPack: unitsNum != null && Number.isFinite(unitsNum) ? unitsNum : null,
    saleFormat: attr('SALE_FORMAT'),
    domainId: typeof item?.domain_id === 'string' ? item.domain_id : null,
  };
}

/**
 * Anúncio de catálogo já relacionado a este item (`item_relations`), usado quando a elegibilidade
 * volta `ALREADY_OPTED_IN` e o listing id não está persistido localmente. null se não houver.
 * Com `variationId` (Legacy com variações), só devolve a cópia cuja própria relação aponta para
 * {este item, esta variação}: `item_relations[0]` podia ser a cópia de OUTRA cor (revisão Codex r1),
 * e o faturamento resolve SKU/EAN pela cópia gravada. Sem `variationId` (plano/UP), só com 1 relação.
 */
export async function buscarCatalogListingRelacionado(
  token: string, itemId: string, variationId?: string | number | null,
  cache: Map<string, unknown> = new Map(),
): Promise<string | null> {
  // Cache por rodada: N variações do mesmo pai não releem as mesmas cópias (revisão r2).
  const ler = async (id: string) => {
    if (!cache.has(id)) cache.set(id, await mlGet(`${API}/items/${id}?attributes=id,item_relations`, token));
    return cache.get(id);
  };
  // Dado opcional (revisão r3): falha de leitura → null, nunca derruba a decisão já tomada.
  try {
  const json = await ler(itemId);
  const rels = ((json as { item_relations?: Array<{ id?: string }> } | null)?.item_relations ?? [])
    .map((r) => r?.id).filter((id): id is string => typeof id === 'string');
  if (variationId == null) return rels.length === 1 ? rels[0] : null;
  for (const rel of rels) {
    const copia = await ler(rel) as { item_relations?: Array<{ id?: string; variation_id?: number | string | null }> } | null;
    if (copia?.item_relations?.some((r) => r?.id === itemId && String(r?.variation_id) === String(variationId))) return rel;
  }
  return null;
  } catch (e) {
    console.warn(`cópia de catálogo de ${itemId} não identificada: ${(e as Error).message}`);
    return null;
  }
}

export async function buscarElegibilidadeCatalogo(token: string, itemId: string): Promise<Map<string, EligVar>> {
  const json = await mlGet(`${API}/items/${itemId}/catalog_listing_eligibility`, token);
  return indexarElegibilidadeAnuncio(json, itemId);
}

/** Elegibilidade de UM item UP (sem variações): mesmo GET, lido da raiz (ver parseElegibilidadeItem). */
export async function buscarElegibilidadeItem(token: string, itemId: string): Promise<EligVar | undefined> {
  const json = await mlGet(`${API}/items/${itemId}/catalog_listing_eligibility`, token);
  return parseElegibilidadeItem(json, itemId);
}

export interface CategoriaFicha { categoriaId: string | null; vendedores: number; }

/**
 * Categoria real onde os itens de uma ficha competem (`GET /products/{id}/items`). Contrato
 * confirmado com token real (2026-08-22): `results[].category_id` (MLB19462147 → 7 itens, todos
 * MLB1262). Reusa `parseItensProduto` (concorrência/ADR-0014) — mesmo endpoint, mesmo parse.
 * Ficha sem itens → categoriaId null (sem sugestão). Rede/4xx → null.
 */
export async function buscarCategoriaFicha(token: string, fichaId: string): Promise<CategoriaFicha | null> {
  const json = await mlGet(`${API}/products/${encodeURIComponent(fichaId)}/items`, token);
  if (!json) return null;
  const ofertas = parseItensProduto(json);
  return { categoriaId: ofertas.category_id, vendedores: ofertas.vendedores };
}

export interface OptinResultado { status: number; catalogListingId?: string; erro?: string; }

/**
 * Mensagem útil de um 4xx do opt-in. O `message` do ML é genérico ("Validation error") — o motivo
 * real vive em `cause[].message` (ex.: "MLB25749603 does not belong to domain
 * MLB-BODY_SKIN_CARE_PRODUCTS"). Sem isso, `catalog_erro` guardava um texto que não diagnostica nada.
 */
export function detalharErroOptin(json: unknown): string {
  const b = json as { message?: string; cause?: Array<{ message?: string; code?: string }> } | null;
  const causas = (b?.cause ?? [])
    .map((c) => c?.message ?? c?.code)
    .filter((m): m is string => !!m);
  if (causas.length > 0) return causas.join('; ');
  return b?.message ?? JSON.stringify(json);
}

/** Opt-in recusado porque o item ML ainda está em moderação — retentável pelo backoff de `nao_elegivel`. */
export function optinErroRetentavel(erro: string | null | undefined): boolean {
  if (!erro) return false;
  return /under_review/i.test(erro);
}

/**
 * Opt-in no catálogo. 4xx → retorna erro (não lança); o chamador persiste sem derrubar o anúncio.
 * `variation_id` é opcional: item Legacy (com variações) sempre o envia via `montarBodyOptin`; item
 * User Products (sem variações) omite via `montarBodyOptinItem` — mesmo endpoint, mesmo tratamento.
 */
export async function optinCatalogo(
  token: string,
  body: { item_id: string; variation_id?: number; catalog_product_id: string },
): Promise<OptinResultado> {
  const resp = await fetch(`${API}/items/catalog_listings`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    return { status: resp.status, erro: `(${resp.status}) ${detalharErroOptin(json)}`.slice(0, 300) };
  }
  const id = (json as { id?: unknown })?.id;
  return { status: resp.status, catalogListingId: typeof id === 'string' ? id : undefined };
}

// ---- orquestrador (impuro) ----

export interface VarCatalogoRow {
  id: string;
  codigo: string;
  gtin: string | null;
  ml_variation_id: string | null;
  catalog_product_id: string | null;
  catalog_listing_id: string | null;
  /** `variacoes.cor` — confrontada com o `COLOR` da ficha (ADR-0228). */
  cor?: string | null;
  /** Status gravado: só regrava a cópia confirmada quando ele muda (ADR-0228). */
  catalog_status?: string | null;
  catalog_erro?: string | null;
}

export interface ResumoCatalogo {
  vinculado: number; sem_produto: number; family_diff: number; nao_elegivel: number; pendente: number; erro: number; pulou: number; ficha_divergente: number;
  sem_variation_id: number; // estrutural: não é um novo catalog_status; a linha segue como nao_elegivel
  /** Itens que o ML ligou sozinho a uma ficha que diverge do anúncio (só UP). Fora de
   *  `ficha_divergente` de propósito: o alerta e a ação são outros (corrigir o anúncio, não opt-in). */
  auto_divergentes?: AutoDivergente[];
  /** Cópia de catálogo JÁ existente ligada a ficha que diverge (ADR-0228): a ação é encerrar a cópia,
   *  não publicar no catálogo — por isso fica fora de `ficha_divergente` e tem alerta próprio. */
  vinculos_divergentes?: VinculoDivergente[];
}

export interface AutoDivergente { item: string; catalogo: string; ficha: string; anuncio: string }
/** `sku`: código da variação/item; `copia`: anúncio de catálogo quando conhecido. */
export interface VinculoDivergente {
  sku: string; cor: string | null; catalogo: string; corFicha: string | null; motivo: string; copia: string | null;
  /** false = este mesmo vínculo divergente já estava gravado (mesma mensagem): não realerta (dedupe). */
  novo: boolean;
  /** Só a grafia da cor diverge, sem prova possível: o alerta pede para conferir (revisão r4). */
  incerta: boolean;
}

/**
 * Decide se deve alertar o operador sobre variações sem ficha de catálogo equivalente (ADR-0036).
 * Alerta quando sobrou variação sem ficha, com elegibilidade esgotada ou ainda sem resposta do ML —
 * nenhuma delas compete, e o ML pausa o anúncio depois.
 *
 * A garantia de "1 alerta por publicação" (ADR-0036) NÃO mora aqui: ela vive no gate do worker,
 * que só avalia esta função quando a rodada finaliza. Rodadas intermediárias reagendam e nunca
 * chegam a alertar. Por isso `pendente` residual passou a contar — antes, exigir `pendente === 0`
 * fazia a família congelada nunca alertar (93 famílias em produção, spec 2026-08-12).
 */
export function deveAlertarCatalogoNoMatch(resumo: ResumoCatalogo): boolean {
  return resumo.ficha_divergente > 0 || resumo.sem_produto > 0 ||
    resumo.nao_elegivel > 0 || resumo.sem_variation_id > 0 || resumo.pendente > 0;
}

export function decidirMotivoAlertaCatalogo(
  resumo: ResumoCatalogo,
): 'elegibilidade_esgotada' | 'sem_variation_id' | 'elegibilidade_nao_resolvida' | undefined {
  if (resumo.ficha_divergente > 0 || resumo.sem_produto > 0) return undefined;
  if (resumo.pendente > 0) return 'elegibilidade_nao_resolvida';
  if (resumo.sem_variation_id > 0 && resumo.nao_elegivel === 0) return 'sem_variation_id';
  if (resumo.nao_elegivel + resumo.sem_variation_id > 0) return 'elegibilidade_esgotada';
  return undefined;
}

// Retry limitado quando a elegibilidade volta nao_elegivel (ADR-0021 addendum, incidente
// 2026-07-15). Casos de conteúdo/estruturais não reagendam: esperar não muda o dado.
export const CATALOGO_BACKOFF_SEGUNDOS = [3600, 21600, 86400, 172800]; // 1h, 6h, 24h, 48h
export const CATALOGO_MAX_TENTATIVAS = CATALOGO_BACKOFF_SEGUNDOS.length + 1;

export function normalizarTentativaCatalogo(tentativa: number): number {
  return Number.isInteger(tentativa) && tentativa >= 1 && tentativa <= CATALOGO_MAX_TENTATIVAS
    ? tentativa
    : 1;
}

export type ResultadoRodadaCatalogo =
  | { acao: 'reagendar'; delaySegundos: number; proximaTentativa: number }
  | { acao: 'finalizar'; deveAlertar: boolean };

/**
 * Decide uma única ação por rodada. `pendente` (elegibilidade ainda não computada) e
 * `nao_elegivel` (transitório do ML) compartilham o MESMO orçamento de tentativas do backoff
 * longo (1h/6h/24h/48h). Antes, `pendente` dependia só do retry curto do QStash (minutos) e
 * congelava para sempre ao esgotar — 93 famílias em produção (spec 2026-08-12). Na última
 * tentativa, finaliza e reporta o que sobrou como está (sem reetiquetar).
 */
export function decidirResultadoRodadaCatalogo(
  resumo: ResumoCatalogo,
  tentativaAtual: number,
): ResultadoRodadaCatalogo {
  tentativaAtual = normalizarTentativaCatalogo(tentativaAtual);
  if ((resumo.pendente > 0 || resumo.nao_elegivel > 0) && tentativaAtual < CATALOGO_MAX_TENTATIVAS) {
    const idx = tentativaAtual - 1;
    return { acao: 'reagendar', delaySegundos: CATALOGO_BACKOFF_SEGUNDOS[idx], proximaTentativa: tentativaAtual + 1 };
  }
  return { acao: 'finalizar', deveAlertar: deveAlertarCatalogoNoMatch(resumo) };
}

type DbLike = {
  from(table: string): {
    update(v: Record<string, unknown>): { eq(col: string, val: unknown): PromiseLike<{ error: { message: string } | null }> };
  };
};

/**
 * Vincula as variações de um anúncio já publicado ao catálogo (best-effort, ADR-0021).
 * Idempotente: variações com `catalog_listing_id` são puladas; relê a elegibilidade a cada
 * execução. Erros por variação não lançam — o chamador roda isto após o item já estar
 * persistido, então um retry posterior reentra só no que falta. Não busca produto por GTIN
 * para variações não elegíveis (evita chamadas inúteis em anúncios FAMILY_DIFF inteiros).
 *
 * Exceção deliberada: a falha do GET de elegibilidade (pré-loop) LANÇA, porque "não perguntei"
 * não é um estado do anúncio — engolir a exceção finalizaria a rodada em silêncio.
 */
export async function vincularVariacoesCatalogo(
  token: string,
  admin: DbLike,
  itemId: string,
  variacoes: VarCatalogoRow[],
): Promise<ResumoCatalogo> {
  const resumo: ResumoCatalogo = { vinculado: 0, sem_produto: 0, family_diff: 0, nao_elegivel: 0, pendente: 0, erro: 0, pulou: 0, ficha_divergente: 0, sem_variation_id: 0 };
  const setVar = (id: string, values: Record<string, unknown>) =>
    admin.from('variacoes').update(values).eq('id', id);

  // Falha de LEITURA da elegibilidade propaga (spec 2026-08-12 §1.2): "não perguntei" não pode
  // virar rodada finalizada — o resumo zerado cairia em `finalizar` sem alerta. O worker devolve
  // 500 e o QStash retenta.
  const elig = await buscarElegibilidadeCatalogo(token, itemId);
  const relacoes = new Map<string, unknown>();
  // Dedupe pela MENSAGEM gravada, que só o vínculo existente escreve: a recusa de opt-in grava o mesmo
  // status+ficha e não pode silenciar a cópia que o operador criar depois nessa ficha (revisão r4).
  const divergente = (v: VarCatalogoRow, c: { cpid: string; motivo: string; corFicha: string | null; incerta: boolean }, copia: string | null) => {
    const erro = mensagemVinculoDivergente(c, v.cor);
    const novo = !(v.catalog_status === 'ficha_divergente' && v.catalog_erro === erro);
    (resumo.vinculos_divergentes ??= []).push({ sku: v.codigo, cor: v.cor ?? null, catalogo: c.cpid, corFicha: c.corFicha, motivo: c.motivo, copia, novo, incerta: c.incerta });
    return setVar(v.id, { catalog_status: 'ficha_divergente', catalog_product_id: c.cpid, catalog_erro: erro });
  };

  // Base de comparação da trava de metragem (1 leitura por item). Se falhar, degrada para só
  // a trava anti-kit (esperado.lengthM = null → metragem não é avaliada).
  let esperado: EsperadoProduto = { lengthM: null };
  let esperadoLido = false;
  try { esperado = await buscarEsperadoDoItem(token, itemId); esperadoLido = true; }
  catch (e) { console.warn(`atributos do item ${itemId} indisponíveis p/ trava de metragem: ${(e as Error).message}`); }

  for (const v of variacoes) {
    try {
      const esperadoVar: EsperadoProduto = { ...esperado, cor: v.cor ?? null };
      if (!v.catalog_listing_id && !v.ml_variation_id) { resumo.sem_variation_id++; await setVar(v.id, { catalog_status: 'nao_elegivel' }); continue; }
      // Sem os atributos do anúncio não há base para nenhuma decisão (kit/metragem): pendente, nunca
      // opt-in nem aceite de vínculo às cegas (revisão r2).
      if (!esperadoLido) { resumo.pendente++; continue; }
      // Cópia já gravada: nunca refaz o POST, mas confere a ficha dela (ADR-0228, revisão Codex r1) —
      // só se a cópia aponta para {este item, esta variação}; id de outra variação é limpo (r3).
      let listing = v.catalog_listing_id;
      if (listing) {
        const plano = !/^\d+$/.test(String(v.ml_variation_id ?? ''));
        const c = await conferirCopiaCatalogo(token, listing, esperadoVar, v.gtin, { itemId, variationId: plano ? null : v.ml_variation_id });
        if (c.status === 'outra_relacao') {
          await setVar(v.id, { catalog_listing_id: null });
          listing = null;
        } else {
          if (c.status === 'divergente') await divergente(v, c, listing);
          else if (c.status === 'sem_leitura') resumo.pendente++;
          else {
            resumo.pulou++;
            if (v.catalog_status !== 'vinculado' || v.catalog_product_id !== c.cpid) {
              await setVar(v.id, { catalog_status: 'vinculado', catalog_product_id: c.cpid, catalog_erro: null });
            }
          }
          continue;
        }
      }
      if (!v.ml_variation_id) { resumo.sem_variation_id++; await setVar(v.id, { catalog_status: 'nao_elegivel' }); continue; }

      const e = elig.get(String(v.ml_variation_id));
      const ready = podeTentarOptin(e);

      // Re-busca a ficha por GTIN quando elegível — o opt-in não confia no catalog_product_id salvo,
      // e só aceita ficha que PROVA o nosso GTIN e não diverge na cor (ADR-0228). Sem ficha provada,
      // limpa o id salvo: ele podia ser de outra cor (incidente 18/12/2026). Busca que FALHA não é
      // "sem ficha": fica pendente e o id salvo fica como está.
      let cpid = v.catalog_product_id;
      let equivalencia: Equivalencia | undefined;
      if (ready) {
        const fichas = await buscarFichasCatalogoComGtin(token, v.gtin);
        if (fichas === null) { resumo.pendente++; continue; }
        const escolha = escolherFichaOptin(fichas, esperadoVar);
        const novo = escolha.ficha?.id ?? null;
        if (novo !== cpid) { cpid = novo; await setVar(v.id, { catalog_product_id: cpid }); }
        equivalencia = escolha.equivalencia;
      }

      const acao = decidirAcaoCatalogo({ catalogListingId: listing, catalogProductId: cpid }, e, equivalencia);
      if (acao === 'optin') {
        const r = await optinCatalogo(token, montarBodyOptinVariacao(itemId, v.ml_variation_id, cpid!));
        if (r.erro) {
          if (optinErroRetentavel(r.erro)) {
            resumo.nao_elegivel++;
            await setVar(v.id, { catalog_status: 'nao_elegivel', catalog_erro: r.erro });
          } else {
            resumo.erro++;
            await setVar(v.id, { catalog_status: 'erro', catalog_erro: r.erro });
          }
        } else {
          resumo.vinculado++;
          await setVar(v.id, { catalog_status: 'vinculado', catalog_listing_id: r.catalogListingId ?? null, catalog_erro: null });
        }
      } else if (acao === 'ja_vinculado') {
        const plano = /^\d+$/.test(String(v.ml_variation_id)) ? null : itemId;
        const c = await conferirJaVinculado(token, e, plano, esperadoVar, v.gtin);
        if (c?.status === 'divergente') {
          await divergente(v, c, await buscarCatalogListingRelacionado(token, itemId, plano ? null : v.ml_variation_id, relacoes));
        } else if (c?.status === 'sem_leitura') {
          // "Não consegui ler" não é estado da variação: conta pendente (retentável) sem persistir.
          resumo.pendente++;
        } else {
          resumo.vinculado++;
          await setVar(v.id, {
            catalog_status: 'vinculado',
            ...(c?.status === 'ok' ? { catalog_product_id: c.cpid } : {}),
            catalog_listing_id: await buscarCatalogListingRelacionado(token, itemId, plano ? null : v.ml_variation_id, relacoes),
            catalog_erro: null,
          });
        }
      } else if (acao === 'ficha_divergente') {
        resumo.ficha_divergente++;
        await setVar(v.id, { catalog_status: 'ficha_divergente', catalog_erro: (equivalencia?.motivo ?? 'ficha nao equivalente').slice(0, 300) });
      } else {
        // acao ∈ {sem_produto, family_diff, nao_elegivel, pendente} — todas são chaves do resumo.
        resumo[acao as 'sem_produto' | 'family_diff' | 'nao_elegivel' | 'pendente']++;
        await setVar(v.id, { catalog_status: acao });
      }
    } catch (err) {
      resumo.erro++;
      try { await setVar(v.id, { catalog_status: 'erro', catalog_erro: String((err as Error).message).slice(0, 300) }); } catch { /* ignora */ }
    }
  }
  return resumo;
}

// ---- orquestrador User Products (ADR-0088 Fase 2) ----

/**
 * Item técnico UP a vincular ao catálogo. Cada cor é seu PRÓPRIO item ML (não uma variação),
 * então a ancoragem é `item_externo_id` (não `ml_variation_id`). `gtin` já vem resolvido pelo
 * chamador (join com `variacoes` por variacao_id/sku); null → não há como achar a ficha.
 */
export interface ItemCatalogoRow {
  id: string;                       // anuncios_externos_itens.id (linha filha a persistir)
  item_externo_id: string | null;   // ml item id da cor; null se ainda não existe no ML
  gtin: string | null;
  catalog_product_id: string | null;
  catalog_listing_id: string | null;
  /** Cor da variação do item (join com `variacoes`) — confrontada com o `COLOR` da ficha (ADR-0228). */
  cor?: string | null;
  sku?: string;
  catalog_status?: string | null;
  catalog_erro?: string | null;
  /** true = nenhuma linha de `variacoes` casou com o filho: sem GTIN/cor não há base para a trava. */
  sem_variacao_local?: boolean;
}

/** User Product de um item sem variações (plano), quando a elegibilidade não o trouxe. */
async function lerUserProductDoItem(token: string, itemId: string): Promise<string | null> {
  const j = await mlGet(`${API}/items/${itemId}?attributes=id,user_product_id`, token) as { user_product_id?: string | null } | null;
  return j?.user_product_id ?? null;
}

/**
 * Confere o vínculo de `ALREADY_OPTED_IN` (ADR-0228). `FLEX_PRODUCT` → null (a ficha nasce do nosso
 * próprio item, não tem como ser de outra cor). `upDoItem`: User Product já lido (UP); senão, item
 * plano a ler. Exceção de rede → `sem_leitura`.
 */
async function conferirJaVinculado(
  token: string,
  elig: EligVar | undefined,
  itemSemVariacao: string | null,
  esperado: EsperadoProduto | null,
  gtin: string | null,
  upDoItem?: string | null,
): Promise<ConferenciaVinculo | null> {
  if (elig?.status !== 'ALREADY_OPTED_IN') return null;
  if (!esperado) return { status: 'sem_leitura' };
  try {
    const up = elig.user_product_id ?? upDoItem ?? (itemSemVariacao ? await lerUserProductDoItem(token, itemSemVariacao) : null);
    return await conferirFichaVinculada(token, up, esperado, gtin);
  } catch (e) {
    console.warn(`conferência da ficha vinculada falhou: ${(e as Error).message}`);
    return { status: 'sem_leitura' };
  }
}

type ItemUPLido = { catalog_listing?: boolean; catalog_product_id?: string | null; user_product_id?: string | null };

/** "a ficha diz X, o anúncio diz Y" do alerta do catálogo automático (cor ou formato). */
function comparativoAuto(c: { motivo: string; ficha: AtributosFicha; incerta: boolean }, esperado: EsperadoProduto): { ficha: string; anuncio: string } {
  return c.motivo.startsWith('cor_')
    ? { ficha: `cor "${c.ficha.cor}"${c.incerta ? ' (sem confirmação pelo GTIN — confira)' : ''}`, anuncio: `cor "${esperado.cor}"` }
    : { ficha: descreverFormato(c.ficha.saleFormat, c.ficha.unitsPerPack), anuncio: descreverFormato(esperado.saleFormat, esperado.unitsPerPack) };
}

/**
 * Vincula os ITENS filhos UP de uma família ao catálogo (best-effort, ADR-0021/0088). Mesma lógica
 * de `vincularVariacoesCatalogo`, mas iterando ITENS (não variações) e persistindo em
 * `anuncios_externos_itens`. Diferença estrutural: cada cor é um item ML separado, então há 1 GET
 * de elegibilidade POR item (não 1 GET indexado que cobre todas as variações). Reusa a decisão pura
 * (`decidirAcaoCatalogo`), a trava de equivalência (`fichaEquivalente`) e o opt-in (`optinCatalogo`).
 */
export async function vincularItensCatalogoUP(
  token: string,
  admin: DbLike,
  filhos: ItemCatalogoRow[],
): Promise<ResumoCatalogo> {
  const resumo: ResumoCatalogo = { vinculado: 0, sem_produto: 0, family_diff: 0, nao_elegivel: 0, pendente: 0, erro: 0, pulou: 0, ficha_divergente: 0, sem_variation_id: 0 };
  // Lança se o UPDATE falhar (revisão v2, achado ALTA #2): sem isso, uma falha de persistência
  // depois de um opt-in remoto bem-sucedido contava como sucesso, e a próxima rodada repetia um
  // POST não-idempotente porque catalog_listing_id nunca foi salvo. O throw cai no catch abaixo,
  // que já soma resumo.erro e tenta registrar o erro (best-effort, ignora falha dupla).
  const setItem = async (id: string, values: Record<string, unknown>) => {
    const { error } = await admin.from('anuncios_externos_itens').update(values).eq('id', id);
    if (error) throw new Error(`persistir catálogo (item ${id}): ${error.message}`);
  };

  const divergenteUP = (f: ItemCatalogoRow, c: { cpid: string; motivo: string; corFicha: string | null; incerta: boolean }, copia: string | null) => {
    const erro = mensagemVinculoDivergente(c, f.cor);
    const novo = !(f.catalog_status === 'ficha_divergente' && f.catalog_erro === erro);
    (resumo.vinculos_divergentes ??= []).push({ sku: f.sku ?? f.item_externo_id ?? f.id, cor: f.cor ?? null, catalogo: c.cpid, corFicha: c.corFicha, motivo: c.motivo, copia, novo, incerta: c.incerta });
    return setItem(f.id, { catalog_status: 'ficha_divergente', catalog_product_id: c.cpid, catalog_erro: erro });
  };

  for (const f of filhos) {
    try {
      // Item ainda não existe no ML: transitório (a saga ainda está criando), não é "sem
      // variação" — não há variação no modelo UP. Conta como pendente (retentável); a fila
      // reagenda. Nada a persistir ainda (revisão v2, achado MÉDIA — a mensagem antiga de alerta
      // falava em "identificador de variação", que não existe nesse modelo).
      if (!f.item_externo_id) { resumo.pendente++; continue; }
      // Sem a variação local, GTIN e cor viriam nulos e a trava de cor não valeria (revisão r3).
      if (f.sem_variacao_local) { resumo.pendente++; continue; }
      const itemId = f.item_externo_id;

      // UMA leitura do item serve para tudo (ADR-0228): atributos (kit/metragem), User Product e se o
      // ML já o criou como anúncio de catálogo. Falha → pendente, nunca decisão às cegas.
      const item = await mlGet(`${API}/items/${itemId}?include_attributes=all`, token)
        .catch((e) => { console.warn(`leitura do item ${itemId} falhou: ${(e as Error).message}`); return null; }) as ItemUPLido | null;
      if (!item) { resumo.pendente++; continue; }
      const esperado: EsperadoProduto = { ...parseEsperadoItem(item), cor: f.cor ?? null };

      // Cópia já gravada (outro MLB): nunca refaz o POST, mas confere a ficha (ADR-0228). Quando o
      // MLB gravado é o PRÓPRIO item (catálogo automático), quem confere é o bloco abaixo — com o
      // alerta de "corrigir o anúncio", não o de "encerrar a cópia" (revisão r3).
      let listing = f.catalog_listing_id;
      if (listing && listing !== itemId) {
        const c = await conferirCopiaCatalogo(token, listing, esperado, f.gtin, { itemId });
        if (c.status === 'outra_relacao') {
          await setItem(f.id, { catalog_listing_id: null });
          listing = null;
        } else {
          if (c.status === 'divergente') await divergenteUP(f, c, listing);
          else if (c.status === 'sem_leitura') resumo.pendente++;
          else {
            resumo.pulou++;
            if (f.catalog_status !== 'vinculado' || f.catalog_product_id !== c.cpid) {
              await setItem(f.id, { catalog_status: 'vinculado', catalog_product_id: c.cpid, catalog_erro: null });
            }
          }
          continue;
        }
      } else if (listing === itemId && !(item.catalog_listing === true && item.catalog_product_id)) {
        // O próprio item deixou de ser de catálogo: o id gravado ficou velho.
        await setItem(f.id, { catalog_listing_id: null });
        listing = null;
      }

      // O ML pode criar o item JÁ como anúncio de catálogo, ligado a uma ficha que a busca por GTIN
      // não acha (lote Hairfly, 27/10: ficha `flex` Kit/2 × anúncio Unidade/1, página "indisponível").
      // Mesma conferência dos vínculos existentes: kit/metragem + cor com prova de GTIN (ADR-0228).
      if (item.catalog_listing === true && item.catalog_product_id) {
        const c = await conferirFicha(token, item.catalog_product_id, esperado, f.gtin);
        if (c.status === 'ok') {
          if (f.catalog_status !== 'vinculado' || f.catalog_product_id !== c.cpid || listing !== itemId) {
            await setItem(f.id, { catalog_status: 'vinculado', catalog_product_id: c.cpid, catalog_listing_id: itemId, catalog_erro: null });
          }
          resumo.vinculado++;
        } else if (c.status === 'divergente') {
          const { ficha, anuncio } = comparativoAuto(c, esperado);
          await setItem(f.id, {
            catalog_status: 'ficha_divergente', catalog_product_id: c.cpid,
            catalog_erro: `catálogo automático do ML: a ficha diz ${ficha}, o anúncio diz ${anuncio}`.slice(0, 300),
          });
          (resumo.auto_divergentes ??= []).push({ item: itemId, catalogo: c.cpid, ficha, anuncio });
        } else resumo.pendente++;
        continue;
      }

      // Falha de LEITURA não é estado do item (spec 2026-08-12 §1.2, análogo UP): conta como
      // pendente (retentável pelo backoff) sem persistir 'erro' — "não perguntei" ≠ recusa do ML.
      let elig: EligVar | undefined;
      try {
        elig = await buscarElegibilidadeItem(token, itemId);
      } catch (e) {
        console.warn(`elegibilidade do item ${itemId} falhou: ${(e as Error).message}`);
        resumo.pendente++;
        continue;
      }
      const ready = podeTentarOptin(elig);

      // Opt-in só em ficha que prova o nosso GTIN e não diverge (ADR-0228). Busca que falha →
      // pendente, sem limpar o id salvo.
      let cpid = f.catalog_product_id;
      let equivalencia: Equivalencia | undefined;
      if (ready) {
        const fichas = await buscarFichasCatalogoComGtin(token, f.gtin);
        if (fichas === null) { resumo.pendente++; continue; }
        const escolha = escolherFichaOptin(fichas, esperado);
        const novo = escolha.ficha?.id ?? null;
        if (novo !== cpid) { cpid = novo; await setItem(f.id, { catalog_product_id: cpid }); }
        equivalencia = escolha.equivalencia;
      }

      // Persiste ANTES de contar no resumo: se o UPDATE falhar, o throw cai no catch (resumo.erro),
      // em vez de o item já ter sido contado como sucesso com o banco desatualizado.
      const acao = decidirAcaoCatalogo({ catalogListingId: listing, catalogProductId: cpid }, elig, equivalencia);
      if (acao === 'optin') {
        const r = await optinCatalogo(token, montarBodyOptinItem(itemId, cpid!));
        if (r.erro) {
          if (optinErroRetentavel(r.erro)) {
            await setItem(f.id, { catalog_status: 'nao_elegivel', catalog_erro: r.erro });
            resumo.nao_elegivel++;
          } else {
            await setItem(f.id, { catalog_status: 'erro', catalog_erro: r.erro });
            resumo.erro++;
          }
        } else {
          await setItem(f.id, { catalog_status: 'vinculado', catalog_listing_id: r.catalogListingId ?? null, catalog_erro: null });
          resumo.vinculado++;
        }
      } else if (acao === 'ja_vinculado') {
        const c = await conferirJaVinculado(token, elig, null, esperado, f.gtin, item.user_product_id ?? null);
        if (c?.status === 'divergente') {
          await divergenteUP(f, c, await buscarCatalogListingRelacionado(token, itemId));
        } else if (c?.status === 'sem_leitura') {
          resumo.pendente++;
        } else {
          await setItem(f.id, {
            catalog_status: 'vinculado',
            ...(c?.status === 'ok' ? { catalog_product_id: c.cpid } : {}),
            catalog_listing_id: await buscarCatalogListingRelacionado(token, itemId),
            catalog_erro: null,
          });
          resumo.vinculado++;
        }
      } else if (acao === 'ficha_divergente') {
        await setItem(f.id, { catalog_status: 'ficha_divergente', catalog_erro: (equivalencia?.motivo ?? 'ficha nao equivalente').slice(0, 300) });
        resumo.ficha_divergente++;
      } else {
        await setItem(f.id, { catalog_status: acao });
        resumo[acao as 'sem_produto' | 'family_diff' | 'nao_elegivel' | 'pendente']++;
      }
    } catch (err) {
      resumo.erro++;
      try { await setItem(f.id, { catalog_status: 'erro', catalog_erro: String((err as Error).message).slice(0, 300) }); } catch { /* ignora */ }
    }
  }
  return resumo;
}
