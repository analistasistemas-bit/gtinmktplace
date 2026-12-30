import { Client, Receiver } from 'npm:@upstash/qstash@^2';
import { enfileirarEmBlocos, enfileirarGrupos } from './enfileirar-em-blocos.ts';
import { memoizarPorChave } from './memoizar-por-chave.ts';

let cachedClient: Client | null = null;
let cachedReceiver: Receiver | null = null;

// `queues` é endpoint COM rate limit por segundo na Upstash (publish/batch/enqueue não têm),
// e o upsert é disparado 1x por item nos loops — sempre com o mesmo nome de fila. Memoiza por
// nome, no isolate, igual ao cachedClient acima. Ver memoizar-por-chave.ts.
const garantirFilaMemo = memoizarPorChave((nomeFila) =>
  qstashClient().queue({ queueName: nomeFila }).upsert({ parallelism: 1 }),
);

export function qstashClient(): Client {
  if (cachedClient) return cachedClient;
  cachedClient = new Client({ token: Deno.env.get('QSTASH_TOKEN')! });
  return cachedClient;
}

export function qstashReceiver(): Receiver {
  if (cachedReceiver) return cachedReceiver;
  cachedReceiver = new Receiver({
    currentSigningKey: Deno.env.get('QSTASH_CURRENT_SIGNING_KEY')!,
    nextSigningKey: Deno.env.get('QSTASH_NEXT_SIGNING_KEY')!,
  });
  return cachedReceiver;
}

export interface ProcessFamiliaJob {
  familia_id: string;
  lote_id: string;
  listing_type_id?: string;
  // ADR-0078 F1: quando true, o worker de update/split repõe só estoque (não empurra preço).
  // `enfileirarPublicacoes` serializa o job inteiro no body → propaga sozinho.
  somenteEstoque?: boolean;
  /** ADR-0200: versão da política de cada SKU de kit com variação no enfileiramento (só CREATE). */
  versoes_kit?: Record<string, number>;
}

export async function enfileirarFamilia(job: ProcessFamiliaJob): Promise<string> {
  const url = Deno.env.get('SUPABASE_URL')!;
  const target = `${url}/functions/v1/process-familia`;
  const { messageId } = await qstashClient().publishJSON({
    url: target,
    body: job,
    retries: 3,
  });
  return messageId;
}

/** `split`: produto em N partições (ADR-0048) — o worker vincula cada SKU no item da sua partição. */
export interface SincronizarFiscalJob { familia_id: string; split?: boolean }

/** ADR-0135: push dos dados fiscais da família pro ML (worker sincronizar-fiscal-ml). */
export async function enfileirarSincronizacaoFiscal(
  familiaId: string, opts?: { split?: boolean },
): Promise<string> {
  const url = Deno.env.get('SUPABASE_URL')!;
  const target = `${url}/functions/v1/sincronizar-fiscal-ml`;
  const { messageId } = await qstashClient().publishJSON({
    url: target,
    body: { familia_id: familiaId, ...(opts?.split ? { split: true } : {}) } satisfies SincronizarFiscalJob,
    retries: 3,
  });
  return messageId;
}

// Lote #44 (03/08, 3299 linhas): ingest-lote enfileirava 1 publish por família num loop
// sequencial e o QStash devolveu "Rate limit exceeded for trace ..., Retry after 42349ms" já
// na 1ª chamada, derrubando o lote inteiro — 18 famílias travadas em 'pendente' sem nenhuma
// mensagem enfileirada. NÃO é o "burst rate limit" documentado da Upstash (esse não existe
// para publish/batch, só para endpoints de gestão como queues/schedules) — a causa exata dessa
// mensagem específica não foi confirmada. Ainda assim, 1 requisição HTTP por bloco é estritamente
// melhor que 1 por família (menos latência, menos superfície de falha), então mantém.
// Lógica de blocos/erro em enfileirar-em-blocos.ts (testada lá; aqui só liga o QStash real).
export function enfileirarFamilias(jobs: ProcessFamiliaJob[]): Promise<string[]> {
  const url = Deno.env.get('SUPABASE_URL')!;
  const target = `${url}/functions/v1/process-familia`;
  return enfileirarEmBlocos(
    jobs,
    (body) => ({ url: target, body, retries: 3 }),
    (msgs) => qstashClient().batchJSON(msgs),
  );
}

// Fila serial das escritas no ML por usuário (parallelism=1), ADR-0034. Publicar várias
// famílias concorrentes faz o processamento assíncrono de foto do ML ficar muito lento
// (foto isolada processa em segundos; em par, trava). Serializar por conta de vendedor
// elimina essa concorrência. CREATE e UPDATE compartilham a fila (mesma conta ML).
function nomeFilaPublicacao(userId: string): string {
  return `publish-ml-${userId}`;
}

/** Garante a fila serial (parallelism=1) do usuário. Idempotente; chamar antes de enfileirar. */
export function garantirFilaSerial(userId: string): Promise<void> {
  return garantirFilaMemo(nomeFilaPublicacao(userId));
}

// Rede de segurança do retry das escritas no ML (CREATE/UPDATE/split). Com o pré-upload das fotos
// no process-familia (pre-subir-fotos.ts), a propagação corre ANTES do publish e o item.create
// costuma achar o picture_id já propagado → publica de primeira, sem retry. Este retry só dispara
// quando o operador publica antes de a foto assentar. Reusa o MESMO picture_id (re-subir reinicia o
// relógio de propagação). Granularidade fina: retryDelay 30s (antes 90s) evita passar do ponto —
// foto pronta em ~142s aterrissa em ~150s, não em 180s. retries × retryDelay cobre ~5 min (pior caso
// medido). retries casa com MAX_RETRIES_TRANSIENTES (_shared/publicacao/retry.ts). ADR-0033.
const RETRIES_PUBLICACAO_ML = 10;
const RETRY_DELAY_PUBLICACAO_ML = '30000'; // 30s × 10 = 5 min de cobertura, granularidade fina

/**
 * Um job avulso na fila serial do vendedor, com as mesmas opções de retry da publicação (ADR-0033/0034). Usado pelo
 * despachante da galeria (ADR-0201) para reenfileirar escrita adiada de update-familia-ml / publicar-split-ml.
 */
export async function enfileirarJobPublicacaoML(userId: string, url: string, body: unknown): Promise<string> {
  await garantirFilaSerial(userId);
  const { messageId } = await qstashClient().queue({ queueName: nomeFilaPublicacao(userId) })
    .enqueueJSON({ url, body, retries: RETRIES_PUBLICACAO_ML, retryDelay: RETRY_DELAY_PUBLICACAO_ML });
  return messageId;
}

/** Alvo de cada família na publicação: CREATE, UPDATE ou split (>100 cores / preço divergente). */
export type AlvoPublicacao = 'publish' | 'update' | 'split';

const WORKER_POR_ALVO: Record<AlvoPublicacao, string> = {
  publish: 'publish-familia-ml',
  update: 'update-familia-ml',
  split: 'publicar-split-ml',
};

/**
 * Versão em lote de `enfileirarPublicacao/Atualizacao/Split`, na MESMA fila serial do vendedor
 * (parallelism=1, ADR-0034 — o batch muda só como as mensagens entram na fila, não como saem).
 *
 * Lote #45 (03/08): `publicar-familias` marcava as 126 famílias como 'publicando' de uma vez e
 * depois enfileirava UMA POR UMA em loop. O loop morreu no meio: 68 enfileiradas, 58 presas em
 * 'publicando' sem mensagem — invisíveis para o operador (não aparecem como erro) e fora do
 * alcance do "Reenviar", que só pega status 'erro'. Precisou de reenfileiramento manual.
 *
 * Devolve os messageIds na ORDEM DE ENTRADA de `itens` (agrupa por alvo internamente só para
 * economizar requisições), pra o caller conseguir casar item↔messageId por índice.
 */
export async function enfileirarPublicacoes(
  itens: { job: ProcessFamiliaJob; alvo: AlvoPublicacao }[],
  userId: string,
): Promise<string[]> {
  if (itens.length === 0) return [];
  const url = Deno.env.get('SUPABASE_URL')!;
  const queueName = nomeFilaPublicacao(userId);
  const ids = new Array<string>(itens.length);

  // Um batch por alvo (no máximo 3), preservando o índice original de cada item.
  const porAlvo = new Map<AlvoPublicacao, { indice: number; job: ProcessFamiliaJob }[]>();
  for (const [indice, it] of itens.entries()) {
    if (!porAlvo.has(it.alvo)) porAlvo.set(it.alvo, []);
    porAlvo.get(it.alvo)!.push({ indice, job: it.job });
  }

  // Falha num alvo leva em `enfileirados` também os alvos anteriores, já aceitos (rodada 4, 17/12).
  const alvos = [...porAlvo.entries()];
  const idsPorAlvo = await enfileirarGrupos(alvos.map(([alvo, grupo]) => grupo.map((g) => ({ ...g, alvo }))), (grupo) =>
    enfileirarEmBlocos(
      grupo,
      ({ job, alvo }) => ({
        url: `${url}/functions/v1/${WORKER_POR_ALVO[alvo]}`,
        body: job,
        queueName,
        retries: RETRIES_PUBLICACAO_ML,
        retryDelay: RETRY_DELAY_PUBLICACAO_ML,
      }),
      (msgs) => qstashClient().batchJSON(msgs),
    ));
  for (const [a, [, grupo]] of alvos.entries()) {
    for (const [i, { indice }] of grupo.entries()) ids[indice] = idsPorAlvo[a][i];
  }
  return ids;
}

// E6 (ADR-0061): fan-out por (canal, org) — o worker genérico publicar-anuncio atende
// canais ≠ ML; o ML continua na fila `publish-ml-${userId}` acima (D-E6.1, intocada).
export interface PublicarAnuncioJob { familia_id: string; lote_id: string; canal: string; }

/** Fila serial por (canal, org): rate limit do canal é por conta de vendedor (D-E6.4). */
export function filaCanal(canal: string, orgId: string): string {
  return `publish-${canal}-${orgId}`;
}

/** Garante a fila serial (parallelism=1) do (canal, org). Idempotente; espelha garantirFilaSerial. */
export function garantirFilaSerialCanal(nomeFila: string): Promise<void> {
  return garantirFilaMemo(nomeFila);
}

export async function enfileirarPublicacaoCanal(job: PublicarAnuncioJob, orgId: string): Promise<string> {
  const nomeFila = filaCanal(job.canal, orgId);
  await garantirFilaSerialCanal(nomeFila);
  const url = Deno.env.get('SUPABASE_URL')!;
  const target = `${url}/functions/v1/publicar-anuncio`;
  const { messageId } = await qstashClient()
    .queue({ queueName: nomeFila })
    .enqueueJSON({ url: target, body: job, retries: RETRIES_PUBLICACAO_ML, retryDelay: RETRY_DELAY_PUBLICACAO_ML });
  return messageId;
}

// ---------------------------------------------------------------------------
// E6b (ADR-0094): sincronização de estoque.
// ---------------------------------------------------------------------------

export interface SincronizarEstoqueJob {
  org_id: string;
  codigo_pai: string;
  /** null = push para TODOS os canais (entrada, estorno, reconciliação). */
  canal_origem: string | null;
  /**
   * ADR-0111 — este push nasceu de uma REPOSIÇÃO (movimento que aumenta saldo: entrada de
   * mercadoria, estorno de venda cancelada). Anúncio pausado com saldo > 0 volta a `ativo`.
   * Ausente na reconciliação diária de propósito: ela re-empurra saldo de produto com movimento
   * recente, e reativar ali traria de volta um anúncio pausado à mão sem ninguém ter reposto nada.
   */
  reativar?: boolean;
  /**
   * Restringe o push a estes SKUs em vez do produto inteiro. Só o fluxo "Adicionar variação"
   * (ADR-0129) usa: a entrada de estoque da cor recém-criada não pode arrastar o saldo das cores
   * que já estão no anúncio. Incidente 03/09/2026 — a entrada de 40 un. da cor Preta empurrou o
   * saldo do app para TODAS as cores do MLB7157545794 e zerou Vermelho/Champagne/Marfim, cujo
   * estoque tinha sido lançado direto no ML (variação com 0 some da vitrine). Ausente = produto
   * inteiro = comportamento de sempre; as variações fora da lista ficam intocadas no anúncio.
   */
  skus?: string[];
  /**
   * ADR-0200: a reconciliação diária reempurra todo produto com movimento recente. Em SKU de kit com
   * variação isso viraria uma transferência (pausa de T) por dia sem nada a escrever: o job só tira o
   * SKU do push. Entrada, ajuste e estorno chegam sem o campo e criam a transferência.
   */
  sem_transferencia_kit?: boolean;
  /** ADR-0236: push de reserva do Full. Só manda os `skus` ainda sem confirmação: a retentativa não regrava o que o ML já aceitou. */
  reserva?: boolean;
}

/** Fila serial de estoque por org: pushes absolutos precisam chegar em ordem. */
export function filaEstoque(orgId: string): string {
  return `estoque-${orgId}`;
}

/**
 * Fila serial por org (parallelism=1): dois movimentos seguidos do mesmo produto
 * nunca aplicam estoque velho por cima do novo. O push é absoluto, então repetir
 * é sempre seguro.
 */
export async function enfileirarSincronizacaoEstoque(
  job: SincronizarEstoqueJob, orgId: string,
): Promise<string> {
  const nomeFila = filaEstoque(orgId);
  await garantirFilaSerialCanal(nomeFila);
  const url = Deno.env.get('SUPABASE_URL')!;
  const target = `${url}/functions/v1/sincronizar-estoque`;
  const { messageId } = await qstashClient()
    .queue({ queueName: nomeFila })
    .enqueueJSON({ url: target, body: job, retries: 3, retryDelay: '10000' });
  return messageId;
}

export interface VincularCatalogoJob { familia_id: string; tentativa?: number; }

/**
 * Enfileira o opt-in de catálogo (ADR-0021) com delay. A elegibilidade de catálogo do ML só
 * fica pronta alguns minutos após o `POST /items`, então o passo NÃO pode rodar síncrono no
 * publish. Além de demorar a computar, ela passa por estados transitórios: um anúncio multi-cor
 * de famílias diferentes pode aparecer `READY_FOR_OPTIN` por instantes e depois assentar em
 * `FAMILY_DIFF`. O delay (10 min) dá tempo de a elegibilidade ASSENTAR antes de agirmos — assim
 * só itens genuinamente elegíveis (mesma família) seguem READY e vinculam; `retries` cobre o
 * caso de ainda não ter computado (o worker devolve 500 enquanto houver variação `pendente`).
 */
export async function enfileirarVinculacaoCatalogo(
  familiaId: string,
  delaySeconds = 600,
  tentativa = 1,
  retries = 5,
): Promise<string> {
  const url = Deno.env.get('SUPABASE_URL')!;
  const target = `${url}/functions/v1/vincular-catalogo`;
  const { messageId } = await qstashClient().publishJSON({
    url: target,
    body: { familia_id: familiaId, tentativa } satisfies VincularCatalogoJob,
    delay: delaySeconds,
    retries,
  });
  return messageId;
}

/**
 * ADR-0195 — conferência pós-escrita no ML. Fora da fila serial: só lê. `versao` é o `enviado_em`
 * da escrita e `tentativa` o número da leitura: juntos são o claim do worker, então entrega dupla
 * ou job de escrita antiga encerra sem efeito.
 */
export interface ConfirmarJob { familia_id: string; tentativa: number; versao: string }

export async function enfileirarConfirmacao(job: ConfirmarJob, delaySeconds = 60): Promise<string> {
  const url = Deno.env.get('SUPABASE_URL')!;
  const target = `${url}/functions/v1/confirmar-publicacao-ml`;
  const { messageId } = await qstashClient().publishJSON({
    url: target,
    body: job satisfies ConfirmarJob,
    delay: delaySeconds,
    retries: 3,
  });
  return messageId;
}

/**
 * ADR-0161 — acompanhamento da migração "preço por variação" (UPtin).
 *
 * O job carrega `{org_id, codigo_pai}`, **nunca `familia_id`**: o estado mora na raiz
 * `anuncios_externos` (partição 0), única por `(org_id, canal, codigo_pai, particao)`, enquanto
 * `familia_id` é ambíguo — há uma linha por lote de ingest, e cada consumidor escolhe uma diferente.
 *
 * `tentativa` é o número da rodada, base do claim atômico do worker: sem ele, um 500 faz o QStash
 * retentar enquanto a rodada anterior já se re-enfileirou, e duas cadeias paralelas chegam ao
 * desfecho — adotando e notificando em dobro.
 *
 * `retries = 3`: o claim por `tentativa` já torna a repetição segura (uma entrega duplicada perde o
 * claim e encerra em silêncio), então deixar o QStash retentar é barato — e necessário. Com
 * `retries: 0`, uma única falha de ENTREGA (cold start da edge, 503, timeout de rede) matava a
 * cadeia inteira sem qualquer sinal: o episódio ficava `em_andamento` para sempre, com o produto
 * congelado pelos guards (não publica, não pausa, não remove) e nenhum sweeper para destravar.
 */
export interface AcompanharMigracaoPxvJob {
  org_id: string;
  codigo_pai: string;
  tentativa: number;
}

export async function enfileirarAcompanhamentoMigracaoPxv(
  job: AcompanharMigracaoPxvJob,
  delaySeconds: number,
): Promise<string> {
  const url = Deno.env.get('SUPABASE_URL')!;
  const target = `${url}/functions/v1/acompanhar-migracao-pxv`;
  const { messageId } = await qstashClient().publishJSON({
    url: target,
    body: job satisfies AcompanharMigracaoPxvJob,
    delay: delaySeconds,
    retries: 3,
  });
  return messageId;
}

export async function verificarAssinatura(req: Request, body: string): Promise<boolean> {
  const sig = req.headers.get('upstash-signature');
  if (!sig) return false;
  try {
    return await qstashReceiver().verify({ signature: sig, body });
  } catch {
    return false;
  }
}

/** ADR-0188: sincroniza a marca do produto no ML (worker sincronizar-marca-ml). Job idempotente
 *  (versão + lease), então retry do QStash é seguro; `delaySeconds` > 0 nos reagendamentos. */
export interface SincronizarMarcaJobFila {
  org_id: string; codigo_pai: string; versao?: number; tentativa?: number; dry_run?: boolean;
}
export async function enfileirarSincronizacaoMarca(job: SincronizarMarcaJobFila, delaySeconds = 0): Promise<string> {
  const url = Deno.env.get('SUPABASE_URL')!;
  const { messageId } = await qstashClient().publishJSON({
    url: `${url}/functions/v1/sincronizar-marca-ml`,
    body: job satisfies SincronizarMarcaJobFila,
    ...(delaySeconds > 0 ? { delay: delaySeconds } : {}),
    retries: 3,
  });
  return messageId;
}

/** ADR-0200 (Task 14): rodada de reposição de um kit com "Vender só em kit" (worker kit-reposicao). */
export interface KitReposicaoJob { org_id: string; kit_id: string }

/** Janela de agrupamento: eventos do mesmo kit dentro dela viram uma rodada só. */
export const JANELA_REPOSICAO_S = 60;

/**
 * Agrupamento por kit: o `deduplicationId` é o kit mais a janela, então venda, entrada, cancelamento e ajuste
 * seguidos geram uma rodada; o `delay` deixa a janela fechar antes de fotografar. Rodada repetida é inofensiva
 * (decisões versionadas no banco).
 */
export async function enfileirarReposicao(orgId: string, kitId: string): Promise<void> {
  const url = Deno.env.get('SUPABASE_URL')!;
  const janela = Math.floor(Date.now() / (JANELA_REPOSICAO_S * 1000));
  await qstashClient().publishJSON({
    url: `${url}/functions/v1/kit-reposicao`,
    body: { org_id: orgId, kit_id: kitId } satisfies KitReposicaoJob,
    delay: JANELA_REPOSICAO_S,
    deduplicationId: `kit-reposicao-${kitId}-${janela}`,
    retries: 3,
  });
}

/** ADR-0200: um passo da saga de transferência de kit (worker kit-transferencia). */
export interface KitTransferenciaJob { transferencia_id: string; org_id: string }

/**
 * Fora de fila serial: o claim (`kit_reivindicar_execucao`) serializa a transferência e a exclusão separa
 * transferências, então a quarentena (`delay` de T) não segura escrita de ninguém. Passo que lança
 * devolve 500 e o QStash repete; claim e estado gravado tornam a repetição segura.
 */
export async function enfileirarSaga(id: string, orgId: string, delaySegundos = 0): Promise<void> {
  const url = Deno.env.get('SUPABASE_URL')!;
  await qstashClient().publishJSON({
    url: `${url}/functions/v1/kit-transferencia`,
    body: { transferencia_id: id, org_id: orgId } satisfies KitTransferenciaJob,
    ...(delaySegundos > 0 ? { delay: delaySegundos } : {}),
    retries: 3,
  });
}
