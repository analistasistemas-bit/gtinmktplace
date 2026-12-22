// ADR-0230 (Emenda 1): a leitura em lotes cobre a conta inteira, sem o teto de 2.000, e nunca passa metade por completa.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buscarLotePagamentosAprovados } from '../financeiro.ts';

const DESDE = '2026-08-01T00:00:00.000Z';
const ATE = '2026-12-01T00:00:00.000Z';
const MIN = 60_000;
/** Do mais novo ao mais antigo, um a cada `passoMin` minutos. */
const pool = (n: number, passoMin = 10) => Array.from({ length: n }, (_, i) => ({
  id: i + 1, date_created: new Date(Date.parse(ATE) - (i + 1) * passoMin * MIN).toISOString(),
}));

function servir(todos: Array<{ id: number; date_created: string }>, falhaNoOffset?: number) {
  vi.mocked(fetch).mockImplementation(async (url) => {
    const q = new URL(String(url)).searchParams;
    const offset = Number(q.get('offset'));
    if (offset === falhaNoOffset) return new Response('fora', { status: 500 });
    const t = (k: string) => Date.parse(q.get(k)!);
    const results = todos
      .filter((p) => Date.parse(p.date_created) >= t('begin_date') && Date.parse(p.date_created) <= t('end_date'))
      .slice(offset, offset + Number(q.get('limit')));
    return Response.json({ results });
  });
}

describe('buscarLotePagamentosAprovados', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('5.000 pagamentos: lotes sucessivos leem todos, sempre avançando', async () => {
    servir(pool(5000));
    const vistos = new Set<unknown>();
    let ate: string | null = ATE;
    let lotes = 0;
    while (ate) {
      const r = await buscarLotePagamentosAprovados('t', DESDE, ate);
      r.pagamentos.forEach((p) => vistos.add(p.id));
      if (r.proximoAte) expect(Date.parse(r.proximoAte)).toBeLessThan(Date.parse(ate));
      ate = r.proximoAte;
      lotes++;
    }
    expect(vistos.size).toBe(5000);
    expect(lotes).toBe(3);
  });

  it('conta pequena: uma requisição e fim', async () => {
    servir(pool(12));
    expect(await buscarLotePagamentosAprovados('t', DESDE, ATE)).toMatchObject({ proximoAte: null });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('página do meio falha: lança, não devolve parcial', async () => {
    servir(pool(300), 100);
    await expect(buscarLotePagamentosAprovados('t', DESDE, ATE)).rejects.toThrow('MP /payments 500');
  });

  it('2.000 pagamentos em menos de 1 h: avança sem a sobreposição', async () => {
    servir(pool(2500, 0.01));
    const r = await buscarLotePagamentosAprovados('t', DESDE, ATE);
    expect(r.proximoAte).toBe(r.pagamentos[1999].date_created);
  });

  it('API ignora o filtro de data: lança em vez de girar para sempre', async () => {
    vi.mocked(fetch).mockImplementation(async () => Response.json({
      results: Array.from({ length: 50 }, (_, i) => ({ id: i, date_created: '2026-12-05T00:00:00.000Z' })),
    }));
    await expect(buscarLotePagamentosAprovados('t', DESDE, ATE)).rejects.toThrow('sem avanço');
  });
});
