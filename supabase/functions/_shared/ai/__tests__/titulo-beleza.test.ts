import { describe, it, expect } from 'vitest';
import { tituloBeleza } from '../titulo-beleza';

const s = (produto = '', medida = '') => ({ descricaoPai: '', produto, medida });
type Caso = [string, { descricaoPai: string; produto: string; medida: string }, string | null];

const casos: Caso[] = [
  // os 5 aprovados pelo Diego (spec, tabela "Decisões")
  ['Condicionador Cachos Supremos (MEGA VOLUME) 500ml', s('Condicionador'), 'Condicionador Cachos Supremos Mega Volume 500ml'],
  ['BOX SOS Cronograma Capilar Reconstrução', s('Box'), 'Box SOS Cronograma Capilar Reconstrução'],
  ['Coloração Creme Colore 12.11 - Louro Extra Claro Cinza Intenso 125g', s('Coloração'), 'Coloração Colore 12.11 Louro Extra Claro Cinza Intenso 125g'],
  ['Máscara Mel de Cenoura 250g', s('Máscara'), 'Máscara Mel de Cenoura 250g'],
  ['Pó Descolorante desColore Camomila 20g', s('Pó Descolorante'), 'Pó Descolorante desColore Camomila 20g'],
  // identidade e limpeza
  ['BOX SOS Cronograma Capilar Hidratação', s('Box'), 'Box SOS Cronograma Capilar Hidratação'],
  ['BOX SOS ANTIQUEDA', s('Box'), 'Box SOS Antiqueda'],
  ['Creme para Pentear Multifuncional GreenMax 300ml', s('Creme para Pentear'), 'Creme para Pentear Multifuncional GreenMax 300ml'],
  ['Coloração Creme Colore 6.65 - Cereja 125g', s('Coloração'), 'Coloração Creme Colore 6.65 Cereja 125g'],
  ['Creme 2 em 1 para pentear e hidratar BRILHO UVA 1kg', s('Creme'), 'Creme 2 em 1 para Pentear e Hidratar Brilho Uva 1kg'],
  ['Condicionador Cachos Cachos Supremos 500ml', s('Condicionador'), 'Condicionador Cachos Supremos 500ml'],
  ['PROMOÇÃO - Shampoo Tanox Pop Rainha dos Cachos Hair Fly 500ml', s('Shampoo'), 'Shampoo Tanox Pop Rainha dos Cachos Hair Fly 500ml'],
  ['Tanox Pop Rainha dos Cachos 1kg - Creme para pentear', s('Creme para Pentear'), 'Creme para Pentear Tanox Pop Rainha dos Cachos 1kg'],
  ['Ativador Cachos Supremos - Definição 900g', s('Ativador'), 'Ativador Cachos Supremos Definição 900g'],
  ['Shampoo + condicionador Tanox Trat Pós Química 2000ml', s('Shampoo'), 'Shampoo + Condicionador Tanox Trat Pós Química 2000ml'],
  ['Keratina líquida Tanox Trat 100ml', s('Keratina'), 'Keratina Líquida Tanox Trat 100ml'],
  // medida
  ['BOX SOS ANTIQUEDA', { descricaoPai: 'Shampoo 300ml e condicionador 300ml', produto: 'Box', medida: '300ml' }, 'Box SOS Antiqueda 300ml'],
  ['Shampoo Natuplant Café 300ml', s('Shampoo', '250ml'), 'Shampoo Natuplant Café 300ml'],
  ['BOX SOS ANTIQUEDA', s('Box', '300ml'), 'Box SOS Antiqueda'], // 300ml não está na fonte → não entra
  // null → caminho atual
  ['', s('Shampoo'), null],
  ['Shampoo', s('Shampoo'), null], // < 2 palavras
  ['Natuplant 300ml', s('Shampoo'), null], // nome não descreve o produto
  // 61+ caracteres sem dispensável que resolva
  ['Shampoo Hidratante Reconstrutor Antiquebra Nutritivo Fortalecedor 300ml', s('Shampoo'), null],
];

const norm = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

describe('tituloBeleza', () => {
  it.each(casos)('%s', (nome, slots, esperado) => {
    expect(tituloBeleza(nome, slots)).toBe(esperado);
  });

  it('resultado nunca passa de 60', () => {
    for (const [nome, slots] of casos) {
      const r = tituloBeleza(nome, slots);
      if (r !== null) expect(r.length).toBeLessThanOrEqual(60);
    }
  });

  it('todo token sem dígito do resultado aparece no nome', () => {
    for (const [nome, slots] of casos) {
      const r = tituloBeleza(nome, slots);
      if (r === null) continue;
      const fonte = new Set(norm(nome).split(/[^\p{L}\p{N}]+/u));
      for (const tok of r.split(' ')) {
        const t = norm(tok).replace(/[^\p{L}\p{N}]/gu, '');
        if (!t || /\d/.test(t)) continue;
        expect(fonte.has(t), `${tok} em ${nome}`).toBe(true);
      }
    }
  });
});
