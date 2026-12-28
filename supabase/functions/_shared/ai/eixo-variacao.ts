/**
 * Eixo de variação da família (ADR-0115).
 *
 * O sistema presumia que uma família só varia por COR. A família de tecido Oxford estampado
 * (12/08/2026) varia por ESTAMPA, e a presunção produziu um anúncio que declarava duas cores
 * ("Verde Musgo", "Vermelho", lidas pelo Vision nas fotos) enquanto oferecia sete estampas.
 *
 * O eixo sai do SUFIXO DISCRIMINANTE do nome de cada variação em relação ao nome do pai — dado
 * estrutural da planilha, não inferência sobre foto. `nome_pai + " Est.6"` discrimina por
 * "Est.6"; é literal da fonte, então cai sob a mesma regra de ancoragem do ADR-0098.
 */

/** Sem acento, minúsculo, tokenizado — só para COMPARAR; a grafia devolvida é sempre a original. */
function tokensNorm(s: string): string[] {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Sufixo do nome da variação além do nome do pai, na grafia ORIGINAL.
 *
 * Compara token a token, nunca por `startsWith` na string crua: a normalização NFD muda o
 * comprimento (um caractere acentuado vira dois), então um índice calculado sobre o texto
 * normalizado cortaria o original no lugar errado.
 *
 * Devolve null quando a variação não é o nome do pai mais alguma coisa — nesse caso não há
 * sufixo discriminante e o chamador segue pelo caminho de cor.
 */
export function extrairSufixoVariacao(
  nomeVariacao: string | null | undefined,
  nomePai: string | null | undefined,
): string | null {
  const originais = (nomeVariacao ?? '').trim().split(/\s+/).filter(Boolean);
  const doPai = tokensNorm(nomePai ?? '');
  const daVariacao = tokensNorm(nomeVariacao ?? '');
  if (doPai.length === 0 || originais.length <= doPai.length) return null;
  for (let i = 0; i < doPai.length; i++) {
    if (daVariacao[i] !== doPai[i]) return null;
  }
  const sufixo = originais.slice(doPai.length).join(' ');
  return sufixo || null;
}

// "Est.6", "Est-6", "EST 6", "Est6", "Est. Carnaval-1", "Estampa Floral": o prefixo exige separador
// ou dígito em seguida, para "Estrela" e "Estampado" não casarem.
const RE_PREFIXO_ESTAMPA = /^est(ampa)?(?:[.\-:\s]+|(?=\d))(?=[\p{L}\d])(.+)$/iu;

const RE_QUANTIDADE = /^\d+(?:[.,]\d+)?\s*(?:und?s?|unid(?:ades?)?|p[cç]s?|cm|mm|mts?|metros?|m|kg|g)\.?$/i;
// Nome do filho que não repete o do pai ao pé da letra (planilha real, PAI 92710170) ou que é só
// "Est.22": vale o "Est.X" no fim, com UMA palavra — sem o pai, não há como saber onde X termina.
const RE_ESTAMPA_NO_FIM = /(?:^|\s)(est[.\-:\s]*[\p{L}\d][^\s]*)$/iu;

/** Só o prefixo sai; o nome da estampa vai literal (ADR-0098). Número sozinho não diz nada: "Estampa 6". */
function nomeDaEstampa(sufixo: string): string | null {
  const nome = sufixo.match(RE_PREFIXO_ESTAMPA)?.[2];
  // "Estampa Sortida" e "EST 12UND" (quantidade/medida) não nomeiam uma estampa.
  if (!nome || /^sortid[oa]s?$/i.test(nome) || RE_QUANTIDADE.test(nome)) return null;
  return /^\d/.test(nome) ? `Estampa ${nome}` : nome;
}

/**
 * Estampa escrita no nome da variação ("{nome_pai} Est. Carnaval-1" → "Carnaval-1"), para o campo
 * da variação (ADR-0004, adendo 2026-12-28). A abreviação "Est" só vale quando o pai ou a
 * descrição falam de estampa: em "Kit Agulha EST 12UND" ela é outra coisa.
 */
export function extrairEstampa(
  nomeVariacao: string | null | undefined,
  nomePai: string | null | undefined,
  descricaoPai?: string | null,
): string | null {
  const sufixo = extrairSufixoVariacao(nomeVariacao, nomePai);
  if (sufixo && /^estampa/i.test(sufixo)) return nomeDaEstampa(sufixo);
  if (rotuloDaFonte(nomePai ?? '', descricaoPai ?? '') !== ROTULO_ESTAMPA) return null;
  const noFim = (nomeVariacao ?? '').trim().match(RE_ESTAMPA_NO_FIM)?.[1];
  return nomeDaEstampa(sufixo ?? '') ?? nomeDaEstampa(noFim ?? '');
}

const ROTULO_COR = 'CORES DISPONÍVEIS';
const ROTULO_ESTAMPA = 'ESTAMPAS DISPONÍVEIS';
const ROTULO_GENERICO = 'VARIAÇÕES DISPONÍVEIS';

// A fonte é quem nomeia o eixo. Sem palavra reconhecida, o rótulo é genérico — chamar de
// "estampa" o que a planilha não chamou de estampa seria a mesma presunção que este ADR corrige.
function rotuloDaFonte(nomePai: string, descricaoPai: string): string {
  const alvo = tokensNorm(`${nomePai} ${descricaoPai}`).join(' ');
  return /\bestampa(s|do|dos|da|das)?\b/.test(alvo) ? ROTULO_ESTAMPA : ROTULO_GENERICO;
}

/** Ordem natural: "Estampa 6" antes de "Estampa 18". Alfabética puro colocaria 18 antes de 6. */
function ordenarNatural(valores: string[]): string[] {
  return [...valores].sort((a, b) =>
    a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' })
  );
}

export interface EixoVariacao {
  /** Cabeçalho da seção, sem emoji. */
  rotulo: string;
  valores: string[];
}

export { ROTULO_COR, ROTULO_ESTAMPA, ROTULO_GENERICO };

/**
 * Eixo da família a partir dos nomes das variações, ou null quando não há eixo derivável —
 * caso em que o chamador mantém o caminho de cor (comportamento anterior ao ADR-0115).
 *
 * Exige DOIS valores distintos: com um só, o sufixo não discrimina nada e a família é mono-
 * variação, território do ADR-0044 (cor única vai para o título, não para uma lista).
 */
export function resolverEixoVariacao(
  variacoes: Array<{ nome?: string | null }>,
  nomePai: string,
  descricaoPai: string,
): EixoVariacao | null {
  if (variacoes.length < 2) return null;

  const sufixos: string[] = [];
  for (const v of variacoes) {
    const sufixo = extrairSufixoVariacao(v.nome, nomePai);
    // Uma única variação sem sufixo já invalida o eixo: listar só parte das opções é pior que
    // não listar nenhuma — o comprador escolheria entre um conjunto que não é o do anúncio.
    if (!sufixo) return null;
    sufixos.push(sufixo);
  }

  const rotulo = rotuloDaFonte(nomePai, descricaoPai);
  const valores = Array.from(new Set(sufixos.map((s) => (rotulo === ROTULO_ESTAMPA && nomeDaEstampa(s)) || s)));
  if (valores.length < 2) return null;

  return { rotulo, valores: ordenarNatural(valores) };
}
