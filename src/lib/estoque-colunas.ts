// ADR-0219 F2: colunas configuráveis da lista do Estoque. Produto e ações são estruturais (fora daqui).
import type { CSSProperties } from 'react';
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

/** Tracks do grid da lista a partir das colunas visíveis, na ordem do operador (cabeçalho e card usam a mesma).
 *  Abaixo de `md` só Saldo é coluna (o resto é `hidden`); a última track é a das ações. */
export function estiloGridProduto(colunas: readonly ColunaEstoque[]): CSSProperties {
  const md = colunas.map((c) => REGISTRO_ESTOQUE.def(c).largura);
  const sm = colunas.includes('saldo') ? ['3.25rem'] : [];
  return {
    '--grid-sm': ['minmax(0,1fr)', ...sm, '5.5rem'].join(' '),
    '--grid-md': ['minmax(0,1fr)', ...md, '21rem'].join(' '),
  } as CSSProperties;
}
