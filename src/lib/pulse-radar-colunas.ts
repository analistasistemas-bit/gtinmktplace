// ADR-0219 F7: colunas configuráveis do Pulse › Radar. Produto (início) e Ações (fim) são estruturais.
import { criarRegistroColunas, type DefColuna } from '@/lib/colunas';

export type ColunaRadar = 'meu' | 'menor' | 'tendencia' | 'posicao' | 'sobra' | 'ofertas' | 'disputa';

/** Ordem padrão = a tabela antes da F7, todas visíveis. */
export const REGISTRO_RADAR = criarRegistroColunas<ColunaRadar, DefColuna<ColunaRadar>>([
  { id: 'meu', rotulo: 'Seu preço' },
  { id: 'menor', rotulo: 'Menor relevante' },
  { id: 'tendencia', rotulo: '7 dias (observado)' },
  { id: 'posicao', rotulo: 'Sua posição' },
  { id: 'sobra', rotulo: 'Sobra hoje' },
  { id: 'ofertas', rotulo: 'Ofertas' },
  { id: 'disputa', rotulo: 'Disputa do catálogo' },
], []);
export const CHAVE_EXIBICAO_RADAR = 'pulse-radar.exibicao';
