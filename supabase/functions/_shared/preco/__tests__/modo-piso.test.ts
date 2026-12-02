import { describe, it, expect } from 'vitest';
import { lerModoPiso } from '../modo-piso';
import { fakeAdmin } from '../../notificacoes/gerencial/__tests__/fake-postgrest';

describe('lerModoPiso (ADR-0212)', () => {
  it('linha preco_venda → preco_venda', async () => {
    const admin = fakeAdmin({ configuracoes: [{ org_id: 'o1', piso_planilha: 'preco_venda' }, { org_id: 'o2', piso_planilha: 'liquido' }] });
    expect(await lerModoPiso(admin, 'o1')).toBe('preco_venda');
  });

  it('sem linha → liquido', async () => {
    expect(await lerModoPiso(fakeAdmin({ configuracoes: [] }), 'o1')).toBe('liquido');
  });

  it('erro do PostgREST → rejeita', async () => {
    const admin: any = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'boom' } }) }) }) }),
    };
    await expect(lerModoPiso(admin, 'o1')).rejects.toThrow();
  });

  it('valor fora do domínio → rejeita', async () => {
    const admin = fakeAdmin({ configuracoes: [{ org_id: 'o1', piso_planilha: 'x' }] });
    await expect(lerModoPiso(admin, 'o1')).rejects.toThrow();
  });
});
