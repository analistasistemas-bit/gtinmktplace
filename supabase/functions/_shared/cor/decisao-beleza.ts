// Emenda ADR-0044 (2026-12-02): em categoria de Beleza (raiz MLB1246) sem atributo de cor, a cor
// nunca é cravada no título — "Shampoo Rosa Mosqueta … Rosa" afirmava uma cor que o produto não tem.
// Decisão pura: quem chama lê schema e raiz; aqui só se decide o que vetar e se o campo é descartado.
import type { AtributoSchema } from '../categoria/schema.ts';
import { ehCorIndefinida } from './indefinida.ts';
import { extrairCorDeVariacao, extrairCorECodigo } from './extrair.ts';
import { categoriaAceitaCor } from './sem-atributo.ts';
import { DISCLAIMER_TONALIDADE, ehCabecalho } from '../ai/copywriter-prompt.ts';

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
/**
 * Tira da descrição a seção "🎨 CORES DISPONÍVEIS" quando ela só lista a cor vetada. Prosa nunca é
 * tocada: "óleo de Rosa Mosqueta", "na cor Rosa", "(Rosa)" de ingrediente ficam.
 *
 * Regra conservadora (revisões Codex e Grok): o cabeçalho é a linha que, sem emoji e pontuação, é
 * só "cores disponiveis" e começa com 🎨; a seção vai até o próximo cabeçalho de seção em
 * maiúsculas depois de um branco (ehCabecalho, como em formatarDescricao) ou o fim. Brancos são da seção. Só sai se TODA
 * linha com texto for a cor (qualquer marcador) ou o aviso exato; qualquer outra linha (outra cor,
 * prosa) deixa a descrição intacta.
 */
export function removerSecaoCores(descricao: string, cor: string): string {
  const linhas = descricao.split('\n');
  // Cabeçalho = linha que começa com 🎨 ("▪ Cores disponíveis?" é pergunta, não cabeçalho).
  const ini = linhas.findIndex((l) => l.trim().startsWith('🎨') && semAcento(l) === 'cores disponiveis');
  if (ini === -1) return descricao;
  // Fronteira: cabeçalho de seção do template (todo em maiúsculas) depois de um branco. "✅ Azul"
  // não é fronteira: fica dentro da seção e a mantém inteira.
  const fronteira = (i: number) => ehCabecalho(linhas[i]) && !linhas[i - 1].trim()
    && linhas[i] === linhas[i].toUpperCase();
  let fim = ini + 1;
  while (fim < linhas.length && !fronteira(fim)) fim++;
  const alvo = semAcento(cor);
  // Aviso: só o texto exato que garantirDisclaimerTonalidade injeta.
  const texto = linhas.slice(ini + 1, fim).map((l) => l.trim()).filter(Boolean)
    .filter((l) => l !== DISCLAIMER_TONALIDADE).map(semAcento);
  if (!texto.includes(alvo) || !texto.every((l) => l === alvo)) return descricao;
  const antes = linhas.slice(0, ini);
  while (antes.length && !antes[antes.length - 1].trim()) antes.pop();
  const depois = linhas.slice(fim);
  return [...antes, ...(antes.length && depois.length ? [''] : []), ...depois].join('\n');
}
