import { describe, expect, it } from 'vitest';
import { deveReenfileirarMensagens, classificarDedupWebhook, opcoesFilaWebhook, JANELA_REENFILEIRAR_ITEMS_MS } from '../reenfileirar-mensagens.ts';

describe('deveReenfileirarMensagens', () => {
  const agora = new Date('2026-07-12T12:00:00.000Z').getTime();

  it('sem linha existente: false', () => {
    expect(deveReenfileirarMensagens(null, agora)).toBe(false);
  });

  it('linha já processada: false', () => {
    const existente = { recebido_em: new Date(agora - 10 * 60_000).toISOString(), processado_em: new Date().toISOString() };
    expect(deveReenfileirarMensagens(existente, agora)).toBe(false);
  });

  it('linha não-processada recente (<=2min): false', () => {
    const existente = { recebido_em: new Date(agora - 60_000).toISOString(), processado_em: null };
    expect(deveReenfileirarMensagens(existente, agora)).toBe(false);
  });

  it('linha não-processada antiga (>2min): true', () => {
    const existente = { recebido_em: new Date(agora - 121_000).toISOString(), processado_em: null };
    expect(deveReenfileirarMensagens(existente, agora)).toBe(true);
  });
});

describe('classificarDedupWebhook', () => {
  it('upsert inseriu (evento novo): enfileirar', () => {
    expect(classificarDedupWebhook({ erro: null, inseriu: true }, 'orders_v2')).toBe('enfileirar');
    expect(classificarDedupWebhook({ erro: null, inseriu: true }, 'messages')).toBe('enfileirar');
  });

  it('erro do upsert (RLS/timeout/pool): enfileirar — não engole o evento', () => {
    expect(classificarDedupWebhook({ erro: { code: '57014' }, inseriu: false }, 'orders_v2')).toBe('enfileirar'); // query_canceled/timeout
    expect(classificarDedupWebhook({ erro: { code: '42501' }, inseriu: false }, 'questions')).toBe('enfileirar'); // insufficient_privilege (RLS)
    expect(classificarDedupWebhook({ erro: {}, inseriu: false }, 'orders_v2')).toBe('enfileirar'); // erro sem code: na dúvida não perde o evento
  });

  it('duplicado real (0 linhas) de orders_v2/shipments: enfileirar — postado/enviado/entregue chega no MESMO resource', () => {
    // Bug 08/12/2026: ignorar congelava o status de envio no da 1ª notificação; o backstop de 72h só
    // relê pedidos CRIADOS nas últimas 72h, então "Aguardando NF"/"Preparando" ficavam para sempre.
    expect(classificarDedupWebhook({ erro: null, inseriu: false }, 'orders_v2')).toBe('enfileirar');
    expect(classificarDedupWebhook({ erro: null, inseriu: false }, 'shipments')).toBe('enfileirar');
  });

  it('duplicado real de tópico fora da rota: ignorar', () => {
    expect(classificarDedupWebhook({ erro: null, inseriu: false }, 'payments')).toBe('ignorar');
  });

  it('duplicado real (0 linhas) de questions/claims: enfileirar — 2º evento é mudança de estado', () => {
    expect(classificarDedupWebhook({ erro: null, inseriu: false }, 'questions')).toBe('enfileirar');
    expect(classificarDedupWebhook({ erro: null, inseriu: false }, 'claims')).toBe('enfileirar');
  });

  it('duplicado real (0 linhas) de messages: checar-messages (decisão temporal fica com deveReenfileirarMensagens)', () => {
    expect(classificarDedupWebhook({ erro: null, inseriu: false }, 'messages')).toBe('checar-messages');
  });

  it('messages com action `read` em conflito (a linha do `created` já foi processada): enfileirar — senão a leitura se perde', () => {
    expect(classificarDedupWebhook({ erro: null, inseriu: false }, 'messages', ['read'])).toBe('enfileirar');
    expect(classificarDedupWebhook({ erro: null, inseriu: false }, 'messages', ['created'])).toBe('checar-messages');
    expect(classificarDedupWebhook({ erro: null, inseriu: false }, 'payments', ['read'])).toBe('ignorar');
  });
});

describe('opcoesFilaWebhook', () => {
  it('orders_v2/shipments: atraso de 20s e dedup pela janela de 20s — rajada vira 1 job que lê o estado final', () => {
    const t = 1_000_000_000_000;   // múltiplo de 20 s
    const a = opcoesFilaWebhook('shipments', 'u1', '48474704116', t);
    expect(a).toEqual({ delay: 20, deduplicationId: 'shipments-u1-48474704116-50000000' });
    expect(opcoesFilaWebhook('shipments', 'u1', '48474704116', t + 19_999)).toEqual(a);   // mesma janela
    expect(opcoesFilaWebhook('shipments', 'u1', '48474704116', t + 20_000).deduplicationId).not.toBe(a.deduplicationId);
    expect(opcoesFilaWebhook('orders_v2', 'u1', '2000019438555950', t).deduplicationId).toBe('orders_v2-u1-2000019438555950-50000000');
  });

  it('mesmo pedido notificado a comprador e vendedor conectados: ids diferentes (um não suprime o outro)', () => {
    expect(opcoesFilaWebhook('orders_v2', 'comprador', '1', 0).deduplicationId)
      .not.toBe(opcoesFilaWebhook('orders_v2', 'vendedor', '1', 0).deduplicationId);
  });

  it('demais tópicos: sem atraso nem dedup (comportamento de antes)', () => {
    expect(opcoesFilaWebhook('questions', 'u1', '1', 0)).toEqual({});
    expect(opcoesFilaWebhook('messages', 'u1', '1', 0)).toEqual({});
  });
});

describe('classificarDedupWebhook — items (ADR-0229)', () => {
  it('primeiro aviso do MLB → enfileira', () => {
    expect(classificarDedupWebhook({ erro: null, inseriu: true }, 'items')).toBe('enfileirar');
  });
  it('duplicado → confere a linha viva (reenfileira só job perdido), nunca ignora às cegas', () => {
    expect(classificarDedupWebhook({ erro: null, inseriu: false }, 'items')).toBe('checar-messages');
  });
});

describe('deveReenfileirarMensagens — janela de items (ADR-0229)', () => {
  const agora = Date.parse('2026-12-19T12:00:00Z');
  const linha = (minAtras: number) => ({ recebido_em: new Date(agora - minAtras * 60_000).toISOString(), processado_em: null });
  it('5 min sem processar: com a janela de items, ainda espera (job pode estar na fila)', () => {
    expect(deveReenfileirarMensagens(linha(5), agora, JANELA_REENFILEIRAR_ITEMS_MS)).toBe(false);
    expect(deveReenfileirarMensagens(linha(5), agora)).toBe(true); // messages: janela de 2 min
  });
  it('11 min sem processar → reenfileira', () => {
    expect(deveReenfileirarMensagens(linha(11), agora, JANELA_REENFILEIRAR_ITEMS_MS)).toBe(true);
  });
});
