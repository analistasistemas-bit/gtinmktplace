import { describe, expect, it, vi } from 'vitest';
import {
  ateDaLinha, comConviteRelampago, comOfertaRelampago, descobrirPromocoes, leituraEsgotada, MSG_ALIQUOTA, umaOfertaPorAnuncio, mesmaRodada, projetarItem, sincronizarLista, sincronizarPromocao,
  type DepsDescoberta, type DepsLeitura, type DepsLista, type MsgDescoberta, type MsgLeitura,
} from '../sincronizar.ts';
import { montarCadastro, type LinhaVariacao } from '../cadastro.ts';
import { SemAcessoPromocoes } from '../ml.ts';
import type { ItemML, ItemPromocaoML, PromocaoML, Tarifa } from '../tipos.ts';

const tarifa10: Tarifa = { comissao: { percentual: 10, fixa: 0 }, frete: 0 };
const aliq = { nacional: 8, importado: 16 };
const linhaVar = (o: Partial<LinhaVariacao> & { id: string }): LinhaVariacao => ({
  custo: 20, preco: 30, cor: null, codigo: null, gtin: null, ml_variation_id: null, peso_gramas: 200,
  altura_cm: 5, largura_cm: 10, comprimento_cm: 15, atualizado_em: '2026-09-01T00:00:00Z',
  familias: { ml_item_id: 'MLB1', origem: 'nacional' }, ...o,
});
const item = (o: Partial<ItemPromocaoML> = {}): ItemPromocaoML => ({
  ml_item_id: 'MLB1', status: 'candidate', preco_original: 60, preco_promo: 50, preco_min: null, preco_max: null,
  preco_sugerido: null, ml_pct: null, vendedor_pct: null, estoque_min: null, estoque_max: null, ...o,
});
const itemMl = (o: Partial<ItemML> = {}): ItemML => ({
  id: 'MLB1', titulo: 'Toalha', thumbnail: null, permalink: 'https://p', listing_type_id: 'gold_special', criado_em: null,
  categoria: 'MLB123', sku: null, gtin: null, unidades: null, formato_kit: false, variacoes: [],
  catalogo: false, relacionados: [], ...o,
});

describe('leituraEsgotada', () => {
  const msg = { etapa: 'promocao', org_id: 'o', promocao_id: 'P-1', tipo: 'DEAL', rodada: '2026-12-29T14:10:59.191Z', cursor: null };
  it('lê a mensagem original do aviso de falha do QStash', () => {
    expect(leituraEsgotada({ status: 546, sourceBody: btoa(JSON.stringify(msg)) })).toEqual(msg);
  });
  it('outra etapa ou corpo ilegível → null', () => {
    expect(leituraEsgotada({ sourceBody: btoa(JSON.stringify({ ...msg, etapa: 'lista' })) })).toBeNull();
    expect(leituraEsgotada({ sourceBody: '%%%' })).toBeNull();
  });
});

describe('projetarItem', () => {
  it('catálogo do Kit Virtual (mesmo UP, GTIN da peça 0) projeta o custo das peças, nunca o da peça 0', async () => {
    const f = { ml_item_id: 'MLBP', origem: 'nacional', codigo_pai: 'P', id: 'f', criado_em: '2026-01-01' };
    const cad = montarCadastro(
      [linhaVar({ id: 'a', codigo: '1', gtin: '789', custo: 13.69, familias: f }), linhaVar({ id: 'b', codigo: '2', custo: 10.46, familias: f })],
      [], 'liquido', new Map(),
      new Map([['MLBKIT', { user_product_id: 'UPK', pecas: [{ codigo_pai: 'P', codigo: '1', quantidade: 1 }, { codigo_pai: 'P', codigo: '2', quantidade: 1 }] }]]),
      [{ id: 'f', codigo_pai: 'P', criado_em: '2026-01-01' }]);
    const l = await projetarItem(item({ ml_item_id: 'MLBCAT' }), itemMl({ id: 'MLBCAT', gtin: '789', catalogo: true, user_product_id: 'UPK' }), cad, aliq, async () => tarifa10);
    expect(l.projecao[0].custo).toBeCloseTo(24.15, 6);
  });

  // ADR-0194 D-7: a idade do anúncio sai do date_created lido no sync.
  it('leva a data de criação do anúncio para a linha; sem leitura do ML fica nula', async () => {
    const cad = montarCadastro([], []);
    const com = await projetarItem(item(), itemMl({ criado_em: '2026-10-21T23:11:38.634Z' }), cad, aliq, async () => tarifa10);
    expect(com.anuncio_criado_em).toBe('2026-10-21T23:11:38.634Z');
    expect((await projetarItem(item(), null, cad, aliq, async () => tarifa10)).anuncio_criado_em).toBeNull();
    // MLBU do anúncio e o de cada variação, sem repetir (busca das promoções).
    const v = (variation_id: number, user_product_id: string | null) => ({ variation_id, cor: null, sku: null, gtin: null, user_product_id });
    const up = await projetarItem(item(), itemMl({ user_product_id: 'MLBU1', variacoes: [v(1, 'MLBU2'), v(2, 'MLBU1'), v(3, null)] }), cad, aliq, async () => tarifa10);
    expect(up.user_product_ids).toEqual(['MLBU1', 'MLBU2']);
    expect((await projetarItem(item(), null, cad, aliq, async () => tarifa10)).user_product_ids).toEqual([]);
  });

  describe('kit (incidente MLB7665740658)', () => {
    const cad = montarCadastro([
      linhaVar({ id: 'base', codigo: '00000010', gtin: '7891010027858', custo: 29.9, preco: 39.99, peso_gramas: 800,
        altura_cm: 22, largura_cm: 10, comprimento_cm: 7, familias: { ml_item_id: 'MLBBASE', origem: 'nacional' } }),
      linhaVar({ id: 'kit', codigo: '00000012', custo: 59.8, preco: 111.8, peso_gramas: 1600,
        altura_cm: 44, largura_cm: 10, comprimento_cm: 7, familias: { ml_item_id: 'MLBKIT', origem: 'nacional', kit_multiplicador: 2 } }),
    ], []);
    const it_ = item({ ml_item_id: 'MLB7665740658', preco_sugerido: 106.21, preco_min: 22.36, preco_max: 106.21 });
    const ml = (unidades: number | null) => itemMl({ id: 'MLB7665740658', sku: '00000012', gtin: '7891010027858', unidades });

    it('custo e medidas do pacote; nunca verde; não sugere descer abaixo do piso do kit', async () => {
      const dims: unknown[] = [];
      const l = await projetarItem(it_, ml(2), cad, aliq, async (q) => { dims.push(q.dim); return tarifa10; });
      expect(l.projecao[0]).toMatchObject({ custo: 59.8, piso: 111.8, semaforo: 'amarelo', ate_quanto: null, ate_quanto_motivo: 'nenhum' });
      expect(dims.every((d) => JSON.stringify(d) === JSON.stringify({ altura_cm: 44, largura_cm: 10, comprimento_cm: 7, peso_gramas: 1600 }))).toBe(true);
    });

    it('ML diz 3 unidades, cadastro diz kit de 2 → ⚪ sem líquido nem sugestão', async () => {
      const tarifa = vi.fn(async () => tarifa10);
      const l = await projetarItem(it_, ml(3), cad, aliq, tarifa);
      expect(l.projecao[0]).toMatchObject({ semaforo: 'indisponivel', motivo: 'kit_divergente', liquido: null, ate_quanto: null });
      expect(l.pior_semaforo).toBe('indisponivel');
      expect(tarifa).not.toHaveBeenCalled();
    });

    it('uma cor de kit ⚪ trava o anúncio em ⚪ mesmo com outra cor verde', async () => {
      const cad2 = montarCadastro([linhaVar({ id: 'a', ml_variation_id: '1', custo: 10, preco: 20 }),
        linhaVar({ id: 'k', ml_variation_id: '2', custo: 20, preco: 40, familias: { ml_item_id: 'MLB1', origem: 'nacional', kit_multiplicador: 2 } })], []);
      const l = await projetarItem(item(), itemMl({ variacoes: [
        { variation_id: 1, cor: 'Azul', sku: null, gtin: null },
        { variation_id: 2, cor: 'Rosa', sku: null, gtin: null, unidades: 3 },
      ] }), cad2, aliq, async () => tarifa10);
      expect(l.projecao.map((p) => p.semaforo)).toEqual(['verde', 'indisponivel']);
      expect(l.pior_semaforo).toBe('indisponivel');
    });
  });

  it('Legacy 3 cores: líquido por cor, pior semáforo entre as que têm líquido', async () => {
    const cad = montarCadastro([
      linhaVar({ id: 'a', ml_variation_id: '1', custo: 20, preco: 30 }),  // 50 − 5 − 4 = 41 ≥ 30 → verde
      linhaVar({ id: 'b', ml_variation_id: '2', custo: 45, preco: 50 }),  // 41 < 45 → vermelho
    ], []);
    const ml = itemMl({ variacoes: [
      { variation_id: 1, cor: 'Azul', sku: null, gtin: null },
      { variation_id: 2, cor: 'Rosa', sku: null, gtin: null },
      { variation_id: 3, cor: 'Verde', sku: null, gtin: null },           // sem cadastro
    ] });
    const l = await projetarItem(item(), ml, cad, aliq, async () => tarifa10);
    expect(l.projecao.map((p) => [p.cor, p.semaforo, p.motivo])).toEqual([
      ['Azul', 'verde', null], ['Rosa', 'vermelho', null], ['Verde', 'indisponivel', 'sem_cadastro'],
    ]);
    expect(l.projecao[0].liquido).toBeCloseTo(41, 10);
    expect(l.pior_semaforo).toBe('vermelho');
    expect(l.preco_avaliado).toBe(50);
  });

  it('importado usa a alíquota de importado', async () => {
    const cad = montarCadastro([linhaVar({ id: 'a', familias: { ml_item_id: 'MLB1', origem: 'importado' } })], []);
    const l = await projetarItem(item(), itemMl(), cad, aliq, async () => tarifa10);
    expect(l.projecao[0].aliquota_pct).toBe(16);
    expect(l.projecao[0].liquido).toBeCloseTo(50 - 5 - 8, 10);
  });

  describe('preco_venda (ADR-0212)', () => {
    const pv = (o: Partial<LinhaVariacao> = {}) => montarCadastro([linhaVar({ id: 'a', custo: 5, preco: 18.39, ...o })], [], 'preco_venda');
    const proj = (cad: ReturnType<typeof montarCadastro>, it_: ItemPromocaoML, tarifa: (q: { preco: number }) => Promise<Tarifa> = async () => tarifa10) =>
      projetarItem(it_, itemMl(), cad, aliq, tarifa as never).then((l) => l.projecao[0]);

    it('preço abaixo do PRECO → amarelo; no PRECO → verde; carimba o modo', async () => {
      const a = await proj(pv(), item({ status: 'started', preco_promo: 18.34 }));
      expect(a).toMatchObject({ semaforo: 'amarelo', modo_piso: 'preco_venda' });
      expect(await proj(pv(), item({ status: 'started', preco_promo: 18.39 }))).toMatchObject({ semaforo: 'verde' });
    });
    it('sem PRECO: líquido < custo → vermelho; senão indisponível / sem_preco_minimo', async () => {
      const sem = pv({ preco: null });
      expect(await proj(sem, item({ status: 'started', preco_promo: 4 }))).toMatchObject({ semaforo: 'vermelho', motivo: 'sem_preco_minimo' });
      expect(await proj(sem, item({ status: 'started', preco_promo: 40 }))).toMatchObject({ semaforo: 'indisponivel', motivo: 'sem_preco_minimo' });
      expect(await proj(pv({ custo: null }), item({ status: 'started', preco_promo: 40 }))).toMatchObject({ motivo: 'sem_custo' });
    });
    it('até onde ir abaixo de R$ 19 com faixa até 30 → 19', async () => {
      const r = await proj(pv(), item({ preco_min: 5, preco_max: 30, preco_sugerido: 25 }));
      expect(r).toMatchObject({ ate_quanto: 19, ate_quanto_motivo: null });
    });
    it('líquido em R$ 19 abaixo do custo → segue procurando acima de 19 (E4)', async () => {
      // custo 15: o empate fica em ~18,3 (< 19) com tarifa 10%; em R$ 19 o frete salta e o líquido cai abaixo do custo
      const tarifa = async (q: { preco: number }) => ({ comissao: { percentual: 10, fixa: 0 }, frete: q.preco >= 19 && q.preco < 25 ? 8 : 0 });
      const r = await proj(pv({ custo: 15, preco: 10 }), item({ preco_min: 5, preco_max: 30, preco_sugerido: 25 }), tarifa);
      expect(r.ate_quanto_motivo).toBeNull();
      expect(r.ate_quanto!).toBeGreaterThanOrEqual(25);
      expect(r.ate_quanto! * 0.9 - 0.08 * r.ate_quanto!).toBeGreaterThanOrEqual(15); // líquido no valor achado cobre o custo
    });
    it('kit de 3 unidades: piso 3 × PRECO comparado com o preço do pack', async () => {
      const cad = montarCadastro([linhaVar({ id: 'u', codigo: '1', custo: 10, preco: 20, familias: { ml_item_id: 'MLBU', origem: 'nacional' } })], [], 'preco_venda');
      const it_ = (p: number) => item({ status: 'started', preco_promo: p });
      const ml = itemMl({ sku: '1', unidades: 3 });
      const v = (p: number) => projetarItem(it_(p), ml, cad, aliq, async () => tarifa10).then((l) => l.projecao[0]);
      expect(await v(59.9)).toMatchObject({ piso: 60, semaforo: 'amarelo' });
      expect(await v(60)).toMatchObject({ semaforo: 'verde' });
    });
    it('modo liquido: mesma saída de hoje, com modo_piso liquido', async () => {
      const cad = montarCadastro([linhaVar({ id: 'a', preco: 30 })], []);
      expect(await proj(cad, item({ status: 'started', preco_promo: 45 }))).toMatchObject({ semaforo: 'verde', modo_piso: 'liquido' });
    });

    // Revisão final (achado 1): R$ 19, líquido R$ 9, custo R$ 10. Em 13 o líquido (10,66) cobre o custo → a perna do custo
    // dava "qualquer"; em [19, 25) o frete salta para 6,58 e o líquido em 19 é 9.
    const degrau = async (q: { preco: number }) => ({ comissao: { percentual: 10, fixa: 0 }, frete: q.preco >= 19 && q.preco < 25 ? 6.58 : 0 });
    const liq = (p: number, frete: number) => p * 0.82 - frete;
    it('"qualquer" abaixo de R$ 19 passa pela trava e pela conferência em 19 (nunca "qualquer" nem 19 no prejuízo)', async () => {
      const r = await proj(pv({ custo: 10, preco: 5 }), item({ preco_min: 13, preco_max: 30, preco_sugerido: 19 }), degrau);
      expect(r.semaforo).toBe('vermelho'); // 9 < 10 no avaliado
      expect(r.ate_quanto_motivo).not.toBe('qualquer');
      expect(r.ate_quanto).not.toBe(19);
      expect(r.ate_quanto).not.toBeNull();
      expect(liq(r.ate_quanto!, (await degrau({ preco: r.ate_quanto! })).frete)).toBeGreaterThanOrEqual(10);
    });
    // R5: preco_venda nunca diz "qualquer" — mostra o menor preço conferido (aqui, o mínimo da faixa).
    it('faixa que começa em R$ 19 ou mais e serve desde o mínimo → o mínimo conferido, nunca "qualquer"', async () => {
      const r = await proj(pv({ custo: 5, preco: 5 }), item({ preco_min: 25, preco_max: 30, preco_sugerido: 26 }), degrau);
      expect(r).toMatchObject({ ate_quanto: 25, ate_quanto_motivo: null });
    });

    describe('várias cores: o "até quanto" da linha é conferido em todas', () => {
      // Azul (200 g): frete 0. Rosa (900 g): frete 8 em [20, 25). Sozinha, a Rosa desceria a 19; a Azul (PRECO 21) a 21.
      // A linha ficaria em 21, onde a Rosa tem prejuízo (21 × 0,82 − 8 = 9,22 < 15).
      const tarifaCor = async (q: { preco: number; dim: { peso_gramas: number } | null }) =>
        ({ comissao: { percentual: 10, fixa: 0 }, frete: q.dim?.peso_gramas === 900 && q.preco >= 20 && q.preco < 25 ? 8 : 0 });
      const cad = montarCadastro([
        linhaVar({ id: 'a', ml_variation_id: '1', custo: 5, preco: 21 }),
        linhaVar({ id: 'b', ml_variation_id: '2', custo: 15, preco: 10, peso_gramas: 900 }),
      ], [], 'preco_venda');
      const ml = itemMl({ variacoes: [{ variation_id: 1, cor: 'Azul', sku: null, gtin: null }, { variation_id: 2, cor: 'Rosa', sku: null, gtin: null }] });

      it('sobe a linha até um preço que cobre o custo de todas e grava o mesmo valor em todas as cores', async () => {
        const l = await projetarItem(item({ preco_min: 10, preco_max: 30, preco_sugerido: 28 }), ml, cad, aliq, tarifaCor as never);
        const [a, b] = l.projecao;
        expect(a.ate_quanto).not.toBeNull();
        expect(a.ate_quanto).toBe(b.ate_quanto);
        expect(a.ate_quanto!).toBeGreaterThanOrEqual(25);
        for (const [c, custo, peso] of [[a, 5, 200], [b, 15, 900]] as const) {
          const t = await tarifaCor({ preco: c.ate_quanto!, dim: { peso_gramas: peso } });
          expect(liq(c.ate_quanto!, t.frete)).toBeGreaterThanOrEqual(custo);
        }
      });
      // Rodada 2 (R1): a decisão é da linha, com conferidores falsos (cobre = confere o preço; desde = busca a partir dele).
      describe('ateDaLinha', () => {
        const faixa = { status: 'candidate', preco_min: 20, preco_max: 30 };
        const ok = { cobre: async () => true, desde: async () => ({ valor: null, motivo: 'qualquer' as const }) };
        const sobe = { cobre: async () => false, desde: async (min: number) => ({ valor: min + 1, motivo: null }) };
        it('sem convergir → sem "até quanto"; cor sem saída → "nenhum"', async () => {
          expect(await ateDaLinha(faixa, [sobe, sobe])).toEqual({ valor: null, motivo: null });
          const semSaida = { cobre: async () => false, desde: async () => ({ valor: null, motivo: 'nenhum' as const }) };
          expect(await ateDaLinha(faixa, [ok, semSaida])).toEqual({ valor: null, motivo: 'nenhum' });
        });
        it('cor sem conferidor (falta custo, tarifa ou PRECO) → sem "até quanto", sem consultar as outras', async () => {
          const cobre = vi.fn(async () => true);
          expect(await ateDaLinha(faixa, [{ ...ok, cobre }, null])).toEqual({ valor: null, motivo: null });
          expect(cobre).not.toHaveBeenCalled();
        });
        it('R5: nunca "qualquer" — todas servem no mínimo da faixa → o próprio mínimo, conferido', async () => {
          expect(await ateDaLinha(faixa, [ok, ok])).toEqual({ valor: 20, motivo: null });
        });
        it('a busca diz que serve, a conferência diz que não → sem "até quanto"', async () => {
          expect(await ateDaLinha(faixa, [{ cobre: async () => false, desde: ok.desde }])).toEqual({ valor: null, motivo: null });
        });
        it('trava de R$ 19: faixa de 13 a 30 que serve a todas em 19 → 19; teto < 19 parte do mínimo da faixa', async () => {
          expect(await ateDaLinha({ ...faixa, preco_min: 13 }, [ok, ok])).toEqual({ valor: 19, motivo: null });
          expect(await ateDaLinha({ ...faixa, preco_min: 13, preco_max: 18 }, [ok])).toEqual({ valor: 13, motivo: null });
        });
        it('participando sem convite, ou sem faixa → sem "até quanto"', async () => {
          expect(await ateDaLinha({ ...faixa, status: 'started' }, [ok])).toEqual({ valor: null, motivo: null });
          expect(await ateDaLinha({ ...faixa, preco_max: null }, [ok])).toEqual({ valor: null, motivo: null });
        });
      });

      // Rodada 2 (R1), reprodução do revisor: Azul com PRECO 20; Rosa sem PRECO e custo 25. Em R$ 20 a Rosa recebe
      // 16,40 (< 25): a linha não pode sugerir R$ 20 só porque a Rosa ficou fora da conferência.
      describe('cor sem dado: a linha fica sem "até quanto" em todas as cores', () => {
        const linha = (rosa: Partial<LinhaVariacao>, sugerido: number) => projetarItem(
          item({ preco_min: 10, preco_max: 40, preco_sugerido: sugerido }), ml,
          montarCadastro([linhaVar({ id: 'a', ml_variation_id: '1', custo: 5, preco: 20 }), linhaVar({ id: 'b', ml_variation_id: '2', custo: 25, ...rosa })], [], 'preco_venda'),
          aliq, async () => tarifa10);
        const ates = (l: Awaited<ReturnType<typeof linha>>) => l.projecao.map((c) => [c.ate_quanto, c.ate_quanto_motivo]);
        it('cor sem PRECO no prejuízo (🔴): sem "até quanto"', async () => {
          const l = await linha({ preco: null }, 28); // Rosa em 28: 22,96 < 25
          expect(l.projecao[1]).toMatchObject({ semaforo: 'vermelho', motivo: 'sem_preco_minimo' });
          expect(l.pior_semaforo).toBe('vermelho'); // R2: 🔴 primeiro, mesmo com a Azul verde
          expect(ates(l)).toEqual([[null, null], [null, null]]);
        });
        it('cor sem PRECO fora do prejuízo (⚪): linha ⚪, sem "até quanto"', async () => {
          const l = await linha({ preco: null }, 35); // Rosa em 35: 28,70 ≥ 25
          expect(ates(l)).toEqual([[null, null], [null, null]]);
          expect(l.pior_semaforo).toBe('indisponivel');
        });
        it('cor sem custo → sem "até quanto" também na cor que tem tudo', async () => {
          expect(ates(await linha({ custo: null }, 28))).toEqual([[null, null], [null, null]]);
        });
      });
      // R5, reprodução do revisor: faixa 30–50; na Rosa (custo 24) os extremos cobrem (24,60 e 41,00), mas o frete
      // salta em [31, 40) e R$ 32 rende 18,24. "Qualquer preço" prometeria uma faixa com prejuízo.
      it('degrau no meio da faixa: nunca "qualquer"; só o preço conferido em todas as cores', async () => {
        const tarifa = async (q: { preco: number; dim: { peso_gramas: number } | null }) =>
          ({ comissao: { percentual: 10, fixa: 0 }, frete: q.dim?.peso_gramas === 900 && q.preco >= 31 && q.preco < 40 ? 8 : 0 });
        const cad2 = montarCadastro([
          linhaVar({ id: 'a', ml_variation_id: '1', custo: 5, preco: 10 }),
          linhaVar({ id: 'b', ml_variation_id: '2', custo: 24, preco: 10, peso_gramas: 900 }),
        ], [], 'preco_venda');
        const l = await projetarItem(item({ preco_min: 30, preco_max: 50, preco_sugerido: 45 }), ml, cad2, aliq, tarifa as never);
        expect(l.projecao.map((c) => [c.ate_quanto, c.ate_quanto_motivo])).toEqual([[30, null], [30, null]]);
      });
      it('tarifa que falha na conferência → linha sem "até quanto"', async () => {
        let n = 0;
        const falha = async (q: { preco: number; dim: { peso_gramas: number } | null }) => {
          if (q.preco === 21 && q.dim?.peso_gramas === 900 && ++n > 0) throw new Error('ML fora');
          return tarifaCor(q);
        };
        const l = await projetarItem(item({ preco_min: 10, preco_max: 30, preco_sugerido: 28 }), ml, cad, aliq, falha as never);
        expect(l.projecao.map((c) => [c.ate_quanto, c.ate_quanto_motivo])).toEqual([[null, null], [null, null]]);
      });
    });
  });

  it('convidado com faixa: avalia no sugerido e calcula até quanto descer', async () => {
    const cad = montarCadastro([linhaVar({ id: 'a', preco: 30 })], []);
    const l = await projetarItem(item({ preco_min: 20, preco_max: 60, preco_sugerido: 45 }), itemMl(), cad, aliq, async () => tarifa10);
    expect(l.preco_avaliado).toBe(45);
    expect(l.projecao[0].ate_quanto).toBeCloseTo(36.6, 2);
  });

  it('sugerido abaixo do piso com faixa que alcança R$ 19: avalia em R$ 19 e o até quanto não desce dele', async () => {
    const cad = montarCadastro([linhaVar({ id: 'a', custo: 5, preco: 8 })], []);
    const l = await projetarItem(item({ preco_min: 5, preco_max: 60, preco_sugerido: 18.61 }), itemMl(), cad, aliq, async () => tarifa10);
    expect(l.preco_avaliado).toBe(19);
    expect(l.projecao[0]).toMatchObject({ ate_quanto: 19, ate_quanto_motivo: null });
  });

  it('participando com faixa: avalia no preço que está no ar, não no sugerido', async () => {
    const cad = montarCadastro([linhaVar({ id: 'a' })], []);
    const l = await projetarItem(item({ status: 'started', preco_promo: 42, preco_sugerido: 45, preco_min: 20, preco_max: 60 }), itemMl(), cad, aliq, async () => tarifa10);
    expect(l.preco_avaliado).toBe(42);
  });

  it('falha no "até quanto" não apaga o líquido já calculado no preço avaliado', async () => {
    const cad = montarCadastro([linhaVar({ id: 'a', preco: 30 })], []);
    const tarifa = async (q: { preco: number }) => { if (q.preco !== 45) throw new Error('estimada'); return tarifa10; };
    const l = await projetarItem(item({ preco_min: 20, preco_max: 60, preco_sugerido: 45 }), itemMl(), cad, aliq, tarifa);
    expect(l.projecao[0]).toMatchObject({ motivo: null, ate_quanto: null, semaforo: 'verde' });
    expect(l.projecao[0].liquido).toBeCloseTo(45 * 0.82, 10);
  });

  it('falha ou tarifa estimada derruba só a cor (erro_tarifa)', async () => {
    const cad = montarCadastro([linhaVar({ id: 'a' })], []);
    const l = await projetarItem(item(), itemMl(), cad, aliq, async () => { throw new Error('estimada'); });
    expect(l.projecao[0]).toMatchObject({ motivo: 'erro_tarifa', liquido: null, semaforo: 'indisponivel' });
  });

  it('falha de tarifa deixa rastro no log (console.warn), sem mudar o resultado', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cad = montarCadastro([linhaVar({ id: 'a' })], []);
    const l = await projetarItem(item(), itemMl(), cad, aliq, async () => { throw new Error('estimada'); });
    expect(l.projecao[0].motivo).toBe('erro_tarifa');
    expect(warn).toHaveBeenCalledWith('[promocoes] tarifa indisponível', expect.objectContaining({ ml_item_id: item().ml_item_id, erro: 'estimada' }));
    warn.mockRestore();
  });

  it('item fora do multiget: sem categoria, sem líquido', async () => {
    const cad = montarCadastro([linhaVar({ id: 'a' })], []);
    const l = await projetarItem(item(), null, cad, aliq, async () => tarifa10);
    expect(l.projecao[0].motivo).toBe('sem_categoria');
  });
});

const promo = (id: string, tipo = 'DEAL', status = 'pending') =>
  ({ id, tipo, status, nome: id, inicio: null, fim: null, prazo_adesao: null, beneficios: null, bruto: {} }) as PromocaoML;

type FakeLista = DepsLista & Record<keyof DepsLista, ReturnType<typeof vi.fn>>;
const depsLista = (o: Partial<DepsLista> = {}): FakeLista => ({
  lerAliquotas: vi.fn(async () => aliq),
  listarPromocoes: vi.fn(async (): Promise<PromocaoML[]> => []),
  gravarPromocoes: vi.fn(async () => {}),
  encerrarAusentes: vi.fn(async () => {}),
  reservarLeitura: vi.fn(async () => true),
  enfileirar: vi.fn(async () => {}),
  enfileirarDescoberta: vi.fn(async () => {}),
  avisar: vi.fn(async () => 0),
  gravarEstado: vi.fn(async () => {}),
  ...o,
}) as unknown as FakeLista;
const ctx = { orgId: 'org', rodada: '2026-10-06T12:00:00.000Z' };

describe('sincronizarLista', () => {
  it('alíquotas não confirmadas: falha LOUD sem chamar o ML', async () => {
    const d = depsLista({ lerAliquotas: vi.fn(async () => null) });
    expect((await sincronizarLista(d, ctx)).estado).toBe('erro');
    expect(d.gravarEstado).toHaveBeenCalledWith({ estado: 'erro', erro: MSG_ALIQUOTA });
    expect(d.listarPromocoes).not.toHaveBeenCalled();
  });

  it('403 → sem_acesso; lista vazia → sem_promocoes e encerra as antigas', async () => {
    const d1 = depsLista({ listarPromocoes: vi.fn(async () => { throw new SemAcessoPromocoes('ML 403'); }) });
    expect((await sincronizarLista(d1, ctx)).estado).toBe('sem_acesso');
    expect(d1.gravarEstado).toHaveBeenCalledWith({ estado: 'sem_acesso', erro: 'ML 403' });
    const d2 = depsLista();
    expect((await sincronizarLista(d2, ctx)).estado).toBe('sem_promocoes');
    expect(d2.encerrarAusentes).toHaveBeenCalledWith([]);
  });

  it('grava, encerra ausentes, avisa e enfileira só pending/started não-cupom que reservou', async () => {
    const d = depsLista({
      listarPromocoes: vi.fn(async () => [
        promo('C', 'SELLER_COUPON_CAMPAIGN', 'started'), promo('F', 'DEAL', 'finished'), promo('P'), promo('S', 'SMART', 'started'),
      ]),
      reservarLeitura: vi.fn(async (id: string) => id !== 'S'),
    });
    const r = await sincronizarLista(d, ctx);
    expect(d.encerrarAusentes).toHaveBeenCalledWith(['C', 'F', 'P', 'S']);
    expect(d.avisar).toHaveBeenCalledTimes(1);
    expect(r.enfileiradas).toEqual(['P']);
    expect(d.enfileirar).toHaveBeenCalledWith({ etapa: 'promocao', org_id: 'org', promocao_id: 'P', tipo: 'DEAL', rodada: ctx.rodada, cursor: null });
    expect(d.gravarEstado).toHaveBeenLastCalledWith({ estado: 'ok' });
  });

  it('falha inesperada grava estado erro e relança (nada fica em "sincronizando")', async () => {
    const d = depsLista({ listarPromocoes: vi.fn(async () => [promo('P')]), gravarPromocoes: vi.fn(async () => { throw new Error('db fora'); }) });
    await expect(sincronizarLista(d, ctx)).rejects.toThrow('db fora');
    expect(d.gravarEstado).toHaveBeenCalledWith({ estado: 'erro', erro: 'db fora' });
  });

  it('enfileira a descoberta com as ids listadas, inclusive com lista vazia (continua sem_promocoes)', async () => {
    const d = depsLista({ listarPromocoes: vi.fn(async () => [promo('P'), promo('F', 'DEAL', 'finished')]) });
    await sincronizarLista(d, ctx);
    expect(d.enfileirarDescoberta).toHaveBeenCalledWith({
      etapa: 'descoberta', org_id: 'org', rodada: ctx.rodada, scroll_id: null, listadas: ['P', 'F'], achadas: [], falhas: 0,
    });
    const v = depsLista();
    expect((await sincronizarLista(v, ctx)).estado).toBe('sem_promocoes');
    expect(v.enfileirarDescoberta).toHaveBeenCalledWith(expect.objectContaining({ listadas: [] }));
  });

  it('falha ao enfileirar a descoberta não derruba a lista', async () => {
    const d = depsLista({ listarPromocoes: vi.fn(async () => [promo('P')]), enfileirarDescoberta: vi.fn(async () => { throw new Error('qstash'); }) });
    expect((await sincronizarLista(d, ctx)).estado).toBe('ok');
    expect(d.enfileirar).toHaveBeenCalledTimes(1);
  });

  it('falha nos alertas não derruba o sync', async () => {
    const d = depsLista({ listarPromocoes: vi.fn(async () => [promo('P')]), avisar: vi.fn(async () => { throw new Error('telegram'); }) });
    expect((await sincronizarLista(d, ctx)).estado).toBe('ok');
  });
});

type FakeLeitura = DepsLeitura & Record<keyof DepsLeitura, ReturnType<typeof vi.fn>> & { avancar: (ms: number) => void };
function depsLeitura(o: Partial<DepsLeitura> = {}): FakeLeitura {
  let relogio = 0;
  return {
    avancar: (ms: number) => { relogio += ms; },
    agora: vi.fn(() => relogio),
    // O PostgREST serializa timestamptz como `+00:00`; a mensagem leva `Z` (toISOString).
    rodadaEmCurso: vi.fn(async (): Promise<string | null> => '2026-10-06T12:00:00+00:00'),
    lerAliquotas: vi.fn(async () => aliq),
    listarItens: vi.fn(async () => [item({ ml_item_id: 'MLB3' }), item({ ml_item_id: 'MLB1' }), item({ ml_item_id: 'MLB2' })]),
    buscarItensML: vi.fn(async (ids: string[]) => new Map(ids.map((id) => [id, itemMl({ id })]))),
    carregarCadastro: vi.fn(async () => montarCadastro([linhaVar({ id: 'a' })], [])),
    tarifaEm: vi.fn(async () => tarifa10),
    ofertaRelampago: vi.fn(async () => null),
    gravarLote: vi.fn(async () => {}),
    removerItens: vi.fn(async () => {}),
    continuar: vi.fn(async () => {}),
    concluir: vi.fn(async () => true),
    falhar: vi.fn(async () => {}),
    ...o,
  } as unknown as FakeLeitura;
}
const msg: MsgLeitura = { etapa: 'promocao', org_id: 'org', promocao_id: 'P', tipo: 'DEAL', rodada: ctx.rodada, cursor: null };
const opts = { limiteMs: 90_000, lote: 2, concorrencia: 4, maxItens: 1000 };

describe('mesmaRodada', () => {
  it('compara instantes, não texto', () => {
    expect(mesmaRodada('2026-10-06T12:00:00+00:00', '2026-10-06T12:00:00.000Z')).toBe(true);
    expect(mesmaRodada('2026-10-06T12:00:01+00:00', '2026-10-06T12:00:00.000Z')).toBe(false);
    expect(mesmaRodada(null, '2026-10-06T12:00:00.000Z')).toBe(false);
  });
});

describe('sincronizarPromocao', () => {
  it('lê em lotes na ordem de ml_item_id e conclui', async () => {
    const d = depsLeitura();
    const r = await sincronizarPromocao(d, msg, opts);
    expect(r).toEqual({ resultado: 'concluida', processados: 3 });
    expect(d.gravarLote.mock.calls.map((c) => c[0].map((l: { ml_item_id: string }) => l.ml_item_id))).toEqual([['MLB1', 'MLB2'], ['MLB3']]);
    expect(d.concluir).toHaveBeenCalledTimes(1);
  });

  // LGH-MLB1000 (Avil, 04/10/2026): o ML lista o anúncio 2× (oferta genérica com stock + oferta por horário);
  // o upsert por (org, promoção, item) recusava o lote inteiro ("cannot affect row a second time").
  it('anúncio repetido (Relâmpago): grava uma linha, a de menor preço, herdando o estoque', async () => {
    const d = depsLeitura({
      listarItens: vi.fn(async () => [
        item({ ml_item_id: 'MLB7', preco_promo: 27.54, estoque_min: 5, estoque_max: 84 }),
        item({ ml_item_id: 'MLB7', preco_promo: 24.64 }),
      ]),
    });
    expect(await sincronizarPromocao(d, msg, opts)).toEqual({ resultado: 'concluida', processados: 1 });
    const [linha] = d.gravarLote.mock.calls[0][0];
    expect(d.gravarLote.mock.calls[0][0]).toHaveLength(1);
    expect(linha).toMatchObject({ ml_item_id: 'MLB7', preco_promo: 24.64, estoque_min: 5, estoque_max: 84 });
  });

  it('anúncio repetido: a oferta em que já participa ganha da candidata mais barata', async () => {
    const d = depsLeitura({
      listarItens: vi.fn(async () => [
        item({ ml_item_id: 'MLB7', status: 'candidate', preco_promo: 20 }),
        item({ ml_item_id: 'MLB7', status: 'started', preco_promo: 25 }),
      ]),
    });
    await sincronizarPromocao(d, msg, opts);
    expect(d.gravarLote.mock.calls[0][0]).toEqual([expect.objectContaining({ status: 'started', preco_promo: 25 })]);
  });

  // ADR-0174, emenda 2026-10-05 — Hairfly: normal MLB5322348511 ↔ catálogo MLB7736509406 (mesmo User Product).
  describe('par normal/catálogo', () => {
    const N = 'MLB5', C = 'MLB7';
    const mlPar = (o: Record<string, Partial<ItemML>> = {}) => new Map<string, ItemML>([
      [N, itemMl({ id: N, titulo: 'Nutritiva Tanox', thumbnail: 'https://n.jpg', permalink: 'https://n', relacionados: [C], ...o[N] })],
      [C, itemMl({ id: C, titulo: 'Reconstrutora Hair Fly', thumbnail: 'https://c.jpg', permalink: 'https://c', catalogo: true, relacionados: [N], ...o[C] })],
    ]);
    const buscar = (m: Map<string, ItemML>) => vi.fn(async (ids: string[]) => new Map(ids.filter((id) => m.has(id)).map((id) => [id, m.get(id)!])));
    const gravados = (d: FakeLeitura) => d.gravarLote.mock.calls.flatMap((c) => c[0]);

    it('grava só a linha do catálogo, com a cara do normal, mesmo com o par em lotes diferentes', async () => {
      const ids = [N, 'MLB6', C];
      const d = depsLeitura({ listarItens: vi.fn(async () => ids.map((id) => item({ ml_item_id: id }))), buscarItensML: buscar(new Map([...mlPar(), ['MLB6', itemMl({ id: 'MLB6' })]])) });
      expect(await sincronizarPromocao(d, msg, opts)).toEqual({ resultado: 'concluida', processados: 3 });
      expect(gravados(d).map((l) => l.ml_item_id)).toEqual(['MLB6', C]);
      expect(gravados(d).find((l) => l.ml_item_id === C)).toMatchObject({
        anuncio_normal_id: N, titulo: 'Nutritiva Tanox', thumbnail: 'https://n.jpg', permalink: 'https://n',
      });
      expect(gravados(d).find((l) => l.ml_item_id === 'MLB6')).toMatchObject({ anuncio_normal_id: null });
    });

    it('retomada depois do cursor: o normal já processado ainda conta para o par', async () => {
      const d = depsLeitura({ listarItens: vi.fn(async () => [item({ ml_item_id: N }), item({ ml_item_id: C })]), buscarItensML: buscar(mlPar()) });
      await sincronizarPromocao(d, { ...msg, cursor: N }, opts);
      expect(gravados(d)).toEqual([expect.objectContaining({ ml_item_id: C, anuncio_normal_id: N })]);
    });

    it('normal já participando: as duas linhas ficam, cada uma com a própria cara', async () => {
      const d = depsLeitura({ listarItens: vi.fn(async () => [item({ ml_item_id: N, status: 'started' }), item({ ml_item_id: C })]), buscarItensML: buscar(mlPar()) });
      await sincronizarPromocao(d, msg, opts);
      expect(gravados(d).map((l) => [l.ml_item_id, l.anuncio_normal_id, l.titulo])).toEqual([[N, null, 'Nutritiva Tanox'], [C, null, 'Reconstrutora Hair Fly']]);
    });

    it('sem par 1↔1 (relacionado fora da campanha, ausente do multiget ou relação múltipla): nada muda', async () => {
      const fora = depsLeitura({ listarItens: vi.fn(async () => [item({ ml_item_id: C })]), buscarItensML: buscar(mlPar()) });
      await sincronizarPromocao(fora, msg, opts);
      expect(gravados(fora)).toEqual([expect.objectContaining({ ml_item_id: C, anuncio_normal_id: null, titulo: 'Reconstrutora Hair Fly' })]);

      const semN = new Map([[C, mlPar().get(C)!]]);
      const ausente = depsLeitura({ listarItens: vi.fn(async () => [item({ ml_item_id: N }), item({ ml_item_id: C })]), buscarItensML: buscar(semN) });
      await sincronizarPromocao(ausente, msg, opts);
      expect(gravados(ausente).map((l) => [l.ml_item_id, l.anuncio_normal_id])).toEqual([[N, null], [C, null]]);

      const multipla = depsLeitura({ listarItens: vi.fn(async () => [item({ ml_item_id: N }), item({ ml_item_id: C })]), buscarItensML: buscar(mlPar({ [C]: { relacionados: [N, 'MLB9'] } })) });
      await sincronizarPromocao(multipla, msg, opts);
      expect(gravados(multipla).map((l) => [l.ml_item_id, l.anuncio_normal_id])).toEqual([[N, null], [C, null]]);

      // Codex #1: relação de um lado só não esconde o normal nem dá a cara dele ao catálogo.
      const unilateral = depsLeitura({ listarItens: vi.fn(async () => [item({ ml_item_id: N }), item({ ml_item_id: C })]), buscarItensML: buscar(mlPar({ [C]: { relacionados: [] } })) });
      await sincronizarPromocao(unilateral, msg, opts);
      expect(gravados(unilateral).map((l) => [l.ml_item_id, l.anuncio_normal_id])).toEqual([[N, null], [C, null]]);
    });

    // Codex #2: tentativa anterior da mesma rodada gravou o normal (sincronizado_em = rodada, o concluir não apaga).
    it('normal escondido é removido explicitamente da Central', async () => {
      const d = depsLeitura({ listarItens: vi.fn(async () => [item({ ml_item_id: N }), item({ ml_item_id: C })]), buscarItensML: buscar(mlPar()) });
      await sincronizarPromocao(d, msg, opts);
      expect(d.removerItens).toHaveBeenCalledWith([N]);
    });

    // Grok #1: no lote do normal o ML não devolveu o catálogo (code ≠ 200) → o normal foi gravado solto;
    // quando o par fecha no lote do catálogo, o normal (já atrás do cursor) também sai da Central.
    it('par fechado só no lote do catálogo: apaga o normal gravado antes', async () => {
      const m = mlPar();
      let chamadas = 0;
      const buscarItensML = vi.fn(async (ids: string[]) => {
        chamadas++;
        return new Map(ids.filter((id) => m.has(id) && !(chamadas <= 2 && id === C)).map((id) => [id, m.get(id)!]));
      });
      const d = depsLeitura({ listarItens: vi.fn(async () => [N, 'MLB6', C].map((id) => item({ ml_item_id: id }))), buscarItensML });
      await sincronizarPromocao(d, msg, opts);
      expect(gravados(d).find((l) => l.ml_item_id === C)).toMatchObject({ anuncio_normal_id: N });
      expect(d.removerItens).toHaveBeenCalledWith([N]);
    });
  });

  it('orçamento esgotado: grava o que fez e continua do cursor', async () => {
    const d = depsLeitura();
    d.gravarLote.mockImplementation(async () => { d.avancar(100_000); });
    const r = await sincronizarPromocao(d, msg, opts);
    expect(r).toEqual({ resultado: 'continua', processados: 2 });
    expect(d.continuar).toHaveBeenCalledWith('MLB2');
    expect(d.concluir).not.toHaveBeenCalled();
  });

  // 11.11 da Black (Avil, 04/10/2026): 220 anúncios em ~89 s de relógio estouraram os 2 s de CPU (546).
  // O relógio não protege a CPU (ADR-0173 §4): o teto por mensagem é por contagem.
  it('teto por contagem: para em maxItens e continua do cursor mesmo com o relógio parado', async () => {
    const d = depsLeitura();
    const r = await sincronizarPromocao(d, msg, { ...opts, maxItens: 2 });
    expect(r).toEqual({ resultado: 'continua', processados: 2 });
    expect(d.continuar).toHaveBeenCalledWith('MLB2');
    expect(d.concluir).not.toHaveBeenCalled();
  });

  it('teto que não é múltiplo do lote corta o lote no teto', async () => {
    const d = depsLeitura();
    const r = await sincronizarPromocao(d, msg, { ...opts, maxItens: 1 });
    expect(r).toEqual({ resultado: 'continua', processados: 1 });
    expect(d.continuar).toHaveBeenCalledWith('MLB1');
  });

  it('retoma depois do último id processado', async () => {
    const d = depsLeitura();
    await sincronizarPromocao(d, { ...msg, cursor: 'MLB2' }, opts);
    expect(d.gravarLote.mock.calls.map((c) => c[0].map((l: { ml_item_id: string }) => l.ml_item_id))).toEqual([['MLB3']]);
  });

  it('item novo antes do cursor não desloca a retomada', async () => {
    const d = depsLeitura({ listarItens: vi.fn(async () => ['MLB0', 'MLB1', 'MLB2', 'MLB3'].map((id) => item({ ml_item_id: id }))) });
    await sincronizarPromocao(d, { ...msg, cursor: 'MLB2' }, opts);
    expect(d.gravarLote.mock.calls.map((c) => c[0].map((l: { ml_item_id: string }) => l.ml_item_id))).toEqual([['MLB3']]);
  });

  it('mensagem de rodada velha não faz nada', async () => {
    const d = depsLeitura({ rodadaEmCurso: vi.fn(async () => '2026-10-06T18:00:00+00:00') });
    expect((await sincronizarPromocao(d, msg, opts)).resultado).toBe('obsoleta');
    expect(d.listarItens).not.toHaveBeenCalled();
  });

  it('posse perdida no meio: para sem gravar, sem continuar e sem concluir', async () => {
    const d = depsLeitura();
    d.rodadaEmCurso
      .mockResolvedValueOnce('2026-10-06T12:00:00+00:00')   // entrada
      .mockResolvedValueOnce('2026-10-06T12:00:00+00:00')   // antes do 1º lote
      .mockResolvedValueOnce('2026-10-06T12:00:00+00:00')   // antes de gravar o 1º lote
      .mockResolvedValue('2026-10-06T12:40:00+00:00');      // rodada nova reservou
    const r = await sincronizarPromocao(d, msg, opts);
    expect(r).toEqual({ resultado: 'obsoleta', processados: 2 });
    expect(d.gravarLote).toHaveBeenCalledTimes(1);
    expect(d.continuar).not.toHaveBeenCalled();
    expect(d.concluir).not.toHaveBeenCalled();
  });

  it('posse perdida durante a projeção: não grava o lote', async () => {
    const d = depsLeitura();
    d.rodadaEmCurso
      .mockResolvedValueOnce('2026-10-06T12:00:00+00:00')   // entrada
      .mockResolvedValueOnce('2026-10-06T12:00:00+00:00')   // antes do 1º lote
      .mockResolvedValue('2026-10-06T12:40:00+00:00');      // perdeu enquanto projetava
    expect(await sincronizarPromocao(d, msg, opts)).toEqual({ resultado: 'obsoleta', processados: 0 });
    expect(d.gravarLote).not.toHaveBeenCalled();
  });

  it('conclusão sem posse vira obsoleta', async () => {
    const d = depsLeitura({ concluir: vi.fn(async () => false) });
    expect((await sincronizarPromocao(d, msg, opts)).resultado).toBe('obsoleta');
  });

  it('erro marca a promoção e libera a reserva', async () => {
    const d = depsLeitura({ listarItens: vi.fn(async () => { throw new Error('ML 500 em /x'); }) });
    expect((await sincronizarPromocao(d, msg, opts)).resultado).toBe('erro');
    expect(d.falhar).toHaveBeenCalledWith('ML 500 em /x');
  });

  it('alíquota desconfirmada no meio: falha LOUD', async () => {
    const d = depsLeitura({ lerAliquotas: vi.fn(async () => null) });
    expect((await sincronizarPromocao(d, msg, opts)).resultado).toBe('erro');
    expect(d.falhar).toHaveBeenCalledWith(MSG_ALIQUOTA);
  });
});

describe('Relâmpago: faixa e sugerido da visão por item', () => {
  const o = { preco_min: 5.8, preco_max: 26.1, preco_sugerido: 24.65 };

  it('comOfertaRelampago convidado: promo null, min = maior das visões, max/sugerido do item', () => {
    expect(comOfertaRelampago(item({ preco_promo: 28.13, preco_min: 8.7 }), o)).toMatchObject({
      preco_promo: null, preco_min: 8.7, preco_max: 26.1, preco_sugerido: 24.65,
    });
    expect(comOfertaRelampago(item({ preco_promo: 28.13, preco_min: null }), o).preco_min).toBe(5.8);
  });

  it('comOfertaRelampago: price do convite abaixo do máximo vira teto e limita o sugerido', () => {
    // LGH-MLB1000 08/11: PRICE_DISCOUNT 52,90 → convite 51,31; item traz max 55,76 e sugerido 52,66.
    const lgh = { preco_min: 12.39, preco_max: 55.76, preco_sugerido: 52.66 };
    expect(comOfertaRelampago(item({ preco_promo: 51.31, preco_min: 18.58 }), lgh)).toMatchObject({
      preco_promo: null, preco_min: 18.58, preco_max: 51.31, preco_sugerido: 51.31,
    });
  });

  it('comOfertaRelampago: teto do convite abaixo do mínimo → sem faixa (⚪), nunca faixa invertida', () => {
    expect(comOfertaRelampago(item({ preco_promo: 29.1, preco_min: 30 }), { preco_min: 20, preco_max: 90, preco_sugerido: 85 }))
      .toMatchObject({ preco_promo: null, preco_min: 30, preco_max: null, preco_sugerido: null });
  });

  it('comOfertaRelampago null degrada: sem faixa nem preço', () => {
    expect(comOfertaRelampago(item({ preco_promo: 28.13, preco_min: 8.7 }), null)).toMatchObject({
      preco_promo: null, preco_min: 8.7, preco_max: null, preco_sugerido: null,
    });
  });

  it('participando inalterado', () => {
    const p = item({ status: 'started', preco_promo: 24.65, preco_min: 8.7 });
    expect(comOfertaRelampago(p, o)).toEqual(p);
  });

  const msgL: MsgLeitura = { ...msg, tipo: 'LIGHTNING' };

  it('sincronizarPromocao LIGHTNING: usa a visão por item no convidado e não lê a do participando', async () => {
    const d = depsLeitura({
      listarItens: vi.fn(async () => [item({ ml_item_id: 'MLB1', preco_promo: 28.13, preco_min: 8.7 }),
        item({ ml_item_id: 'MLB2', status: 'started', preco_promo: 24.65 })]),
      ofertaRelampago: vi.fn(async () => o),
    });
    expect(await sincronizarPromocao(d, msgL, opts)).toEqual({ resultado: 'concluida', processados: 2 });
    expect(d.ofertaRelampago.mock.calls).toEqual([['MLB1']]);
    const [l1, l2] = d.gravarLote.mock.calls[0][0];
    expect(l1).toMatchObject({ preco_promo: null, preco_min: 8.7, preco_max: 26.1, preco_sugerido: 24.65, preco_avaliado: 24.65 });
    expect(l2).toMatchObject({ preco_promo: 24.65, preco_avaliado: 24.65 });
  });

  it('sincronizarPromocao LIGHTNING: ofertaRelampago lança → rodada conclui e linha sem faixa', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const d = depsLeitura({
      listarItens: vi.fn(async () => [item({ ml_item_id: 'MLB1', preco_promo: 28.13, preco_min: 8.7 })]),
      ofertaRelampago: vi.fn(async () => { throw new Error('ML 500'); }),
    });
    expect(await sincronizarPromocao(d, msgL, opts)).toEqual({ resultado: 'concluida', processados: 1 });
    expect(d.falhar).not.toHaveBeenCalled();
    expect(d.gravarLote.mock.calls[0][0][0]).toMatchObject({
      preco_promo: null, preco_max: null, preco_sugerido: null, preco_avaliado: null, pior_semaforo: 'indisponivel',
    });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('DEAL não chama ofertaRelampago', async () => {
    const d = depsLeitura();
    await sincronizarPromocao(d, msg, opts);
    expect(d.ofertaRelampago).not.toHaveBeenCalled();
    expect(d.gravarLote.mock.calls[0][0][0]).toMatchObject({ preco_promo: 50 });
  });
});

// ADR-0174, emenda 2026-11-08 (2): a Relâmpago aceita uma oferta por horário (LGH-MLB1000, MLB5322348511).
describe('umaOfertaPorAnuncio + comConviteRelampago', () => {
  const pend = item({ ml_item_id: 'MLB1', status: 'pending', preco_promo: 24.45, estoque_min: null });
  const conv = item({ ml_item_id: 'MLB1', status: 'candidate', preco_promo: 27.64, preco_min: 8.55, estoque_min: 5, estoque_max: 100 });

  it('Relâmpago: participando + convite → segue participando e leva o convite, em qualquer ordem', () => {
    for (const ordem of [[pend, conv], [conv, pend], [conv, pend, { ...pend, preco_promo: 23.73 }]]) {
      const [r] = umaOfertaPorAnuncio(ordem, true);
      expect(r.status).toBe('pending');
      expect(r.convite).toEqual(conv);
    }
  });

  it('dois horários participando sem convite → sem convite; outros tipos nunca levam convite', () => {
    expect(umaOfertaPorAnuncio([pend, { ...pend, preco_promo: 23.73 }], true)[0].convite).toBeUndefined();
    expect(umaOfertaPorAnuncio([conv, pend], false)[0]).not.toHaveProperty('convite');
  });

  it('comConviteRelampago: faixa/teto/sugerido/estoque do convite; preço da oferta participando intacto', () => {
    const [r] = umaOfertaPorAnuncio([pend, conv], true);
    const o = { preco_min: 5.7, preco_max: 25.65, preco_sugerido: 24.23 };
    const l = comConviteRelampago(r, o);
    expect(l).toMatchObject({ status: 'pending', preco_promo: 24.45, convite_aberto: true, preco_min: 8.55, preco_max: 25.65, preco_sugerido: 24.23, estoque_min: 5 });
    expect(l).not.toHaveProperty('convite');
    expect(comConviteRelampago(pend, o)).toBe(pend);
  });
});

const msgD = (o: Partial<MsgDescoberta> = {}): MsgDescoberta => ({
  etapa: 'descoberta', org_id: 'org', rodada: ctx.rodada, scroll_id: null, listadas: ['P-LISTADA'], achadas: [], falhas: 0, ...o,
});
type FakeDescoberta = DepsDescoberta & Record<keyof DepsDescoberta, ReturnType<typeof vi.fn>>;
function depsDescoberta(o: { paginas?: { ids: string[]; scrollId: string | null }[]; porAnuncio?: Record<string, unknown> } & Partial<DepsDescoberta> = {}): FakeDescoberta {
  const paginas = [...(o.paginas ?? [{ ids: [], scrollId: null }])];
  const { paginas: _p, porAnuncio, ...resto } = o;
  return {
    rodadaDaLista: vi.fn(async () => ctx.rodada.replace('Z', '+00:00')),
    listarAtivos: vi.fn(async () => paginas.shift() ?? { ids: [], scrollId: null }),
    promocoesDoAnuncio: vi.fn(async (id: string) => {
      const r = porAnuncio?.[id];
      if (r instanceof Error) throw r;
      return (r ?? []) as { id: string; tipo: string }[];
    }),
    lerPromocao: vi.fn(async (id: string, tipo: string) => ({ ...promo(id, tipo, 'started'), bruto: { id } })),
    gravarDescoberta: vi.fn(async () => {}),
    reservarLeitura: vi.fn(async () => true),
    enfileirarLeitura: vi.fn(async () => {}),
    continuar: vi.fn(async () => {}),
    encerrarDescobertasAusentes: vi.fn(async () => {}),
    ...resto,
  } as unknown as FakeDescoberta;
}

describe('descobrirPromocoes', () => {
  it('rodada diferente da lista → obsoleta, sem ler nem escrever', async () => {
    const d = depsDescoberta({ rodadaDaLista: vi.fn(async () => '2026-10-06T13:00:00.000Z') });
    expect(await descobrirPromocoes(d, msgD(), { concorrencia: 2 })).toEqual({ resultado: 'obsoleta' });
    expect(d.listarAtivos).not.toHaveBeenCalled();
    expect(d.gravarDescoberta).not.toHaveBeenCalled();
    expect(d.encerrarDescobertasAusentes).not.toHaveBeenCalled();
  });

  it('página com ids e scroll → continua carregando scroll_id, achadas (sem duplicar, sem as listadas) e falhas', async () => {
    const d = depsDescoberta({
      paginas: [{ ids: ['A', 'B', 'C'], scrollId: 's1' }],
      porAnuncio: {
        A: [{ id: 'P-LISTADA', tipo: 'SMART' }, { id: 'P-NOVA', tipo: 'SMART' }],
        B: [{ id: 'P-NOVA', tipo: 'SMART' }], C: new Error('ML 500'),
      },
    });
    expect(await descobrirPromocoes(d, msgD({ falhas: 1 }), { concorrencia: 2 })).toEqual({ resultado: 'continua' });
    expect(d.continuar).toHaveBeenCalledWith(msgD({ scroll_id: 's1', achadas: [{ id: 'P-NOVA', tipo: 'SMART' }], falhas: 2 }));
    expect(d.gravarDescoberta).not.toHaveBeenCalled();
  });

  it('SemAcessoPromocoes propaga', async () => {
    const d = depsDescoberta({ paginas: [{ ids: ['A'], scrollId: 's' }], porAnuncio: { A: new SemAcessoPromocoes('ML 403') } });
    await expect(descobrirPromocoes(d, msgD(), { concorrencia: 2 })).rejects.toBeInstanceOf(SemAcessoPromocoes);
  });

  it('fim: grava achada com marcador, reserva e enfileira a leitura; cupom/PRICE_DISCOUNT já saem em ml.ts', async () => {
    const d = depsDescoberta({ lerPromocao: vi.fn(async (id: string) => ({ ...promo(id, 'SMART', id === 'P-FIM' ? 'finished' : 'started') })) });
    const r = await descobrirPromocoes(d, msgD({ achadas: [{ id: 'P-NOVA', tipo: 'SMART' }, { id: 'P-FIM', tipo: 'SMART' }] }), { concorrencia: 2 });
    expect(r).toEqual({ resultado: 'concluida', achadas: 2, falhas: 0 });
    expect(d.gravarDescoberta).toHaveBeenCalledTimes(1);
    expect(d.gravarDescoberta).toHaveBeenCalledWith(expect.objectContaining({ id: 'P-NOVA' }));
    expect(d.reservarLeitura).toHaveBeenCalledWith('P-NOVA', ctx.rodada);
    expect(d.enfileirarLeitura).toHaveBeenCalledWith({ etapa: 'promocao', org_id: 'org', promocao_id: 'P-NOVA', tipo: 'SMART', rodada: ctx.rodada, cursor: null });
    expect(d.encerrarDescobertasAusentes).toHaveBeenCalledWith(['P-NOVA']);
  });

  it('não enfileira leitura quando a reserva falha, mas mantém a promoção como vista', async () => {
    const d = depsDescoberta({ reservarLeitura: vi.fn(async () => false) });
    await descobrirPromocoes(d, msgD({ achadas: [{ id: 'P-NOVA', tipo: 'SMART' }] }), { concorrencia: 2 });
    expect(d.enfileirarLeitura).not.toHaveBeenCalled();
    expect(d.encerrarDescobertasAusentes).toHaveBeenCalledWith(['P-NOVA']);
  });

  it('falha por anúncio na cadeia (falhas > 0) não encerra nada', async () => {
    const d = depsDescoberta({ paginas: [{ ids: ['A'], scrollId: null }], porAnuncio: { A: new Error('ML 500') } });
    const r = await descobrirPromocoes(d, msgD(), { concorrencia: 2 });
    expect(r).toEqual({ resultado: 'concluida', achadas: 0, falhas: 1 });
    expect(d.encerrarDescobertasAusentes).not.toHaveBeenCalled();
  });

  it('falha ao ler uma promoção conta como falha, não derruba as outras e impede o encerramento', async () => {
    const d = depsDescoberta({ lerPromocao: vi.fn(async (id: string) => { if (id === 'P-RUIM') throw new Error('ML 500'); return promo(id, 'SMART', 'started'); }) });
    const r = await descobrirPromocoes(d, msgD({ achadas: [{ id: 'P-RUIM', tipo: 'SMART' }, { id: 'P-BOA', tipo: 'SMART' }] }), { concorrencia: 2 });
    expect(r).toEqual({ resultado: 'concluida', achadas: 2, falhas: 1 });
    expect(d.gravarDescoberta).toHaveBeenCalledWith(expect.objectContaining({ id: 'P-BOA' }));
    expect(d.encerrarDescobertasAusentes).not.toHaveBeenCalled();
  });

  it('sem falhas e sem achadas: encerra todas as descobertas antigas (vistos vazio)', async () => {
    const d = depsDescoberta();
    await descobrirPromocoes(d, msgD(), { concorrencia: 2 });
    expect(d.encerrarDescobertasAusentes).toHaveBeenCalledWith([]);
  });
});
