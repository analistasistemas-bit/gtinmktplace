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
      expect(chaveJanela(j)).toEqual([j.desde, '2026-12-07T02:59:59.999Z']); // 06/12 23:59:59.999 BRT
      process.env.TZ = 'America/New_York';
      expect(chaveJanela(j)[1]).toBe('2026-12-07T04:59:59.999Z');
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
      expect(chaveJanela(j)[1]).toBe('2026-04-05T03:59:59.999Z');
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

  it('"hoje": janela "anterior" com hora de corte diferente no mesmo dia PASSADO não compartilha cache (bug real)', () => {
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
    expect(chaveJanela(anteriorManha)).not.toEqual(chaveJanela(anteriorNoite));
  });

  // O furo que a auditoria do Fable pegou: truncar o `desde` na data faria um preset resolvido
  // às 15:00 (desde = 15:00 de N dias atrás) colidir com um range que começa 00:00 do mesmo dia.
  // O range herdaria o cache do preset e o refetch em modo delta nunca traria as vendas da
  // madrugada — KPI financeiro menor que o real, em silêncio.
  it('preset e range que começam no mesmo DIA em horas diferentes NÃO compartilham cache', () => {
    const preset7 = { desde: '2026-07-12T18:00:00.000Z', ate: '2026-07-19T18:00:00.000Z' };
    const rangeCustom = { desde: '2026-07-12T03:00:00.000Z', ate: '2026-07-19T02:59:59.999Z' };
    expect(chaveJanela(preset7)).not.toEqual(chaveJanela(rangeCustom));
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
