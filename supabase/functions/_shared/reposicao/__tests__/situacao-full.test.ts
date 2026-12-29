// ADR-0233: produto no Full, em kit ou ilegível fica sem sugestão de envio.
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { classificarSituacao, lerSituacaoFull } from '../situacao-full';

const an = (codigoPai: string, itemId: string) => ({ codigoPai, itemId });

describe('classificarSituacao', () => {
  it('Full vence kit e leitura com erro; kit vence erro; vazio não é "fora"', () => {
    const r = classificarSituacao(
      [an('A', '1'), an('A', '2'), an('B', '3'), an('C', '4'), an('D', '5'), an('E', '6'), an('F', '7')],
      new Set(['A', 'B']),
      { 1: 'fulfillment', 2: 'erro', 3: 'erro', 4: 'erro', 5: 'xd_drop_off', 6: null }, new Set(),
    );
    expect(r).toEqual({ A: 'full', B: 'kit', C: 'nao_lida', D: 'fora', E: 'nao_lida', F: 'nao_lida' });
  });

  it('anúncio apagado no ML não prende o produto; só apagados = ausente', () => {
    const r = classificarSituacao([an('A', '1'), an('A', '2'), an('B', '3')], new Set(),
      { 1: 'erro', 2: 'cross_docking', 3: 'erro' }, new Set(['1', '3']));
    expect(r).toEqual({ A: 'fora' });
  });
});

describe('lerSituacaoFull', () => {
  function banco(tabelas: Record<string, unknown[]>, filtros: string[]) {
    return {
      from: (t: string) => {
        const q = {
          select: () => q, order: () => q, not: () => q,
          eq: (c: string, v: unknown) => { filtros.push(`${t}.${c}=${v}`); return q; },
          in: (c: string, v: unknown) => { filtros.push(`${t}.${c} in ${v}`); return q; },
          neq: (c: string, v: unknown) => { filtros.push(`${t}.${c}!=${v}`); return q; },
          range: () => Promise.resolve({ data: tabelas[t] ?? [], error: null }),
        };
        return q;
      },
    } as unknown as SupabaseClient;
  }

  it('lê cada item uma vez, ignora retirado, cobre os três tipos de kit e filtra pela org', async () => {
    const filtros: string[] = [];
    const lidos: string[][] = [];
    const r = await lerSituacaoFull(banco({
      anuncios_externos: [
        { codigo_pai: 'P', item_externo_id: 'M1', anuncios_externos_itens: [{ item_externo_id: 'M1', retirado: false }, { item_externo_id: 'M2', retirado: false }, { item_externo_id: 'M9', retirado: true }] },
        ...['VINC', 'VAR', 'VIRT', 'KIT', 'LIVRE'].map((p) => ({ codigo_pai: p, item_externo_id: `I-${p}`, anuncios_externos_itens: [] })),
        { codigo_pai: 'VIRT-ITEM', item_externo_id: 'I-VI', anuncios_externos_itens: [] },
        { codigo_pai: 'VIRT-UP', item_externo_id: 'I-VU', anuncios_externos_itens: [{ item_externo_id: 'I-VU', user_product_id: 'UP1', retirado: false }] },
        { codigo_pai: 'SEM', item_externo_id: null, anuncios_externos_itens: [] },
      ],
      familias: [{ codigo_pai: 'KIT', kit_base_codigo_pai: 'VINC' }, { codigo_pai: 'KIT-SEM-ANUNCIO', kit_base_codigo_pai: 'LIVRE' }],
      kits_variacao: [{ codigo_pai_base: 'VAR' }],
      kits_virtuais: [{ kits_virtuais_componentes: [{ codigo_pai: 'VIRT' }, { codigo_pai: null, item_externo_id: 'I-VI', user_product_id: 'UPX' }, { codigo_pai: null, item_externo_id: null, user_product_id: 'UP1' }] }],
    }, filtros), 'org-1', (ids) => {
      lidos.push(ids);
      return Promise.resolve(Object.fromEntries(ids.map((i) => [i, i === 'M2' ? 'fulfillment' : 'xd_drop_off'])));
    });
    expect(lidos).toEqual([['M1', 'M2', 'I-VINC', 'I-VAR', 'I-VIRT', 'I-KIT', 'I-LIVRE', 'I-VI', 'I-VU']]);
    expect(r).toEqual({ P: 'full', VINC: 'kit', VAR: 'kit', VIRT: 'kit', 'VIRT-ITEM': 'kit', 'VIRT-UP': 'kit', KIT: 'fora', LIVRE: 'fora' });
    for (const t of ['anuncios_externos', 'familias', 'kits_variacao', 'kits_virtuais']) expect(filtros).toContain(`${t}.org_id=org-1`);
  });

  it('com `soPais`, lê e devolve só os produtos pedidos', async () => {
    const lidos: string[][] = [];
    const r = await lerSituacaoFull(banco({ anuncios_externos: ['A', 'B'].map((p) => ({ codigo_pai: p, item_externo_id: `I-${p}`, anuncios_externos_itens: [] })) }, []), 'org-1',
      (ids) => { lidos.push(ids); return Promise.resolve(Object.fromEntries(ids.map((i) => [i, 'xd_drop_off']))); }, new Set(['B']));
    expect([lidos, r]).toEqual([[['I-B']], { B: 'fora' }]);
  });

  it('org sem anúncio não chama o ML', async () => {
    let chamou = false;
    const r = await lerSituacaoFull(banco({}, []), 'org-1', () => { chamou = true; return Promise.resolve({}); });
    expect([r, chamou]).toEqual([{}, false]);
  });
});
