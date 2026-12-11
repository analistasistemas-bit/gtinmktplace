import { codigoAposRef } from '../extrair';
import { describe, it, expect } from 'vitest';
import { extrairCorDoTexto, extrairCorDeVariacao } from '../extrair';

describe('extrairCorDoTexto', () => {
  it('retorna null quando nenhuma cor é encontrada', () => {
    expect(extrairCorDoTexto(['LINHA P/COST.XIK 120 2000J 455'])).toBeNull();
  });

  it('encontra cor case-insensitive', () => {
    expect(extrairCorDoTexto(['LINHA VERMELHA PARA COSTURA'])).toBe('Vermelho');
    expect(extrairCorDoTexto(['fita preta 5mm'])).toBe('Preto');
  });

  it('respeita word boundary (não casa azulejado com azul)', () => {
    expect(extrairCorDoTexto(['piso azulejado decorado'])).toBeNull();
  });

  it('prefere sinônimo mais longo (azul royal antes de azul)', () => {
    expect(extrairCorDoTexto(['Linha azul royal premium'])).toBe('Azul Royal');
  });

  it('busca em múltiplos textos do array', () => {
    expect(extrairCorDoTexto(['código opaco', 'descrição: fita pink neon'])).toBe('Rosa Neon');
  });

  it('retorna a forma canônica (não a forma do texto)', () => {
    expect(extrairCorDoTexto(['cor: PRETA 100% poliéster'])).toBe('Preto');
    expect(extrairCorDoTexto(['cru natural'])).toBe('Cru');
  });

  it('ignora arrays vazios ou strings vazias', () => {
    expect(extrairCorDoTexto([])).toBeNull();
    expect(extrairCorDoTexto(['', '', null as unknown as string])).toBeNull();
  });
});

describe('extrairCorDoTexto — regressão lote #24', () => {
  it('Salmon (grafia inglesa) → Salmão', () => {
    expect(extrairCorDoTexto(['Tecido Oxford Liso Salmon de 10 mt para Uniforme e Decoração'])).toBe('Salmão');
  });

  it('Rosa Pink não perde o Pink (cor composta cadastrada no dicionário)', () => {
    expect(extrairCorDoTexto(['Tecido Oxford Liso Rosa Pink de 10 mt para Uniforme e Decoração'])).toBe('Rosa Pink');
  });
});

describe('extrairCorDoTexto — cor composta fora do dicionário', () => {
  it.each([
    ['Coloração Creme Colore 7.7 - Marrom Dourado 125g', 'Marrom Dourado'],
    ['Coloração Creme Colore 3.0 - Castanho Escuro 125g', 'Castanho Escuro'],
    ['Coloração Creme Colore 4.0 - Castanho Médio 125g', 'Castanho Médio'],
    ['Coloração Creme Colore 6.66 - Vermelho Intenso 125g', 'Vermelho Intenso'],
    ['Coloração Creme Colore 1.0 - Preto Azulado 125g', 'Preto Azulado'],
    ['FITA CETIM BUFALO N.3 16MM 152 (327) AZUL TURQUESA 50MT', 'Azul Turquesa'],
    ['L.LIZA FINA 7195 CASTANHO-CLARO', 'Castanho Claro'],
    ['LINHA CASTANHO MEDIO', 'Castanho Médio'],
    ['Coloração Castanho Claro Dourado 125g', 'Castanho Claro Dourado'],
    ['Tecido Azul Escuro 10 metros', 'Azul Escuro'],
    ['Coloração Creme Colore 6.0 - Louro Escuro 125g', 'Louro Escuro'],
    ['Coloração Creme Colore 7.0 - Louro Médio 125g', 'Louro Médio'],
    ['Coloração Louro Claro Dourado 125g', 'Louro Claro Dourado'],
    ['L.LIZA FINA LOIRO-CLARO', 'Loiro Claro'],
    ['Coloração Creme Colore 6.7 - Chocolate 125g', 'Chocolate'],
    ['Coloração Marrom Chocolate 125g', 'Marrom Chocolate'],
    ['Coloração Louro 125g', 'Louro'],
    ['Peruca Loira Lisa', 'Loiro'],
    ['Coloração Chocolate Escuro 125g', 'Chocolate Escuro'],
    ['Coloração Chocolate Dourado 125g', 'Chocolate Dourado'],
  ])('%s → %s', (nome, cor) => {
    expect(extrairCorDoTexto([nome])).toBe(cor);
  });

  it.each([
    ['Forma para chocolate vermelha', 'Vermelho'],
    ['Shampoo roxo para cabelo loiro 300ml', 'Roxo'],
    ['Shampoo para cabelo louro 300ml', null],
    ['Shampoo para cabelos loiros 300ml', null],
    ['Essência aroma chocolate 100ml', null],
    ['Bala sabor chocolate', null],
  ])('finalidade não é cor: %s → %s', (nome, cor) => {
    expect(extrairCorDoTexto([nome])).toBe(cor);
  });

  it('composta cadastrada no dicionário continua canônica', () => {
    expect(extrairCorDoTexto(['Linha Azul Claro'])).toBe('Azul Claro');
    expect(extrairCorDoTexto(['FITA VERMELHO ESCURO'])).toBe('Vermelho Escuro');
  });

  it('cor sem tom ao lado continua no dicionário', () => {
    expect(extrairCorDoTexto(['Alfinete N.0 Dourado'])).toBe('Dourado');
    expect(extrairCorDoTexto(['Linha Castanho'])).toBe('Marrom');
  });

  it('não une palavras de textos diferentes', () => {
    expect(extrairCorDoTexto(['Linha Marrom', 'Dourado Premium'])).toBe('Dourado');
  });

  it('composta do nome do pai não troca a cor da variação', () => {
    expect(extrairCorDeVariacao('Linha Preto', 'Linha Verde Escuro')).toBe('Preto');
    expect(extrairCorDeVariacao('Linha Dourado', 'Linha Marrom Dourado')).toBe('Dourado');
    expect(extrairCorDeVariacao('Linha Preto', 'Linha Preto Azulado')).toBe('Preto');
  });

  it('composta do pai vale quando a variação não tem cor', () => {
    expect(extrairCorDeVariacao('Coloração 125g', 'Coloração Marrom Dourado')).toBe('Marrom Dourado');
  });

  it('segundo tom não se perde depois de prefixo cadastrado', () => {
    expect(extrairCorDoTexto(['Coloração Azul Claro Dourado 125g'])).toBe('Azul Claro Dourado');
    expect(extrairCorDoTexto(['Vermelho Escuro Intenso'])).toBe('Vermelho Escuro Intenso');
  });
});

describe('extrairCorDeVariacao', () => {
  // A descrição detalhada é prosa de marketing por família: contém cores incidentais
  // que não nomeiam a cor do produto. Documenta o falso positivo que motivou o helper.
  const DESCRICAO_INCIDENTAL =
    'A LINHA DE CIMA (QUE FAZ O DESENHO COLORIDO) É MAIS GROSSA. USAR A MESMA LINHA BRILHANTE.';

  it('o dicionário casaria "colorido" da prosa como Multicolor (motivação do helper)', () => {
    expect(extrairCorDoTexto([DESCRICAO_INCIDENTAL])).toBe('Multicolor');
  });

  it('não usa a descrição: nome sem cor + descrição com cor incidental → null (cai no Vision)', () => {
    expect(
      extrairCorDeVariacao('LINHA 100% POLIESTER 150 15000MT', 'LINHA 100% POLIESTER 150 15000MT'),
    ).toBeNull();
  });

  it('extrai a cor quando está no nome da variação', () => {
    expect(extrairCorDeVariacao('LINHA P/COSTURA 1500MT BRANCO', 'LINHA P/COSTURA 1500MT CORES')).toBe('Branco');
  });

  it('extrai a cor quando está no nome do pai (família de cor única)', () => {
    expect(extrairCorDeVariacao('LINHA POLIESTER', 'LINHA POLIESTER PRETA')).toBe('Preto');
  });
});

import { extrairCorECodigo } from '../extrair';

describe('extrairCorECodigo', () => {
  it('"2 em 1" não é código + cor (ADR-0198)', () => {
    expect(extrairCorECodigo('Tanox Pop 1kg - Creme para pentear e hidratar 2 em 1')).toBeNull();
    expect(extrairCorECodigo('Creme 2 em 1 para pentear BRILHO UVA 1kg')).toBeNull();
  });
  it('código + cor antes de um "2 em 1" continua valendo', () => {
    expect(extrairCorECodigo('FITA 1370 CACAU 2 EM 1')).toEqual({ cor: 'Cacau', codigo: '1370' });
  });
  it('cor seguida de número continua valendo', () => {
    expect(extrairCorECodigo('BARBANTE ALGODAO CONES 4/6 21 ROSA PINK 570'))
      .toEqual({ cor: 'Rosa Pink', codigo: '21' });
  });
  it('código + cor literal (perde nada): VERMELHO TOMATE', () => {
    expect(extrairCorECodigo('FITA CETIM PROGRESSO N.1 1354 VERMELHO TOMATE 10MT'))
      .toEqual({ cor: 'Vermelho Tomate', codigo: '1354' });
  });
  it('expande abreviações: AZ TIFFANY → Azul Tiffany', () => {
    expect(extrairCorECodigo('FITA CETIM PROGRESSO N.07 247 AZ TIFFANY 10MT'))
      .toEqual({ cor: 'Azul Tiffany', codigo: '247' });
  });
  it('expande VD LIMA → Verde Lima', () => {
    expect(extrairCorECodigo('FITA CETIM PROGRESSO N.07 2036 VD LIMA 10MT'))
      .toEqual({ cor: 'Verde Lima', codigo: '2036' });
  });
  it('expande AMA CL → Amarelo Claro', () => {
    expect(extrairCorECodigo('FITA CETIM PROGRESSO N.07 2052 AMA CL 10MT'))
      .toEqual({ cor: 'Amarelo Claro', codigo: '2052' });
  });
  it('preserva zero à esquerda no código: 009', () => {
    expect(extrairCorECodigo('FITA CETIM PROGRESSO N.07 009 ROSA PETALA 10MT'))
      .toEqual({ cor: 'Rosa Pétala', codigo: '009' });
  });
  it('restaura acento de palavra única: SALMAO → Salmão', () => {
    expect(extrairCorECodigo('FITA CETIM PROGRESSO N.07 392 SALMAO 10MT'))
      .toEqual({ cor: 'Salmão', codigo: '392' });
  });
  it('restaura acento mantendo o resto literal: LRJ CITRICO → Lrj Cítrico', () => {
    expect(extrairCorECodigo('FITA CETIM PROGRESSO N.07 278 LRJ CITRICO 10MT'))
      .toEqual({ cor: 'Lrj Cítrico', codigo: '278' });
  });
  it('acento com abreviação no início: VD BOTANICO → Verde Botânico', () => {
    expect(extrairCorECodigo('FITA CETIM PROGRESSO N.07 2017 VD BOTANICO 10MT'))
      .toEqual({ cor: 'Verde Botânico', codigo: '2017' });
  });
  it('palavra sem acento conhecido fica title-case: AMARANTO', () => {
    expect(extrairCorECodigo('FITA CETIM PROGRESSO N.07 2055 RS AMARANTO 10MT'))
      .toEqual({ cor: 'Rs Amaranto', codigo: '2055' });
  });
  it('vários dígitos: usa o último seguido de letras (10 BCA → Branco 10)', () => {
    expect(extrairCorECodigo('LINHA P/COST.XIK 120 2000J 10 BCA'))
      .toEqual({ cor: 'Branco', codigo: '10' });
  });
  it('sem dígito antes da cor → null (cai no dicionário)', () => {
    expect(extrairCorECodigo('FITA CETIM PROGRESSO N.3 PRETO 10MT')).toBeNull();
  });
  it('ignora o tamanho (10MT) e tokens mistos', () => {
    expect(extrairCorECodigo('FITA CETIM PROGRESSO N.1 1355 MARSALA 10MT'))
      .toEqual({ cor: 'Marsala', codigo: '1355' });
  });
  it('metragem separada ("10 mt ...") não é código+cor → null (bug lote #48)', () => {
    expect(extrairCorECodigo('Tecido Oxford Liso Branco de 10 mt para Uniforme e Decoração'))
      .toBeNull();
  });
});

describe('extrairCorDeVariacao com metragem separada (regressão lote #48)', () => {
  it('cai no dicionário e acha a cor do nome, não a frase da metragem', () => {
    expect(
      extrairCorDeVariacao(
        'Tecido Oxford Liso Branco de 10 mt para Uniforme e Decoração',
        'Tecido Oxford Liso de 10 m para Uniforme e Decoração',
      ),
    ).toBe('Branco');
  });
});

describe('extrairCorECodigo — regressão lote #33', () => {
  // "...901 AZ PISCINA UND" virava null (UND contava como 3ª palavra e estourava o
  // limite de 2), caindo no Vision — que colidiu com outra cor da mesma família
  // ("VD AGUA CL") no mesmo canônico "Azul Claro" por falta de bucket certo.
  it('sufixo de unidade do fornecedor (UND) no fim não conta como palavra da cor', () => {
    expect(extrairCorECodigo('EUROROMA FIORE 8/4 150G 500MT 901 AZ PISCINA UND'))
      .toEqual({ cor: 'Azul Piscina', codigo: '901' });
  });

  it('mesmo caso sem o sufixo UND já funcionava (referência)', () => {
    expect(extrairCorECodigo('EUROROMA FIORE 8/4 150G 500MT 901 AZ PISCINA'))
      .toEqual({ cor: 'Azul Piscina', codigo: '901' });
  });

  it('outro caso real do lote #33: ANIL PROFUNDO UND', () => {
    expect(extrairCorECodigo('CLEA DUPLO COR 2856 ANIL PROFUNDO UND'))
      .toEqual({ cor: 'Anil Profundo', codigo: '2856' });
  });

  it('cor de 3 palavras + UND continua null (limite de 2 palavras continua valendo)', () => {
    expect(extrairCorECodigo('EUROROMA FIORE 8/4 150G 500MT 800 VD AGUA CL UND')).toBeNull();
  });
});

describe('extrairCorDoTexto — regressão lote #30', () => {
  it('Champagne é cor própria (não colapsa pra "Bege")', () => {
    expect(extrairCorDoTexto(['Tecido Helanca Light Champagne Lycra Tensionada 3,00 X 1,80 Metros'])).toBe('Champagne');
  });

  it('Marfin é reconhecido e normalizado pra "Marfim" (não colapsa pra "Bege")', () => {
    expect(extrairCorDoTexto(['Tecido Helanca Light Marfin Lycra Tensionada 3,00 X 1,80 Metros'])).toBe('Marfim');
  });

  it('Azul Petróleo mantém o qualificador (não colapsa pra "Petróleo")', () => {
    expect(extrairCorDoTexto(['Tecido Helanca Light Azul Petróleo Lycra Tensionada 3,00 X 1,80 Metros'])).toBe('Azul Petróleo');
  });

  it('Cinza Médio mantém o qualificador (não colapsa pra "Cinza")', () => {
    expect(extrairCorDoTexto(['Tecido Helanca Light Cinza Médio Lycra Tensionada 3,00 X 1,80 Metros'])).toBe('Cinza Médio');
  });

  it('Amarelo Canário mantém o qualificador (não colapsa pra "Amarelo")', () => {
    expect(extrairCorDoTexto(['Tecido Helanca Light Amarelo Canário Lycra Tensionada 3,00 X 1,80 Metros'])).toBe('Amarelo Canário');
  });

  it('Roxo Médio mantém o qualificador (não colapsa pra "Roxo")', () => {
    expect(extrairCorDoTexto(['Tecido Helanca Light Roxo Médio Lycra Tensionada 3,00 X 1,80 Metros'])).toBe('Roxo Médio');
  });
});

describe('extrairCorECodigo — código após REF (lote #79)', () => {
  it.each([
    ['RENDA REF.0384-0234 OURO C/20MT', 'Ouro', '0384-0234'],
    ['RENDA REF.0384-0335A PRATA C/20MT', 'Prata', '0384-0335A'],
    ['RENDA REF JC-009S PRATA C/20MT', 'Prata', 'JC-009S'],
    ['RENDA REF JC 008 OURO C/20MT', 'Ouro', 'JC 008'],
    ['RENDA REF JC-004 OURO C/10MT', 'Ouro', 'JC-004'],
  ])('%s → %s %s', (nome, cor, codigo) => {
    expect(extrairCorECodigo(nome)).toEqual({ cor, codigo });
  });
  it.each([
    ['BORDADO EM PECA REF.T-005 5CM VERMELHO C/13,71MT', 'Vermelho', 'T-005'],
    ['BORDADO EM PECA REF T 035 10CM BCO C/13,71MT', 'Branco', 'T 035'],
    ['BORDADO EM PECA REF TC 002 2,5CM BCO C/13,71MT', 'Branco', 'TC 002'],
  ])('medida depois do código não entra nele: %s', (nome, cor, codigo) => {
    expect(extrairCorECodigo(nome)).toEqual({ cor, codigo });
  });
  it.each([
    ['BORDADO REF T-005 5 CM VERMELHO C/13MT', 'Vermelho', 'T-005'],
    ['BORDADO EM PECA REF.T-005 5CM VERDE BEBE C/13,71MT', 'Verde Bebê', 'T-005'],
    ['BORDADO EM PECA REF TC 002 2,5 CM BCO C/13,71MT', 'Branco', 'TC 002'],
    ['RENDA REF. 20 MT OURO', 'Ouro', '20'],
    ['ESMALTE REF 123 8ML VERMELHO', 'Vermelho', '123'],
    ['BORDADO EM PECA REF.T-005 5X5CM VERMELHO', 'Vermelho', 'T-005'],
    ['RENDA REF.0384-0234 - OURO', 'Ouro', '0384-0234'],
    ['RENDA REF: 0384-0234 OURO.', 'Ouro', '0384-0234'],
    ['RENDA REF.: 0384/0234 OURO', 'Ouro', '0384/0234'],
    ['BORDADO EM PECA REF T-003 BCO PASS 2,20CM C/13,7M', 'Branco Pass', 'T-003'],
  ])('formatos de REF: %s', (nome, cor, codigo) => {
    expect(extrairCorECodigo(nome)).toEqual({ cor, codigo });
  });
  it.each([
    'CADERNO REF.AB-123 CAPA DURA 96FLS',
    'REF.AB-1020 CADERNO 96FLS',
    'RENDA REF.0384-0234 LARGA C/20MT',
    'ESMALTE REF 8ML VERMELHO',
  ])('REF sem cor conhecida logo após o código não vira cor: %s', (nome) => {
    expect(extrairCorECodigo(nome)).toBeNull();
  });
  it('prefixo do código é curto: "REF POLO AZUL TAM 42" não vira código', () => {
    // Cai na regra antiga ("42 PRETO"), como antes da regra do REF.
    expect(extrairCorECodigo('CAMISA REF POLO AZUL TAM 42 PRETO')).toEqual({ cor: 'Preto', codigo: '42' });
  });
  it('REF com regra antiga no mesmo nome: código curto do REF não engole o número da cor', () => {
    expect(extrairCorECodigo('FITA CETIM REF.123 1354 VERMELHO TOMATE 10MT'))
      .toEqual({ cor: 'Vermelho Tomate', codigo: '1354' });
  });
  it('cor tem de abrir na primeira palavra após o código', () => {
    // O ramo REF recusa; o resultado é o mesmo da regra antiga sem o REF.
    expect(extrairCorECodigo('CADERNO REF. 96 FOLHAS AZUL')).toEqual(extrairCorECodigo('CADERNO 96 FOLHAS AZUL'));
  });
  it('REF com número antes da cor abreviada: vale a regra antiga', () => {
    expect(extrairCorECodigo('LINHA P/COST.XIK REF 120 10 BCA')).toEqual({ cor: 'Branco', codigo: '10' });
  });
  it('REF sem cor depois não vira cor', () => {
    expect(extrairCorECodigo('RENDA REF.0384-0234 C/20MT')).toBeNull();
  });
  it('REF sem dígito não é código', () => {
    expect(extrairCorECodigo('RENDA REF OURO C/20MT')).toBeNull();
  });
  it('"referência" não é REF', () => {
    expect(extrairCorECodigo('FITA REFERENCIA OURO')).toBeNull();
  });
});

describe('codigoAposRef', () => {
  it.each([
    ['RENDA REF.0384-1555B OURO C/20MT', '0384-1555B'],
    ['RENDA OURO REF.0384-1555B LOTE 19', '0384-1555B'],
    ['RENDA REF JC 008 OURO', 'JC 008'],
    ['RENDA SEM REFERENCIA', null],
  ])('%s → %s', (nome, codigo) => expect(codigoAposRef(nome)).toBe(codigo));
});
