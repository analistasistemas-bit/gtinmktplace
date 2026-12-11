// Título por partição (ADR-0048). Cada anúncio de um produto split precisa de um título DISTINTO
// (o ML baixa títulos idênticos do mesmo produto como duplicado → forbidden). A partição 0 reusa o
// título da família (o caller não chama esta função). Desde 11/12 (decisão do Diego, ADR-0048
// emenda) as partições >0 levam o título da família — já revisado pelo operador — mais UMA palavra
// de busca fixa por partição. Antes a IA gerava e o fallback cravava a cor; com o código REF fora
// do título, cores como "Ouro JC-001"/"Ouro JC-022" viravam todas "Ouro" e colidiam.

const TITULO_MAX = 60;

export interface CorParticaoTitulo {
  codigo: string;
  cor: string | null;
  preco: number;
}

export interface OpcoesTituloParticao {
  nome: string; // familia.nome_pai (fonte de verdade do produto)
  descricao_detalhado: string; // familia.descricao_pai
  unidade?: string | null;
  cores: CorParticaoTitulo[]; // só as cores DESTA partição
  tituloBase: string; // título da partição 0 (familia.titulo_ml) — referência de unicidade
  particao: number; // índice (>0) desta partição
  modelo?: string; // ADR-0074 — resolvido pelo caller (publicar-split-ml)
  /** familias.fornecedor — só para o mapa de marcas corrigir a grafia (ADR-0099). */
  fornecedor?: string | null;
}

// Ordem fixa: a partição N usa sempre a mesma palavra → idempotente entre republicações.
const PALAVRAS_FAIXA = ['Artesanato', 'Costura', 'Decoração', 'Acabamento'];
const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Título-base + palavra da partição. Derruba PALAVRA INTEIRA do fim do base para caber em 60,
 * nunca corta token; o discriminador nunca cai. Palavra já presente no base é pulada.
 */
export function tituloParticaoDeterministico(tituloBase: string, particao: number): string {
  // ADR-0099: pipe de título legado sai antes de tokenizar.
  const palavras = tituloBase.replace(/\|/g, ' ').trim().split(/\s+/).filter(Boolean);
  const noBase = new Set(palavras.map(semAcento));
  const livres = PALAVRAS_FAIXA.filter((p) => !noBase.has(semAcento(p)));
  // ponytail: com mais partições que palavras, ordinal ("Opção 6") — distinto, ainda que pobre.
  const discriminador = livres[particao - 1] ?? `Opção ${particao + 1}`;
  while (palavras.length > 1 && `${palavras.join(' ')} ${discriminador}`.length > TITULO_MAX) palavras.pop();
  // Corte não deixa conectivo pendurado ("…Vestido de Costura").
  while (palavras.length > 1 && /^(de|da|do|das|dos|e|para|com|em|a|o)$/i.test(palavras[palavras.length - 1])) palavras.pop();
  const titulo = `${palavras.join(' ')} ${discriminador}`.trim();
  return titulo.length > TITULO_MAX ? titulo.slice(0, TITULO_MAX).trim() : titulo;
}

export function gerarTituloParticao(opts: OpcoesTituloParticao): Promise<string> {
  return Promise.resolve(tituloParticaoDeterministico(opts.tituloBase, opts.particao));
}
