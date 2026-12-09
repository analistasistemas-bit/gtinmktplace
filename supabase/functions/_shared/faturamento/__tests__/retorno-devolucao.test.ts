import { describe, it, expect } from 'vitest';
import { lerNotaOriginal, lerEstadoRetorno, patchRetorno, type NotaOriginal } from '../retorno-devolucao';

const CHAVE = '26261112345678000190550010000001061337000000';   // 44 dígitos (fictícia)
const CONTA = '123456';

// Forma medida em 09/12 (GET /users/{conta}/invoices/orders/{pedido}), dados fictícios.
const INVOICE = {
  invoice_key: null, invoice_number: 106, invoice_series: '1', issued_date: '2026-11-25T23:45:14.790Z', status: 'authorized',
  attributes: { invoice_key: CHAVE, cancellation_date: null },
  recipient: { name: 'Fulana de Tal', identifications: { cpf: '12345678909' }, address: { state: 'PE' } },
  items: [{
    product_name: 'Bermuda Azul M', quantity: 2, total_amount: 120.9, discount_amount: { unconditional: 5.5, conditional: null },
    attributes: { sku: 'BER-AZ-M', ean: null }, fiscal_data: { attributes: { ncm: '62034200', cfop: '6108', csosn: '102' } },
  }],
};

describe('lerNotaOriginal', () => {
  it('chave de attributes.invoice_key (o topo vem null), número/série como texto, valores em centavos', () => {
    const n = lerNotaOriginal(INVOICE)!;
    expect(n.chave).toBe(CHAVE);
    expect(n.numero).toBe('106');
    expect(n.serie).toBe('1');
    expect(n.emissao).toBe('2026-11-25T23:45:14.790Z');
    expect(n.cancelada).toBe(false);
    expect(n.destinatario).toEqual({ nome: 'Fulana de Tal', documento: '12345678909', uf: 'PE' });
    expect(n.itens).toEqual([{ sku: 'BER-AZ-M', descricao: 'Bermuda Azul M', ncm: '62034200', cfop: '6108', csosn: '102',
      quantidade: 2, valorC: 12090, descontoC: 550 }]);
  });
  it('cancelada quando attributes.cancellation_date existe', () => {
    expect(lerNotaOriginal({ ...INVOICE, attributes: { ...INVOICE.attributes, cancellation_date: '2026-11-26T10:00:00Z' } })!.cancelada).toBe(true);
  });
  it('chave que não tem 44 dígitos vira null (nunca palpite); CNPJ quando não há CPF', () => {
    const n = lerNotaOriginal({ ...INVOICE, attributes: { invoice_key: '123' },
      recipient: { name: 'Loja', identifications: { cnpj: '12345678000190' }, address: { state: 'SP' } } })!;
    expect(n.chave).toBeNull();
    expect(n.destinatario.documento).toBe('12345678000190');
  });
  it('valor inválido vira null; corpo sem itens nem chave → null', () => {
    const n = lerNotaOriginal({ ...INVOICE, items: [{ ...INVOICE.items[0], total_amount: 'x', quantity: null }] })!;
    expect(n.itens[0].valorC).toBeNull();
    expect(n.itens[0].quantidade).toBeNull();
    expect(lerNotaOriginal({})).toBeNull();
    expect(lerNotaOriginal(null)).toBeNull();
  });
});

describe('lerEstadoRetorno', () => {
  const env = (o: Record<string, unknown>) => ({ status: 'delivered', receiver_id: Number(CONTA), status_history: { date_delivered: '2026-11-23T14:57:00.000-04:00' }, ...o });
  it('entregue à conta → recebida/vendedor com a data de entrega', () => {
    expect(lerEstadoRetorno(env({}), CONTA)).toEqual({ tipo: 'recebida', recebidaEm: '2026-11-23T14:57:00.000-04:00', destino: 'vendedor' });
  });
  it('entregue a outro receiver → recebida/outro', () => {
    expect(lerEstadoRetorno(env({ receiver_id: 999 }), CONTA)).toMatchObject({ tipo: 'recebida', destino: 'outro' });
  });
  it('cancelado ou não entregue sem date_delivered → final_sem_entrega', () => {
    expect(lerEstadoRetorno(env({ status: 'cancelled', status_history: { date_delivered: null } }), CONTA)).toEqual({ tipo: 'final_sem_entrega' });
    expect(lerEstadoRetorno(env({ status: 'not_delivered', status_history: {} }), CONTA)).toEqual({ tipo: 'final_sem_entrega' });
  });
  it('em andamento → em_transito; corpo inválido → em_transito (não grava nada)', () => {
    expect(lerEstadoRetorno(env({ status: 'ready_to_ship', status_history: { date_delivered: null } }), CONTA)).toEqual({ tipo: 'em_transito' });
    expect(lerEstadoRetorno(null, CONTA)).toEqual({ tipo: 'em_transito' });
  });
});

describe('patchRetorno — só grava na transição', () => {
  const AGORA = '2026-12-09T03:00:00.000Z';
  const vazia = { recebida_em: null, retorno_checado_em: null, return_shipment_id: 555, nota_checada_em: null };
  const nota = lerNotaOriginal(INVOICE) as NotaOriginal;
  it('em trânsito, envio já gravado e nota já checada → {} (nenhuma escrita)', () => {
    expect(patchRetorno({ ...vazia, nota_checada_em: AGORA }, { estado: { tipo: 'em_transito' } }, AGORA)).toEqual({});
    expect(patchRetorno({ ...vazia, nota_checada_em: AGORA }, {}, AGORA)).toEqual({});
  });
  it('recebida → recebida_em, destino e quando foi detectada', () => {
    expect(patchRetorno(vazia, { estado: { tipo: 'recebida', recebidaEm: '2026-11-23T18:57:00Z', destino: 'vendedor' } }, AGORA))
      .toEqual({ recebida_em: '2026-11-23T18:57:00Z', retorno_destino: 'vendedor', recebida_detectada_em: AGORA });
  });
  it('linha que já tem recebida_em não é sobrescrita', () => {
    expect(patchRetorno({ ...vazia, recebida_em: '2026-11-20T00:00:00Z' },
      { estado: { tipo: 'recebida', recebidaEm: '2026-11-23T18:57:00Z', destino: 'outro' } }, AGORA)).toEqual({});
  });
  it('final sem entrega → só retorno_checado_em (nunca data inferida)', () => {
    expect(patchRetorno(vazia, { estado: { tipo: 'final_sem_entrega' } }, AGORA)).toEqual({ retorno_checado_em: AGORA });
  });
  it('shipment_id lido agora entra; o já gravado não é regravado', () => {
    expect(patchRetorno({ ...vazia, return_shipment_id: null }, { shipmentId: 777 }, AGORA)).toEqual({ return_shipment_id: 777 });
    expect(patchRetorno(vazia, { shipmentId: 555 }, AGORA)).toEqual({});
  });
  it('nota: ok → nota_original + nota_checada_em; não existe → só nota_checada_em; já checada → ignora', () => {
    expect(patchRetorno(vazia, { nota: { tipo: 'ok', nota } }, AGORA)).toEqual({ nota_original: nota, nota_checada_em: AGORA });
    expect(patchRetorno(vazia, { nota: { tipo: 'nao_existe' } }, AGORA)).toEqual({ nota_checada_em: AGORA });
    expect(patchRetorno({ ...vazia, nota_checada_em: AGORA }, { nota: { tipo: 'ok', nota } }, AGORA)).toEqual({});
  });
});
