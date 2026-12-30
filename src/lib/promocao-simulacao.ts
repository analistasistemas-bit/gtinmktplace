// Emenda ADR-0174 (2026-11-03) — busca e "mesmo preço/desconto" para um produto e suas variações no detalhe
// da campanha. Regras puras; o líquido no preço escolhido vem SEMPRE do servidor (etapa 'simular').
import { chaveSku, corDeReferencia, PRECO_MIN_PROMOCAO, type ItemPromocao, type PaiDoItem, type SemaforoPromo, type CorProjetada } from '@/lib/promocoes';

export type ModoAlvo = 'desconto' | 'preco';
export type ResultadoSimulacao =
  | { ml_item_id: string; status: 'simulado'; preco: number; projecao: CorProjetada[]; pior_semaforo: SemaforoPromo }
  | { ml_item_id: string; status: 'ignorado'; motivo: string };

/** Mesmo teto do servidor (`_shared/operacoes/simular.ts#MAX_SIMULAR`). */
export const MAX_SIMULAR = 50;

const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const reais = (n: number) => n.toFixed(2).replace('.', ',');

/** Todas as palavras precisam aparecer no título, MLB (inclusive o normal do par) ou SKU de alguma cor. */
export function filtrarPorBusca(itens: ItemPromocao[], termo: string): ItemPromocao[] {
  const palavras = palavrasBusca(termo);
  return palavras.length ? itens.filter((it) => casaBusca(it, palavras)) : itens;
}

/** Termo da busca em palavras normalizadas (uma vez por render, não por linha). Aceita o código como o ML mostra: #123, MLB-123. */
export const palavrasBusca = (termo: string) => normalizar(termo).replace(/#\s*(?=\d)/g, 'mlb').replace(/#/g, ' ').replace(/\b(mlbu?)-(?=\d)/g, '$1').split(/\s+/).filter(Boolean);

/** Texto pesquisável do anúncio, já normalizado: título, MLB (e o normal do par), SKUs e o que mais a tela acrescentar. */
export const textoDeBusca = (it: ItemPromocao, extras: string[] = []): string =>
  normalizar([it.titulo, it.ml_item_id, it.anuncio_normal_id, ...(it.user_product_ids ?? []), ...it.projecao.map((c) => c.sku), ...extras].filter(Boolean).join(' '));

export function casaBusca(it: ItemPromocao, palavras: string[]): boolean {
  if (!palavras.length) return true;
  const texto = textoDeBusca(it);
  return palavras.every((p) => texto.includes(p));
}

/** PAI do anúncio; linha de catálogo herda o do normal do par; sem vínculo, cai no SKU de alguma cor. */
export function paiDoItem(it: ItemPromocao, mapa: Map<string, PaiDoItem>): PaiDoItem | undefined {
  const porItem = mapa.get(it.ml_item_id) ?? (it.anuncio_normal_id ? mapa.get(it.anuncio_normal_id) : undefined);
  if (porItem) return porItem;
  for (const c of it.projecao) { const p = c.sku ? mapa.get(chaveSku(c.sku)) : undefined; if (p) return p; }
  return undefined;
}

/** PAIs com anúncio na lista, em ordem alfabética, com quantos anúncios cada um tem. */
export function opcoesPai(itens: ItemPromocao[], mapa: Map<string, PaiDoItem>): (PaiDoItem & { qtd: number })[] {
  const porCodigo = new Map<string, PaiDoItem & { qtd: number }>();
  for (const it of itens) {
    const p = paiDoItem(it, mapa);
    if (!p) continue;
    const o = porCodigo.get(p.codigo_pai);
    if (o) o.qtd++; else porCodigo.set(p.codigo_pai, { ...p, qtd: 1 });
  }
  return [...porCodigo.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || a.codigo_pai.localeCompare(b.codigo_pai));
}

/** Preço pedido para o anúncio: desconto % sobre o preço original, ou o mesmo preço para todos. */
export function precoAlvo(it: ItemPromocao, modo: ModoAlvo, valor: number): number | null {
  if (!Number.isFinite(valor)) return null;
  if (modo === 'preco') return valor > 0 ? Math.round(valor * 100) / 100 : null;
  if (it.preco_original == null || valor <= 0 || valor >= 100) return null;
  return Math.round(it.preco_original * (1 - valor / 100) * 100) / 100;
}

/** Preço digitado com o seletor em Desconto %: 159,90 viraria desconto de 159,9%. */
export const descontoInvalido = (modo: ModoAlvo, valor: number | null) => modo === 'desconto' && valor != null && (valor <= 0 || valor >= 100);
export const AVISO_DESCONTO = 'Desconto vai até 99%. Para digitar o preço, escolha Preço R$.';

/** Mesmas travas de `operacoes/validar.ts` (o preview bloqueia; aqui só avisa). */
export function foraDaFaixa(it: ItemPromocao, preco: number): string | null {
  if (it.preco_min != null && it.preco_max != null && (preco < it.preco_min || preco > it.preco_max)) {
    return `Fora da faixa do ML (R$ ${reais(it.preco_min)} a R$ ${reais(it.preco_max)})`;
  }
  if (preco < PRECO_MIN_PROMOCAO) return 'Abaixo de R$ 19 o comprador perde o frete grátis';
  return null;
}

/** Simulação sobre o item ATUAL: preço, projeção e semáforo do servidor; o "até quanto descer" fica o do sync —
 *  depende da faixa e do piso, não do preço escolhido (a simulação não o recalcula). */
export function sobreporSimulacao(atual: ItemPromocao, simulado: ItemPromocao): ItemPromocao {
  const cores = simulado.projecao.map((c) => {
    // Achados Codex: só a mesma cor (nunca por posição) e só com as mesmas premissas — custo/piso/alíquota
    // relidos diferentes invalidam o limite antigo (poderia levar a prejuízo).
    const o = atual.projecao.find((x) => x.variation_id === c.variation_id);
    const valido = o != null && o.custo === c.custo && o.piso === c.piso && o.aliquota_pct === c.aliquota_pct
      && (o.modo_piso ?? 'liquido') === (c.modo_piso ?? 'liquido');
    return { c, o: valido ? o : null };
  });
  // Preço mínimo de venda (ADR-0212): o "até quanto" é da linha — uma cor inválida invalida o de todas.
  const linhaInvalida = cores.some((x) => x.c.modo_piso === 'preco_venda') && cores.some((x) => !x.o);
  const projecao = cores.map(({ c, o }) => ({
    ...c, ate_quanto: o && !linhaInvalida ? o.ate_quanto : null, ate_quanto_motivo: o && !linhaInvalida ? o.ate_quanto_motivo : null,
  }));
  return { ...atual, preco_avaliado: simulado.preco_avaliado, projecao, pior_semaforo: simulado.pior_semaforo };
}

/** Mesmo "Você recebe por venda" de Publicados, decomposto a partir da tarifa que o servidor gravou na cor.
 *  `recebe` é o líquido do servidor; sem tarifa/custo → null (nunca zero). */
export function detalheLiquido(c: CorProjetada, preco: number | null): {
  comissao: number; comissaoPct: number; imposto: number; aliquotaPct: number; frete: number; recebe: number; lucro: number;
  markup: number; margem: number | null;
} | null {
  if (preco == null || c.liquido == null || c.custo == null || c.comissao_pct == null || c.frete == null || c.aliquota_pct == null) return null;
  const lucro = c.liquido - c.custo;
  return {
    comissao: preco * c.comissao_pct / 100 + (c.comissao_fixa ?? 0), comissaoPct: c.comissao_pct,
    imposto: preco * c.aliquota_pct / 100, aliquotaPct: c.aliquota_pct, frete: c.frete,
    recebe: c.liquido, lucro, markup: c.custo > 0 ? lucro / c.custo : 0,
    // Margem sobre a venda (lucro ÷ preço), mesma régua de cascata-pedido.ts e Vendas SKU.
    margem: preco > 0 ? lucro / preco : null,
  };
}

/** Parte do desconto que o ML banca, em reais: `ml_pct` incide sobre o preço cheio. Chega como comissão menor, mas o
 *  ML muda o percentual no meio da campanha: é estimativa, nunca soma no líquido nem no semáforo (ADR-0170 §7 e
 *  emenda 2026-12-30). */
export function parteDoMl(it: Pick<ItemPromocao, 'ml_pct' | 'preco_original'>): number | null {
  if (!it.ml_pct || it.ml_pct <= 0 || it.preco_original == null) return null;
  return Math.round(it.preco_original * it.ml_pct) / 100;
}

export type ResumoLucro = NonNullable<ReturnType<typeof detalheLiquido>> & { custo: number; comissaoFixa: number; cor: string | null };

/** Conta completa de uma linha no preço que o servidor simulou — a cor de referência (a pior) manda,
 *  como nas colunas Líquido/Markup da tabela. Kit a conferir ou sem líquido → null. */
export function resumoLucro(
  it: ItemPromocao, sim: { preco: number; projecao: CorProjetada[]; pior_semaforo: SemaforoPromo },
): ResumoLucro | null {
  const c = corDeReferencia({ ...it, projecao: sim.projecao, pior_semaforo: sim.pior_semaforo });
  const d = c ? detalheLiquido(c, sim.preco) : null;
  return c && d ? { ...d, custo: c.custo!, comissaoFixa: c.comissao_fixa ?? 0, cor: c.cor } : null;
}

/** Itens simulados com o preço, a projeção e o semáforo calculados pelo servidor naquele preço. */
export function aplicarSimulacao(itens: ItemPromocao[], resultados: ResultadoSimulacao[]): Map<string, ItemPromocao> {
  const porId = new Map(itens.map((i) => [i.ml_item_id, i]));
  const out = new Map<string, ItemPromocao>();
  for (const r of resultados) {
    const it = porId.get(r.ml_item_id);
    if (r.status !== 'simulado' || !it) continue;
    out.set(r.ml_item_id, { ...it, preco_avaliado: r.preco, projecao: r.projecao, pior_semaforo: r.pior_semaforo });
  }
  return out;
}
