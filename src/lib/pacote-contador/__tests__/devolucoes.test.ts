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
  it('chegada em 01/12 00:30 BRT não entra em novembro; 01/12 02:00Z (30/11 23:00 BRT) entra', () => {
    expect(secao([dev({ recebida_em: '2026-12-01T03:30:00Z' })]).linhas).toHaveLength(0);
    expect(secao([dev({ recebida_em: '2026-12-01T02:00:00Z' })]).linhas[0].bloco).toBe('voltou_no_mes');
  });
  it('uma chegada, um mês: entregue 28/11 e vista 02/12 (após o lançamento) → só em dezembro, como chegou_antes', () => {
    const d = dev({ recebida_em: '2026-12-28T12:00:00Z', recebida_detectada_em: '2027-01-02T12:00:00Z' });
    expect(montarSecaoDevolucoes('2026-12', [d], new Map(), AGORA).linhas).toHaveLength(0);
    expect(montarSecaoDevolucoes('2027-01', [d], new Map(), AGORA).linhas[0].bloco).toBe('chegou_antes');
  });
  it('reembolsado em dezembro com retorno a caminho; envio fecha sem entrega em janeiro → sem retorno em janeiro, não em dezembro', () => {
    const d = dev({ fechado_em: '2026-12-15T12:00:00Z', recebida_em: null, recebida_detectada_em: null, retorno_destino: null,
      retorno_checado_em: '2027-01-05T12:00:00Z', cobertura: 'false' });
    expect(montarSecaoDevolucoes('2026-12', [d], new Map(), AGORA).linhas).toHaveLength(0);
    expect(montarSecaoDevolucoes('2027-01', [d], new Map(), AGORA).linhas[0].bloco).toBe('sem_retorno_vendedor_arcou');
    // Antes de fechar, em dezembro ele aparece "a caminho".
    expect(montarSecaoDevolucoes('2026-12', [{ ...d, retorno_checado_em: null }], new Map(), AGORA).linhas[0].bloco).toBe('a_caminho');
  });
  it('carga inicial (vista antes do lançamento) conta no mês da chegada', () => {
    expect(secao([dev({ recebida_em: '2026-11-10T12:00:00Z', recebida_detectada_em: '2026-12-10T12:00:00Z' })]).linhas[0].bloco).toBe('voltou_no_mes');
  });
  it('chegou em dezembro, registrada em janeiro → chegou_antes em janeiro; vista no mesmo mês → fora de janeiro', () => {
    const jan = (d: DevolucaoLida[]) => montarSecaoDevolucoes('2027-01', d, new Map(), AGORA).linhas;
    expect(jan([dev({ recebida_em: '2026-12-30T12:00:00Z', recebida_detectada_em: '2027-01-02T12:00:00Z' })])[0].bloco).toBe('chegou_antes');
    expect(jan([dev({ recebida_em: '2026-12-30T12:00:00Z', recebida_detectada_em: '2026-12-30T13:00:00Z' })])).toHaveLength(0);
    // Voltou para o depósito do ML em dezembro, visto em janeiro: outro destino, nunca "emitir".
    expect(jan([dev({ recebida_em: '2026-12-30T12:00:00Z', recebida_detectada_em: '2027-01-02T12:00:00Z', retorno_destino: 'outro' })])[0].bloco).toBe('outro_destino');
  });
  it('voltou para outro destino', () => {
    expect(secao([dev({ retorno_destino: 'outro' })]).linhas[0].bloco).toBe('outro_destino');
  });
  it('reembolsado sem retorno: ML cobriu × vendedor arcou, pelo mês do fechamento', () => {
    const sem = { return_id: null, return_shipment_id: null, recebida_em: null, recebida_detectada_em: null, retorno_destino: null, return_status_money: null };
    const s = secao([dev({ ...sem, claim_id: 1, cobertura: 'true' }), dev({ ...sem, claim_id: 2, order_id: 2000002, cobertura: 'false' })]);
    expect(s.linhas.map((l) => l.bloco)).toEqual(['sem_retorno_ml_cobriu', 'sem_retorno_vendedor_arcou']);
  });
  it('cobertura ausente → bloco "conferir quem arcou", nunca "vendedor arcou"', () => {
    const sem = { return_id: null, return_shipment_id: null, recebida_em: null, recebida_detectada_em: null, retorno_destino: null };
    expect(secao([dev({ ...sem, cobertura: null })]).linhas[0].bloco).toBe('sem_retorno_conferir');
  });
  it('envio de retorno cancelado (encerrado sem entrega) e reembolsado no mês → sem retorno', () => {
    const l = secao([dev({ recebida_em: null, recebida_detectada_em: null, retorno_destino: null, retorno_checado_em: '2026-11-20T00:00:00Z', cobertura: 'true' })]).linhas;
    expect(l.map((x) => x.bloco)).toEqual(['sem_retorno_ml_cobriu']);
  });
  it('vendedor ganhou (respondent beneficiado, sem reembolso) → fora da seção', () => {
    expect(secao([dev({ return_id: null, return_shipment_id: null, recebida_em: null, return_status_money: null, cobertura: 'false', beneficiado: '["respondent"]' })]).linhas).toHaveLength(0);
  });
  it('a caminho: retorno sem chegada nem encerramento; encerrado sem entrega → fora', () => {
    const s = secao([dev({ recebida_em: null, recebida_detectada_em: null, retorno_destino: null, return_status: 'shipped' })]);
    expect(s.linhas[0].bloco).toBe('a_caminho');
    expect(secao([dev({ recebida_em: null, retorno_checado_em: '2026-11-20T00:00:00Z', return_status_money: null, beneficiado: '["respondent"]' })]).linhas).toHaveLength(0);
  });
});

describe('montarSecaoDevolucoes — conferência', () => {
  it('dois claims do mesmo pedido e do mesmo envio de retorno → 1 linha com os 2 claims', () => {
    const s = secao([dev({ claim_id: 1 }), dev({ claim_id: 2, type: 'mediations' })]);
    expect(s.linhas).toHaveLength(1);
    expect(s.linhas[0].claims).toEqual(['1', '2']);
  });
  it('mesmo pedido: reclamação com envio + mediação sem envio → UMA linha (nota em dobro não)', () => {
    const s = secao([dev({ claim_id: 1 }), dev({ claim_id: 2, type: 'mediations', return_id: null, return_shipment_id: null, recebida_em: null, cobertura: 'false' })]);
    expect(s.linhas).toHaveLength(1);
    expect(s.linhas[0]).toMatchObject({ bloco: 'voltou_no_mes', claims: ['1', '2'] });
    // O retorno do pedido chegou em outro mês: a mediação sem envio também não vira "sem retorno" aqui.
    expect(secao([dev({ claim_id: 1, recebida_em: '2026-10-10T12:00:00Z', recebida_detectada_em: '2026-10-10T13:00:00Z' }),
      dev({ claim_id: 2, type: 'mediations', return_id: null, return_shipment_id: null, recebida_em: null, cobertura: 'false' })]).linhas).toHaveLength(0);
  });
  it('nota original cancelada → bloco próprio, chave em lugar nenhum da linha', () => {
    const l = secao([dev({ nota_original: nota({ cancelada: true }) })]).linhas[0];
    expect(l.bloco).toBe('nota_cancelada');
    expect(l.chaveParaDevolucao).toBeNull();
    expect(l.conferir.join(' ')).toContain('nota original cancelada');
    expect(l.conferir.join(' ')).not.toContain(CHAVE(106));
  });
  it('mesmo envio: claim cancelado com cobertura + claim que chegou → voltou_no_mes (o que chegou manda)', () => {
    const s = secao([dev({ claim_id: 10, recebida_em: null, recebida_detectada_em: null, retorno_destino: null, retorno_checado_em: '2026-11-10T00:00:00Z', cobertura: 'true' }),
      dev({ claim_id: 11 })]);
    expect(s.linhas.map((l) => [l.bloco, l.claims])).toEqual([['voltou_no_mes', ['10', '11']]]);
  });
  it('dois claims com return e sem shipment do mesmo pedido → uma linha', () => {
    const sem = { return_shipment_id: null, recebida_em: null, recebida_detectada_em: null, retorno_destino: null, return_status: 'opened' };
    expect(secao([dev({ ...sem, claim_id: 1 }), dev({ ...sem, claim_id: 2 })]).linhas).toHaveLength(1);
  });
  it('nota não encontrada / ainda não lida → conferir', () => {
    expect(secao([dev({ nota_original: null })]).linhas[0].conferir).toContain('nota não encontrada no Mercado Livre');
    expect(secao([dev({ nota_original: null, nota_checada_em: null })]).linhas[0].conferir).toContain('nota original ainda não lida');
  });
  it('nota de devolução no zip referenciando a chave → jaTemDevolucao', () => {
    const s = secao([dev()], new Map([[CHAVE(106), CHAVE(900)]]));
    expect(s.linhas[0].jaTemDevolucao).toBe(CHAVE(900));
    expect(s.linhas[0].chaveParaDevolucao).toBe(CHAVE(106));
  });
  it('dois itens sem quantidade por item → quantidade vazia e conferir', () => {
    const dois = nota({ itens: [...nota().itens, { ...nota().itens[0], sku: 'BER-G' }] });
    const l = secao([dev({ nota_original: dois, qtd: 1 })]).linhas[0];
    expect(l.itens.map((i) => i.quantidadeDevolvida)).toEqual([null, null]);
    expect(l.conferir).toContain('conferir quantidade devolvida por item');
  });
  it('quantidade só de claimed_quantity: ausente → vazia; claims do mesmo envio com quantidades diferentes → vazia', () => {
    expect(secao([dev({ qtd: null })]).linhas[0].itens[0].quantidadeDevolvida).toBeNull();
    expect(secao([dev({ claim_id: 1, qtd: 1 }), dev({ claim_id: 2, qtd: 1 })]).linhas[0].itens[0].quantidadeDevolvida).toBe(1);
    const l = secao([dev({ claim_id: 1, qtd: 1 }), dev({ claim_id: 2, qtd: 2 })]).linhas[0];
    expect(l.itens[0].quantidadeDevolvida).toBeNull();
    expect(l.conferir).toContain('conferir quantidade devolvida');
  });
  it('reembolso em centavos exatos pelo texto do decimal', () => {
    expect(secao([dev({ valor_em_jogo: 0.29 })]).linhas[0].reembolsoC).toBe(29);
    expect(secao([dev({ valor_em_jogo: 1005.1 })]).linhas[0].reembolsoC).toBe(100510);
  });
  it('avisos fixos com a posição da geração', () => {
    expect(secao([]).avisos.join(' ')).toMatch(/sem reclamação/);
    expect(secao([]).avisos.join(' ')).toMatch(/A caminho: posição de 09\/12\/2026/);
    expect(secao([]).avisos.join(' ')).toMatch(/fora deste pacote/);
  });
});
