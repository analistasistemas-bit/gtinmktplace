import { describe, it, expect } from 'vitest';
import { coresCandidatas } from '../decisao-beleza';

const v = (cor: string | null, nome: string | null = null) => ({ cor, nome });

describe('coresCandidatas', () => {
  it('1 cor efetiva → ela', () => {
    expect(coresCandidatas(['Rosa'], [v('Rosa')], 'Shampoo')).toEqual(['Rosa']);
    expect(coresCandidatas(['Óleo'], [v('Óleo')], 'Óleo de Banho')).toEqual(['Óleo']);
  });

  it('2+ cores efetivas → nada a vetar', () => {
    expect(coresCandidatas(['Rosa', 'Azul'], [v('Rosa'), v('Azul')], 'Esmalte')).toEqual([]);
  });

  it('1 efetiva + Outra com nome de cor → só a efetiva', () => {
    expect(coresCandidatas(['Rosa'], [v('Rosa'), v('Outra', 'Shampoo Café')], 'Shampoo')).toEqual(['Rosa']);
  });

  it.each([null, 'Outra'])('sem efetiva, cor %s → reextrai do nome', (cor) => {
    expect(coresCandidatas([], [v(cor, 'Shampoo Rosa Mosqueta')], 'Shampoo Rosa Mosqueta')).toEqual(['Rosa']);
  });

  it('sem efetiva, nome "{código} {cor}" → cor com código', () => {
    expect(coresCandidatas([], [v(null, 'Shampoo 12 Rosa')], 'Shampoo')).toEqual(['Rosa 12']);
  });

  it('duas indefinidas com cores diferentes → []', () => {
    expect(coresCandidatas([], [v(null, 'Esmalte Rosa'), v('Outra', 'Esmalte Azul')], 'Esmalte')).toEqual([]);
  });

  it('sem cor extraível → []', () => {
    expect(coresCandidatas([], [v(null, 'Shampoo Hidratante')], 'Shampoo Hidratante')).toEqual([]);
  });

  it('idempotente', () => {
    const vs = [v(null, 'Shampoo Rosa Mosqueta')];
    expect(coresCandidatas([], vs, 'Shampoo Rosa Mosqueta')).toEqual(coresCandidatas([], vs, 'Shampoo Rosa Mosqueta'));
  });
});
