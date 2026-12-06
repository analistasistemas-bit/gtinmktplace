// ADR-0218 F2: registro único das colunas configuráveis da tela Publicados.
// Seleção, Título e Ações são estruturais e ficam fora daqui (sempre visíveis, sempre no lugar).
import type { ColunaOrdenavel } from '@/lib/publicados';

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

const IDS = COLUNAS.map((c) => c.id);
export const defColuna = (id: ColunaId): DefColuna => COLUNAS.find((c) => c.id === id)!;

export interface Exibicao {
  ordem: ColunaId[];
  ocultas: ColunaId[];
}

export const EXIBICAO_PADRAO: Exibicao = {
  ordem: [...IDS],
  ocultas: ['codigo', 'fornecedor', 'tipo', 'tipoAnuncio', 'variacoes'],
};

/** Leitura tolerante (sessão, view salva): id desconhecido sai; coluna que faltar entra oculta no fim. */
export function normalizarExibicao(raw: unknown): Exibicao {
  const r = (raw ?? {}) as Partial<Record<keyof Exibicao, unknown>>;
  const lista = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is ColunaId => IDS.includes(x)) : null);
  const ordem = lista(r.ordem);
  const ocultas = lista(r.ocultas);
  if (!ordem || !ocultas) return { ordem: [...EXIBICAO_PADRAO.ordem], ocultas: [...EXIBICAO_PADRAO.ocultas] };
  const unicas = [...new Set(ordem)];
  const faltando = IDS.filter((id) => !unicas.includes(id));
  return { ordem: [...unicas, ...faltando], ocultas: [...new Set([...ocultas, ...faltando])] };
}

/** Colunas a desenhar, na ordem do usuário, só as visíveis e disponíveis (ex.: Fiscal sem o módulo some). */
export function colunasVisiveis(e: Exibicao, disponivel: (id: ColunaId) => boolean): ColunaId[] {
  return e.ordem.filter((id) => !e.ocultas.includes(id) && disponivel(id));
}

export function ehExibicaoPadrao(e: Exibicao): boolean {
  const n = normalizarExibicao(e);
  return n.ordem.join() === EXIBICAO_PADRAO.ordem.join()
    && [...n.ocultas].sort().join() === [...EXIBICAO_PADRAO.ocultas].sort().join();
}
