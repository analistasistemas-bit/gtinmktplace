// ADR-0219 F3: colunas configuráveis do Financeiro › Detalhe do líquido. Seleção, Data, Comprador e Liberação
// (o status que decide a ação de saque) são fixas, fora daqui.
import { criarRegistroColunas, type DefColuna } from '@/lib/colunas';

export type ColunaFin = 'produtos' | 'unidades' | 'bruto' | 'retido' | 'liquido' | 'markup';

/** Ordem padrão = a tabela antes da F3, todas visíveis. */
export const REGISTRO_FIN = criarRegistroColunas<ColunaFin, DefColuna<ColunaFin>>([
  { id: 'produtos', rotulo: 'Produtos' },
  { id: 'unidades', rotulo: 'Un.' },
  { id: 'bruto', rotulo: 'Bruto' },
  { id: 'retido', rotulo: 'Retido (ML)' },
  { id: 'liquido', rotulo: 'Líquido' },
  { id: 'markup', rotulo: 'Markup' },
], []);
export const CHAVE_EXIBICAO_FIN = 'financeiro-detalhe.exibicao';
