import { describe, it, expect } from 'vitest';
import { montarSecaoDevolucoes, type DevolucaoLida, type NotaOriginal } from '../devolucoes';
import { CHAVE } from './fixtures';

const AGORA = new Date('2026-12-09T12:00:00Z');
const nota = (o: Partial<NotaOriginal> = {}): NotaOriginal => ({
  chave: CHAVE(106), numero: '106', serie: '1', emissao: '2026-11-02T10:00:00Z', cancelada: false,
  destinatario: { nome: 'Fulana', documento: '12345678909', uf: 'PE' },
  itens: [{ sku: 'BER-M', descricao: 'Bermuda M', ncm: '62034200', cfop: '6108', csosn: '102', quantidade: 2, valorC: 12090, descontoC: 0 }],
  ...o,
});
const dev = (o: Partial<DevolucaoLida> = {}): DevolucaoLida => ({
  claim_id: 1, order_id: 2000001, type: 'returns', reason_texto: 'Não serviu', valor_em_jogo: 60.45,
  return_id: 9001, return_status: 'delivered', return_status_money: 'refunded', return_shipment_id: 777,
  aberto_em: '2026-11-05T10:00:00Z', fechado_em: '2026-11-17T10:00:00Z',
  recebida_em: '2026-11-23T18:57:00Z', recebida_detectada_em: '2026-11-23T20:00:00Z', retorno_destino: 'vendedor', retorno_checado_em: null,
  nota_original: nota(), nota_checada_em: '2026-11-23T20:00:00Z', cobertura: null, beneficiado: '["complainant"]', qtd: 1,
  ...o,
});
const secao = (linhas: DevolucaoLida[], refs = new Map<string, string>()) => montarSecaoDevolucoes('2026-11', linhas, refs, AGORA);

describe('montarSecaoDevolucoes — blocos', () => {
  it('voltou ao vendedor no mês (data em America/Sao_Paulo: 30/11 23:30 BRT é novembro)', () => {
    const s = secao([dev({ recebida_em: '2026-12-01T02:30:00Z' })]);
    expect(s.linhas).toHaveLength(1);
    expect(s.linhas[0]).toMatchObject({ bloco: 'voltou_no_mes', pedidos: ['2000001'], claims: ['1'], chegadaEm: '2026-12-01T02:30:00Z', reembolsoC: 6045 });
    expect(s.linhas[0].itens[0]).toMatchObject({ sku: 'BER-M', cfop: '6108', quantidadeDevolvida: 1 });
    expect(s.linhas[0].conferir).toEqual([]);
  });
  it('chegada em 01/12 00:30 BRT não entra em novembro', () => {
    expect(secao([dev({ recebida_em: '2026-12-01T03:30:00Z' })]).linhas).toHaveLength(0);
  });
  it('chegou em outubro, registrada em novembro → chegou_antes', () => {
    expect(secao([dev({ recebida_em: '2026-10-30T12:00:00Z', recebida_detectada_em: '2026-11-02T12:00:00Z' })]).linhas[0].bloco).toBe('chegou_antes');
    expect(secao([dev({ recebida_em: '2026-10-30T12:00:00Z', recebida_detectada_em: '2026-10-30T13:00:00Z' })]).linhas).toHaveLength(0);
  });
  it('voltou para outro destino', () => {
    expect(secao([dev({ retorno_destino: 'outro' })]).linhas[0].bloco).toBe('outro_destino');
  });
  it('reembolsado sem retorno: ML cobriu × vendedor arcou, pelo mês do fechamento', () => {
    const sem = { return_id: null, return_shipment_id: null, recebida_em: null, recebida_detectada_em: null, retorno_destino: null, return_status_money: null };
    const s = secao([dev({ ...sem, claim_id: 1, cobertura: 'true' }), dev({ ...sem, claim_id: 2, order_id: 2000002, cobertura: 'false' })]);
    expect(s.linhas.map((l) => l.bloco)).toEqual(['sem_retorno_ml_cobriu', 'sem_retorno_vendedor_arcou']);
  });
  it('vendedor ganhou (respondent beneficiado, sem reembolso) → fora da seção', () => {
    expect(secao([dev({ return_id: null, return_shipment_id: null, recebida_em: null, return_status_money: null, cobertura: 'false', beneficiado: '["respondent"]' })]).linhas).toHaveLength(0);
  });
  it('a caminho: retorno sem chegada nem encerramento; encerrado sem entrega → fora', () => {
    const s = secao([dev({ recebida_em: null, recebida_detectada_em: null, retorno_destino: null, return_status: 'shipped' })]);
    expect(s.linhas[0].bloco).toBe('a_caminho');
    expect(secao([dev({ recebida_em: null, retorno_checado_em: '2026-11-20T00:00:00Z' })]).linhas).toHaveLength(0);
  });
});

describe('montarSecaoDevolucoes — conferência', () => {
  it('dois claims do mesmo pedido e do mesmo envio de retorno → 1 linha com os 2 claims', () => {
    const s = secao([dev({ claim_id: 1 }), dev({ claim_id: 2, type: 'mediations' })]);
    expect(s.linhas).toHaveLength(1);
    expect(s.linhas[0].claims).toEqual(['1', '2']);
  });
  it('nota original cancelada / não encontrada / ainda não lida → conferir', () => {
    expect(secao([dev({ nota_original: nota({ cancelada: true }) })]).linhas[0].conferir).toContain('nota original cancelada');
    expect(secao([dev({ nota_original: null })]).linhas[0].conferir).toContain('nota não encontrada no Mercado Livre');
    expect(secao([dev({ nota_original: null, nota_checada_em: null })]).linhas[0].conferir).toContain('nota original ainda não lida');
  });
  it('nota de devolução no zip referenciando a chave → jaTemDevolucao', () => {
    const s = secao([dev()], new Map([[CHAVE(106), CHAVE(900)]]));
    expect(s.linhas[0].jaTemDevolucao).toBe(CHAVE(900));
  });
  it('dois itens sem quantidade por item → quantidade vazia e conferir', () => {
    const dois = nota({ itens: [...nota().itens, { ...nota().itens[0], sku: 'BER-G' }] });
    const l = secao([dev({ nota_original: dois, qtd: 1 })]).linhas[0];
    expect(l.itens.map((i) => i.quantidadeDevolvida)).toEqual([null, null]);
    expect(l.conferir).toContain('conferir quantidade devolvida por item');
  });
  it('avisos fixos com a posição da geração', () => {
    expect(secao([]).avisos.join(' ')).toMatch(/sem reclamação/);
    expect(secao([]).avisos.join(' ')).toMatch(/A caminho: posição de 09\/12\/2026/);
  });
});
