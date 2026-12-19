// Decide se um evento `messages` em conflito de dedup deve ser reenfileirado mesmo assim
// (plan 035): a linha de dedup de uma conversa fica até o worker processá-la (ver
// sync-mensagem/index.ts), então uma mensagem que chega ENQUANTO o sync do pack roda esbarra
// numa linha "viva" e é dropada. Se essa linha for antiga e nunca processada, é sinal de job
// perdido — vale reenfileirar.
export function deveReenfileirarMensagens(
  existente: { recebido_em: string; processado_em: string | null } | null,
  agoraMs: number,
  janelaMs = 120_000,
): boolean {
  if (!existente || existente.processado_em) return false;
  return agoraMs - new Date(existente.recebido_em).getTime() > janelaMs;
}

/** `items` (ADR-0229): o job pode esperar na fila (paralelismo baixo) ou se reagendar; só reenfileira
 *  depois de 10 min sem processar, e quem reenfileira renova `recebido_em` (reserva). */
export const JANELA_REENFILEIRAR_ITEMS_MS = 10 * 60_000;

export type AcaoDedupWebhook = 'enfileirar' | 'ignorar' | 'checar-messages';

// Tópicos cujo `resource` é o MESMO em toda a vida do recurso, então o 2º evento nunca é uma
// repetição: é mudança de estado. `questions` = pergunta criada → respondida (o ML notifica os
// dois); `claims` = opened → in_mediation → closed. Dedup por (topic, resource) descartava essas
// transições, e nenhum dos dois tem backstop — a resposta dada no ML só voltava na reconciliação
// horária. O worker é idempotente e o throttle acima já cobre flood forjado, então reenfileirar
// custa 1 job a mais por transição. `orders_v2`/`shipments` idem: o ML avisa postado/enviado/
// entregue/cancelado no mesmo resource, e o backstop de 72h só relê pedidos CRIADOS nas últimas
// 72h — ignorar o 2º evento congelava o status de envio para sempre (bug 08/12/2026). O sync-venda
// é idempotente (baixa por ledger, avisos com reservarNotificacao).
const REPROCESSA_NO_DUPLICADO = new Set(['questions', 'claims', 'orders_v2', 'shipments']);

// Classifica o resultado do upsert da linha de dedup do webhook (`ON CONFLICT DO NOTHING`):
// duplicado é 0 linhas retornadas, sem erro no Postgres. Qualquer erro do upsert (RLS/timeout/
// pool) NÃO é duplicado — o evento é novo e não pode ser engolido. Duplicado real: `messages`
// precisa da checagem temporal, `questions`/`claims`/`orders_v2`/`shipments` reenfileiram sempre,
// o resto ignora. `messages` com action `read`: a linha de dedup da mensagem já existe
// (do `created`, possivelmente processada) e o reconciliar só olha packs ainda não lidos no ML — sem
// reenfileirar aqui a leitura nunca chegaria. O worker é idempotente (lida_ml_em é monotônico).
export function classificarDedupWebhook(
  resultado: { erro: { code?: string } | null; inseriu: boolean },
  topic: string,
  actions: string[] = [],
): AcaoDedupWebhook {
  if (resultado.erro) return 'enfileirar'; // erro no upsert: não engole.
  if (resultado.inseriu) return 'enfileirar'; // linha nova: evento novo.
  if (topic === 'messages') return actions.includes('read') ? 'enfileirar' : 'checar-messages';
  // `items` (ADR-0229): mesmo tratamento da linha viva de `messages` — reenfileira só job perdido.
  if (topic === 'items') return 'checar-messages';
  return REPROCESSA_NO_DUPLICADO.has(topic) ? 'enfileirar' : 'ignorar';
}

// Pedido/envio reprocessam a cada aviso, e o ML manda rajadas (vários status e repetições em
// segundos). Atraso de 20 s + dedup pela janela de 20 s: a rajada vira 1 job, que roda depois da
// janela e lê o estado final no ML — sem isso, um job lento que leu "shipped" grava por cima do
// "delivered" de outro (último a gravar vence). Id por janela vale qualquer que seja a retenção
// de dedup do QStash.
const JANELA_FILA_S = 20;
// A conta ML entra no id (não o usuário local: o mesmo usuário pode ter conectado comprador e
// vendedor): o mesmo pedido notifica as duas contas; sem ela, o aviso do comprador (ignorado no
// worker) suprimiria o do vendedor.
export function opcoesFilaWebhook(
  topic: string, contaMl: string, resourceId: string, agoraMs: number,
): { delay?: number; deduplicationId?: string } {
  if (topic !== 'orders_v2' && topic !== 'shipments') return {};
  const janela = Math.floor(agoraMs / (JANELA_FILA_S * 1000));
  return { delay: JANELA_FILA_S, deduplicationId: `${topic}-${contaMl}-${resourceId}-${janela}` };
}
