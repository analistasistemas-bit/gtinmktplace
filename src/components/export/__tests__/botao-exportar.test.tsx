import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { BotaoExportar } from '../botao-exportar';

describe('BotaoExportar', () => {
  it('fica bloqueado enquanto os dados do relatório carregam', () => {
    const { rerender } = render(<BotaoExportar montarReport={vi.fn()} disabled />);
    expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
    rerender(<BotaoExportar montarReport={vi.fn()} />);
    expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(false);
  });

  it('diálogo já aberto: se os dados voltam a carregar (virada do dia), o Exportar do diálogo trava', () => {
    const montar = vi.fn(() => ({ titulo: 't', colunas: [], linhas: [] }) as never);
    const { rerender } = render(<BotaoExportar montarReport={montar} temKpis />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Exportar' }), { button: 0, ctrlKey: false });
    fireEvent.click(screen.getByRole('menuitem', { name: /CSV/ }));
    rerender(<BotaoExportar montarReport={montar} temKpis disabled />);
    const botao = within(screen.getByRole('dialog')).getByRole('button', { name: 'Exportar' });
    expect(botao).toBeDisabled();
    fireEvent.click(botao);
    expect(montar).not.toHaveBeenCalled();
  });
});
