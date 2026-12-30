// ADR-0170, emenda 2026-12-29 (2) — aba "Por produto": em quais campanhas um produto está e para quais foi convidado.
import {
  abaDa, anuncioInativo, corDeReferencia, convidadoAbaixoDoPiso, ehCupom, mlbExibido, naVisao, PRECO_MIN_PROMOCAO, type PaiDoItem, type Participacao, type Promocao, type SemaforoPromo,
} from '@/lib/promocoes';
import { casaFaceta, escreverFacetas, filtroAtivo, lerFaceta, type DefFacetaUrl, type FiltroValores } from '@/lib/faceta';
import { paiDoItem, palavrasBusca, textoDeBusca } from '@/lib/promocao-simulacao';
import { formatarNomeProduto } from '@/lib/texto';

export type SituacaoProduto = 'participando' | 'convidado';
export interface LinhaCampanha {
  grupo: SituacaoProduto;
  /** Relâmpago: convite para outro horário numa linha que já participa. A projeção gravada é da oferta atual. */
  outroHorario: boolean;
  /** Anúncio fora do ar no ML (pausado, sem estoque, encerrado): convite não aparece; participação fica, para poder sair. */
  inativo: boolean;
  /** Semáforo e lucro garantidos da linha, sem a parte do ML. Convite de outro horário não tem cálculo próprio. */
  resultado: SemaforoPromo; lucro: number | null;
  promocao: Promocao; item: Participacao;
  /** Produto PAI; sem vínculo, o MLB exibido. */
  chave: string; codigoPai: string | null; nome: string; texto: string;
}
/** Campanha com as variações (anúncios) do produto que estão nela. */
export interface BlocoCampanha { promocao: Promocao; linhas: LinhaCampanha[] }
export interface ProdutoPromocoes {
  chave: string; codigoPai: string | null; nome: string; thumbnail: string | null;
  participando: BlocoCampanha[]; convidado: BlocoCampanha[];
}

/** Campanha ativa ou futura, sem cupom. */
export function campanhasVivas(promocoes: Promocao[], agoraMs: number): Promocao[] {
  return promocoes.filter((p) => !ehCupom(p.tipo) && ['ativas', 'futuras'].includes(abaDa(p, agoraMs) ?? ''));
}

/** Linhas prontas para a busca, uma vez por carga: o texto normalizado não é refeito a cada tecla. */
export function indexarCampanhas({ itens, promocoes, pais, agoraMs, noAr }: {
  itens: Participacao[]; promocoes: Promocao[]; pais: Map<string, PaiDoItem>; agoraMs: number; noAr: ReadonlyMap<string, boolean>;
}): LinhaCampanha[] {
  const vivas = new Map(campanhasVivas(promocoes, agoraMs).map((p) => [p.promocao_id, p]));
  return itens.flatMap((item) => {
    const promocao = vivas.get(item.promocao_id);
    if (!promocao) return [];
    const pai = paiDoItem(item, pais);
    const inativo = anuncioInativo(item, noAr);
    const base = {
      promocao, item, inativo, chave: pai?.codigo_pai ?? mlbExibido(item), codigoPai: pai?.codigo_pai ?? null,
      nome: pai?.nome ?? (formatarNomeProduto(item.titulo) || mlbExibido(item)),
      texto: textoDeBusca(item, pai ? [pai.nome, pai.codigo_pai] : []),
    };
    const participa = naVisao(item, 'participando');
    // O piso do convite de outro horário é o teto da faixa dele: `preco_avaliado` é o da oferta atual.
    const abaixoDoPiso = participa ? item.preco_max != null && item.preco_max < PRECO_MIN_PROMOCAO : convidadoAbaixoDoPiso(item);
    const linhas: LinhaCampanha[] = [];
    const daOferta = { resultado: item.pior_semaforo, lucro: piorLucro(item) };
    if (participa) linhas.push({ ...base, ...daOferta, grupo: 'participando', outroHorario: false });
    if (naVisao(item, 'convidados') && !abaixoDoPiso) linhas.push({
      ...base, ...(participa ? { resultado: 'indisponivel' as const, lucro: null } : daOferta), grupo: 'convidado', outroHorario: participa,
    });
    return linhas;
  });
}

/** Menor lucro entre as cores na situação da linha. A cor de referência é a de menor líquido, que com custos diferentes
 *  pode não ser a que mais perde. Sem referência (kit a conferir, sem líquido) → null. */
function piorLucro(item: Participacao): number | null {
  if (item.preco_avaliado == null || !corDeReferencia(item)) return null;
  const lucros = item.projecao.flatMap((c) => (c.semaforo === item.pior_semaforo && c.liquido != null && c.custo != null ? [c.liquido - c.custo] : []));
  return lucros.length > 0 ? Math.min(...lucros) : null;
}

export const MIN_BUSCA = 2;
export const buscaValida = (termo: string) => termo.replace(/#/g, '').trim().length >= MIN_BUSCA;

const fimMs = (l: LinhaCampanha) => (l.promocao.fim ? Date.parse(l.promocao.fim) : Infinity);
const porFim = (a: LinhaCampanha, b: LinhaCampanha) =>
  (fimMs(a) === fimMs(b) ? 0 : fimMs(a) - fimMs(b)) || a.item.ml_item_id.localeCompare(b.item.ml_item_id);

// ── Filtros (ADR-0218): Resultado e Situação, na URL ──
export type FacetaProduto = 'resultado' | 'situacao';
export interface FiltroProduto { resultado: FiltroValores<SemaforoPromo> | null; situacao: FiltroValores<SituacaoProduto> | null }
export const SEM_FILTRO: FiltroProduto = { resultado: null, situacao: null };
// Parâmetro próprio para o "não é": `nao` é de outras abas da mesma página.
const DEFS: readonly DefFacetaUrl<FacetaProduto>[] = [
  { faceta: 'resultado', param: 'resultado', paramNao: 'naoproduto', validos: ['verde', 'amarelo', 'vermelho', 'indisponivel'] },
  { faceta: 'situacao', param: 'situacao', paramNao: 'naoproduto', validos: ['participando', 'convidado'] },
];
export const lerFiltroProduto = (sp: URLSearchParams): FiltroProduto => ({ resultado: lerFaceta(sp, DEFS[0]), situacao: lerFaceta(sp, DEFS[1]) });
export function escreverFiltroProduto(atual: URLSearchParams, f: FiltroProduto): URLSearchParams {
  const p = new URLSearchParams(atual);
  ['resultado', 'situacao', 'naoproduto'].forEach((k) => p.delete(k));
  escreverFacetas(p, f, DEFS);
  return p;
}
export const temFiltro = (f: FiltroProduto) => filtroAtivo(f.resultado) || filtroAtivo(f.situacao);

const conviteInativo = (l: LinhaCampanha) => l.inativo && l.grupo === 'convidado';
const casaFiltro = (l: LinhaCampanha, f: FiltroProduto, exceto?: FacetaProduto) =>
  (exceto === 'resultado' || casaFaceta(f.resultado, (v) => v === l.resultado))
  && (exceto === 'situacao' || casaFaceta(f.situacao, (v) => v === l.grupo));
/** Linhas da busca; busca curta demais não restringe (quem lista sem busca é o filtro). */
function daBusca(linhas: LinhaCampanha[], termo: string): LinhaCampanha[] {
  if (!buscaValida(termo)) return linhas;
  const palavras = palavrasBusca(termo);
  return linhas.filter((l) => palavras.every((p) => l.texto.includes(p)));
}
const consulta = (termo: string, f: FiltroProduto) => buscaValida(termo) || temFiltro(f);

/** Convites que a busca e o filtro trariam, mas não aparecem porque o anúncio está fora do ar. */
export function convitesInativos(linhas: LinhaCampanha[], termo: string, f: FiltroProduto = SEM_FILTRO): number {
  return consulta(termo, f) ? daBusca(linhas, termo).filter((l) => conviteInativo(l) && casaFiltro(l, f)).length : 0;
}

/** Contagem por linha (variação na campanha): cada filtro com a busca e o outro filtro, nunca ele mesmo. */
export function contagensProduto(linhas: LinhaCampanha[], termo: string, f: FiltroProduto): Record<FacetaProduto, Map<string, number>> {
  const c = { resultado: new Map<string, number>(), situacao: new Map<string, number>() };
  const somar = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const l of daBusca(linhas, termo)) {
    if (conviteInativo(l)) continue;
    if (casaFiltro(l, f, 'resultado')) somar(c.resultado, l.resultado);
    if (casaFiltro(l, f, 'situacao')) somar(c.situacao, l.grupo);
  }
  return c;
}

// Participando: o pior primeiro (é onde a loja já está exposta). Convidado: o melhor primeiro. Sem cálculo, sempre no fim.
const PESO: Record<SemaforoPromo, number> = { vermelho: 0, amarelo: 1, verde: 2, indisponivel: 3 };
function porResultado(a: LinhaCampanha, b: LinhaCampanha): number {
  if (a.resultado === 'indisponivel' || b.resultado === 'indisponivel') return PESO[a.resultado] - PESO[b.resultado];
  const pior = PESO[a.resultado] - PESO[b.resultado] || (a.lucro ?? 0) - (b.lucro ?? 0);
  return a.grupo === 'participando' ? pior : -pior;
}

function porCampanha(linhas: LinhaCampanha[]): BlocoCampanha[] {
  const blocos = new Map<string, BlocoCampanha>();
  // A primeira linha de cada campanha é a que a representa: o Map guarda a ordem de chegada.
  for (const l of [...linhas].sort((a, b) => porResultado(a, b) || porFim(a, b))) {
    const b = blocos.get(l.promocao.promocao_id) ?? { promocao: l.promocao, linhas: [] };
    b.linhas.push(l);
    blocos.set(l.promocao.promocao_id, b);
  }
  return [...blocos.values()];
}

/** Produtos da busca e do filtro, em ordem alfabética; só as linhas que casam entram no bloco. */
export function buscarProdutos(linhas: LinhaCampanha[], termo: string, f: FiltroProduto = SEM_FILTRO): ProdutoPromocoes[] {
  if (!consulta(termo, f)) return [];
  const produtos = new Map<string, LinhaCampanha[]>();
  for (const l of daBusca(linhas, termo)) {
    if (conviteInativo(l) || !casaFiltro(l, f)) continue;
    const p = produtos.get(l.chave);
    if (p) p.push(l); else produtos.set(l.chave, [l]);
  }
  return [...produtos.values()].map((ls) => ({
    chave: ls[0].chave, codigoPai: ls[0].codigoPai, nome: ls[0].nome, thumbnail: ls.find((l) => l.item.thumbnail)?.item.thumbnail ?? null,
    participando: porCampanha(ls.filter((l) => l.grupo === 'participando')), convidado: porCampanha(ls.filter((l) => l.grupo === 'convidado')),
  })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base', numeric: true }) || a.chave.localeCompare(b.chave));
}

const visaoDe = (l: LinhaCampanha) => (l.grupo === 'convidado' ? 'convidados' : 'participando');

/** Detalhe da campanha com todas as variações do produto; sem produto vinculado, só o anúncio. */
export function urlCampanha(l: LinhaCampanha): string {
  if (!l.codigoPai) return urlDetalhe(l);
  return `/promocoes/${encodeURIComponent(l.promocao.promocao_id)}?${new URLSearchParams({ visao: visaoDe(l), pai: l.codigoPai })}`;
}

/** Detalhe da campanha na visão da ação, filtrado pelo anúncio que a operação usa. */
export function urlDetalhe(l: LinhaCampanha): string {
  const q = new URLSearchParams({ visao: visaoDe(l), q: l.item.ml_item_id });
  return `/promocoes/${encodeURIComponent(l.promocao.promocao_id)}?${q}`;
}
