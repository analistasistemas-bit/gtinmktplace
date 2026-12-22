// 'Sortido' = pacote com peças de cores diferentes. Não confundir com 'Multicolor' (UMA peça com
// várias cores). Fora do DICIONARIO_CORES de propósito: ele também alimenta Modelo e kits, onde
// "sortido" não é cor a bloquear (ADR-0004, adendo 2026-12-21).
export const COR_SORTIDO = 'Sortido';

const RE_SORTIDO = /(?<![\p{L}])sortid[oa]s?(?![\p{L}])/iu;
// "TAMANHOS SORTIDOS", "ESTAMPAS SORTIDAS": o sortimento é de outra coisa, não de cor.
const RE_SORTIDO_DE_OUTRO_EIXO =
  /(?<![\p{L}])(?:tam|tamanhos?|medidas?|modelos?|formatos?|n[uú]meros?|numera[cç][aã]o|estampas?|desenhos?|letras?)\.?\s+sortid[oa]s?(?![\p{L}])/iu;

export function nomeDizSortido(nome: string | null | undefined): boolean {
  return !!nome && RE_SORTIDO.test(nome) && !RE_SORTIDO_DE_OUTRO_EIXO.test(nome);
}

// Exige a palavra "cor(es)" colada (com no máximo dois adjetivos no meio): "CORES VARIADAS E SORTIDAS"
// sim, "TAMANHOS SORTIDOS" e "colorido sortido" não.
const RE_CORES_SORTIDAS = /(?<![\p{L}])cor(?:es)?\s+(?:\p{L}+\s+){0,2}sortid[oa]s?(?![\p{L}])/iu;

/**
 * A descrição da planilha declara "cores sortidas"? NÃO define a cor (a descrição é da família e pode
 * falar da linha toda): só libera a opção 'Sortido' no Vision, que confirma na foto de cada variação.
 */
export function descricaoDizCoresSortidas(descricao: string | null | undefined): boolean {
  return !!descricao && RE_CORES_SORTIDAS.test(descricao);
}

/** Todas as cores reais da família são 'Sortido': não há escolha de cor para o comprador. */
export function soSortido(cores: readonly string[]): boolean {
  return cores.length > 0 && cores.every((c) => c === COR_SORTIDO);
}
