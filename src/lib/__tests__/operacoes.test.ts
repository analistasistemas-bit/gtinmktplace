import { describe, expect, it } from 'vitest';
import {
  inversa, itensRevertiveis, montarPreview, motivoNaoSelecionavel, parsePreco, precisaConfirmarRisco, precisaRetomar, semaforoNoPreco,
  separarSelecao, tituloOperacao, totalDoTitulo,
} from '../operacoes';
import type { CorProjetada, ItemPromocao } from '../promocoes';
import { semaforoNoPreco as semaforoNoPrecoBackend } from '../../../supabase/functions/_shared/operacoes/validar';
import type { ProjecaoCor } from '../../../supabase/functions/_shared/promocoes/tipos';

function cor(over: Partial<CorProjetada> = {}): CorProjetada {
  return {
    variation_id: 1, cor: 'Azul', sku: null, custo: 5, piso: 10, origem: 'nacional',
    comissao_pct: 12, comissao_fixa: 0, frete: 0, aliquota_pct: 0,
    liquido: null, ate_quanto: null, ate_quanto_motivo: null, semaforo: 'verde', motivo: null,
    ...over,
  };
}
function item(over: Partial<ItemPromocao> = {}): ItemPromocao {
  return {
    ml_item_id: 'MLB1', status: 'candidate',
    preco_original: 100, preco_promo: 80, preco_min: 70, preco_max: 90,
    preco_sugerido: 85, preco_avaliado: 85, ml_pct: null, estoque_min: null,
    titulo: 'Produto', thumbnail: null, permalink: null,
    projecao: [cor()], pior_semaforo: 'verde',
    ...over,
  };
}

describe('parsePreco', () => {
  it.each([
    ['18,50', 18.5], ['18.5', 18.5], ['', null], ['abc', null],
  ])('%s → %s', (txt, esperado) => {
    expect(parsePreco(txt)).toBe(esperado);
  });
});

describe('montarPreview', () => {
  it('Relâmpago com convite de outro horário e sugerido < 19: abre no piso da faixa do convite, não no preço participando', () => {
    const [l] = montarPreview('aderir', 'LIGHTNING', [item({
      ml_item_id: 'C', status: 'pending', convite_aberto: true, preco_promo: 24.45, preco_avaliado: 24.45,
      preco_sugerido: 17, preco_min: 8, preco_max: 25,
    })]);
    expect(l.preco).toBe(19);
  });

  it('DEAL aderir marca só o verde e usa o sugerido', () => {
    const verde = item({ ml_item_id: 'V', preco_sugerido: 85, projecao: [cor({ custo: 5, piso: 10 })] });
    const vermelho = item({ ml_item_id: 'R', preco_sugerido: 5, preco_avaliado: 5, projecao: [cor({ custo: 5, piso: 10 })] });
    const linhas = montarPreview('aderir', 'DEAL', [verde, vermelho]);
    expect(linhas.find((l) => l.ml_item_id === 'V')).toMatchObject({ preco: 85, semaforo: 'verde', marcado: true });
    expect(linhas.find((l) => l.ml_item_id === 'R')).toMatchObject({ preco: 5, marcado: false });
    expect(linhas.find((l) => l.ml_item_id === 'R')?.semaforo).not.toBe('verde');
  });

  // ADR-0174, emenda 2026-10-05 (Codex #9): a confirmação mostra o MLB que a tela mostrou; o pedido segue no catálogo.
  it('par normal/catálogo: rótulo com o normal, ml_item_id do catálogo', () => {
    const [linha] = montarPreview('sair', 'DEAL', [item({ ml_item_id: 'MLB7', anuncio_normal_id: 'MLB5' })]);
    expect(linha).toMatchObject({ ml_item_id: 'MLB7', mlb: 'MLB5', rotulo: 'MLB5 · promoção via catálogo MLB7' });
  });

  // Emenda 2026-11-03 (achados 1 e 5 do Codex): preço simulado define semáforo/marcado; não simulado vem desmarcado.
  it('com simulação: usa o preço simulado antes do semáforo; selecionado sem simulação fica desmarcado', () => {
    const p = [cor({ custo: 50, piso: 50 })];
    const simulado = item({ ml_item_id: 'S', preco_sugerido: 100, projecao: p });
    const naoSimulado = item({ ml_item_id: 'N', preco_sugerido: 100, projecao: p });
    const linhas = montarPreview('aderir', 'DEAL', [simulado, naoSimulado], new Map([['S', 55]]));
    expect(montarPreview('aderir', 'DEAL', [item({ preco_sugerido: 18.61, preco_avaliado: 19 })])[0].preco).toBe(19);
    expect(montarPreview('aderir', 'DEAL', [item({ preco_sugerido: null, preco_promo: 18.61, preco_avaliado: 19 })])[0].preco).toBe(19);
    expect(linhas.find((l) => l.ml_item_id === 'S')).toMatchObject({ preco: 55, marcado: false });
    expect(linhas.find((l) => l.ml_item_id === 'S')?.semaforo).not.toBe('verde');
    expect(linhas.find((l) => l.ml_item_id === 'N')).toMatchObject({ preco: 100, semaforo: 'verde', marcado: false });
    // Achado Codex (diff): todos ignorados (mapa vazio) continua simulação ativa.
    expect(montarPreview('aderir', 'DEAL', [naoSimulado], new Map())[0].marcado).toBe(false);
  });

  // Emenda 2026-11-03: alterar o preço de quem já participa (DEAL).
  it('alterar_preco: parte do preço vigente, todos marcados; com simulação usa o simulado e desmarca o resto', () => {
    const p = [cor({ custo: 5, piso: 10 })];
    const a = item({ ml_item_id: 'A', status: 'started', preco_promo: 49.9, preco_avaliado: 49.9, preco_sugerido: null, projecao: p });
    const b = item({ ml_item_id: 'B', status: 'started', preco_promo: 49.9, preco_avaliado: 49.9, preco_sugerido: null, projecao: p });
    expect(montarPreview('alterar_preco', 'DEAL', [a, b]).map((l) => [l.preco, l.marcado])).toEqual([[49.9, true], [49.9, true]]);
    const sim = montarPreview('alterar_preco', 'DEAL', [a, b], new Map([['A', 43.9]]));
    expect(sim.map((l) => [l.ml_item_id, l.preco, l.marcado])).toEqual([['A', 43.9, true], ['B', 49.9, false]]);
  });

  it('LIGHTNING aderir usa o sugerido e leva estoqueMin', () => {
    const [linha] = montarPreview('aderir', 'LIGHTNING', [item({ preco_promo: 80, preco_sugerido: 25, estoque_min: 5 })]);
    expect(linha).toMatchObject({ preco: 25, estoqueMin: 5 });
  });

  it.each(['SMART_LIGHTNING', 'PRICE_MATCHING'] as const)('%s aderir usa o preço da oferta, nunca o sugerido nulo', (tipo) => {
    const [linha] = montarPreview('aderir', tipo, [item({ preco_promo: 64, preco_sugerido: null, estoque_min: 5 })]);
    expect(linha).toMatchObject({ preco: 64, estoqueMin: 5 });
  });

  it('SMART aderir usa o preço da oferta (preco_promo)', () => {
    const it1 = item({ preco_promo: 80, preco_sugerido: 999 });
    const [linha] = montarPreview('aderir', 'SMART', [it1]);
    expect(linha.preco).toBe(80);
  });

  it('sair usa o preço no ar e marca tudo, mesmo sem semáforo calculável', () => {
    const semDados = item({ preco_promo: null, projecao: [] });
    const linhas = montarPreview('sair', 'DEAL', [item({ preco_promo: 80 }), semDados]);
    expect(linhas.every((l) => l.marcado)).toBe(true);
    expect(linhas.find((l) => l.preco == null)?.semaforo).toBe('indisponivel');
  });
});

describe('precisaConfirmarRisco', () => {
  const linhas = [
    { ml_item_id: '1', titulo: null, preco: 1, min: null, max: null, sugerido: null, ateQuanto: null, estoqueMin: null, semaforo: 'vermelho' as const, marcado: true },
    { ml_item_id: '2', titulo: null, preco: 1, min: null, max: null, sugerido: null, ateQuanto: null, estoqueMin: null, semaforo: 'vermelho' as const, marcado: false },
    { ml_item_id: '3', titulo: null, preco: 1, min: null, max: null, sugerido: null, ateQuanto: null, estoqueMin: null, semaforo: 'indisponivel' as const, marcado: true },
    { ml_item_id: '4', titulo: null, preco: 1, min: null, max: null, sugerido: null, ateQuanto: null, estoqueMin: null, semaforo: 'verde' as const, marcado: true },
  ];
  it('aderir conta só as linhas marcadas', () => {
    expect(precisaConfirmarRisco('aderir', linhas)).toEqual({ vermelho: 1, indisponivel: 1 });
  });
  // Fix round 1 (achado 1): sair não olha semáforo (validar.ts não trava a saída) — nunca exige o checkbox.
  it('sair nunca exige confirmação de risco, mesmo com marcado vermelho/indisponivel', () => {
    expect(precisaConfirmarRisco('sair', linhas)).toEqual({ vermelho: 0, indisponivel: 0 });
  });
});

describe('itensRevertiveis', () => {
  const itens = [
    { ml_item_id: 'A', status: 'aplicado' as const },
    { ml_item_id: 'B', status: 'ja_estava' as const },
    { ml_item_id: 'C', status: 'erro' as const },
  ];
  it('sair só reverte aplicado', () => {
    expect(itensRevertiveis('sair', itens)).toEqual(['A']);
  });
  it('aderir reverte aplicado e ja_estava', () => {
    expect(itensRevertiveis('aderir', itens)).toEqual(['A', 'B']);
  });
  it('alterar_preco só reverte o que ESTA operação alterou (aplicado)', () => {
    expect(itensRevertiveis('alterar_preco', itens)).toEqual(['A']);
  });
});

describe('inversa', () => {
  it('troca a ação; alterar preço reverte com outra alteração', () => {
    expect(inversa('aderir')).toBe('sair');
    expect(inversa('sair')).toBe('aderir');
    expect(inversa('alterar_preco')).toBe('alterar_preco');
  });
  it('título da operação de alterar preço', () => {
    expect(tituloOperacao({ acao: 'alterar_preco', promocao_nome: '11.11 da Black', promocao_id: 'P-1' }, 14)).toBe('Alterar preço em 11.11 da Black');
    expect(tituloOperacao({ acao: 'alterar_preco', promocao_nome: '11.11 da Black', promocao_id: 'P-1', origem_id: 'X' }, 2)).toBe('Reverter preço em 11.11 da Black');
  });
});

describe('paridade semáforo front × backend (operações)', () => {
  const cAzul = { variation_id: 1, cor: null, sku: null, custo: 5, piso: 10, origem: 'nacional' as const, comissao_pct: 12, comissao_fixa: 0, frete: 0, aliquota_pct: 0, liquido: null, ate_quanto: null, ate_quanto_motivo: null, semaforo: 'verde' as const, motivo: null };
  const semCadastro = { ...cAzul, custo: null, piso: null, origem: null, comissao_pct: null, comissao_fixa: null, frete: null, aliquota_pct: null, semaforo: 'indisponivel' as const, motivo: 'sem_cadastro' as const };
  // liquido = preco*0.88; custo=5, piso=10 → amarelo entre preco≈5,68 e ≈11,36.
  const cVermelho = { ...cAzul, custo: 80, piso: 90 };
  const casos: [ProjecaoCor[], number | null][] = [
    [[cAzul], 85],           // verde
    [[cAzul], 5],            // vermelho (liquido < custo)
    [[semCadastro], 50],     // indisponivel (sem tarifa/custo)
    [[cAzul], 8],            // amarelo (liquido entre custo e piso)
    [[cAzul, cVermelho], 85], // duas cores: pior entre elas (vermelho na 2ª)
    // preco_venda (ADR-0212): régua = preço pago × PRECO; sem PRECO não há fallback no custo
    [[{ ...cAzul, custo: 5, piso: 18.39, modo_piso: 'preco_venda' as const }], 18.34], // amarelo
    [[{ ...cAzul, custo: 5, piso: 18.39, modo_piso: 'preco_venda' as const }], 18.39], // verde
    [[{ ...cAzul, piso: null, modo_piso: 'preco_venda' as const }], 40],               // indisponivel
    [[{ ...cAzul, piso: null, modo_piso: 'preco_venda' as const }], 5],                // vermelho (líquido < custo)
  ];
  it.each(casos)('caso %#', (projecao, preco) => {
    expect(semaforoNoPreco(projecao as unknown as CorProjetada[], preco)).toBe(semaforoNoPrecoBackend(projecao, preco));
  });

  it('cor de kit ⚪ (kit_*) trava a linha mesmo com outra cor verde — nunca adesão automática', () => {
    const kit = { ...semCadastro, motivo: 'kit_divergente' as const };
    expect(semaforoNoPreco([cAzul, kit] as unknown as CorProjetada[], 85)).toBe('indisponivel');
    expect(semaforoNoPrecoBackend([cAzul, kit], 85)).toBe('indisponivel');
  });
  it('cor sem PRECO (sem_preco_minimo) trava a linha em ⚪ nos dois lados (achado 5 da revisão final)', () => {
    const sem = { ...cAzul, variation_id: 9, piso: null, modo_piso: 'preco_venda' as const, motivo: 'sem_preco_minimo' as const };
    expect(semaforoNoPreco([cAzul, sem] as unknown as CorProjetada[], 85)).toBe('indisponivel');
    expect(semaforoNoPrecoBackend([cAzul, sem] as never, 85)).toBe('indisponivel');
  });
  it('🔴 primeiro: cor sem PRECO no prejuízo deixa a linha 🔴 nos dois lados (rodada 2, R2)', () => {
    const sem = { ...cAzul, variation_id: 9, custo: 80, piso: null, modo_piso: 'preco_venda' as const, motivo: 'sem_preco_minimo' as const };
    expect(semaforoNoPreco([cAzul, sem] as unknown as CorProjetada[], 85)).toBe('vermelho'); // 74,80 < custo 80
    expect(semaforoNoPrecoBackend([cAzul, sem] as never, 85)).toBe('vermelho');
    expect(semaforoNoPreco([cAzul, sem] as unknown as CorProjetada[], 95)).toBe('indisponivel'); // 83,60 ≥ 80: sem régua
    expect(semaforoNoPrecoBackend([cAzul, sem] as never, 95)).toBe('indisponivel');
  });
});

describe('operações de status (emenda 2026-10-04)', () => {
  it('inversa e revertíveis', () => {
    expect(inversa('pausar')).toBe('reativar');
    expect(inversa('reativar')).toBe('pausar');
    const itens = [{ ml_item_id: 'A', status: 'aplicado' as const }, { ml_item_id: 'B', status: 'ja_estava' as const }];
    expect(itensRevertiveis('pausar', itens)).toEqual(['A']); // ja_estava não fomos nós que mudamos
    expect(itensRevertiveis('aderir', itens)).toEqual(['A', 'B']); // regra antiga intacta
  });
  it('título por tipo', () => {
    expect(tituloOperacao({ acao: 'pausar', promocao_nome: null, promocao_id: null }, 47)).toBe('Pausar 47 anúncios');
    expect(tituloOperacao({ acao: 'reativar', promocao_nome: null, promocao_id: null }, 1)).toBe('Reativar 1 anúncio');
    expect(tituloOperacao({ acao: 'aderir', promocao_nome: '10.10', promocao_id: 'P1' }, 3)).toBe('Aderir à 10.10');
    expect(tituloOperacao({ acao: 'sair', promocao_nome: null, promocao_id: 'P1' }, 3)).toBe('Sair de P1');
  });
  it('N do título do reajuste conta só os incluídos', () => {
    const itens = [{ incluido: true }, { incluido: false }, { incluido: false }, { incluido: true }];
    expect(totalDoTitulo({ acao: 'reajustar', itens })).toBe(2);
    expect(totalDoTitulo({ acao: 'pausar', itens })).toBe(4);
  });
  it('quem não entra na seleção', () => {
    expect(motivoNaoSelecionavel({ status: 'ativo' })).toBeNull();
    expect(motivoNaoSelecionavel({ status: 'pausado' })).toBeNull();
    expect(motivoNaoSelecionavel({ status: 'ativo', ehKitVirtual: true })).toBe('Kit Virtual não entra em pausar/reativar em massa');
    expect(motivoNaoSelecionavel({ status: 'ativo', publicacaoIncompleta: true })).toBe('Publicação incompleta');
    expect(motivoNaoSelecionavel({ status: 'ativo', migracaoEmAndamento: true })).toBe('Migração para preço por variação em andamento');
    expect(motivoNaoSelecionavel({ status: 'moderado' })).toBe('Só anúncio ativo ou pausado');
    expect(motivoNaoSelecionavel({ status: undefined })).toBe('Só anúncio ativo ou pausado');
  });
  it('separa ativos e pausados', () => {
    expect(separarSelecao([{ mlItemId: 'A', status: 'ativo' }, { mlItemId: 'B', status: 'pausado' }, { mlItemId: 'C', status: 'moderado' }]))
      .toEqual({ ativos: ['A'], pausados: ['B'] });
  });
});

describe('reajuste de preço (I5)', () => {
  it('título: reajuste e reversão', () => {
    expect(tituloOperacao({ acao: 'reajustar', promocao_nome: null, promocao_id: null, origem_id: null }, 12)).toBe('Alterar preço de 12 anúncios');
    expect(tituloOperacao({ acao: 'reajustar', promocao_nome: null, promocao_id: null }, 1)).toBe('Alterar preço de 1 anúncio');
    expect(tituloOperacao({ acao: 'reajustar', promocao_nome: null, promocao_id: null, origem_id: 'OP0' }, 3)).toBe('Reverter reajuste de 3 anúncios');
    // origem_id não muda o título das outras ações
    expect(tituloOperacao({ acao: 'pausar', promocao_nome: null, promocao_id: null, origem_id: 'OP0' }, 2)).toBe('Pausar 2 anúncios');
  });
  it('inversa de reajustar é reajustar (Reverter = reajuste com origem)', () => {
    const r: 'reajustar' = inversa('reajustar');
    expect(r).toBe('reajustar');
  });
  it('revertíveis: só aplicado', () => {
    const itens = [
      { ml_item_id: 'A', status: 'aplicado' as const }, { ml_item_id: 'B', status: 'ja_estava' as const },
      { ml_item_id: 'C', status: 'mudou' as const }, { ml_item_id: 'D', status: 'rascunho' as const },
    ];
    expect(itensRevertiveis('reajustar', itens)).toEqual(['A']);
  });
});

describe('precisaRetomar', () => {
  const agora = Date.UTC(2026, 9, 4, 12, 0, 0);
  const iso = (msAtras: number) => new Date(agora - msAtras).toISOString();
  const reaj = { acao: 'reajustar', status: 'executando' };
  const it_ = (status: string, prox: string | null, atu: string) => ({ status, proxima_conferencia: prox, atualizado_em: atu });

  it('conferindo vencido há mais de 2 min ou enviando parado → retomar', () => {
    expect(precisaRetomar(reaj, [it_('conferindo', iso(3 * 60_000), iso(0))], agora)).toBe(true);
    expect(precisaRetomar(reaj, [it_('enviando', null, iso(3 * 60_000))], agora)).toBe(true);
  });
  it('dentro da folga, agendado no futuro ou terminal → não', () => {
    expect(precisaRetomar(reaj, [it_('conferindo', iso(30_000), iso(0))], agora)).toBe(false);
    expect(precisaRetomar(reaj, [it_('conferindo', iso(-60_000), iso(0))], agora)).toBe(false);
    expect(precisaRetomar(reaj, [it_('enviando', null, iso(60_000))], agora)).toBe(false);
    expect(precisaRetomar(reaj, [it_('aplicado', null, iso(9e6))], agora)).toBe(false);
  });
  describe('edição de atacado sem conclusão', () => {
    const entrada = (status: string) => ({ atacado_familias: [{ familia_id: 'f', status }] });
    const terminal = [it_('aplicado', null, iso(3 * 60_000)), it_('erro', null, iso(9e6))];
    it('entrada pendente com todos os itens encerrados → retomar, inclusive em operação concluída', () => {
      expect(precisaRetomar({ ...reaj, ...entrada('pendente') }, terminal, agora)).toBe(true);
      expect(precisaRetomar({ acao: 'reajustar', status: 'concluida', ...entrada('pendente') }, terminal, agora)).toBe(true);
    });
    it('execução normal não mostra o botão: item em andamento ou recém-encerrado', () => {
      expect(precisaRetomar({ ...reaj, ...entrada('pendente') }, [it_('pendente', null, iso(0))], agora)).toBe(false);
      expect(precisaRetomar({ ...reaj, ...entrada('pendente') }, [it_('conferindo', iso(-60_000), iso(0))], agora)).toBe(false);
      expect(precisaRetomar({ ...reaj, ...entrada('pendente') }, [it_('aplicado', null, iso(30_000))], agora)).toBe(false);
    });
    it('entrada resolvida, rascunho ou outra ação → não', () => {
      expect(precisaRetomar({ acao: 'reajustar', status: 'concluida', ...entrada('aplicado') }, terminal, agora)).toBe(false);
      expect(precisaRetomar({ ...reaj, ...entrada('nao_aplicado') }, terminal, agora)).toBe(false);
      expect(precisaRetomar({ acao: 'reajustar', status: 'rascunho', ...entrada('pendente') }, terminal, agora)).toBe(false);
      expect(precisaRetomar({ acao: 'pausar', status: 'concluida', ...entrada('pendente') }, terminal, agora)).toBe(false);
    });
  });
  it('só reajuste executando', () => {
    const parado = [it_('conferindo', iso(9e6), iso(9e6))];
    expect(precisaRetomar({ acao: 'reajustar', status: 'concluida' }, parado, agora)).toBe(false);
    expect(precisaRetomar({ acao: 'pausar', status: 'executando' }, parado, agora)).toBe(false);
  });
});
