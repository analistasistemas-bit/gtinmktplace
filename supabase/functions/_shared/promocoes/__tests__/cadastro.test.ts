import { describe, expect, it } from 'vitest';
import { montarCadastro, resolverCor, resolverPack, type LinhaVariacao } from '../cadastro.ts';
import { conteudoDasBases } from '../conteudo-base.ts';

const v = (o: Partial<LinhaVariacao> & { id: string }): LinhaVariacao => ({
  custo: 10, preco: 18, cor: 'Azul', codigo: null, gtin: null, ml_variation_id: null,
  peso_gramas: 200, altura_cm: 5, largura_cm: 10, comprimento_cm: 15, atualizado_em: '2026-09-01T00:00:00Z',
  familias: { ml_item_id: 'MLB1', origem: 'nacional' }, ...o,
});

describe('resolverCor', () => {
  it('item filho de User Products casa pelo anuncios_externos_itens, mesmo sem SKU (ADR-0105)', () => {
    const c = montarCadastro([v({ id: 'a', cor: 'Rosa' })], [{ item_externo_id: 'MLB900', variacao_id: 'a' }]);
    expect(resolverCor(c, { item_id: 'MLB900', variation_id: null, sku: null, gtin: null })?.cor).toBe('Rosa');
  });

  it('Legacy casa por ml_variation_id', () => {
    const c = montarCadastro([v({ id: 'a', ml_variation_id: '555', cor: 'Verde' })], []);
    expect(resolverCor(c, { item_id: 'MLBx', variation_id: 555, sku: null, gtin: null })?.cor).toBe('Verde');
  });

  it('cai para GTIN e depois código/SKU, ignorando zeros à esquerda', () => {
    const c = montarCadastro([v({ id: 'a', codigo: '00123', gtin: '0789', familias: { ml_item_id: null, origem: 'nacional' } })], []);
    expect(resolverCor(c, { item_id: 'X', variation_id: null, sku: '123', gtin: null })?.variacao_id).toBe('a');
    expect(resolverCor(c, { item_id: 'X', variation_id: null, sku: null, gtin: '789' })?.variacao_id).toBe('a');
  });

  it('ml_item_id só resolve anúncio de variação única', () => {
    const mono = montarCadastro([v({ id: 'a' })], []);
    expect(resolverCor(mono, { item_id: 'MLB1', variation_id: null, sku: null, gtin: null })?.variacao_id).toBe('a');
    const multi = montarCadastro([v({ id: 'a' }), v({ id: 'b' })], []);
    expect(resolverCor(multi, { item_id: 'MLB1', variation_id: null, sku: null, gtin: null })).toBeNull();
  });

  it('mesmo anúncio subido em vários lotes (mesmo código) resolve pela linha com custo mais recente', () => {
    const c = montarCadastro([
      v({ id: 'ago', codigo: '02929309', custo: 1.3579, atualizado_em: '2026-08-03T00:00:00Z' }),
      v({ id: 'out', codigo: '02929309', custo: 1.2939, atualizado_em: '2026-10-16T00:00:00Z' }),
      v({ id: 'set', codigo: '2929309', custo: null, atualizado_em: '2026-11-01T00:00:00Z' }),
    ], []);
    expect(resolverCor(c, { item_id: 'MLB1', variation_id: null, sku: null, gtin: null })?.variacao_id).toBe('out');
    // códigos distintos no mesmo anúncio continuam ambíguos
    const multi = montarCadastro([v({ id: 'a', codigo: '1' }), v({ id: 'b', codigo: '2' })], []);
    expect(resolverCor(multi, { item_id: 'MLB1', variation_id: null, sku: null, gtin: null })).toBeNull();
  });

  it('duplicata: linha sem custo nunca vence linha com custo, mesmo mais nova', () => {
    const c = montarCadastro([
      v({ id: 'com', codigo: '8', custo: 6, atualizado_em: '2026-01-01T00:00:00Z', familias: { ml_item_id: null, origem: 'nacional' } }),
      v({ id: 'sem', codigo: '8', custo: null, atualizado_em: '2026-09-01T00:00:00Z', familias: { ml_item_id: null, origem: 'nacional' } }),
    ], []);
    expect(resolverCor(c, { item_id: 'X', variation_id: null, sku: '8', gtin: null })?.variacao_id).toBe('com');
  });

  it('duplicata de código: vence a linha mais recente (ADR-0108)', () => {
    const c = montarCadastro([
      v({ id: 'velha', codigo: '7', custo: 5, atualizado_em: '2026-01-01T00:00:00Z' }),
      v({ id: 'nova', codigo: '7', custo: 9, atualizado_em: '2026-09-01T00:00:00Z' }),
    ], []);
    expect(resolverCor(c, { item_id: 'X', variation_id: null, sku: '7', gtin: null })?.custo).toBe(9);
  });

  it('custo ausente/≤0 ou não numérico vira null (⚪); origem inválida vira null', () => {
    const c = montarCadastro([v({ id: 'a', ml_variation_id: '1', custo: 0, familias: { ml_item_id: 'M', origem: 'xx' } })], []);
    const r = resolverCor(c, { item_id: 'M', variation_id: 1, sku: null, gtin: null })!;
    expect(r.custo).toBeNull();
    expect(r.origem).toBeNull();
    expect(r.piso).toBe(18);
  });

  it('preço ≤0 vira piso null (evita verde falso com piso 0)', () => {
    for (const preco of [0, -5]) {
      const c = montarCadastro([v({ id: 'a', ml_variation_id: '1', preco })], []);
      expect(resolverCor(c, { item_id: 'M', variation_id: 1, sku: null, gtin: null })!.piso).toBeNull();
    }
  });

  it('dimensões inválidas viram null (o frete usa o default do ML)', () => {
    const c = montarCadastro([v({ id: 'a', ml_variation_id: '1', altura_cm: null })], []);
    expect(resolverCor(c, { item_id: 'M', variation_id: 1, sku: null, gtin: null })!.dim).toBeNull();
  });

  it('nada casa → null', () => {
    expect(resolverCor(montarCadastro([], []), { item_id: 'Z', variation_id: 1, sku: 's', gtin: 'g' })).toBeNull();
  });
});

describe('resolverPack (kit — ADR-0151)', () => {
  // Caso real MLB7665740658: par de catálogo do kit, GTIN da unidade, SKU do kit próprio, UNITS_PER_PACK=2.
  const base = v({ id: 'base', codigo: '00000010', gtin: '7891010027858', custo: 29.9, preco: 39.99,
    peso_gramas: 800, altura_cm: 22, largura_cm: 10, comprimento_cm: 7, familias: { ml_item_id: 'MLBBASE', origem: 'nacional' } });
  const kit = v({ id: 'kit', codigo: '00000012', gtin: null, custo: 59.8, preco: 111.8,
    peso_gramas: 1600, altura_cm: 44, largura_cm: 10, comprimento_cm: 7,
    familias: { ml_item_id: 'MLBKIT', origem: 'nacional', kit_multiplicador: 2 } });
  const q = (o: Partial<{ item_id: string; sku: string | null; gtin: string | null }>) =>
    ({ item_id: 'MLBX', variation_id: null, sku: null, gtin: null, ...o });

  it('produto avulso sem UNITS_PER_PACK: igual ao resolverCor', () => {
    const c = montarCadastro([base], []);
    expect(resolverPack(c, q({ gtin: '7891010027858' }), null)).toBe(resolverCor(c, q({ gtin: '7891010027858' })));
    expect(resolverPack(c, q({ gtin: '7891010027858' }), 1)).toBe(resolverCor(c, q({ gtin: '7891010027858' })));
  });

  it('GTIN casa a unidade e o ML diz 2 unidades: custo/piso/peso/altura ×2, largura/comprimento da base', () => {
    const r = resolverPack(montarCadastro([base], []), q({ gtin: '7891010027858' }), 2);
    expect(r).toMatchObject({ variacao_id: 'base', custo: 59.8, piso: 79.98, kit: 2,
      dim: { altura_cm: 44, largura_cm: 10, comprimento_cm: 7, peso_gramas: 1600 } });
  });

  it('kit próprio já nasce multiplicado: nunca multiplica de novo (com ou sem UNITS_PER_PACK)', () => {
    const c = montarCadastro([base, kit], []);
    for (const n of [2, null]) {
      expect(resolverPack(c, q({ item_id: 'MLBKIT' }), n)).toMatchObject({ variacao_id: 'kit', custo: 59.8, piso: 111.8 });
    }
  });

  it('incidente: GTIN → unidade, SKU → kit próprio com o mesmo pacote → usa o kit próprio', () => {
    const r = resolverPack(montarCadastro([base, kit], []), q({ gtin: '7891010027858', sku: '00000012' }), 2);
    expect(r).toMatchObject({ variacao_id: 'kit', custo: 59.8, piso: 111.8 });
  });

  it('GTIN e SKU apontam cadastros que não batem no pacote → kit_ambiguo', () => {
    const outro = { ...kit, custo: 70 };
    expect(resolverPack(montarCadastro([base, outro], []), q({ gtin: '7891010027858', sku: '00000012' }), 2)).toBe('kit_ambiguo');
  });

  it('kit de 2 no cadastro, anúncio de 3 no ML → kit_divergente', () => {
    expect(resolverPack(montarCadastro([kit], []), q({ item_id: 'MLBKIT' }), 3)).toBe('kit_divergente');
    expect(resolverPack(montarCadastro([kit], []), q({ item_id: 'MLBKIT' }), 1)).toBe('kit_divergente');
  });

  it('kit sem medidas não cota frete padrão → kit_sem_dimensao', () => {
    const semDim = { ...base, altura_cm: null };
    expect(resolverPack(montarCadastro([semDim], []), q({ gtin: '7891010027858' }), 2)).toBe('kit_sem_dimensao');
    const kitSemDim = { ...kit, peso_gramas: null };
    expect(resolverPack(montarCadastro([kitSemDim], []), q({ item_id: 'MLBKIT' }), null)).toBe('kit_sem_dimensao');
  });

  it('kit sem UNITS_PER_PACK: SKU do kit próprio define o pacote (não cai no custo unitário)', () => {
    const r = resolverPack(montarCadastro([base, kit], []), q({ gtin: '7891010027858', sku: '00000012' }), null);
    expect(r).toMatchObject({ variacao_id: 'kit', custo: 59.8 });
  });

  it('SALE_FORMAT=Kit sem quantidade e sem cadastro de kit → ⚪ kit_divergente', () => {
    expect(resolverPack(montarCadastro([base], []), q({ gtin: '7891010027858' }), null, true)).toBe('kit_divergente');
    // sem o sinal de kit, avulso segue igual
    expect(resolverPack(montarCadastro([base], []), q({ gtin: '7891010027858' }), null, false)).toMatchObject({ variacao_id: 'base' });
  });

  it('mesmo custo e medidas mas origem fiscal diferente → kit_ambiguo', () => {
    const importado = { ...kit, familias: { ml_item_id: 'MLBKIT', origem: 'importado', kit_multiplicador: 2 } };
    expect(resolverPack(montarCadastro([base, importado], []), q({ gtin: '7891010027858', sku: '00000012' }), 2)).toBe('kit_ambiguo');
  });

  it('unidade sem medidas pelo GTIN + kit próprio completo pelo SKU → usa o kit próprio', () => {
    const semDim = { ...base, altura_cm: null };
    expect(resolverPack(montarCadastro([semDim, kit], []), q({ gtin: '7891010027858', sku: '00000012' }), 2))
      .toMatchObject({ variacao_id: 'kit', custo: 59.8 });
  });

  it('vínculo direto resolve o kit: o GTIN da unidade também é conferido (Codex, rodada 3)', () => {
    const qq = q({ item_id: 'MLBKIT', sku: '00000012', gtin: '7891010027858' });
    expect(resolverPack(montarCadastro([base, kit], []), qq, 2)).toMatchObject({ variacao_id: 'kit', custo: 59.8 });
    const baseReajustada = { ...base, custo: 35 };
    expect(resolverPack(montarCadastro([baseReajustada, kit], []), qq, 2)).toBe('kit_ambiguo');
  });

  it('nada casa → null', () => {
    expect(resolverPack(montarCadastro([], []), q({ gtin: '1' }), 2)).toBeNull();
  });
});

describe('resolverPack — kit em Pack declara o conteúdo (emenda ADR-0151, 2026-12-30)', () => {
  // Categoria sem "Kit": o PubliAI publica o kit de 4 caixas de 12 lápis com UNITS_PER_PACK = 12 × 4 = 48.
  const base = v({ id: 'base', codigo: '02', gtin: '789', custo: 4.47, preco: 8,
    familias: { ml_item_id: 'MLBBASE', origem: 'importado', codigo_pai: 'BASE' } });
  const kit = v({ id: 'kit', codigo: '99', custo: 17.88, preco: 59.9, peso_gramas: 800, altura_cm: 20,
    familias: { ml_item_id: 'MLBKIT', origem: 'importado', kit_multiplicador: 4, codigo_pai: '98', kit_base_codigo_pai: 'BASE' } });
  const cad = (conteudo: [string, number][] = [['BASE', 12]], linhas = [base, kit]) =>
    montarCadastro(linhas, [], 'liquido', undefined, undefined, undefined, new Map(conteudo));
  const q = (o: object = {}) => ({ item_id: 'MLBKIT', variation_id: null, sku: '99', gtin: '789', ...o });

  it('conteúdo da base × N bate com o anúncio: usa o cadastro do kit, sem multiplicar', () => {
    expect(resolverPack(cad(), q(), 48)).toMatchObject({ variacao_id: 'kit', custo: 17.88, kit: 4 });
    expect(resolverPack(cad(), q({ item_id: 'MLBCAT' }), 48, false, ['MLBKIT'])).toMatchObject({ variacao_id: 'kit', custo: 17.88 });
  });

  it('conta que não fecha, base sem conteúdo ou desconhecida: segue divergente', () => {
    expect(resolverPack(cad(), q(), 36)).toBe('kit_divergente');
    expect(resolverPack(cad([]), q(), 48)).toBe('kit_divergente');
    expect(resolverPack(cad([['BASE', 1]]), q(), 48)).toBe('kit_divergente');
  });

  it('anúncio que não é o do próprio kit segue divergente', () => {
    expect(resolverPack(cad(), q({ item_id: 'MLBOUTRO', gtin: null }), 48)).toBe('kit_divergente');
  });

  it('SALE_FORMAT=Kit conta caixas, não conteúdo: 48 ali são 48 caixas, não o kit de 4', () => {
    expect(resolverPack(cad(), q(), 48, true)).toBe('kit_divergente');
  });

  it('par de catálogo sem SKU, com o GTIN da caixa: acha o kit pelo vínculo, nunca caixa × 48', () => {
    expect(resolverPack(cad(), q({ item_id: 'MLBCAT', sku: null }), 48, false, ['MLBKIT'])).toMatchObject({ variacao_id: 'kit', custo: 17.88, kit: 4 });
  });

  it('par de catálogo ligado pela variação exata do kit também é reconhecido; outra variação não', () => {
    const c = cad(undefined, [base, { ...kit, ml_variation_id: '55' }]);
    const par = (variation_id: number) => resolverPack(c, q({ item_id: 'MLBCAT', sku: null }), 48, false, [{ id: 'MLBKIT', variation_id }]);
    expect(par(55)).toMatchObject({ variacao_id: 'kit', custo: 17.88 });
    expect(par(56)).not.toMatchObject({ variacao_id: 'kit' });
  });

  it('custo da base reajustado sem refletir no kit continua ambíguo', () => {
    expect(resolverPack(cad([['BASE', 12]], [{ ...base, custo: 6 }, kit]), q(), 48)).toBe('kit_ambiguo');
  });
});

describe('conteudoDasBases', () => {
  const upp = (n: string) => [{ id: 'UNITS_PER_PACK', value_name: n }];
  it('lê o número da família não-kit; lotes da mesma base que divergem ou não declaram ficam de fora', () => {
    const m = conteudoDasBases([
      { codigo_pai: 'A', atributos_ml: upp('12') }, { codigo_pai: 'A', atributos_ml: upp('12') },
      { codigo_pai: 'B', atributos_ml: upp('12') }, { codigo_pai: 'B', atributos_ml: upp('10') },
      { codigo_pai: 'C', atributos_ml: upp('12') }, { codigo_pai: 'C', atributos_ml: null },
      { codigo_pai: 'D', atributos_ml: upp('x') },
    ]);
    expect([...m]).toEqual([['A', 12]]);
  });
});

describe('resolverPack — anúncio próprio nunca escala (emenda ADR-0151, 2026-10-20)', () => {
  // Caso real Avil MLB7245026988: "Linha C/10 Novelos", custo R$ 64,09 já é do PACOTE; o ML diz UNITS_PER_PACK=10.
  const linha = v({ id: 'linha', codigo: '02436825', gtin: '3000024368251', custo: 64.0941, preco: 114,
    familias: { ml_item_id: 'MLB7245026988', origem: 'nacional' } });
  const q = (o: Partial<{ item_id: string; variation_id: number | null; sku: string | null; gtin: string | null }>) =>
    ({ item_id: 'MLBX', variation_id: null, sku: null, gtin: null, ...o });

  it('anúncio da própria família: custo do pacote como está, com qualquer UNITS_PER_PACK', () => {
    const c = montarCadastro([linha], []);
    for (const n of [10, 2, null]) {
      expect(resolverPack(c, q({ item_id: 'MLB7245026988', gtin: '3000024368251' }), n)).toMatchObject({ variacao_id: 'linha', custo: 64.0941, kit: 1 });
    }
    // SALE_FORMAT=Kit no próprio anúncio também não vira ⚪
    expect(resolverPack(c, q({ item_id: 'MLB7245026988' }), null, true)).toMatchObject({ variacao_id: 'linha', custo: 64.0941 });
  });

  it('item filho UP vinculado à variação e a própria ml_variation_id contam como anúncio próprio', () => {
    const up = montarCadastro([{ ...linha, familias: { ml_item_id: null, origem: 'nacional' } }], [{ item_externo_id: 'MLB900', variacao_id: 'linha' }]);
    expect(resolverPack(up, q({ item_id: 'MLB900' }), 10)).toMatchObject({ custo: 64.0941 });
    const legacy = montarCadastro([{ ...linha, ml_variation_id: '555' }, v({ id: 'outra', ml_variation_id: '556' })], []);
    expect(resolverPack(legacy, q({ item_id: 'MLB7245026988', variation_id: 555 }), 10)).toMatchObject({ variacao_id: 'linha', custo: 64.0941 });
  });

  it('par normal/catálogo (item_relations) de um anúncio próprio também não escala', () => {
    const c = montarCadastro([linha], []);
    expect(resolverPack(c, q({ item_id: 'MLBCAT', gtin: '3000024368251' }), 10, false, ['MLB7245026988']))
      .toMatchObject({ custo: 64.0941 });
  });

  it('anúncio próprio de pacote sem medidas segue recusado (kit_sem_dimensao), sem escalar (Codex P1)', () => {
    const semDim = montarCadastro([{ ...linha, altura_cm: null }], []);
    expect(resolverPack(semDim, q({ item_id: 'MLB7245026988' }), 10)).toBe('kit_sem_dimensao');
    expect(resolverPack(semDim, q({ item_id: 'MLB7245026988' }), null, true)).toBe('kit_sem_dimensao');
    // anúncio de uma unidade sem medidas: como sempre (o resto da cadeia decide)
    expect(resolverPack(semDim, q({ item_id: 'MLB7245026988' }), 1)).toMatchObject({ variacao_id: 'linha' });
  });

  it('catálogo Legacy da própria variação (relação COM variation_id) não escala; variação de outra cor não conta (Codex P2)', () => {
    const azul = { ...linha, ml_variation_id: '555', familias: { ml_item_id: 'MLBBASE', origem: 'nacional' as const } };
    const verde = v({ id: 'verde', gtin: '3000000000099', ml_variation_id: '556', custo: 10, familias: { ml_item_id: 'MLBBASE', origem: 'nacional' } });
    const c = montarCadastro([azul, verde], []);
    expect(resolverPack(c, q({ item_id: 'MLBCAT', gtin: '3000024368251' }), 10, false, [{ id: 'MLBBASE', variation_id: 555 }]))
      .toMatchObject({ variacao_id: 'linha', custo: 64.0941 });
    // a relação aponta a outra cor: não é o anúncio próprio desta variação → escala como antes
    expect(resolverPack(c, q({ item_id: 'MLBCAT', gtin: '3000024368251' }), 10, false, [{ id: 'MLBBASE', variation_id: 556 }]))
      .toMatchObject({ kit: 10 });
  });

  it('anúncio de OUTRO produto casado pelo GTIN da unidade continua escalando (caso original do ADR-0151)', () => {
    const c = montarCadastro([linha], []);
    expect(resolverPack(c, q({ item_id: 'MLBOUTRO', gtin: '3000024368251' }), 2)).toMatchObject({ custo: 128.19, kit: 2 });
    // relacionado que não é desta variação não muda nada
    expect(resolverPack(c, q({ item_id: 'MLBOUTRO', gtin: '3000024368251' }), 2, false, ['MLBQUALQUER'])).toMatchObject({ kit: 2 });
  });
});

describe('piso de kit criado no PubliAI (ADR-0212 item 6)', () => {
  // Caso real: kit de 4 do pó 20g. A criação grava o preço de venda (100) em variacoes.preco;
  // o mínimo é 4 × PRECO da base (6,92), não o preço de venda.
  const fb = { ml_item_id: 'MLBBASE', origem: 'nacional', codigo_pai: '00119563' };
  const base = v({ id: 'base', codigo: '00119563', preco: 6.92, custo: 1.06, familias: fb });
  const kit = (o: Partial<LinhaVariacao> = {}) => v({ id: 'kit', codigo: '00151025', preco: 100, custo: 4.23,
    familias: { ml_item_id: 'MLBKIT', origem: 'nacional', codigo_pai: '00151024', kit_multiplicador: 4, kit_base_codigo_pai: '00119563' }, ...o });
  const piso = (linhas: LinhaVariacao[]) => montarCadastro(linhas, []).porId.get('kit')?.piso;

  it('usa N × PRECO da base, não o preço de venda gravado no kit', () => {
    expect(piso([base, kit()])).toBe(27.68);
  });

  it('base sem PRECO ou não encontrada → sem mínimo (⚪), nunca o preço de venda', () => {
    expect(piso([{ ...base, preco: null }, kit()])).toBeNull();
    expect(piso([kit()])).toBeNull();
  });

  it('base com cores: casa pela cor; sem casar, só vale se todas as cores têm o mesmo PRECO', () => {
    const azul = v({ id: 'az', codigo: 'A1', cor: 'Azul', preco: 10, familias: fb });
    const rosa = v({ id: 'ro', codigo: 'R1', cor: 'Rosa', preco: 12, familias: fb });
    expect(piso([azul, rosa, kit({ cor: 'rosa' })])).toBe(48);
    expect(piso([azul, rosa, kit({ cor: 'Azul/Rosa' })])).toBeNull();
    expect(piso([azul, { ...rosa, preco: 10 }, kit({ cor: 'Azul/Rosa' })])).toBe(40);
  });

  it('base reenviada em vários lotes: vale só a família mais recente do codigo_pai (Codex, rodada 3)', () => {
    const nova = { ...fb, id: 'f2', criado_em: '2026-11-01T00:00:00Z' };
    const velha = { ...fb, id: 'f1', criado_em: '2026-08-01T00:00:00Z' };
    const azul = v({ id: 'az', codigo: 'A1', cor: 'Azul', preco: 10, familias: nova });
    const rosaVelha = v({ id: 'ro', codigo: 'R1', cor: 'Rosa', preco: 4, familias: velha });
    const azulVelha = v({ id: 'az0', codigo: 'A1', cor: 'Azul', preco: 7, custo: 1, atualizado_em: '2026-12-01T00:00:00Z', familias: velha });
    expect(piso([rosaVelha, azulVelha, azul, kit({ cor: null })])).toBe(40);
    // mesmo segundo: microssegundos decidem, não o id (Codex, rodada 4)
    const a = { ...fb, id: 'z', criado_em: '2026-11-01T00:00:00.1231+00:00' };
    const b = { ...fb, id: 'a', criado_em: '2026-11-01T00:00:00.1239+00:00' };
    expect(piso([v({ id: 'x1', codigo: 'A1', preco: 7, familias: a }), v({ id: 'x2', codigo: 'A1', preco: 10, familias: b }), kit({ cor: null })])).toBe(40);
  });

  it('peça do kit com variação também vem da família mais recente, não da linha editada por último (Codex, rodada 4)', () => {
    const fk = { ml_item_id: 'MLBKV', origem: 'nacional', codigo_pai: 'KV' };
    const velha = { ...fb, id: 'f1', criado_em: '2026-08-01T00:00:00+00:00' };
    const nova = { ...fb, id: 'f2', criado_em: '2026-11-01T00:00:00+00:00' };
    const p7 = v({ id: 'p7', codigo: 'A1', preco: 7, atualizado_em: '2026-12-02T00:00:00Z', familias: velha });
    const p10 = v({ id: 'p10', codigo: 'A1', preco: 10, familias: nova });
    const r12 = v({ id: 'r12', codigo: 'R1', preco: 12, familias: nova });
    const kv = v({ id: 'kv', codigo: 'KV1', preco: 100, familias: fk });
    const comp = new Map([['KV1', [{ codigo: 'A1', quantidade: 1 }, { codigo: 'R1', quantidade: 1 }]]]);
    expect(montarCadastro([p7, p10, r12, kv], [], 'liquido', comp).porId.get('kv')?.piso).toBe(22);
  });

  it('kit com variação: mínimo = Σ quantidade × PRECO de cada componente; componente sem PRECO → sem mínimo', () => {
    const fk = { ml_item_id: 'MLBKV', origem: 'nacional', codigo_pai: 'KV' };
    const azul = v({ id: 'az', codigo: 'A1', preco: 10, familias: fb });
    const rosa = v({ id: 'ro', codigo: 'R1', preco: 12, familias: fb });
    const kv = v({ id: 'kv', codigo: 'KV1', preco: 100, familias: fk });
    const comp = new Map([['KV1', [{ codigo: 'A1', quantidade: 2 }, { codigo: 'R1', quantidade: 1 }]]]);
    expect(montarCadastro([azul, rosa, kv], [], 'liquido', comp).porId.get('kv')?.piso).toBe(32);
    expect(montarCadastro([azul, { ...rosa, preco: null }, kv], [], 'liquido', comp).porId.get('kv')?.piso).toBeNull();
    expect(montarCadastro([azul, kv], [], 'liquido', comp).porId.get('kv')?.piso).toBeNull();
  });

  it('kit com variação casa o código EXATO: zeros à esquerda distinguem SKUs (Codex, rodada 2)', () => {
    const fk = { ml_item_id: 'MLBKV', origem: 'nacional', codigo_pai: 'KV' };
    const peca = v({ id: 'p', codigo: '00012345', preco: 10, familias: fb });
    const outra = v({ id: 'o', codigo: '000012345', preco: 4, atualizado_em: '2026-12-01T00:00:00Z', familias: fb });
    const kv = v({ id: 'kv', codigo: '00012347', preco: 100, familias: fk });
    const avulso = v({ id: 'av', codigo: '000012347', preco: 60, familias: fb });
    const comp = new Map([['00012347', [{ codigo: '00012345', quantidade: 2 }]]]);
    const c = montarCadastro([peca, outra, kv, avulso], [], 'liquido', comp);
    expect(c.porId.get('kv')?.piso).toBe(20);
    expect(c.porId.get('av')?.piso).toBe(60);
  });

  it('kit com linha própria na planilha (sem kit_base_codigo_pai) mantém o PRECO da própria linha', () => {
    const proprio = v({ id: 'p', preco: 59.9, familias: { ml_item_id: 'MLBP', origem: 'nacional', kit_multiplicador: 2 } });
    expect(montarCadastro([proprio], []).porId.get('p')?.piso).toBe(59.9);
  });
});

// Emenda ADR-0154 (2026-12-16): Kit Virtual resolve por cadastro composto, nunca pela peça principal.
describe('Kit Virtual', () => {
  const fam = (origem = 'nacional') => ({ ml_item_id: 'MLBPECA', origem, codigo_pai: 'P' });
  const creme = v({ id: 'cr', codigo: '00000006', gtin: '789001', custo: 13.69, preco: 25, peso_gramas: 1000, altura_cm: 10, largura_cm: 12, comprimento_cm: 12, familias: fam() });
  const neutro = v({ id: 'ne', codigo: '00000002', custo: 3.65, preco: 10, peso_gramas: 900, altura_cm: 20, largura_cm: 8, comprimento_cm: 15, familias: fam() });
  const kits = (pecas: { codigo: string; quantidade: number; codigo_pai?: string }[], up: string | null = 'UPKIT') =>
    new Map([['MLBKIT', { user_product_id: up, pecas: pecas.map((p) => ({ codigo_pai: 'P', ...p })) }]]);
  const q = { item_id: 'MLBKIT', variation_id: null, sku: '00000006', gtin: '789001' };
  const dois = kits([{ codigo: '00000006', quantidade: 1 }, { codigo: '00000002', quantidade: 2 }]);

  it('custo e mínimo = Σ quantidade × peça; nunca a peça principal, mesmo casando GTIN e SKU', () => {
    const c = montarCadastro([creme, neutro], [], 'preco_venda', new Map(), dois);
    const r = resolverPack(c, q, null, true);
    expect(typeof r).toBe('object');
    const k = r as Exclude<typeof r, string | null>;
    expect(k.custo).toBeCloseTo(13.69 + 2 * 3.65, 6);
    expect(k.piso).toBe(45);
    expect(k.origem).toBe('nacional');
    expect(k.kit).toBe(1);
    expect(k.variacao_id).not.toBe('cr');
  });

  it('medidas: Σ peso e Σ altura (com quantidade), maior largura e maior comprimento', () => {
    const c = montarCadastro([creme, neutro], [], 'liquido', new Map(), dois);
    expect((resolverPack(c, q, null) as { dim: unknown }).dim)
      .toEqual({ peso_gramas: 2800, altura_cm: 50, largura_cm: 12, comprimento_cm: 15 });
    // fração sobe para o inteiro de cima (a cotação usa inteiros; arredondar para baixo subestimaria o frete)
    const fr = montarCadastro([{ ...creme, peso_gramas: 500.4, largura_cm: 10.4 }, neutro], [], 'liquido', new Map(), dois);
    expect((resolverPack(fr, q, null) as { dim: { peso_gramas: number; largura_cm: number } }).dim)
      .toMatchObject({ peso_gramas: 2301, largura_cm: 11 });
  });

  it('fica no porId (Ads busca a fonte por variacao_id)', () => {
    const c = montarCadastro([creme, neutro], [], 'liquido', new Map(), dois);
    const r = resolverPack(c, q, null) as { variacao_id: string };
    expect(c.porId.get(r.variacao_id)).toBe(r);
  });

  it('peça sem custo ou sem PRECO → só aquele campo nulo', () => {
    const c = montarCadastro([creme, { ...neutro, custo: null, preco: null }], [], 'liquido', new Map(), dois);
    expect(resolverPack(c, q, null)).toMatchObject({ custo: null, piso: null, origem: 'nacional' });
  });

  it('origem mista → sem origem (nunca presumida)', () => {
    const c = montarCadastro([creme, { ...neutro, familias: fam('importado') }], [], 'liquido', new Map(), dois);
    expect(resolverPack(c, q, null)).toMatchObject({ origem: null });
  });

  it('todas as peças sem origem → sem origem', () => {
    const sem = { ...fam(), origem: null };
    const c = montarCadastro([{ ...creme, familias: sem }, { ...neutro, familias: sem }], [], 'liquido', new Map(), dois);
    expect(resolverPack(c, q, null)).toMatchObject({ origem: null });
  });

  it('peça fora do cadastro → sem cadastro, sem cair na peça principal', () => {
    const c = montarCadastro([creme], [], 'liquido', new Map(), dois);
    expect(resolverPack(c, q, null)).toBeNull();
    expect(resolverCor(c, q)).toBeNull();
  });

  it('peça sem medidas → kit_sem_dimensao (nunca as medidas padrão)', () => {
    const c = montarCadastro([creme, { ...neutro, peso_gramas: null }], [], 'liquido', new Map(), dois);
    expect(resolverPack(c, q, null)).toBe('kit_sem_dimensao');
  });

  it('mesmo código em outra família (mais nova e mais barata) não entra: a peça é (PAI, código) (Fable P0)', () => {
    const intruso = v({ id: 'in', codigo: '00000002', custo: 0.5, preco: 1, atualizado_em: '2026-12-15T00:00:00Z',
      familias: { ml_item_id: 'MLBOUTRO', origem: 'importado', codigo_pai: 'OUTRO', criado_em: '2026-12-15T00:00:00Z' } });
    const c = montarCadastro([creme, neutro, intruso], [], 'liquido', new Map(), dois);
    expect(resolverPack(c, q, null)).toMatchObject({ custo: 20.99, piso: 45, origem: 'nacional' });
    // peça com PAI que não bate → sem cadastro (nunca o código solto)
    const errado = kits([{ codigo: '00000006', quantidade: 1 }, { codigo: '00000002', quantidade: 1, codigo_pai: 'X' }]);
    expect(resolverPack(montarCadastro([creme, neutro], [], 'liquido', new Map(), errado), q, null)).toBeNull();
  });

  it('menos de 2 peças, quantidade inválida ou peça sem PAI → sem cadastro, sem cair na peça principal', () => {
    for (const p of [
      [{ codigo: '00000006', quantidade: 1 }],
      [],
      [{ codigo: '00000006', quantidade: 1 }, { codigo: '00000002', quantidade: 0 }],
      [{ codigo: '00000006', quantidade: 1 }, { codigo: '00000002', quantidade: Number.NaN }],
      [{ codigo: '00000006', quantidade: 1 }, { codigo: '00000002', quantidade: 1, codigo_pai: '' }],
    ]) {
      const c = montarCadastro([creme, neutro], [], 'liquido', new Map(), kits(p));
      expect(resolverPack(c, q, null)).toBeNull();
      expect(resolverCor(c, q)).toBeNull();
    }
  });

  it('custo exato (sem escala fixa); mínimo em centavos decimal-seguros: 5 + 5,075 → 10,08 (Astra rodada 2)', () => {
    const um = kits([{ codigo: '00000006', quantidade: 1 }, { codigo: '00000002', quantidade: 1 }]);
    const c = montarCadastro([{ ...creme, custo: 1.935400641025641, preco: 5 }, { ...neutro, preco: 5.075 }], [], 'liquido', new Map(), um);
    const r = resolverPack(c, q, null) as { custo: number; piso: number };
    expect(r.custo).toBeCloseTo(1.935400641025641 + 3.65, 12);
    expect(r.piso).toBe(10.08);
  });

  it('peça que é kit vinculado → sem cadastro (custo do kit não acompanha a base, ADR-0151) (Astra rodada 2)', () => {
    const kitVinc = v({ id: 'kv2', codigo: '00000002', custo: 2, preco: 4, familias: { ...fam(), kit_multiplicador: 2, kit_base_codigo_pai: 'B' } });
    const c = montarCadastro([creme, kitVinc], [], 'liquido', new Map(), dois);
    expect(resolverPack(c, q, null)).toBeNull();
  });

  it('família vigente do PAI sem variação (lote que falhou) ou reenviada como kit → sem cadastro (Astra/Fable rodada 3)', () => {
    const f1 = { ...fam(), id: 'f1', criado_em: '2026-01-01T00:00:00Z' };
    const pecas = [{ ...creme, familias: f1 }, { ...neutro, familias: f1 }];
    const atual = { id: 'f1', codigo_pai: 'P', criado_em: '2026-01-01T00:00:00Z' };
    const comFam = (extra: { id: string; codigo_pai: string; criado_em: string }[]) =>
      montarCadastro(pecas, [], 'liquido', new Map(), dois, [atual, ...extra]);
    expect(resolverPack(comFam([]), q, null)).toMatchObject({ custo: 20.99 });
    expect(resolverPack(comFam([{ id: 'f9', codigo_pai: 'P', criado_em: '2026-12-10T00:00:00Z' }]), q, null)).toBeNull();
    // famílias lidas sem o PAI da peça → sem cadastro
    expect(resolverPack(montarCadastro(pecas, [], 'liquido', new Map(), dois, [{ id: 'x', codigo_pai: 'OUTRO', criado_em: '2026-01-01' }]), q, null)).toBeNull();
  });

  it('código que saiu do PAI reenviado → sem cadastro, nunca a família antiga (Astra rodada 2)', () => {
    const nova = { ...fam(), id: 'f2', criado_em: '2026-12-10T00:00:00Z' };
    const outroSku = v({ id: 'nv', codigo: '00000099', familias: nova });
    const c = montarCadastro([creme, { ...neutro, familias: { ...fam(), id: 'f1', criado_em: '2026-01-01T00:00:00Z' } }, outroSku], [], 'liquido', new Map(), dois);
    expect(resolverPack(c, q, null)).toBeNull();
  });

  it('anúncio de catálogo do kit é achado pelo User Product; item_relations não decide nada (Astra rodada 3)', () => {
    const c = montarCadastro([creme, neutro], [], 'liquido', new Map(), dois);
    const cat = { ...q, item_id: 'MLBCATALOGO' };
    // mesmo UP do kit, mesmo sem relação nenhuma (relação de mão única) → composto
    expect(resolverPack(c, { ...cat, user_product_id: 'UPKIT' }, null)).toMatchObject({ custo: 20.99, piso: 45 });
    expect(resolverCor(c, { ...cat, user_product_id: 'UPKIT' })).toMatchObject({ custo: 20.99 });
    // relação para o kit (única ou múltipla) sem o UP do kit → cadeia comum, nunca o composto
    expect(resolverPack(c, cat, null, false, ['MLBKIT'])).not.toMatchObject({ custo: 20.99 });
    expect(resolverPack(c, { ...cat, user_product_id: 'UPOUTRO' }, null, false, ['MLBKIT', 'MLBOUTRO'])).not.toMatchObject({ custo: 20.99 });
    // dois kits no mesmo UP → o catálogo fica sem cadastro (nem kit, nem peça principal)
    const ambos = new Map([...dois, ['MLBKIT2', { user_product_id: 'UPKIT', pecas: dois.get('MLBKIT')!.pecas }]]);
    expect(resolverPack(montarCadastro([creme, neutro], [], 'liquido', new Map(), ambos), { ...cat, user_product_id: 'UPKIT' }, null)).toBeNull();
  });

  it('medida que o ML recusa (placeholder 0,1 cm) → kit_sem_dimensao, nunca o pacote padrão (Astra P0)', () => {
    const c = montarCadastro([creme, { ...neutro, altura_cm: 0.1 }], [], 'liquido', new Map(), dois);
    expect(resolverPack(c, q, null)).toBe('kit_sem_dimensao');
  });

  it('a peça avulsa continua resolvendo pelo próprio cadastro', () => {
    const c = montarCadastro([creme, neutro], [], 'liquido', new Map(), dois);
    expect(resolverPack(c, { ...q, item_id: 'MLBPECA', sku: '00000006' }, null)).toMatchObject({ variacao_id: 'cr' });
  });
});

