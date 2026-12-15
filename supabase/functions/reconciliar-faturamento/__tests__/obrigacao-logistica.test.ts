import { describe, it, expect } from 'vitest';
import { decidirObrigacao } from '../kit.ts';

// ADR-0223: retomada da obrigação durável relê o pedido e a logística do envio.
describe('decidirObrigacao', () => {
  it('pago com logística própria: baixar', () => {
    expect(decidirObrigacao({ status: 'paid', logistica: 'propria' })).toBe('baixar');
  });

  it('pago no Full: encerrar sem baixa', () => {
    expect(decidirObrigacao({ status: 'paid', logistica: 'fulfillment' })).toBe('encerrar');
  });

  it('pago com logística desconhecida: manter', () => {
    expect(decidirObrigacao({ status: 'paid', logistica: 'desconhecida' })).toBe('manter');
  });

  it('cancelado com logística desconhecida: encerrar', () => {
    expect(decidirObrigacao({ status: 'cancelled', logistica: 'desconhecida' })).toBe('encerrar');
    expect(decidirObrigacao({ status: null, logistica: 'propria' })).toBe('encerrar');
  });
});
