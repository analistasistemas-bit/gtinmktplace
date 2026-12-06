import { describe, it, expect } from 'vitest';
import { colunasVisiveis, ehExibicaoPadrao, EXIBICAO_PADRAO, normalizarExibicao } from '../publicados-colunas';

describe('exibição de colunas (ADR-0218 F2)', () => {
  it('padrão = tela original, opcionais ocultas', () => {
    expect(colunasVisiveis(EXIBICAO_PADRAO, () => true)).toEqual([
      'precoPublicacao', 'estoque', 'precoAtual', 'unidadesVendidas', 'valorVendido', 'status', 'fiscal', 'publicadoEm',
    ]);
  });
  it('coluna indisponível some (Fiscal sem módulo)', () => {
    expect(colunasVisiveis(EXIBICAO_PADRAO, (id) => id !== 'fiscal')).not.toContain('fiscal');
  });
  it('respeita ordem e ocultas do usuário', () => {
    const e = { ordem: ['status', 'codigo', ...EXIBICAO_PADRAO.ordem.filter((c) => c !== 'status' && c !== 'codigo')], ocultas: ['estoque'] } as const;
    const n = normalizarExibicao(e);
    expect(colunasVisiveis(n, () => true).slice(0, 3)).toEqual(['status', 'codigo', 'precoPublicacao']);
    expect(colunasVisiveis(n, () => true)).not.toContain('estoque');
  });
  it('leitura tolerante: id desconhecido sai, coluna faltando entra oculta no fim', () => {
    const n = normalizarExibicao({ ordem: ['status', 'xyz', 'status'], ocultas: [] });
    expect(n.ordem[0]).toBe('status');
    expect(n.ordem).not.toContain('xyz');
    expect(n.ordem).toHaveLength(EXIBICAO_PADRAO.ordem.length);
    expect(colunasVisiveis(n, () => true)).toEqual(['status']);
  });
  it('lixo vira padrão', () => {
    expect(normalizarExibicao('lixo')).toEqual(EXIBICAO_PADRAO);
    expect(ehExibicaoPadrao(normalizarExibicao(null))).toBe(true);
  });
  it('detecta mudança em relação ao padrão', () => {
    expect(ehExibicaoPadrao({ ...EXIBICAO_PADRAO, ocultas: [] })).toBe(false);
  });
});
