import { describe, it, expect } from 'vitest';
import { montarPayloadItem, ordenarVariacoesPrincipal } from '../publicar';

const familia = {
  titulo_ml: 'Linha XIK 120 Várias Cores',
  descricao_ml: 'Descrição...',
  categoria_ml_id: 'MLB270273',
  atributos_ml: [{ id: 'BRAND', value_name: 'Avil' }, { id: 'MODEL', value_name: 'XIK 120' }],
};
const variacoes = [
  // EAN-13 com dígito verificador correto (…95): fixture precisa passar na validação GS1.
  { codigo: '00000101', cor: 'Azul', estoque: 5, preco_publicacao: 9.9, gtin: '7891234567895', ml_picture_id: 'PIC1' },
  { codigo: '00000102', cor: 'Verde', estoque: 0, preco_publicacao: 9.9, gtin: null, ml_picture_id: 'PIC2' },
];
const capaPictureId = 'CAPA1';

describe('montarPayloadItem', () => {
  it('inclui título, categoria e atributos do pai', () => {
    const p = montarPayloadItem(familia, variacoes, capaPictureId);
    expect(p.title).toBe('Linha XIK 120 Várias Cores');
    expect(p.category_id).toBe('MLB270273');
    expect(p.attributes).toEqual(expect.arrayContaining([{ id: 'BRAND', value_name: 'Avil' }]));
  });
  it('listing_type_id default é Clássico (gold_special)', () => {
    expect(montarPayloadItem(familia, variacoes, capaPictureId).listing_type_id).toBe('gold_special');
  });
  it('usa o listing_type_id informado (ex.: Premium gold_pro)', () => {
    const p = montarPayloadItem(familia, variacoes, capaPictureId, null, null, 'gold_pro');
    expect(p.listing_type_id).toBe('gold_pro');
  });
  it('cria uma variação por cor com cor, estoque, preço e picture_ids', () => {
    const p = montarPayloadItem(familia, variacoes, capaPictureId);
    expect(p.variations).toHaveLength(2);
    const azul = p.variations[0];
    expect(azul.available_quantity).toBe(5);
    expect(azul.price).toBe(9.9);
    expect(azul.picture_ids).toContain('PIC1');
    expect(azul.attribute_combinations).toEqual(
      expect.arrayContaining([{ id: 'COLOR', value_name: 'Azul' }]),
    );
  });
  it('a capa entra como 1ª foto de cada variação (vira a principal com variações)', () => {
    const p = montarPayloadItem(familia, variacoes, capaPictureId);
    expect(p.variations[0].picture_ids[0]).toBe('CAPA1');
    expect(p.variations[0].picture_ids).toContain('PIC1');
    expect(p.variations[1].picture_ids[0]).toBe('CAPA1');
  });
  it('sem capa, a variação usa só a própria foto', () => {
    const p = montarPayloadItem(familia, variacoes, null);
    expect(p.variations[0].picture_ids).toEqual(['PIC1']);
  });
  it('pictures do item incluem capa + foto de cada cor', () => {
    const p = montarPayloadItem(familia, variacoes, capaPictureId);
    const ids = p.pictures.map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(['CAPA1', 'PIC1', 'PIC2']));
  });
  it('cor com GTIN EAN válido envia atributo GTIN com value_name', () => {
    const p = montarPayloadItem(familia, variacoes, capaPictureId);
    expect(p.variations[0].attributes).toEqual([{ id: 'GTIN', value_name: '7891234567895' }]);
  });
  it('EAN-8 com dígito verificador correto vai como GTIN literal', () => {
    const p = montarPayloadItem(familia, [{ ...variacoes[0], gtin: '96385074' }], capaPictureId);
    expect(p.variations[0].attributes).toEqual([{ id: 'GTIN', value_name: '96385074' }]);
  });
  it('cor sem GTIN em categoria que aceita (linha) envia EMPTY_GTIN_REASON "sem código cadastrado"', () => {
    const p = montarPayloadItem(familia, variacoes, capaPictureId);
    expect(p.variations[1].attributes).toEqual([{ id: 'EMPTY_GTIN_REASON', value_id: '17055160' }]);
  });
  it('GTIN interno 3000* é tratado como sem código (EMPTY_GTIN_REASON)', () => {
    const p = montarPayloadItem(familia, [{ ...variacoes[0], gtin: '30001234' }], capaPictureId);
    expect(p.variations[0].attributes).toEqual([{ id: 'EMPTY_GTIN_REASON', value_id: '17055160' }]);
  });
  it('GTIN com comprimento inválido (3 dígitos) é tratado como ausente → EMPTY_GTIN_REASON', () => {
    const p = montarPayloadItem(familia, [{ ...variacoes[0], gtin: '123' }], capaPictureId);
    expect(p.variations[0].attributes).toEqual([{ id: 'EMPTY_GTIN_REASON', value_id: '17055160' }]);
  });
  it('GTIN com 9 dígitos (código interno fornecedor, lote #48) é tratado como ausente → EMPTY_GTIN_REASON', () => {
    const p = montarPayloadItem(familia, [{ ...variacoes[0], gtin: '533100017' }], capaPictureId);
    expect(p.variations[0].attributes).toEqual([{ id: 'EMPTY_GTIN_REASON', value_id: '17055160' }]);
  });
  it('GTIN de 13 dígitos com dígito verificador errado é tratado como ausente → EMPTY_GTIN_REASON', () => {
    const p = montarPayloadItem(familia, [{ ...variacoes[0], gtin: '1234567890123' }], capaPictureId);
    expect(p.variations[0].attributes).toEqual([{ id: 'EMPTY_GTIN_REASON', value_id: '17055160' }]);
  });
  it('EAN-8 com dígito verificador errado (lote #46, importado) → EMPTY_GTIN_REASON', () => {
    const p = montarPayloadItem(familia, [{ ...variacoes[0], gtin: '48251671' }], capaPictureId);
    expect(p.variations[0].attributes).toEqual([{ id: 'EMPTY_GTIN_REASON', value_id: '17055160' }]);
  });
  it('cor sem GTIN em categoria sem suporte (botão MLB270272) não envia GTIN nem EMPTY_GTIN_REASON', () => {
    const botao = { ...familia, categoria_ml_id: 'MLB270272' };
    const p = montarPayloadItem(botao, [{ ...variacoes[1] }], capaPictureId);
    const ids = (p.variations[0].attributes ?? []).map((a) => a.id);
    expect(ids).not.toContain('GTIN');
    expect(ids).not.toContain('EMPTY_GTIN_REASON');
  });
  it('variação unitária sem cor usa valor controlado em vez de COLOR vazio', () => {
    const p = montarPayloadItem(
      { ...familia, categoria_ml_id: 'MLB189007' },
      [{ ...variacoes[0], cor: null }],
      capaPictureId,
    );
    expect(p.variations[0].attribute_combinations).toEqual([{ id: 'COLOR', value_name: 'Único' }]);
  });
  it('categoria Zíperes (MLB271227) com 1 variação publica item plano: family_name, price/available_quantity no corpo, sem variations (ADR-0084)', () => {
    const cursor = { ...familia, categoria_ml_id: 'MLB271227' };
    const p = montarPayloadItem(cursor, [variacoes[0]], capaPictureId);
    expect(p.family_name).toBe('Linha XIK 120 Várias Cores');
    expect(p.price).toBe(9.9);
    expect(p.available_quantity).toBe(5);
    expect(p.seller_custom_field).toBe('00000101');
    expect(p.variations).toBeUndefined();
    expect(p.attributes).toEqual(expect.arrayContaining([{ id: 'COLOR', value_name: 'Azul' }]));
    // Validado via API real: a ML rejeita title no item plano com family_name.
    expect(p.title).toBeUndefined();
  });
  it('categoria Zíperes (MLB271227) com >1 variação ainda não tem suporte — falha LOUD em vez de publicar errado', () => {
    const cursor = { ...familia, categoria_ml_id: 'MLB271227' };
    expect(() => montarPayloadItem(cursor, variacoes, capaPictureId)).toThrow(/múltiplas cores/);
  });
  it('item plano com titulo_ml nulo falha LOUD em vez de mandar family_name vazio ao ML', () => {
    const cursor = { ...familia, categoria_ml_id: 'MLB271227', titulo_ml: null };
    expect(() => montarPayloadItem(cursor, [variacoes[0]], capaPictureId)).toThrow(/titulo_ml nulo/);
  });
  it('ramo variations (categoria comum, não item plano) com titulo_ml nulo falha LOUD em vez de mandar title vazio ao ML', () => {
    const cursor = { ...familia, titulo_ml: null };
    expect(() => montarPayloadItem(cursor, variacoes, capaPictureId)).toThrow(/titulo_ml nulo/);
  });
  it('categoria sem essa exigência (linha, MLB270273) não envia family_name', () => {
    const p = montarPayloadItem(familia, variacoes, capaPictureId);
    expect(p.family_name).toBeUndefined();
  });
  it('ADR-0087: formato="plano" força item plano numa categoria FORA do Set (retry reativo)', () => {
    const p = montarPayloadItem(familia, [variacoes[0]], capaPictureId, null, null, undefined, null, undefined, 'plano');
    expect(p.family_name).toBe('Linha XIK 120 Várias Cores');
    expect(p.price).toBe(9.9);
    expect(p.variations).toBeUndefined();
  });
  it('item plano com rótulo TAM envia atributo personalizado Tamanho, não COLOR', () => {
    const tamanho = { ...variacoes[0], cor: 'TAM 01', gtin: '3000028543500' };
    const p = montarPayloadItem(
      { ...familia, categoria_ml_id: 'MLB270264' },
      [tamanho],
      capaPictureId,
      null,
      null,
      undefined,
      null,
      undefined,
      'plano',
    );
    expect(p.attributes).toEqual(expect.arrayContaining([
      { name: 'Tamanho', value_name: 'TAM 01' },
    ]));
    expect(p.attributes).not.toEqual(expect.arrayContaining([
      { id: 'COLOR', value_name: 'TAM 01' },
    ]));
  });

  // ADR-0167: item plano com tamanho (roupa/calçado) precisa de SIZE + SIZE_GRID_ID +
  // SIZE_GRID_ROW_ID juntos (Spike 051 §4, confirmado via /items/validate real — sem os três, o
  // ML recusa com missing.fashion_grid).
  it('item plano com tamanho e guia de medidas envia SIZE + SIZE_GRID_ID + SIZE_GRID_ROW_ID (ADR-0167)', () => {
    const roupa = { ...familia, categoria_ml_id: 'MLB108803' };
    const v = { ...variacoes[0], tamanho: 'P', sizeGridId: '8522331', sizeGridRowId: '8522331:1' };
    const p = montarPayloadItem(roupa, [v], capaPictureId, null, null, undefined, null, undefined, 'plano');
    expect(p.attributes).toEqual(expect.arrayContaining([
      { id: 'SIZE', value_name: 'P' },
      { id: 'SIZE_GRID_ID', value_name: '8522331' },
      { id: 'SIZE_GRID_ROW_ID', value_name: '8522331:1' },
    ]));
  });

  // Achado real de produção (2026-09-19, sandália): /items/validate recusou SIZE="37"
  // (invalid.fashion_grid.size.values) e só aceitou SIZE="37 BR" — o rótulo da linha do chart,
  // não o valor cru de `variacoes.tamanho`. Em vestuário os dois coincidem (P=P), por isso não
  // apareceu nos testes de jaqueta — mas o contrato correto é sempre "usa sizeLabel".
  it('item plano com sizeLabel diferente de tamanho usa sizeLabel no SIZE (achado real de calçado, ADR-0167)', () => {
    const calcado = { ...familia, categoria_ml_id: 'MLB273770' };
    const v = { ...variacoes[0], tamanho: '37', sizeLabel: '37 BR', sizeGridId: '8078230', sizeGridRowId: '8078230:5' };
    const p = montarPayloadItem(calcado, [v], capaPictureId, null, null, undefined, null, undefined, 'plano');
    expect(p.attributes).toEqual(expect.arrayContaining([{ id: 'SIZE', value_name: '37 BR' }]));
    expect(p.attributes).not.toEqual(expect.arrayContaining([{ id: 'SIZE', value_name: '37' }]));
  });

  it('item plano sem sizeLabel cai no tamanho cru (compat — vestuário onde os dois coincidem)', () => {
    const roupa = { ...familia, categoria_ml_id: 'MLB108803' };
    const v = { ...variacoes[0], tamanho: 'P', sizeGridId: '8522331', sizeGridRowId: '8522331:1' };
    const p = montarPayloadItem(roupa, [v], capaPictureId, null, null, undefined, null, undefined, 'plano');
    expect(p.attributes).toEqual(expect.arrayContaining([{ id: 'SIZE', value_name: 'P' }]));
  });

  it('item plano sem tamanho não envia SIZE/SIZE_GRID_ID/SIZE_GRID_ROW_ID (INV-1 — org sem tipo de produto)', () => {
    const p = montarPayloadItem(
      { ...familia, categoria_ml_id: 'MLB271227' }, [variacoes[0]], capaPictureId,
      null, null, undefined, null, undefined, 'plano',
    );
    const ids = p.attributes.map((a) => a.id);
    expect(ids).not.toContain('SIZE');
    expect(ids).not.toContain('SIZE_GRID_ID');
    expect(ids).not.toContain('SIZE_GRID_ROW_ID');
  });

  it('item plano com tamanho mas SEM guia de medidas resolvida falha LOUD (nunca publica sem grid numa categoria que exige)', () => {
    const roupa = { ...familia, categoria_ml_id: 'MLB108803' };
    const v = { ...variacoes[0], tamanho: 'P' };
    expect(() => montarPayloadItem(roupa, [v], capaPictureId, null, null, undefined, null, undefined, 'plano'))
      .toThrow(/guia de tamanhos/i);
  });

  // ADR-0182 D7 / Spike 056 §5: CLOTHING_LOTS valida sem grid, tamanho em CLOTHING_LOT_SIZE.
  it('tamanhoSemGuia: envia CLOTHING_LOT_SIZE e nenhum SIZE/SIZE_GRID_* (ADR-0182 D7)', () => {
    const kit = { ...familia, categoria_ml_id: 'MLB271219' };
    const v = { ...variacoes[0], tamanho: '4', tamanhoSemGuia: 'CLOTHING_LOT_SIZE' as const };
    const p = montarPayloadItem(kit, [v], capaPictureId, null, null, undefined, null, undefined, 'plano');
    expect(p.attributes.filter((a) => a.id === 'CLOTHING_LOT_SIZE')).toEqual([{ id: 'CLOTHING_LOT_SIZE', value_name: '4' }]);
    const ids = p.attributes.map((a) => a.id);
    expect(ids).not.toContain('SIZE');
    expect(ids).not.toContain('SIZE_GRID_ID');
    expect(ids).not.toContain('SIZE_GRID_ROW_ID');
  });

  // Emenda ADR-0182 (2026-10-17): SWIMWEAR não tem guia — tamanho cru em SIZE, sem SIZE_GRID_*.
  it('tamanhoSemGuia SIZE (SWIMWEAR): envia SIZE cru e nenhum SIZE_GRID_*/CLOTHING_LOT_SIZE', () => {
    const praia = { ...familia, categoria_ml_id: 'MLB430391' };
    const v = { ...variacoes[0], tamanho: '6', tamanhoSemGuia: 'SIZE' as const };
    const p = montarPayloadItem(praia, [v], capaPictureId, null, null, undefined, null, undefined, 'plano');
    expect(p.attributes.filter((a) => a.id === 'SIZE')).toEqual([{ id: 'SIZE', value_name: '6' }]);
    const ids = p.attributes.map((a) => a.id);
    expect(ids).not.toContain('SIZE_GRID_ID');
    expect(ids).not.toContain('SIZE_GRID_ROW_ID');
    expect(ids).not.toContain('CLOTHING_LOT_SIZE');
  });

  it('tamanhoSemGuia ausente e sem grid continua falhando LOUD', () => {
    const kit = { ...familia, categoria_ml_id: 'MLB271219' };
    const v = { ...variacoes[0], tamanho: '4', tamanhoSemGuia: null };
    expect(() => montarPayloadItem(kit, [v], capaPictureId, null, null, undefined, null, undefined, 'plano'))
      .toThrow(/sem guia de tamanhos resolvida/);
  });
});

describe('montarPayloadItem com 2a foto', () => {
  const familia = { titulo_ml: 'T', descricao_ml: 'D', categoria_ml_id: 'MLB255054', atributos_ml: [] };
  const variacoes = [
    { codigo: '00000001', cor: 'Branco', estoque: 5, preco_publicacao: 10, gtin: '7891234567895', ml_picture_id: 'P1' },
  ];
  it('cada variação tem [capa, capa2, própria] e item.pictures inclui a capa2', () => {
    const p = montarPayloadItem(familia, variacoes, 'CAPA', 'CAPA2', null);
    expect(p.variations[0].picture_ids).toEqual(['CAPA', 'CAPA2', 'P1']);
    expect(p.pictures.map((x) => x.id)).toEqual(expect.arrayContaining(['CAPA', 'CAPA2', 'P1']));
  });
  it('sem capa2 (null) mantém [capa, própria]', () => {
    const p = montarPayloadItem(familia, variacoes, 'CAPA', null, null);
    expect(p.variations[0].picture_ids).toEqual(['CAPA', 'P1']);
  });
  // Regressão: família sem foto-capa própria mas com 2ª foto comum. A capa2 é por
  // definição a 2ª foto e nunca deve assumir a 1ª posição (o ML usa a 1ª como capa
  // da galeria). Sem capa, a própria foto da cor lidera; a capa2 cai para 2º.
  it('sem capa mas com capa2: a própria foto lidera e a capa2 fica em 2º (não vira capa)', () => {
    const p = montarPayloadItem(familia, variacoes, null, 'CAPA2', null);
    expect(p.variations[0].picture_ids).toEqual(['P1', 'CAPA2']);
    expect(p.pictures[0].id).not.toBe('CAPA2');
    expect(p.pictures[0].id).toBe('P1');
  });
});

describe('montarPayloadItem com 3a foto (CAPA3)', () => {
  const familia = { titulo_ml: 'T', descricao_ml: 'D', categoria_ml_id: 'MLB255054', atributos_ml: [] };
  const variacoes = [
    { codigo: '00000001', cor: 'Branco', estoque: 5, preco_publicacao: 10, gtin: '7891234567895', ml_picture_id: 'P1' },
  ];
  it('cada variação tem [capa, capa2, capa3, própria] e item.pictures inclui a capa3', () => {
    const p = montarPayloadItem(familia, variacoes, 'CAPA', 'CAPA2', 'CAPA3');
    expect(p.variations[0].picture_ids).toEqual(['CAPA', 'CAPA2', 'CAPA3', 'P1']);
    expect(p.pictures.map((x) => x.id)).toEqual(expect.arrayContaining(['CAPA', 'CAPA2', 'CAPA3', 'P1']));
  });
  // A capa3 vem logo após a capa2 (decisão Diego 2026-06-10), sem buraco quando falta a capa2.
  it('com capa3 mas sem capa2: [capa, capa3, própria]', () => {
    const p = montarPayloadItem(familia, variacoes, 'CAPA', null, 'CAPA3');
    expect(p.variations[0].picture_ids).toEqual(['CAPA', 'CAPA3', 'P1']);
  });
  // Regressão: família sem foto-capa própria. capa2/capa3 nunca lideram; a própria foto da cor lidera.
  it('sem capa mas com capa2+capa3: própria lidera, depois capa2, capa3', () => {
    const p = montarPayloadItem(familia, variacoes, null, 'CAPA2', 'CAPA3');
    expect(p.variations[0].picture_ids).toEqual(['P1', 'CAPA2', 'CAPA3']);
    expect(p.pictures[0].id).toBe('P1');
  });
});

describe('montarPayloadItem com dimensões (ADR-0018)', () => {
  it('mescla os SELLER_PACKAGE_* nos attributes quando válidas', () => {
    const p = montarPayloadItem(familia, variacoes, capaPictureId, null, null, undefined, {
      altura_cm: 18, largura_cm: 7, comprimento_cm: 7, peso_gramas: 150,
    });
    const ids = p.attributes.map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining([
      'BRAND', 'MODEL', 'SELLER_PACKAGE_HEIGHT', 'SELLER_PACKAGE_WIDTH', 'SELLER_PACKAGE_LENGTH', 'SELLER_PACKAGE_WEIGHT',
    ]));
    expect(p.attributes.find((a) => a.id === 'SELLER_PACKAGE_WEIGHT')?.value_name).toBe('150 g');
  });

  it('não adiciona pacote quando dimensões inválidas (placeholder 0,1cm)', () => {
    const p = montarPayloadItem(familia, variacoes, capaPictureId, null, null, undefined, {
      altura_cm: 0.1, largura_cm: 0.1, comprimento_cm: 0.1, peso_gramas: 100,
    });
    expect(p.attributes.some((a) => a.id.startsWith('SELLER_PACKAGE'))).toBe(false);
  });

  it('não adiciona pacote quando dimensões ausentes (undefined)', () => {
    const p = montarPayloadItem(familia, variacoes, capaPictureId);
    expect(p.attributes.some((a) => a.id.startsWith('SELLER_PACKAGE'))).toBe(false);
  });
});

describe('ordenarVariacoesPrincipal', () => {
  const vs = [
    { codigo: '00000003' }, { codigo: '00000001' }, { codigo: '00000002' },
  ];
  it('põe a principal primeiro, resto por código', () => {
    expect(ordenarVariacoesPrincipal(vs, '00000002').map((v) => v.codigo))
      .toEqual(['00000002', '00000001', '00000003']);
  });
  it('sem principal (null) → tudo por código', () => {
    expect(ordenarVariacoesPrincipal(vs, null).map((v) => v.codigo))
      .toEqual(['00000001', '00000002', '00000003']);
  });
  it('principal inexistente → tudo por código', () => {
    expect(ordenarVariacoesPrincipal(vs, '00009999').map((v) => v.codigo))
      .toEqual(['00000001', '00000002', '00000003']);
  });
});

describe('montarPayloadItem aceitaEmptyGtin override (E4 — categoria prevista)', () => {
  // MLB189007 (furadeira) NÃO está no Set hard-coded; sem o override não enviaria EMPTY_GTIN_REASON.
  const prevista = { titulo_ml: 'Furadeira', descricao_ml: 'D', categoria_ml_id: 'MLB189007', atributos_ml: [{ id: 'BRAND', value_name: 'Bosch' }] };
  const semGtin = [{ codigo: '900A', cor: 'Preto', estoque: 5, preco_publicacao: 99, gtin: null, ml_picture_id: 'P1' }];

  it('override=true → variação sem GTIN recebe EMPTY_GTIN_REASON', () => {
    const p = montarPayloadItem(prevista, semGtin, 'CAPA', null, null, 'gold_special', null, true);
    expect(p.variations[0].attributes).toEqual([{ id: 'EMPTY_GTIN_REASON', value_id: '17055160' }]);
  });
  it('override ausente (undefined) e fora do Set hard-coded → não envia EMPTY_GTIN_REASON', () => {
    const p = montarPayloadItem(prevista, semGtin, 'CAPA');
    const ids = (p.variations[0].attributes ?? []).map((a) => a.id);
    expect(ids).not.toContain('EMPTY_GTIN_REASON');
  });
  it('override=false → não envia (categoria não expõe o atributo)', () => {
    const p = montarPayloadItem(prevista, semGtin, 'CAPA', null, null, 'gold_special', null, false);
    const ids = (p.variations[0].attributes ?? []).map((a) => a.id);
    expect(ids).not.toContain('EMPTY_GTIN_REASON');
  });
});

// Incidente 2026-09-20 (grade de jaqueta): COLOR ia só com `value_name` livre. O ML aceita, mas
// reescreve o nome pelo dicionário ("Azul Marinho" → "Azul-marinho") e deixa sem `value_id` a cor
// que não existe na categoria — fora dos filtros de cor da busca. Validado contra a API real: o
// ML aceita `value_id` + `value_name` juntos e preserva o nome do cadastro.
describe('montarPayloadItem — COLOR com value_id do dicionário (item plano)', () => {
  const planoComCor = (cor: string, corValueId?: string | null) => montarPayloadItem(
    familia,
    [{ ...variacoes[0], cor, corValueId }],
    capaPictureId, null, null, undefined, null, undefined, 'plano',
  );
  const color = (p: { attributes: { id?: string }[] }) => p.attributes.find((a) => a.id === 'COLOR');

  it('envia value_id junto com o nome do cadastro quando a cor existe no dicionário', () => {
    expect(color(planoComCor('Azul Marinho', '283161'))).toEqual({
      id: 'COLOR', value_id: '283161', value_name: 'Azul Marinho',
    });
  });

  it('sem value_id resolvido, mantém o comportamento atual (só value_name)', () => {
    expect(color(planoComCor('Azul Royal', null))).toEqual({ id: 'COLOR', value_name: 'Azul Royal' });
    expect(color(planoComCor('Azul Royal'))).toEqual({ id: 'COLOR', value_name: 'Azul Royal' });
  });

  it('rótulo TAM continua virando atributo Tamanho, sem COLOR nem value_id', () => {
    const p = planoComCor('TAM 01', '283161');
    expect(color(p)).toBeUndefined();
    expect(p.attributes).toEqual(expect.arrayContaining([{ name: 'Tamanho', value_name: 'TAM 01' }]));
  });
});

// ADR-0221: categoria sem COLOR — o valor da variação vai também no eixo da categoria (por SKU).
describe('montarPayloadItem — eixo da categoria sem COLOR (item plano)', () => {
  const kit = { ...familia, categoria_ml_id: 'MLB277581', atributos_ml: [
    { id: 'MODEL', value_name: 'Agulhas' }, { id: 'THREADS_COLOR', value_name: 'Branco' },
  ] };
  const plano = (cor: string | null, eixoId?: string | null) => montarPayloadItem(
    kit, [{ ...variacoes[0], cor, eixoId }], capaPictureId, null, null, undefined, null, undefined, 'plano',
  );
  const ids = (p: { attributes: { id?: string; value_name?: string }[] }, id: string) =>
    p.attributes.filter((a) => a.id === id);

  it('manda COLOR e o eixo com o valor da variação; tira o eixo da ficha da família', () => {
    const p = plano('Coração', 'THREADS_COLOR');
    expect(ids(p, 'COLOR')).toEqual([{ id: 'COLOR', value_name: 'Coração' }]);
    expect(ids(p, 'THREADS_COLOR')).toEqual([{ id: 'THREADS_COLOR', value_name: 'Coração' }]);
  });

  it('sem eixo: igual a antes (ficha da família intacta)', () => {
    const p = plano('Coração', null);
    expect(ids(p, 'THREADS_COLOR')).toEqual([{ id: 'THREADS_COLOR', value_name: 'Branco' }]);
  });

  it('variação sem cor: não inventa valor no eixo e mantém o da ficha', () => {
    const p = plano(null, 'THREADS_COLOR');
    expect(ids(p, 'THREADS_COLOR')).toEqual([{ id: 'THREADS_COLOR', value_name: 'Branco' }]);
  });
});

// ADR-0204: regressão byte-idêntica. Sem `galeriaExtra`, o payload de TODAS as famílias tem que sair
// exatamente como antes da galeria do kit vinculado (snapshots tirados no código intocado).
describe('montarPayloadItem — regressão byte-idêntica sem galeria (ADR-0204)', () => {
  const comTamanho = {
    ...variacoes[0], tamanho: 'M', sizeLabel: 'M', sizeGridId: 'G1', sizeGridRowId: 'G1:2',
  };
  it('ramo variations sem tamanho', () => {
    expect(JSON.stringify(montarPayloadItem(familia, variacoes, capaPictureId, 'CAPA2', 'CAPA3', undefined, null, true)))
      .toMatchInlineSnapshot(`"{"title":"Linha XIK 120 Várias Cores","category_id":"MLB270273","currency_id":"BRL","buying_mode":"buy_it_now","listing_type_id":"gold_special","condition":"new","pictures":[{"id":"CAPA1"},{"id":"CAPA2"},{"id":"CAPA3"},{"id":"PIC1"},{"id":"PIC2"}],"attributes":[{"id":"BRAND","value_name":"Avil"},{"id":"MODEL","value_name":"XIK 120"}],"variations":[{"attribute_combinations":[{"id":"COLOR","value_name":"Azul"}],"available_quantity":5,"price":9.9,"picture_ids":["CAPA1","CAPA2","CAPA3","PIC1"],"seller_custom_field":"00000101","attributes":[{"id":"GTIN","value_name":"7891234567895"}]},{"attribute_combinations":[{"id":"COLOR","value_name":"Verde"}],"available_quantity":0,"price":9.9,"picture_ids":["CAPA1","CAPA2","CAPA3","PIC2"],"seller_custom_field":"00000102","attributes":[{"id":"EMPTY_GTIN_REASON","value_id":"17055160"}]}]}"`);
  });
  it('ramo variations com tamanho', () => {
    expect(JSON.stringify(montarPayloadItem(familia, [comTamanho], capaPictureId, 'CAPA2', null)))
      .toMatchInlineSnapshot(`"{"title":"Linha XIK 120 Várias Cores","category_id":"MLB270273","currency_id":"BRL","buying_mode":"buy_it_now","listing_type_id":"gold_special","condition":"new","pictures":[{"id":"CAPA1"},{"id":"CAPA2"},{"id":"PIC1"}],"attributes":[{"id":"BRAND","value_name":"Avil"},{"id":"MODEL","value_name":"XIK 120"}],"variations":[{"attribute_combinations":[{"id":"COLOR","value_name":"Azul"}],"available_quantity":5,"price":9.9,"picture_ids":["CAPA1","CAPA2","PIC1"],"seller_custom_field":"00000101","attributes":[{"id":"GTIN","value_name":"7891234567895"}]}]}"`);
  });
  it('ramo plano sem tamanho', () => {
    expect(JSON.stringify(montarPayloadItem(familia, [variacoes[0]], capaPictureId, 'CAPA2', 'CAPA3', undefined, null, undefined, 'plano')))
      .toMatchInlineSnapshot(`"{"category_id":"MLB270273","currency_id":"BRL","buying_mode":"buy_it_now","listing_type_id":"gold_special","condition":"new","pictures":[{"id":"CAPA1"},{"id":"CAPA2"},{"id":"CAPA3"},{"id":"PIC1"}],"attributes":[{"id":"BRAND","value_name":"Avil"},{"id":"MODEL","value_name":"XIK 120"},{"id":"COLOR","value_name":"Azul"},{"id":"GTIN","value_name":"7891234567895"}],"price":9.9,"available_quantity":5,"seller_custom_field":"00000101","family_name":"Linha XIK 120 Várias Cores"}"`);
  });
  it('ramo plano com tamanho', () => {
    expect(JSON.stringify(montarPayloadItem(familia, [comTamanho], null, null, null, 'gold_pro', null, true, 'plano')))
      .toMatchInlineSnapshot(`"{"category_id":"MLB270273","currency_id":"BRL","buying_mode":"buy_it_now","listing_type_id":"gold_pro","condition":"new","pictures":[{"id":"PIC1"}],"attributes":[{"id":"BRAND","value_name":"Avil"},{"id":"MODEL","value_name":"XIK 120"},{"id":"COLOR","value_name":"Azul"},{"id":"GTIN","value_name":"7891234567895"},{"id":"SIZE","value_name":"M"},{"id":"SIZE_GRID_ID","value_name":"G1"},{"id":"SIZE_GRID_ROW_ID","value_name":"G1:2"}],"price":9.9,"available_quantity":5,"seller_custom_field":"00000101","family_name":"Linha XIK 120 Várias Cores"}"`);
  });
  it('galeriaExtra vazia ou ausente → mesmo JSON (os dois ramos)', () => {
    const sem = montarPayloadItem(familia, variacoes, capaPictureId, 'CAPA2', null);
    expect(JSON.stringify(montarPayloadItem(familia, variacoes, capaPictureId, 'CAPA2', null, undefined, undefined, undefined, undefined, [])))
      .toBe(JSON.stringify(sem));
    const plano = montarPayloadItem(familia, [variacoes[0]], capaPictureId, null, null, undefined, null, undefined, 'plano');
    expect(JSON.stringify(montarPayloadItem(familia, [variacoes[0]], capaPictureId, null, null, undefined, null, undefined, 'plano', undefined)))
      .toBe(JSON.stringify(plano));
  });
});

// ADR-0204: kit vinculado leva a galeria da base. Variação do kit não tem foto própria (ml_picture_id nulo).
describe('montarPayloadItem — galeriaExtra (ADR-0204)', () => {
  const kit = [{ ...variacoes[0], ml_picture_id: null }];
  it('ramo variations: galeria ao fim de pictures e de picture_ids, sem repetir capa/capa2', () => {
    const p = montarPayloadItem(familia, kit, 'CAPA1', 'CAPA2', null, undefined, null, undefined, undefined, ['G1', 'CAPA2', 'G2', 'CAPA1']);
    expect(p.pictures.map((x) => x.id)).toEqual(['CAPA1', 'CAPA2', 'G1', 'G2']);
    expect(p.variations[0].picture_ids).toEqual(['CAPA1', 'CAPA2', 'G1', 'G2']);
  });
  it('ramo variations com foto própria: galeria vem depois da foto da cor', () => {
    const p = montarPayloadItem(familia, [variacoes[0]], 'CAPA1', null, null, undefined, null, undefined, undefined, ['G1', 'PIC1']);
    expect(p.pictures.map((x) => x.id)).toEqual(['CAPA1', 'PIC1', 'G1']);
    expect(p.variations[0].picture_ids).toEqual(['CAPA1', 'PIC1', 'G1']);
  });
  it('ramo plano: galeria ao fim de pictures, sem repetir', () => {
    const p = montarPayloadItem(familia, kit, 'CAPA1', null, null, undefined, null, undefined, 'plano', ['G1', 'CAPA1', 'G2']);
    expect(p.pictures.map((x) => x.id)).toEqual(['CAPA1', 'G1', 'G2']);
    expect(p.variations).toBeUndefined();
  });
});
