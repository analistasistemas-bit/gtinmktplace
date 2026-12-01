import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('@/components/theme-toggle', () => ({ ThemeToggle: () => null }));
vi.mock('@/components/user-menu', () => ({ UserMenu: () => null }));
vi.mock('@/components/ui/sonner', () => ({ Toaster: () => null }));
vi.mock('@/components/atualizacao-disponivel', () => ({ AtualizacaoDisponivel: () => null }));

import { AdminShell } from '../admin-shell';

describe('AdminShell — rolagem', () => {
  // Mesmo bug do AppShell (bb2c0555): sem position no <main>, filhos absolute (sr-only, <select> oculto do
  // Radix Select) escapam do overflow e o body ganha rolagem própria — faixa preta abaixo da casca no
  // detalhe da organização (01/12).
  it('o <main> é o containing block dos filhos absolute', () => {
    render(<MemoryRouter initialEntries={['/']}><Routes><Route element={<AdminShell />}><Route path="/" element={<p>x</p>} /></Route></Routes></MemoryRouter>);
    expect(screen.getByRole('main').className).toMatch(/\brelative\b/);
  });
});
