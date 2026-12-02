import { describe, it, expect } from 'vitest';
import { diagnosticarTitulo, type DadosFonteTitulo } from '../titulo-pos';
import { SLOTS_VAZIOS, type TituloSlots } from '../titulo-slots';

// Golden do pipeline de título ANTES da emenda ADR-0044 (2026-12-02). Gerado no código anterior
// ao veto de cor: sem `coresVetadas` o pipeline tem de produzir exatamente isto. Nunca atualizar
// o snapshot (`vitest -u`) — se quebrar, a mudança alterou o comportamento padrão.
const fonte = (nomePai: string, extra: Partial<DadosFonteTitulo> = {}): DadosFonteTitulo => ({
  nomePai, descricaoPai: '', tipoProdutoBusca: '', cores: [], fornecedor: null, ...extra,
});
const slots = (s: Partial<TituloSlots>): TituloSlots => ({ ...SLOTS_VAZIOS, ...s });

const CASOS: Array<[string, TituloSlots, DadosFonteTitulo]> = [
  [
    'lápis Avil mono-cor',
    slots({ produto: 'Lápis de Cor', marca: 'Avil', modelo: 'Jumbo', variacao: 'Preto' }),
    fonte('LAPIS DE COR JUMBO AVIL PRETO', { cores: ['Preto'], fornecedor: 'AVIL', tipoProdutoBusca: 'lápis de cor' }),
  ],
  [
    'chaton 5 cores',
    slots({ produto: 'Chaton Acrílico', medida: '6mm', quantidade: '100un', variacao: 'Sortido' }),
    fonte('CHATON ACRILICO 6MM C/100UN', { cores: ['Azul', 'Verde', 'Rosa', 'Preto', 'Branco'] }),
  ],
  [
    'alfinete N.0 PRATA',
    slots({ produto: 'Alfinete de Segurança', modelo: 'N.0', variacao: 'Prata' }),
    fonte('ALFINETE DE SEGURANCA N.0 PRATA', { cores: ['Prata'] }),
  ],
  [
    'grade Zaven mono-cor',
    slots({ produto: 'Vestido Midi', material: 'Viscose', caracteristica: 'Alcinha', variacao: 'Preto', marca: 'Zaven' }),
    fonte('VESTIDO MIDI ALCINHA VISCOSE ZAVEN', { cores: ['Preto'], grade: true, genero: 'feminino' }),
  ],
  [
    'grade Zaven multi-cor',
    slots({ produto: 'Camiseta Básica', material: '100% Algodão', variacao: 'Preto', marca: 'Zaven' }),
    fonte('CAMISETA BASICA 100% ALGODAO ZAVEN', { cores: ['Preto', 'Branco'], grade: true, genero: 'masculino' }),
  ],
  [
    'coloração Preto Azulado',
    slots({ produto: 'Coloração Creme', modelo: '1.1', medida: '50g', variacao: 'Preto Azulado' }),
    fonte('COLORACAO CREME 1.1 PRETO AZULADO 50G', { cores: ['Preto Azulado'] }),
  ],
  [
    'shampoo Rosa Mosqueta com cor Rosa',
    slots({ produto: 'Shampoo', marca: 'Natuplant', modelo: 'Rosa Mosqueta', medida: '300ml', variacao: 'Rosa' }),
    fonte('SHAMPOO NATUPLANT ROSA MOSQUETA 300ML', { cores: ['Rosa'] }),
  ],
  [
    'família sem cor com tamanho',
    slots({ produto: 'Agulha de Crochê', medida: '2,5mm', variacao: 'Tamanho 12' }),
    fonte('AGULHA DE CROCHE 2,5MM TAMANHO 12'),
  ],
  [
    'variação Rosa 12',
    slots({ produto: 'Esmalte Cremoso', medida: '8ml', variacao: 'Rosa 12' }),
    fonte('ESMALTE CREMOSO 12 ROSA 8ML', { cores: ['Rosa 12'] }),
  ],
  [
    'sem cor, cor em variação não declarada no nome (ADR-0198)',
    slots({ produto: 'Óleo de Banho', medida: '200ml', variacao: 'Rosa' }),
    fonte('OLEO DE BANHO 200ML'),
  ],
];

describe('golden do pipeline de título (sem coresVetadas)', () => {
  it.each(CASOS)('%s', (_nome, s, f) => {
    let resultado: unknown;
    try {
      resultado = diagnosticarTitulo(s, f);
    } catch (e) {
      resultado = { erro: (e as Error).message };
    }
    expect(resultado).toMatchSnapshot();
  });
});

// Os chamadores passam `coresVetadas: []` fora do recorte: tem de ser idêntico à opção ausente.
describe('coresVetadas: [] equivale à opção ausente', () => {
  const rodar = (s: TituloSlots, f: DadosFonteTitulo) => {
    try { return diagnosticarTitulo(s, f); } catch (e) { return { erro: (e as Error).message }; }
  };
  it.each(CASOS)('%s', (_nome, s, f) => {
    expect(rodar(s, { ...f, coresVetadas: [] })).toEqual(rodar(s, f));
  });
});
