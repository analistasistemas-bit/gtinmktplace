import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RespostaPreviewPedido } from '@/hooks/usePedidosAgente';
import { BotaoPedidosAgentes } from '../pedidos-agente';
import { useProfile } from '@/hooks/useProfile';
import { useSupportStore } from '@/stores/support-store';
import { useModulosHabilitados } from '@/hooks/useModulosHabilitados';
import {
  ErroPedido, useAprovarPedido, usePedidosAgente, usePreviewPedido, useRecusarPedido,
} from '@/hooks/usePedidosAgente';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/useProfile', () => ({ useProfile: vi.fn() }));
vi.mock('@/hooks/useModulosHabilitados', () => ({ useModulosHabilitados: vi.fn() }));
vi.mock('@/hooks/usePedidosAgente', async () => {
  const actual = await vi.importActual<typeof import('@/hooks/usePedidosAgente')>('@/hooks/usePedidosAgente');
  return { ...actual, usePedidosAgente: vi.fn(), usePreviewPedido: vi.fn(), useAprovarPedido: vi.fn(), useRecusarPedido: vi.fn() };
});

const AVISO = 'O cupom do vendedor não entra nesta conta: uma venda com cupom rende menos e pode dar prejuízo.';
const linha = (id: string, estado = 'pendente') => ({
  id, ml_item_id: 'MLB123', preco_pedido: 49.9, estado, motivo: null, criado_em: '2026-12-05T10:00:00Z',
  expira_em: '2026-12-06T10:00:00Z', conexao_nome: 'Agente da Zaven',
});
function resposta(semaforo: 'verde' | 'vermelho' | 'indisponivel' = 'verde') {
  return {
    operacao_id: 'OP1', expira_em: new Date(Date.now() + 30 * 60_000).toISOString(),
    itens: [{
      ml_item_id: 'MLB123', titulo: 'Camiseta', situacao: 'elegivel', preco: 49.9, preco_anterior: 59.9,
      avaliacao: { pior: semaforo, tem_vermelho: semaforo === 'vermelho', tem_sem_dado: semaforo === 'indisponivel', cores: [] },
    }],
    pedido: {
      id: 'P1', mlb: 'MLB123', preco_pedido: 49.9, aviso_cupom: AVISO,
      antes: { preco_brl: 59.9, margem_pct: 30, roas_minimo: 3.3 }, depois: { preco_brl: 49.9, margem_pct: 18.5, roas_minimo: 5.4 },
    },
  };
}

const abrir = vi.fn(); const aprovar = vi.fn(); const recusar = vi.fn(); const onAprovado = vi.fn();
function montar(pedidos: ReturnType<typeof linha>[], admin = true) {
  vi.mocked(useProfile).mockReturnValue({ isAdmin: admin } as never);
  vi.mocked(usePedidosAgente).mockReturnValue({ data: pedidos } as never);
  render(<BotaoPedidosAgentes onAprovado={onAprovado} />);
}
beforeEach(() => {
  abrir.mockReset().mockResolvedValue(resposta());
  aprovar.mockReset().mockResolvedValue({ operacao_id: 'OP1' });
  recusar.mockReset().mockResolvedValue({ ok: true });
  onAprovado.mockReset();
  useSupportStore.setState({ context: null } as never);
  vi.mocked(useModulosHabilitados).mockReturnValue({ data: ['agentes'] } as never);
  vi.mocked(usePreviewPedido).mockReturnValue({ mutateAsync: abrir, isPending: false } as never);
  vi.mocked(useAprovarPedido).mockReturnValue({ mutateAsync: aprovar, isPending: false } as never);
  vi.mocked(useRecusarPedido).mockReturnValue({ mutateAsync: recusar, isPending: false } as never);
});

describe('BotaoPedidosAgentes — chamar atenção', () => {
  it('com pendente, o botão pulsa', () => {
    montar([linha('P1')]);
    expect(screen.getByRole('button', { name: /Pedidos de agentes \(1\)/ }).className).toContain('pedidos-agente-pulsando');
  });
  it('sem pendente, não há botão (nem pulso)', () => {
    montar([linha('P1', 'aprovado')]);
    expect(screen.queryByRole('button', { name: /Pedidos de agentes/ })).toBeNull();
  });
});

async function abrirPedido() {
  await userEvent.click(screen.getByRole('button', { name: /Pedidos de agentes \(1\)/ }));
  await userEvent.click(screen.getByRole('button', { name: /Abrir/ }));
}

describe('BotaoPedidosAgentes', () => {
  it('só aparece para administrador e só com pedido pendente', () => {
    montar([linha('P1')], false);
    expect(screen.queryByRole('button', { name: /Pedidos de agentes/ })).toBeNull();
  });
  it('não chama a edge para quem não é administrador', () => {
    montar([linha('P1')], false);
    expect(usePedidosAgente).toHaveBeenCalledWith(false);
  });
  it('sem o módulo agentes não chama a edge nem mostra o botão, mesmo para administrador', () => {
    vi.mocked(useModulosHabilitados).mockReturnValue({ data: ['estoque'] } as never);
    montar([linha('P1')]);
    expect(usePedidosAgente).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole('button', { name: /Pedidos de agentes/ })).toBeNull();
  });
  it('sem pendente não mostra o botão (decidido não conta)', () => {
    montar([linha('P1', 'recusado')]);
    expect(screen.queryByRole('button', { name: /Pedidos de agentes/ })).toBeNull();
  });
  it('sessão de suporte não vê o botão, mesmo administrador', () => {
    useSupportStore.setState({ context: { scope: 'full' } } as never);
    montar([linha('P1')]);
    expect(screen.queryByRole('button', { name: /Pedidos de agentes/ })).toBeNull();
  });

  it('abrir chama preview_pedido e mostra antes → depois, margem, agente e o aviso do cupom', async () => {
    montar([linha('P1')]);
    await abrirPedido();
    await screen.findByText(AVISO);
    expect(abrir).toHaveBeenCalledWith('P1');
    expect(screen.getByText(/Agente da Zaven/)).toBeTruthy();
    expect(screen.getByText(/R\$\s59,90/)).toBeTruthy();
    expect(screen.getAllByText(/R\$\s49,90/).length).toBeGreaterThan(0);
    expect(screen.getByText(/30%/)).toBeTruthy();
    expect(screen.getByText(/18,5%/)).toBeTruthy();
    expect(screen.getAllByText(/margem do pedido/i)).toHaveLength(2);
  });

  const detalhe = (preco: number, comissao: number, lucro: number) => ({
    custo: 20, comissao, imposto: preco * 0.08, aliquota_pct: 8, frete: 15, recebe: lucro + 20, lucro,
  });
  it('mostra "Você recebe por venda" antes e depois, lado a lado', async () => {
    const r = resposta() as unknown as RespostaPreviewPedido;
    r.pedido.antes = { ...r.pedido.antes, detalhe: detalhe(59.9, 7.19, 12.1) };
    r.pedido.depois = { ...r.pedido.depois, detalhe: detalhe(49.9, 5.99, 4.9) };
    abrir.mockResolvedValue(r);
    montar([linha('P1')]);
    await abrirPedido();
    await screen.findByText(AVISO);
    expect(screen.getAllByText('Você recebe por venda')).toHaveLength(2);
    const txt = (document.body.textContent ?? '').replace(/\s/g, ' ');
    expect(txt).toMatch(/lucro R\$ 12,10/);
    expect(txt).toMatch(/lucro R\$ 4,90/);
    expect(txt).toMatch(/comissão −R\$ 5,99/);
  });
  it('card do pedido mostra a margem exata do lado (0,49 %, não 0 %) e empilha lucro, margem e markup', async () => {
    const r = resposta() as unknown as RespostaPreviewPedido;
    r.pedido.depois = { preco_brl: 100, margem_pct: 0.49, roas_minimo: 200, detalhe: { custo: 50, comissao: 20, imposto: 8, aliquota_pct: 8, frete: 21.51, recebe: 50.49, lucro: 0.49 } };
    abrir.mockResolvedValue(r);
    montar([linha('P1')]);
    await abrirPedido();
    await screen.findByText(AVISO);
    expect((document.body.textContent ?? '').replace(/\s/g, ' ')).toMatch(/margem 0,49%/);
    expect(document.querySelectorAll('p.text-xs br')).toHaveLength(2);
  });
  it('"antes" sem detalhe mostra só o card do depois', async () => {
    const r = resposta() as unknown as RespostaPreviewPedido;
    r.pedido.antes = { ...r.pedido.antes, detalhe: null };
    r.pedido.depois = { ...r.pedido.depois, detalhe: detalhe(49.9, 5.99, 4.9) };
    abrir.mockResolvedValue(r);
    montar([linha('P1')]);
    await abrirPedido();
    await screen.findByText(AVISO);
    expect(screen.getAllByText('Você recebe por venda')).toHaveLength(1);
  });

  it('desatualizado mostra o motivo e não mostra Aprovar', async () => {
    abrir.mockRejectedValue(new ErroPedido('Entrou em promoção', undefined, 'desatualizado'));
    montar([linha('P1')]);
    await abrirPedido();
    await screen.findByText(/Entrou em promoção/);
    expect(screen.queryByRole('button', { name: /^Aprovar/ })).toBeNull();
  });

  it('409 que fecha o último pendente: a lista esvazia e o motivo continua na tela', async () => {
    abrir.mockImplementation(async () => {
      vi.mocked(usePedidosAgente).mockReturnValue({ data: [linha('P1', 'desatualizado')] } as never);
      throw new ErroPedido('Entrou em promoção', undefined, 'desatualizado');
    });
    const { rerender } = render(<BotaoPedidosAgentes onAprovado={onAprovado} />);
    vi.mocked(useProfile).mockReturnValue({ isAdmin: true } as never);
    vi.mocked(usePedidosAgente).mockReturnValue({ data: [linha('P1')] } as never);
    rerender(<BotaoPedidosAgentes onAprovado={onAprovado} />);
    await abrirPedido();
    vi.mocked(usePedidosAgente).mockReturnValue({ data: [linha('P1', 'desatualizado')] } as never);
    rerender(<BotaoPedidosAgentes onAprovado={onAprovado} />);
    expect(await screen.findByText(/Entrou em promoção/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Aprovar/ })).toBeNull();
  });

  it('403 mostra a mensagem do servidor', async () => {
    abrir.mockRejectedValue(new ErroPedido('Só administradores aprovam pedidos de agentes.'));
    montar([linha('P1')]);
    await abrirPedido();
    expect(await screen.findByText('Só administradores aprovam pedidos de agentes.')).toBeTruthy();
  });

  it('duplo clique em Aprovar chama a edge uma vez só', async () => {
    aprovar.mockImplementation(() => new Promise(() => {}));
    montar([linha('P1')]);
    await abrirPedido();
    const b = await screen.findByRole('button', { name: /^Aprovar/ });
    b.click(); b.click();
    expect(aprovar).toHaveBeenCalledTimes(1);
  });

  it('Aprovar chama aprovar_pedido com operacao_id e as confirmações e acompanha a operação', async () => {
    montar([linha('P1')]);
    await abrirPedido();
    await userEvent.click(await screen.findByRole('button', { name: /^Aprovar/ }));
    await waitFor(() => expect(aprovar).toHaveBeenCalledWith({
      pedido_id: 'P1', operacao_id: 'OP1', confirmacoes: [{ ml_item_id: 'MLB123', incluir: true, risco: false, sem_dado: false }],
    }));
    expect(onAprovado).toHaveBeenCalledWith('OP1');
  });

  it('🔴 exige a confirmação de risco antes de aprovar e a envia', async () => {
    abrir.mockResolvedValue(resposta('vermelho'));
    montar([linha('P1')]);
    await abrirPedido();
    const botao = await screen.findByRole('button', { name: /^Aprovar/ });
    expect((botao as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByLabelText(/Assumo o prejuízo/));
    await userEvent.click(botao);
    await waitFor(() => expect(aprovar).toHaveBeenCalledWith(expect.objectContaining({
      confirmacoes: [{ ml_item_id: 'MLB123', incluir: true, risco: true, sem_dado: false }],
    })));
  });

  it('⚪ explica "sem piso da planilha" e exige a confirmação sem_dado', async () => {
    abrir.mockResolvedValue(resposta('indisponivel'));
    montar([linha('P1')]);
    await abrirPedido();
    await screen.findByText(/sem piso da planilha/i);
    await userEvent.click(screen.getByLabelText(/Assumo os itens ⚪/));
    await userEvent.click(screen.getByRole('button', { name: /^Aprovar/ }));
    await waitFor(() => expect(aprovar).toHaveBeenCalledWith(expect.objectContaining({
      confirmacoes: [{ ml_item_id: 'MLB123', incluir: true, risco: false, sem_dado: true }],
    })));
  });

  it('Recusar com motivo opcional chama recusar_pedido', async () => {
    montar([linha('P1')]);
    await abrirPedido();
    await userEvent.type(await screen.findByLabelText(/Motivo/), 'Preço baixo demais');
    await userEvent.click(screen.getByRole('button', { name: /^Recusar/ }));
    await waitFor(() => expect(recusar).toHaveBeenCalledWith({ pedido_id: 'P1', motivo: 'Preço baixo demais' }));
  });

  it('Recusar sem motivo vai sem motivo', async () => {
    montar([linha('P1')]);
    await abrirPedido();
    await userEvent.click(await screen.findByRole('button', { name: /^Recusar/ }));
    await waitFor(() => expect(recusar).toHaveBeenCalledWith({ pedido_id: 'P1', motivo: undefined }));
  });
});
