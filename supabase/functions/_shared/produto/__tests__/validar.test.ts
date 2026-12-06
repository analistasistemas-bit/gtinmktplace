import { describe, it, expect } from 'vitest';
import { validarProdutoNovo, montarLinhasProduto, montarSugestaoDistribuicao, errosMarcaDaNota } from '../validar';
import type { ProdutoEntrada } from '../validar';

const valido: ProdutoEntrada = {
  nomePai: 'Camiseta básica',
  descricaoPai: 'Camiseta de algodão',
  unidade: 'UN',
  fornecedor: 'Fornecedor X',
  origem: 'nacional',
  chaveCadastro: '11111111-1111-1111-1111-111111111111',
  variacoes: [
    { nome: 'Azul', gtin: '7891234567895', preco: 49.9, custo: 20, estoqueInicial: 10 },
    { nome: 'Rosa', gtin: '7891234567901', preco: 49.9, custo: 20, estoqueInicial: 5 },
  ],
};

describe('validarProdutoNovo', () => {
  it('produto completo não tem erro', () => {
    expect(validarProdutoNovo(valido)).toEqual([]);
  });

  it('exige nomePai', () => {
    expect(validarProdutoNovo({ ...valido, nomePai: '' }).map((x) => x.campo)).toContain('nomePai');
  });

  it('exige ao menos uma variação', () => {
    expect(validarProdutoNovo({ ...valido, variacoes: [] }).map((x) => x.campo)).toContain('variacoes');
  });

  it('exige preço positivo', () => {
    expect(validarProdutoNovo({ ...valido, variacoes: [{ preco: 0 }] })
      .map((x) => x.campo)).toContain('variacoes[0].preco');
    expect(validarProdutoNovo({ ...valido, variacoes: [{ preco: -1 }] })
      .map((x) => x.campo)).toContain('variacoes[0].preco');
  });

  it('custo informado tem que ser positivo — zero é erro, ausente não é', () => {
    expect(validarProdutoNovo({ ...valido, variacoes: [{ preco: 10, custo: 0 }] })
      .map((x) => x.campo)).toContain('variacoes[0].custo');
    expect(validarProdutoNovo({ ...valido, variacoes: [{ preco: 10, custo: null }] }))
      .toEqual([]);
  });

  it('estoque inicial negativo é erro', () => {
    expect(validarProdutoNovo({ ...valido, variacoes: [{ preco: 10, estoqueInicial: -1 }] })
      .map((x) => x.campo)).toContain('variacoes[0].estoqueInicial');
  });

  // Idempotência da submissão (spec 2026-07-31, D-9): sem chave válida, um retry duplica o
  // produto e o estoque inicial — o código é gerado, então os guards de duplicata não pegam.
  it('exige chaveCadastro em formato UUID', () => {
    expect(validarProdutoNovo({ ...valido, chaveCadastro: '' }).map((x) => x.campo))
      .toContain('chaveCadastro');
    expect(validarProdutoNovo({ ...valido, chaveCadastro: 'nao-uuid' }).map((x) => x.campo))
      .toContain('chaveCadastro');
  });

  // ADR-0055: familias.origem é NOT NULL com DEFAULT 'nacional'. Sem esta trava, um cliente
  // que omitisse o campo gravaria o produto como nacional em silêncio e pagaria a alíquota
  // errada — exatamente o incidente de 2026-07-14 do ingest-lote.
  it('origem ausente FALHA em vez de virar nacional por default', () => {
    const { origem: _omitida, ...semOrigem } = valido;
    expect(validarProdutoNovo(semOrigem as ProdutoEntrada).map((x) => x.campo)).toContain('origem');
  });

  it('origem inválida FALHA', () => {
    expect(validarProdutoNovo({ ...valido, origem: 'NACIONAL' as unknown as 'nacional' })
      .map((x) => x.campo)).toContain('origem');
  });

  it('importado é origem válida', () => {
    expect(validarProdutoNovo({ ...valido, origem: 'importado' })).toEqual([]);
  });
});

describe('montarLinhasProduto', () => {
  const ctx = {
    loteId: 'lote-1', userId: 'user-1', orgId: 'org-1',
    codigoPai: '09912345', codigos: ['09912346', '09912347'],
    chaveCadastro: '11111111-1111-1111-1111-111111111111',
  };

  // ADR-0188 (emenda 2026-11-07): a marca preenchida no cadastro vai para a família em qualquer org;
  // vazia, a coluna é omitida e o trigger `familias_marca_default` decide (marca da org, ou null fora dela).
  it('marca preenchida vai para a família', () => {
    expect(montarLinhasProduto({ ...valido, marca: ' Lacoste ' }, ctx).familia.marca).toBe('Lacoste');
  });
  it('sem marca (ou só espaços, ou front antigo) a coluna é omitida — o banco decide', () => {
    expect(montarLinhasProduto({ ...valido, marca: '  ' }, ctx).familia).not.toHaveProperty('marca');
    expect(montarLinhasProduto(valido, ctx).familia).not.toHaveProperty('marca');
  });

  it('família nasce como CREATE e pendente', () => {
    const { familia } = montarLinhasProduto(valido, ctx);
    expect(familia.operacao).toBe('CREATE');
    expect(familia.status).toBe('pendente');
    expect(familia.lote_id).toBe('lote-1');
    expect(familia.org_id).toBe('org-1');
    expect(familia.codigo_pai).toBe('09912345');
    expect(familia.chave_cadastro).toBe('11111111-1111-1111-1111-111111111111');
  });

  it('GTIN inválido (quantidade digitada na aba GTIN) grava vazio; válido fica', () => {
    const p = { ...valido, variacoes: [{ ...valido.variacoes[0], gtin: '2' }, valido.variacoes[1]] };
    const { variacoes } = montarLinhasProduto(p, ctx);
    expect(variacoes[0].gtin).toBeNull();
    expect(variacoes[1].gtin).toBe('7891234567901');
  });

  it('grava a origem informada, nunca o default da coluna', () => {
    expect(montarLinhasProduto({ ...valido, origem: 'importado' }, ctx).familia.origem).toBe('importado');
    expect(montarLinhasProduto(valido, ctx).familia.origem).toBe('nacional');
  });

  it('estoque das variações nasce ZERO — quem soma é registrar_entrada', () => {
    const { variacoes } = montarLinhasProduto(valido, ctx);
    expect(variacoes.every((v) => v.estoque === 0)).toBe(true);
  });

  it('uma linha por variação, com org_id, user_id e código gerado propagados', () => {
    const { variacoes } = montarLinhasProduto(valido, ctx);
    expect(variacoes).toHaveLength(2);
    expect(variacoes.every((v) => v.org_id === 'org-1' && v.user_id === 'user-1')).toBe(true);
    expect(variacoes.map((v) => v.codigo)).toEqual(['09912346', '09912347']);
  });

  it('trima os textos', () => {
    const { familia } = montarLinhasProduto({ ...valido, nomePai: '  Camiseta básica  ' }, ctx);
    expect(familia.nome_pai).toBe('Camiseta básica');
  });

  // Fixa o comportamento: `preco` grava CRU, sem arredondar aqui. O Postgres parseia o texto
  // decimal do JSON e arredonda para numeric(12,2) na escrita — arredondar de novo neste ponto
  // (Step 3b, revertido) era desnecessário e um `?? 0`/`!` sobre entrada inválida gravaria
  // R$ 0,00 em silêncio (achado de revisão, Task 4b fix round 1). Não reintroduzir.
  it('grava preco exatamente como recebido, sem arredondar — quem arredonda é o Postgres (numeric(12,2))', () => {
    const { variacoes } = montarLinhasProduto(
      { ...valido, variacoes: [{ ...valido.variacoes[0], preco: 1.005 }] }, ctx,
    );
    expect(variacoes[0].preco).toBe(1.005);
  });

  // Cadastro manual: o operador digitou "Invisível" no campo "Cor / nome" e a cor chegava
  // NULA na Revisão — o process-familia tenta adivinhar a partir do nome (dicionário não
  // cobre "invisível"/"incolor"/"transparente") e o Vision nunca roda neste fluxo (a foto só
  // chega na etapa 2, depois do enfileiramento). Quando o campo vem preenchido, o operador
  // informou a cor explicitamente — grava em `nome` (como hoje) E em `cor`, com
  // `cor_origem: 'manual'`. `process-familia/index.ts` respeita `if (v.cor) return v`.
  it('campo "Cor / nome" preenchido grava nome E cor iguais, com cor_origem manual', () => {
    const { variacoes } = montarLinhasProduto(
      { ...valido, variacoes: [{ ...valido.variacoes[0], nome: 'Invisível' }] }, ctx,
    );
    expect(variacoes[0].nome).toBe('Invisível');
    expect(variacoes[0].cor).toBe('Invisível');
    expect(variacoes[0].cor_origem).toBe('manual');
  });

  it('campo "Cor / nome" vazio/espaços/ausente mantém nome e cor null, sem forçar cor_origem', () => {
    for (const nome of ['', '   ', undefined]) {
      const { variacoes } = montarLinhasProduto(
        { ...valido, variacoes: [{ ...valido.variacoes[0], nome }] }, ctx,
      );
      expect(variacoes[0].nome).toBeNull();
      expect(variacoes[0].cor).toBeNull();
      expect(variacoes[0].cor_origem).toBeUndefined();
    }
  });
});

// ADR-0181 D-4: produto cadastrado a partir da nota nasce com saldo 0 — o saldo vem só da nota.
describe('origemNota (ADR-0181 D-4)', () => {
  const ctx = {
    loteId: 'lote-1', userId: 'user-1', orgId: 'org-1',
    codigoPai: '09912345', codigos: ['09912346', '09912347'],
    chaveCadastro: '11111111-1111-1111-1111-111111111111',
  };

  it('origemNota recusa estoqueInicial > 0', () => {
    const r = validarProdutoNovo({ ...valido, origemNota: true,
      variacoes: [{ ...valido.variacoes[0], estoqueInicial: 5 }] });
    expect(r).toContainEqual({ campo: 'variacoes[0].estoqueInicial', mensagem: 'Na importação por nota o saldo entra pela nota.' });
  });

  it('origemNota sem estoque inicial (ausente ou 0) é válido', () => {
    expect(validarProdutoNovo({ ...valido, origemNota: true, marca: 'Eucerin',
      variacoes: [{ ...valido.variacoes[0], estoqueInicial: undefined }, { ...valido.variacoes[1], estoqueInicial: 0 }] }))
      .toEqual([]);
  });

  it('montarLinhasProduto grava origem_cadastro=nota só com origemNota', () => {
    expect(montarLinhasProduto({ ...valido, origemNota: true }, ctx).familia.origem_cadastro).toBe('nota');
    expect(montarLinhasProduto(valido, ctx).familia).not.toHaveProperty('origem_cadastro');
  });
});

describe('grade e gênero (ADR-0182)', () => {
  const com = (gradeTamanho: ProdutoEntrada['gradeTamanho'], genero: ProdutoEntrada['genero'], tamanho = '34'): ProdutoEntrada => ({
    ...valido, gradeTamanho, genero,
    variacoes: [{ nome: 'Azul', tamanho, preco: 10 }],
  });
  const ctx = {
    loteId: 'l', userId: 'u', orgId: 'o', codigoPai: '1', codigos: ['2'],
    chaveCadastro: '11111111-1111-1111-1111-111111111111',
  };

  it('infantil + meninos ok; calça + meninos e infantil + masculino erram em genero', () => {
    expect(validarProdutoNovo(com('infantil', 'meninos', '4'))).toEqual([]);
    expect(validarProdutoNovo(com('calca', 'meninos')).map((e) => e.campo)).toEqual(['genero']);
    expect(validarProdutoNovo(com('infantil', 'masculino', '4')).map((e) => e.campo)).toEqual(['genero']);
  });

  it('ADR-0220: Único só adulto; meia por idade só infantil', () => {
    expect(validarProdutoNovo(com('unico', 'feminino', 'Único'))).toEqual([]);
    expect(validarProdutoNovo(com('unico', 'meninas', 'Único')).map((e) => e.campo)).toEqual(['genero']);
    expect(validarProdutoNovo(com('meia_idade', 'meninos', '2 a 4 anos'))).toEqual([]);
    expect(validarProdutoNovo(com('meia_idade', 'masculino', '2 a 4 anos')).map((e) => e.campo)).toEqual(['genero']);
  });

  it('gênero inventado erra e a mensagem lista as opções da grade', () => {
    const e = validarProdutoNovo(com('infantil', 'xyz' as never, '4'));
    expect(e[0].mensagem).toMatch(/meninos, meninas, sem_genero_infantil/);
  });

  it('montarLinhasProduto grava grade_tamanho efetiva; sem tamanho grava null', () => {
    expect(montarLinhasProduto(com('infantil', 'meninas', '4'), ctx).familia.grade_tamanho).toBe('infantil');
    expect(montarLinhasProduto(com(undefined, 'masculino', 'P'), ctx).familia.grade_tamanho).toBe('letras');
    expect(montarLinhasProduto(valido, ctx).familia.grade_tamanho).toBeNull();
  });
});

// Emenda ADR-0188 (2026-11-07): o emitente da nota é revendedor — cair no fornecedor publicava a
// drogaria como BRAND/MANUFACTURER e o ML bloqueou o anúncio. Cadastro pela nota exige a marca.
// Fora de `validarProdutoNovo` de propósito: a edge só cobra na CRIAÇÃO, depois do lookup da chave —
// o retry de uma família já gravada (front antigo sem o campo) precisa recuperar, não virar 400.
describe('errosMarcaDaNota', () => {
  const daNota = { ...valido, origemNota: true };
  it('nota sem marca FALHA', () => {
    expect(errosMarcaDaNota(daNota).map((x) => x.campo)).toEqual(['marca']);
    expect(errosMarcaDaNota({ ...daNota, marca: '  ' }).map((x) => x.campo)).toEqual(['marca']);
  });
  it('nota com marca é válida', () => {
    expect(errosMarcaDaNota({ ...daNota, marca: 'Eucerin' })).toEqual([]);
  });
  it('cadastro manual não exige marca', () => {
    expect(errosMarcaDaNota(valido)).toEqual([]);
  });
});

describe('refNota (ADR-0181 emenda)', () => {
  const ref = (n: number) => `nfe:${'1'.repeat(44)}:${n}`;
  const ctx = {
    loteId: 'lote-1', userId: 'user-1', orgId: 'org-1',
    codigoPai: '09912345', codigos: ['09912346', '09912347'],
    chaveCadastro: '11111111-1111-1111-1111-111111111111',
  };

  it('origemNota + refNota válida: sem erro', () => {
    expect(validarProdutoNovo({ ...valido, origemNota: true, marca: 'Eucerin', refNota: ref(2),
      variacoes: valido.variacoes.map((v) => ({ ...v, estoqueInicial: undefined })) })).toEqual([]);
  });
  it('refNota sem origemNota: erro no campo refNota', () => {
    expect(validarProdutoNovo({ ...valido, refNota: ref(2) }).map((e) => e.campo)).toContain('refNota');
  });
  it('origemNota truthy não-booleano ("false", 1, {}) com refNota: erro no campo refNota', () => {
    for (const o of ['false', 1, {}]) {
      const r = validarProdutoNovo({ ...valido, origemNota: o as unknown as boolean, refNota: ref(2) });
      expect(r.map((e) => e.campo)).toContain('refNota');
    }
  });
  it('refNota malformada: erro no campo refNota', () => {
    expect(validarProdutoNovo({ ...valido, origemNota: true, refNota: 'nfe:123:2' }).map((e) => e.campo)).toContain('refNota');
  });
  it('montarLinhasProduto grava mudanca_estrutural só com refNota', () => {
    const com = montarLinhasProduto({ ...valido, origemNota: true, refNota: ref(2) }, ctx).familia;
    expect(com.mudanca_estrutural).toEqual({ refNota: ref(2) });
    expect('mudanca_estrutural' in montarLinhasProduto(valido, ctx).familia).toBe(false);
  });
});

describe('quantidadeNota / fatorNota (sugestão de distribuição, ADR-0181 emenda 2026-10-17)', () => {
  const ref = (n: number) => `nfe:${'1'.repeat(44)}:${n}`;
  const semEstoque = valido.variacoes.map((v) => ({ ...v, estoqueInicial: undefined }));
  const daNota = (quantidades: Array<number | undefined>, extra: Partial<ProdutoEntrada> = {}): ProdutoEntrada => ({
    ...valido, origemNota: true, marca: 'Eucerin', refNota: ref(2), fatorNota: 1,
    variacoes: semEstoque.map((v, i) => ({ ...v, quantidadeNota: quantidades[i] })),
    ...extra,
  });
  const campos = (p: ProdutoEntrada) => validarProdutoNovo(p).map((e) => e.campo);

  it('origemNota + refNota + fator + quantidades inteiras ≥ 0: sem erro', () => {
    expect(validarProdutoNovo(daNota([5, 0]))).toEqual([]);
    expect(validarProdutoNovo(daNota([5, 0], { fatorNota: 12 }))).toEqual([]);
  });
  it('quantidadeNota sem origemNota (ou sem refNota): erro', () => {
    expect(campos({ ...valido, variacoes: semEstoque.map((v) => ({ ...v, quantidadeNota: 1 })) }))
      .toContain('variacoes[0].quantidadeNota');
    expect(campos(daNota([1, 0], { refNota: undefined }))).toContain('variacoes[0].quantidadeNota');
  });
  it('quantidadeNota negativa ou fracionária: erro', () => {
    expect(campos(daNota([-1, 0]))).toContain('variacoes[0].quantidadeNota');
    expect(campos(daNota([0, 1.5]))).toContain('variacoes[1].quantidadeNota');
  });
  it('fatorNota inválido (0, fração, sem origemNota): erro', () => {
    expect(campos(daNota([1, 0], { fatorNota: 0 }))).toContain('fatorNota');
    expect(campos(daNota([1, 0], { fatorNota: 1.5 }))).toContain('fatorNota');
    expect(campos({ ...valido, fatorNota: 1 })).toContain('fatorNota');
  });
  it('quantidade > 0 sem fatorNota: erro (a sugestão não teria fator)', () => {
    expect(campos(daNota([1, 0], { fatorNota: undefined }))).toContain('fatorNota');
  });

  describe('montarSugestaoDistribuicao', () => {
    it('associa por posição do payload aos códigos gerados e guarda só quantidade > 0', () => {
      const base = daNota([5, 0], { fatorNota: 12 });
      const p = { ...base, variacoes: [...base.variacoes, { preco: 10, quantidadeNota: 3 }] };
      expect(montarSugestaoDistribuicao(p, ['A', 'B', 'C']))
        .toEqual({ fator: 12, linhas: [{ codigo: 'A', quantidade: 5 }, { codigo: 'C', quantidade: 3 }] });
    });
    it('sem quantidade positiva (ou sem fator): null', () => {
      expect(montarSugestaoDistribuicao(daNota([0, 0]), ['A', 'B'])).toBeNull();
      expect(montarSugestaoDistribuicao(daNota([undefined, undefined], { fatorNota: undefined }), ['A', 'B'])).toBeNull();
    });
  });

  it('montarLinhasProduto grava a sugestão em mudanca_estrutural; sem quantidades fica só refNota', () => {
    const ctx = {
      loteId: 'lote-1', userId: 'user-1', orgId: 'org-1',
      codigoPai: '09912345', codigos: ['09912346', '09912347'],
      chaveCadastro: '11111111-1111-1111-1111-111111111111',
    };
    const { familia, variacoes } = montarLinhasProduto(daNota([4, 2], { fatorNota: 6 }), ctx);
    expect(familia.mudanca_estrutural).toEqual({
      refNota: ref(2),
      sugestaoDistribuicao: { fator: 6, linhas: [{ codigo: '09912346', quantidade: 4 }, { codigo: '09912347', quantidade: 2 }] },
    });
    // Nunca vira estoque (D-4): o SKU nasce com 0 e não existe coluna de quantidade da nota.
    expect(variacoes.map((v) => v.estoque)).toEqual([0, 0]);
    expect(variacoes.some((v) => 'quantidadeNota' in v || 'quantidade_nota' in v)).toBe(false);
    expect(montarLinhasProduto(daNota([0, 0]), ctx).familia.mudanca_estrutural).toEqual({ refNota: ref(2) });
  });
});
