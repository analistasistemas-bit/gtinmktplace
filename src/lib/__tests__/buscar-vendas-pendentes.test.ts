// ADR-0230: a fila de saque nunca aparece pela metade nem de outra org.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ rpc: vi.fn(), linhas: [] as Array<{ id: string }> }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: db.rpc,
    from: () => ({ select: () => ({ in: async (_c: string, ids: string[]) => ({ data: db.linhas.filter((l) => ids.includes(l.id)), error: null }) }) }),
  },
}));
import { buscarVendasPendentes } from '@/lib/faturamento';

const linha = (id: string) => ({ id, date_closed: '2026-01-01T00:00:00Z', itens: [], custos: [] });

describe('buscarVendasPendentes', () => {
  beforeEach(() => { db.rpc.mockReset(); });

  it('mais de 1.000 vendas: lê todas; manda a org e o canal', async () => {
    db.linhas = Array.from({ length: 1201 }, (_, i) => linha(`v${i}`));
    db.rpc.mockResolvedValue({ data: db.linhas.map((l) => l.id), error: null });
    expect(await buscarVendasPendentes('org-1', 'mercado_livre')).toHaveLength(1201);
    expect(db.rpc).toHaveBeenCalledWith('ml_vendas_pendentes_ids', { p_org: 'org-1', p_canal: 'mercado_livre' });
  });

  it('venda que não volta (sessão trocou de org no meio): lança', async () => {
    db.linhas = [linha('a')];
    db.rpc.mockResolvedValue({ data: ['a', 'b'], error: null });
    await expect(buscarVendasPendentes('org-1')).rejects.toThrow('incompleta');
  });

  it('banco recusa a org: lança', async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: 'organização da sessão mudou' } });
    await expect(buscarVendasPendentes('org-1')).rejects.toThrow('organização');
  });
});
