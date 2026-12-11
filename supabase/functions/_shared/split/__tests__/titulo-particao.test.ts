import { describe, it, expect } from 'vitest';
import { gerarTituloParticao, tituloParticaoDeterministico } from '../titulo-particao';

const base = 'Passamanaria Búfalo 20m 3,5cm Poliéster Renda';

describe('título por partição (ADR-0048, emenda 11/12)', () => {
  it('cada faixa ganha uma palavra de busca própria, sem código', () => {
    expect([1, 2, 3, 4].map((p) => tituloParticaoDeterministico(base, p))).toEqual([
      `${base} Artesanato`, `${base} Costura`, `${base} Decoração`, `${base} Acabamento`,
    ]);
  });
  it('mais faixas que palavras → ordinal distinto', () => {
    expect(tituloParticaoDeterministico(base, 5)).toBe(`${base} Opção 6`);
  });
  it('palavra já presente no base é pulada (sem repetir, sem colidir)', () => {
    const b = 'Passamanaria Búfalo 20m 2,0cm Poliéster Ouro Artesanato';
    expect(tituloParticaoDeterministico(b, 1)).toBe('Passamanaria Búfalo 20m 2,0cm Poliéster Ouro Costura'); // 63 → cai Artesanato
    const titulos = [0, 1, 2, 3, 4].map((p) => (p ? tituloParticaoDeterministico(b, p) : b));
    expect(new Set(titulos).size).toBe(5);
  });
  it('≤60 derrubando palavra inteira, nunca o discriminador', () => {
    const longo = 'Bordado Inglês Búfalo Referência Cores Passa Fita Especial 13,71m';
    const t = tituloParticaoDeterministico(longo, 1);
    expect(t.length).toBeLessThanOrEqual(60);
    expect(t.endsWith(' Artesanato')).toBe(true);
    for (const token of t.split(' ')) expect(`${longo} Artesanato`.split(' ')).toContain(token);
  });
  it('remove pipe de título legado', () => {
    expect(tituloParticaoDeterministico('LINHA COSTURA 1500M | 100% POLIÉSTER', 1)).not.toContain('|');
  });
  it('caso degenerado: uma palavra só que estoura 60', () => {
    expect(tituloParticaoDeterministico('A'.repeat(58), 1).length).toBeLessThanOrEqual(60);
  });
  it('gerarTituloParticao usa o título da família (revisado), sem IA', async () => {
    expect(await gerarTituloParticao({ nome: 'X', descricao_detalhado: '', cores: [{ codigo: '1', cor: 'Ouro JC-001', preco: 1 }], tituloBase: base, particao: 1 }))
      .toBe(`${base} Artesanato`);
  });
});

it('corte não deixa conectivo pendurado', () => {
  const t = tituloParticaoDeterministico('Passamanaria Búfalo Dourada Bordada para Vestido de Festa', 2);
  expect(t).not.toMatch(/ (de|para|e) Costura$/);
  expect(t.endsWith('Costura')).toBe(true);
});
