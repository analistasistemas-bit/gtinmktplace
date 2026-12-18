import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/hooks/useImageUrl', () => ({ useImageUrl: () => ({ data: null }) }));
vi.mock('@/hooks/useFamiliaMutations', () => ({
  useReprocessar: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateFamiliaAtacado: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { FamiliaRow } from '../familia-row';
import type { Familia } from '@/lib/tipos-dominio';
import { AVISO_ESTOQUE_FULL } from '../../../supabase/functions/_shared/ml/full';

// ADR-0223 (deferred 7): UPDATE que não escreveu o estoque por o item estar no Full não pode aparecer só como "✓ atualizado".
const fam = (over: Partial<Familia> = {}) =>
  ({ id: 'f1', loteId: 'l1', codigoPai: '123', titulo: 'Tênis X', status: 'publicado', operacao: 'UPDATE', variacoes: [], ...over }) as unknown as Familia;
const row = (f: Familia) => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <FamiliaRow familia={f} selecionada={false} expandida={false} onSelecionar={vi.fn()} onExpandir={vi.fn()} />
  </MemoryRouter></QueryClientProvider>,
);

describe('FamiliaRow: UPDATE em item Full', () => {
  it('mostra que o estoque não foi alterado', () => {
    row(fam({ erroMensagem: AVISO_ESTOQUE_FULL }));
    expect(screen.getByTitle(AVISO_ESTOQUE_FULL)).toHaveTextContent('estoque não alterado (Full)');
  });
  it('sem o aviso: só o selo de atualizado', () => {
    row(fam());
    expect(screen.queryByText(/estoque não alterado/)).not.toBeInTheDocument();
    expect(screen.getByText('✓ atualizado')).toBeInTheDocument();
  });
});

describe('FamiliaRow: preço mais de 20% abaixo', () => {
  it('alerta também no selo de celular (a coluna de preço some abaixo de sm)', () => {
    row(fam({ status: 'pronto', precoAbaixo20pc: true }));
    const alertas = screen.getAllByLabelText('Preço abaixo de 20% do seu preço da planilha');
    expect(alertas).toHaveLength(2);
    expect(alertas.some((a) => a.closest('.sm\\:hidden'))).toBe(true);
  });
});
