import { describe, expect, it } from 'vitest';
import { decidirErroCriarAnuncio, decidirRetryPorErro, decidirRetryTransitorio, mensagemErroFotoRecuperavel } from '../retry.ts';
import type { ErroCanal } from '../../canais/contrato.ts';

function erro(over: Partial<ErroCanal>): ErroCanal {
  return {
    codigo: 'DESCONHECIDO',
    mensagemOperador: 'erro',
    retentavel: false,
    ...over,
  };
}

describe('decidirErroCriarAnuncio', () => {
  it('erro definitivo não retenta', () => {
    expect(decidirErroCriarAnuncio(erro({ retentavel: false, status: 400 }), 0)).toBe('definitivo');
  });

  it('5xx retentável usa retries do QStash enquanto houver tentativa', () => {
    expect(decidirErroCriarAnuncio(erro({ retentavel: true, status: 503 }), 0)).toBe('retentar');
    expect(decidirErroCriarAnuncio(erro({ retentavel: true, status: 503 }), 10)).toBe('definitivo');
  });

  it('erro retentável de foto retenta até cobrir a propagação da picture (~5 min), depois desiste', () => {
    // Rede de segurança quando a foto ainda não propagou no publish (o pré-upload cobre o caso comum);
    // 10 tentativas × 30s = ~5 min, o pior caso medido (lote #31).
    expect(decidirErroCriarAnuncio(erro({ codigo: 'FOTO', retentavel: true, status: 400 }), 0)).toBe('retentar');
    expect(decidirErroCriarAnuncio(erro({ codigo: 'FOTO', retentavel: true, status: 400 }), 5)).toBe('retentar');
    expect(decidirErroCriarAnuncio(erro({ codigo: 'FOTO', retentavel: true, status: 400 }), 10)).toBe('definitivo');
  });
});

describe('decidirRetryPorErro', () => {
  it('429 (rate limit) retenta', () => {
    expect(decidirRetryPorErro(Object.assign(new Error('rate'), { status: 429 }))).toBe(true);
  });
  it('5xx retenta', () => {
    expect(decidirRetryPorErro(Object.assign(new Error('x'), { status: 503 }))).toBe(true);
  });
  it('4xx definitivo nao retenta', () => {
    expect(decidirRetryPorErro(Object.assign(new Error('x'), { status: 400 }))).toBe(false);
  });
  it('status desconhecido retenta (default conservador)', () => {
    expect(decidirRetryPorErro(new Error('Persist final: timeout'))).toBe(true);
  });
  it('retentavel sobrepoe status 4xx', () => {
    expect(decidirRetryPorErro(Object.assign(new Error('x'), { status: 400, retentavel: true }))).toBe(true);
  });
  it('mensagem com "429" no texto (sem status) retenta — texto nao decide', () => {
    expect(decidirRetryPorErro(new Error('429 Too Many Requests'))).toBe(true);
  });
});

describe('decidirRetryTransitorio (UPDATE/split — erro por exceção)', () => {
  it('foto retentável (item.pictures.unavailable) retenta até cobrir a propagação, depois desiste', () => {
    const foto = Object.assign(new Error('unavailable'), { status: 400, retentavel: true });
    expect(decidirRetryTransitorio(foto, 0)).toBe('retentar');
    expect(decidirRetryTransitorio(foto, 5)).toBe('retentar');
    expect(decidirRetryTransitorio(foto, 10)).toBe('definitivo');
  });
  it('5xx retenta; 4xx não-retentável é definitivo já na primeira', () => {
    expect(decidirRetryTransitorio(Object.assign(new Error('x'), { status: 503 }), 0)).toBe('retentar');
    expect(decidirRetryTransitorio(Object.assign(new Error('x'), { status: 400 }), 0)).toBe('definitivo');
  });
});

describe('mensagemErroFotoRecuperavel', () => {
  it('orienta nova tentativa com reenvio de fotos', () => {
    expect(mensagemErroFotoRecuperavel('Problema nas fotos')).toMatch(/tente publicar novamente/i);
    expect(mensagemErroFotoRecuperavel('Problema nas fotos')).toMatch(/reenviadas/i);
  });
});

// Rodada 4 (17/12): 408 ANTES de qualquer escrita é transitório como 5xx (depois do PUT os workers nunca chegam aqui).
describe('408 é transitório', () => {
  it('decidirRetryPorErro(408) retenta', () => {
    expect(decidirRetryPorErro({ status: 408 })).toBe(true);
  });
  it('GET 408 antes do PUT → retentar enquanto houver tentativa', () => {
    expect(decidirRetryTransitorio({ status: 408 }, 0)).toBe('retentar');
  });
});
