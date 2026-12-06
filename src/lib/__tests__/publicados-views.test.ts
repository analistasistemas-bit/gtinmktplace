import { describe, it, expect } from 'vitest';
import {
  chaveConfig, CONFIG_PADRAO, configDoEstado, nomeDeCopia, normalizarConfig, paramsComView, semEstadoDeView,
} from '../publicados-views';
import { erroView } from '@/hooks/usePublicadosViews';
import { estadoParaParams, paramsParaEstado } from '../publicados-url';
import { EXIBICAO_PADRAO } from '../publicados-colunas';

const estado = (q: string) => paramsParaEstado(new URLSearchParams(q));
const tudo = () => true;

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
    expect(chaveConfig(atual, true, tudo)).toBe(chaveConfig(salva, true, tudo));
  });

  it('"modificada" detecta filtro e exibição diferentes', () => {
    const salva = configDoEstado(estado('status=ativo'), EXIBICAO_PADRAO);
    expect(chaveConfig(configDoEstado(estado('status=pausado'), EXIBICAO_PADRAO), true, tudo)).not.toBe(chaveConfig(salva, true, tudo));
    expect(chaveConfig(configDoEstado(estado('status=ativo'), { ...EXIBICAO_PADRAO, ocultas: [] }), true, tudo))
      .not.toBe(chaveConfig(salva, true, tudo));
  });

  it('kit com variação em org sem o módulo não deixa a view "modificada"', () => {
    const salva = configDoEstado(estado('comkit=variacao'), EXIBICAO_PADRAO);
    expect(chaveConfig(salva, false, tudo)).toBe(chaveConfig(CONFIG_PADRAO, false, tudo));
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

  it('nome de cópia com 60 caracteres não entra em loop e respeita o limite', () => {
    const longo = 'x'.repeat(60);
    const c1 = nomeDeCopia(longo, [longo]);
    expect(c1.length).toBeLessThanOrEqual(60);
    const c2 = nomeDeCopia(longo, [longo, c1]);
    expect(c2).not.toBe(c1);
    expect(c2.length).toBeLessThanOrEqual(60);
  });

  it('coluna indisponível na org (Fiscal sem módulo) não deixa a view "modificada"', () => {
    const semFiscal = (id: string) => id !== 'fiscal';
    const comFiscalOculta = { ...EXIBICAO_PADRAO, ocultas: [...EXIBICAO_PADRAO.ocultas, 'fiscal' as const] };
    expect(chaveConfig(configDoEstado(estado(''), comFiscalOculta), true, semFiscal))
      .toBe(chaveConfig(CONFIG_PADRAO, true, semFiscal));
  });

  it('aplicar view troca só o estado: busca, aba e deep link ficam', () => {
    const atual = new URLSearchParams('q=fita&aba=ml&kit=K1&status=ativo&pg=3&view=velha');
    const out = paramsComView(atual, { v: 1, q: 'tipo=catalogo', exibicao: EXIBICAO_PADRAO }, 'nova');
    expect(out.get('q')).toBe('fita');
    expect(out.get('aba')).toBe('ml');
    expect(out.get('kit')).toBe('K1');
    expect(out.get('status')).toBeNull();
    expect(out.get('pg')).toBeNull();
    expect(out.get('tipo')).toBe('catalogo');
    expect(out.get('view')).toBe('nova');
    expect(paramsComView(atual, CONFIG_PADRAO, null).get('view')).toBeNull();
  });

  it('favorita: busca, aba e deep link não contam como estado', () => {
    expect(semEstadoDeView(new URLSearchParams('q=x&aba=ml&kit=K1'))).toBe(true);
    expect(semEstadoDeView(new URLSearchParams('status=ativo'))).toBe(false);
  });

  it('erros do banco viram pt-BR pelo índice que gerou o conflito', () => {
    expect(erroView({ code: '23505', message: 'duplicate key value violates unique constraint "publicados_views_nome_uidx"' }).message)
      .toBe('Já existe uma view com esse nome.');
    expect(erroView({ code: '23505', message: 'publicados_views_favorita_uidx' }).message).toMatch(/favorita/);
    expect(erroView({ code: 'XX000', message: 'boom' }).message).not.toMatch(/boom/);
  });

  it('mover coluna oculta deixa a view "modificada"', () => {
    const ordem = [...EXIBICAO_PADRAO.ordem];
    const i = ordem.indexOf(EXIBICAO_PADRAO.ocultas[0]);
    [ordem[i], ordem[i - 1]] = [ordem[i - 1], ordem[i]];
    expect(chaveConfig(configDoEstado(estado(''), { ...EXIBICAO_PADRAO, ordem }), true, tudo))
      .not.toBe(chaveConfig(CONFIG_PADRAO, true, tudo));
  });

  it('cópia corta por ponto de código (emoji inteiro, até 60)', () => {
    const nome = 'a'.repeat(51) + '😀'.repeat(9);
    const c = nomeDeCopia(nome, [nome]);
    expect(Array.from(c).length).toBeLessThanOrEqual(60);
    expect(c).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });
});
