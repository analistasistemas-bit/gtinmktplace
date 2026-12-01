// Popover dos kits vinculado e com variação em Publicados: kits de uma base, com o estado de cada um.
import { describe, it, expect } from 'vitest';
import { kitsVinculadosDaBase, kitsVariacaoDaBase, PALAVRA_ESTADO_KIT } from '../publicados';
import type { KitVinculado } from '../queries';
import type { KitVariacaoResumo } from '../kit-variacao-edge';

const vin = (extra: Partial<KitVinculado>): KitVinculado => ({
  familiaId: 'f', codigoPai: 'K2', multiplicador: 2, status: 'publicado', mlPermalink: null,
  mlItemId: 'MLB1', criadoEm: '2026-11-01T00:00:00Z', kitBaseCodigoPai: 'BASE', ...extra,
});
const vari = (extra: Partial<KitVariacaoResumo>): KitVariacaoResumo => ({
  id: 'id', codigoPaiBase: 'BASE', codigoPaiKit: 'KV3', pecasPorKit: 3, soEmKit: false, reposicaoAuto: false,
  meta: 0, versao: 1, preco: 10, status: 'publicado', ...extra,
});

describe('kitsVinculadosDaBase', () => {
  it('um por tamanho (o mais recente), em ordem de tamanho, com o estado', () => {
    const r = kitsVinculadosDaBase([
      vin({ codigoPai: 'K4', multiplicador: 4, status: 'erro', mlItemId: null }),
      vin({ codigoPai: 'K2-velho', criadoEm: '2026-10-01T00:00:00Z' }),
      vin({ codigoPai: 'K2' }),
      vin({ codigoPai: 'OUTRA', kitBaseCodigoPai: 'X' }),
      vin({ codigoPai: 'K3', multiplicador: 3, status: 'pronto', mlItemId: null }),
    ], 'BASE');
    expect(r.map((x) => [x.kit.codigoPai, x.estado])).toEqual([['K2', 'normal'], ['K3', 'aguardando'], ['K4', 'falha']]);
  });
});

describe('kitsVariacaoDaBase', () => {
  it('sem encerrados, por nº de peças, com o estado', () => {
    const r = kitsVariacaoDaBase([
      vari({ codigoPaiKit: 'KV4', pecasPorKit: 4, status: 'publicando' }),
      vari({ codigoPaiKit: 'KV3' }),
      vari({ codigoPaiKit: 'FIM', status: 'encerrado' }),
      vari({ codigoPaiKit: 'OUTRA', codigoPaiBase: 'X' }),
      vari({ codigoPaiKit: 'KV6', pecasPorKit: 6, status: 'erro' }),
    ], 'BASE');
    expect(r.map((x) => [x.kit.codigoPaiKit, x.estado])).toEqual([['KV3', 'normal'], ['KV4', 'montando'], ['KV6', 'falha']]);
    expect(PALAVRA_ESTADO_KIT.montando).toBe('processando');
  });
});
