import { describe, expect, it } from 'vitest';
import { montarUserPrompt, posProcessarDescricao } from '../copywriter-prompt';
import { diagnosticarTitulo } from '../titulo-pos';
import { SLOTS_VAZIOS } from '../titulo-slots';

const NOME = 'KIT GLITTER 3G C/12UND';
const v = (cor: string, nome = NOME) => ({ codigo: cor, cor, preco: 1, nome });

describe('família só com "Sortido"', () => {
  it('prompt proíbe "cor escolhida"; com outra cor junto, segue o normal', () => {
    const p = (variacoes: ReturnType<typeof v>[]) =>
      montarUserPrompt({ nome: NOME, descricao_detalhado: '12 UNIDADES EM CORES SORTIDAS', variacoes });
    expect(p([v('Sortido')])).toContain('- Sortido');
    expect(p([v('Sortido')])).toContain('o comprador não escolhe a cor');
    expect(p([v('Sortido'), v('Ouro 150')])).not.toContain('o comprador não escolhe a cor');
  });

  it('pós-processamento tira o bullet falso e não o injeta', () => {
    const d = 'Texto.\n\n📦 O QUE VOCÊ RECEBE\n\n• 12 potinhos.\n• Cor escolhida no anúncio.';
    expect(posProcessarDescricao(d, NOME, '', [v('Sortido')])).not.toMatch(/escolhida/);
    expect(posProcessarDescricao('Texto.', NOME, '', [v('Sortido')])).not.toMatch(/escolhida/);
    expect(posProcessarDescricao(d, NOME, '', [v('Sortido'), v('Ouro 150')])).toMatch(/Cor escolhida/);
  });

  it('título leva "Sortido" no lugar da cor que a IA inventou', () => {
    const r = diagnosticarTitulo(
      { ...SLOTS_VAZIOS, produto: 'Kit Glitter', medida: '3g', quantidade: '12un', variacao: 'Dourado' },
      { nomePai: NOME, descricaoPai: '', tipoProdutoBusca: '', cores: ['Sortido'], fornecedor: null },
    );
    expect(r.titulo).toBe('Kit Glitter 3g 12un Sortido');
  });
});
