import { describe, expect, it } from 'vitest';
import { buildVendasReport } from '@/lib/export/adapters';
import { calcularKpisPedidos } from '@/lib/pedidos-faturamento';

const base = {
  pedidos: [], kpis: calcularKpisPedidos([]), periodo: { tipo: 'mes_atual' } as const,
  config: { formato: 'csv' as const, expandido: false, incluirKpis: false },
};

describe('buildVendasReport — filtros da aba (ADR-0219 F5)', () => {
  it('sem filtro: nenhuma linha de filtro', () => {
    expect(buildVendasReport({ ...base, filtros: {}, busca: '' }).filtros).toEqual([]);
  });

  it('origem, envio com "não é" e busca aparecem com rótulo', () => {
    const r = buildVendasReport({
      ...base,
      filtros: { origem: { valores: ['publiai'] }, envio: { valores: ['entregue', 'enviado'], negar: true } },
      busca: 'maria',
    });
    expect(r.filtros).toEqual(['Origem: PubliAI', 'Envio: ≠ Entregue, Enviado', 'Busca: maria']);
  });
});
