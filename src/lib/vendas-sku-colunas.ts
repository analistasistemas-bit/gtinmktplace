// ADR-0219 F1: colunas configuráveis do ranking da aba Vendas SKU. Expandir e SKU são estruturais (fora daqui).
import { criarRegistroColunas, type DefColuna } from '@/lib/colunas';

export type ColunaSku = 'lucro' | 'lucroPorUnidade' | 'markup' | 'margem' | 'bruto' | 'unidades' | 'devolucao' | 'abc' | 'tendencia';

/** Ordem padrão = a tabela antes da F1, todas visíveis. */
export const REGISTRO_SKU = criarRegistroColunas<ColunaSku, DefColuna<ColunaSku>>([
  { id: 'lucro', rotulo: 'Lucro' },
  { id: 'lucroPorUnidade', rotulo: 'Lucro/un.' },
  { id: 'markup', rotulo: 'Markup' },
  { id: 'margem', rotulo: 'Margem s/ venda' },
  { id: 'bruto', rotulo: 'Faturamento' },
  { id: 'unidades', rotulo: 'Unidades' },
  { id: 'devolucao', rotulo: 'Devolução' },
  { id: 'abc', rotulo: 'ABC' },
  { id: 'tendencia', rotulo: 'Tendência' },
], []);
export const CHAVE_EXIBICAO_SKU = 'vendas-sku.exibicao';
