import { DICIONARIO_CORES } from './dicionario.ts';
import { COR_SORTIDO, nomeDizSortido } from './sortido.ts';

interface Termo {
  canonica: string;
  sinonimo: string;
  regex: RegExp;
}

const TERMOS: Termo[] = DICIONARIO_CORES
  .flatMap(({ canonica, sinonimos }) =>
    sinonimos.map((sin) => ({
      canonica,
      sinonimo: sin,
      regex: new RegExp(`(?<![\\p{L}])${escapeRegex(sin)}(?![\\p{L}])`, 'iu'),
    }))
  )
  .sort((a, b) => b.sinonimo.length - a.sinonimo.length);

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Matiz seguido de 1-2 tons ("Marrom Dourado", "Castanho Claro Dourado"). Sem isto, o maior
// sinônimo vence sozinho e a composta perde uma palavra: "Marrom Dourado" virava "Dourado".
const TONS = 'clar[oa]|escur[oa]|m[eé]dio|intens[oa]|azulad[oa]|acinzentad[oa]|acobread[oa]|dourad[oa]|turquesa|petr[oó]leo|chocolate';
const MATIZES = 'azul|verde|marrom|castanh[oa]|lour[oa]|loir[oa]|chocolate|rosa|rox[oa]|vermelh[oa]|amarel[oa]|laranja|cinza|bege|pret[oa]';
const MATIZ = new RegExp(`^(?:${MATIZES})$`, 'iu');
const COR_COMPOSTA = new RegExp(
  `(?<![\\p{L}])(?:${MATIZES})` +
    `(?:[\\s-]+(?:${TONS})){1,2}(?![\\p{L}])`,
  'iu',
);
// "Shampoo para cabelo loiro", "forma para chocolate": finalidade, não cor do produto.
const FINALIDADE =
  /(?<![\p{L}])(?:para|p\/|sabor|aroma|cabelos?)\s+(?:cabelos?\s+)?(?:lour[oa]s?|loir[oa]s?|chocolate)(?![\p{L}])/giu;

export function extrairCorDoTexto(textos: Array<string | null | undefined>): string | null {
  const conjunto = textos.filter((t): t is string => typeof t === 'string' && t.length > 0);
  if (conjunto.length === 0) return null;
  const corpus = conjunto.join(' | ').replace(FINALIDADE, ' ');
  const termo = TERMOS.find((t) => t.regex.test(corpus));
  const composta = COR_COMPOSTA.exec(corpus)?.[0];
  // Empate de tamanho = composta já cadastrada ("Azul Claro"): vale a forma canônica.
  if (!composta || (termo && termo.sinonimo.length >= composta.length)) return termo?.canonica ?? null;
  return composta.split(/[\s-]+/).map(palavraDeCor).join(' ');
}

/**
 * Cor de uma variação pelo dicionário, usando SÓ campos curtos e estruturados:
 * o nome da variação e o nome do pai. A `descricao_detalhado` é prosa de marketing
 * por família — cheia de cores incidentais ("desenho colorido", "linha brilhante") que
 * geram falso positivo e, por ser igual para todas as variações, não distingue cor por
 * variação. Excluída de propósito; sem cor no nome, a resolução cai no Vision (foto).
 */
export function extrairCorDeVariacao(
  nomeVariacao: string | null | undefined,
  nomePai: string | null | undefined,
): string | null {
  // Variação primeiro: a composta do pai ("Marrom Dourado") não troca a cor dela ("Dourado").
  // "COR SORTIDO" no nome da variação (nunca no do pai: pintaria todas iguais) só perde para cor real.
  return extrairCorDoTexto([nomeVariacao])
    ?? (nomeDizSortido(nomeVariacao) ? COR_SORTIDO : null)
    ?? extrairCorDoTexto([nomePai]);
}

// Mapa de abreviações comuns de cor (chave em MAIÚSCULAS) → forma por extenso.
const ABREVIACOES_COR: Record<string, string> = {
  AZ: 'Azul', VD: 'Verde', AMA: 'Amarelo', CL: 'Claro',
  ESC: 'Escuro', BCA: 'Branco', BCO: 'Branco', PTO: 'Preto',
};

// Léxico de acentos (chave em MAIÚSCULAS sem acento) → forma acentuada. A planilha
// vem do export interno em CAIXA-ALTA sem acento; restauramos o acento por palavra.
// Palavra ausente aqui mantém o title-case literal (operador ajusta na revisão).
const ACENTOS_COR: Record<string, string> = {
  PETALA: 'Pétala', ORQUIDEA: 'Orquídea', MAGNOLIA: 'Magnólia',
  BOTANICO: 'Botânico', CITRICO: 'Cítrico', SALMAO: 'Salmão',
  BORDO: 'Bordô', MEDIO: 'Médio', ABOBORA: 'Abóbora',
  LILAS: 'Lilás', CAQUI: 'Cáqui', PETROLEO: 'Petróleo',
  BEBE: 'Bebê', CAFE: 'Café', LIMAO: 'Limão', INDIGO: 'Índigo',
};

const SO_LETRAS = /^\p{L}+$/u;
const SO_DIGITOS = /^\d+$/;

// Unidades de metragem/medida: "10 mt", "1 m", "50 cm" são MEDIDA, não "{código} {cor}".
// Quando a metragem vem separada (não colada como "10MT"), o dígito parece código e as
// palavras seguintes parecem cor — bug do lote #48 ("Mt Para Uniforme E Decoração 10").
// Também usada para descartar sufixo de unidade ao FINAL do nome da cor (ex.: "AZ PISCINA
// UND"), que senão conta como palavra extra e estoura MAX_PALAVRAS_COR — bug do lote #33.
const UNIDADES_METRAGEM = new Set(['m', 'mt', 'mts', 'metro', 'metros', 'cm', 'mm', 'un', 'und', 'kg', 'g']);
// "2 em 1", "3 de 4": conector depois do número não abre nome de cor (ADR-0198).
const CONECTORES = new Set(['em', 'de', 'da', 'do', 'com', 'sem', 'para', 'por', 'e', 'a', 'o', 'x']);
// Uma cor real tem 1-2 palavras; corrida maior é frase/descrição, não cor.
const MAX_PALAVRAS_COR = 2;

function titleCase(palavra: string): string {
  return palavra.charAt(0).toUpperCase() + palavra.slice(1).toLowerCase();
}

function palavraDeCor(palavra: string): string {
  const up = palavra.toUpperCase();
  return ABREVIACOES_COR[up] ?? ACENTOS_COR[up] ?? titleCase(palavra);
}

// "REF.0384-0234", "REF JC-009S", "REF: JC 008": REF isolado ("REFERENCIA"/"REFIL" não), pontuação opcional.
const REF = /(?<![\p{L}])REF(?![\p{L}])[.:\s]*/iu;
const TOKEN_CODIGO = /^[\p{L}\d][\p{L}\d/.-]*$/u;
const PREFIXO_CODIGO = /^\p{L}{1,3}$/u; // "JC 008", "T 035", "TC 002"
// "5CM", "2,5CM", "10MT": medida colada, não parte do código nem da cor.
const MEDIDA = /^\d+(?:[.,]\d+)?(?:x\d+(?:[.,]\d+)?)*(?:cm|mm|mts?|m|ml|l|g|kg|und?|unid)\.?$/iu;
const NUMERO = /^\d+(?:[.,]\d+)?$/;
const ehCodigo = (t: string | undefined) => !!t && TOKEN_CODIGO.test(t) && /\d/.test(t) && !MEDIDA.test(t);

/**
 * "RENDA REF.0384-0234 OURO C/20MT" → { cor: 'Ouro', codigo: '0384-0234' }. O código é um token com
 * dígito, com no máximo um prefixo curto só-letras ("JC 008"). Depois dele, medida (5CM, "5 CM") é
 * pulada e a cor são 1-2 palavras só-letras com ao menos uma cor conhecida ("CADERNO" não é cor).
 */
const tokensAposRef = (nome: string): string[] | null => {
  const m = REF.exec(nome);
  // Vírgula/ponto-e-vírgula colados no fim do token são delimitador ('REF JC-004, OURO').
  return m ? nome.slice(m.index + m[0].length).trim().split(/\s+/).map((t) => t.replace(/[,;]+$/, '')).filter(Boolean) : null;
};

/** Código logo após REF ("REF.0384-1555B" → "0384-1555B", "REF JC 008" → "JC 008"), sem olhar a cor. */
export function codigoAposRef(nome: string): string | null {
  const tokens = tokensAposRef(nome);
  if (!tokens) return null;
  if (ehCodigo(tokens[0])) return tokens[0];
  if (PREFIXO_CODIGO.test(tokens[0] ?? '') && ehCodigo(tokens[1])) return `${tokens[0]} ${tokens[1]}`;
  return null;
}

function extrairCorAposRef(nome: string): { cor: string; codigo: string } | null {
  const tokens = tokensAposRef(nome);
  const codigo = codigoAposRef(nome);
  if (!tokens || !codigo) return null;
  let i = codigo.split(' ').length;
  for (;;) {
    if (MEDIDA.test(tokens[i] ?? '') || tokens[i] === '-') i++;
    else if (NUMERO.test(tokens[i] ?? '') && UNIDADES_METRAGEM.has((tokens[i + 1] ?? '').toLowerCase())) i += 2;
    else break;
  }
  const palavras: string[] = [];
  for (; i < tokens.length; i++) {
    const palavra = tokens[i].replace(/[.,;]+$/, '');
    if (!SO_LETRAS.test(palavra)) break;
    palavras.push(palavra);
    if (palavra !== tokens[i]) break; // pontuação final encerra a cor
  }
  if (palavras.length > 0 && UNIDADES_METRAGEM.has(palavras[0].toLowerCase())) palavras.shift(); // "20 MT OURO"
  if (palavras.length > 0 && UNIDADES_METRAGEM.has(palavras[palavras.length - 1].toLowerCase())) palavras.pop();
  if (palavras.length === 0 || palavras.length > MAX_PALAVRAS_COR) return null;
  // A cor abre na primeira palavra: "96 FOLHAS AZUL" não é a cor "Folhas Azul".
  const [primeira] = palavras;
  const conhecida = extrairCorDoTexto([primeira]) !== null
    || MATIZ.test(primeira)
    || ['BCA', 'BCO', 'PTO', 'AZ', 'VD', 'AMA'].includes(primeira.toUpperCase());
  if (!conhecida) return null;
  return { cor: palavras.map(palavraDeCor).join(' '), codigo };
}

/**
 * Produtos cujo NOME traz "{código} {cor}" (ex.: "... 1354 VERMELHO TOMATE 10MT"):
 * devolve o código e o nome literal da cor (abreviações expandidas + title-case).
 * Sem esse padrão (nenhum dígito-puro seguido de palavra só-letras) → null (usa o dicionário).
 */
export function extrairCorECodigo(nome: string): { cor: string; codigo: string } | null {
  const ref = extrairCorAposRef(nome ?? '');
  if (ref) return ref;
  const tokens = (nome ?? '').trim().split(/\s+/).filter(Boolean);
  // Último dígito-puro seguido de token só-letras (a cor fica perto do fim, antes do tamanho).
  let idx = -1;
  for (let i = 0; i < tokens.length - 1; i++) {
    if (SO_DIGITOS.test(tokens[i]) && SO_LETRAS.test(tokens[i + 1]) && !CONECTORES.has(tokens[i + 1].toLowerCase())) idx = i;
  }
  if (idx < 0) return null;

  // "10 mt ..." → o dígito é metragem, não código. Não é o padrão "{código} {cor}".
  if (UNIDADES_METRAGEM.has(tokens[idx + 1].toLowerCase())) return null;

  const codigo = tokens[idx];
  const palavras: string[] = [];
  for (let i = idx + 1; i < tokens.length; i++) {
    if (!SO_LETRAS.test(tokens[i])) break; // tamanho (10MT) / token misto encerra a cor
    palavras.push(tokens[i]);
  }
  // Sufixo de unidade do fornecedor ao final ("... COR UND") não é parte do nome da cor.
  if (palavras.length > 0 && UNIDADES_METRAGEM.has(palavras[palavras.length - 1].toLowerCase())) {
    palavras.pop();
  }
  // Corrida longa (ex.: "para uniforme e decoração") não é cor → cai no dicionário.
  if (palavras.length > MAX_PALAVRAS_COR) return null;
  return { cor: palavras.map(palavraDeCor).join(' '), codigo };
}
