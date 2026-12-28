import { describe, it, expect } from 'vitest';
import { extrairEstampa, extrairSufixoVariacao, resolverEixoVariacao } from '../eixo-variacao';

const PAI = 'Tecido Oxford Liso de 10m Estampas Exclusivas de Natal Premium';
const DESC = 'Tecido Oxford Liso de 10 metros Contínuo estampas de Natal com qualidade Premium.';
const est = (n: string) => ({ nome: `${PAI} ${n}` });

describe('extrairSufixoVariacao', () => {
  it('devolve o sufixo na grafia original', () => {
    expect(extrairSufixoVariacao(`${PAI} Est.6`, PAI)).toBe('Est.6');
  });

  it('tolera acento e caixa diferentes entre variação e pai — compara normalizado, devolve original', () => {
    expect(extrairSufixoVariacao('LINHA BÚFALO 100M Cor Azul', 'linha bufalo 100m')).toBe('Cor Azul');
  });

  it('espaçamento irregular não impede o casamento', () => {
    expect(extrairSufixoVariacao(`${PAI}   Est.9`, `  ${PAI} `)).toBe('Est.9');
  });

  it('nome idêntico ao pai → null (não há sufixo discriminante)', () => {
    expect(extrairSufixoVariacao(PAI, PAI)).toBeNull();
  });

  it('nome que não começa pelo pai → null', () => {
    expect(extrairSufixoVariacao('Outro Produto Est.6', PAI)).toBeNull();
  });

  it('pai vazio ou nome ausente → null', () => {
    expect(extrairSufixoVariacao(`${PAI} Est.6`, '')).toBeNull();
    expect(extrairSufixoVariacao(null, PAI)).toBeNull();
  });
});

describe('resolverEixoVariacao', () => {
  it('sufixo numerado + "estampa" na fonte → ESTAMPAS DISPONÍVEIS com valor canônico', () => {
    const eixo = resolverEixoVariacao([est('Est.6'), est('Est.31')], PAI, DESC);
    expect(eixo).toEqual({ rotulo: 'ESTAMPAS DISPONÍVEIS', valores: ['Estampa 6', 'Estampa 31'] });
  });

  it('aceita as quatro grafias da planilha para a mesma estampa', () => {
    const pai = 'Tecido Estampado';
    const eixo = resolverEixoVariacao(
      [{ nome: `${pai} Est.1` }, { nome: `${pai} Est-2` }, { nome: `${pai} EST 3` }, { nome: `${pai} Est4` }],
      pai,
      'tecido estampado',
    );
    expect(eixo?.valores).toEqual(['Estampa 1', 'Estampa 2', 'Estampa 3', 'Estampa 4']);
  });

  it('ordena numericamente — 6 antes de 18, que a ordem alfabética inverteria', () => {
    const eixo = resolverEixoVariacao([est('Est.18'), est('Est.6'), est('Est.33')], PAI, DESC);
    expect(eixo?.valores).toEqual(['Estampa 6', 'Estampa 18', 'Estampa 33']);
  });

  it('sem a palavra "estampa" na fonte → rótulo genérico e sufixo literal, sem reescrever', () => {
    const pai = 'Camiseta Básica';
    const eixo = resolverEixoVariacao([{ nome: `${pai} Tam.P` }, { nome: `${pai} Tam.G` }], pai, 'camiseta');
    expect(eixo?.rotulo).toBe('VARIAÇÕES DISPONÍVEIS');
    expect(eixo?.valores).toEqual(['Tam.G', 'Tam.P']);
  });

  it('UMA variação sem sufixo invalida o eixo inteiro — lista parcial descreveria errado o anúncio', () => {
    expect(resolverEixoVariacao([est('Est.6'), { nome: PAI }], PAI, DESC)).toBeNull();
  });

  it('variação sem nome → null (cai no caminho de cor)', () => {
    expect(resolverEixoVariacao([est('Est.6'), { nome: null }], PAI, DESC)).toBeNull();
  });

  it('família mono-variação → null (território do ADR-0044, cor única vai ao título)', () => {
    expect(resolverEixoVariacao([est('Est.6')], PAI, DESC)).toBeNull();
  });

  it('sufixos repetidos que colapsam em um só valor → null, não discriminam nada', () => {
    expect(resolverEixoVariacao([est('Est.6'), est('Est-6')], PAI, DESC)).toBeNull();
  });
});

describe('extrairEstampa', () => {
  const VISCO = 'Tecido Viscolinho Estampado 100% Viscose 5 Metros x 1,47m';

  it.each(['Sombrinha-1', 'Macara-1', 'Carnaval-2', 'Carnaval-1'])('lote #87: "Est. %s" → nome da estampa', (e) => {
    expect(extrairEstampa(`${VISCO} Est. ${e}`, VISCO)).toBe(e);
  });

  it.each([
    ['Est.5', 'Estampa 5'], ['Est-6', 'Estampa 6'], ['EST 6', 'Estampa 6'], ['Est6', 'Estampa 6'],
    ['EST.04/1', 'Estampa 04/1'], ['EST.CTA-14', 'CTA-14'], ['Estampa Floral', 'Floral'],
    ['Est. Rosa Azul', 'Rosa Azul'],
  ])('%s → %s', (sufixo, esperado) => {
    expect(extrairEstampa(`${VISCO} ${sufixo}`, VISCO)).toBe(esperado);
  });

  it.each(['Azul', 'Estrela', 'Estampado Azul', 'Est.', 'Est. -', 'Estampa Sortida', 'Estampas Sortidas'])(
    '"%s" não é estampa nomeada → null', (sufixo) => {
      expect(extrairEstampa(`${VISCO} ${sufixo}`, VISCO)).toBeNull();
    },
  );

  it('"EST" só é estampa quando o pai fala de estampa; por extenso vale sempre', () => {
    expect(extrairEstampa('Kit Agulha EST 12UND', 'Kit Agulha')).toBeNull();
    expect(extrairEstampa('Fita Cetim Estampa Floral', 'Fita Cetim')).toBe('Floral');
  });

  it('"estampa" só na descrição também libera a abreviação', () => {
    expect(extrairEstampa('Tecido Oxford Est. Floral', 'Tecido Oxford', 'Tecido estampado macio')).toBe('Floral');
  });

  it.each(['EST 12UND', 'EST. 5 metros', 'EST 10cm'])('"%s" é quantidade → null', (sufixo) => {
    expect(extrairEstampa(`${VISCO} ${sufixo}`, VISCO)).toBeNull();
  });

  it('nome que não repete o do pai: vale o "Est.X" do fim (PAI 92710170)', () => {
    const pai = 'Tecido Oxford Liso de 10m Estampas de Natal';
    expect(extrairEstampa('Tecido Oxford Liso de 10m Estampas Exclusivas de Natal Premium Est.18', pai)).toBe('Estampa 18');
    expect(extrairEstampa(`${pai} Premium Est.18`, pai)).toBe('Estampa 18');
    expect(extrairEstampa('Outro Tecido Est. Sombrinha-1', pai)).toBe('Sombrinha-1');
    expect(extrairEstampa('Est.22', pai)).toBe('Estampa 22');
    expect(extrairEstampa('EST.CTA-14', pai)).toBe('CTA-14');
    expect(extrairEstampa('Tecido Estrela', pai)).toBeNull();
    expect(extrairEstampa('Tecido Est. Floral Azul 5m', pai)).toBeNull();
    expect(extrairEstampa(null, pai)).toBeNull();
  });

  it('a lista da descrição usa o mesmo texto do campo da variação', () => {
    const vs = ['Est. Carnaval-2', 'Est. Carnaval-1'].map((e) => ({ nome: `${VISCO} ${e}` }));
    expect(resolverEixoVariacao(vs, VISCO, '')).toEqual({
      rotulo: 'ESTAMPAS DISPONÍVEIS', valores: ['Carnaval-1', 'Carnaval-2'],
    });
  });
});
