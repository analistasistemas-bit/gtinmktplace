import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Familia, Variacao } from '@/lib/tipos-dominio';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke } } }));
vi.mock('@/hooks/useOperacoes', () => ({ usePodeExecutarOperacao: () => true }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

import { PublicarCoresNovas } from '@/components/publicar-cores-novas';

const v = (o: Partial<Variacao>): Variacao => ({ codigo: 'A', cor: 'Azul', estoque: 5, mlVariationId: 'MV', fotoPath: 'a.jpg', ...o } as Variacao);
const familia = {
  id: 'f1', loteId: 'l1', operacao: 'UPDATE', status: 'publicado',
  variacoes: [v({}), v({ codigo: 'B', cor: 'Rosa', mlVariationId: null })],
} as unknown as Familia;

describe('PublicarCoresNovas', () => {
  it('depois de enviar: aura e botão travado em "Publicando…", com link para acompanhar o lote', async () => {
    invoke.mockResolvedValue({ data: { loteId: 'L9', publicacaoOk: true, codigos: ['B'] }, error: null });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter><PublicarCoresNovas familia={familia} /></MemoryRouter>
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: /Publicar 1 cor/ }));
    const botao = await screen.findByRole('button', { name: /Publicando no Mercado Livre/ });
    expect(botao).toBeDisabled();
    expect(botao.closest('.border-trail')?.querySelector('.border-trail__track')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Acompanhar' })).toHaveAttribute('href', '/progresso/L9');
  });
});
