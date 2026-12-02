// Emenda ADR-0044 (2026-12-02): em categoria de Beleza (raiz MLB1246) sem atributo de cor, a cor
// nunca é cravada no título — "Shampoo Rosa Mosqueta … Rosa" afirmava uma cor que o produto não tem.
// Decisão pura: quem chama lê schema e raiz; aqui só se decide o que vetar e se o campo é descartado.
import type { AtributoSchema } from '../categoria/schema.ts';
import { ehCorIndefinida } from './indefinida.ts';
import { extrairCorDeVariacao, extrairCorECodigo } from './extrair.ts';
import { categoriaAceitaCor } from './sem-atributo.ts';
import { DISCLAIMER_TONALIDADE } from '../ai/copywriter-prompt.ts';

export const RAIZ_BELEZA = 'MLB1246';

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

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const RE_ITEM = /^\s*[-–—•✔▪*]\uFE0F?\s+/; // \uFE0F: "✔️" com seletor de emoji

/**
 * Tira da descrição a seção "🎨 CORES DISPONÍVEIS" quando ela só lista a cor vetada (o item
 * inteiro é a cor). Prosa nunca é tocada: "óleo de Rosa Mosqueta", "na cor Rosa", "(Rosa)" de
 * ingrediente ficam.
 *
 * Fronteira estrita (revisão final Codex): o cabeçalho é a linha que, sem emoji e pontuação, é só
 * "cores disponiveis"; a seção são as linhas contíguas de item, branco ou o aviso de tonalidade
 * exato (DISCLAIMER_TONALIDADE) e acaba na 1ª outra linha. Remover "até o próximo
 * cabeçalho" apagava a prosa que viesse antes dele.
 */
export function removerSecaoCores(descricao: string, cor: string): string {
  const linhas = descricao.split('\n');
  const ini = linhas.findIndex((l) => semAcento(l) === 'cores disponiveis');
  if (ini === -1) return descricao;
  let fim = ini + 1;
  let ultimo = ini; // última linha da seção que não é branco — os brancos depois dela ficam
  while (fim < linhas.length) {
    const l = linhas[fim];
    if (!l.trim()) { fim++; continue; }
    if (!RE_ITEM.test(l) && semAcento(l) !== semAcento(DISCLAIMER_TONALIDADE)) break;
    ultimo = fim++;
  }
  const itens = linhas.slice(ini + 1, ultimo + 1).filter((l) => RE_ITEM.test(l));
  if (!itens.length || !itens.every((l) => semAcento(l.replace(RE_ITEM, '')) === semAcento(cor))) return descricao;
  const depois = linhas.slice(ultimo + 1);
  // Seção no topo: os brancos que a separavam do resto não ficam pendurados no início.
  while (ini === 0 && depois.length && !depois[0].trim()) depois.shift();
  return [...linhas.slice(0, ini), ...depois].join('\n').replace(/\n{3,}/g, '\n\n');
}
