import { supabase } from './supabase';
import type { Janela } from './metricas';
import { labelStatusEnvio } from './ml-status';
import { ehFaturavel, brutoDaVenda } from './resumo-vendas';
import { buscarTodasPaginas } from './paginacao-supabase';
import { round2 } from './formato';
import type { DetalheMLVenda } from './detalhe-ml-pedido';
import type { CanalAtivo } from './canal-ativo';
import { comCustoCongelado, type CustoCongeladoRow, type OrigemVenda, type Venda } from '../../supabase/functions/_shared/platform-admin/sales-types';
export { comCustoCongelado, type CustoCongeladoRow, type OrigemVenda, type Venda, type VendaItem } from '../../supabase/functions/_shared/platform-admin/sales-types';

/** Mesmo `select` da aba Vendas (`buscarVendas`) — reusado por `buscarVendasPorIds` (dossiê do SKU). */
export const SELECT_VENDAS = 'id, order_id, pack_id, status, status_detail, date_closed, date_created, comprador_nick, comprador_nome, comprador_id, uf, cidade, total_amount, paid_amount, sale_fee_total, frete_vendedor, frete_fatura, liquido, cupom_vendedor, estorno, money_release_date, sacado_em, sacado_por, atualizado_em, currency, shipping_id, shipping_status, shipping_substatus, shipping_logistic, tracking_number, is_publiai, tem_devolucao, kit_item_id, itens:ml_vendas_itens(id, ml_item_id, variation_id, titulo, codigo, cor, ean, quantity, unit_price, sale_fee, is_publiai, cupom_vendedor), custos:venda_item_custo(ml_item_id, variation_id, custo_unitario)';

/** Lê as vendas do período direto da tabela (RLS por user). Inclui os itens.
 *  Pagina (`.range`) para não truncar em ~1000 linhas (teto padrão do PostgREST).
 *  `atualizadoDesde`: marca d'água do poll incremental (ADR-0082) — quando presente, filtra
 *  `atualizado_em >= atualizadoDesde` em vez de trazer a janela inteira. `.gte` (não `.gt`):
 *  reprocessar a linha na própria marca d'água é idempotente (merge substitui por id). */
export async function buscarVendas(janela: Janela, origem: OrigemVenda = 'todos', canal: CanalAtivo = 'todos', atualizadoDesde?: string): Promise<Venda[]> {
  const vendas = await buscarTodasPaginas<Venda>((de, ate) => {
    let q = supabase
      .from('ml_vendas')
      .select(SELECT_VENDAS)
      .gte('date_closed', janela.desde)
      .lte('date_closed', janela.ate)
      .order('date_closed', { ascending: false }).order('id')
      .range(de, ate);
    if (origem === 'publiai') q = q.eq('is_publiai', true);
    if (origem === 'fora') q = q.eq('is_publiai', false);
    if (canal !== 'todos') q = q.eq('canal', canal);
    if (atualizadoDesde) q = q.gte('atualizado_em', atualizadoDesde);
    return q as unknown as PromiseLike<{ data: Venda[] | null; error: { message: string } | null }>;
  });
  return vendas.map(posProcessarVenda);
}

/** Fila de recebimento (ADR-0230): vendas não sacadas de qualquer data + irmãs do envio. Os ids vêm de um instante só;
 *  `orgId` é a org da tela: o banco recusa se a sessão já for de outra. */
export async function buscarVendasPendentes(orgId: string, canal: CanalAtivo = 'todos'): Promise<Venda[]> {
  const { data, error } = await supabase.rpc('ml_vendas_pendentes_ids', {
    p_org: orgId, ...(canal !== 'todos' && { p_canal: canal }),
  });
  if (error) throw new Error(error.message);
  const vendas = await buscarVendasPorIds(data);
  // Venda nunca é apagada: faltou alguma, a sessão trocou de org no meio da leitura. Saldo parcial, não.
  if (vendas.length !== data.length) throw new Error('A fila de saque veio incompleta.');
  return vendas;
}

// 'canal' ainda não está no select (coluna só existe em produção após a migration da Task 4);
// fallback para 'mercado_livre' preserva o comportamento atual até a Task 9 ligar o filtro real.
// `custos` sai do objeto: é insumo do embed, já consumido por `comCustoCongelado`. Sem isto ele
// viajaria para os consumidores como campo não declarado em `Venda`.
function posProcessarVenda(v: Venda): Venda {
  const { custos: _custos, ...resto } = v as Venda & { custos?: CustoCongeladoRow[] | null };
  return { ...resto, canal: v.canal ?? 'mercado_livre', itens: comCustoCongelado(v) };
}

const LOTE_IDS_DOSSIE = 80;
// ponytail: 4 lotes em voo (708 ids: ~3,1 s em série → ~1 s); subir só se o pool do PostgREST folgar.
const LOTES_EM_VOO = 4;

/** Vendas do dossiê do SKU por id (Fatia 2a) — mesmo `select`/pós-processamento de `buscarVendas`,
 *  sem filtro de janela (o dossiê já recebeu os ids prontos via `vendas_sku_dossie_ids`). Lotes de
 *  80 ids: `select` + 150 uuids por `.in` já perto de 8 KB de URL. Até {@link LOTES_EM_VOO} lotes
 *  em paralelo; qualquer lote com erro rejeita tudo (nunca dado parcial). */
export const buscarVendasPorIds = (ids: string[]): Promise<Venda[]> => buscarVendasPor('id', ids);

/** Como {@link buscarVendasPorIds}, por order_id do ML (aba Devoluções: a venda pode ser de qualquer data). */
export const buscarVendasPorPedidos = (orderIds: number[]): Promise<Venda[]> => buscarVendasPor('order_id', orderIds);

async function buscarVendasPor(coluna: 'id' | 'order_id', ids: string[] | number[]): Promise<Venda[]> {
  const lotes: (string[] | number[])[] = [];
  for (let inicio = 0; inicio < ids.length; inicio += LOTE_IDS_DOSSIE) lotes.push(ids.slice(inicio, inicio + LOTE_IDS_DOSSIE));
  const porLote: Venda[][] = [];
  let proximo = 0;
  const trabalhador = async () => {
    while (proximo < lotes.length) {
      const i = proximo++;
      const { data, error } = await supabase.from('ml_vendas').select(SELECT_VENDAS).in(coluna, lotes[i] as string[]);
      if (error) throw new Error(error.message);
      porLote[i] = (data ?? []) as unknown as Venda[];
    }
  };
  await Promise.all(Array.from({ length: Math.min(LOTES_EM_VOO, lotes.length) }, trabalhador));
  const vendas = porLote.flat();
  return vendas
    .map(posProcessarVenda)
    .sort((a, b) => (b.date_closed ?? '').localeCompare(a.date_closed ?? '') || a.id.localeCompare(b.id));
}

/** Trechos do payload cru `/orders` (pagamento, cupom, tipo de anúncio) das vendas de UM pedido.
 *  Fora do `SELECT_VENDAS` de propósito: o `raw` pesa e a lista carrega milhares de linhas; aqui
 *  só é lido quando o detalhe abre. RLS por org, igual `buscarVendas`. */
export async function buscarDetalheMLDasVendas(vendaIds: string[]): Promise<DetalheMLVenda[]> {
  if (vendaIds.length === 0) return [];
  const { data, error } = await supabase
    .from('ml_vendas')
    .select('id, pagamentos:raw->payments, cupom:raw->coupon, itens_ml:raw->order_items')
    .in('id', vendaIds);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as DetalheMLVenda[];
}

/** Folga da marca d'água. `atualizado_em = now()` no Postgres é o timestamp do INÍCIO da
 *  transação: uma escrita que começou antes mas commitou depois tem timestamp MENOR que outra
 *  já visível. Sem folga, o delta pularia essa linha para sempre (ela some do Faturamento até
 *  a troca de período) — inaceitável em dado financeiro. Reler os últimos 60s custa algumas
 *  linhas por tick e fecha a janela: o backfill grava centenas de vendas em transações
 *  concorrentes dentro do mesmo segundo. */
const FOLGA_MARCA_MS = 60_000;

/** Marca d'água do poll incremental: maior `atualizado_em` do conjunto, recuado em
 *  {@link FOLGA_MARCA_MS}. Aritmética sobre o timestamp DO SERVIDOR — não lê o relógio local,
 *  então clock skew do cliente não interfere. */
export function marcaDagua(vendas: Venda[]): string | null {
  let max: string | null = null;
  for (const v of vendas) if (max === null || v.atualizado_em > max) max = v.atualizado_em;
  if (max === null) return null;
  const ms = Date.parse(max);
  return Number.isNaN(ms) ? max : new Date(ms - FOLGA_MARCA_MS).toISOString();
}

/** Mescla o delta no conjunto atual: substitui por id, insere novas, reordena por date_closed desc.
 *  Delta vazio devolve a MESMA referência (evita re-render). Vendas nunca são deletadas do DB,
 *  então merge-only é seguro. */
export function mesclarVendas(atuais: Venda[], delta: Venda[]): Venda[] {
  if (delta.length === 0) return atuais;
  const porId = new Map(atuais.map((v) => [v.id, v]));
  for (const v of delta) porId.set(v.id, v);
  return [...porId.values()].sort((a, b) => (b.date_closed ?? '').localeCompare(a.date_closed ?? ''));
}

/**
 * Dispara o backfill (botão "Sincronizar") para o próprio usuário.
 *
 * `dias` default 7 (era 30 até 2026-08-03), igual ao schedule horário do QStash. Medido em
 * 2026-07-27 na conta Avil (~600 pedidos/30d): ≈47s fixos + ~2,7s por dia de janela, contra o
 * limite de ~150s da edge function. Com 90 seriam ~294s — nunca coube; 30 fechava em ~129s.
 *
 * Os 129s deixaram de caber: o custo FIXO cresce sozinho, porque não depende de `dias` —
 * `buscarPerguntasSeller` e `buscarClaimsSeller` releem o histórico INTEIRO do vendedor a cada
 * execução (sem filtro de data, teto de 2000 cada), e cada claim custa mais 1 GET de return. Um
 * claim fechado há meses continua sendo relido para sempre. (O passo de mensagens NÃO é o
 * ofensor: `listarPacksDeVendas` tem `limite = 200` — é caro, mas constante.) No schedule (`dias:7`, todas
 * as orgs): mediana 70s em 27/07 → 81s em 03/08, ~+1,6s/dia, com 5 falhas esporádicas no período
 * — 4 timeouts (546/504) e um 520, todas salvas pelo retry do QStash. Reduzir a janela só compra
 * tempo — o teto volta.
 * Correção de raiz: guarda de orçamento + retomabilidade no backfill, como em
 * `reconciliar-faturamento` (ver `backfill-faturamento/index.ts:8-12`).
 */
export const DIAS_POR_FATIA = 7;

/**
 * Quebra a janela em fatias de no máximo `dias`, da mais ANTIGA para a mais recente.
 *
 * Uma chamada só com a janela inteira não serve: a edge function morre em ~150s e o custo cresce
 * ~2,7s por dia de janela sobre um fixo que já passa de 100s. 7 dias é o único tamanho rodando em
 * produção de hora em hora (schedule do QStash), então é o único com margem medida — não aumente
 * sem medir de novo, o fixo sobe sozinho (70s em 27/07 → 81s em 03/08).
 *
 * Limites: `desde` inclusive, `ate` exclusive em cada corte interno, e a última fatia termina
 * exatamente no `ate` pedido (nunca depois — o backfill traria pedidos fora do que o usuário viu).
 */
export function fatiarJanela({ desde, ate }: Janela, dias = DIAS_POR_FATIA): Janela[] {
  const fim = Date.parse(ate);
  const passo = dias * 24 * 60 * 60 * 1000;
  const fatias: Janela[] = [];
  for (let ini = Date.parse(desde); ini < fim; ini += passo) {
    fatias.push({ desde: new Date(ini).toISOString(), ate: new Date(Math.min(ini + passo, fim)).toISOString() });
  }
  // Janela degenerada (desde >= ate, ex.: "Hoje" no primeiro segundo do dia): uma fatia, senão o
  // botão viraria no-op silencioso.
  return fatias.length > 0 ? fatias : [{ desde, ate }];
}

export interface ResultadoSincronia {
  sincronizados: number;
  /** Fatias que a edge function recusou (timeout, 5xx). O resto da janela já foi gravado. */
  falhas: number;
  total: number;
  /**
   * Falhas que a função relatou DENTRO de uma resposta 200: conexões cujas vendas não puderam ser
   * lidas (token morto, 429 do ML) e pedidos que o upsert recusou. Sem isso, um 429 no meio da
   * janela aparecia como "Sincronizado: 0 pedido(s)" — igualzinho a um período sem vendas.
   */
  incompletas: number;
  /**
   * A leitura do Mercado Pago falhou em alguma fatia: as vendas entraram, mas a DATA DE LIBERAÇÃO
   * (e o estorno) ficou pendente. O valor líquido NÃO depende do MP — sai de `calcularLiquido` com
   * dados do ML (ADR-0042) e entra normalmente.
   * Separado de `incompletas` porque a situação é outra: ali a venda não entrou e falta
   * ressincronizar; aqui entrou e a reconciliação horária termina o serviço sozinha (mapa de 120
   * dias do MP). É informativo, para o operador não estranhar uma data vazia.
   */
  semDadosMP: number;
}

/**
 * Dispara o backfill (botão "Sincronizar") para o próprio usuário, na janela que a tela exibe.
 *
 * Processa da fatia mais RECENTE para a mais antiga: se o usuário fechar a aba no meio de uma
 * janela longa (90 dias ≈ 13 chamadas), o que já foi sincronizado é a parte que ele queria ver.
 *
 * Uma fatia que falha NÃO aborta as outras: cada chamada do backfill é independente e idempotente
 * (`upsertVenda` faz upsert por `user_id,order_id`; saque e devolução não são sobrescritos), então
 * o certo é seguir e contar a falha — reclicar refaz tudo. Abortar no meio deixaria metade da
 * janela sincronizada sem o usuário saber qual metade.
 */
export async function sincronizarFaturamento(
  janela: Janela,
  aoProgredir?: (concluidas: number, total: number) => void,
): Promise<ResultadoSincronia> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sem sessão');
  const fatias = fatiarJanela(janela).reverse();
  let sincronizados = 0;
  let falhas = 0;
  let incompletas = 0;
  let semDadosMP = 0;
  for (const [i, fatia] of fatias.entries()) {
    aoProgredir?.(i, fatias.length);
    try {
      const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/backfill-faturamento`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        // Só a PRIMEIRA fatia paga os passos acessórios (perguntas, reclamações, mensagens).
        // Eles releem o histórico inteiro do vendedor, sem filtro de data, então repetir por fatia
        // dá o mesmo estado final e queima ~80s do orçamento de cada chamada — era o que fazia a
        // fatia estourar em conta grande. Como processamos do mais recente para o trás, quem paga
        // é a fatia que o operador mais quer ver atualizada.
        body: JSON.stringify(i === 0 ? fatia : { ...fatia, soVendas: true }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || json == null) throw new Error(json?.erro ?? `Falha (${resp.status})`);
      const r = json as {
        sincronizados?: number; conexoesComFalha?: number; pedidosComFalha?: number; conexoesSemMP?: number;
      };
      sincronizados += r.sincronizados ?? 0;
      incompletas += (r.conexoesComFalha ?? 0) + (r.pedidosComFalha ?? 0);
      semDadosMP += r.conexoesSemMP ?? 0;
    } catch (e) {
      // Janela de uma fatia só: não há nada parcial a preservar, então o erro sobe para o toast
      // em vez de virar um "0 pedidos" que parece sucesso.
      if (fatias.length === 1) throw e;
      falhas += 1;
    }
  }
  aoProgredir?.(fatias.length, fatias.length);
  return { sincronizados, falhas, total: fatias.length, incompletas, semDadosMP };
}

export async function registrarSaque(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const { data, error } = await supabase.rpc('registrar_saque_ml_vendas', { p_ids: ids });
  if (error) throw new Error(error.message);
  return data ?? 0;
}

export async function desfazerSaque(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const { data, error } = await supabase.rpc('desfazer_saque_ml_vendas', { p_ids: ids });
  if (error) throw new Error(error.message);
  return data ?? 0;
}

/** KPIs agregados das vendas exibidas. */
export interface KpisVendas {
  faturamento: number; pedidos: number; unidades: number; liquido: number; ticket: number;
  /** Quantidade de pedidos por status de envio (Pronto p/ envio, Enviado, Entregue, …). */
  porStatusEnvio: Record<string, number>;
}

export function calcularKpis(vendas: Venda[]): KpisVendas {
  // KPIs monetários refletem o "Vendas brutas" do ML: contam vendas faturáveis — pagas E
  // reembolsadas (paid/partially_refunded/refunded), pelo valor bruto, igual à tela de Métricas
  // do ML (ADR-0038). Cancelados aparecem na lista com o status, mas não inflam o faturamento.
  // A quebra por status de envio conta TODOS os pedidos exibidos (operacional, indep. de pgto).
  let faturamento = 0, liquido = 0, unidades = 0, pedidos = 0;
  const porStatusEnvio: Record<string, number> = {};
  for (const v of vendas) {
    const st = labelStatusEnvio(v.shipping_status, v.shipping_substatus).label;
    porStatusEnvio[st] = (porStatusEnvio[st] ?? 0) + 1;
    if (!ehFaturavel(v.status)) continue;
    faturamento += brutoDaVenda(v);
    liquido += v.liquido ?? 0;
    for (const i of v.itens) unidades += i.quantity;
    pedidos += 1;
  }
  return {
    porStatusEnvio,
    faturamento: round2(faturamento),
    liquido: round2(liquido),
    unidades,
    pedidos,
    ticket: pedidos > 0 ? round2(faturamento / pedidos) : 0,
  };
}
