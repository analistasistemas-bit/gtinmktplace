// ADR-0216: campo Modelo (termos de busca) na Revisão.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { Familia } from '@/lib/tipos-dominio';

const { salvarMock, sugerirMock } = vi.hoisted(() => ({ salvarMock: vi.fn(), sugerirMock: vi.fn() }));
vi.mock('@/hooks/useFamiliaMutations', () => ({
  useSalvarModelo: () => ({ mutateAsync: salvarMock, isPending: false }),
  useSugerirModelo: () => ({ mutateAsync: sugerirMock, isPending: false }),
}));

import { CampoModelo } from '../campo-modelo';

const TITULO = 'Fita Natalina Aramada Búfalo 6,3cm X 9,14m Luxo';
const familia = (o: Partial<Familia> = {}): Familia => ({
  id: 'f1', loteId: 'l1', status: 'pronto', operacao: 'CREATE', marca: null, fornecedor: 'Búfalo',
  atributosMl: [{ id: 'BRAND', value_name: 'Búfalo' }, { id: 'MODEL', value_name: 'Laço Árvore Guirlanda' }],
  modeloBusca: { origem: 'buscas_ia', buscas: ['enfeite natal', 'fita aramada'], max: 60 },
  ...o,
} as Familia);

beforeEach(() => { salvarMock.mockReset().mockResolvedValue({}); sugerirMock.mockReset(); });

describe('CampoModelo', () => {
  it('família sem modelo_busca (antiga / categoria sem Modelo) não mostra o campo', () => {
    const { container } = render(<CampoModelo familia={familia({ modeloBusca: null })} titulo={TITULO} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('mostra valor, contador, origem e chips com estado', () => {
    render(<CampoModelo familia={familia()} titulo={TITULO} />);
    expect(screen.getByLabelText('MODELO · TERMOS DE BUSCA')).toHaveValue('Laço Árvore Guirlanda');
    expect(screen.getByText('21/60')).toBeInTheDocument();
    expect(screen.getByText('Sugerido pela IA a partir das buscas da categoria.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'enfeite natal: clique para adicionar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'fita aramada: Já está no título' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('erro específico e não salva ao sair com palavra do título', async () => {
    render(<CampoModelo familia={familia()} titulo={TITULO} />);
    const input = screen.getByLabelText('MODELO · TERMOS DE BUSCA');
    fireEvent.change(input, { target: { value: 'Laço Árvore Aramada' } });
    fireEvent.blur(input);
    expect(screen.getByRole('alert')).toHaveTextContent("'Aramada' já está no título");
    expect(salvarMock).not.toHaveBeenCalled();
  });

  it('clique no chip adiciona as palavras e salva', async () => {
    render(<CampoModelo familia={familia()} titulo={TITULO} />);
    fireEvent.click(screen.getByRole('button', { name: 'enfeite natal: clique para adicionar' }));
    await waitFor(() => expect(salvarMock).toHaveBeenCalledWith({ familiaId: 'f1', valor: 'Laço Árvore Guirlanda Enfeite Natal' }));
  });

  it('degrau 3 avisa em amarelo e não cobra a regra do título enquanto o operador não mexe', () => {
    render(<CampoModelo familia={familia({
      atributosMl: [{ id: 'MODEL', value_name: 'Fita Natalina Aramada', value_id: null }],
      modeloBusca: { origem: 'titulo', buscas: [], max: 60 },
    })} titulo={TITULO} />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(/IA indisponível/)).toHaveClass('text-warning');
  });

  it('publicado é só leitura, sem chips nem Sugerir de novo', () => {
    render(<CampoModelo familia={familia({ status: 'publicado' })} titulo={TITULO} />);
    expect(screen.getByLabelText('MODELO · TERMOS DE BUSCA')).toHaveAttribute('readonly');
    expect(screen.queryByText('Sugerir de novo')).toBeNull();
    expect(screen.queryByText('Buscas da categoria:')).toBeNull();
    expect(screen.getByText('Enviado ao Mercado Livre: o Modelo não muda por aqui.')).toBeInTheDocument();
  });

  it('publicando ou CREATE parcial (já tem anúncio) também é só leitura', () => {
    const { unmount } = render(<CampoModelo familia={familia({ status: 'publicando' })} titulo={TITULO} />);
    expect(screen.getByLabelText('MODELO · TERMOS DE BUSCA')).toHaveAttribute('readonly');
    unmount();
    render(<CampoModelo familia={familia({ status: 'erro', anuncios: [{ particao: 1, permalink: 'x', titulo: 't' }] } as Partial<Familia>)} titulo={TITULO} />);
    expect(screen.getByLabelText('MODELO · TERMOS DE BUSCA')).toHaveAttribute('readonly');
  });

  it('família em erro sem item no ML pede reprocesso para editar', () => {
    render(<CampoModelo familia={familia({ status: 'erro', anuncios: [], mlItemId: null } as Partial<Familia>)} titulo={TITULO} />);
    expect(screen.getByLabelText('MODELO · TERMOS DE BUSCA')).toHaveAttribute('readonly');
    expect(screen.getByText('Família com erro: reprocesse para editar o Modelo.')).toBeInTheDocument();
  });

  it('Sugerir de novo espera o salvamento do blur terminar', async () => {
    let soltar!: () => void;
    salvarMock.mockImplementation(() => new Promise<void>((r) => { soltar = r; }));
    sugerirMock.mockResolvedValue({ valor: 'Enfeite Natal Guirlanda', modelo_busca: { origem: 'buscas_ia', buscas: [] } });
    render(<CampoModelo familia={familia()} titulo={TITULO} />);
    const input = screen.getByLabelText('MODELO · TERMOS DE BUSCA');
    fireEvent.change(input, { target: { value: 'Laço Guirlanda Enfeite' } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByText('Sugerir de novo'));
    fireEvent.click(screen.getByText('Sugerir de novo')); // clique duplo: uma sugestão só
    await waitFor(() => expect(salvarMock).toHaveBeenCalled());
    expect(sugerirMock).not.toHaveBeenCalled();
    soltar();
    await waitFor(() => expect(sugerirMock).toHaveBeenCalledTimes(1));
  });

  it('Sugerir de novo troca o valor pelo da IA', async () => {
    sugerirMock.mockResolvedValue({ valor: 'Enfeite Natal Guirlanda', modelo_busca: { origem: 'buscas_ia', buscas: [] } });
    render(<CampoModelo familia={familia()} titulo={TITULO} />);
    fireEvent.click(screen.getByText('Sugerir de novo'));
    await waitFor(() => expect(screen.getByLabelText('MODELO · TERMOS DE BUSCA')).toHaveValue('Enfeite Natal Guirlanda'));
  });

  it('mostra os erros que o servidor devolveu (422)', async () => {
    salvarMock.mockRejectedValue(new Error(JSON.stringify({ erros: ["Remova 'Sinimbu': marca vai no campo Marca"] })));
    render(<CampoModelo familia={familia()} titulo={TITULO} />);
    const input = screen.getByLabelText('MODELO · TERMOS DE BUSCA');
    fireEvent.change(input, { target: { value: 'Laço Árvore Sinimbu' } });
    fireEvent.blur(input);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("Remova 'Sinimbu'"));
  });
});
