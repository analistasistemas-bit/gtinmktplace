import { expect, it, vi } from 'vitest';

// 1.500 vendas com a MESMA data. Como no Postgres, empate não resolvido pela ordenação volta em qualquer ordem a cada consulta.
const banco = vi.hoisted(() => ({ consultas: 0 }));
vi.mock('../supabase', () => ({
  supabase: {
    from: () => {
      const ordens: { col: string; asc: boolean }[] = [];
      const q = {
        select: () => q, gte: () => q, lte: () => q, eq: () => q,
        order: (col: string, o?: { ascending?: boolean }) => { ordens.push({ col, asc: o?.ascending ?? true }); return q; },
        range: (de: number, ate: number) => {
          const linhas = Array.from({ length: 1500 }, (_, i) => ({ id: `v${String(i).padStart(4, '0')}`, date_closed: '2026-12-11T12:00:00Z', itens: [] }));
          if (banco.consultas++ % 2) linhas.reverse();
          linhas.sort((a, b) => {
            for (const { col, asc } of ordens) {
              const [x, y] = [a[col as 'id'], b[col as 'id']];
              if (x !== y) return (x < y ? -1 : 1) * (asc ? 1 : -1);
            }
            return 0;
          });
          const pagina = { data: linhas.slice(de, ate + 1), error: null };
          return Object.assign(Promise.resolve(pagina), { eq: () => Promise.resolve(pagina), gte: () => Promise.resolve(pagina) });
        },
      };
      return q;
    },
  },
}));

import { buscarVendas } from '../faturamento';

it('vendas com a mesma data na virada de página: nenhuma repete nem some', async () => {
  const vendas = await buscarVendas({ desde: '2026-12-01T00:00:00Z', ate: '2026-12-31T00:00:00Z' });
  expect(vendas).toHaveLength(1500);
  expect(new Set(vendas.map((v) => v.id)).size).toBe(1500);
});
