// tipos.ts
import type { Comissao } from '../preco/sugerir.ts';
import type { DimensoesPacote } from '../ml/pacote.ts';
import type { PisoPlanilha } from '../preco/tipo-piso.ts';

export type Semaforo = 'verde' | 'amarelo' | 'vermelho' | 'indisponivel';
export type Origem = 'nacional' | 'importado' | null;
/** Kit (ADR-0151): unidades do anúncio ≠ cadastro, GTIN/SKU apontando cadastros diferentes, ou kit sem medidas. */
export type MotivoKit = 'kit_divergente' | 'kit_ambiguo' | 'kit_sem_dimensao';
export type MotivoSemLiquido = 'sem_cadastro' | 'sem_custo' | 'sem_origem' | 'sem_preco' | 'sem_categoria' | 'erro_tarifa' | 'sem_preco_minimo' | MotivoKit;

export interface Tarifa { comissao: Comissao; frete: number }
export interface Aliquotas { nacional: number; importado: number }

export interface PromocaoML {
  id: string; tipo: string; nome: string | null; status: string;
  inicio: string | null; fim: string | null; prazo_adesao: string | null;
  beneficios: Record<string, unknown> | null; bruto: unknown;
}
export interface ItemPromocaoML {
  ml_item_id: string; status: string;
  preco_original: number | null; preco_promo: number | null;
  preco_min: number | null; preco_max: number | null; preco_sugerido: number | null;
  ml_pct: number | null; vendedor_pct: number | null;
  estoque_min: number | null; estoque_max: number | null;
  /** Relâmpago: participa num horário e tem convite aberto para outro (emenda 2026-11-08 (2)); a linha segue
   *  participando e preco_min/max/sugerido/estoque_min passam a ser os do convite. */
  convite_aberto?: boolean;
  /** Só durante o sync: a entrada `candidate` do outro horário, antes de virar faixa (não é gravada). */
  convite?: ItemPromocaoML;
}
export interface VariacaoML {
  variation_id: number; cor: string | null; sku: string | null; gtin: string | null;
  /** UNITS_PER_PACK da variação, quando a categoria permite por variação; senão vale o do item. */
  unidades?: number | null;
  /** User Product (MLBU) da variação, quando o ML informa. */
  user_product_id?: string | null;
}
export interface ItemML {
  id: string; titulo: string | null; thumbnail: string | null; permalink: string | null;
  /** date_created do ML (ADR-0194 D-7). */
  criado_em: string | null;
  listing_type_id: string | null; categoria: string | null; sku: string | null; gtin: string | null;
  /** UNITS_PER_PACK do anúncio (kit); null = o ML não informa. */
  unidades: number | null;
  /** SALE_FORMAT=Kit: sinal de pack mesmo sem UNITS_PER_PACK (categoria que não o expõe, ADR-0151). */
  formato_kit: boolean;
  variacoes: VariacaoML[];
  /** catalog_listing do ML. */
  catalogo: boolean;
  /** User Product do anúncio (normal e catálogo do mesmo UP compartilham); null = Legacy ou não informado. */
  user_product_id?: string | null;
  /** item_relations sem variation_id: o par normal/catálogo do mesmo User Product (ADR-0174, emenda 2026-10-05). */
  relacionados: string[];
  /** item_relations COM variation_id (catálogo Legacy de uma variação): só para reconhecer o anúncio próprio. */
  relacoesVariacao?: { id: string; variation_id: number }[];
}
export interface CadastroVariacao {
  variacao_id: string; custo: number | null; piso: number | null; origem: Origem;
  cor: string | null; codigo: string | null; dim: DimensoesPacote | null;
  /** Unidades que custo/piso/dim representam: familias.kit_multiplicador do kit próprio, senão 1. */
  kit: number;
  /** Anúncio da família desta variação (familias.ml_item_id): o anúncio "próprio" (emenda ADR-0151, 2026-10-20). */
  ml_item_id: string | null;
  /** Kit vinculado: quantas unidades de conteúdo a base declara no ML (caixa de 12 lápis = 12); null/ausente = 1 ou não sabido. */
  conteudo_base?: number | null;
}
export interface ProjecaoCor {
  variation_id: number | null; cor: string | null; sku: string | null;
  custo: number | null; piso: number | null; origem: Origem;
  comissao_pct: number | null; comissao_fixa: number | null; frete: number | null; aliquota_pct: number | null;
  liquido: number | null; ate_quanto: number | null; ate_quanto_motivo: 'qualquer' | 'nenhum' | null;
  semaforo: Semaforo; motivo: MotivoSemLiquido | null;
  /** Significado do `piso` na hora do cálculo (ADR-0212); ausente = 'liquido'. */
  modo_piso?: PisoPlanilha;
}
export interface LinhaItem extends ItemPromocaoML {
  /** MLBU do anúncio e das variações dele (busca); vazio = o ML não informou. */
  user_product_ids: string[];
  titulo: string | null; thumbnail: string | null; permalink: string | null; listing_type_id: string | null;
  preco_avaliado: number | null; projecao: ProjecaoCor[]; pior_semaforo: Semaforo;
  /** Linha do catálogo exibida com a cara do normal do mesmo User Product (ADR-0174, emenda 2026-10-05). */
  anuncio_normal_id: string | null;
  anuncio_criado_em: string | null;
}
export interface Contagem {
  convidados: number; convidados_verde: number; participando: number; verde: number; amarelo: number;
  vermelho: number; indisponivel: number; participando_vermelho: number;
  /** Maior parte do desconto bancada pelo ML entre os anúncios (meli_percentage); `benefits` da promoção vem nulo (Task 0). */
  ml_pct_max: number | null;
  /** Semáforo só dos convidados (o card mostra o mesmo recorte da aba Convidados); participando = total − isto. */
  convidados_semaforo: Record<Semaforo, number>;
}
