import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { BadgePublicados } from '../sidebar';
import { useProfile } from '@/hooks/useProfile';
import { useModulosHabilitados } from '@/hooks/useModulosHabilitados';
import { usePedidosAgentePendentes } from '@/hooks/usePedidosAgente';
import { useSupportStore } from '@/stores/support-store';

vi.mock('@/hooks/useProfile', () => ({ useProfile: vi.fn() }));
vi.mock('@/hooks/useModulosHabilitados', () => ({ useModulosHabilitados: vi.fn() }));
vi.mock('@/hooks/usePedidosAgente', () => ({ usePedidosAgentePendentes: vi.fn() }));
vi.mock('@/hooks/usePosvenda', () => ({ usePosvendaBadge: () => 0 }));
vi.mock('@/hooks/usePerguntas', () => ({ usePerguntasNaoRespondidas: () => ({ count: 0, isError: false }) }));

function montar(total: number, o: { admin?: boolean; modulos?: string[]; suporte?: boolean } = {}) {
  vi.mocked(useProfile).mockReturnValue({ isAdmin: o.admin ?? true } as never);
  vi.mocked(useModulosHabilitados).mockReturnValue({ data: o.modulos ?? ['agentes'] } as never);
  useSupportStore.setState({ context: o.suporte ? { scope: 'full' } : null } as never);
  vi.mocked(usePedidosAgentePendentes).mockReturnValue({ data: total } as never);
  return render(<BadgePublicados />);
}

beforeEach(() => vi.mocked(usePedidosAgentePendentes).mockReset());
afterEach(cleanup);

describe('BadgePublicados', () => {
  it('some com 0 pendentes', () => {
    expect(montar(0).container.innerHTML).toBe('');
  });

  it('mostra a contagem e pulsa', () => {
    montar(3);
    const badge = screen.getByLabelText('3 pedidos de agentes aguardando aprovação');
    expect(badge.textContent).toBe('3');
    expect(badge.querySelector('.motion-safe\\:animate-ping')).toBeTruthy();
  });

  it('acima de 99 mostra 99+', () => {
    montar(120);
    expect(screen.getByText('99+')).toBeTruthy();
  });

  it.each([
    ['não administrador', { admin: false }],
    ['sessão de suporte', { suporte: true }],
    ['sem o módulo agentes', { modulos: ['estoque'] }],
  ])('some para %s e nem consulta', (_n, o) => {
    expect(montar(3, o).container.innerHTML).toBe('');
    expect(vi.mocked(usePedidosAgentePendentes)).toHaveBeenCalledWith(false);
  });
});
