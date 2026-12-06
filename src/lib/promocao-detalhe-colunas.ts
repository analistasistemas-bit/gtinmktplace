// ADR-0219 F4: colunas configuráveis da tabela do detalhe da campanha. Seleção, Semáforo, Anúncio e o link do ML
// são estruturais (fora daqui). Só a tabela (md+); o cartão mobile não muda.
import { criarRegistroColunas, type DefColuna } from '@/lib/colunas';

export type ColunaPromo = 'preco' | 'banca' | 'liquido' | 'markup' | 'ate';

/** Ordem padrão = a tabela antes da F4, todas visíveis. */
export const REGISTRO_PROMO = criarRegistroColunas<ColunaPromo, DefColuna<ColunaPromo>>([
  { id: 'preco', rotulo: 'Preço na promoção' },
  { id: 'banca', rotulo: 'ML banca' },
  { id: 'liquido', rotulo: 'Líquido' },
  { id: 'markup', rotulo: 'Markup' },
  { id: 'ate', rotulo: 'Até quanto descer' },
], []);
export const CHAVE_EXIBICAO_PROMO = 'promocao-detalhe.exibicao';
