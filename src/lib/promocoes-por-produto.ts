// ADR-0170, emenda 2026-12-29 (2) — aba "Por produto": em quais campanhas um produto está e para quais foi convidado.
import {
  abaDa, convidadoAbaixoDoPiso, ehCupom, mlbExibido, naVisao, PRECO_MIN_PROMOCAO, type PaiDoItem, type Participacao, type Promocao,
} from '@/lib/promocoes';
import { paiDoItem, palavrasBusca, textoDeBusca } from '@/lib/promocao-simulacao';
import { formatarNomeProduto } from '@/lib/texto';

export interface LinhaCampanha {
  grupo: 'participando' | 'convidado';
  /** Relâmpago: convite para outro horário numa linha que já participa. A projeção gravada é da oferta atual. */
  outroHorario: boolean;
  promocao: Promocao; item: Participacao;
  /** Produto PAI; sem vínculo, o MLB exibido. */
  chave: string; codigoPai: string | null; nome: string; texto: string;
}
export interface ProdutoPromocoes {
  chave: string; codigoPai: string | null; nome: string; thumbnail: string | null;
  participando: LinhaCampanha[]; convidado: LinhaCampanha[];
}

/** Campanha ativa ou futura, sem cupom. */
export function campanhasVivas(promocoes: Promocao[], agoraMs: number): Promocao[] {
  return promocoes.filter((p) => !ehCupom(p.tipo) && ['ativas', 'futuras'].includes(abaDa(p, agoraMs) ?? ''));
}

/** Linhas prontas para a busca, uma vez por carga: o texto normalizado não é refeito a cada tecla. */
export function indexarCampanhas({ itens, promocoes, pais, agoraMs }: {
  itens: Participacao[]; promocoes: Promocao[]; pais: Map<string, PaiDoItem>; agoraMs: number;
}): LinhaCampanha[] {
  const vivas = new Map(campanhasVivas(promocoes, agoraMs).map((p) => [p.promocao_id, p]));
  return itens.flatMap((item) => {
    const promocao = vivas.get(item.promocao_id);
    if (!promocao) return [];
    const pai = paiDoItem(item, pais);
    const base = {
      promocao, item, chave: pai?.codigo_pai ?? mlbExibido(item), codigoPai: pai?.codigo_pai ?? null,
      nome: pai?.nome ?? (formatarNomeProduto(item.titulo) || mlbExibido(item)),
      texto: textoDeBusca(item, pai ? [pai.nome, pai.codigo_pai] : []),
    };
    const participa = naVisao(item, 'participando');
    // O piso do convite de outro horário é o teto da faixa dele: `preco_avaliado` é o da oferta atual.
    const abaixoDoPiso = participa ? item.preco_max != null && item.preco_max < PRECO_MIN_PROMOCAO : convidadoAbaixoDoPiso(item);
    const linhas: LinhaCampanha[] = [];
    if (participa) linhas.push({ ...base, grupo: 'participando', outroHorario: false });
    if (naVisao(item, 'convidados') && !abaixoDoPiso) linhas.push({ ...base, grupo: 'convidado', outroHorario: participa });
    return linhas;
  });
}

export const MIN_BUSCA = 2;
export const buscaValida = (termo: string) => termo.trim().length >= MIN_BUSCA;

const fimMs = (l: LinhaCampanha) => (l.promocao.fim ? Date.parse(l.promocao.fim) : Infinity);
const porFim = (a: LinhaCampanha, b: LinhaCampanha) =>
  (fimMs(a) === fimMs(b) ? 0 : fimMs(a) - fimMs(b)) || a.item.ml_item_id.localeCompare(b.item.ml_item_id);

/** Produtos que casam com a busca, em ordem alfabética; só as linhas que casam entram no bloco. */
export function buscarProdutos(linhas: LinhaCampanha[], termo: string): ProdutoPromocoes[] {
  if (!buscaValida(termo)) return [];
  const palavras = palavrasBusca(termo);
  const produtos = new Map<string, ProdutoPromocoes>();
  for (const l of linhas) {
    if (!palavras.every((p) => l.texto.includes(p))) continue;
    const p = produtos.get(l.chave)
      ?? { chave: l.chave, codigoPai: l.codigoPai, nome: l.nome, thumbnail: null, participando: [], convidado: [] };
    p.thumbnail ??= l.item.thumbnail;
    p[l.grupo].push(l);
    produtos.set(l.chave, p);
  }
  for (const p of produtos.values()) { p.participando.sort(porFim); p.convidado.sort(porFim); }
  return [...produtos.values()].sort((a, b) =>
    a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base', numeric: true }) || a.chave.localeCompare(b.chave));
}

/** Detalhe da campanha na visão da ação, filtrado pelo anúncio que a operação usa. */
export function urlDetalhe(l: LinhaCampanha): string {
  const q = new URLSearchParams({ visao: l.grupo === 'convidado' ? 'convidados' : 'participando', q: l.item.ml_item_id });
  return `/promocoes/${encodeURIComponent(l.promocao.promocao_id)}?${q}`;
}
