// ADR-0173: um lote do reconciliar agendado por org, retomável pelo cursor:
// pendencias (e, com a fila comum vazia, a drenagem de cancelamentos do ADR-0211) → perguntas → claims → enriquecer (linhas antigas) → retornos (chegada do retorno e nota original, ADR-0181) → mensagens (não lidas) → posvenda (ações pendentes) → vendas (72h) → liberacoes (120 d do MP, em lotes) → fim.
// Puro — só `import type` e módulos puros —, testável por vitest. Fiação real em index.ts.
import type { ConexaoCanal } from '../_shared/canais/conexao.ts';
import type { PedidoML } from '../_shared/faturamento/venda.ts';
import type { ClaimML } from '../_shared/faturamento/devolucao.ts';
import { LOTE_PENDENCIAS } from '../_shared/faturamento/pendencias.ts';
import { chunk } from '../_shared/faturamento/utils.ts';
import { gravarCursor, lerCursor, type Acumulado, type Passo, type ResultadoPasso } from '../_shared/rodada/rodada.ts';

export interface ParamsReconciliar extends Record<string, unknown> { desde: string; ate: string; hojeBRT: string }
export const LOTE_CLAIMS = 10;     // cada claim custa ~8 requisições (return + devolução + pedido + venda inteira)
export const LOTE_ENRIQUECER = 20; // 4 GETs por claim (claim, return, detail/reputação/revisões em paralelo)
export const LOTE_RETORNOS = 5;    // até 3 GETs por claim (return, envio de retorno, nota); post-purchase dá 429 em ~1/3
export const LOTE_MENSAGENS = 10; // cada pack custa 1 GET de mensagens (timeout 15 s)
export const LOTE_PEDIDOS = 25;
export const DIAS_LIBERACOES = 120;
const PARALELAS = 5;               // mesmo grau do laço legado

export interface DepsReconciliar {
  conexao(): Promise<{ cx: ConexaoCanal; userId: string | null } | null>;
  /** Token + registrarSyncOk; auth permanente → registrarFalhaAuth + notificação 'integracao' se
   *  !jaAlertado e lança SemAcessoRodada. Chamado em TODA etapa. */
  token(cx: ConexaoCanal): Promise<string>;
  perguntas(token: string, userId: string, orgId: string): Promise<number>;
  /** buscarClaimsSeller + claimsDeVenda + carregarDevolucoesLocais + claimPrecisaProcessar: os OBJETOS pendentes. */
  claimsPendentes(token: string, userId: string, contaExternaId: string | null): Promise<ClaimML[]>;
  /** Nunca lança por claim. */
  processarClaims(token: string, cx: ConexaoCanal, userId: string, orgId: string, claims: ClaimML[]): Promise<number>;
  /** Enriquece até `limite` linhas de ml_devolucoes sem `enriquecido_em` com claim_id > depoisDe.
   *  `ultimo` = último claim_id do lote (cursor; null = acabou). Nunca lança por claim. */
  enriquecer(token: string, cx: ConexaoCanal, userId: string, orgId: string, depoisDe: number, limite: number): Promise<{ n: number; ultimo: number | null }>;
  /** ADR-0181 (adendo): até `limite` devoluções sem chegada do retorno ou sem nota original checada, claim_id >
   *  depoisDe. `ultimo` = último claim_id do lote (cursor; null = acabou). Nunca lança por claim. */
  retornos(token: string, cx: ConexaoCanal, orgId: string, depoisDe: number, limite: number): Promise<{ n: number; ultimo: number | null }>;
  /** GET /messages/unread: packs com mensagem não lida — rede de segurança do webhook `messages`. */
  packsNaoLidos(token: string): Promise<string[]>;
  /** Sync de cada pack (mensagens + upsert). Nunca lança por pack. */
  processarPacksMensagens(token: string, cx: ConexaoCanal, userId: string, orgId: string, packs: string[]): Promise<number>;
  /** Uma página da recuperação durável das ações de pós-venda (`recuperarPendentes`, ADR-0192), id > depoisDe:
   *  nunca reenvia POST. Nunca lança (não pode segurar vendas/liberações). `ultimo` null = acabou. */
  posvendaPendentes(token: string, cx: ConexaoCanal, userId: string, orgId: string, depoisDe: string): Promise<{ n: number; ultimo: string | null }>;
  pedidosDaJanela(token: string, janela: { desde: string; ate: string }): Promise<PedidoML[]>;
  pedidoPorId(token: string, id: string): Promise<PedidoML>;
  pendencias(depoisDe: string, limite: number): Promise<string[]>;
  /** `inicio` = ISO capturado ANTES de processar o lote (a tentativa). Devolve descartados. */
  registrarPendencias(ok: string[], inicio: string, falhas: string[], erro: string | null): Promise<number>;
  pendentesAtivos(): Promise<number>;
  agora(): string;
  /** Upsert + tratarPedidoCancelado, MP por pedido; desfecho de cada um por `desfechoPedido`. Nunca lança por pedido. */
  processarPedidos(token: string, cx: ConexaoCanal, userId: string, orgId: string, pedidos: PedidoML[]): Promise<ResultadoPedidos>;
  /** Um lote de pagamentos do MP criados em `[desde, ate]` + reconciliarLiberacoes (ADR-0230). `proximoAte` null =
   *  acabou; `falhou` = MP não lido (a rodada termina `parcial` e a próxima hora recomeça). */
  liberacoes(token: string, cx: ConexaoCanal, orgId: string, hojeBRT: string, desde: string, ate: string):
    Promise<{ n: number; proximoAte: string | null; falhou: boolean }>;
  /** ADR-0211: `DRENAR_CANCELAMENTOS` liga a drenagem nesta org. Desligada, o passo é idêntico ao de antes. */
  drenagemLigada(): boolean;
  /** ADR-0211: um lote da fila de cancelamento, fixado por `lote` (`params.ate`). `inicioMs` = início desta execução:
   *  os prazos da drenagem contam dele. Devolve zeros quando desligada. */
  drenarCancelamentos(token: string, cx: ConexaoCanal, userId: string, lote: string, inicioMs: number): Promise<{ concluidos: number; pendentes: number }>;
}

export interface ResultadoPedidos { ok: string[]; falhas: string[]; mpFalhou: string[] }
export const resultadoVazio = (): ResultadoPedidos => ({ ok: [], falhas: [], mpFalhou: [] });

/** Classifica UM pedido. `trabalho` devolve se o MP foi lido (false = `carregarLiquidoMPDoPedido`
 *  null). Lança → `falhas` (soma tentativa). MP não lido → NEM `ok` NEM `falhas`: `ok` apagaria a
 *  pendência (única re-tentativa do estorno de pedido fora da janela) e `falhas` descartaria a
 *  venda após 5 leituras ruins do MP; a pendência fica como está. Devolve o erro, se houve, p/ log. */
export async function desfechoPedido(r: ResultadoPedidos, id: string, trabalho: () => Promise<boolean>): Promise<unknown> {
  try {
    (await trabalho() ? r.ok : r.mpFalhou).push(id);
    return null;
  } catch (e) {
    r.falhas.push(id);
    return e;
  }
}

const somar = (a: Acumulado, k: string, n: number): Acumulado => ({ ...a, [k]: (a[k] ?? 0) + n });

function posNumerica(etapa: string, pos: string): number {
  const n = Number(pos); // '' → 0
  // NaN pularia a etapa inteira em silêncio (nenhum id > NaN).
  if (Number.isNaN(n)) throw new Error(`reconciliar: cursor de ${etapa} inválido: ${etapa}|${pos}`);
  return n;
}

export function passoReconciliar(deps: DepsReconciliar, orgId: string): Passo<ParamsReconciliar> {
  /** Grava o resultado da tentativa: `ok` apaga pendência registrada ANTES de `inicio`; `falhas` entram/incrementam. */
  async function registrar(acc: Acumulado, r: ResultadoPedidos, inicio: string): Promise<Acumulado> {
    const { ok, falhas } = r;
    const erro = falhas.length ? `reconciliar: ${falhas.length} pedido(s) falharam no lote` : null;
    const descartados = await deps.registrarPendencias(ok, inicio, falhas, erro);
    // MP não lido: fora das duas listas; a pendência que houver continua e o fim sai `parcial`.
    acc = somar(acc, 'mpFalhou', r.mpFalhou.length);
    acc = somar(acc, 'reconciliados', ok.length);
    acc = somar(acc, 'pedidosComFalha', falhas.length);
    return somar(acc, 'pedidosDescartados', descartados);
  }

  return async ({ cursor, acumulado, params }) => {
    // ADR-0211: antes de conexão, token e pendências; o orçamento da drenagem conta o que já foi gasto.
    const inicioMs = Date.parse(deps.agora());
    const conexao = await deps.conexao();
    // Conexão sem dono é estado estrutural (o legado pula), não falha.
    if (!conexao || !conexao.userId) return { proximo: null, acumulado };
    const { cx, userId } = conexao;
    const token = await deps.token(cx);
    const c = lerCursor(cursor) ?? { etapa: 'pendencias', pos: '' };
    const ir = (etapa: string, pos = '') => gravarCursor({ etapa, pos });

    if (c.etapa === 'pendencias') {
      // Antes de ler: sucesso só apaga falha registrada antes desta tentativa começar.
      const inicio = deps.agora();
      // Ordem de TEXTO de order_id (lerPendencias), então o cursor é o último do array como veio.
      const ids = await deps.pendencias(c.pos, LOTE_PENDENCIAS);
      const drena = deps.drenagemLigada();
      if (ids.length === 0 && !drena) return { proximo: ir('perguntas'), acumulado };
      if (ids.length === 0) {
        // ADR-0211: a drenagem roda sozinha nesta execução e nunca segura as etapas seguintes.
        let acc = acumulado;
        try {
          const d = await deps.drenarCancelamentos(token, cx, userId, params.ate, inicioMs);
          acc = somar(somar(acc, 'cancelamentosTratados', d.concluidos), 'cancelamentosPendentes', d.pendentes);
        } catch (e) {
          console.error(`reconciliar: drenagem de cancelamentos da org ${orgId} falhou: ${(e as Error)?.message ?? e}`);
          acc = somar(acc, 'cancelamentosErro', 1);
        }
        return { proximo: ir('perguntas'), acumulado: acc };
      }
      const lidos: PedidoML[] = [];
      const falhasLeitura: string[] = [];
      for (const lote of chunk(ids, PARALELAS)) {
        const rs = await Promise.allSettled(lote.map((id) => deps.pedidoPorId(token, id)));
        rs.forEach((r, i) => {
          if (r.status === 'fulfilled') lidos.push(r.value);
          else { falhasLeitura.push(lote[i]); console.warn(`reconciliar: pendência ${lote[i]} da org ${orgId} não leu o pedido: ${(r.reason as Error)?.message ?? r.reason}`); }
        });
      }
      const r = lidos.length ? await deps.processarPedidos(token, cx, userId, orgId, lidos) : resultadoVazio();
      const acc = await registrar(acumulado, { ...r, falhas: [...falhasLeitura, ...r.falhas] }, inicio);
      // Com a drenagem ligada, sempre volta a `pendencias`: a execução com a fila comum vazia é a que drena.
      const proximo = drena || ids.length === LOTE_PENDENCIAS ? ir('pendencias', ids[ids.length - 1]) : ir('perguntas');
      return { proximo, acumulado: acc };
    }

    if (c.etapa === 'perguntas') {
      const n = await deps.perguntas(token, userId, orgId);
      return { proximo: ir('claims'), acumulado: somar(acumulado, 'perguntas', n) };
    }

    if (c.etapa === 'claims') {
      const desde = posNumerica('claims', c.pos);
      const lote = (await deps.claimsPendentes(token, userId, cx.contaExternaId))
        .filter((cl) => Number(cl.id) > desde)
        .sort((a, b) => Number(a.id) - Number(b.id))
        .slice(0, LOTE_CLAIMS);
      if (lote.length === 0) return { proximo: ir('enriquecer'), acumulado };
      const n = await deps.processarClaims(token, cx, userId, orgId, lote);
      return { proximo: ir('claims', String(lote[lote.length - 1].id)), acumulado: somar(acumulado, 'claims', n) };
    }

    if (c.etapa === 'enriquecer') {
      const r = await deps.enriquecer(token, cx, userId, orgId, posNumerica('enriquecer', c.pos), LOTE_ENRIQUECER);
      if (r.ultimo == null) return { proximo: ir('retornos'), acumulado };
      return { proximo: ir('enriquecer', String(r.ultimo)), acumulado: somar(acumulado, 'enriquecidos', r.n) };
    }

    if (c.etapa === 'retornos') {
      const r = await deps.retornos(token, cx, orgId, posNumerica('retornos', c.pos), LOTE_RETORNOS);
      if (r.ultimo == null) return { proximo: ir('mensagens'), acumulado };
      return { proximo: ir('retornos', String(r.ultimo)), acumulado: somar(acumulado, 'retornos', r.n) };
    }

    if (c.etapa === 'mensagens') {
      const desde = posNumerica('mensagens', c.pos);
      const lote = (await deps.packsNaoLidos(token))
        .filter((p) => Number(p) > desde)
        .sort((a, b) => Number(a) - Number(b))
        .slice(0, LOTE_MENSAGENS);
      if (lote.length === 0) return { proximo: ir('posvenda'), acumulado };
      const n = await deps.processarPacksMensagens(token, cx, userId, orgId, lote);
      return { proximo: ir('mensagens', lote[lote.length - 1]), acumulado: somar(acumulado, 'mensagens', n) };
    }

    if (c.etapa === 'posvenda') {
      // Cursor = último id da página: tentativas que seguem travadas não prendem as seguintes.
      const r = await deps.posvendaPendentes(token, cx, userId, orgId, c.pos);
      const acc = r.n ? somar(acumulado, 'posvenda', r.n) : acumulado;
      return { proximo: r.ultimo == null ? ir('vendas') : ir('posvenda', r.ultimo), acumulado: acc };
    }

    if (c.etapa === 'vendas') {
      const desde = posNumerica('vendas', c.pos);
      const inicio = deps.agora();
      const lote = (await deps.pedidosDaJanela(token, { desde: params.desde, ate: params.ate }))
        .filter((p) => Number(p.id) > desde)
        .sort((a, b) => Number(a.id) - Number(b.id))
        .slice(0, LOTE_PEDIDOS);
      if (lote.length === 0) return { proximo: ir('liberacoes'), acumulado };
      const r = await deps.processarPedidos(token, cx, userId, orgId, lote);
      // Sempre, mesmo sem falha: o `ok` limpa pendência anterior do mesmo pedido.
      const acc = await registrar(acumulado, r, inicio);
      return { proximo: ir('vendas', String(lote[lote.length - 1].id)), acumulado: acc };
    }

    if (c.etapa === 'liberacoes') {
      const desde = new Date(Date.parse(params.ate) - DIAS_LIBERACOES * 86_400_000).toISOString();
      const r = await deps.liberacoes(token, cx, orgId, params.hojeBRT, desde, c.pos || params.ate);
      const acc = somar(acumulado, 'liberacoesCorrigidas', r.n);
      if (r.proximoAte != null) return { proximo: ir('liberacoes', r.proximoAte), acumulado: acc };
      return fim(r.falhou ? somar(acc, 'liberacoesErro', 1) : acc, await deps.pendentesAtivos());
    }

    throw new Error(`reconciliar: etapa desconhecida no cursor: ${cursor}`);
  };
}

function fim(acumulado: Acumulado, pendentes: number): ResultadoPasso {
  const descartados = acumulado.pedidosDescartados ?? 0;
  const canc = acumulado.cancelamentosPendentes ?? 0;
  const partes = [
    pendentes > 0 ? `${pendentes} pedido(s) pendente(s)`
      : descartados > 0 ? `${descartados} pedido(s) descartado(s) após 5 tentativas` : null,
    // ADR-0211: obrigação não concluída, ou drenagem que falhou, deixa a rodada `parcial`.
    canc > 0 ? `${canc} cancelamento(s) aguardando tratamento`
      : (acumulado.cancelamentosErro ?? 0) > 0 ? 'drenagem de cancelamentos falhou' : null,
    (acumulado.liberacoesErro ?? 0) > 0 ? 'leitura das liberações do MP falhou' : null,
  ].filter(Boolean);
  return { proximo: null, acumulado, parcial: partes.length ? partes.join('; ') : null };
}
