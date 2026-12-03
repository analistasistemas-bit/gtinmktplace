import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { OrgSettings } from '../org-settings';

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), resposta: {} as Record<string, unknown> }));

vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: mocks.invoke } } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const org = {
  id: 'org-a', nome: 'Loja', slug: 'loja', canais_habilitados: ['mercado_livre'], modulos_habilitados: [],
  tipos_produto_habilitados: [] as string[], tipo_pessoa: 'pj' as const, piso_planilha: 'preco_venda' as const,
};

function renderSettings() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><OrgSettings orgId="org-a" /></QueryClientProvider>);
}

beforeEach(() => {
  mocks.resposta = { ok: true, ressincronizacao: true };
  mocks.invoke.mockReset().mockImplementation(async (_fn: string, { body }: { body: Record<string, unknown> }) => {
    if (body.action === 'list_orgs') return { data: { orgs: [org] }, error: null };
    return { data: mocks.resposta, error: null };
  });
});
afterEach(() => { cleanup(); vi.mocked(toast.warning).mockClear(); });

describe('OrgSettings — card Preço mínimo de venda (ADR-0212)', () => {
  it('mostra o modo gravado da org e salva com set_piso_planilha_org', async () => {
    const user = userEvent.setup();
    renderSettings();
    expect(await screen.findByRole('combobox', { name: 'Coluna PRECO' })).toHaveTextContent('Preço mínimo de venda');
    await user.click(screen.getByRole('button', { name: 'Salvar preço mínimo' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith('usuarios', {
      body: { action: 'set_piso_planilha_org', org_id: 'org-a', piso_planilha: 'preco_venda' },
    }));
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('leitura do modo falhou (null): avisa e bloqueia o salvar', async () => {
    mocks.invoke.mockImplementation(async (_fn: string, { body }: { body: Record<string, unknown> }) => {
      if (body.action === 'list_orgs') return { data: { orgs: [{ ...org, piso_planilha: null }] }, error: null };
      return { data: mocks.resposta, error: null };
    });
    renderSettings();
    expect(await screen.findByText(/Não foi possível ler o modo gravado/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Salvar preço mínimo' })).toBeDisabled();
  });

  it('ressincronização não enfileirada vira aviso (a gravação vale)', async () => {
    mocks.resposta = { ok: true, ressincronizacao: false };
    const user = userEvent.setup();
    renderSettings();
    await user.click(await screen.findByRole('button', { name: 'Salvar preço mínimo' }));
    await waitFor(() => expect(toast.warning).toHaveBeenCalled());
  });
});
