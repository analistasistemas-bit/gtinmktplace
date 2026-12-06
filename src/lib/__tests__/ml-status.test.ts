import { describe, it, expect } from 'vitest';
import { chaveStatusEnvio, labelStatusEnvio, rotuloChaveEnvio, urlVendaML } from '@/lib/ml-status';

describe('urlVendaML', () => {
  it('abre o detalhe da venda pelo id recebido', () => {
    expect(urlVendaML('2000015036699189'))
      .toBe('https://www.mercadolivre.com.br/vendas/2000015036699189/detalhe');
  });

  // Regressão: `/vendas/pacote/{id}/detalhe` devolve 301 para `/vendas/lista` no ML (medido em
  // 15/09/2026 com id real e inventado). A rota viva é a mesma para pack e para order.
  it('nunca usa a rota de pacote, que o ML descontinuou', () => {
    expect(urlVendaML(900099)).not.toContain('/vendas/pacote/');
  });
});

describe('chaveStatusEnvio (ADR-0219 F5: valor estável da faceta Envio)', () => {
  const casos: [string | null, string | null][] = [
    [null, null], ['pending', null], ['handling', null], ['ready_to_ship', null], ['ready_to_ship', 'invoice_pending'],
    ['ready_to_ship', 'in_route'], ['shipped', null], ['delivered', null], ['not_delivered', null], ['cancelled', null], ['estranho', null],
  ];
  it('rótulo da chave = rótulo do status (mesmo agrupamento da tela)', () => {
    for (const [st, ss] of casos) expect(rotuloChaveEnvio(chaveStatusEnvio(st, ss))).toBe(labelStatusEnvio(st, ss).label);
  });
  it('mesmo rótulo, mesma chave; chaves não dependem do texto', () => {
    expect(chaveStatusEnvio('pending', null)).toBe(chaveStatusEnvio('handling', null));
    expect(chaveStatusEnvio('delivered', null)).toBe('entregue');
    expect(chaveStatusEnvio('ready_to_ship', 'in_route')).toBe('a_caminho');
  });
});
