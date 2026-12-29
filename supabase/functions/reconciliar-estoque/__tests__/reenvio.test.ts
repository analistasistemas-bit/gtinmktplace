import { describe, expect, it, vi } from 'vitest';
import { alvosDoReenvio, lerProdutosComCaso, produtosComCaso } from '../reenvio';

const mov = (org_id: string, codigo_pai: string) => ({ org_id, codigo_pai });
const agora = new Date('2026-12-29T12:30:00Z');
const caso = (ultima_rodada: string, avisada_em: string | null = null) =>
  ({ org_id: 'o1', codigo_pai: 'P1', ultima_rodada, avisada_em });
const entra = (ultima: string, avisada: string | null = null) =>
  produtosComCaso([caso(ultima, avisada)], agora).has('o1|P1');

describe('alvosDoReenvio (ADR-0234)', () => {
  it('produto com caso aberto sai; sem caso fica; repetido vira um só', () => {
    const movs = [mov('o1', 'P1'), mov('o1', 'P2'), mov('o1', 'P2')];
    expect(alvosDoReenvio(movs, new Set(), new Set(['o1|P1']))).toEqual(['o1|P2']);
  });
  it('pendente continua fora', () => {
    expect(alvosDoReenvio([mov('o1', 'P1'), mov('o1', 'P2')], new Set(['o1|P1']), new Set())).toEqual(['o1|P2']);
  });
  it('mesmo codigo_pai em outra organização não é afetado', () => {
    expect(alvosDoReenvio([mov('o1', 'P1'), mov('o2', 'P1')], new Set(), new Set(['o1|P1']))).toEqual(['o2|P1']);
  });
});

describe('produtosComCaso (ADR-0234)', () => {
  it('caso avisado entra enquanto a última leitura tem até 48 h; leitura parada solta o reenvio', () => {
    const avisada = '2026-12-01T00:00:00+00:00';
    expect(entra('2026-12-27T12:30:00.000+00:00', avisada)).toBe(true); // exatamente 48 h
    expect(entra('2026-12-27T12:29:59.999+00:00', avisada)).toBe(false);
  });
  it('não avisado entra enquanto a última leitura está na janela de 13 h', () => {
    expect(entra('2026-12-29T06:00:00+00:00')).toBe(true);
    expect(entra('2026-12-28T23:30:00.000+00:00')).toBe(true); // exatamente 13 h
  });
  it('não avisado e parado não entra', () => {
    expect(entra('2026-12-28T23:29:59.999+00:00')).toBe(false);
  });
  it('compara por instante, não por texto', () => {
    expect(entra('2026-12-28T21:00:00-03:00')).toBe(true); // 00:00Z do dia 29
    expect(entra('2026-12-29T01:00:00+03:00')).toBe(false); // 22:00Z do dia 28
  });
});

describe('lerProdutosComCaso (ADR-0234)', () => {
  it('devolve os produtos travados', async () => {
    await expect(lerProdutosComCaso(async () => [caso('2026-12-29T06:00:00Z')], agora)).resolves.toEqual(new Set(['o1|P1']));
  });
  it('leitura que falha devolve null (não reenvia nada) e registra o erro', async () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(lerProdutosComCaso(() => Promise.reject(new Error('x')), agora)).resolves.toBeNull();
    expect(erro).toHaveBeenCalled();
    erro.mockRestore();
  });
});
