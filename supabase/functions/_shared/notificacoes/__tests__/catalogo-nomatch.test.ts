import { describe, it, expect } from 'vitest';
import { montarMensagemCatalogoNoMatch, montarMensagemCatalogoAutoDivergente } from '../telegram';

describe('montarMensagemCatalogoAutoDivergente (lote Hairfly 27/10)', () => {
  it('diz o que a ficha e o anúncio dizem e manda corrigir pelo PubliAI, não "publicar no catálogo"', () => {
    const msg = montarMensagemCatalogoAutoDivergente({
      titulo: 'Kit Shampoo e Condicionador Tanox Trat Pós Química',
      itens: [{ item: 'MLB5468058963', catalogo: 'MLB2066191442', ficha: 'Kit, 2 unidades', anuncio: 'Unidade, 1 unidade' }],
    });
    expect(msg).toContain('Kit Shampoo e Condicionador Tanox Trat Pós Química');
    expect(msg).toContain('MLB5468058963');
    expect(msg).toContain('MLB2066191442');
    expect(msg).toContain('Kit, 2 unidades');
    expect(msg).toContain('Unidade, 1 unidade');
    expect(msg).toContain('Corrigir e republicar');
    expect(msg).not.toContain('Publicar no catálogo');
  });
});

describe('montarMensagemCatalogoNoMatch', () => {
  it('inclui título, a cor afetada, o passo manual e o link da página de catálogo', () => {
    const msg = montarMensagemCatalogoNoMatch({
      ml_item_id: 'MLB6901096672',
      titulo: 'Linha Setta Xik Tex 120',
      cores: ['Preto'],
    });
    expect(msg).toContain('Linha Setta Xik Tex 120');
    expect(msg).toContain('Preto');
    expect(msg).toContain('Não encontro minha variação');
    expect(msg).toContain('https://www.mercadolivre.com.br/produzir/catalogo/MLB6901096672');
  });

  it('lista múltiplas cores afetadas', () => {
    const msg = montarMensagemCatalogoNoMatch({
      ml_item_id: 'MLB1',
      titulo: 'Linha X',
      cores: ['Preto', 'Vermelho'],
    });
    expect(msg).toContain('Preto');
    expect(msg).toContain('Vermelho');
  });

  it('usa o ml_item_id como fallback quando não há título', () => {
    const msg = montarMensagemCatalogoNoMatch({
      ml_item_id: 'MLB1',
      titulo: null,
      cores: ['Preto'],
    });
    expect(msg).toContain('MLB1');
  });

  it('sinaliza o risco de o anúncio ser pausado se nada for feito', () => {
    const msg = montarMensagemCatalogoNoMatch({
      ml_item_id: 'MLB1',
      titulo: 'Linha X',
      cores: ['Preto'],
    });
    // menciona catálogo e a consequência (pausar/inativar) para o operador entender a urgência
    expect(msg.toLowerCase()).toMatch(/catálogo|catalogo/);
    expect(msg.toLowerCase()).toMatch(/pausa|inativ/);
  });

  it('descreve sem variation id como falha estrutural, sem alegar múltiplas tentativas', () => {
    const msg = montarMensagemCatalogoNoMatch({
      ml_item_id: 'MLB1',
      titulo: 'Linha X',
      cores: ['Preto'],
      motivo: 'sem_variation_id',
    });
    expect(msg).toContain('sem identificador de variação');
    expect(msg).not.toContain('múltiplas tentativas');
  });

  it('cita a categoria sugerida quando presente, com a ressalva de não trocar o anúncio publicado', () => {
    const msg = montarMensagemCatalogoNoMatch({
      ml_item_id: 'MLB1', titulo: 'Eucerin Aquaphor 55ml', cores: ['Único'],
      categoriaSugerida: { id: 'MLB1262', nome: 'Cuidado do Corpo' },
    });
    expect(msg).toContain('Cuidado do Corpo');
    expect(msg).toContain('MLB1262');
    expect(msg).toContain('Não troque a categoria');
  });

  // Caso real (MLB5322386919, 2026-10-05): produto de SKU único com cor da foto ("Vermelho") virava
  // "a variação Vermelho" e mandava clicar "Não encontro minha variação" — que não existe ali.
  it('anúncio sem variação fala do anúncio, sem citar cor nem "variação"', () => {
    const msg = montarMensagemCatalogoNoMatch({
      ml_item_id: 'MLB5322386919', titulo: 'Kit Cauterização Tanox 300ml', cores: ['Vermelho'],
      motivo: 'elegibilidade_esgotada', semVariacao: true,
    });
    expect(msg).toContain('Anúncio: "Kit Cauterização Tanox 300ml"');
    expect(msg).toContain('Motivo: elegibilidade esgotada');
    expect(msg).not.toContain('Vermelho');
    expect(msg.toLowerCase()).not.toContain('variação');
    expect(msg).toContain('https://www.mercadolivre.com.br/produzir/catalogo/MLB5322386919');
  });

  it('sem categoriaSugerida o texto fica idêntico ao atual', () => {
    const msg = montarMensagemCatalogoNoMatch({ ml_item_id: 'MLB1', titulo: 'X', cores: ['Preto'] });
    expect(msg).not.toContain('Sugestão:');
  });
});

describe('montarMensagemCatalogoVinculoDivergente (ADR-0228)', () => {
  it('manda encerrar só a cópia, com SKU, cores e ficha', async () => {
    const { montarMensagemCatalogoVinculoDivergente } = await import('../telegram');
    const msg = montarMensagemCatalogoVinculoDivergente({
      titulo: 'Linha Fina Cores',
      itens: [{ sku: '00844993', cor: 'Hortelã 5807', catalogo: 'MLB70092587', corFicha: '2676 - VERDE CANDY', motivo: 'cor_x', copia: 'MLB7218306284' }],
    });
    expect(msg).toContain('00844993 (Hortelã 5807)');
    expect(msg).toContain('MLB7218306284');
    expect(msg).toContain('2676 - VERDE CANDY');
    expect(msg).toContain('pause ou encerre só o anúncio de catálogo');
    expect(msg).not.toContain('Publicar no catálogo');
  });
});
