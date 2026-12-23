import { describe, expect, it } from 'vitest';
import {
  atrasoSemImpacto, envioFinal, extrairEntrega, mensagemAgendaDia, mensagemCorMudou,
  mensagemPreventivo, mensagemPunidas, normalizarAgenda, situacaoDespacho, type Agenda, type EventoHistorico,
} from '../regras.ts';

// 05/12/2026 é sábado; 04/12 sexta. Horários em BRT (-03:00).
const T = (s: string) => new Date(s);

describe('situacaoDespacho', () => {
  const base = { prazo: '2026-12-04T15:00:00-03:00', entregue_em: null, cancelado: false, sla_status: 'on_time' };
  it('com vendedor: no prazo, vence hoje, atrasado', () => {
    expect(situacaoDespacho(base, T('2026-12-03T10:00:00-03:00'))).toBe('no_prazo');
    expect(situacaoDespacho(base, T('2026-12-04T08:00:00-03:00'))).toBe('vence_hoje');
    expect(situacaoDespacho(base, T('2026-12-04T15:00:01-03:00'))).toBe('atrasado_nao_despachado');
  });
  it('vence hoje usa o dia em BRT, não UTC', () => {
    // 23:30 BRT do dia 03 = 02:30 UTC do dia 04: ainda não é "hoje" para o prazo do dia 04.
    expect(situacaoDespacho(base, T('2026-12-03T23:30:00-03:00'))).toBe('no_prazo');
  });
  it('sem prazo ainda', () => {
    expect(situacaoDespacho({ ...base, prazo: null }, T('2026-12-04T08:00:00-03:00'))).toBe('sem_prazo');
  });
  it('entregue: no prazo, fora do horário (mesmo dia), fora do dia', () => {
    const agora = T('2026-12-05T10:00:00-03:00');
    expect(situacaoDespacho({ ...base, entregue_em: '2026-12-04T14:10:00-03:00' }, agora)).toBe('entregue_no_prazo');
    // Caso real Hairfly: prazo 15:00, entregue 15:16 -04:00 = 16:16 BRT.
    expect(situacaoDespacho({ ...base, entregue_em: '2026-12-04T15:16:16.765-04:00' }, agora)).toBe('fora_do_horario');
    expect(situacaoDespacho({ ...base, entregue_em: '2026-12-05T09:00:00-03:00' }, agora)).toBe('fora_do_dia');
  });
  it('saiu do vendedor sem hora conhecida: decide pelo sinal do ML', () => {
    const agora = T('2026-12-05T10:00:00-03:00');
    expect(situacaoDespacho({ ...base, shipping_status: 'shipped' }, agora)).toBe('entregue_no_prazo');
    expect(situacaoDespacho({ ...base, shipping_status: 'shipped', sla_status: 'delayed' }, agora)).toBe('fora_do_horario');
    expect(situacaoDespacho({ ...base, shipping_status: 'ready_to_ship', shipping_substatus: 'dropped_off' }, agora))
      .toBe('entregue_no_prazo');
  });
  it('saiu do vendedor e o ML ainda não foi lido: aguarda leitura, não conta como "no prazo"', () => {
    const agora = T('2026-12-05T10:00:00-03:00');
    const naoLido = { prazo: null, entregue_em: null, cancelado: false, sla_status: null };
    expect(situacaoDespacho({ ...naoLido, shipping_status: 'delivered' }, agora)).toBe('sem_prazo');
    expect(situacaoDespacho({ ...naoLido, shipping_status: 'shipped' }, agora)).toBe('sem_prazo');
  });
  it('cancelado nunca vira "vence hoje" nem "atrasado"', () => {
    expect(situacaoDespacho({ ...base, cancelado: true }, T('2026-12-04T16:00:00-03:00'))).toBe('cancelado');
    expect(situacaoDespacho({ ...base, shipping_status: 'cancelled' }, T('2026-12-04T16:00:00-03:00'))).toBe('cancelado');
  });
  it('cancelado pelo ML por fraude: pedido cancelled, envio pending/fraudulent (caso real Avil) não é "atrasado"', () => {
    const agora = T('2026-12-12T15:00:00-03:00');
    const fraude = { ...base, sla_status: 'delayed', shipping_status: 'pending', shipping_substatus: 'fraudulent' };
    expect(situacaoDespacho(fraude, agora)).toBe('cancelado');
    expect(situacaoDespacho({ ...base, venda_status: 'cancelled', shipping_status: 'pending' }, agora)).toBe('cancelado');
  });
  it('pedido cancelado depois de despachado segue classificado pelo despacho', () => {
    const agora = T('2026-12-05T10:00:00-03:00');
    expect(situacaoDespacho({ ...base, venda_status: 'cancelled', shipping_status: 'delivered', entregue_em: '2026-12-04T14:10:00-03:00' }, agora))
      .toBe('entregue_no_prazo');
  });
});

describe('atrasoSemImpacto', () => {
  // Caso real de 22/12/2026: prazo 13:45, etiqueta impressa 10:45. 8 envios entregues 14:33 (não afetaram) e 1 no dia 23 (afetou).
  const prazo = '2026-12-22T13:45:00-03:00';
  const impresso = { date: '2026-12-22T09:45:09.459-04:00', status: 'ready_to_ship', substatus: 'printed' };
  const entregue = (date: string) => ({ date, status: 'ready_to_ship', substatus: 'dropped_off' });
  const agora = T('2026-12-23T10:00:00-03:00');
  it('impressa até o limite e entregue no mesmo dia: não afeta', () =>
    expect(atrasoSemImpacto(prazo, [impresso, entregue('2026-12-22T13:33:00.545-04:00')], agora)).toBe(true));
  it('entregue em outro dia: pode afetar', () =>
    expect(atrasoSemImpacto(prazo, [impresso, entregue('2026-12-23T07:59:05.154-04:00')], agora)).toBe(false));
  it('o dia é o de Brasília, não o UTC', () =>
    expect(atrasoSemImpacto(prazo, [impresso, entregue('2026-12-22T22:30:00-03:00')], agora)).toBe(true));
  it('impressa depois do limite: pode afetar; entregue sem evento de impressão: histórico incompleto, indefinido', () => {
    const tarde = { ...impresso, date: '2026-12-22T13:46:00-03:00' };
    expect(atrasoSemImpacto(prazo, [tarde, entregue('2026-12-22T14:33:00-03:00')], agora)).toBe(false);
    expect(atrasoSemImpacto(prazo, [entregue('2026-12-22T14:33:00-03:00')], agora)).toBeNull();
  });
  it('reimpressão depois do limite não anula a 1ª impressão no prazo', () =>
    expect(atrasoSemImpacto(prazo, [{ ...impresso, date: '2026-12-22T14:00:00-03:00' }, impresso, entregue('2026-12-22T14:33:00-03:00')], agora)).toBe(true));
  it('não entregue: indefinido até o fim do dia do prazo, depois pode afetar', () => {
    expect(atrasoSemImpacto(prazo, [impresso], T('2026-12-22T15:00:00-03:00'))).toBeNull();
    expect(atrasoSemImpacto(prazo, [impresso], agora)).toBe(false);
  });
  it('entrega já conhecida vale mais que um evento posterior do histórico parcial', () =>
    expect(atrasoSemImpacto(prazo, [impresso, { date: '2026-12-23T08:00:00-03:00', status: 'shipped', substatus: null }], agora, '2026-12-22T22:30:00-03:00')).toBe(true));
  it('sem histórico legível ou sem prazo: indefinido', () => {
    expect(atrasoSemImpacto(prazo, null, agora)).toBeNull();
    expect(atrasoSemImpacto(prazo, [], agora)).toBeNull();
    expect(atrasoSemImpacto(null, [impresso], agora)).toBeNull();
  });
});

describe('envioFinal', () => {
  const e = { prazo: '2026-12-04T15:00:00-03:00', entregue_em: '2026-12-04T16:16:00-03:00', cancelado: false, sla_status: 'on_time', punido_em: null };
  it('cancelado é final', () => expect(envioFinal({ ...e, cancelado: true, entregue_em: null }, T('2026-12-04T10:00:00-03:00'))).toBe(true));
  it('não entregue nunca é final', () => expect(envioFinal({ ...e, entregue_em: null }, T('2026-12-20T10:00:00-03:00'))).toBe(false));
  it('delayed com data da punição é final', () =>
    expect(envioFinal({ ...e, sla_status: 'delayed', punido_em: '2026-12-04T16:17:55-03:00' }, T('2026-12-04T17:00:00-03:00'))).toBe(true));
  it('delayed sem data da punição (falha no /delays) continua sendo relido até 48 h', () => {
    const d = { ...e, sla_status: 'delayed', punido_em: null };
    expect(envioFinal(d, T('2026-12-05T10:00:00-03:00'))).toBe(false);
    expect(envioFinal(d, T('2026-12-06T16:16:00-03:00'))).toBe(true);
  });
  it('on_time só é final 6 h depois da entrega (o ML marca ~1 h após o limite)', () => {
    expect(envioFinal(e, T('2026-12-04T17:30:00-03:00'))).toBe(false);
    expect(envioFinal(e, T('2026-12-04T22:16:00-03:00'))).toBe(true);
  });
  it('entregue antes do prazo: conta 6 h a partir do prazo', () => {
    const cedo = { ...e, entregue_em: '2026-12-04T09:00:00-03:00' };
    expect(envioFinal(cedo, T('2026-12-04T16:00:00-03:00'))).toBe(false);
    expect(envioFinal(cedo, T('2026-12-04T21:00:00-03:00'))).toBe(true);
  });
});

describe('extrairEntrega', () => {
  it('primeiro dropped_off/picked_up/shipped do histórico', () => {
    expect(extrairEntrega([
      { date: '2026-12-03T14:59:19.000-04:00', status: 'handling', substatus: null },
      { date: '2026-12-04T09:05:26.694-04:00', status: 'ready_to_ship', substatus: 'printed' },
      { date: '2026-12-04T15:16:16.765-04:00', status: 'ready_to_ship', substatus: 'dropped_off' },
      { date: '2026-12-05T10:00:00.000-04:00', status: 'shipped', substatus: null },
    ])).toBe('2026-12-04T19:16:16.765Z');
    expect(extrairEntrega([{ date: '2026-12-04T09:00:00-04:00', status: 'ready_to_ship', substatus: 'printed' }])).toBeNull();
    expect(extrairEntrega(null)).toBeNull();
  });
  it('formato antigo do /history (objeto date_history, sem x-format-new) não lança: devolve null', () => {
    const antigo = { date_history: { date_shipped: '2026-12-04T21:24:15.085-04:00' }, mode: 'me2' };
    expect(extrairEntrega(antigo as unknown as EventoHistorico[])).toBeNull();
  });
});

const RAW = {
  schedule: {
    monday: { work: true, detail: [{ cutoff: '13:30', from: '16:00' }] },
    tuesday: { work: true, detail: [{ cutoff: '12:30', from: '15:00' }] },
    wednesday: { work: true, detail: [{ cutoff: '12:30', from: '15:00' }] },
    thursday: { work: true, detail: [{ cutoff: '12:30', from: '15:00' }] },
    friday: { work: true, detail: [{ cutoff: '12:30', from: '15:00' }] },
    saturday: { work: false, detail: null },
    sunday: { work: false, detail: null },
  },
};

describe('agenda', () => {
  const a = normalizarAgenda('xd_drop_off', RAW)!;
  it('normaliza corte e limite por dia', () => {
    expect(a.dias.monday).toEqual({ work: true, corte: '13:30', limite: '16:00' });
    expect(a.dias.saturday).toEqual({ work: false, corte: null, limite: null });
    expect(normalizarAgenda('xd_drop_off', { erro: 1 })).toBeNull();
  });
  // 07/12/2026 é segunda. A leitura de segunda traz de quarta em diante um valor provisório.
  const seg = T('2026-12-07T07:00:00-03:00');
  const sex = T('2026-12-11T07:00:00-03:00');
  const sab = T('2026-12-12T07:00:00-03:00');
  const dom = T('2026-12-13T07:00:00-03:00');
  const com = (dias: Partial<Agenda['dias']>): Agenda => ({ ...a, dias: { ...a.dias, ...dias } });
  const folga = { work: false, corte: null, limite: null };

  it('mostra só hoje e amanhã, nunca o resto da semana; reputação na segunda', () => {
    const txt = mensagemAgendaDia(a, a, { nivel: '3_yellow', atrasos: { value: 38, rate: 0.1007 } }, seg)!;
    expect(txt).toContain('🚚 Horário de despacho (07/12)');
    expect(txt).toContain('Hoje, Seg 07/12 · vendas até 13:30 · levar até 16:00');
    expect(txt).toContain('Amanhã, Ter 08/12 · vendas até 12:30 · levar até 15:00');
    expect(txt).not.toMatch(/Qua|Qui|Sex|a confirmar|mudou/);
    expect(txt).toContain('🟡 Amarelo');
    expect(txt).toContain('38 (10,07%)');
  });
  it('próximo despacho depois de amanhã sai "a confirmar" (sexta → segunda)', () => {
    const txt = mensagemAgendaDia(a, a, null, sex)!;
    expect(txt).toContain('Hoje, Sex 11/12');
    expect(txt).toContain('Próximo, Seg 14/12 · vendas até 13:30 · levar até 16:00 (a confirmar)');
    expect(txt).not.toContain('Amanhã');
  });
  it('sem despacho hoje nem amanhã: silêncio; domingo avisa a segunda', () => {
    expect(mensagemAgendaDia(a, a, null, sab)).toBeNull();
    const txt = mensagemAgendaDia(a, a, null, dom)!;
    expect(txt).toContain('Hoje, Dom 13/12 · sem despacho');
    expect(txt).toContain('Amanhã, Seg 14/12');
  });
  it('horário de hoje diferente do lido ontem é destacado, inclusive quando o despacho some', () => {
    const antes = com({ monday: { work: true, corte: '12:00', limite: '14:30' } });
    expect(mensagemAgendaDia(antes, a, null, seg)).toContain('⚠️ Horário de hoje mudou: antes vendas até 12:00 · levar até 14:30');
    // Feriado de última hora na sexta: sem despacho hoje nem amanhã, mas precisa avisar.
    const txt = mensagemAgendaDia(a, com({ friday: folga }), null, sex)!;
    expect(txt).toContain('Hoje, Sex 11/12 · sem despacho');
    expect(txt).toContain('⚠️ Horário de hoje mudou: antes vendas até 12:30 · levar até 15:00');
  });
  it('mudança no dia seguinte não vira alerta, e 1ª leitura também não', () => {
    expect(mensagemAgendaDia(com({ tuesday: folga }), a, null, seg)).not.toContain('mudou');
    expect(mensagemAgendaDia(null, a, null, seg)).not.toContain('mudou');
  });
});

describe('mensagens', () => {
  it('preventivo', () => {
    expect(mensagemPreventivo('15:00', 4)).toContain('4 vendas ainda não entregues');
    expect(mensagemPreventivo('15:00', 1)).toContain('1 venda ainda não entregue');
  });
  it('punidas agrupadas com prazo e entrega em BRT', () => {
    const txt = mensagemPunidas([
      { orderId: 2000019969107164, titulo: 'Kit Shampoo E Condicionador', prazo: '2026-12-04T15:00:00-03:00', entregue_em: '2026-12-04T15:16:16.765-04:00' },
      { orderId: 2000019955145196, titulo: null, prazo: '2026-12-04T15:00:00-03:00', entregue_em: null },
    ], 1);
    expect(txt).toContain('🔴 2 vendas (1 envio) com atraso que pode afetar a reputação');
    expect(txt).toContain('#2000019969107164 · Kit Shampoo E Condicionador');
    expect(txt).toContain('prazo 04/12 15:00 · entregue 04/12 16:16');
    expect(txt).toContain('prazo 04/12 15:00 · ainda não entregue');
  });
  it('cor mudou', () => {
    expect(mensagemCorMudou('4_light_green', '3_yellow')).toContain('🟢 Verde-claro → 🟡 Amarelo');
  });
});
