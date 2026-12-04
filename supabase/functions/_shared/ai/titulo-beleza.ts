import { TITULO_MAX } from './titulo-montar.ts';

// Título de cosmético ancorado no nome da planilha (ADR-0213). Função pura: `null` = usar o caminho atual.

// "UVA" fica de fora de propósito: "Brilho Uva" é a fruta, não a sigla.
export const SIGLAS_BELEZA: readonly string[] = ['SOS', 'BTX', 'FPS', 'UV'];

// Ordem de corte quando passa de 60. `depoisDe`: só vale logo após essa palavra.
export const DISPENSAVEIS_BELEZA: readonly { palavra: string; depoisDe?: string }[] = [
  { palavra: 'Creme', depoisDe: 'Coloração' },
  { palavra: 'Profissional' },
];

const CONECTORES = new Set(['de', 'da', 'do', 'dos', 'das', 'e', 'para', 'com', 'em', 'o', 'a', 'os', 'as', 'no', 'na', 'ao']);
// "liquida" solto fica: é termo do produto ("Base Liquida").
const RE_PROMOCAO = /(?<![\p{L}\d])(?:promo[çc][aã]o|oferta|liquida[çc][aã]o)(?![\p{L}\d])\s*[-–:]?\s*/giu;
// Limite de token dos dois lados: "X500ML"/"REF_500ML" (código) não é medida; número e unidade só
// separados por espaço/tab na mesma linha ("Lote 500\n\nML é…" não é medida).
const RE_MEDIDA = /(?<![\p{L}\p{N}_.,])\d+(?:[.,]\d+)?[ \t]*(?:ml|l|g|kg|mg)(?!\p{L})/giu;

const norm = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const maiuscula1 = (t: string) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
const medidaChave = (m: string) => norm(m).replace(/\s/g, '').replace(',', '.');

function caixa(tok: string, ant: string | undefined): string {
  if (/\d/.test(tok)) return tok;
  const baixa = tok.toLowerCase();
  const alta = tok.toUpperCase();
  if (baixa === alta) return tok; // sem letra ("+")
  if (SIGLAS_BELEZA.includes(alta)) return alta;
  if (tok.length === 1 && ant && /^vit(?:amina)?$/.test(norm(ant))) return tok; // "Vitamina E" / "Vit E"
  const primeira = ant === undefined;
  if (!primeira && CONECTORES.has(baixa)) return baixa === 'a' || baixa === 'o' ? tok : baixa; // "Vitamina A": a/o mantêm a caixa
  if (tok !== baixa && tok !== alta) return tok; // caixa mista: "desColore", "GreenMax", "Pó"
  return maiuscula1(tok);
}

export function tituloBeleza(
  nomePai: string,
  a: { descricaoPai: string; produto: string; medida: string },
): string | null {
  // 1. promoção fora; 2. parênteses desembrulhados
  let t = nomePai.replace(RE_PROMOCAO, ' ').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(?:[-–]\s+)+|(?:\s+[-–])+$/g, '').trim();

  // 3. separador " - " / " – "
  const partes = t.split(/\s+[-–]\s+/).map((p) => p.trim()).filter(Boolean);
  const tipo = norm(a.produto.trim().split(/\s+/)[0] ?? '');
  // ponytail: só o caso de 2 partes move o tipo para a frente; 3+ viram espaço.
  const [esq, dir] = partes;
  const primeira = (p: string) => norm(p.split(/\s+/)[0] ?? '');
  t = partes.length === 2 && tipo && primeira(dir) === tipo && primeira(esq) !== tipo
    ? `${dir} ${esq}` : partes.join(' ');

  // 4. caixa; 5. repetição em sequência
  const tokens: string[] = [];
  for (const tok of t.split(/\s+/).filter(Boolean)) {
    const ant = tokens[tokens.length - 1];
    const novo = caixa(tok, ant);
    if (ant !== undefined && !/\d/.test(novo) && norm(ant) === norm(novo)) continue;
    tokens.push(novo);
  }

  // 6. medida: só se o nome não tem e a IA acertou uma que está na fonte
  const palavrasDoNome = tokens.length; // a medida acrescentada não conta como palavra
  const montar = () => tokens.join(' ');
  if (!montar().match(RE_MEDIDA) && a.medida.trim()) {
    const alvo = a.medida.match(RE_MEDIDA)?.[0];
    if (alvo) {
      const iguais = `${nomePai} ${a.descricaoPai}`.match(RE_MEDIDA)
        ?.filter((m) => medidaChave(m) === medidaChave(alvo));
      // só se ocorre exatamente 1x: com 2+ (ex.: "shampoo 300ml e condicionador 300ml") é ambígua
      const achada = iguais?.length === 1 ? iguais[0] : undefined;
      if (achada) tokens.push(achada.replace(/\s/g, ''));
    }
  }

  // 7. teto de 60
  for (const d of DISPENSAVEIS_BELEZA) {
    if (montar().length <= TITULO_MAX) break;
    const i = tokens.findIndex((tok, k) => tok === d.palavra && (!d.depoisDe || tokens[k - 1] === d.depoisDe));
    if (i >= 0) tokens.splice(i, 1);
  }
  const titulo = montar();
  if (titulo.length > TITULO_MAX) return null;

  // 8. sanidade
  if (palavrasDoNome < 2) return null;
  const produto = new Set(norm(a.produto).split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  if (!produto.has(norm(tokens[0]))) return null; // 1ª palavra tem de ser do tipo do produto
  return titulo;
}
