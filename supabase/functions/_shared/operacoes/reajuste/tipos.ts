// I5 — reajuste de preço em massa: tipos do núcleo puro (spec 2026-10-04, C1/C3/C4/C5).
import type { FaixaAtacado } from '../../canais/contrato.ts';
import type { PisoPlanilha } from '../../preco/tipo-piso.ts';

export type TipoAjuste = 'pct' | 'reais' | 'definir';
/** Em `definir`, `valor` é o preço final e `sentido` é ignorado (ADR-0196). */
export interface Ajuste { tipo: TipoAjuste; sentido: '+' | '-'; valor: number }
export type Semaforo = 'verde' | 'amarelo' | 'vermelho' | 'indisponivel';
export interface CorAvaliada {
  variation_id: string | null; sku: string | null; custo: number | null; piso: number | null;
  origem: 'nacional' | 'importado' | null; aliquota_pct: number | null; comissao_pct: number | null; comissao_fixa: number | null;
  frete: number | null; liquido: number | null; semaforo: Semaforo; motivo: string | null;
  /** Modo da régua da avaliação; avaliações gravadas antes do campo contam como 'liquido'. */
  modo_piso: PisoPlanilha;
}
export interface Avaliacao {
  cores: CorAvaliada[]; pior: Semaforo; tem_vermelho: boolean; tem_sem_dado: boolean;
  /** Modalidade do anúncio no ML (só na avaliação de um preço, não no agregado). Informativo: fora de `mudouAvaliacao`. */
  listing_type_id?: string | null;
}
/** Avaliação de um preço que será escrito. `chave`: 'base', `min_unidades` da faixa ou `chave` da oferta. */
export interface PrecoAvaliado { tipo: 'base' | 'faixa' | 'oferta'; chave: string; preco: number; avaliacao: Avaliacao }
export interface EstadoVariacao { preco_publicacao: number | null; preco_editado_pelo_operador: boolean }
/** Tipo ÚNICO usado no preview, executor e RPC. */
export interface EntradaRestauracao { variacao_id: string; esperado: EstadoVariacao; novo: EstadoVariacao }
export type Etapa = 'escrita_pedida' | 'ml_confirmado' | null;
/** `preco` null = oferta sem preço comprovado: bloqueia a escrita. A Relâmpago pode ter várias na mesma campanha (ADR-0196). */
export interface OfertaVigente {
  chave: string; promocao_id: string; tipo: string; status: 'started' | 'pending'; preco: number | null;
  offer_id: string | null; inicio: string | null; fim: string | null;
}
export interface FaixaPreco { min_unidades: number; preco: number }
/** Item com passo em estado de volta nunca retoma a ida. */
export type EstadoPasso = 'pendente' | 'escrita_pedida' | 'confirmado' | 'volta_pendente' | 'volta_pedida' | 'compensado';
/** `tentativas`: escritas pedidas, contadas por `reajuste_passo_marcar`. `config`: configuração efetiva do atacado no preview.
 *  `familia_id`: o passo vem de edição do % dessa família. `config` no base: Reverter de origem com edição, sem passo de faixas.
 *  `recusas_volta`: escritas de volta recusadas de forma definitiva. */
export type Passo = (
  | { tipo: 'saida'; oferta: OfertaVigente; estado: EstadoPasso }
  | { tipo: 'oferta'; oferta: OfertaVigente; anterior: number; alvo: number; estado: EstadoPasso }
  | { tipo: 'faixas'; anterior: FaixaPreco[]; alvo: FaixaPreco[]; config: FaixaAtacado[] | null; familia_id?: string; estado: EstadoPasso }
  | { tipo: 'base'; anterior: number; alvo: number; config?: FaixaAtacado[] | null; estado: EstadoPasso }
) & { tentativas?: number; recusas_volta?: number };
export interface VivoItem {
  preco: number | null; variacoes: { id: string; preco: number }[] | null; status: string;
  sub_status: string[]; catalog_listing: boolean;
  /** `item_relations` do ML (par de catálogo). `variation_id` null = relação do item inteiro. */
  relacoes: { id: string; variation_id: string | null }[];
  /** ADR-0223: só presente (true) em item Mercado Envios Full. */
  full?: true;
}
