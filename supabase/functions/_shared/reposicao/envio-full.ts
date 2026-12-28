// ADR-0233 — quanto enviar ao Full por SKU. Puro e sem imports (como calculo.ts): carregado pelo front.
// `v` é a velocidade final da Reposição (ADR-0207): aqui não há segunda conta de demanda.

/** Mínimo de unidades por PRODUTO (não por variação). */
export const MINIMO_PRODUTO = 15;

export interface SkuEnvio { codigo: string; v: number; casa: number; aCaminho: number; naoRepor: boolean }
/** `falta` é só o que o GIRO pede além da casa e do que está a caminho: o mínimo e o piso não geram compra. */
export interface LinhaEnvio { codigo: string; ideal: number; enviar: number; falta: number }
export interface EnvioProduto { ideal: number; enviar: number; falta: number; linhas: LinhaEnvio[] }

const EPS = 1e-9;

/** Reparte `total` inteiro na proporção dos pesos, pelo maior resto (empate: maior peso, depois código). */
function repartir(total: number, partes: { codigo: string; peso: number }[]): Map<string, number> {
  const soma = partes.reduce((a, p) => a + p.peso, 0);
  if (soma <= 0) return new Map();
  const cotas = partes.map((p) => {
    const cota = (total * p.peso) / soma;
    const base = Math.floor(cota + EPS);
    return { ...p, base, resto: cota - base };
  });
  let sobra = total - cotas.reduce((a, c) => a + c.base, 0);
  const ordem = [...cotas].sort((a, b) => b.resto - a.resto || b.peso - a.peso || a.codigo.localeCompare(b.codigo));
  for (const c of ordem) { if (sobra-- <= 0) break; c.base++; }
  return new Map(cotas.map((c) => [c.codigo, c.base]));
}

export function calcularEnvio(skus: SkuEnvio[], giro: number): EnvioProduto {
  const casaDe = (s: SkuEnvio) => Math.max(0, s.casa);
  const giram = skus.filter((s) => !s.naoRepor && s.v > EPS).map((s) => ({ codigo: s.codigo, peso: s.v }));
  // Sem nenhuma venda: o mínimo vai em partes iguais para quem tem o que enviar.
  const alvos = giram.length ? giram
    : skus.filter((s) => !s.naoRepor && casaDe(s) > 0).map((s) => ({ codigo: s.codigo, peso: 1 }));
  const totalGiro = Math.ceil(giram.reduce((a, p) => a + p.peso, 0) * giro - EPS);
  const ideais = repartir(Math.max(MINIMO_PRODUTO, totalGiro), alvos);
  const doGiro = repartir(totalGiro, giram);

  const linhas = skus.map((s): LinhaEnvio => {
    const casa = casaDe(s);
    // Piso: o que fica em casa para de vender quando o produto entra no Full.
    const ideal = Math.max(ideais.get(s.codigo) ?? 0, casa > 0 ? 1 : 0);
    return { codigo: s.codigo, ideal, enviar: Math.min(ideal, casa), falta: Math.max(0, (doGiro.get(s.codigo) ?? 0) - casa - s.aCaminho) };
  });
  const soma = (c: 'ideal' | 'enviar' | 'falta') => linhas.reduce((a, l) => a + l[c], 0);
  return { ideal: soma('ideal'), enviar: soma('enviar'), falta: soma('falta'), linhas };
}
