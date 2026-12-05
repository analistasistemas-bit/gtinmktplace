// Pedido de preço por agente (ADR-0214, seção 2): núcleo puro. Todo IO chega pelas deps, já fechadas na organização
// e na conexão (edge `agentes`); a permissão é checada antes, em `mcp.ts`.
import type { OfertaVigente } from '../operacoes/reajuste/tipos.ts';
import { MSG_PEDIDO_ILEGIVEL } from '../operacoes/reajuste/executar.ts';
import { precoValido } from './margens.ts';

export const AVISO_CUPOM = 'O cupom do vendedor não entra nesta conta: uma venda com cupom rende menos e pode dar prejuízo.';
export const ONDE_APROVAR = 'Um administrador da loja aprova ou recusa em Publicados › Pedidos de agentes.';
const MLB_RE = /^MLB\d+$/;

export type FotoPedido = {
  preco_comprador: number; preco_base: number; status: string; lido_em: string;
  cores: {
    variacao_id: string; custo: number; origem: 'nacional' | 'importado'; aliquota_pct: number;
    comissao: number; frete: number; margem_pct: number;
    /** Líquido exato de `detalheEquilibrioDoMlb` (base da margem); fotos antigas não têm. */
    liquido?: number;
  }[];
};

type Margem = { foto: FotoPedido; margem_pct: number; roas_minimo: number | null };

export interface DepsPedido {
  /** Teto diário da loja (`reservarPedidoPreco`); 'falha' = Redis fora (fecha). */
  reservar(): Promise<'ok' | 'limite' | 'falha'>;
  doVendedor(mlb: string): Promise<boolean>;
  /** Motivo pt-BR de inelegibilidade (Reajustar + exclusões do pedido), ou null. */
  elegibilidade(mlb: string): Promise<string | null>;
  /** null = leitura inconclusiva. */
  ofertasAoVivo(mlb: string): Promise<OfertaVigente[] | null>;
  margemNoPreco(mlb: string, preco: number, opts: { fresca: boolean }): Promise<Margem | { motivo: string }>;
  /** `sem_permissao`: a RPC, depois da trava, viu a chave revogada, vencida ou sem `pedir_preco`/`margens`. */
  preparar(mlb: string, preco: number, foto: FotoPedido):
    Promise<{ pedido_id: string; estado: string; expira_em: string } | { estado: 'sem_permissao' }>;
}

type Ponto = { preco_brl: number; margem_pct: number | null; roas_minimo: number | null };
export type RespostaPedido =
  | { estado: 'alvo_nao_mlb' | 'preco_invalido' | 'limite_pedidos' | 'anuncio_indisponivel' | 'sem_alteracao' | 'sem_permissao' }
  | { estado: 'fora_do_escopo' | 'sem_numero'; motivo: string }
  | { estado: 'indisponivel'; motivo?: string }
  | { estado: 'em_promocao'; promocao_fim: string | null }
  | { estado: 'margem_nao_positiva'; margem_pct: number }
  | {
    estado: 'pendente'; pedido_id: string; mlb: string; antes: Ponto; depois: Ponto; expira_em: string;
    aviso_cupom: string; onde_aprovar: string;
  };

const centavos = (x: number) => Math.round(x * 100);
/** Só datas válidas; a mais tardia em ISO, ou null. */
const fimMaisTardio = (os: OfertaVigente[]) => {
  const t = os.map((o) => (o.fim ? Date.parse(o.fim) : NaN)).filter(Number.isFinite);
  return t.length ? new Date(Math.max(...t)).toISOString() : null;
};

/** Ordem da ADR §2; o primeiro portão que falha responde e nada é gravado. Formato inválido não consome o teto;
 *  qualquer recusa depois dele consome (o pedido não vira simulador sem cota). */
export async function prepararPedido(args: { mlb: unknown; preco_brl: unknown }, d: DepsPedido): Promise<RespostaPedido> {
  const { mlb } = args;
  if (typeof mlb !== 'string' || !MLB_RE.test(mlb)) return { estado: 'alvo_nao_mlb' };
  const preco = precoValido(args.preco_brl);
  if (preco == null) return { estado: 'preco_invalido' };
  const reserva = await d.reservar();
  if (reserva === 'limite') return { estado: 'limite_pedidos' };
  if (reserva !== 'ok') return { estado: 'indisponivel' };
  if (!(await d.doVendedor(mlb))) return { estado: 'anuncio_indisponivel' };
  const motivo = await d.elegibilidade(mlb);
  if (motivo != null) return { estado: 'fora_do_escopo', motivo };
  const ofertas = await d.ofertasAoVivo(mlb);
  if (ofertas == null) return { estado: 'indisponivel', motivo: 'Não foi possível conferir promoções.' };
  const vivas = ofertas.filter((o) => o.status === 'started' || o.status === 'pending');
  if (vivas.length) return { estado: 'em_promocao', promocao_fim: fimMaisTardio(vivas) };
  const depois = await d.margemNoPreco(mlb, preco, { fresca: true });
  if ('motivo' in depois) return { estado: 'sem_numero', motivo: depois.motivo };
  if (!(depois.margem_pct > 0)) return { estado: 'margem_nao_positiva', margem_pct: depois.margem_pct };
  const { foto } = depois;
  if (centavos(preco) === centavos(foto.preco_comprador) && centavos(preco) === centavos(foto.preco_base)) {
    return { estado: 'sem_alteracao' };
  }
  // ponytail: "antes" é só exibição, com tarifa do cache (fresca: false); a trava é a margem de "depois", fresca.
  // Mesma dep e mesmo caminho de leitura no ML; sem número no preço atual não barra o pedido.
  const atual = await d.margemNoPreco(mlb, foto.preco_comprador, { fresca: false });
  const p = await d.preparar(mlb, preco, foto);
  if (!('pedido_id' in p)) return { estado: 'sem_permissao' };
  return {
    estado: 'pendente', pedido_id: p.pedido_id, mlb,
    antes: {
      preco_brl: foto.preco_comprador,
      margem_pct: 'motivo' in atual ? null : atual.margem_pct,
      roas_minimo: 'motivo' in atual ? null : atual.roas_minimo,
    },
    depois: { preco_brl: preco, margem_pct: depois.margem_pct, roas_minimo: depois.roas_minimo },
    expira_em: p.expira_em, aviso_cupom: AVISO_CUPOM, onde_aprovar: ONDE_APROVAR,
  };
}

export type LinhaPedido = {
  id: string; ml_item_id: string; preco_pedido: number; estado: string; criado_em: string; expira_em: string;
  decidido_em: string | null; motivo: string | null;
};
export type PedidoParaAgente = {
  pedido_id: string; mlb: string; preco_pedido: number; estado: string; criado_em: string; expira_em: string;
  decidido_em: string | null; motivo: string | null;
};

const DO_ITEM: Record<string, string> = {
  aplicado: 'confirmado_no_ml', erro: 'erro_no_ml', mudou: 'desatualizado', bloqueado: 'nao_executado',
};
/** Texto fixo por estado: o único motivo para chave sem `margens` (ADR §2) e o padrão de terminal sem motivo gravado. */
const GENERICO: Record<string, string> = {
  confirmado_no_ml: 'O preço foi aplicado no Mercado Livre.',
  expirado: 'O pedido venceu sem decisão de um administrador.',
  desatualizado: 'O anúncio mudou desde o pedido (preço, promoção, custos ou margem zero ou negativa).',
  nao_executado: 'O anúncio deixou de poder ser alterado por este caminho.',
  erro_no_ml: 'O Mercado Livre recusou a alteração.',
  recusado: 'Um administrador recusou o pedido.',
  cancelado: 'O pedido foi cancelado.',
  substituido: 'Um pedido mais novo para o mesmo anúncio substituiu este.',
};
/** Item em `erro` com MSG_PEDIDO_ILEGIVEL: releituras esgotadas antes do PUT, nada escrito. Texto fixo, sem valor. */
const NADA_MUDOU = 'Não foi possível conferir o anúncio antes de alterar; nada foi mudado.';

/** Estado que o agente vê. Só campos listados (nunca `foto` nem `decidido_por`); sem `margens`, o motivo é sempre o
 *  texto fixo do estado (texto livre pode trazer valor por extenso). `aprovado` se desdobra pelo item do Reajustar
 *  (`operacao_id`), sem estado gravado. */
export function estadoParaAgente(
  linha: LinhaPedido, itemOperacao: { status: string; mensagem: string | null } | null, temMargens: boolean, agora: Date,
): PedidoParaAgente {
  let estado = linha.estado;
  let motivo = linha.motivo;
  let fixo: string | null = null;
  if (estado === 'pendente' && Date.parse(linha.expira_em) <= agora.getTime()) {
    estado = 'expirado';
    motivo = GENERICO.expirado;
  } else if (estado === 'aprovado' && itemOperacao?.status === 'erro' && itemOperacao.mensagem === MSG_PEDIDO_ILEGIVEL) {
    estado = 'nao_executado';
    fixo = NADA_MUDOU;
  } else if (estado === 'aprovado' && itemOperacao && DO_ITEM[itemOperacao.status]) {
    estado = DO_ITEM[itemOperacao.status];
    motivo = itemOperacao.mensagem;
  }
  motivo = fixo ?? (temMargens ? motivo ?? GENERICO[estado] ?? null : GENERICO[estado] ?? null);
  return {
    pedido_id: linha.id, mlb: linha.ml_item_id, preco_pedido: linha.preco_pedido, estado,
    criado_em: linha.criado_em, expira_em: linha.expira_em, decidido_em: linha.decidido_em, motivo,
  };
}

export type LinhaPedidoLida = LinhaPedido & { operacao_id: string | null };
export interface DepsConsulta {
  /** Já fechada na org e na conexão; com id, no máximo uma linha. */
  lerPedidos(id: string | null): Promise<LinhaPedidoLida[]>;
  itemDaOperacao(operacaoId: string, mlb: string): Promise<{ status: string; mensagem: string | null } | null>;
  agora: Date;
}

/** `publiai_pedido_preco`: id de outra conexão ou org some no filtro e responde igual a inexistente. */
export async function consultarPedidos(
  id: string | null, temMargens: boolean, d: DepsConsulta,
): Promise<{ estado: 'ok'; pedidos: PedidoParaAgente[] } | { estado: 'nao_encontrado' }> {
  const linhas = await d.lerPedidos(id);
  if (id != null && !linhas.length) return { estado: 'nao_encontrado' };
  const pedidos = await Promise.all(linhas.map(async (l) => {
    const item = l.estado === 'aprovado' && l.operacao_id ? await d.itemDaOperacao(l.operacao_id, l.ml_item_id) : null;
    // `erro` pode guardar a `message` crua do ML (executor do Reajustar): ao agente vai só o texto genérico.
    const cru = item?.status === 'erro' && item.mensagem !== MSG_PEDIDO_ILEGIVEL;
    return estadoParaAgente(l, cru ? { ...item, mensagem: null } : item, temMargens, d.agora);
  }));
  return { estado: 'ok', pedidos };
}
