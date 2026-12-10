import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/hooks/useLotes', () => ({ useLotes: () => ({ data: [], isLoading: false, error: null }) }));
vi.mock('@/hooks/useUploadLote', () => ({
  useUploadLote: () => ({ status: 'idle', progresso: 0, erro: null, iniciar: vi.fn() }),
}));

import Lotes from '@/pages/Lotes';

function naPasta(caminho: string): File {
  const f = new File(['x'], caminho.split('/').pop()!, { type: 'image/jpeg' });
  Object.defineProperty(f, 'webkitRelativePath', { value: caminho });
  return f;
}

function escolherPasta(caminhos: string[]) {
  const { container } = render(<MemoryRouter><Lotes /></MemoryRouter>);
  const input = container.querySelector('input[webkitdirectory]')!;
  fireEvent.change(input, { target: { files: caminhos.map(naPasta) } });
}

describe('Lotes: várias pastas de imagens', () => {
  it('pasta-mãe com subpastas: adiciona só as marcadas', async () => {
    escolherPasta(['Fotos/A/1.jpg', 'Fotos/B/2.jpg', 'Fotos/B/3.jpg', 'Fotos/C/4.jpg']);
    await userEvent.click(screen.getByRole('checkbox', { name: /^C/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar 3 fotos' }));
    expect(screen.getByText('3 arquivo(s) selecionado(s)')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('cancelar não adiciona nada', async () => {
    escolherPasta(['Fotos/A/1.jpg', 'Fotos/B/2.jpg']);
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByText(/selecionado\(s\)/)).toBeNull();
  });

  it('pasta única entra direto, sem diálogo', () => {
    escolherPasta(['Kit/1.jpg', 'Kit/2.jpg', 'Kit/.DS_Store']);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('2 arquivo(s) selecionado(s)')).toBeTruthy();
  });
});
