// ADR-0088 — saga "tudo ou pausa" que publica N itens técnicos UP (um por SKU/cor) de UMA
// partição comercial. "Idempotente" = segura para REEXECUÇÃO SEQUENCIAL após falha (um retry
// reaproveita o trabalho persistido e não repete efeitos remotos) — NÃO segura contra duas
// execuções concorrentes da mesma partição (risco pré-existente do pipeline, fora de escopo).
//
// A saga é PURA: recebe as portas por parâmetro (testável com fakes em memória, sem rede/banco).
// O adapter real (implementação das portas) vive na integração com publicar-split-ml (próxima
// etapa) — aqui só o algoritmo + a regra de agregação.

import type { BuscaSku } from '../ml/buscar-item.ts';
import { ehFull } from '../ml/full.ts';
import { MSG_CRIACAO_NAO_CONFIRMADA } from '../ml/erro-ml.ts';

// ── Regra de agregação de estado (função TOTAL, pura) ───────────────────────────────────────

export type StatusFilho =
  | 'pendente' | 'criacao_incerta' | 'criado' | 'pausado' | 'ativo'
  | 'compensacao_pendente' | 'remocao_pendente' | 'erro';

export type EstadoParticao =
  | 'publicando' | 'erro' | 'compensacao_pendente' | 'parcial' | 'ativo' | 'pausado';

export interface FilhoAgg {
  sku: string;
  status: StatusFilho;
  retirado: boolean;
}

const NAO_TERMINAIS: ReadonlySet<StatusFilho> = new Set<StatusFilho>([
  'pendente', 'criado', 'criacao_incerta', 'remocao_pendente',
]);

/**
 * Reduz os N filhos de uma partição ao estado da partição/família, na ORDEM DE PRECEDÊNCIA
 * EXATA da ADR-0088. Total: todo combo tem resultado. Opera só sobre filhos NÃO-retirados
 * (`retirado=true` é histórico — cor pausada de propósito, fora da agregação). `E` = skus_esperados.
 *
 * Só o resultado `ativo` (caso 8) libera a família p/ status='publicado'.
 */
export function agregarEstado(
  filhos: FilhoAgg[],
  skusEsperados: string[],
  mudandoComposicao: boolean,
): EstadoParticao {
  // 0. gate de mudança de composição: precede TUDO (mascara erro/ativo transitório espúrio).
  if (mudandoComposicao) return 'publicando';

  const A = filhos.filter((f) => !f.retirado);
  const E = new Set(skusEsperados);

  // 1. A vazio → publicando (nunca `ativo` por vacuidade; guard fecha também o footgun ∅==∅).
  if (A.length === 0) return 'publicando';
  // 2. algum filho em erro (precede conjunto incompleto).
  if (A.some((f) => f.status === 'erro')) return 'erro';
  // 3. algum filho em compensacao_pendente.
  if (A.some((f) => f.status === 'compensacao_pendente')) return 'compensacao_pendente';
  // 4. algum filho não-terminal (ainda subindo/em transição).
  if (A.some((f) => NAO_TERMINAIS.has(f.status))) return 'publicando';
  // 5. excesso não explicado por retirada: filho de A com SKU ∉ E.
  if (A.some((f) => !E.has(f.sku))) return 'erro';
  // 6. conjunto de A ⊊ E (faltam SKUs esperados — ex.: 7 de 9 por crash). Após o caso 5 todo
  //    SKU de A ∈ E, então |A| < |E| ⇔ subconjunto próprio.
  const skusA = new Set(A.map((f) => f.sku));
  if (skusA.size < E.size) return 'publicando';
  // aqui: conjunto de A == E e todos os filhos de A são terminais (ativo/pausado).
  const temAtivo = A.some((f) => f.status === 'ativo');
  const temPausado = A.some((f) => f.status === 'pausado');
  // 7. mistura ativo+pausado.
  if (temAtivo && temPausado) return 'parcial';
  // 8. todos ativo e conjunto == E.
  if (temAtivo) return 'ativo';
  // 9. todos pausado.
  return 'pausado';
}

// ── Saga ────────────────────────────────────────────────────────────────────────────────────

export interface FilhoRow {
  sku: string;
  status: StatusFilho;
  retirado: boolean;
  itemExternoId: string | null;
}

/** Confirmação remota de um item (GET). `ok=false` = estado remoto INESPERADO (404, deletado,
 *  seller diferente, family_id ausente) → a saga marca `erro` e para (nunca retry cego). */
export interface ConfirmacaoRemota {
  ok: boolean;
  familyId?: string;
  userProductId?: string;
  permalink?: string;
}

/**
 * Portas da saga (injetadas). A saga nunca toca rede/banco direto. Convenções:
 * - `reservar`: INSERT-IF-ABSENT (ON CONFLICT DO NOTHING) — nunca clobber IDs/status já persistidos.
 * - `criarPlano`: POST-only (o ML cria ATIVO por padrão); a saga persiste o id e SÓ ENTÃO pausa
 *   (staging) — a pausa é "outra chamada" depois de gravar, mantendo mínima a janela criacao_incerta.
 * - `salvarCriado`: grava item_externo_id e status='criado' (tira a linha de criacao_incerta).
 */
export interface PortasSaga {
  listar(anuncioExternoId: string): Promise<FilhoRow[]>;
  reservar(anuncioExternoId: string, skus: string[]): Promise<void>;
  salvarStatus(anuncioExternoId: string, sku: string, status: StatusFilho): Promise<void>;
  salvarCriado(anuncioExternoId: string, sku: string, itemExternoId: string): Promise<void>;
  buscarPorSku(sku: string): Promise<BuscaSku>;
  criarPlano(sku: string): Promise<{ itemExternoId: string; permalink: string }>;
  confirmar(itemExternoId: string): Promise<ConfirmacaoRemota>;
  mudarStatus(itemExternoId: string, status: 'ativo' | 'pausado'): Promise<void>;
  salvarConfirmacao(
    anuncioExternoId: string,
    sku: string,
    dados: { familyId: string; userProductId?: string; permalink?: string },
  ): Promise<void>;
  salvarEstadoDesejado(anuncioExternoId: string, estado: 'ativando' | 'pausando' | null): Promise<void>;
  /** ADR-0223: logistic_type por item; 'erro' = ilegível. */
  lerLogisticas(itemIds: string[]): Promise<Record<string, string | null | 'erro'>>;
}

export interface EntradaSaga {
  anuncioExternoId: string;
  /** Snapshot do conjunto de SKUs esperados — já gravado na raiz (anuncios_externos.skus_esperados)
   *  pelo CHAMADOR, ANTES de a saga começar (ADR-0088 §4). A saga o recebe explícito e o usa na
   *  agregação; não o reescreve (composição é outra etapa). */
  skusEsperados: string[];
}

export type CodigoErroSaga = 'familia_up_desagrupada' | 'estado_remoto_inesperado' | 'busca_ambigua' | 'item_full';

export interface ResultadoSaga {
  estado: EstadoParticao; // derivado de agregarEstado ao final (sucesso pleno / compensacao / erro)
  codigo?: CodigoErroSaga;
}

/** ADR-0223 §4: o que ESTA execução leu da logística de cada item: true = visto no Full (vale para sempre na
 *  execução), false = lido fora do Full. Ausente = nunca lido nesta execução. */
type Vistos = Map<string, boolean>;

function anotar(vistos: Vistos, log: Record<string, string | null | 'erro'>): void {
  for (const [id, lt] of Object.entries(log)) {
    if (lt === 'erro') continue;
    if (ehFull(lt)) vistos.set(id, true);
    else if (!vistos.has(id)) vistos.set(id, false);
  }
}

/** Pausa best-effort de todos os itens conhecidos — AÇÃO de compensação segura (nunca item ativo
 *  órfão). Pausar é sempre a ação, NUNCA o estado terminal do grupo (ADR-0088 passo 9).
 *  ADR-0223 §4: pausa só pelo que esta execução SABE — item visto no Full nunca; item criado agora ou lido fora do
 *  Full (nesta releitura ou antes, na mesma execução) sim; item nunca lido nesta execução fica sem escrita. */
async function pausarTodos(
  portas: PortasSaga, filhos: FilhoRow[], criadosAgora: ReadonlySet<string>, vistos: Vistos,
): Promise<void> {
  const ids = filhos.map((f) => f.itemExternoId).filter((x): x is string => !!x);
  if (ids.length === 0) return;
  const log = await portas.lerLogisticas(ids).catch(() => null);
  if (log) anotar(vistos, log);
  for (const id of ids) {
    if (vistos.get(id) === true) continue;
    if (!criadosAgora.has(id) && vistos.get(id) !== false) continue;
    await portas.mudarStatus(id, 'pausado').catch(() => {});
  }
}

/** ADR-0223 §4: itens no Full entre `ids`. Logística ilegível lança (retentável): nunca vira "fora do Full". */
async function itensNoFull(portas: PortasSaga, ids: string[], vistos: Vistos): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const log = await portas.lerLogisticas(ids);
  anotar(vistos, log);
  if (ids.some((i) => log[i] === undefined || log[i] === 'erro')) {
    throw Object.assign(new Error('logística do item ilegível no Mercado Livre; tente de novo'), { status: 503 });
  }
  return new Set(ids.filter((i) => ehFull(log[i])));
}

/**
 * Compensação de exceção: pausa o que esta execução conhece. Nunca lança (rodada 5, 17/12): se a listagem falhar, o
 * erro original (ex.: POST ambíguo, que vira 'erro' "confira" e nunca retry) é o que sobe, não o da compensação.
 */
async function compensar(portas: PortasSaga, id: string, criadosAgora: ReadonlySet<string>, vistos: Vistos): Promise<void> {
  try { await pausarTodos(portas, await portas.listar(id), criadosAgora, vistos); }
  catch (c) { console.error(`[saga UP] compensação (pausar) falhou em ${id}:`, c instanceof Error ? c.message : String(c)); }
}

export async function publicarGrupo(portas: PortasSaga, entrada: EntradaSaga): Promise<ResultadoSaga> {
  const { anuncioExternoId: id, skusEsperados } = entrada;

  // 1. reservar as linhas filhas por (anuncio_externo_id, sku) — insert-if-absent, nunca clobber.
  await portas.reservar(id, skusEsperados);

  // 2. criar/adotar cada SKU que ainda não tem item_externo_id.
  let filhos = await portas.listar(id);
  const acharSku = (lista: FilhoRow[], sku: string) => lista.find((f) => f.sku === sku);
  const criadosAgora = new Set<string>(); // ADR-0223: POST desta execução (nunca Full).
  const vistos: Vistos = new Map();

  try {
    for (const sku of skusEsperados) {
      const existente = acharSku(filhos, sku);
      if (existente?.itemExternoId) continue; // passo 3: retry reaproveita ID, nunca repete POST.

      // passo 2: janela de idempotência — marca criacao_incerta ANTES do POST (não depois).
      await portas.salvarStatus(id, sku, 'criacao_incerta');

      const busca = await portas.buscarPorSku(sku);
      if (busca.tipo === 'ambiguo' || busca.tipo === 'truncado') {
        // adoção bloqueada → erro manual, nunca adota o primeiro nem cria duplicado.
        await portas.salvarStatus(id, sku, 'erro');
        await pausarTodos(portas, await portas.listar(id), criadosAgora, vistos);
        return { estado: 'erro', codigo: 'busca_ambigua' };
      }
      if (busca.tipo === 'um') {
        // ADR-0223 §4: item no Full não é adotado (a saga ativaria ou pausaria).
        if ((await itensNoFull(portas, [busca.itemExternoId], vistos)).size > 0) {
          await portas.salvarStatus(id, sku, 'erro');
          await pausarTodos(portas, await portas.listar(id), criadosAgora, vistos);
          return { estado: 'erro', codigo: 'item_full' };
        }
        await portas.salvarCriado(id, sku, busca.itemExternoId); // adota órfão, não duplica.
        continue;
      }
      // nenhum match → POST (cria ativo por padrão), persiste ANTES de outra chamada, depois pausa.
      const criado = await portas.criarPlano(sku);
      criadosAgora.add(criado.itemExternoId);
      // Revisão Grok/Fable (17/12): o item existe no ML e o id não gravou (ex.: timeout do banco) → nunca volta para a fila
      // como transitório: a busca por SKU não prova que o item não existe e a fila recriaria o anúncio. Só este caso;
      // outros erros depois de criar (429, 400, RecusaKit) sobem como estão: o id já gravado é reaproveitado no retry.
      await portas.salvarCriado(id, sku, criado.itemExternoId).catch(async (e) => { // tira de criacao_incerta.
        console.error(`[saga UP] id ${criado.itemExternoId} criado e não gravado em ${id}:`, e instanceof Error ? e.message : String(e));
        // A compensação lista ids do banco, onde este não está: pausa aqui para não ficar ativo e solto no ML.
        await portas.mudarStatus(criado.itemExternoId, 'pausado').catch((p) =>
          console.error(`[saga UP] pausar ${criado.itemExternoId} falhou:`, p instanceof Error ? p.message : String(p)));
        throw Object.assign(new Error(MSG_CRIACAO_NAO_CONFIRMADA), { postAmbiguo: true, retentavel: false });
      });
      await portas.mudarStatus(criado.itemExternoId, 'pausado'); // staging (chamada seguinte).
    }
  } catch (e) {
    // Crash inesperado na FASE DE CRIAÇÃO (ex.: criarPlano falha no SKU 8 de 9): pausar todos os
    // IDs já conhecidos como AÇÃO de compensação segura (ADR-0088 passo 9 — nunca item ativo
    // órfão) e RE-LANÇAR. Assimetria DELIBERADA com ativação/family_id/estado-remoto (que
    // RETORNAM ResultadoSaga): um crash de criação é o caso "órfão sem ID" (passo 2), cujo estado
    // terminal NÃO é decidido aqui — a linha fica em `criacao_incerta` (marcada ANTES do POST) e é
    // resolvida pela PRÓPRIA saga na próxima execução (retry QStash/"Reenviar"), refazendo a busca
    // por SKU antes de recriar. Re-lançar sinaliza falha ao worker → reprocesso; nunca engole o erro.
    await compensar(portas, id, criadosAgora, vistos);
    throw e;
  }

  // 3. confirmar todos por GET; exigir um ÚNICO family_id.
  filhos = await portas.listar(id);
  const alvos = skusEsperados
    .map((sku) => acharSku(filhos, sku))
    .filter((f): f is FilhoRow => !!f && !f.retirado && !!f.itemExternoId);

  // Exceção antes da ativação (ex.: 503 na logística, confirmação que lança) também passa pela compensação:
  // nenhuma saída deixa ativo um item que esta execução adotou ou criou.
  try {
    // ADR-0223 §4: antes de qualquer confirmação/ativação/compensação, nenhum alvo no Full (retry pode achar item que foi
    // ao Full depois de criado). Full: erro, e a pausa de compensação não o toca.
    const noFull = await itensNoFull(portas, alvos.map((f) => f.itemExternoId!), vistos);
    if (noFull.size > 0) {
      for (const f of alvos) if (noFull.has(f.itemExternoId!)) await portas.salvarStatus(id, f.sku, 'erro');
      await pausarTodos(portas, filhos, criadosAgora, vistos);
      return { estado: 'erro', codigo: 'item_full' };
    }

    const familyIds = new Set<string>();
    for (const f of alvos) {
      const conf = await portas.confirmar(f.itemExternoId!);
      if (!conf.ok || !conf.familyId) {
        // estado remoto inesperado → linha erro, saga para (nunca retry cego).
        await portas.salvarStatus(id, f.sku, 'erro');
        await pausarTodos(portas, await portas.listar(id), criadosAgora, vistos);
        return { estado: 'erro', codigo: 'estado_remoto_inesperado' };
      }
      await portas.salvarConfirmacao(id, f.sku, {
        familyId: conf.familyId, userProductId: conf.userProductId, permalink: conf.permalink,
      });
      familyIds.add(conf.familyId);
    }
    if (familyIds.size !== 1) {
      // family_id divergente → pausar todos (ação) + marcar todos erro (terminal), nunca ativar.
      await pausarTodos(portas, filhos, criadosAgora, vistos);
      for (const f of alvos) await portas.salvarStatus(id, f.sku, 'erro');
      return { estado: 'erro', codigo: 'familia_up_desagrupada' };
    }

    // 4. ativar todos — grava estado_desejado='ativando' ANTES do 1º PUT de ativação.
    await portas.salvarEstadoDesejado(id, 'ativando');
  } catch (e) {
    await compensar(portas, id, criadosAgora, vistos);
    throw e;
  }
  try {
    for (const f of alvos) {
      await portas.mudarStatus(f.itemExternoId!, 'ativo');
      await portas.salvarStatus(id, f.sku, 'ativo');
    }
  } catch {
    // ativação parcial (não-atômica) → compensação: pausar todos (ação segura) + marcar todos
    // compensacao_pendente (estado terminal intermediário, NUNCA pausado). estado_desejado
    // PERMANECE 'ativando' — o reconciliador de convergência reativa os que faltam.
    await pausarTodos(portas, filhos, criadosAgora, vistos);
    for (const f of alvos) await portas.salvarStatus(id, f.sku, 'compensacao_pendente');
    return { estado: 'compensacao_pendente' };
  }

  // todos ativos confirmados → limpa estado_desejado (fim de "ativando").
  await portas.salvarEstadoDesejado(id, null);
  const finais = await portas.listar(id);
  return { estado: agregarEstado(finais, skusEsperados, false) };
}
