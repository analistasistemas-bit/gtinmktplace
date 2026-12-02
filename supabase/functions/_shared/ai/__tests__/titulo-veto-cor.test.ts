import { describe, it, expect } from 'vitest';
import { posProcessarTitulo, type DadosFonteTitulo } from '../titulo-pos';
import { SLOTS_VAZIOS, type TituloSlots } from '../titulo-slots';

// Emenda ADR-0044 (2026-12-02): em Beleza sem atributo de cor, a cor vetada nunca entra no título.
const fonte = (nomePai: string, extra: Partial<DadosFonteTitulo> = {}): DadosFonteTitulo => ({
  nomePai, descricaoPai: '', tipoProdutoBusca: '', cores: [], fornecedor: null, ...extra,
});
const slots = (s: Partial<TituloSlots>): TituloSlots => ({ ...SLOTS_VAZIOS, ...s });

describe('veto de cor em `variacao`', () => {
  const rosaMosqueta = slots({ produto: 'Shampoo', marca: 'Natuplant', modelo: 'Rosa Mosqueta', medida: '300ml', variacao: 'Rosa' });

  it.each([[['Rosa']], [[]]])('Rosa Mosqueta com cores %j → sem " Rosa" final', (cores) => {
    const t = posProcessarTitulo(rosaMosqueta, fonte('Shampoo Natuplant Rosa Mosqueta 300ml', { cores, coresVetadas: ['Rosa'] }));
    expect(t).toContain('Rosa Mosqueta');
    expect(t).not.toMatch(/ Rosa$/);
  });

  it('variação só com a cor vetada → some', () => {
    const t = posProcessarTitulo(slots({ produto: 'Shampoo', variacao: 'Rosa' }),
      fonte('Shampoo Rosa Mosqueta', { cores: ['Rosa'], coresVetadas: ['Rosa'] }));
    expect(t).toBe('Shampoo');
  });

  it('"Óleo" vetado com "Óleo de Banho" em modelo', () => {
    const t = posProcessarTitulo(slots({ produto: 'Sabonete Líquido', modelo: 'Óleo de Banho', variacao: 'Óleo' }),
      fonte('Sabonete Liquido Oleo de Banho', { cores: ['Óleo'], coresVetadas: ['Óleo'] }));
    expect(t).toContain('Óleo de Banho');
    expect(t).not.toMatch(/ Óleo$/);
  });

  it('"Marrom Café" vetada → sem "Marrom"', () => {
    const t = posProcessarTitulo(slots({ produto: 'Shampoo', variacao: 'Marrom Café' }),
      fonte('Shampoo Marrom Cafe', { cores: ['Marrom Café'], coresVetadas: ['Marrom Café'] }));
    expect(t).not.toContain('Marrom');
  });

  it('"Café" em variação com vetada "Marrom Café" sai; o de modelo fica (uma vez)', () => {
    const t = posProcessarTitulo(slots({ produto: 'Shampoo', modelo: 'Natuplant Café', variacao: 'Café' }),
      fonte('Shampoo Natuplant Cafe', { cores: ['Marrom Café'], coresVetadas: ['Marrom Café'] }));
    expect(t.match(/Café/g)).toHaveLength(1);
    expect(t).not.toContain('Marrom');
  });

  it('"BCO" (normalizado BRANCO) com vetada "Branco" → sem Branco', () => {
    const t = posProcessarTitulo(slots({ produto: 'Sabonete', variacao: 'BCO' }),
      fonte('Sabonete BCO', { cores: ['Branco'], coresVetadas: ['Branco'] }));
    expect(t).not.toMatch(/branco/i);
  });

  it('"12" com vetada "Rosa 12" → fica "12"', () => {
    const t = posProcessarTitulo(slots({ produto: 'Esmalte', medida: '8ml', variacao: '12' }),
      fonte('Esmalte 12 Rosa 8ml', { cores: ['Rosa 12'], coresVetadas: ['Rosa 12'] }));
    expect(t).toMatch(/\b12\b/);
    expect(t).not.toContain('Rosa');
  });

  it('"Rosa 12" com vetada "Rosa 12" → só "12"', () => {
    const t = posProcessarTitulo(slots({ produto: 'Esmalte', medida: '8ml', variacao: 'Rosa 12' }),
      fonte('Esmalte 12 Rosa 8ml', { cores: ['Rosa 12'], coresVetadas: ['Rosa 12'] }));
    expect(t).toMatch(/\b12\b/);
    expect(t).not.toContain('Rosa');
  });

  it('"Rosa Mosqueta" em variação com vetada "Rosa" fica (nem toda palavra é vetada)', () => {
    const t = posProcessarTitulo(slots({ produto: 'Óleo Corporal', variacao: 'Rosa Mosqueta' }),
      fonte('Oleo Corporal Rosa Mosqueta', { coresVetadas: ['Rosa'] }));
    expect(t).toContain('Rosa Mosqueta');
  });

  // Sob veto nada fica pior que hoje: a limpeza ADR-0198 (cor que o nome não declara) vale também.
  it.each<[string, string[], RegExp]>([
    ['Preto', [], /Preto/],
    ['Vermelho', [], /Vermelho/],
    ['Rosa Claro', ['Rosa'], /Claro/],
  ])('variação "%s" (cores %j) com vetada Rosa → cor da IA não entra', (variacao, cores, proibida) => {
    const t = posProcessarTitulo(slots({ produto: 'Shampoo', variacao }),
      fonte('Shampoo Rosa Mosqueta', { cores, coresVetadas: ['Rosa'] }));
    expect(t).not.toMatch(proibida);
    expect(t).toBe('Shampoo');
  });

  // Revisão de código (Grok): só a cor PURA não declarada sai; ingrediente em `variacao` fica.
  it('"Rosa Mosqueta" em variação com nome sem a frase → fica', () => {
    const t = posProcessarTitulo(slots({ produto: 'Shampoo', variacao: 'Rosa Mosqueta' }),
      fonte('Shampoo Natuplant', { cores: ['Rosa'], coresVetadas: ['Rosa'] }));
    expect(t).toContain('Rosa Mosqueta');
  });

  // Revisão de código (Codex B2): pontuação não esconde a cor vetada; sentinela nunca entra.
  it('"Rosa, 12" com vetada "Rosa 12" → só "12"', () => {
    const t = posProcessarTitulo(slots({ produto: 'Shampoo', variacao: 'Rosa, 12' }),
      fonte('Shampoo 12 Rosa', { cores: ['Rosa 12'], coresVetadas: ['Rosa 12'] }));
    expect(t).toBe('Shampoo 12');
  });

  it.each(['Outra', '(sem cor identificada)'])('sentinela "%s" sob veto → sai', (variacao) => {
    const t = posProcessarTitulo(slots({ produto: 'Shampoo', variacao }),
      fonte('Shampoo Rosa Mosqueta', { coresVetadas: ['Rosa'] }));
    expect(t).toBe('Shampoo');
  });

  // Revisão de código (Codex B1): o código da cor vetada discrimina famílias-irmãs — não some.
  it('par "Shampoo 12 Rosa" / "Shampoo 13 Rosa" com variacao vazia → títulos distintos', () => {
    const titulo = (n: string) => posProcessarTitulo(slots({ produto: 'Shampoo', variacao: '' }),
      fonte(`Shampoo ${n} Rosa`, { cores: [`Rosa ${n}`], coresVetadas: [`Rosa ${n}`] }));
    expect(titulo('12')).toContain('12');
    expect(titulo('13')).toContain('13');
    expect(titulo('12')).not.toBe(titulo('13'));
  });

  it('código já presente em outro slot não é repetido', () => {
    const t = posProcessarTitulo(slots({ produto: 'Shampoo', modelo: 'Tom 12', variacao: '' }),
      fonte('Shampoo Tom 12 Rosa', { cores: ['Rosa 12'], coresVetadas: ['Rosa 12'] }));
    expect(t.match(/\b12\b/g)).toHaveLength(1);
  });

  describe('variacaoDiscrimina sob veto', () => {
    const condicionador = (variacao: string) => posProcessarTitulo(
      slots({ produto: 'Condicionador Hidratante Concentrado', medida: '1000ml', variacao }),
      fonte(`Condicionador Hidratante Concentrado ${variacao} 1000ml`, { cores: ['Rosa'], coresVetadas: ['Rosa'] }),
    );

    it.each(['Tratamento Intensivo Diário 2', 'Tratamento Intensivo Diário'])('"%s" vira cortável: não lança, ≤60, sem Rosa', (v) => {
      const t = condicionador(v);
      expect(t.length).toBeLessThanOrEqual(60);
      expect(t).not.toContain('Rosa');
    });

    it('"12" continua protegido do corte', () => {
      const t = posProcessarTitulo(
        slots({ produto: 'Esmalte Cremoso Hipoalergênico', modelo: 'Coleção Clássicos da Vovó', medida: '8ml', variacao: '12' }),
        fonte('Esmalte Cremoso Hipoalergenico Colecao Classicos da Vovo 12 Rosa 8ml', { cores: ['Rosa 12'], coresVetadas: ['Rosa 12'] }),
      );
      expect(t).toMatch(/\b12$/);
      expect(t.length).toBeLessThanOrEqual(60);
    });
  });

  describe('grade', () => {
    const vestido = (extra: Partial<DadosFonteTitulo>) => posProcessarTitulo(
      slots({ produto: 'Vestido Midi', material: 'Viscose', variacao: 'Preto' }),
      fonte('VESTIDO MIDI VISCOSE PRETO', { cores: ['Preto'], grade: true, genero: 'feminino', ...extra }),
    );
    it('com vetada → sem a cor', () => expect(vestido({ coresVetadas: ['Preto'] })).not.toContain('Preto'));
    it('sem vetada → com a cor', () => expect(vestido({})).toContain('Preto'));
  });

  it('cor em `modelo` não é tocada', () => {
    const t = posProcessarTitulo(slots({ produto: 'Sabonete', modelo: 'Rosa' }),
      fonte('Sabonete Rosa', { cores: ['Rosa'], coresVetadas: ['Rosa'] }));
    expect(t).toBe('Sabonete Rosa');
  });
});
