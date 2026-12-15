import { describe, it, expect } from 'vitest';
import { ehFull, logisticaDaVenda, ofertaTemFull, MSG_FULL_OPERADOR } from '../full';

describe('ehFull', () => {
  it('só fulfillment é Full', () => {
    expect(ehFull('fulfillment')).toBe(true);
    expect(ehFull('xd_drop_off')).toBe(false);
    expect(ehFull(null)).toBe(false);
    expect(ehFull(undefined)).toBe(false);
  });
});

describe('logisticaDaVenda', () => {
  it('classifica o envio', () => {
    expect(logisticaDaVenda(null)).toBe('desconhecida');
    expect(logisticaDaVenda({ logistic: null })).toBe('desconhecida');
    expect(logisticaDaVenda({ logistic: '' })).toBe('desconhecida');
    expect(logisticaDaVenda({ logistic: 'fulfillment' })).toBe('fulfillment');
    expect(logisticaDaVenda({ logistic: 'self_service' })).toBe('propria');
  });
  it('formato inválido (não texto, só espaços) é desconhecida, nunca própria', () => {
    expect(logisticaDaVenda({ logistic: {} as unknown as string })).toBe('desconhecida');
    expect(logisticaDaVenda({ logistic: 1 as unknown as string })).toBe('desconhecida');
    expect(logisticaDaVenda({ logistic: '   ' })).toBe('desconhecida');
  });
});

describe('ofertaTemFull', () => {
  it('meli_facility ou logística fulfillment', () => {
    expect(ofertaTemFull([{ type: 'meli_facility' }], [])).toBe(true);
    expect(ofertaTemFull([{ type: 'selling_address' }], ['fulfillment'])).toBe(true);
    expect(ofertaTemFull([{ type: 'selling_address' }], ['xd_drop_off', null])).toBe(false);
  });
});

describe('MSG_FULL_OPERADOR', () => {
  it('texto fixo', () => {
    expect(MSG_FULL_OPERADOR).toBe('Este anúncio está no Mercado Envios Full: o estoque é do Mercado Livre e o PubliAI não altera variações, quantidade nem encerra o anúncio. Faça a mudança no painel do Mercado Livre.');
  });
});
