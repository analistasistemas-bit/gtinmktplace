import { describe, it, expect } from 'vitest';
import {
  limiteModelo, errosModelo, limparModelo, tituloSemMarca, gerarModeloBusca, aplicarModelo,
  alternarBusca, estadoBusca, modeloParaPublicar, resolverModeloDaFamilia,
} from '../modelo-busca';
import type { AtributoSchema } from '../schema';

const A = (o: Partial<AtributoSchema> & { id: string }): AtributoSchema => ({
  nome: o.id, required: false, conditionalRequired: false, valueType: 'string', valores: [], allowedUnits: [], tags: [], ...o,
});

const ctx = { titulo: 'Fita Natalina Aramada Búfalo 6,3cm X 9,14m Luxo', marcas: ['Búfalo', null, 'Avil'], max: 60 };

describe('limiteModelo (decisão 7: schema vence)', () => {
  it('MODEL texto livre editável → 60', () => {
    expect(limiteModelo([A({ id: 'MODEL' })])).toBe(60);
  });
  it('value_max_length menor que 60 vence', () => {
    expect(limiteModelo([A({ id: 'MODEL', maxLength: 40 })])).toBe(40);
  });
  it('sem MODEL, lista fechada, hidden, read_only ou fixed → null (não preenche)', () => {
    expect(limiteModelo([A({ id: 'BRAND' })])).toBeNull();
    expect(limiteModelo([A({ id: 'MODEL', valores: [{ id: '1', nome: 'X' }] })])).toBeNull();
    expect(limiteModelo([A({ id: 'MODEL', valueType: 'list' })])).toBeNull();
    for (const t of ['hidden', 'read_only', 'fixed']) expect(limiteModelo([A({ id: 'MODEL', tags: [t] })])).toBeNull();
  });
});

describe('errosModelo (regras do texto)', () => {
  it('válido', () => {
    expect(errosModelo('Laço Árvore Guirlanda Enfeite', ctx)).toEqual([]);
  });
  it('palavra do título (sem acento/caixa)', () => {
    expect(errosModelo('Laço Arvore Aramada Enfeite', ctx)).toContain("'Aramada' já está no título");
  });
  it('marca', () => {
    expect(errosModelo('Laço Árvore Avil Enfeite', ctx)).toContain("Remova 'Avil': marca vai no campo Marca");
  });
  it('cor e medida', () => {
    const e = errosModelo('Laço Vermelho Árvore 6cm', ctx);
    expect(e).toContain("Remova 'Vermelho': cor fica na variação");
    expect(e).toContain("Remova '6cm': medida não entra no modelo");
  });
  it('mínimo e máximo de termos (preposição não conta)', () => {
    expect(errosModelo('Laço de Árvore', ctx)).toContain('Mínimo 3 termos');
    expect(errosModelo('Laço Árvore Guirlanda Enfeite Decoração Presente', ctx)).toContain('Máximo 5 termos');
    expect(errosModelo('Laço para Árvore de Enfeite', ctx)).toEqual([]);
  });
  it('limite de caracteres', () => {
    expect(errosModelo('Laço Árvore Guirlanda', { ...ctx, max: 10 })).toContain('Máximo 10 caracteres');
  });
  it('termo repetido não conta duas vezes (revisão Codex)', () => {
    expect(errosModelo('Festa Festa Festa', ctx)).toEqual(["Termo repetido: 'Festa'", 'Mínimo 3 termos']);
  });
  it('palavra dentro de termo com hífen do título conta como título (Anti-Idade)', () => {
    const c = { ...ctx, titulo: 'Sérum Anti-Idade Facial 30ml' };
    expect(errosModelo('Idade Rugas Pele', c)).toContain("'Idade' já está no título");
    expect(errosModelo('Anti-Rugas Pele Noite', c)).toContain("'Anti-Rugas' já está no título");
  });
  it('marca com apóstrofo (L’Oréal) é reconhecida', () => {
    const c = { ...ctx, titulo: 'Shampoo L’Oréal Elseve 400ml', marcas: ["L'Oréal"] };
    expect(errosModelo('Cabelo L’Oréal Brilho', c)).toContain("Remova 'L’Oréal': marca vai no campo Marca");
    expect(tituloSemMarca(c.titulo, c.marcas, 60)).toBe('Shampoo Elseve 400ml');
  });
  it('vazio', () => {
    expect(errosModelo('   ', ctx)).toEqual(['Informe os termos de busca']);
  });
});

describe('limparModelo', () => {
  it("artigos 'as', 'os', 'no', 'ao' são ligação: minúscula e não contam como termo", () => {
    expect(limparModelo('Corporal para Lavar As Mãos', { titulo: 'Sabonete Líquido', marcas: [], max: 60 }))
      .toBe('Corporal para Lavar as Mãos');
    expect(errosModelo('Lavar As Mãos', { titulo: 'Sabonete', marcas: [], max: 60 })).toContain('Mínimo 3 termos');
  });
  it('tira proibidas, duplicadas, pontuação e corta em 5 termos', () => {
    expect(limparModelo('laço, árvore, Aramada, Avil, vermelho, 6cm, laço, guirlanda, enfeite, decoração, presente', ctx))
      .toBe('Laço Árvore Guirlanda Enfeite Decoração');
  });
  it('não deixa preposição sobrando na ponta', () => {
    expect(limparModelo('Laço para Árvore de Aramada', ctx)).toBe('Laço para Árvore');
  });
});

describe('tituloSemMarca (degrau 3)', () => {
  it('remove a marca e respeita o limite em palavra inteira', () => {
    expect(tituloSemMarca(ctx.titulo, ctx.marcas, 60)).toBe('Fita Natalina Aramada 6,3cm X 9,14m Luxo');
    expect(tituloSemMarca(ctx.titulo, ctx.marcas, 22)).toBe('Fita Natalina Aramada');
  });
});

describe('gerarModeloBusca (cascata, decisão 6)', () => {
  const input = { nome: 'ART P/FES FITA ARM', descricao: 'fita para laço', titulo: ctx.titulo, buscas: ['laco arvore natal', 'fita cetim'] };
  it('degrau 1: buscas + IA', async () => {
    const llm = async () => JSON.stringify({ modelo: 'Laço Árvore Guirlanda Enfeite', buscas_relevantes: ['laco arvore natal', 'inventada'] });
    const r = await gerarModeloBusca(input, ctx, llm);
    expect(r).toEqual({ valor: 'Laço Árvore Guirlanda Enfeite', modeloBusca: { origem: 'buscas_ia', buscas: ['laco arvore natal'] } });
  });
  it('degrau 2: sem buscas → só IA', async () => {
    const prompts: string[] = [];
    const llm = async (p: string) => { prompts.push(p); return JSON.stringify({ modelo: 'Laço Árvore Guirlanda' }); };
    const r = await gerarModeloBusca({ ...input, buscas: [] }, ctx, llm);
    expect(r.modeloBusca).toEqual({ origem: 'ia', buscas: [] });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).not.toContain('Buscas mais feitas');
  });
  it('degrau 1 ruim cai no 2, IA falhando cai no 3 (título sem marca)', async () => {
    let n = 0;
    const llm = async () => { n++; return n === 1 ? JSON.stringify({ modelo: 'Aramada Avil' }) : null; };
    const r = await gerarModeloBusca(input, ctx, llm);
    expect(n).toBe(2);
    expect(r).toEqual({ valor: 'Fita Natalina Aramada 6,3cm X 9,14m Luxo', modeloBusca: { origem: 'titulo', buscas: [] } });
  });
  it('JSON inválido ou exceção da IA não derruba', async () => {
    const r = await gerarModeloBusca(input, ctx, async () => { throw new Error('x'); });
    expect(r.modeloBusca.origem).toBe('titulo');
    const r2 = await gerarModeloBusca(input, ctx, async () => 'não é json');
    expect(r2.modeloBusca.origem).toBe('titulo');
  });
});

describe('aplicarModelo', () => {
  it('troca o MODEL existente ou inclui', () => {
    expect(aplicarModelo([{ id: 'BRAND', value_name: 'B' }, { id: 'MODEL', value_name: 'X', value_id: '9' }], 'Novo'))
      .toEqual([{ id: 'BRAND', value_name: 'B' }, { id: 'MODEL', value_name: 'Novo' }]);
    expect(aplicarModelo([], 'Novo')).toEqual([{ id: 'MODEL', value_name: 'Novo' }]);
  });
});

describe('chips de busca', () => {
  it('adiciona só as palavras novas permitidas e remove de volta', () => {
    expect(alternarBusca('Guirlanda Enfeite', 'laço árvore natal', ctx)).toEqual({ valor: 'Guirlanda Enfeite Laço Árvore Natal' });
    // 6 termos → bloqueia com motivo
    expect(estadoBusca('Guirlanda Enfeite Presente', 'laço árvore natal', ctx)).toEqual({ estado: 'bloqueada', motivo: 'Passaria de 5 termos' });
    expect(alternarBusca('Guirlanda Enfeite Presente', 'laço árvore natal', ctx)).toEqual({ motivo: 'Passaria de 5 termos' });
  });
  it('já no modelo → remove', () => {
    expect(estadoBusca('Laço Árvore Natal Enfeite', 'laço árvore natal', ctx)).toEqual({ estado: 'no_modelo' });
    expect(alternarBusca('Laço Árvore Natal Enfeite', 'laço árvore natal', ctx)).toEqual({ valor: 'Enfeite' });
  });
  it('tudo no título → bloqueada', () => {
    expect(estadoBusca('Laço', 'fita aramada', ctx)).toEqual({ estado: 'bloqueada', motivo: 'Já está no título' });
  });
  it('disponível', () => {
    expect(estadoBusca('Laço Árvore', 'enfeite guirlanda', ctx)).toEqual({ estado: 'disponivel' });
  });
});

describe('modeloParaPublicar (decisão 10: revalida na publicação)', () => {
  const attrs = [{ id: 'MODEL', value_name: 'Laço Árvore Aramada Enfeite' }];
  it('sem modelo_busca (fluxo antigo) não mexe', () => {
    expect(modeloParaPublicar(attrs, null, ctx)).toBe(attrs);
  });
  it('limpa palavra que passou a estar no título', () => {
    expect(modeloParaPublicar(attrs, { origem: 'operador', buscas: [] }, ctx))
      .toEqual([{ id: 'MODEL', value_name: 'Laço Árvore Enfeite' }]);
  });
  it('se não sobra o mínimo, cai no título sem marca', () => {
    expect(modeloParaPublicar([{ id: 'MODEL', value_name: 'Aramada Laço' }], { origem: 'ia', buscas: [] }, ctx))
      .toEqual([{ id: 'MODEL', value_name: 'Fita Natalina Aramada 6,3cm X 9,14m Luxo' }]);
  });
  it('origem título passa como está', () => {
    const t = [{ id: 'MODEL', value_name: 'Fita Natalina Aramada' }];
    expect(modeloParaPublicar(t, { origem: 'titulo', buscas: [] }, ctx)).toBe(t);
  });
});

describe('resolverModeloDaFamilia (process-familia)', () => {
  const schema = [A({ id: 'MODEL' }), A({ id: 'BRAND' })];
  const atributos = [{ id: 'BRAND', value_name: 'Búfalo' }, { id: 'MODEL', value_name: 'ART P/FES FITA ARM' }];
  const base = { schema, atributos, titulo: ctx.titulo, nome: 'ART P/FES FITA ARM', marcas: ['Avil'], anterior: { atributos: null, modeloBusca: null, mesmaCategoria: true } };
  const deps = { buscas: async () => ['laco arvore natal'], llm: async () => JSON.stringify({ modelo: 'Laço Árvore Guirlanda', buscas_relevantes: ['laco arvore natal'] }) };

  it('sem schema lido → não mexe e preserva a coluna (undefined)', async () => {
    expect(await resolverModeloDaFamilia({ ...base, schema: null }, deps)).toEqual({ atributos, modeloBusca: undefined });
  });
  it('sem schema no reprocessamento mantém o Modelo já gravado (não volta ao nome do ERP)', async () => {
    const r = await resolverModeloDaFamilia({
      ...base, schema: null,
      anterior: { atributos: [{ id: 'MODEL', value_name: 'Laço Árvore Guirlanda' }], modeloBusca: { origem: 'operador', buscas: [] }, mesmaCategoria: true },
    }, deps);
    expect(r).toEqual({ atributos: [atributos[0], { id: 'MODEL', value_name: 'Laço Árvore Guirlanda' }], modeloBusca: undefined });
  });
  it('categoria sem Modelo editável → limpa a coluna (null), atributos intactos', async () => {
    expect(await resolverModeloDaFamilia({ ...base, schema: [A({ id: 'MODEL', tags: ['hidden'] })] }, deps)).toEqual({ atributos, modeloBusca: null });
  });
  it('gera e usa a marca do BRAND como proibida', async () => {
    const r = await resolverModeloDaFamilia(base, { ...deps, llm: async () => JSON.stringify({ modelo: 'Búfalo Laço Árvore Guirlanda' }) });
    expect(r.atributos).toEqual([{ id: 'BRAND', value_name: 'Búfalo' }, { id: 'MODEL', value_name: 'Laço Árvore Guirlanda' }]);
  });
  it('categoria sem MODEL nos atributos (ex.: fita curada) ganha o MODEL', async () => {
    const r = await resolverModeloDaFamilia({ ...base, atributos: [{ id: 'BRAND', value_name: 'Búfalo' }] }, deps);
    expect(r).toEqual({
      atributos: [{ id: 'BRAND', value_name: 'Búfalo' }, { id: 'MODEL', value_name: 'Laço Árvore Guirlanda' }],
      modeloBusca: { origem: 'buscas_ia', buscas: ['laco arvore natal'], max: 60 },
    });
  });
  it('edição do operador na mesma categoria é preservada (sem IA)', async () => {
    let chamou = false;
    const r = await resolverModeloDaFamilia({
      ...base,
      anterior: { atributos: [{ id: 'MODEL', value_name: 'Meu Modelo Escolhido' }], modeloBusca: { origem: 'operador', buscas: ['x'] }, mesmaCategoria: true },
    }, { buscas: async () => { chamou = true; return []; }, llm: async () => { chamou = true; return null; } });
    expect(chamou).toBe(false);
    expect(r).toEqual({ atributos: [atributos[0], { id: 'MODEL', value_name: 'Meu Modelo Escolhido' }], modeloBusca: { origem: 'operador', buscas: ['x'], max: 60 } });
  });
  it('CREATE parcial (travado) mantém o Modelo já enviado, sem IA', async () => {
    let chamou = false;
    const r = await resolverModeloDaFamilia({
      ...base,
      anterior: { atributos: [{ id: 'MODEL', value_name: 'Já No ML' }], modeloBusca: { origem: 'ia', buscas: [] }, mesmaCategoria: true, travado: true },
    }, { buscas: async () => { chamou = true; return []; }, llm: async () => { chamou = true; return null; } });
    expect(chamou).toBe(false);
    expect(r).toEqual({ atributos: [atributos[0], { id: 'MODEL', value_name: 'Já No ML' }], modeloBusca: undefined });
  });
  it('travado preserva value_id; sem MODEL anterior tira o recalculado', async () => {
    const r1 = await resolverModeloDaFamilia({ ...base, atributos: [...atributos, { id: 'MODEL', value_name: 'Novo' }],
      anterior: { atributos: [{ id: 'MODEL', value_id: '123', value_name: 'Velho' }], modeloBusca: null, mesmaCategoria: true, travado: true } }, deps);
    expect(r1.atributos.filter((x) => x.id === 'MODEL')).toEqual([{ id: 'MODEL', value_id: '123', value_name: 'Velho' }]);
    const r2 = await resolverModeloDaFamilia({ ...base, atributos: [...atributos, { id: 'MODEL', value_name: 'Novo' }],
      anterior: { atributos: [], modeloBusca: null, mesmaCategoria: true, travado: true } }, deps);
    expect(r2.atributos.some((x) => x.id === 'MODEL')).toBe(false);
  });
  it('travado em linha nova (re-ingest, atributos null) mantém o MODEL calculado', async () => {
    const r = await resolverModeloDaFamilia({ ...base,
      anterior: { atributos: null, modeloBusca: null, mesmaCategoria: false, travado: true } }, deps);
    expect(r).toEqual({ atributos, modeloBusca: undefined });
  });
  it('ligação no nome da marca não vira palavra proibida', () => {
    expect(errosModelo('Laço de Natal Árvore Guirlanda', { titulo: 'Fita', marcas: ['Casa de Festa'], max: 60 }).join())
      .not.toContain("'de'");
  });
  it('schema vazio (erro HTTP) conta como não lido', async () => {
    expect((await resolverModeloDaFamilia({ ...base, schema: [] }, deps)).modeloBusca).toBeUndefined();
  });
  it('categoria mudou → regera mesmo com edição do operador', async () => {
    const r = await resolverModeloDaFamilia({
      ...base,
      anterior: { atributos: [{ id: 'MODEL', value_name: 'Meu Modelo' }], modeloBusca: { origem: 'operador', buscas: [] }, mesmaCategoria: false },
    }, deps);
    expect(r.modeloBusca?.origem).toBe('buscas_ia');
  });
});
