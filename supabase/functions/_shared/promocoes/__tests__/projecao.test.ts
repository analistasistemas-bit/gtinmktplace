import { describe, expect, it } from 'vitest';
import {
  semaforoDaLinha,
  ateQuantoDescer, contar, ehParticipando, liquidoNoPreco, piorSemaforo, precoAvaliado, semaforo,
} from '../projecao.ts';
import type { LinhaItem, Tarifa } from '../tipos.ts';

const t = (pct: number, fixa = 0, frete = 0): Tarifa => ({ comissao: { percentual: pct, fixa }, frete });

describe('semaforo', () => {
  it('verde no piso, amarelo entre custo e piso, vermelho abaixo do custo', () => {
    expect(semaforo(20, 20, 10)).toBe('verde');
    expect(semaforo(15, 20, 10)).toBe('amarelo');
    expect(semaforo(9.99, 20, 10)).toBe('vermelho');
    expect(semaforo(null, 20, 10)).toBe('indisponivel');
    expect(semaforo(5, 20, 0)).toBe('amarelo'); // custo 0 nunca vira vermelho (igual ao front)
  });

  it('prejuízo vence o piso: líquido ≥ piso mas < custo → vermelho', () => {
    expect(semaforo(35, 30, 59.8)).toBe('vermelho');
  });
});

describe('piorSemaforo', () => {
  it('vermelho > amarelo > verde; indisponível só se nenhuma cor tem líquido', () => {
    expect(piorSemaforo(['verde', 'amarelo'])).toBe('amarelo');
    expect(piorSemaforo(['verde', 'indisponivel', 'vermelho'])).toBe('vermelho');
    expect(piorSemaforo(['verde', 'indisponivel'])).toBe('verde');
    expect(piorSemaforo(['indisponivel', 'indisponivel'])).toBe('indisponivel');
    expect(piorSemaforo([])).toBe('indisponivel');
  });
});

describe('precoAvaliado', () => {
  it('convidado: sugerido quando há faixa, senão o preço da promoção', () => {
    expect(precoAvaliado({ status: 'candidate', preco_sugerido: 49.9, preco_promo: 45 })).toBe(49.9);
    expect(precoAvaliado({ status: 'candidate', preco_sugerido: null, preco_promo: 45 })).toBe(45);
    expect(precoAvaliado({ status: 'candidate', preco_sugerido: null, preco_promo: null })).toBeNull();
  });
  it('participando (no ar ou inscrito em campanha futura): o preço escolhido', () => {
    expect(precoAvaliado({ status: 'started', preco_sugerido: 49.9, preco_promo: 45 })).toBe(45);
    expect(precoAvaliado({ status: 'pending', preco_sugerido: 49.9, preco_promo: 45 })).toBe(45);
    expect(ehParticipando('candidate')).toBe(false);
    expect(ehParticipando('finished')).toBe(false);
  });
});

describe('precoAvaliado no piso de R$ 19', () => {
  const conv = (o: object) => ({ status: 'candidate', preco_sugerido: 18.61, preco_promo: null, preco_min: 4.38, preco_max: 19.7, ...o });
  it('sugerido abaixo do piso e faixa alcança R$ 19 → R$ 19', () => {
    expect(precoAvaliado(conv({}))).toBe(19);
    expect(precoAvaliado(conv({ preco_max: 19 }))).toBe(19);
  });
  it('mínimo da faixa acima de R$ 19 → o mínimo', () => {
    expect(precoAvaliado(conv({ preco_min: 19.5 }))).toBe(19.5);
  });
  it('faixa não alcança R$ 19 → mantém o sugerido (fica escondido)', () => {
    expect(precoAvaliado(conv({ preco_max: 18.77 }))).toBe(18.61);
  });
  it('oferta de preço fixo, sem faixa, não muda', () => {
    expect(precoAvaliado(conv({ preco_sugerido: null, preco_promo: 18.24, preco_min: null, preco_max: null }))).toBe(18.24);
  });
  it('sugerido já acima do piso e participante não mudam', () => {
    expect(precoAvaliado(conv({ preco_sugerido: 25 }))).toBe(25);
    expect(precoAvaliado(conv({ status: 'started', preco_promo: 16.53 }))).toBe(16.53);
  });
});

describe('liquidoNoPreco', () => {
  it('preço − comissão% − fixa − frete − imposto (mesma conta do liquidoClassico)', () => {
    // 100 − 12 − 6,25 − 20 − 8 = 53,75
    expect(liquidoNoPreco(100, t(12, 6.25, 20), 8)).toBeCloseTo(53.75, 10);
  });
});

describe('ateQuantoDescer', () => {
  const tarifaFixa = async () => t(10, 0, 0); // líquido = 0,82·P com imposto 8%

  it('"qualquer" quando o mínimo da faixa já atinge o piso', async () => {
    const r = await ateQuantoDescer({ custo: 0, piso: 20, aliquotaPct: 8, min: 30, max: 50 }, tarifaFixa);
    expect(r).toEqual({ valor: null, motivo: 'qualquer' });
  });

  it('piso abaixo do custo: o alvo é o custo — nunca sugere preço com líquido < custo', async () => {
    const r = await ateQuantoDescer({ custo: 40, piso: 30, aliquotaPct: 8, min: 20, max: 60 }, tarifaFixa);
    // 40/0,82 = 48,78… → 48,80 (com piso 30 seria 36,60)
    expect(r.valor).toBeCloseTo(48.8, 2);
    expect(liquidoNoPreco(r.valor!, t(10), 8)).toBeGreaterThanOrEqual(40);
    expect(await ateQuantoDescer({ custo: 50, piso: 30, aliquotaPct: 8, min: 20, max: 60 }, tarifaFixa))
      .toEqual({ valor: null, motivo: 'nenhum' });
  });

  it('"nenhum" quando nem o máximo atinge o piso', async () => {
    const r = await ateQuantoDescer({ custo: 0, piso: 100, aliquotaPct: 8, min: 30, max: 50 }, tarifaFixa);
    expect(r).toEqual({ valor: null, motivo: 'nenhum' });
  });

  it('menor preço da faixa com líquido ≥ piso, verificado na tarifa daquele preço', async () => {
    const r = await ateQuantoDescer({ custo: 0, piso: 30, aliquotaPct: 8, min: 20, max: 60 }, tarifaFixa);
    // grossUp(30, 10, 0, 0, 8) = 30/0,82 = 36,585… → arredonda p/ cima de 5 centavos = 36,60
    expect(r.motivo).toBeNull();
    expect(r.valor).toBeCloseTo(36.6, 2);
    expect(liquidoNoPreco(r.valor!, t(10), 8)).toBeGreaterThanOrEqual(30);
  });

  it('frete menor abaixo de R$ 79: desce até o mínimo real, não para no 1º preço válido', async () => {
    // frete 20 a partir de 79, 8 abaixo. Da tarifa do máximo: (30+20)/0,82 → 61,00 (válido, frete 8).
    // Refazendo com a tarifa de 61: (30+8)/0,82 = 46,34… → 46,35 — o mínimo real.
    const tarifa = async (p: number) => t(10, 0, p >= 79 ? 20 : 8);
    const r = await ateQuantoDescer({ custo: 0, piso: 30, aliquotaPct: 8, min: 20, max: 100 }, tarifa);
    expect(r.valor).toBeCloseTo(46.35, 2);
    expect(liquidoNoPreco(46.35, await tarifa(46.35), 8)).toBeGreaterThanOrEqual(30);
  });

  it('frete maior acima de R$ 40: fica acima do degrau quando abaixo dele não há preço válido', async () => {
    // abaixo de 40 precisaria de 34/0,82 = 41,46 (não existe < 40); a partir de 40: (34+10)/0,82 → 53,70
    const tarifa = async (p: number) => t(10, 0, p >= 40 ? 10 : 0);
    const r = await ateQuantoDescer({ custo: 0, piso: 34, aliquotaPct: 8, min: 20, max: 80 }, tarifa);
    expect(r.valor).toBeCloseTo(53.7, 2);
  });
});

describe('contar', () => {
  const linha = (status: string, pior: LinhaItem['pior_semaforo']) => ({ status, pior_semaforo: pior }) as LinhaItem;
  it('conta convidados, participando (started + pending) e o pior semáforo; outro status não conta', () => {
    expect(contar([
      linha('candidate', 'verde'), linha('candidate', 'indisponivel'),
      linha('started', 'vermelho'), linha('started', 'amarelo'), linha('pending', 'verde'), linha('finished', 'verde'),
    ])).toEqual({
      convidados: 2, convidados_verde: 1, participando: 3, verde: 2, amarelo: 1, vermelho: 1, indisponivel: 1,
      participando_vermelho: 1, ml_pct_max: null,
      convidados_semaforo: { verde: 1, amarelo: 0, vermelho: 0, indisponivel: 1 },
    });
  });

  it('convidado abaixo de R$ 19 não conta; participante e convidado sem preço contam', () => {
    const l = (status: string, preco_avaliado: number | null) => ({ status, pior_semaforo: 'verde', preco_avaliado }) as LinhaItem;
    expect(contar([l('candidate', 18.99), l('candidate', 19), l('candidate', null), l('started', 16.53)])).toMatchObject({
      convidados: 2, convidados_verde: 2, participando: 1, verde: 3,
    });
  });

  it('ml_pct_max = maior parte bancada pelo ML entre os anúncios contados', () => {
    const l = (status: string, ml_pct: number | null) => ({ status, pior_semaforo: 'verde', ml_pct }) as LinhaItem;
    expect(contar([l('candidate', 30), l('started', 10), l('candidate', null)]).ml_pct_max).toBe(30);
    expect(contar([l('candidate', 0)]).ml_pct_max).toBeNull();
  });
});

describe('ateQuantoDescer em preco_venda (ADR-0212)', () => {
  const tarifaFixa = async () => t(10, 0, 0); // líquido = 0,82·P
  const e = (o: object) => ({ custo: 5, piso: 18.39, aliquotaPct: 8, min: 10, max: 30, modo: 'preco_venda' as const, ...o });

  it('PRECO é preço pago: sem gross-up', async () => {
    expect(await ateQuantoDescer(e({}), tarifaFixa)).toEqual({ valor: 18.39, motivo: null });
  });
  it('empate do custo acima do PRECO vence (mesmo valor do modo líquido com piso = custo)', async () => {
    const r = await ateQuantoDescer(e({ custo: 20 }), tarifaFixa);
    const liq = await ateQuantoDescer({ custo: 20, piso: 20, aliquotaPct: 8, min: 10, max: 30 }, tarifaFixa);
    expect(r.valor).toBeGreaterThan(18.39);
    expect(r).toEqual(liq);
  });
  it('PRECO acima do máximo da faixa → nenhum', async () => {
    expect(await ateQuantoDescer(e({ piso: 35 }), tarifaFixa)).toEqual({ valor: null, motivo: 'nenhum' });
  });
  it('custo que nem o máximo cobre → nenhum', async () => {
    expect(await ateQuantoDescer(e({ custo: 40 }), tarifaFixa)).toEqual({ valor: null, motivo: 'nenhum' });
  });
  it('PRECO abaixo do mínimo da faixa e custo baixo → qualquer', async () => {
    expect(await ateQuantoDescer(e({ piso: 5, custo: 0, min: 13 }), tarifaFixa)).toEqual({ valor: null, motivo: 'qualquer' });
  });
  it('valor vindo do PRECO é conferido na própria tarifa; se não cobre o custo, sobe até um preço que cobre', async () => {
    // custo 15: empate ~18,3 (frete 0); em [19, 25) o frete é 8 e o líquido em 19,5 (PRECO) fica abaixo do custo
    const tarifa = async (p: number) => t(10, 0, p >= 19 && p < 25 ? 8 : 0);
    const r = await ateQuantoDescer(e({ custo: 15, piso: 19.5, min: 10, max: 30 }), tarifa);
    expect(r.valor).not.toBeNull();
    expect(r.valor!).toBeGreaterThanOrEqual(25);
    expect(liquidoNoPreco(r.valor!, await tarifa(r.valor!), 8)).toBeGreaterThanOrEqual(15);
  });
  it('perna do custo "nenhum" (o máximo não cobre), mas o próprio PRECO cobre na tarifa dele → PRECO (degrau)', async () => {
    // custo 15: em 20 o líquido é 16,4; em [25, 26] o frete 8 derruba o líquido do máximo para 13,32
    const tarifa = async (p: number) => t(10, 0, p >= 25 ? 8 : 0);
    expect(await ateQuantoDescer(e({ custo: 15, piso: 20, min: 10, max: 26 }), tarifa)).toEqual({ valor: 20, motivo: null });
  });
});

describe('semaforoDaLinha — cor sem PRECO (achado 5 da revisão final)', () => {
  it('uma cor sem_preco_minimo trava a linha em ⚪ mesmo com outra cor verde', () => {
    expect(semaforoDaLinha([{ motivo: 'sem_preco_minimo' }, { motivo: null }], ['indisponivel', 'verde'])).toBe('indisponivel');
    expect(semaforoDaLinha([{ motivo: null }, { motivo: null }], ['indisponivel', 'verde'])).toBe('verde');
  });
  // Rodada 2 (R2): prejuízo conhecido nunca some atrás do ⚪.
  it('🔴 primeiro: cor no prejuízo + cor sem_preco_minimo → linha 🔴, contada em participando_vermelho', () => {
    const sem = { motivo: 'sem_preco_minimo' as const };
    expect(semaforoDaLinha([sem, { motivo: null }], ['indisponivel', 'vermelho'])).toBe('vermelho');
    expect(semaforoDaLinha([sem, { motivo: null }], ['vermelho', 'verde'])).toBe('vermelho'); // a própria cor sem PRECO no prejuízo
    expect(semaforoDaLinha([sem, { motivo: null }], ['indisponivel', 'amarelo'])).toBe('indisponivel');
    const pior = semaforoDaLinha([sem, { motivo: null }], ['indisponivel', 'vermelho']);
    expect(contar([{ status: 'started', pior_semaforo: pior, ml_pct: null, preco_avaliado: 30 }])).toMatchObject({ participando_vermelho: 1, vermelho: 1, indisponivel: 0 });
  });
  it('a trava do kit não muda: kit a conferir + cor no prejuízo segue ⚪', () => {
    expect(semaforoDaLinha([{ motivo: 'kit_divergente' }, { motivo: null }], ['indisponivel', 'vermelho'])).toBe('indisponivel');
  });
});
