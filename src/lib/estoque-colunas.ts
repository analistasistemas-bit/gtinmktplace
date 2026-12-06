// ADR-0219 F2: colunas configuráveis da lista do Estoque. Produto e ações são estruturais (fora daqui).
import { criarRegistroColunas, type DefColuna } from '@/lib/colunas';

export type ColunaEstoque = 'skus' | 'saldo' | 'disponibilidade' | 'canais';

export interface DefColunaEstoque extends DefColuna<ColunaEstoque> {
  /** Track do grid em md+. */
  largura: string;
  /** Só aparece em md+ (abaixo disso a célula some; a Exibição não muda o celular). */
  soMd?: boolean;
}

/** Ordem padrão = a lista antes da F2, todas visíveis. "Disponibilidade" era o cabeçalho "Situação" (pílula do
 *  saldo): renomeado para não colidir com a faceta Situação. */
export const REGISTRO_ESTOQUE = criarRegistroColunas<ColunaEstoque, DefColunaEstoque>([
  { id: 'skus', rotulo: 'SKUs', largura: '3.5rem', soMd: true },
  { id: 'saldo', rotulo: 'Saldo', largura: '5.5rem' },
  { id: 'disponibilidade', rotulo: 'Disponibilidade', largura: '8rem', soMd: true },
  { id: 'canais', rotulo: 'Canais', largura: '8rem', soMd: true },
], []);
export const CHAVE_EXIBICAO_ESTOQUE = 'estoque.exibicao';
