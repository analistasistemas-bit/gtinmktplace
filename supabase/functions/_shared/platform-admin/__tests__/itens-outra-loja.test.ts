// Item de outra loja ligado por `venda_id` (onda final do passo 2 da Emenda 7, ADR-0210): o filtro de
// `normalizeSales` só funciona se o embed `ml_vendas_itens(...)` trouxer `org_id`. O fake projeta o
// item como o PostgREST: só as colunas listadas no embed do select.
import { describe, expect, it } from 'vitest';
import { lerVendasDoCarrinho, lerVendasJanela, type ContextoCalculo, type MetricsDb } from '../metrics-repository.ts';
import { lucroDoPeriodo, resultadoPorItem, topPorLucro } from '../../notificacoes/gerencial/resultado.ts';

type Row = Record<string, unknown>;

function dbProjetado(rows: Row[]) {
  const selects: string[] = [];
  const db = {
    from: () => {
      let colunas = '';
      let head = false;
      const embed = (nome: string, linhas: Row[]) => {
        const cols = new RegExp(`${nome}\\(([^)]*)\\)`).exec(colunas)?.[1].split(',').map((c) => c.trim()) ?? [];
        return linhas.map((x) => Object.fromEntries(cols.filter((c) => c in x).map((c) => [c, x[c]])));
      };
      const projetar = (r: Row): Row => ({
        ...r, itens: embed('itens:ml_vendas_itens', r.itens as Row[]), custos: embed('custos:venda_item_custo', r.custos as Row[]),
      });
      const q: Record<string, unknown> = {
        select: (s: string, o?: { head?: boolean }) => { colunas = s; head = o?.head === true; selects.push(s); return q; },
        eq: () => q, gte: () => q, lt: () => q, order: () => q,
        range: async (a: number, b: number) => ({ data: rows.slice(a, b + 1).map(projetar), error: null }),
        then: (res: (v: unknown) => unknown) => res(head ? { count: rows.length, error: null } : { data: [], error: null }),
      };
      return q;
    },
  };
  return { db: db as unknown as MetricsDb, selects };
}

const item = (patch: Row): Row => ({
  ml_item_id: 'MLB1', variation_id: 1, titulo: 'Camisa da loja A', codigo: 'A1', ean: null, quantity: 1,
  unit_price: 100, cupom_vendedor: null, org_id: 'org-a', venda_id: 'v1', ...patch,
});
const venda = (): Row => ({
  id: 'v1', org_id: 'org-a', order_id: 11, pack_id: null, status: 'paid', date_closed: '2026-10-23T12:00:00-03:00',
  date_created: '2026-10-23T12:00:00-03:00', uf: 'CE', total_amount: 150, sale_fee_total: 20, frete_vendedor: 0,
  liquido: 120, cupom_vendedor: null, estorno: null, atualizado_em: '2026-10-23', shipping_id: null, kit_item_id: null,
  itens: [item({}), item({ ml_item_id: 'MLB9', codigo: 'B9', titulo: 'Tênis da loja B', unit_price: 50, org_id: 'org-b' })],
  custos: [],
});
const custo = (org: string): Row => ({ ml_item_id: 'MLB1', variation_id: 1, custo_unitario: 40, org_id: org, venda_id: 'v1' });
const CTX: ContextoCalculo = { maps: undefined, rates: null, custosOk: true, configOk: false };
const janela = { desde: '2026-10-23T00:00:00-03:00', ate: '2026-10-24T00:00:00-03:00' };

describe('itens de outra loja ligados por venda_id', () => {
  it('lerVendasJanela: o item da loja B é descartado e não entra em total, lucro nem título', async () => {
    const { db, selects } = dbProjetado([venda()]);
    const vendas = await lerVendasJanela(db, 'org-a', janela);
    expect(vendas[0].itens.map((i) => i.titulo)).toEqual(['Camisa da loja A']);
    const itens = resultadoPorItem(vendas, CTX);
    expect(itens.map((i) => i.titulo)).toEqual(['Camisa da loja A']);
    expect(lucroDoPeriodo(itens, CTX.configOk).vendaFaturavel).toBe(100);
    expect(topPorLucro(itens, 5).map((t) => t.titulo)).not.toContain('Tênis da loja B');
    expect(selects.at(-1)).toMatch(/itens:ml_vendas_itens\([^)]*\borg_id\b[^)]*\)/);
  });

  it('lerVendasDoCarrinho também descarta o item da loja B', async () => {
    const { db } = dbProjetado([venda()]);
    const vendas = await lerVendasDoCarrinho(db, 'org-a', { packId: null, orderId: 11 });
    expect(vendas[0].itens.map((i) => i.codigo)).toEqual(['A1']);
  });

  it('dado limpo: os dois itens da própria loja continuam (nada muda)', async () => {
    const limpa = venda();
    (limpa.itens as Row[])[1].org_id = 'org-a';
    const { db } = dbProjetado([limpa]);
    const vendas = await lerVendasJanela(db, 'org-a', janela);
    expect(vendas[0].itens.map((i) => i.codigo)).toEqual(['A1', 'B9']);
    expect(lucroDoPeriodo(resultadoPorItem(vendas, CTX), false).vendaFaturavel).toBe(150);
  });

  it('custo congelado da loja B na venda da loja A é descartado e não entra no lucro', async () => {
    const { db, selects } = dbProjetado([{ ...venda(), custos: [custo('org-b')] }]);
    const vendas = await lerVendasJanela(db, 'org-a', janela);
    expect(vendas[0].itens[0].custo_congelado).toBeNull();
    expect(resultadoPorItem(vendas, CTX)[0].custo).toBeNull();
    expect(selects.at(-1)).toMatch(/custos:venda_item_custo\([^)]*\borg_id\b[^)]*\)/);
    const carrinho = await lerVendasDoCarrinho(db, 'org-a', { packId: null, orderId: 11 });
    expect(carrinho[0].itens[0].custo_congelado).toBeNull();
  });

  it('custo congelado da própria loja continua (dado limpo não muda)', async () => {
    const { db } = dbProjetado([{ ...venda(), custos: [custo('org-a')] }]);
    const vendas = await lerVendasJanela(db, 'org-a', janela);
    expect(vendas[0].itens[0].custo_congelado).toBe(40);
    expect(resultadoPorItem(vendas, CTX)[0].custo).toBe(40);
  });

  it('org_id do item não aparece no resultado por item', async () => {
    const { db } = dbProjetado([venda()]);
    const itens = resultadoPorItem(await lerVendasJanela(db, 'org-a', janela), CTX);
    expect(JSON.stringify(itens)).not.toContain('org_id');
  });
});
