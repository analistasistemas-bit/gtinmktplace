// ADR-0219 F6: colunas configuráveis da lista da Reposição › Sugestões. Foto e Produto são estruturais.
import type { CSSProperties } from 'react';
import { criarRegistroColunas, type DefColuna } from '@/lib/colunas';

export type ColunaReposicao = 'fornecedor' | 'urgencia' | 'tendencia' | 'dias' | 'a_caminho' | 'sugestao';

export interface DefColunaReposicao extends DefColuna<ColunaReposicao> {
  /** Track do grid em md+. */
  largura: string;
  /** Número alinhado à direita (cabeçalho junto). */
  direita?: boolean;
  /** Métrica: no celular fica na grade de números sob o nome. */
  metrica?: boolean;
}

/** Ordem padrão = a lista antes da F6, todas visíveis. */
export const REGISTRO_REPOSICAO = criarRegistroColunas<ColunaReposicao, DefColunaReposicao>([
  { id: 'fornecedor', rotulo: 'Fornecedor', largura: 'minmax(0,1fr)' },
  { id: 'urgencia', rotulo: 'Urgência', largura: '8.5rem' },
  { id: 'tendencia', rotulo: 'Tendência', largura: '4rem', direita: true, metrica: true },
  { id: 'dias', rotulo: 'Dias', largura: '4.5rem', direita: true, metrica: true },
  { id: 'a_caminho', rotulo: 'A caminho', largura: '4.5rem', direita: true, metrica: true },
  { id: 'sugestao', rotulo: 'Sugestão', largura: '7.5rem', direita: true, metrica: true },
], []);
export const CHAVE_EXIBICAO_REPOSICAO = 'reposicao.exibicao';

/** Tracks do desktop (Foto, Produto e as visíveis, na ordem do operador); o celular não usa. */
export function estiloGridReposicao(colunas: readonly ColunaReposicao[]): CSSProperties {
  return { '--grid-md': ['2.5rem', 'minmax(0,2.4fr)', ...colunas.map((c) => REGISTRO_REPOSICAO.def(c).largura)].join(' ') } as CSSProperties;
}
