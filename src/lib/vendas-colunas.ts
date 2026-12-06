// ADR-0219 F5: colunas configuráveis da tabela da aba Vendas. Expandir, Data e Comprador são fixas (fora daqui).
import { criarRegistroColunas, type DefColuna } from '@/lib/colunas';

export type ColunaVendas = 'produtos' | 'unidades' | 'valor' | 'liquido' | 'markup' | 'pagamento' | 'envio' | 'origem';

/** Ordem padrão = a tabela antes da F5, todas visíveis. */
export const REGISTRO_VENDAS = criarRegistroColunas<ColunaVendas, DefColuna<ColunaVendas>>([
  { id: 'produtos', rotulo: 'Produtos' },
  { id: 'unidades', rotulo: 'Un.' },
  { id: 'valor', rotulo: 'Valor' },
  { id: 'liquido', rotulo: 'Líquido' },
  { id: 'markup', rotulo: 'Markup' },
  { id: 'pagamento', rotulo: 'Pagamento' },
  { id: 'envio', rotulo: 'Envio' },
  { id: 'origem', rotulo: 'Origem' },
], []);
export const CHAVE_EXIBICAO_VENDAS = 'faturamento-vendas.exibicao';
