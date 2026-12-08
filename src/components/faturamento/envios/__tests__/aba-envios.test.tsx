import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { VendaEnvio } from '@/hooks/useEnvios';

const AGORA = new Date('2026-12-04T10:00:00-03:00'); // sexta
const mutate = vi.fn();
let vendas: VendaEnvio[] = [];

vi.mock('@/hooks/useEnvios', () => ({
  useVendasEnvio: () => ({ data: vendas, isPending: false, isError: false, isSuccess: true, isFetchedAfterMount: true }),
  useContaEnvios: () => ({
    data: {
      agenda_tipo: 'xd_drop_off',
      agenda: {
        tipo: 'xd_drop_off',
        dias: {
          monday: { work: true, corte: '13:30', limite: '16:00' }, tuesday: { work: true, corte: '12:30', limite: '15:00' },
          wednesday: { work: true, corte: '12:30', limite: '15:00' }, thursday: { work: true, corte: '12:30', limite: '15:00' },
          friday: { work: true, corte: '12:30', limite: '15:00' }, saturday: { work: false, corte: null, limite: null },
          sunday: { work: false, corte: null, limite: null },
        },
      },
      reputacao: { level_id: '3_yellow', metrics: { delayed_handling_time: { value: 38, rate: 0.1007, period: '60 days' } } },
      reputacao_nivel: '3_yellow', sincronizado_em: null, erro: null,
    },
    isPending: false, isError: false,
  }),
  useMarcarEnviosVisto: () => ({ mutate }),
}));
vi.mock('@/hooks/usePosvenda', () => ({ useProdutosPedidos: () => new Map() }));
vi.mock('@/components/faturamento/pilha-thumbs', () => ({ ThumbAmpliavel: () => null }));

import { AbaEnvios } from '../aba-envios';

const venda = (o: Partial<VendaEnvio>): VendaEnvio => ({
  order_id: 1, pack_id: null, date_created: '2026-12-03T10:00:00-03:00', venda_status: 'paid',
  shipping_id: 10, shipping_status: 'ready_to_ship', shipping_substatus: 'printed', logistica: 'xd_drop_off',
  prazo: '2026-12-04T15:00:00-03:00', sla_status: 'on_time', entregue_em: null, punido_em: null,
  detectada_em: null, historico: false, cancelado: false, titulo: 'Kit Shampoo', ...o,
});

describe('AbaEnvios', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AGORA);
    mutate.mockReset();
  });

  it('abre em "Vence hoje", mostra o limite do dia e a reputação; marca a aba como vista', () => {
    vendas = [
      venda({ order_id: 1, titulo: 'Vence hoje A' }),
      venda({ order_id: 2, titulo: 'Amanhã B', prazo: '2026-12-07T16:00:00-03:00' }),
    ];
    render(<MemoryRouter><AbaEnvios /></MemoryRouter>);
    expect(screen.getByText('Vence hoje A')).toBeInTheDocument();
    expect(screen.queryByText('Amanhã B')).not.toBeInTheDocument();
    expect(screen.getByText('15:00')).toBeInTheDocument();
    expect(screen.getByText('Reputação amarela')).toBeInTheDocument();
    expect(screen.getByText('(10,07%)')).toBeInTheDocument();
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it('punida nova fica num bloco próprio no topo; a lista do filtro mostra só o filtro', async () => {
    vendas = [
      venda({ order_id: 1, titulo: 'Vence hoje A' }),
      venda({ order_id: 2, titulo: 'Atrasada B', prazo: '2026-12-03T15:00:00-03:00' }),
      venda({
        order_id: 3, titulo: 'Punida C', prazo: '2026-12-03T15:00:00-03:00', entregue_em: '2026-12-03T16:10:00-03:00',
        sla_status: 'delayed', detectada_em: '2026-12-03T17:00:00-03:00',
      }),
    ];
    mutate.mockImplementation((_v, o) => o.onSuccess('2026-12-01T00:00:00Z'));
    render(<MemoryRouter><AbaEnvios /></MemoryRouter>);
    const novas = screen.getByRole('region', { name: /Punidas desde a sua última visita/ });
    expect(novas).toHaveTextContent('Punida C');
    expect(screen.getByText('Punida · nova')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Atrasado, não despachado/ }));
    const filtrada = screen.getByRole('region', { name: 'Atrasado, não despachado' });
    expect(filtrada).toHaveTextContent('Atrasada B');
    expect(filtrada).not.toHaveTextContent('Punida C');
    expect(filtrada).not.toHaveTextContent('Vence hoje A');
  });

  it('cursor "-infinity" (1ª visita sem punição) conta como primeira visita: punida aparece como nova', () => {
    vendas = [venda({
      order_id: 3, titulo: 'Punida C', prazo: '2026-12-03T15:00:00-03:00', entregue_em: '2026-12-03T16:10:00-03:00',
      sla_status: 'delayed', detectada_em: '2026-12-03T17:00:00-03:00',
    })];
    mutate.mockImplementation((_v, o) => o.onSuccess('-infinity'));
    render(<MemoryRouter><AbaEnvios /></MemoryRouter>);
    expect(screen.getByText('Punida · nova')).toBeInTheDocument();
  });

  it('filtro "Fora do dia" lista só as entregues em dia posterior ao prazo', async () => {
    vi.useRealTimers();
    vendas = [
      venda({ order_id: 4, titulo: 'Dia seguinte D', prazo: '2026-12-02T15:00:00-03:00', entregue_em: '2026-12-03T09:00:00-03:00', sla_status: 'delayed', historico: true }),
      venda({ order_id: 5, titulo: 'No prazo E', prazo: '2026-12-02T15:00:00-03:00', entregue_em: '2026-12-02T14:00:00-03:00' }),
    ];
    render(<MemoryRouter><AbaEnvios /></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: /Fora do dia/ }));
    expect(screen.getByText('Dia seguinte D')).toBeInTheDocument();
    expect(screen.queryByText('No prazo E')).not.toBeInTheDocument();
    expect(screen.getByText('Punida')).toBeInTheDocument(); // histórico: punida, mas nunca "nova"
    expect(screen.queryByText('Punida · nova')).not.toBeInTheDocument();
  });
});
