import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PlanosFull } from '@/components/reposicao/planos-full';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ supabase: {
  rpc: (n: string) => rpc(n),
  from: () => ({ select: () => ({ neq: () => ({ order: async () => ({ error: null, data: [{
    id: 'p1', numero: 1, status: 'reservado', versao: 1, remessa_ml: null, criado_em: '', reservado_em: '',
    itens: [{ codigo: 'R1', codigo_pai: 'REG', produto: 'Regata', cor: 'Preto', tamanho: 'P', item_externo_id: 'MLB1', quantidade: 5, separado_em: null, conferido_em: null }],
  }] }) }) }) }),
} }));
import { usePlanosFull } from '../usePlanosFull';

function Tela() {
  const p = usePlanosFull();
  if (!p.planos || !p.estoque || !p.anuncio) return null;
  return <PlanosFull planos={p.planos} busca={undefined} fora={new Map()} onAdicionar={async () => ({})} aberto="p1" onAbrir={() => {}} estoque={p.estoque} anuncio={p.anuncio} situacoes={{ REG: 'fora' }} acao={p.acao} pendente={false} falhou={p.falhou} />;
}
const casa = (estoque: number) => ({ data: { R1: { estoque, anuncio: 'MLB1' } }, error: null });
const passar = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => { vi.useFakeTimers(); rpc.mockReset(); });
afterEach(() => vi.useRealTimers());

it('com a tela aberta, venda de 5 para 4 vira alerta sozinha; leitura que falha depois trava a edição', async () => {
  rpc.mockResolvedValueOnce(casa(5)).mockResolvedValueOnce(casa(4)).mockResolvedValue({ data: null, error: { message: 'fora do ar' } });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Tela /></QueryClientProvider>);
  await passar(100);
  expect(screen.queryByText(/em casa/)).toBeNull();
  expect(screen.getByLabelText('Separei Regata Preto · P')).toBeEnabled();
  await passar(20_100);
  expect(screen.getByText('Só 4 em casa')).toBeInTheDocument();
  expect(screen.getByLabelText('Quantidade de Regata Preto · P')).toBeEnabled();
  await passar(20_100);
  expect(screen.getByText(/fica travado até a leitura voltar/)).toBeInTheDocument();
  expect(screen.getByLabelText('Quantidade de Regata Preto · P')).toBeDisabled();
  fireEvent.click(screen.getByText('Cancelar plano'));
  expect(screen.queryByRole('alertdialog')).toBeNull();
});
