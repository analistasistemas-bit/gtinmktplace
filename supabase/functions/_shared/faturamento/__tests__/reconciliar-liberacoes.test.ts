// ADR-0123/0230: a data corrigida avança `atualizado_em`, senão o poll incremental (ADR-0082) não a vê.
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { reconciliarLiberacoes } from '../io.ts';

describe('reconciliarLiberacoes', () => {
  it('grava a data nova com atualizado_em; data igual ou mudada no intervalo não grava', async () => {
    const antiga = '2026-12-30T00:00:00Z';
    const linhas = [1, 2, 3].map((n) => ({ id: `v${n}`, order_id: n, money_release_date: antiga, liberacao_notificada_em: null }));
    const noBanco: Record<string, string> = { v1: antiga, v2: antiga, v3: '2026-12-28T00:00:00Z' }; // v3: outro worker gravou depois da leitura
    const gravados: Array<{ id: string; patch: Record<string, string> }> = [];
    const admin = {
      from: () => ({
        select: () => ({ eq: () => ({ in: async () => ({ data: linhas, error: null }) }) }),
        update: (patch: Record<string, string>) => ({
          eq: (_c: string, id: string) => ({
            eq: (_d: string, lida: string) => ({
              select: async () => {
                if (lida !== noBanco[id]) return { data: [], error: null };
                gravados.push({ id, patch });
                return { data: [{ id }], error: null };
              },
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;
    const inicio = Date.now();
    const r = await reconciliarLiberacoes(admin, 'org', new Map([['1', '2026-12-20T12:00:00Z'], ['2', antiga], ['3', '2026-12-21T00:00:00Z']]), '2026-12-22');
    expect(r).toEqual({ corrigidas: 1, marcadas: 1 });
    expect(gravados.map((g) => g.id)).toEqual(['v1']);
    expect(gravados[0].patch.money_release_date).toBe('2026-12-20T12:00:00Z');
    expect(Date.parse(gravados[0].patch.atualizado_em)).toBeGreaterThanOrEqual(inicio);
  });
});
