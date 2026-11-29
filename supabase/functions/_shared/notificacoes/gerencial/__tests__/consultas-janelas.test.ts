// KPIs de 4 para 2 RPCs (Emenda 7 da ADR-0210): cada período lê só as janelas que usa.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ lerKpis: vi.fn(), carregarContexto: vi.fn(), lerVendasJanela: vi.fn() }));

vi.mock('../kpis.ts', () => ({ lerKpis: m.lerKpis }));
vi.mock('../resumo-io.ts', () => ({ montarDadosResumo: vi.fn() }));
vi.mock('../../../platform-admin/metrics-repository.ts', async (orig) => ({
  ...(await orig<object>()), carregarContexto: m.carregarContexto, lerVendasJanela: m.lerVendasJanela,
}));

import { consultarHoje, consultarMes } from '../consultas.ts';
import { janelaDia, janelaOntemAteAgora, janelasMesCorrente } from '../janelas.ts';

const ORG = 'org-a';
const janelas = () => m.lerKpis.mock.calls.map((c) => c[2]);

beforeEach(() => {
  vi.resetAllMocks();
  m.lerKpis.mockResolvedValue({ faturamento: 1, pedidos: 1, ticket: 1 });
  m.carregarContexto.mockResolvedValue({ maps: undefined, rates: null, custosOk: true, configOk: false });
  m.lerVendasJanela.mockResolvedValue([]);
});

describe('janelas de KPI por período', () => {
  it('hoje: só o dia e ontem até a mesma hora', async () => {
    const agora = new Date('2026-10-24T15:00:00Z');
    await consultarHoje({} as any, ORG, agora);
    expect(janelas()).toEqual([janelaDia('2026-10-24'), janelaOntemAteAgora(agora).janela]);
  });

  it('mes: só o mês corrente e o anterior até o dia equivalente', async () => {
    const agora = new Date('2026-10-24T15:00:00Z');
    await consultarMes({} as any, ORG, agora);
    const jm = janelasMesCorrente(agora);
    expect(janelas()).toEqual([jm.mes, jm.anterior]);
  });

  it('mes em 31/03: anterior vai de 1º a 28/02 (mês mais curto)', async () => {
    await consultarMes({} as any, ORG, new Date('2026-03-31T15:00:00Z'));
    expect(janelas()[1]).toEqual({ desde: '2026-02-01T00:00:00-03:00', ate: '2026-03-01T00:00:00-03:00' });
  });
});
