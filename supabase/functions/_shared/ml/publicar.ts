import {
  EMPTY_GTIN_REASON_SEM_CODIGO, categoriaAceitaEmptyGtinReason, categoriaExigeFamilyName,
} from '../categoria/atributos.ts';
import { montarAtributosPacote, type DimensoesPacote } from './pacote.ts';

// E6 (ADR-0061): o tipo é dono no contrato; importado p/ uso local e re-exportado p/ compat.
import type { AtributoItem } from '../canais/contrato.ts';
import type { AtributoTamanhoSemGuia } from './size-chart.ts';
export type { AtributoItem };
export interface PictureRef { id: string; }
export interface VariacaoItem {
  attribute_combinations: AtributoItem[];
  available_quantity: number;
  price: number;
  picture_ids: string[];
  attributes?: AtributoItem[];
  seller_custom_field?: string;
}
export interface PayloadItem {
  // ADR-0084: item plano (family_name) omite title — a ML gera a partir de atributos/family_name.
  title?: string;
  category_id: string;
  price?: number;
  available_quantity?: number;
  seller_custom_field?: string;
  currency_id: string;
  buying_mode: string;
  listing_type_id: string;
  condition: string;
  pictures: PictureRef[];
  attributes: AtributoItem[];
  variations?: VariacaoItem[];
  family_name?: string;
}

interface FamiliaInput {
  titulo_ml: string | null;
  descricao_ml: string | null;
  categoria_ml_id: string | null;
  atributos_ml: AtributoItem[];
}
interface VariacaoInput {
  codigo: string; cor: string | null; estoque: number;
  preco_publicacao: number | null; gtin: string | null; ml_picture_id: string | null;
  /** ADR-0167. `tamanho` vem de `variacoes.tamanho` (ADR-0166) — só preenchido para org com tipo
   *  de produto habilitado (INV-1: ausente/null é o cadastro normal de hoje, sem efeito nenhum).
   *  `sizeGridId`/`sizeGridRowId` vêm de `garantirChart` (`_shared/ml/size-chart.ts`), resolvidos
   *  uma vez por família antes de montar o payload de cada SKU. */
  tamanho?: string | null;
  sizeGridId?: string | null;
  sizeGridRowId?: string | null;
  /** Achado real de produção (2026-09-19, sandália): `item.attributes[SIZE]` tem que bater com o
   *  RÓTULO da linha do chart ("37 BR"), não com `variacoes.tamanho` cru ("37") —
   *  /items/validate real devolveu `invalid.fashion_grid.size.values` com o valor cru. Em
   *  vestuário os dois coincidem (P=P), por isso cai em `tamanho` quando ausente. */
  sizeLabel?: string | null;
  /** ADR-0182 D7: domínio sem guia de tamanhos (`garantirChart` → `{ semGuia }`). O tamanho vai
   *  cru neste atributo — `CLOTHING_LOT_SIZE` (CLOTHING_LOTS, Spike 056 §5) ou `SIZE` (SWIMWEAR,
   *  emenda 2026-10-17) — sem SIZE_GRID_*. */
  tamanhoSemGuia?: AtributoTamanhoSemGuia | null;
  /** `value_id` da cor no dicionário da categoria, resolvido pelo caller com o schema
   *  (`_shared/cor/value-id.ts`). Ausente/null = cor fora do dicionário: vai só pelo nome. */
  corValueId?: string | null;
  /** ADR-0221: eixo `allow_variations` da categoria sem COLOR (`eixoVariacaoSemColor`). Com cor na
   *  variação, o valor vai nele também (por SKU), e o valor da ficha nesse atributo é descartado. */
  eixoId?: string | null;
}

/** Ordena as variações com a principal primeiro; o resto por código ascendente.
 *  Genérica em T (só exige `codigo`) p/ servir CREATE (VariacaoInput) e testes. */
export function ordenarVariacoesPrincipal<T extends { codigo: string }>(
  variacoes: T[],
  principalCodigo: string | null,
): T[] {
  const resto = [...variacoes].sort((a, b) => a.codigo.localeCompare(b.codigo));
  if (!principalCodigo) return resto;
  const idx = resto.findIndex((v) => v.codigo === principalCodigo);
  if (idx < 0) return resto;
  const [principal] = resto.splice(idx, 1);
  return [principal, ...resto];
}

// condition/buying_mode confirmados válidos no MLB (Task 13). listing_type vem do
// operador (gold_special = Clássico, gold_pro = Premium); default Clássico.
const CURRENCY = 'BRL';
const BUYING_MODE = 'buy_it_now';
const LISTING_TYPE_PADRAO = 'gold_special';
const CONDITION = 'new';
const COR_UNITARIA = 'Único';

// `corValueId` (quando resolvido contra o dicionário da categoria — `_shared/cor/value-id.ts`)
// vai JUNTO com o value_name do cadastro: sem ele a cor fica fora dos filtros de busca do ML e o
// nome é reescrito pela grafia do dicionário; com os dois, a cor filtra e o nome é o do operador
// (validado contra a API real, incidente 2026-09-20). Cor fora do dicionário segue só com o nome.
function atributoVariacaoPlano(valor: string, corValueId?: string | null): AtributoItem {
  if (/^TAM(?:ANHO)?(?:\s|$)/i.test(valor)) {
    return { name: 'Tamanho', value_name: valor };
  }
  return corValueId
    ? { id: 'COLOR', value_id: corValueId, value_name: valor }
    : { id: 'COLOR', value_name: valor };
}

// Ausência legítima de código universal: nulo/vazio, código interno 3000* (não-EAN GS1),
// comprimento inválido (GTIN válido = 8, 12, 13 ou 14 dígitos) ou dígito verificador GS1
// errado. Códigos de 9 dígitos são IDs internos de fornecedor, não GTINs reais — tratamos
// como ausentes para evitar rejeição silenciosa pelo ML (ex.: lote #48 com gtin="533100017").
// O check GS1 estende a mesma regra de proveniência: um número que não fecha o mod-10 não é
// GTIN de ninguém (planilha de importado costuma trazer o código do fornecedor na coluna),
// e mandá-lo ao ML só produz "Product Identifier [GTIN] contains values with invalid format"
// na publicação inteira (lote #46, gtin="48251671": o verificador seria 9).
const GTIN_COMPRIMENTOS_VALIDOS = new Set([8, 12, 13, 14]);
/** Dígito verificador GS1 (mod-10): pesos 3/1 da direita para a esquerda, exceto o próprio dígito. */
function checksumGs1Ok(digits: string): boolean {
  const corpo = digits.slice(0, -1);
  const verificador = Number(digits.slice(-1));
  let soma = 0;
  for (let i = 0; i < corpo.length; i++) {
    // Da direita para a esquerda o 1º dígito do corpo pesa 3, depois alterna.
    soma += Number(corpo[corpo.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (soma % 10)) % 10 === verificador;
}
export function gtinAusente(gtin: string | null): boolean {
  if (!gtin || gtin.trim() === '') return true;
  const digits = gtin.trim().replace(/\D/g, '');
  if (/^3000/.test(digits)) return true;
  if (!GTIN_COMPRIMENTOS_VALIDOS.has(digits.length)) return true;
  return !checksumGs1Ok(digits);
}

/** Ordena as fotos de uma variação. O ML usa a 1ª picture_id como capa da galeria
 *  da cor, então a 1ª posição é sempre uma foto "principal": a foto-capa da família
 *  quando existe, senão a própria foto da cor. capa2 e capa3 são, por definição, a 2ª
 *  e a 3ª foto comuns e NUNCA podem liderar — sem capa, a própria foto sobe para a 1ª
 *  e as comuns ficam logo atrás (capa3 sempre após a capa2). */
export function ordenarFotosVariacao(
  capa: string | null,
  capa2: string | null,
  capa3: string | null,
  propria: string | null,
): string[] {
  const lider = capa ?? propria;
  return [...new Set([lider, capa2, capa3, propria].filter((x): x is string => !!x))];
}

export function montarPayloadItem(
  familia: FamiliaInput,
  variacoes: VariacaoInput[],
  capaPictureId: string | null,
  capa2PictureId: string | null,
  capa3PictureId: string | null,
  listingTypeId: string = LISTING_TYPE_PADRAO,
  dimensoes?: DimensoesPacote | null,
  aceitaEmptyGtinOverride?: boolean,
  formato?: 'plano',
  /** ADR-0204: galeria da base do kit vinculado (picture_ids já no ML). Entra ao fim de `pictures` e, no ramo
   *  `variations`, ao fim dos `picture_ids` de cada variação, sem repetir. Ausente/vazia = payload de sempre. */
  galeriaExtra: string[] = [],
): PayloadItem {
  // item.pictures lidera com uma foto principal (capa da família, ou a 1ª foto de cor
  // quando não há capa); capa2 e capa3 nunca assumem a 1ª posição.
  const fotosCor = variacoes.map((v) => v.ml_picture_id).filter((x): x is string => !!x);
  const lider = capaPictureId ?? fotosCor[0] ?? null;
  const picIds = [lider, capa2PictureId, capa3PictureId, ...fotosCor, ...galeriaExtra].filter((x): x is string => !!x);
  const pictures: PictureRef[] = [...new Set(picIds)].map((id) => ({ id }));

  // E4: categoria prevista passa o flag lido do schema; aviamento (override) usa o helper hard-coded.
  const aceitaEmptyGtin = aceitaEmptyGtinOverride ?? categoriaAceitaEmptyGtinReason(familia.categoria_ml_id);
  const variacaoUnica = variacoes.length === 1;

  // ADR-0084: categorias que exigem family_name (Zíperes/MLB271227) também rejeitam o array
  // `variations` em si (validado via API real) — o item tem que ser plano (price/available_quantity
  // no corpo raiz, sem variations). Só sabemos publicar essa combinação com 1 variação: com >1 cor
  // caberia 1 anúncio por cor compartilhando family_name, redesenho maior fora de escopo aqui —
  // falha LOUD em vez de mandar um payload que a ML vai rejeitar (ou pior, publicar errado).
  // ADR-0087: `formato` força o ramo quando informado (retry reativo); sem ele, a categoria
  // no Set continua sendo só o seed inicial — categorias novas descobrem o formato certo
  // reagindo à resposta do ML em vez de precisar entrar nesse Set primeiro.
  if (formato === 'plano' || (formato === undefined && categoriaExigeFamilyName(familia.categoria_ml_id))) {
    if (!variacaoUnica) {
      throw new Error(
        `Categoria ${familia.categoria_ml_id} não suporta múltiplas cores agrupadas em variations `
        + '(exige item plano por cor com family_name — não implementado para >1 variação, ADR-0084).',
      );
    }
    const v = variacoes[0];
    const cor = v.cor?.trim() || COR_UNITARIA;
    const eixo = v.eixoId && v.cor?.trim() && !/^TAM(?:ANHO)?(?:\s|$)/i.test(cor) ? v.eixoId : null;
    const atributosFlat: AtributoItem[] = [
      ...(familia.atributos_ml ?? []).filter((a) => !eixo || a.id !== eixo),
      atributoVariacaoPlano(cor, v.corValueId),
      ...(eixo ? [{ id: eixo, value_name: cor }] : []),
    ];
    if (gtinAusente(v.gtin)) {
      if (aceitaEmptyGtin) atributosFlat.push({ id: 'EMPTY_GTIN_REASON', value_id: EMPTY_GTIN_REASON_SEM_CODIGO });
    } else {
      atributosFlat.push({ id: 'GTIN', value_name: v.gtin! });
    }
    // ADR-0167: os três juntos ou nenhum — Spike 051 §4 confirmou via /items/validate real que o
    // ML exige SIZE + SIZE_GRID_ID + SIZE_GRID_ROW_ID simultaneamente nas categorias que exigem
    // guia de tamanhos. `v.tamanho` sem grid resolvido falha LOUD: nunca publica um SIZE solto
    // que o ML vai rejeitar de qualquer forma, com uma mensagem que esconde a causa real.
    if (v.tamanho && v.tamanhoSemGuia) {
      atributosFlat.push({ id: v.tamanhoSemGuia, value_name: v.tamanho });
    } else if (v.tamanho) {
      if (!v.sizeGridId || !v.sizeGridRowId) {
        throw new Error(
          `SKU ${v.codigo}: tamanho "${v.tamanho}" sem guia de tamanhos resolvida `
          + '(sizeGridId/sizeGridRowId ausentes) — garantirChart precisa rodar antes de montarPayloadItem.',
        );
      }
      atributosFlat.push(
        { id: 'SIZE', value_name: v.sizeLabel ?? v.tamanho },
        { id: 'SIZE_GRID_ID', value_name: v.sizeGridId },
        { id: 'SIZE_GRID_ROW_ID', value_name: v.sizeGridRowId },
      );
    }
    const atributosPacoteFlat = dimensoes ? montarAtributosPacote(dimensoes) : [];
    const precoFlat = v.preco_publicacao ?? 0;
    // Item plano manda family_name no lugar de title — sem titulo_ml a ML só recusa na
    // resposta ("Family Name cannot be blank"), escondendo a causa real (título nunca gerado).
    if (!familia.titulo_ml?.trim()) {
      throw new Error(
        `Família sem título gerado (titulo_ml nulo) — não é possível publicar como item plano `
        + `(family_name) na categoria ${familia.categoria_ml_id ?? '?'}. Reprocesse a família antes de publicar.`,
      );
    }
    // Validado via API real: com family_name, a ML rejeita `title` (auto-gerado a partir de
    // atributos/family_name, doc oficial) e `original_price` ("The fields [original_price, title]
    // are invalid for requested call") — nenhum dos dois entra no payload plano.
    return {
      category_id: familia.categoria_ml_id ?? '',
      currency_id: CURRENCY,
      buying_mode: BUYING_MODE,
      listing_type_id: listingTypeId,
      condition: CONDITION,
      pictures,
      attributes: [...atributosFlat, ...atributosPacoteFlat],
      price: precoFlat,
      available_quantity: v.estoque,
      seller_custom_field: v.codigo,
      family_name: familia.titulo_ml ?? '',
    };
  }

  // Ramo variations (não-plano): title vai cru no payload — mesmo risco do ramo plano acima
  // (família sem titulo_ml manda title vazio e a ML só recusa na resposta, escondendo a causa real).
  if (!familia.titulo_ml?.trim()) {
    throw new Error(
      `Família sem título gerado (titulo_ml nulo) — não é possível publicar (title vazio) na `
      + `categoria ${familia.categoria_ml_id ?? '?'}. Reprocesse a família antes de publicar.`,
    );
  }

  const variations: VariacaoItem[] = variacoes.map((v) => {
    const cor = v.cor?.trim() || (variacaoUnica ? COR_UNITARIA : '');
    // A capa entra como 1ª foto de cada cor: com variações, o ML exibe a galeria
    // por variação, então sem isso a foto-capa do anúncio nunca apareceria.
    const variation: VariacaoItem = {
      attribute_combinations: [{ id: 'COLOR', value_name: cor }],
      available_quantity: v.estoque,
      price: v.preco_publicacao ?? 0,
      picture_ids: [...new Set([
        ...ordenarFotosVariacao(capaPictureId, capa2PictureId, capa3PictureId, v.ml_picture_id), ...galeriaExtra,
      ])],
      seller_custom_field: v.codigo,
    };
    if (gtinAusente(v.gtin)) {
      // Sem código real (nulo ou interno 3000*): declara o motivo. GTIN é conditional_required,
      // então em categorias sem EMPTY_GTIN_REASON (ex.: botão) o atributo é simplesmente omitido.
      if (aceitaEmptyGtin) {
        variation.attributes = [{ id: 'EMPTY_GTIN_REASON', value_id: EMPTY_GTIN_REASON_SEM_CODIGO }];
      }
    } else {
      // GTIN preenchido e válido (comprimento + dígito verificador GS1): vai literal.
      variation.attributes = [{ id: 'GTIN', value_name: v.gtin! }];
    }
    return variation;
  });

  // Dimensões/peso (ADR-0018): SELLER_PACKAGE_* da variação representativa. Inválido → [] (ML estima).
  const atributosPacote = dimensoes ? montarAtributosPacote(dimensoes) : [];

  return {
    title: familia.titulo_ml ?? '',
    category_id: familia.categoria_ml_id ?? '',
    currency_id: CURRENCY,
    buying_mode: BUYING_MODE,
    listing_type_id: listingTypeId,
    condition: CONDITION,
    pictures,
    attributes: [...(familia.atributos_ml ?? []), ...atributosPacote],
    variations,
  };
}
