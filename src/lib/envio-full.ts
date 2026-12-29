// ADR-0233 — aba "Envio ao Full": preferências, linhas da lista e o texto copiado. Puro (fora o localStorage).
import { criarRegistroColunas, type DefColuna } from '@/lib/colunas';
import { calcularEnvio, type EnvioProduto, type LinhaEnvio } from '../../supabase/functions/_shared/reposicao/envio-full';
import type { SituacaoFull } from '../../supabase/functions/_shared/reposicao/tipos';
import { familiaForaDeLinha, type FamiliaVisao } from '@/hooks/useReposicao';

export const GIROS = [30, 60, 90] as const;
export const GIRO_PADRAO = 60;
export const GIRO_MAX = 120;
export const LIMITE_MAX = 1_000_000;

/** Inteiro de 1 a `max`, só dígitos (recusa "", "1e2", "60,5"); senão null. */
export function lerInteiro(texto: string | null, max: number): number | null {
  if (!texto || !/^\d+$/.test(texto.trim())) return null;
  const n = Number(texto);
  return n >= 1 && n <= max ? n : null;
}

// Por loja: o limite do ML e o giro de uma org não valem para outra aberta no mesmo navegador.
const chave = (org: string | null, campo: 'giro' | 'limite') => `publiai:envio-full:${campo}:${org ?? ''}`;
const ler = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const gravar = (k: string, v: number | null) => {
  try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, String(v)); } catch { /* vale só em memória */ }
};
export const lerGiro = (org: string | null) => lerInteiro(ler(chave(org, 'giro')), GIRO_MAX) ?? GIRO_PADRAO;
export const lerLimite = (org: string | null) => lerInteiro(ler(chave(org, 'limite')), LIMITE_MAX);
export const gravarGiro = (org: string | null, v: number) => gravar(chave(org, 'giro'), v);
export const gravarLimite = (org: string | null, v: number | null) => gravar(chave(org, 'limite'), v);

export type ColunaEnvio = 'fornecedor' | 'vendeu' | 'ideal' | 'casa' | 'falta';
export const REGISTRO_ENVIO = criarRegistroColunas<ColunaEnvio, DefColuna<ColunaEnvio>>([
  { id: 'fornecedor', rotulo: 'Fornecedor' },
  { id: 'vendeu', rotulo: 'Vendeu em 60 dias' },
  { id: 'ideal', rotulo: 'Ideal no Full' },
  { id: 'casa', rotulo: 'Em casa' },
  { id: 'falta', rotulo: 'Falta em casa' },
], ['fornecedor']);
export const CHAVE_EXIBICAO_ENVIO = 'reposicao.envio-full.exibicao';

/** `plano`: já está num plano de envio aberto (ADR-0235), então não é sugerido de novo. */
export type SituacaoEnvio = SituacaoFull | 'plano';
export interface ProdutoEnvio {
  familia: FamiliaVisao; situacao: SituacaoEnvio; vendeu: number; casa: number; giroDia: number;
  /** null = sem sugestão (já num plano, já no Full, compõe kit ou logística não lida). */
  envio: EnvioProduto | null;
  linhaPor: Map<string, LinhaEnvio>;
  /** Algum SKU que vende ainda é estimado pelas outras cores e tamanhos. */
  estimado: boolean;
}

/** Produtos publicados e em linha, do que mais gira ao que menos gira. Sem nada a enviar nem a comprar, some. */
export function montarProdutosEnvio(familias: FamiliaVisao[], situacoes: Record<string, SituacaoFull>, giro: number, emPlano: ReadonlySet<string> = new Set()): ProdutoEnvio[] {
  return familias.flatMap((familia): ProdutoEnvio[] => {
    const situacao = emPlano.has(familia.codigoPai) ? 'plano' : situacoes[familia.codigoPai];
    if (!situacao || familiaForaDeLinha(familia)) return [];
    const envio = situacao !== 'fora' ? null : calcularEnvio(familia.skus.map((s) => ({
      codigo: s.tela.codigo, v: s.sug.v, casa: s.sug.estoqueHoje, aCaminho: s.sug.aCaminho, naoRepor: !!s.tela.naoReporId,
    })), giro);
    if (envio && envio.enviar === 0 && envio.falta === 0) return [];
    const soma = (f: (s: FamiliaVisao['skus'][number]) => number) => familia.skus.reduce((a, s) => a + f(s), 0);
    return [{
      familia, situacao, envio, vendeu: soma((s) => s.sug.unidades), casa: soma((s) => Math.max(0, s.sug.estoqueHoje)), giroDia: soma((s) => s.sug.v),
      linhaPor: new Map(envio?.linhas.map((l) => [l.codigo, l])), estimado: familia.skus.some((s) => s.sug.v > 0 && s.sug.poucoHistorico),
    }];
  }).sort((a, b) => b.giroDia - a.giroDia || a.familia.nome.localeCompare(b.familia.nome, 'pt-BR'));
}

export type CampoOrdemEnvio = 'produto' | ColunaEnvio | 'enviar';
export interface OrdemEnvio { campo: CampoOrdemEnvio; desc: boolean }

/** `null` = maior giro primeiro (a ordem em que já vêm). Produto sem sugestão fica no fim nos dois sentidos.
 *  "Enviar" ordena pela sugestão, não pelo ajuste: a linha não pode pular enquanto o operador digita. */
export function ordenarEnvio(produtos: ProdutoEnvio[], ordem: OrdemEnvio | null): ProdutoEnvio[] {
  if (!ordem) return produtos;
  const valor: Record<CampoOrdemEnvio, (p: ProdutoEnvio) => string | number | null> = {
    produto: (p) => p.familia.nome, fornecedor: (p) => p.familia.fornecedor.nome.trim() || null, vendeu: (p) => p.vendeu, casa: (p) => p.casa,
    ideal: (p) => p.envio?.ideal ?? null, falta: (p) => p.envio?.falta ?? null, enviar: (p) => p.envio?.enviar ?? null,
  };
  const ler = valor[ordem.campo];
  return [...produtos].sort((a, b) => {
    const x = ler(a); const y = ler(b);
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    const d = typeof x === 'string' ? x.localeCompare(String(y), 'pt-BR', { numeric: true }) : x - Number(y);
    return ordem.desc ? -d : d;
  });
}

export interface AnuncioBusca { codigo_pai: string; titulo: string | null; anuncios_externos_itens: { sku: string; item_externo_id: string | null; retirado: boolean }[] }
export interface BuscaMl { titulo: string | null; numeroPor: Record<string, string> }

/** O que colar na busca do painel do ML: o título acha a família (e às vezes um produto parecido), o número acha uma variação só.
 *  Anúncio antigo, com todas as variações no mesmo número, fica só com o título. */
export function montarBuscaMl(anuncios: AnuncioBusca[]): Record<string, BuscaMl> {
  const por: Record<string, BuscaMl> = {};
  for (const a of anuncios) {
    const b = (por[a.codigo_pai] ??= { titulo: null, numeroPor: {} });
    b.titulo ??= a.titulo?.trim() || null;
    for (const i of a.anuncios_externos_itens) if (!i.retirado && i.item_externo_id) b.numeroPor[i.sku] = i.item_externo_id.replace(/^MLB/, '');
  }
  return por;
}

/** Quantidade que vale para o SKU: o ajuste do operador (preso à casa) ou a sugestão. */
export function quantidadeDe(p: ProdutoEnvio, codigo: string, ajustes: Readonly<Record<string, number>>): number {
  const ajuste = ajustes[codigo];
  if (ajuste === undefined) return p.linhaPor.get(codigo)?.enviar ?? 0;
  const casa = p.familia.skus.find((s) => s.tela.codigo === codigo)?.sug.estoqueHoje ?? 0;
  return Math.min(ajuste, Math.max(0, casa));
}
export const totalDe = (p: ProdutoEnvio, ajustes: Readonly<Record<string, number>>) =>
  p.familia.skus.reduce((a, s) => a + quantidadeDe(p, s.tela.codigo, ajustes), 0);

/** Lista para colar em planilha: uma linha por SKU com quantidade, separada por tabulação. */
export function textoListaEnvio(produtos: ProdutoEnvio[], ajustes: Readonly<Record<string, number>>, busca: Readonly<Record<string, BuscaMl>> = {}): string {
  const limpo = (s: string | null) => (s ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  const linhas = produtos.flatMap((p) => p.familia.skus
    .map((s) => ({ s, n: quantidadeDe(p, s.tela.codigo, ajustes) })).filter((x) => x.n > 0)
    .map(({ s, n }) => [s.tela.codigo, p.familia.nome, s.tela.cor, s.tela.tamanho, busca[p.familia.codigoPai]?.numeroPor[s.tela.codigo] ?? null, String(n)].map(limpo).join('\t')));
  return ['SKU\tProduto\tCor\tTamanho\tNº do anúncio\tQuantidade', ...linhas].join('\n');
}
