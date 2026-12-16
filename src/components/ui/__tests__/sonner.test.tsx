import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { Toaster } from '../sonner';
import { ThemeProvider } from '@/components/theme-provider';

describe('Toaster — erro fica até o operador dar OK', () => {
  afterEach(() => { act(() => { toast.dismiss(); }); vi.useRealTimers(); });

  it('toast.error não some sozinho e fecha no OK', async () => {
    vi.useFakeTimers();
    render(<ThemeProvider><Toaster /></ThemeProvider>);
    act(() => { toast.error('Falha ao enfileirar', { description: 'timeout' }); });
    await act(async () => { vi.advanceTimersByTime(30_000); });
    expect(screen.getByText('Falha ao enfileirar')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await act(async () => { vi.advanceTimersByTime(1_000); });
    expect(screen.queryByText('Falha ao enfileirar')).toBeNull();
  });

  it('toast.success continua sumindo sozinho', async () => {
    vi.useFakeTimers();
    render(<ThemeProvider><Toaster /></ThemeProvider>);
    act(() => { toast.success('Salvo'); });
    await act(async () => { vi.advanceTimersByTime(30_000); });
    expect(screen.queryByText('Salvo')).toBeNull();
  });
});
