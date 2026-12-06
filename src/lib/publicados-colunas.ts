// ADR-0218 F2: registro único das colunas configuráveis da tela Publicados.
// Seleção, Título e Ações são estruturais e ficam fora daqui (sempre visíveis, sempre no lugar).
import type { ColunaOrdenavel } from '@/lib/publicados';
import { criarRegistroColunas, type Exibicao as ExibicaoGenerica } from '@/lib/colunas';

export type ColunaId =
  | 'precoPublicacao' | 'estoque' | 'precoAtual' | 'unidadesVendidas' | 'valorVendido'
  | 'status' | 'fiscal' | 'publicadoEm'
  | 'codigo' | 'fornecedor' | 'tipo' | 'tipoAnuncio' | 'variacoes';

export interface DefColuna {
  id: ColunaId;
  rotulo: string;
  ordenavel?: ColunaOrdenavel;
}

/** Ordem padrão = a tela antes do ADR-0218; as opcionais novas vêm no fim, ocultas. */
export const COLUNAS: readonly DefColuna[] = [
  { id: 'precoPublicacao', rotulo: 'Preço publicado', ordenavel: 'precoPublicacao' },
  { id: 'estoque', rotulo: 'Estoque atual', ordenavel: 'estoque' },
  { id: 'precoAtual', rotulo: 'Preço atual', ordenavel: 'precoAtual' },
  { id: 'unidadesVendidas', rotulo: 'Unid. vendidas', ordenavel: 'unidadesVendidas' },
  { id: 'valorVendido', rotulo: 'Valor vendido', ordenavel: 'valorVendido' },
  { id: 'status', rotulo: 'Status', ordenavel: 'status' },
  { id: 'fiscal', rotulo: 'Fiscal' },
  { id: 'publicadoEm', rotulo: 'Publicado em', ordenavel: 'publicadoEm' },
  { id: 'codigo', rotulo: 'Código' },
  { id: 'fornecedor', rotulo: 'Fornecedor', ordenavel: 'fornecedor' },
  { id: 'tipo', rotulo: 'Tipo', ordenavel: 'tipo' },
  { id: 'tipoAnuncio', rotulo: 'Tipo de anúncio' },
  { id: 'variacoes', rotulo: 'Variações' },
];

/** Registro genérico (ADR-0219) com as colunas do Publicados; os exports abaixo mantêm a API da tela. */
export const REGISTRO_PUBLICADOS = criarRegistroColunas<ColunaId, DefColuna>(
  COLUNAS, ['codigo', 'fornecedor', 'tipo', 'tipoAnuncio', 'variacoes'],
);

export type Exibicao = ExibicaoGenerica<ColunaId>;
export const defColuna = REGISTRO_PUBLICADOS.def;
export const EXIBICAO_PADRAO: Exibicao = REGISTRO_PUBLICADOS.padrao;
export const normalizarExibicao = REGISTRO_PUBLICADOS.normalizar;
export const colunasVisiveis = REGISTRO_PUBLICADOS.visiveis;
export const ehExibicaoPadrao = REGISTRO_PUBLICADOS.ehPadrao;
