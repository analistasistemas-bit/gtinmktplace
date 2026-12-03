// Emenda ADR-0044 (2026-12-02): em categoria de Beleza (raiz MLB1246) sem atributo de cor, a cor
// nunca é cravada no título — "Shampoo Rosa Mosqueta … Rosa" afirmava uma cor que o produto não tem.
// Decisão pura: quem chama lê schema e raiz; aqui só se decide o que vetar e se o campo é descartado.
import type { AtributoSchema } from '../categoria/schema.ts';
import { ehCorIndefinida } from './indefinida.ts';
import { extrairCorDeVariacao, extrairCorECodigo } from './extrair.ts';
import { categoriaAceitaCor } from './sem-atributo.ts';
import { DISCLAIMER_TONALIDADE, SECAO_CONTEUDO } from '../ai/copywriter-prompt.ts';
import { ROTULO_COR } from '../ai/eixo-variacao.ts';

export const RAIZ_BELEZA = 'MLB1246';

/** Fase 2 (ADR-0213): categoria de cosmético sem atributo de cor → título pelo nome da planilha. */
export function ehRamoBeleza(schema: AtributoSchema[], raizId: string | null): boolean {
  return raizId === RAIZ_BELEZA && schema.length > 0 && !categoriaAceitaCor(schema);
}

/** Cor única que o pipeline cravaria hoje, ou a já descartada reconhecida pelo nome. [] = nada a vetar. */
export function coresCandidatas(
  coresEfetivas: string[],
  variacoes: Array<{ cor: string | null; nome: string | null }>,
  nomePai: string,
): string[] {
  if (coresEfetivas.length === 1) return [coresEfetivas[0]];
  if (coresEfetivas.length > 1) return [];
  // Sem cor efetiva: a cor descartada antes (null/'Outra') volta a ser lida do nome no reprocesso,
  // na mesma ordem do worker (process-familia, passo 3) — é ela que vetamos. 'Outra' entra de
  // propósito (plano v4): o worker não a relê, mas o veto vale sobre a cor já descartada.
  // Variação sem cor extraível não conta: não pode anular a única candidata (revisão Codex).
  const extraidas = new Set(
    variacoes.filter((v) => ehCorIndefinida(v.cor)).map((v) => {
      const comCodigo = extrairCorECodigo(v.nome ?? '');
      return comCodigo ? `${comCodigo.cor} ${comCodigo.codigo}` : extrairCorDeVariacao(v.nome, nomePai);
    }).filter((c): c is string => !!c),
  );
  const [unica] = extraidas;
  return extraidas.size === 1 && unica ? [unica] : [];
}

/**
 * Recorte da fase 1: schema lido, sem COLOR/MAIN_COLOR/HAIR_TONE e raiz Beleza. Fora dele, neutra.
 * Dentro, veta as candidatas no título; o campo só é descartado na família de UMA variação, no
 * CREATE, com cor real de origem `descricao` (`manual` é do operador; Vision já é tratado antes).
 */
export function decidirCorBeleza(a: {
  schema: AtributoSchema[];
  raizId: string | null;
  operacao: string | null | undefined;
  candidatas: string[];
  /** TODAS as variações da família, excluídas da publicação inclusive. */
  variacoes: Array<{ cor: string | null; cor_origem: string | null }>;
}): { coresVetadas: string[]; descartarCampo: boolean } {
  // Cor com código ("Rosa 12": tom de esmalte/coloração) discrimina famílias-irmãs e não é
  // vetada: título, campo e descrição ficam os de hoje (decisão do Diego, revisão do delta).
  // Filtrar AQUI, e não no pipeline de título, mantém título e descarte do campo coerentes.
  const candidatas = a.candidatas.filter((c) => !/\d/.test(c));
  const recorte = candidatas.length > 0
    && a.schema.length > 0
    && !categoriaAceitaCor(a.schema)
    // HAIR_TONE (tintura, coloração): a cor é o produto — isenta a categoria.
    && !a.schema.some((x) => x.id === 'HAIR_TONE')
    && a.raizId === RAIZ_BELEZA;
  if (!recorte) return { coresVetadas: [], descartarCampo: false };
  const [unica] = a.variacoes;
  return {
    coresVetadas: candidatas,
    descartarCampo: candidatas.length === 1 && a.operacao === 'CREATE' && a.variacoes.length === 1
      && unica.cor_origem === 'descricao' && !ehCorIndefinida(unica.cor),
  };
}

/**
 * Tira da descrição JÁ pós-processada (posProcessarDescricao) o bloco de cores que o template
 * gera para a cor vetada — e só ele, por comparação literal: "🎨 CORES DISPONÍVEIS", "- {cor}" e
 * o aviso exato, seguido de "📦 O QUE VOCÊ RECEBE" ou do fim. Sem regex nem normalização: qualquer
 * desvio (outro marcador, outra cor, ":" no cabeçalho, prosa no meio) devolve a descrição idêntica.
 * Falso negativo é aceito — a seção fica, como antes, e "Regenerar copy" (que já pede a copy sem
 * cor) corrige. Plano Fable 2026-12-03, depois de 4 reprovações do parser por normalização.
 */
export function removerBlocoCorExato(descricao: string, cor: string): string {
  // Cor com quebra de linha casaria uma lista de vários itens ("Rosa\n- Azul"): nunca mexe.
  if (/[\r\n]/.test(cor)) return descricao;
  const bloco = `🎨 ${ROTULO_COR}\n\n- ${cor}\n\n${DISCLAIMER_TONALIDADE}`;
  if (descricao.split(bloco).length !== 2) return descricao;
  const meio = `\n\n${bloco}\n\n${SECAO_CONTEUDO}`;
  const i = descricao.indexOf(meio);
  if (i !== -1 && [undefined, '\n'].includes(descricao[i + meio.length])) {
    return descricao.slice(0, i) + descricao.slice(i + 2 + bloco.length);
  }
  if (descricao.endsWith(`\n\n${bloco}`)) return descricao.slice(0, -(bloco.length + 2));
  return descricao;
}

/** Ramo de cosmético: o cabeçalho de introdução 🧵 (armarinho) vira 🧴. Só a 1ª linha que começa com 🧵; nada mais muda. */
export function trocarEmojiIntroBeleza(descricao: string): string {
  return descricao.replace(/^🧵/mu, '🧴');
}
