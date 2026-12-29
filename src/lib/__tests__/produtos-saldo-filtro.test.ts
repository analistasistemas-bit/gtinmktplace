import { describe, expect, it } from 'vitest';
import { canaisEfetivos, produtoFiscalPendente, produtoPublicado } from '../produtos-saldo-filtro';
import { casaBuscaEstoque, casaProdutoEstoque, ordenarProdutos, type OrdemEstoque, type SituacaoEstoque } from '../estoque-url';
import { normalizarParaBusca } from '../texto';
import type { ProdutoEstoqueResumo } from '../produtos-saldo';

function produto(over: Partial<ProdutoEstoqueResumo> = {}): ProdutoEstoqueResumo {
  return {
    codigoPai: '00000001', nomePai: 'Protetor Solar', descricaoPai: null,
    capaStoragePath: null, capaMlPictureId: null, fornecedor: 'Eucerin', unidade: 'UN',
    origem: 'nacional', mlItemId: null, criadoEm: '2026-08-01T10:00:00Z',
    saldoTotal: 20, qtdSkus: 1, skuUnico: '00000002',
    gtins: ['4005800241901'], codigos: ['00000002'], cores: ['incolor'], nomes: [], temTamanho: false,
    ...over,
  };
}

type FiltroEstoque = 'todos' | SituacaoEstoque;
// Ponte da API antiga (filtro excludente) para a da F2: busca + Situação de um valor + ordenação.
function filtrarProdutos(lista: ProdutoEstoqueResumo[], o: {
  termo: string; filtro: FiltroEstoque; ordem: OrdemEstoque; canaisPorProduto: Map<string, string[]> | undefined; regimeOrg?: 'simples' | 'normal';
}) {
  const ctx = { canais: o.canaisPorProduto, regimeOrg: o.regimeOrg, fiscal: true, divergentes: undefined };
  const e = { filtros: { situacao: o.filtro === 'todos' ? null : { valores: [o.filtro] } }, ord: o.ordem };
  const q = normalizarParaBusca(o.termo);
  return ordenarProdutos(lista.filter((p) => casaBuscaEstoque(p, q) && casaProdutoEstoque(p, e, ctx)), o.ordem);
}
const base = { filtro: 'todos' as FiltroEstoque, ordem: 'nome' as OrdemEstoque, canaisPorProduto: new Map() as Map<string, string[]> | undefined };

describe('filtrarProdutos — busca', () => {
  it('acha pelo GTIN da variação', () => {
    expect(filtrarProdutos([produto()], { ...base, termo: '4005800241901' })).toHaveLength(1);
  });

  it('acha pelo fornecedor', () => {
    expect(filtrarProdutos([produto()], { ...base, termo: 'eucerin' })).toHaveLength(1);
  });

  it('acha pela cor da variação', () => {
    expect(filtrarProdutos([produto()], { ...base, termo: 'incolor' })).toHaveLength(1);
  });

  it('acha pelo nome da variação', () => {
    const p = produto({ nomes: ['Protetor FPS 50+'] });
    expect(filtrarProdutos([p], { ...base, termo: 'fps 50' })).toHaveLength(1);
  });

  it('ignora acento e caixa', () => {
    const p = produto({ nomePai: 'Loção Hidratante' });
    expect(filtrarProdutos([p], { ...base, termo: 'LOCAO' })).toHaveLength(1);
  });

  it('não acha o que não existe', () => {
    expect(filtrarProdutos([produto()], { ...base, termo: 'inexistente' })).toHaveLength(0);
  });
});

describe('filtrarProdutos — sem-estoque', () => {
  it('inclui saldo zero E saldo negativo', () => {
    const lista = [produto({ saldoTotal: 0 }), produto({ codigoPai: 'X', saldoTotal: -3 }), produto({ codigoPai: 'Y', saldoTotal: 5 })];
    const r = filtrarProdutos(lista, { ...base, termo: '', filtro: 'sem-estoque' });
    expect(r.map((p) => p.saldoTotal).sort()).toEqual([-3, 0]);
  });
});

describe('filtrarProdutos — nao-publicado', () => {
  const semCanal = produto();

  it('exclui quem tem canal no espelho', () => {
    const canais = new Map([['00000001', ['mercado_livre']]]);
    const r = filtrarProdutos([semCanal], { ...base, termo: '', filtro: 'nao-publicado', canaisPorProduto: canais });
    expect(r).toHaveLength(0);
  });

  it('inclui quem não tem canal nem ml_item_id', () => {
    const r = filtrarProdutos([semCanal], { ...base, termo: '', filtro: 'nao-publicado' });
    expect(r).toHaveLength(1);
  });

  // A guarda do defeito mais grave da spec (§3.4): anuncios_externos é espelho best-effort.
  it('NÃO marca como não publicado quem tem ml_item_id mas não tem linha no espelho', () => {
    const p = produto({ mlItemId: 'MLB123' });
    const r = filtrarProdutos([p], { ...base, termo: '', filtro: 'nao-publicado' });
    expect(r).toHaveLength(0);
  });

  // F2 (ADR-0219): sem canais o filtro fica suspenso (lista inteira) — nunca classifica o catálogo como não publicado.
  it('com canaisPorProduto undefined o filtro fica suspenso e ninguém é marcado não publicado', () => {
    const r = filtrarProdutos([semCanal], { ...base, termo: '', filtro: 'nao-publicado', canaisPorProduto: undefined });
    expect(r).toHaveLength(1);
    expect(produtoPublicado(semCanal, undefined)).toBe(true);
  });
});

// M-3: o badge de canal usava só o espelho `anuncios_externos`, que pode estar furado — produto
// com ml_item_id preenchido mas sem linha no espelho não mostrava NENHUM badge, mesmo publicado.
describe('canaisEfetivos', () => {
  it('inclui mercado_livre por ml_item_id mesmo sem entrada no espelho', () => {
    const p = produto({ mlItemId: 'MLB123' });
    expect(canaisEfetivos(p, new Map())).toEqual(['mercado_livre']);
  });

  it('inclui mercado_livre por ml_item_id mesmo com mapa de canais undefined', () => {
    const p = produto({ mlItemId: 'MLB123' });
    expect(canaisEfetivos(p, undefined)).toEqual(['mercado_livre']);
  });

  it('não duplica mercado_livre quando já está no espelho', () => {
    const p = produto({ mlItemId: 'MLB123' });
    const canais = new Map([['00000001', ['mercado_livre']]]);
    expect(canaisEfetivos(p, canais)).toEqual(['mercado_livre']);
  });

  it('sem ml_item_id, devolve só o que está no espelho', () => {
    const p = produto();
    expect(canaisEfetivos(p, new Map())).toEqual([]);
  });
});

// Fix round 1 (I1): o filtro passou a espelhar o gate real (`fiscalIncompleto`/`produtoFiscalPendente`),
// não só 4 campos null — precisa do regime da org (`regimeOrg`), como o gate da edge.
const FISCAL_OK = {
  ncm: '39269090', cest: null, origemNfe: 0, fci: null,
  tributacaoIcms: '102', tributacaoIcmsRegime: 'simples' as const, canInvoice: true,
};

describe('filtrarProdutos — fiscal-pendente (ADR-0135 D-9)', () => {
  it('produto sem ncm aparece em fiscal-pendente e em todos', () => {
    const pendente = produto({ ...FISCAL_OK, ncm: null });
    const opts = { ...base, termo: '', filtro: 'fiscal-pendente' as FiltroEstoque, regimeOrg: 'simples' as const };
    expect(filtrarProdutos([pendente], opts)).toHaveLength(1);
    expect(filtrarProdutos([pendente], { ...opts, filtro: 'todos' })).toHaveLength(1);
  });

  it('produto com fiscal completo não aparece em fiscal-pendente', () => {
    const completo = produto({ ...FISCAL_OK });
    expect(filtrarProdutos([completo], {
      ...base, termo: '', filtro: 'fiscal-pendente', regimeOrg: 'simples',
    })).toHaveLength(0);
  });

  it('ncmVigente === false (NCM inexistente/vencido) marca pendente mesmo com o resto completo', () => {
    const vencido = produto({ ...FISCAL_OK, ncmVigente: false });
    expect(filtrarProdutos([vencido], {
      ...base, termo: '', filtro: 'fiscal-pendente', regimeOrg: 'simples',
    })).toHaveLength(1);
    // true e null (sem NCM é coberto pela regra de campos) não adicionam pendência.
    expect(filtrarProdutos([produto({ ...FISCAL_OK, ncmVigente: true })], {
      ...base, termo: '', filtro: 'fiscal-pendente', regimeOrg: 'simples',
    })).toHaveLength(0);
  });

  // F2 (ADR-0219): regime carregando suspende o filtro (lista inteira) e não marca ninguém pendente.
  it('sem regimeOrg (ainda não carregou) suspende o filtro e não marca ninguém como pendente', () => {
    const semNcm = produto({ ...FISCAL_OK, ncm: null });
    expect(filtrarProdutos([semNcm], {
      ...base, termo: '', filtro: 'fiscal-pendente', regimeOrg: undefined,
    })).toHaveLength(1);
    expect(produtoFiscalPendente(semNcm, undefined)).toBe(false);
  });

  it('can_invoice === false marca pendente mesmo com o cadastro fiscal completo', () => {
    const semCanInvoice = produto({ ...FISCAL_OK, canInvoice: false });
    expect(filtrarProdutos([semCanInvoice], {
      ...base, termo: '', filtro: 'fiscal-pendente', regimeOrg: 'simples',
    })).toHaveLength(1);
  });

  // Ruling do controller: o filtro anterior via só ncm/origem_nfe/tributacao_icms/can_invoice —
  // deixava passar por "OK" um cadastro que o gate real (unidade, origem×origem_nfe, fci, regime)
  // reprovaria. `produtoFiscalPendente` cobre os mesmos casos que `fiscalIncompleto`.
  it('unidade fora do vocabulário fiscal marca pendente mesmo com ncm/csosn preenchidos', () => {
    const unidadeInvalida = produto({ ...FISCAL_OK, unidade: 'PACOTE' });
    expect(filtrarProdutos([unidadeInvalida], {
      ...base, termo: '', filtro: 'fiscal-pendente', regimeOrg: 'simples',
    })).toHaveLength(1);
  });

  it('origem_nfe incoerente com origem marca pendente', () => {
    // origem_nfe 1 (estrangeira) com origem 'nacional' — combinação inválida (ADR-0135 D-5).
    const incoerente = produto({ ...FISCAL_OK, origemNfe: 1, origem: 'nacional' });
    expect(filtrarProdutos([incoerente], {
      ...base, termo: '', filtro: 'fiscal-pendente', regimeOrg: 'simples',
    })).toHaveLength(1);
  });

  it('regime divergente do gravado marca pendente', () => {
    const regimeDivergente = produto({ ...FISCAL_OK, tributacaoIcmsRegime: 'normal' });
    expect(filtrarProdutos([regimeDivergente], {
      ...base, termo: '', filtro: 'fiscal-pendente', regimeOrg: 'simples',
    })).toHaveLength(1);
  });
});

describe('filtrarProdutos — ordenação', () => {
  const a = produto({ codigoPai: 'A', nomePai: 'Zinco', saldoTotal: 1, criadoEm: '2026-01-01T00:00:00Z' });
  const b = produto({ codigoPai: 'B', nomePai: 'Abacate', saldoTotal: 9, criadoEm: '2026-08-01T00:00:00Z' });

  it('nome ordena alfabeticamente em pt-BR', () => {
    expect(filtrarProdutos([a, b], { ...base, termo: '', ordem: 'nome' }).map((p) => p.nomePai)).toEqual(['Abacate', 'Zinco']);
  });

  it('saldo põe o menor saldo primeiro', () => {
    expect(filtrarProdutos([b, a], { ...base, termo: '', ordem: 'saldo' }).map((p) => p.saldoTotal)).toEqual([1, 9]);
  });

  it('recente põe o mais novo primeiro', () => {
    expect(filtrarProdutos([a, b], { ...base, termo: '', ordem: 'recente' }).map((p) => p.codigoPai)).toEqual(['B', 'A']);
  });
});
