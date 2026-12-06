import { afterEach, describe, it, expect, vi } from 'vitest';
import { chaveJanela } from '../useVendas';
import { resolverJanela, janelaAnterior } from '@/lib/metricas';

afterEach(() => {
  vi.useRealTimers();
});

// A chave de cache não pode carregar o instante da resolução. As abas do Faturamento desmontam
// ao trocar (Radix TabsContent), então cada ida e volta resolvia a janela de novo: com o ISO
// cheio na chave, isso virava outra queryKey e refazia o fetch completo da janela inteira,
// além de descartar o cache de que o delta (ADR-0082) depende.
describe('chaveJanela', () => {
  // Revisão Codex (plano do delta): a chave de "hoje" carrega o limite da busca em ISO. Com só a data, trocar o fuso
  // com o cache vivo mudaria o fim do dia — e o filtro da query — sem mudar a chave; a marca d'água pularia vendas.
  it('termina hoje: a chave carrega o fim do dia LOCAL em ISO, e muda junto com o fuso', () => {
    const tzOriginal = process.env.TZ;
    try {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-06T15:00:00.000Z'));
      const j = { desde: '2026-12-01T03:00:00.000Z', ate: '2026-12-06T14:00:00.000Z' };
      expect(chaveJanela(j)).toEqual(['2026-12-01T00:00:00.000Z', '2026-12-07T05:59:59.999Z']); // 30/11 21:00 .. 07/12 02:59:59.999 BRT
      process.env.TZ = 'America/New_York';
      expect(chaveJanela(j)[1]).toBe('2026-12-07T07:59:59.999Z');
    } finally {
      if (tzOriginal === undefined) delete process.env.TZ; else process.env.TZ = tzOriginal;
    }
  });

  // Codex r2: na volta do horário de verão o 23:59:59.999 local acontece duas vezes; montar a hora local pegaria a
  // PRIMEIRA, e o limite da busca ficaria antes do corte de uma tela aberta na hora repetida. Próxima meia-noite − 1 ms.
  it('termina hoje num dia com hora repetida (fim do horário de verão): limite cobre a última ocorrência', () => {
    const tzOriginal = process.env.TZ;
    try {
      process.env.TZ = 'America/Santiago'; // 04/04/2026 24:00 (-03) volta para 23:00 (-04)
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-04-05T03:30:00.000Z')); // 23:30 da hora repetida
      const j = { desde: '2026-04-04T03:00:00.000Z', ate: '2026-04-05T03:30:00.000Z' };
      expect(chaveJanela(j)[1]).toBe('2026-04-05T06:59:59.999Z'); // 05/04 02:59:59.999 (-04)
    } finally {
      if (tzOriginal === undefined) delete process.env.TZ; else process.env.TZ = tzOriginal;
    }
  });

  it('mesmo período que termina HOJE, resolvido em instantes diferentes → mesma chave', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-20T12:00:00.000Z')); // "hoje" = 2026-07-20, bate com o `ate` abaixo
    // `ate` no meio do dia (11h UTC = 08h BRT): o dia é 2026-07-20 tanto local quanto em UTC.
    const a = { desde: '2026-07-01T03:00:00.000Z', ate: '2026-07-20T11:42:22.585Z' };
    const b = { desde: '2026-07-01T03:00:00.000Z', ate: '2026-07-20T11:45:13.306Z' };
    expect(chaveJanela(a)).toEqual(chaveJanela(b));
  });

  // O bug do "Personalizado" (Dashboard): escolher 01/08→01/08 mostrava os números de 'mes_atual'.
  // Em BRT o fim do dia local (01/08 23:59:59.999 = 02/08 02:59Z) caía na data UTC de HOJE, era
  // truncado como "termina hoje" e colidia com a chave de 'mes_atual', que tem o mesmo `desde`.
  it('range que termina ONTEM não herda o cache de mes_atual', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-02T20:00:00.000Z')); // 02/08 17:00 BRT
    const mesAtual = resolverJanela({ tipo: 'mes_atual' });
    const range = resolverJanela({ tipo: 'range', desde: '2026-08-01', ate: '2026-08-01' });

    expect(mesAtual.desde).toBe(range.desde); // mesmo início: 01/08 00:00 local
    expect(chaveJanela(mesAtual)).not.toEqual(chaveJanela(range));
  });

  it('"hoje": janela "anterior" com hora de corte diferente no mesmo dia PASSADO cai na mesma chave (o dia inteiro)', () => {
    // Abrir o Dashboard às 06h calcula "anterior" = ontem 00h→06h; reabrir às 18h calcula
    // ontem 00h→18h — mesmo `desde` (ontem 00:00 é sempre o mesmo), `ate` diferente. Truncar o
    // `ate` na data faria as duas colidirem na mesma chave e o refetch em modo delta (só
    // `atualizado_em >= marca`) nunca preencheria o buraco 06h-18h de ontem.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-20T06:00:00.000Z'));
    const anteriorManha = janelaAnterior(resolverJanela({ tipo: 'hoje' }), { tipo: 'hoje' });

    vi.setSystemTime(new Date('2026-07-20T18:00:00.000Z'));
    const anteriorNoite = janelaAnterior(resolverJanela({ tipo: 'hoje' }), { tipo: 'hoje' });

    expect(anteriorManha.desde).toBe(anteriorNoite.desde); // mesmo "ontem 00:00"
    expect(anteriorManha.ate).not.toBe(anteriorNoite.ate); // corte de hora diferente
    // A busca é o dia inteiro (o filtro vem da chave) e o `select` corta a hora: sem refetch a cada minuto.
    expect(chaveJanela(anteriorManha)).toEqual(chaveJanela(anteriorNoite));
    expect(chaveJanela(anteriorNoite)).toEqual(['2026-07-19T00:00:00.000Z', '2026-07-20T05:59:59.999Z']);
  });

  // O furo que a auditoria do Fable pegou: truncar o `desde` na data faria um preset resolvido
  // às 15:00 (desde = 15:00 de N dias atrás) colidir com um range que começa 00:00 do mesmo dia.
  // O range herdaria o cache do preset e o refetch em modo delta nunca traria as vendas da
  // madrugada — KPI financeiro menor que o real, em silêncio.
  it('preset e range que começam no mesmo DIA compartilham o cache: a busca começa às 21:00 da véspera nos dois', () => {
    const preset7 = { desde: '2026-07-12T18:00:00.000Z', ate: '2026-07-19T18:00:00.000Z' };
    const rangeCustom = { desde: '2026-07-12T03:00:00.000Z', ate: '2026-07-20T02:59:59.999Z' }; // 12/07..19/07
    expect(chaveJanela(preset7)[0]).toBe('2026-07-12T00:00:00.000Z');
    expect(chaveJanela(preset7)).toEqual(chaveJanela(rangeCustom));
  });

  it('preset resolvido em minutos diferentes do mesmo dia → mesma chave (o corte anda sem refetch)', () => {
    const p = { tipo: 'preset', dias: 30 } as const;
    const a = resolverJanela(p, Date.parse('2026-07-20T13:00:00.000Z'));
    const b = resolverJanela(p, Date.parse('2026-07-20T13:01:00.000Z'));
    expect(a.ate).not.toBe(b.ate);
    expect(chaveJanela(a)).toEqual(chaveJanela(b));
  });

  it('chave pura: janela congelada mantém a chave depois da meia-noite; o dia novo é chave nova', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-20T23:00:00.000Z')); // 20:00 BRT
    const ontem = resolverJanela({ tipo: 'hoje' });
    const k = chaveJanela(ontem);
    vi.setSystemTime(new Date('2026-07-21T04:00:00.000Z')); // 01:00 BRT do dia seguinte
    expect(chaveJanela(ontem)).toEqual(k);
    expect(chaveJanela(resolverJanela({ tipo: 'hoje' }))).not.toEqual(k);
  });

  it('fim do horário de verão com meia-noite repetida (Goose Bay): a busca cobre a hora repetida', () => {
    const tzOriginal = process.env.TZ;
    try {
      process.env.TZ = 'America/Goose_Bay'; // histórico: 00:01 voltava para 23:01
      const j = { desde: '2010-11-06T03:00:00.000Z', ate: '2010-11-07T03:30:00.000Z' };
      const [, ate] = chaveJanela(j);
      expect(Date.parse(ate)).toBeGreaterThan(Date.parse('2010-11-07T03:59:00.000Z'));
    } finally {
      if (tzOriginal === undefined) delete process.env.TZ; else process.env.TZ = tzOriginal;
    }
  });

  it('dia que não começa à meia-noite (Toronto, 31/03/1919 começou 00:30): a busca cobre o 1º instante', () => {
    const tzOriginal = process.env.TZ;
    try {
      process.env.TZ = 'America/Toronto';
      const inicioReal = Date.parse('1919-03-31T04:30:00.000Z'); // 00:30 local
      const j = { desde: new Date(inicioReal).toISOString(), ate: '1919-03-31T15:00:00.000Z' };
      expect(Date.parse(chaveJanela(j)[0])).toBeLessThanOrEqual(inicioReal);
    } finally {
      if (tzOriginal === undefined) delete process.env.TZ; else process.env.TZ = tzOriginal;
    }
  });

  it('dia pulado no calendário (Apia, 30/12/2011): a chave ainda contém a janela', () => {
    const tzOriginal = process.env.TZ;
    try {
      process.env.TZ = 'Pacific/Apia';
      const j = { desde: '2011-12-30T10:00:00.000Z', ate: '2011-12-30T20:00:00.000Z' }; // manhã de 31/12 local
      const [desde, ate] = chaveJanela(j);
      expect(Date.parse(desde)).toBeLessThanOrEqual(Date.parse(j.desde));
      expect(Date.parse(ate)).toBeGreaterThanOrEqual(Date.parse(j.ate));
    } finally {
      if (tzOriginal === undefined) delete process.env.TZ; else process.env.TZ = tzOriginal;
    }
  });

  it('"anterior" de Hoje é ontem no calendário (mesma hora do relógio), não − 24 h', () => {
    const tzOriginal = process.env.TZ;
    try {
      process.env.TZ = 'America/Santiago'; // 05/04/2026: dia de 25 h
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-04-05T13:00:00.000Z')); // 05/04 09:00 (-04), dia seguinte à troca
      const ant = janelaAnterior(resolverJanela({ tipo: 'hoje' }), { tipo: 'hoje' });
      expect(new Date(ant.desde).getDate()).toBe(4);
      expect(new Date(ant.desde).getHours()).toBe(0);
      expect(new Date(ant.ate).getHours()).toBe(9);
    } finally {
      if (tzOriginal === undefined) delete process.env.TZ; else process.env.TZ = tzOriginal;
    }
  });

  it('períodos com datas distintas continuam em caches distintos', () => {
    const mesAtual = { desde: '2026-07-01T03:00:00.000Z', ate: '2026-07-20T12:00:00.000Z' };
    const hoje = { desde: '2026-07-20T03:00:00.000Z', ate: '2026-07-20T12:00:00.000Z' };
    expect(chaveJanela(mesAtual)).not.toEqual(chaveJanela(hoje));
  });

  it("duas resoluções reais de 'mes_atual' colapsam na mesma chave", () => {
    const p = { tipo: 'mes_atual' } as const;
    expect(chaveJanela(resolverJanela(p))).toEqual(chaveJanela(resolverJanela(p)));
  });
});
