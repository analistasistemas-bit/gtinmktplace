// Emenda ADR-0044 (2026-12-02): em categoria de Beleza (raiz MLB1246) sem atributo de cor, a cor
// nunca é cravada no título — "Shampoo Rosa Mosqueta … Rosa" afirmava uma cor que o produto não tem.
// Decisão pura: quem chama lê schema e raiz; aqui só se decide o que vetar e se o campo é descartado.
import { ehCorIndefinida } from './indefinida.ts';
import { extrairCorDeVariacao, extrairCorECodigo } from './extrair.ts';

/** Cor única que o pipeline cravaria hoje, ou a já descartada reconhecida pelo nome. [] = nada a vetar. */
export function coresCandidatas(
  coresEfetivas: string[],
  variacoes: Array<{ cor: string | null; nome: string | null }>,
  nomePai: string,
): string[] {
  if (coresEfetivas.length === 1) return [coresEfetivas[0]];
  if (coresEfetivas.length > 1) return [];
  // Sem cor efetiva: a cor descartada antes (null/'Outra') volta a ser lida do nome no reprocesso,
  // na mesma ordem do worker (process-familia, passo 3) — é ela que vetamos.
  const extraidas = new Set(
    variacoes.filter((v) => ehCorIndefinida(v.cor)).map((v) => {
      const comCodigo = extrairCorECodigo(v.nome ?? '');
      return comCodigo ? `${comCodigo.cor} ${comCodigo.codigo}` : extrairCorDeVariacao(v.nome, nomePai);
    }),
  );
  const [unica] = extraidas;
  return extraidas.size === 1 && unica ? [unica] : [];
}
