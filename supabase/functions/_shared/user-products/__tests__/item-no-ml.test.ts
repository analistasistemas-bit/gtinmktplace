import { describe, it, expect } from 'vitest';
import { temItemNoML } from '../item-no-ml';

type Linhas = Record<string, unknown[]>;
const sb = (dados: Linhas, erro?: string) => ({
  from: (t: string) => {
    const q: Record<string, unknown> = {
      select: () => q, eq: () => q, in: () => q,
      then: (res: (v: unknown) => void) => res(erro ? { data: null, error: { message: erro } } : { data: dados[t] ?? [], error: null }),
    };
    return q;
  },
}) as never;

describe('temItemNoML', () => {
  it('sem linha → false', async () => expect(await temItemNoML(sb({}), 'P1')).toBe(false));
  it('raiz UP sem item e filhos pendente/erro (1º POST falhou) → false', async () => {
    expect(await temItemNoML(sb({
      anuncios_externos: [{ id: 'r', item_externo_id: null }],
      anuncios_externos_itens: [{ item_externo_id: null, status: 'erro' }, { item_externo_id: null, status: 'pendente' }],
    }), 'P1')).toBe(false);
  });
  it('filho criado → true', async () => {
    expect(await temItemNoML(sb({
      anuncios_externos: [{ id: 'r', item_externo_id: null }],
      anuncios_externos_itens: [{ item_externo_id: 'MLB1', status: 'ativo' }],
    }), 'P1')).toBe(true);
  });
  it('criação incerta sem id → true (pode existir no ML)', async () => {
    expect(await temItemNoML(sb({
      anuncios_externos: [{ id: 'r', item_externo_id: null }],
      anuncios_externos_itens: [{ item_externo_id: null, status: 'criacao_incerta' }],
    }), 'P1')).toBe(true);
  });
  it('partição legada com item → true', async () => {
    expect(await temItemNoML(sb({ anuncios_externos: [{ id: 'r', item_externo_id: 'MLB9' }] }), 'P1')).toBe(true);
  });
  it('erro de leitura lança', async () => {
    await expect(temItemNoML(sb({}, 'boom'), 'P1')).rejects.toThrow('boom');
  });
});
