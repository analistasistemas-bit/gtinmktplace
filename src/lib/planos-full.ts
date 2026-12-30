// ADR-0235 — plano de envio ao Full: leitura, situação de cada etapa e linhas do relatório. Puro.
import type { Database } from '@/lib/database.types';

export type ItemPlano = Pick<Database['public']['Tables']['envios_full_itens']['Row'],
  'codigo' | 'codigo_pai' | 'produto' | 'cor' | 'tamanho' | 'item_externo_id' | 'quantidade' | 'separado_em' | 'conferido_em'>;
export type PlanoFull = Pick<Database['public']['Tables']['envios_full']['Row'], 'id' | 'numero' | 'versao' | 'remessa_ml' | 'criado_em' | 'reservado_em'>
  & { status: 'rascunho' | 'reservado' | 'despachado'; itens: ItemPlano[] };

export type EtapaPlano = 'rascunho' | 'separar' | 'criar' | 'conferir' | 'conferido' | 'despachado';
export const ROTULO_ETAPA: Record<EtapaPlano, string> = {
  rascunho: 'Rascunho', separar: 'Separando', criar: 'Separado', conferir: 'Conferindo', conferido: 'Conferido', despachado: 'A caminho do Full',
};
export const AGORA: Record<EtapaPlano, string> = {
  rascunho: 'Confira as quantidades e clique em Reservar. Só depois separe as peças.',
  separar: 'Separe e conte as peças. Marque "Separei" em cada linha que bateu.',
  criar: 'Crie o envio no painel do Mercado Livre e digite aqui o número dele.',
  conferir: 'Compare cada linha com o envio no painel do Mercado Livre e marque "Confere".',
  conferido: 'Tudo conferido. Clique em Despachar antes de entregar ao caminhão.',
  despachado: 'O envio está a caminho. Não conte nem ajuste estas peças no Estoque até o Full receber.',
};

export const numeroAnuncio = (item: Pick<ItemPlano, 'item_externo_id'>) => item.item_externo_id.replace(/^MLB/, '');
export const variacaoDe = (i: Pick<ItemPlano, 'cor' | 'tamanho'>) => [i.cor, i.tamanho].filter(Boolean).join(' · ') || 'Único';
export const totalPlano = (p: PlanoFull) => p.itens.reduce((a, i) => a + i.quantidade, 0);

export function etapaDe(p: PlanoFull): EtapaPlano {
  if (p.status !== 'reservado') return p.status;
  if (p.itens.some((i) => !i.separado_em)) return 'separar';
  if (!p.remessa_ml) return 'criar';
  return p.itens.some((i) => !i.conferido_em) ? 'conferir' : 'conferido';
}

/** Itens que pedem mais do que há em casa agora (venda, contagem). SKU que sumiu do cadastro conta como zero. */
export const itensEmFalta = (p: PlanoFull, estoque: ReadonlyMap<string, number>) => p.itens.filter((i) => i.quantidade > (estoque.get(i.codigo) ?? 0));

/** Itens cujo anúncio mudou de número (ou sumiu) desde que entraram no plano: a conferência apontaria para o anúncio errado. */
export const itensComNumeroVelho = (p: PlanoFull, anuncio: ReadonlyMap<string, string | null>) => p.itens.filter((i) => anuncio.get(i.codigo) !== i.item_externo_id);

export function ordenarItens(itens: ItemPlano[]): ItemPlano[] {
  const c = (a: string | null, b: string | null) => (a ?? '').localeCompare(b ?? '', 'pt-BR', { numeric: true });
  return [...itens].sort((a, b) => c(a.produto, b.produto) || c(a.codigo_pai, b.codigo_pai) || c(a.cor, b.cor) || c(a.tamanho, b.tamanho) || c(a.codigo, b.codigo));
}

export const CABECALHO_RELATORIO = ['Plano', 'Nº do envio no ML', 'Produto', 'SKU', 'Cor', 'Tamanho', 'Nº do anúncio', 'Quantidade', 'Separado', 'Conferido no ML'];
/** Identificadores como texto: zeros à esquerda e números longos não podem mudar no Excel. */
export function linhasRelatorio(p: PlanoFull): (string | number)[][] {
  return [
    CABECALHO_RELATORIO,
    ...ordenarItens(p.itens).map((i) => [String(p.numero), p.remessa_ml ?? '', i.produto, i.codigo, i.cor ?? '', i.tamanho ?? '', numeroAnuncio(i), i.quantidade,
      i.separado_em ? 'Sim' : '', i.conferido_em ? 'Sim' : '']),
    ['', '', 'Total de peças', '', '', '', '', totalPlano(p), '', ''],
  ];
}
