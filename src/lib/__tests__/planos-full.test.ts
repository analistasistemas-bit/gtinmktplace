import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { etapaDe, itensEmFalta, linhasRelatorio, type ItemPlano, type PlanoFull } from '../planos-full';
import { gerarPlanoXlsx } from '../planos-full-xlsx';

const item = (codigo: string, extra: Partial<ItemPlano> = {}): ItemPlano => ({
  codigo, codigo_pai: 'A', produto: 'Blusa', cor: 'Preto', tamanho: 'M', item_externo_id: 'MLB5530186963', quantidade: 2, separado_em: null, conferido_em: null, ...extra,
});
const plano = (extra: Partial<PlanoFull> = {}): PlanoFull => ({
  id: 'p', numero: 7, status: 'reservado', versao: 1, remessa_ml: null, criado_em: '', reservado_em: '', itens: [item('00000226')], ...extra,
});

describe('plano de envio ao Full', () => {
  it('etapa segue o que falta fazer', () => {
    const s = item('1', { separado_em: 'x' }); const c = item('1', { separado_em: 'x', conferido_em: 'x' });
    expect([
      etapaDe(plano({ status: 'rascunho' })), etapaDe(plano()), etapaDe(plano({ itens: [s, item('2')] })), etapaDe(plano({ itens: [s] })),
      etapaDe(plano({ itens: [s], remessa_ml: '9' })), etapaDe(plano({ itens: [c], remessa_ml: '9' })), etapaDe(plano({ status: 'despachado', itens: [c], remessa_ml: '9' })),
    ]).toEqual(['rascunho', 'separar', 'separar', 'criar', 'conferir', 'conferido', 'despachado']);
  });
  it('falta: pede mais do que há em casa; SKU sumido conta zero', () => {
    const p = plano({ itens: [item('1'), item('2'), item('3')] });
    expect(itensEmFalta(p, new Map([['1', 2], ['2', 1]])).map((i) => i.codigo)).toEqual(['2', '3']);
  });
  it('relatório: tamanhos em ordem numérica, total no fim, zeros à esquerda e número do anúncio como texto no Excel', () => {
    const p = plano({ remessa_ml: '123', itens: [item('00000227', { tamanho: '10' }), item('00000226', { tamanho: '4', quantidade: 3, separado_em: 'x' })] });
    expect(linhasRelatorio(p).slice(1)).toEqual([
      ['7', '123', 'Blusa', '00000226', 'Preto', '4', '5530186963', 3, 'Sim', ''],
      ['7', '123', 'Blusa', '00000227', 'Preto', '10', '5530186963', 2, '', ''],
      ['', '', 'Total de peças', '', '', '', '', 5, '', ''],
    ]);
    const ws = XLSX.read(gerarPlanoXlsx(p), { type: 'array' }).Sheets['Plano 7'];
    expect([ws.D2.t, ws.D2.v, ws.G2.t, ws.G2.v, ws.H2.t]).toEqual(['s', '00000226', 's', '5530186963', 'n']);
  });
});
