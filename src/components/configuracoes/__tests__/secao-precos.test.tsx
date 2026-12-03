import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';

let superAdmin = false;
vi.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ profile: { is_super_admin: superAdmin } }) }));
vi.mock('@/hooks/useConfiguracoes', () => {
  const mut = () => ({ mutate: vi.fn(), isPending: false, isSuccess: false, isError: false });
  return {
    useDescontoConcorrenciaPct: () => ({ data: 5 }), useSalvarDescontoConcorrenciaPct: mut,
    useReancoraLiderAtiva: () => ({ data: false }), useSalvarReancoraLiderAtiva: mut,
    usePisoPlanilha: () => ({ data: 'liquido' }), useSalvarPisoPlanilha: mut,
  };
});
vi.mock('../permissoes', () => ({ usePermissoesConfig: () => ({ podeEditarConfig: true }) }));

import { SecaoPrecos } from '../secao-precos';

describe('SecaoPrecos — preço mínimo de venda', () => {
  beforeEach(() => { superAdmin = false; });

  it('usuário comum não vê a linha', () => {
    render(<SecaoPrecos />);
    expect(screen.queryByText('Preço mínimo de venda')).toBeNull();
  });

  it('super-admin vê a linha', () => {
    superAdmin = true;
    render(<SecaoPrecos />);
    expect(screen.getByText('Preço mínimo de venda')).toBeTruthy();
  });
});
