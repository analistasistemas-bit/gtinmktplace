import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { gerarRelatorioXlsx } from '../relatorio-xlsx';
import { montarRelatorioPdf } from '../relatorio-pdf';
import { lerPacoteVazio } from '../ler';
import { montarSecaoDevolucoes, type DevolucaoLida } from '../devolucoes';
import { CHAVE } from './fixtures';

type Linha = Array<string | number>;
const CAB = { org: 'EMPRESA TESTE LTDA', cnpj: '11444777000161', contaMl: '123', geradoEm: new Date('2026-12-09T12:00:00-03:00') };
const AG = new Date('2026-12-09T12:00:00-03:00');
const dev = (o: Partial<DevolucaoLida>): DevolucaoLida => ({
  claim_id: 1, order_id: 2000001, type: 'returns', reason_texto: 'Não serviu', valor_em_jogo: 60.45,
  return_id: 9001, return_status: 'delivered', return_status_money: 'refunded', return_shipment_id: 777,
  aberto_em: '2026-11-05T10:00:00Z', fechado_em: '2026-11-17T10:00:00Z',
  recebida_em: '2026-11-23T18:57:00Z', recebida_detectada_em: '2026-11-23T20:00:00Z', retorno_destino: 'vendedor', retorno_checado_em: null,
  nota_original: { chave: CHAVE(106), numero: '106', serie: '1', emissao: '2026-11-02T10:00:00Z', cancelada: false,
    destinatario: { nome: 'Fulana', documento: '01234567890', uf: 'PE' },
    itens: [{ sku: 'BER-M', descricao: 'Bermuda M', ncm: '62034200', cfop: '6108', csosn: '102', quantidade: 2, valorC: 12090, descontoC: 0 }] },
  nota_checada_em: '2026-11-23T20:00:00Z', cobertura: null, beneficiado: '["complainant"]', qtd: 1, ...o,
});
const comSecao = (linhas: DevolucaoLida[]) => {
  const l = lerPacoteVazio('2026-11', AG);
  l.devolucoes = montarSecaoDevolucoes('2026-11', linhas, new Map([[CHAVE(106), CHAVE(900)]]), AG);
  return l;
};
const rows = (b: Uint8Array) => {
  const wb = XLSX.read(b, { type: 'array' });
  return { wb, r: XLSX.utils.sheet_to_json<Linha>(wb.Sheets['Devoluções'], { header: 1, raw: true }) };
};

describe('seção Devoluções nos relatórios', () => {
  it('xlsx: aba Devoluções, uma linha por item, chave/CPF/NCM/CFOP como texto, já tem devolução', () => {
    const { wb, r } = rows(gerarRelatorioXlsx(comSecao([dev({})]), CAB));
    expect(wb.SheetNames).toEqual(['Vendas', 'Devoluções', 'Conferência']);
    const iCab = r.findIndex((x) => x[0] === 'Bloco');
    expect(r[iCab]).toContain('Chave da nota original');
    const lin = r[iCab + 1];
    const col = (nome: string) => lin[r[iCab].indexOf(nome)];
    expect(col('Bloco')).toBe('Voltou ao vendedor no mês');
    expect(col('Chave da nota original')).toBe(CHAVE(106));
    expect(col('CPF/CNPJ')).toBe('01234567890');   // zero à esquerda preservado
    expect(col('CFOP original')).toBe('6108');
    expect(col('Qtd devolvida')).toBe(1);
    expect(col('Valor do item')).toBe(120.9);
    expect(r[iCab]).not.toContain('Valor reembolsado');   // valor_em_jogo nunca é preenchido pelo ML (0/239)
    expect(col('Já tem nota de devolução')).toBe(CHAVE(900));
    const cel = wb.Sheets['Devoluções'][XLSX.utils.encode_cell({ r: iCab + 1, c: r[iCab].indexOf('Chave da nota original') })];
    expect(cel.t).toBe('s');
  });
  it('xlsx sem devoluções: a aba existe e diz que não houve', () => {
    const { r } = rows(gerarRelatorioXlsx(comSecao([]), CAB));
    expect(r.flat().join(' ')).toContain('Nenhuma devolução no mês');
  });
  it('xlsx com seção indisponível: aba com o motivo', () => {
    const l = lerPacoteVazio('2026-11', AG);
    l.devolucoes = { mes: '2026-11', geradoEm: AG.toISOString(), linhas: [], avisos: [], indisponivel: 'Devoluções indisponíveis: timeout' };
    expect(rows(gerarRelatorioXlsx(l, CAB)).r.flat().join(' ')).toContain('Devoluções indisponíveis: timeout');
  });
  it('PDF: página Devoluções com o título do bloco e os avisos', () => {
    const texto = montarRelatorioPdf(comSecao([dev({}), dev({ claim_id: 2, order_id: 2000002, retorno_destino: 'outro' })]), CAB).output();
    expect(texto).toContain('Devolu');
    expect(texto).toContain('Voltou ao vendedor no m');
    expect(texto).toContain('Voltou para outro destino');
    expect(texto).toContain('2000002');
  });
});
