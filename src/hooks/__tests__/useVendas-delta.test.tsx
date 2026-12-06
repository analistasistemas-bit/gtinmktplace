// Delta do poll de vendas (ADR-0082) com a chave truncada em "hoje": o filtro de linhas tem que ser o MESMO em todo
// fetch da chave, senão a marca d'água passa por cima de uma venda que nunca entrou no cache. O `ate` congelado da
// janela memoizada da tela (T0) quebrava isso: venda fechada depois de T0 ficava fora do delta e, quando outra venda
// avançava a marca, sumia até a próxima carga completa. Plano: docs/superpowers/plans/2026-12-06-usevendas-delta-corte.md.
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { Venda } from '@/lib/faturamento';
import { resolverJanela, janelaAnterior, type Janela } from '@/lib/metricas';

const { banco, chamadas } = vi.hoisted(() => ({
  banco: { vendas: [] as { id: string; date_closed: string; atualizado_em: string }[] },
  chamadas: [] as { desde: string; ate: string; marca?: string }[],
}));

// "Banco" com o mesmo filtro do PostgREST em `buscarVendas`: date_closed em [desde, ate] e atualizado_em >= marca.
vi.mock('@/lib/faturamento', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/faturamento')>();
  return {
    ...real,
    buscarVendas: vi.fn(async (j: Janela, _o: unknown, _c: unknown, marca?: string) => {
      chamadas.push({ desde: j.desde, ate: j.ate, marca });
      return banco.vendas
        .filter((v) => v.date_closed >= j.desde && v.date_closed <= j.ate && (!marca || v.atualizado_em >= marca))
        .map((v) => ({ ...v, itens: [] }) as unknown as Venda);
    }),
  };
});
vi.mock('@/hooks/useOrgEfetivaId', () => ({ useOrgEfetivaId: () => 'org-1' }));

const { useVendas } = await import('../useVendas');

const iso = (brt: string) => new Date(`${brt}-03:00`).toISOString();
const agora = (brt: string) => vi.setSystemTime(new Date(`${brt}-03:00`));
const venda = (id: string, fechada: string, atualizada = fechada) =>
  ({ id, date_closed: iso(fechada), atualizado_em: iso(atualizada) });
const chamadaChave = () => qc.getQueryCache().getAll()[0].queryKey;
const ids = (vs: Venda[] | undefined) => (vs ?? []).map((v) => v.id).sort();

let qc: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
const montar = (janela: Janela) => renderHook(() => useVendas(janela, 'todos'), { wrapper });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  banco.vendas = [];
  chamadas.length = 0;
});
afterEach(() => {
  qc.clear();
  vi.useRealTimers();
});

describe('useVendas — delta com a chave por dias inteiros', () => {
  it('venda fechada depois do corte da tela não some quando a marca d\'água passa dela (bug real)', async () => {
    agora('2026-12-06T10:00:00');
    banco.vendas = [venda('A', '2026-12-06T09:00:00')];
    const t0 = montar(resolverJanela({ tipo: 'hoje' }));
    await waitFor(() => expect(ids(t0.result.current.data)).toEqual(['A']));

    agora('2026-12-06T10:01:00');
    banco.vendas.push(venda('B', '2026-12-06T10:01:00'));
    agora('2026-12-06T10:03:00');
    await act(() => t0.result.current.refetch()); // tick do poll

    agora('2026-12-06T10:10:00');
    banco.vendas[0] = venda('A', '2026-12-06T09:00:00', '2026-12-06T10:10:00'); // envio mudou: marca vai a 10:09
    await act(() => t0.result.current.refetch());
    t0.unmount();

    agora('2026-12-06T11:00:00'); // reabrir a tela: mesma chave, janela nova
    const t1 = montar(resolverJanela({ tipo: 'hoje' }));
    await waitFor(() => expect(ids(t1.result.current.data)).toEqual(['A', 'B']));
    // Delta de verdade (não carga completa disfarçada): só a 1ª consulta sem marca, e a da remontagem já com a
    // marca depois de B — B só aparece porque entrou no cache no tick das 10:03.
    expect(chamadas.filter((c) => !c.marca)).toHaveLength(1);
    expect(chamadas.at(-1)!.marca).toBe(iso('2026-12-06T10:09:00'));
  });

  it('telas com cortes diferentes na mesma chave mandam o MESMO filtro ao banco: o dia inteiro da chave', async () => {
    agora('2026-12-06T10:00:00');
    banco.vendas = [venda('A', '2026-12-06T09:00:00')];
    const t0 = montar(resolverJanela({ tipo: 'hoje' }));
    await waitFor(() => expect(t0.result.current.data).toBeDefined());
    agora('2026-12-06T16:00:00');
    const t1 = montar(resolverJanela({ tipo: 'hoje' }));
    await act(() => t1.result.current.refetch());
    expect(chamadas.length).toBeGreaterThanOrEqual(2);
    for (const c of chamadas) {
      expect(c.desde).toBe(iso('2026-12-05T21:00:00'));
      expect(c.ate).toBe(iso('2026-12-07T02:59:59.999'));
    }
  });

  it('cada tela vê só a própria janela: a montada em T0 não mostra a venda posterior que já está no cache', async () => {
    agora('2026-12-06T10:00:00');
    banco.vendas = [venda('A', '2026-12-06T09:00:00')];
    const t0 = montar(resolverJanela({ tipo: 'hoje' }));
    await waitFor(() => expect(ids(t0.result.current.data)).toEqual(['A']));

    agora('2026-12-06T10:05:00');
    banco.vendas.push(venda('B', '2026-12-06T10:04:00'));
    await act(() => t0.result.current.refetch()); // tick do poll da tela T0 traz B para o cache da chave
    await waitFor(() => expect(t0.result.current.isFetching).toBe(false));
    expect(ids(t0.result.current.data)).toEqual(['A']); // KPIs, tabela e comparativo da tela T0 no mesmo corte
    const t1 = montar(resolverJanela({ tipo: 'hoje' })); // outra tela, mesma chave, corte 10:05
    await waitFor(() => expect(ids(t1.result.current.data)).toEqual(['A', 'B']));
  });

  it('anterior de "range só hoje" (termina hoje 00:00) não mostra venda de hoje que está no cache da chave', async () => {
    agora('2026-12-06T10:00:00');
    banco.vendas = [venda('ONTEM', '2026-12-05T15:00:00'), venda('HOJE', '2026-12-06T09:00:00')];
    const atual = resolverJanela({ tipo: 'range', desde: '2026-12-06', ate: '2026-12-06' });
    const anterior = janelaAnterior(atual, { tipo: 'range', desde: '2026-12-06', ate: '2026-12-06' });
    const t = montar(anterior);
    await waitFor(() => expect(t.result.current.data).toBeDefined());
    expect(ids(t.result.current.data)).toEqual(['ONTEM']);
  });

  it('delta só com venda fora do corte da tela mantém a MESMA referência de `data` (sem recalcular KPIs/"Novo")', async () => {
    agora('2026-12-06T10:00:00');
    banco.vendas = [venda('A', '2026-12-06T09:00:00')];
    const t0 = montar(resolverJanela({ tipo: 'hoje' }));
    await waitFor(() => expect(ids(t0.result.current.data)).toEqual(['A']));
    const antes = t0.result.current.data;
    agora('2026-12-06T10:05:00');
    banco.vendas.push(venda('B', '2026-12-06T10:04:00'));
    await act(() => t0.result.current.refetch());
    await waitFor(() => expect(t0.result.current.isFetching).toBe(false));
    expect(ids(qc.getQueryData<Venda[]>(chamadaChave()))).toEqual(['A', 'B']); // B chegou ao cache bruto
    expect(t0.result.current.data).toBe(antes);
  });

  it('carga completa com a linha da fronteira repetida (paginação por offset) devolve uma só', async () => {
    agora('2026-12-06T10:00:00');
    banco.vendas = [venda('A', '2026-12-06T09:00:00'), venda('A', '2026-12-06T09:00:00'), venda('C', '2026-12-06T08:00:00')];
    const t = montar(resolverJanela({ tipo: 'hoje' }));
    await waitFor(() => expect(t.result.current.data).toBeDefined());
    expect(t.result.current.data!.map((v) => v.id)).toEqual(['A', 'C']);
  });

  // Codex r2: o Postgres guarda µs e `Date.parse` só ms. Venda meio µs depois do corte da tela vinha barrada pelo SQL;
  // com o cache indo até o fim do dia, só o recorte no cliente a segura.
  it('venda meio microssegundo depois do corte da tela não entra no recorte', async () => {
    agora('2026-12-06T10:00:00');
    banco.vendas = [venda('A', '2026-12-06T09:00:00'), { id: 'MICRO', date_closed: '2026-12-06T13:00:00.000500+00:00', atualizado_em: iso('2026-12-06T10:00:00') }];
    const t = montar(resolverJanela({ tipo: 'hoje' })); // corte 13:00:00.000Z
    await waitFor(() => expect(t.result.current.data).toBeDefined());
    expect(ids(t.result.current.data)).toEqual(['A']);
  });

  it('virada do dia: janela congelada mantém a chave; a janela do dia novo é chave nova com carga completa', async () => {
    agora('2026-12-06T22:00:00');
    banco.vendas = [venda('A', '2026-12-06T21:00:00'), venda('B', '2026-12-07T00:05:00')];
    const janela = resolverJanela({ tipo: 'hoje' }); // corte 22:00 de D
    const t = renderHook(({ j }) => useVendas(j, 'todos'), { wrapper, initialProps: { j: janela } });
    await waitFor(() => expect(ids(t.result.current.data)).toEqual(['A']));
    agora('2026-12-07T00:10:00');
    t.rerender({ j: janela });
    expect(chamadas).toHaveLength(1); // chave pura: nada muda só porque o relógio passou da meia-noite
    t.rerender({ j: resolverJanela({ tipo: 'hoje' }) }); // o relógio do `useJanela` vira o dia
    await waitFor(() => expect(ids(t.result.current.data)).toEqual(['B']));
    expect(chamadas[1]).toEqual({ desde: iso('2026-12-06T21:00:00'), ate: iso('2026-12-08T02:59:59.999'), marca: undefined });
  });

  it('corte que anda no mesmo dia: a venda que o poll trouxe aparece sem nova busca', async () => {
    agora('2026-12-06T10:00:00');
    banco.vendas = [venda('A', '2026-12-06T09:00:00')];
    const t = renderHook(({ j }) => useVendas(j, 'todos'), { wrapper, initialProps: { j: resolverJanela({ tipo: 'preset', dias: 30 }) } });
    await waitFor(() => expect(ids(t.result.current.data)).toEqual(['A']));
    agora('2026-12-06T10:05:00');
    banco.vendas.push(venda('B', '2026-12-06T10:04:00'));
    await act(() => t.result.current.refetch()); // poll
    await waitFor(() => expect(t.result.current.isFetching).toBe(false));
    const n = chamadas.length;
    t.rerender({ j: resolverJanela({ tipo: 'preset', dias: 30 }) }); // tick do relógio: preset com desde móvel
    await waitFor(() => expect(ids(t.result.current.data)).toEqual(['A', 'B']));
    expect(chamadas).toHaveLength(n);
  });

  it('janela num dia passado busca das 21:00 da véspera às 03:00 do dia seguinte (o `select` corta)', async () => {
    agora('2026-12-06T10:00:00');
    const range = resolverJanela({ tipo: 'range', desde: '2026-12-01', ate: '2026-12-03' });
    const t = montar(range);
    await waitFor(() => expect(t.result.current.data).toBeDefined());
    expect(chamadas[0]).toMatchObject({ desde: iso('2026-11-30T21:00:00'), ate: iso('2026-12-04T02:59:59.999') });
  });
});
