// ADR-0233: preferências, linhas e texto copiado da aba "Envio ao Full".
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FamiliaVisao } from '@/hooks/useReposicao';
import { montarBuscaMl, gravarGiro, gravarLimite, lerGiro, lerInteiro, lerLimite, montarProdutosEnvio, quantidadeDe, textoListaEnvio, totalDe } from '../envio-full';

type P = { codigo: string; v?: number; casa?: number; cor?: string; tamanho?: string; naoRepor?: boolean };
const fam = (codigoPai: string, skus: P[], extra: Partial<FamiliaVisao> = {}) => ({
  codigoPai, nome: `Produto ${codigoPai}`, fornecedor: { id: 'f', nome: 'Forn' }, naoReporFamiliaId: null, coresMarcadas: [],
  skus: skus.map((s) => ({
    tela: { codigo: s.codigo, codigoPai, cor: s.cor ?? null, tamanho: s.tamanho ?? null, naoReporId: s.naoRepor ? 'n' : null },
    sug: { v: s.v ?? 0, estoqueHoje: s.casa ?? 0, aCaminho: 0, unidades: 0, poucoHistorico: false },
  })), ...extra,
}) as unknown as FamiliaVisao;

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('preferências', () => {
  it('só aceita inteiro de 1 ao máximo', () => {
    expect(['1', '120', '121', '0', '-5', '60,5', '1e2', '', 'x', null].map((t) => lerInteiro(t, 120))).toEqual([1, 120, null, null, null, null, null, null, null, null]);
  });
  it('padrão 60 e sem limite; guarda por loja; valor corrompido volta ao padrão', () => {
    expect([lerGiro('a'), lerLimite('a')]).toEqual([60, null]);
    gravarGiro('a', 90); gravarLimite('a', 1000);
    expect([lerGiro('a'), lerLimite('a'), lerGiro('b'), lerLimite('b')]).toEqual([90, 1000, 60, null]);
    gravarLimite('a', null);
    localStorage.setItem('publiai:envio-full:giro:a', '999');
    expect([lerGiro('a'), lerLimite('a')]).toEqual([60, null]);
  });
  it('navegador sem storage não quebra', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloqueado'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('bloqueado'); });
    expect(() => gravarGiro('a', 30)).not.toThrow();
    expect([lerGiro('a'), lerLimite('a')]).toEqual([60, null]);
  });
});

describe('produtos e lista', () => {
  it('ordena pelo giro; fora de linha, não publicado e vazio somem; Full e kit ficam sem sugestão', () => {
    const r = montarProdutosEnvio([
      fam('LENTO', [{ codigo: 'L', v: 0.1, casa: 9 }]), fam('RAPIDO', [{ codigo: 'R', v: 2, casa: 9 }]),
      fam('FULL', [{ codigo: 'F', v: 1, casa: 9 }]), fam('KIT', [{ codigo: 'K', casa: 9 }]), fam('NAOPUB', [{ codigo: 'N', v: 5, casa: 9 }]),
      fam('VAZIO', [{ codigo: 'V' }]), fam('FORA', [{ codigo: 'X', casa: 9 }], { naoReporFamiliaId: 'n' }),
    ], { LENTO: 'fora', RAPIDO: 'fora', FULL: 'full', KIT: 'kit', VAZIO: 'fora', FORA: 'fora' }, 60);
    expect(r.map((p) => [p.familia.codigoPai, p.envio?.enviar ?? null])).toEqual([['RAPIDO', 9], ['FULL', null], ['LENTO', 9], ['KIT', null]]);
  });
  it('ajuste preso à casa; a lista só leva quantidade > 0 e limpa tabulação do nome', () => {
    const [p] = montarProdutosEnvio([fam('A', [
      { codigo: '001', v: 1, casa: 100, cor: 'Azul\tclaro', tamanho: 'P' }, { codigo: '002', v: 1, casa: 100, cor: 'Azul', tamanho: 'M' },
    ])], { A: 'fora' }, 30);
    const ajustes = { '001': 500, '002': 0 };
    expect([quantidadeDe(p, '001', ajustes), totalDe(p, ajustes), totalDe(p, {})]).toEqual([100, 100, 60]);
    expect(textoListaEnvio([p], ajustes, { A: { titulo: null, numeroPor: { '001': '987' } } })).toBe('SKU\tProduto\tCor\tTamanho\tNº do anúncio\tQuantidade\n001\tProduto A\tAzul claro\tP\t987\t100');
  });
});

describe('montarBuscaMl', () => {
  it('número sem MLB por SKU; ignora retirado e item sem anúncio; junta partições com o primeiro título', () => {
    expect(montarBuscaMl([
      { codigo_pai: 'A', titulo: 'Blusa', anuncios_externos_itens: [
        { sku: '1', item_externo_id: 'MLB10', retirado: false }, { sku: '2', item_externo_id: 'MLB20', retirado: true }, { sku: '3', item_externo_id: null, retirado: false }] },
      { codigo_pai: 'A', titulo: 'Blusa 2', anuncios_externos_itens: [{ sku: '4', item_externo_id: 'MLB40', retirado: false }] },
      { codigo_pai: 'B', titulo: ' ', anuncios_externos_itens: [] },
    ])).toEqual({ A: { titulo: 'Blusa', numeroPor: { 1: '10', 4: '40' } }, B: { titulo: null, numeroPor: {} } });
  });
});
