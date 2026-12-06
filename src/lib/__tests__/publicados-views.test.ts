import { describe, it, expect } from 'vitest';
import { chaveConfig, CONFIG_PADRAO, configDoEstado, nomeDeCopia, normalizarConfig } from '../publicados-views';
import { estadoParaParams, paramsParaEstado } from '../publicados-url';
import { EXIBICAO_PADRAO } from '../publicados-colunas';

const estado = (q: string) => paramsParaEstado(new URLSearchParams(q));

describe('views salvas (ADR-0218 F3)', () => {
  it('config não guarda busca, página nem view', () => {
    const c = configDoEstado(estado('q=fita&pg=3&view=abc&status=ativo&ts=20'), EXIBICAO_PADRAO);
    expect(c.q).toBe('status=ativo&ts=20');
  });

  it('estado da tela mantém a view aberta na URL', () => {
    const e = estado('view=abc&status=ativo');
    expect(e.view).toBe('abc');
    expect(estadoParaParams(e).get('view')).toBe('abc');
  });

  it('padrão: sem view na URL não cria a chave', () => {
    expect('view' in estado('')).toBe(false);
  });

  it('"modificada" ignora ordem dos valores, busca e página', () => {
    const salva = configDoEstado(estado('status=ativo&status=pausado'), EXIBICAO_PADRAO);
    const atual = configDoEstado(estado('status=pausado&status=ativo&q=x&pg=2'), EXIBICAO_PADRAO);
    expect(chaveConfig(atual, true)).toBe(chaveConfig(salva, true));
  });

  it('"modificada" detecta filtro e exibição diferentes', () => {
    const salva = configDoEstado(estado('status=ativo'), EXIBICAO_PADRAO);
    expect(chaveConfig(configDoEstado(estado('status=pausado'), EXIBICAO_PADRAO), true)).not.toBe(chaveConfig(salva, true));
    expect(chaveConfig(configDoEstado(estado('status=ativo'), { ...EXIBICAO_PADRAO, ocultas: [] }), true))
      .not.toBe(chaveConfig(salva, true));
  });

  it('kit com variação em org sem o módulo não deixa a view "modificada"', () => {
    const salva = configDoEstado(estado('comkit=variacao'), EXIBICAO_PADRAO);
    expect(chaveConfig(salva, false)).toBe(chaveConfig(CONFIG_PADRAO, false));
  });

  it('leitura tolerante descarta lixo', () => {
    expect(normalizarConfig({ q: 'status=xyz&fornecedor=A', exibicao: 'lixo' })).toEqual({
      v: 1, q: 'fornecedor=A', exibicao: EXIBICAO_PADRAO,
    });
    expect(normalizarConfig(null)).toEqual(CONFIG_PADRAO);
  });

  it('nome de cópia não colide', () => {
    expect(nomeDeCopia('Encalhados', ['Encalhados'])).toBe('Encalhados (cópia)');
    expect(nomeDeCopia('Encalhados', ['Encalhados', 'encalhados (cópia)'])).toBe('Encalhados (cópia 2)');
  });
});
