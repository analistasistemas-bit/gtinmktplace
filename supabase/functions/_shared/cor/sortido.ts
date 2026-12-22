// 'Sortido' = pacote com peças de cores diferentes. Não confundir com 'Multicolor' (UMA peça com
// várias cores). Fora do DICIONARIO_CORES de propósito: ele também alimenta Modelo e kits, onde
// "sortido" não é cor a bloquear (ADR-0004, adendo 2026-12-21).
export const COR_SORTIDO = 'Sortido';

const RE_SORTIDO = /(?<![\p{L}])sortid[oa]s?(?![\p{L}])/iu;
const RE_COR_SORTIDA = /(?<![\p{L}])cor(?:es)?\s+sortid[oa]s?(?![\p{L}])/iu;
// "TAMANHOS SORTIDOS", "TAMANHOS DIVERSOS SORTIDOS": o sortimento é de outra coisa, não de cor.
// "TAMANHO UNICO SORTIDO" e "TAMANHO M SORTIDO" fixam o tamanho: aí o sortimento é de cor.
const RE_SORTIDO_DE_OUTRO_EIXO =
  /(?<![\p{L}])(?:tam|tamanhos?|medidas?|modelos?|tipos?|formatos?|n[uú]meros?|numera[cç][aã]o|estampas?|estampad[oa]s?|desenhos?|letras?)\.?\s+(?:(?:e|divers[oa]s|variad[oa]s|diferentes)\s+)*sortid[oa]s?(?![\p{L}])/iu;

export function nomeDizSortido(nome: string | null | undefined): boolean {
  if (!nome) return false;
  return RE_COR_SORTIDA.test(nome) || (RE_SORTIDO.test(nome) && !RE_SORTIDO_DE_OUTRO_EIXO.test(nome));
}

// Entre "cores" e "sortidas" só adjetivo de cor: "CORES VARIADAS E SORTIDAS" sim, "COR DOURADA
// TAMANHOS SORTIDOS" e "colorido sortido" não.
const RE_CORES_SORTIDAS =
  /(?<![\p{L}])cor(?:es)?\s+(?:(?:e|variadas?|diversas?|diferentes|vivas?|vibrantes?|mistas?|lindas?)\s+)*sortid[oa]s?(?![\p{L}])/iu;

/**
 * A descrição da planilha declara "cores sortidas"? NÃO define a cor (a descrição é da família e pode
 * falar da linha toda): só libera a opção 'Sortido' no Vision, que confirma na foto de cada variação.
 */
export function descricaoDizCoresSortidas(descricao: string | null | undefined): boolean {
  return !!descricao && RE_CORES_SORTIDAS.test(descricao);
}

/** Todas as cores reais são sortidas (inclui a com código, "Sortido 455"): o comprador não escolhe cor. */
export function soSortido(cores: readonly string[]): boolean {
  return cores.length > 0 && cores.every(nomeDizSortido);
}
