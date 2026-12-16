// Aderir a promoção com kit vinculado (ADR-0151): o preço de HOJE do anúncio avulso da base (cheio ou em promoção),
// para o operador definir um desconto no kit que fique abaixo de N × unitário. A comparação com o preço do kit é feita
// na tela. Só leitura. Puro: o banco e o ML entram por parâmetro (fiação em deps.ts).

export interface PedidoUnitario { itens: { ml_item_id: string }[] }
export interface BaseDoKit { item_id: string; unidades: number }
export interface DepsUnitario {
  /** Anúncio avulso da base de um kit vinculado; null = não é kit, ou a base não tem um anúncio único. */
  baseDoKit(kitItemId: string): Promise<BaseDoKit | null>;
  /** `/sale_price` vivo: o que o comprador paga e o "de" quando em promoção. null = sem leitura. */
  precoAtual(itemId: string): Promise<{ preco: number; precoRegular: number | null } | null>;
  /** Peças do Kit Virtual publicado (anúncio avulso de cada uma); null = não é kit virtual ou peça sem anúncio. */
  componentesDoKitVirtual(kitItemId: string): Promise<{ item_id: string; quantidade: number; codigo: string | null }[] | null>;
}
export interface UnitarioKit {
  ml_item_id: string; base_item_id: string; unidades: number;
  /** O que o comprador paga hoje pelo avulso. */
  preco_atual: number;
  /** Preço "de" quando o avulso está em promoção; null = sem promoção (preco_atual é o cheio). */
  preco_regular: number | null;
}

/** Kit Virtual: o que o comprador paga hoje levando cada peça avulsa. Sem `preco_atual` no topo de propósito:
 *  a aba com bundle antigo cai no guard dela e esconde o bloco. `preco_atual` null = peça sem leitura (tela não soma). */
export interface AvulsosKitVirtual {
  ml_item_id: string;
  pecas: { item_id: string; codigo: string | null; quantidade: number; preco_atual: number | null; preco_regular: number | null }[];
}

/** ponytail: 1 item por chamada na tela; teto baixo porque cada um faz leituras no ML. */
export const MAX_UNITARIO = 10;

export function lerUnitario(x: unknown): PedidoUnitario | null {
  const b = x as Record<string, unknown> | null;
  if (!b || !Array.isArray(b.itens) || b.itens.length === 0 || b.itens.length > MAX_UNITARIO) return null;
  const itens: PedidoUnitario['itens'] = [];
  for (const i of b.itens as Record<string, unknown>[]) {
    if (!i || typeof i.ml_item_id !== 'string' || !i.ml_item_id) return null;
    // ponytail: aba com o bundle de antes de 01/12 manda `preco` e quebraria com a resposta nova; 400 → bloco some.
    // Remover quando não houver mais aba antiga (alguns dias).
    if ('preco' in i) return null;
    itens.push({ ml_item_id: i.ml_item_id });
  }
  return { itens };
}

/** Só os kits com base resolvida e lida; item que não é kit ou sem leitura some da resposta (a tela não mostra o bloco). */
export async function unitariosDosKits(p: PedidoUnitario, d: DepsUnitario): Promise<(UnitarioKit | AvulsosKitVirtual)[]> {
  const out: (UnitarioKit | AvulsosKitVirtual)[] = [];
  for (const it of p.itens) {
    try {
      const base = await d.baseDoKit(it.ml_item_id);
      if (!base) {
        const comps = await d.componentesDoKitVirtual(it.ml_item_id);
        if (comps?.length) out.push({ ml_item_id: it.ml_item_id, pecas: await Promise.all(comps.map((c) => pecaAvulsa(c, d))) });
        continue;
      }
      const v = await d.precoAtual(base.item_id);
      if (!v || !(v.preco > 0)) continue;
      const regular = v.precoRegular != null && v.precoRegular > v.preco ? v.precoRegular : null;
      out.push({ ml_item_id: it.ml_item_id, base_item_id: base.item_id, unidades: base.unidades, preco_atual: v.preco, preco_regular: regular });
    } catch (e) {
      console.warn('[operacoes] unitário do kit indisponível', { ml_item_id: it.ml_item_id, erro: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

async function pecaAvulsa(c: { item_id: string; quantidade: number; codigo: string | null }, d: DepsUnitario): Promise<AvulsosKitVirtual['pecas'][number]> {
  const v = await d.precoAtual(c.item_id).catch((e) => {
    console.warn('[operacoes] preço da peça do kit virtual indisponível', { item_id: c.item_id, erro: e instanceof Error ? e.message : String(e) });
    return null;
  });
  const ok = v != null && v.preco > 0;
  const regular = ok && v.precoRegular != null && v.precoRegular > v.preco ? v.precoRegular : null;
  return { item_id: c.item_id, codigo: c.codigo, quantidade: c.quantidade, preco_atual: ok ? v.preco : null, preco_regular: regular };
}
