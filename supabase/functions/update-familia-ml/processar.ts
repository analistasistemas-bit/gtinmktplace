// Miolo testável do worker `update-familia-ml` (extraído do Deno.serve). Atualiza UMA família já
// publicada no Mercado Livre. ADR-0088 Fase 2: famílias User Products (com linhas em
// `anuncios_externos_itens`) roteiam para a mini-saga de composição (`atualizarFamiliaUP`) ANTES da
// lógica Legacy de casadas/novas/conn.atualizarAnuncio. O caminho Legacy (incluindo o item-plano de
// 1 variação do ADR-0084, que NÃO tem linhas filhas) fica EXATAMENTE como antes.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { coresDesmarcadasPublicadas, ehFluxoAddVariacao, mensagemCoresDesmarcadas } from '../_shared/update/fluxo-add-variacao.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { resolverConexaoEstrita } from '../_shared/canais/conexao.ts';
import type { ChannelConnector } from '../_shared/canais/contrato.ts';
import { recusaDefinitiva } from '../_shared/canais/mapeamento.ts';
import { enfileirarVinculacaoCatalogo, enfileirarSincronizacaoFiscal } from '../_shared/queue.ts';
import type { FaixaAtacado } from '../_shared/ml/atacado.ts';
import { espelharAnuncioExterno } from '../_shared/anuncios/espelhar.ts';
import { decidirRetryTransitorio, mensagemErroFotoRecuperavel } from '../_shared/publicacao/retry.ts';
import { ehCorIndefinida } from '../_shared/cor/indefinida.ts';
import { precoAConfirmar } from '../_shared/preco/preco-confirmado.ts';
import { garantirPrecoUniforme } from '../_shared/preco/grupos.ts';
import { exigirFiscalCompletoSePreciso } from '../_shared/fiscal/gate.ts';
import {
  atualizarFamiliaUP, type AtualizarFamiliaUPArgs, type ResultadoAtualizarUP,
} from '../_shared/user-products/atualizar-familia-up.ts';
import { gravarAposEscrita, PRAZO_ANTES_DO_PUT_MS, PRAZO_GRAVACAO_MS } from '../_shared/publicacao/prazo.ts';
import { EMBED_MODULOS, kitLigado, skusParticipantes } from '../_shared/kit-variacao/politica.ts';
import {
  adotarFamiliaMigrada, type PortasAdocao, type EntradaAdocao, type ResultadoAdocao,
} from '../_shared/user-products/adotar-familia-migrada.ts';
import { criarPortasAdocao, criarPortasRevinculo } from '../_shared/user-products/portas-supabase.ts';
import {
  descobrirFamiliaUP, type CriteriosDescoberta, type ResultadoDescoberta,
} from '../_shared/ml/descobrir-familia-up.ts';
import type { FetchLike } from '../_shared/ml/buscar-item.ts';
import { talvezFinalizarLote } from '../_shared/lote/finalizar.ts';
import { aplicarEstoqueDerivado } from '../_shared/estoque/kit.ts';
import { notificarCategoria } from '../_shared/notificacoes/config.ts';
import { montarMensagemFamiliaSemItem } from '../_shared/notificacoes/estoque.ts';
import { motivoMigracaoPxvEmCurso } from '../_shared/user-products/guard-migracao-pxv.ts';
import { exigirSemReajusteAtivo } from '../_shared/publicacao/guard-reajuste.ts';
import { marcaParaUpdate } from '../_shared/categoria/marca-org.ts';
import { baseTemFullML } from '../_shared/ml/base-full.ts';
import { AVISO_ESTOQUE_FULL, MSG_FULL_OPERADOR } from '../_shared/ml/full.ts';
import {
  agendarConfirmacao, itemConfirmarLegacy, registrarConfirmacao, type ItemConfirmar,
} from '../_shared/confirmacao/registrar.ts';
import {
  controleTrava, devolverEscritaAdiada, encerrarEscritaAdiada, reservarEscrita,
} from '../_shared/ml/trava-item.ts';

const CANAL = 'mercado_livre';

// Incidente 17/12/2026 (banco saturado, edge morta em 150 s): o PUT de estoque é absoluto e não idempotente, então a
// QStash só pode repetir o job ANTES dele. Orçamento (prazos e gravação pós-escrita) em `_shared/publicacao/prazo.ts`.

/** `adiada_id`: job reenfileirado de `ml_escritas_adiadas` (ADR-0201). `acordar`: mensagem de acordar (index.ts). */
export interface Job { familia_id: string; lote_id: string; somenteEstoque?: boolean; adiada_id?: string; acordar?: boolean }

export type ResultadoProcessar =
  | { tipo: 'familia_inexistente' }
  | { tipo: 'skip'; status: string }
  // semStatus: escreveu no ML e o desfecho não gravou (ou passou do prazo de gravação) — responde já, sem mais consultas.
  | { tipo: 'ok'; itemExternoId: string; novas: number; semStatus?: true }
  | { tipo: 'erro'; mensagem: string; semStatus?: true }
  | { tipo: 'retry'; mensagem: string }
  /** ADR-0201: item travado por outra escrita (galeria/outro importador); adiamento gravado, família segue publicando. */
  | { tipo: 'adiado' };

export interface ProcessarDeps {
  admin: SupabaseClient;
  conn: ChannelConnector;
  /** Injetáveis em teste; produção usa os reais. */
  atualizarUP?: (args: AtualizarFamiliaUPArgs) => Promise<ResultadoAtualizarUP>;
  /** ADR-0104: adoção de família migrada pelo ML para User Products. */
  adotarUP?: (portas: PortasAdocao, entrada: EntradaAdocao) => Promise<ResultadoAdocao>;
  /** ADR-0105: descoberta da família UP que substituiu um anúncio Legacy dissolvido. */
  descobrirUP?: (fetchLike: FetchLike, crit: CriteriosDescoberta) => Promise<ResultadoDescoberta>;
  finalizarLote?: (loteId: string) => Promise<void>;
  /** ADR-0201: claim da linha adiada + trava escritor (adiamento em conflito). */
  reservar?: typeof reservarEscrita;
  /** ADR-0223: base do kit vinculado no Full. */
  baseTemFull?: (orgId: string, baseCodigoPai: string) => Promise<boolean | 'erro'>;
  /** Relógio (ms) do prazo interno; injetável em teste. */
  agora?: () => number;
  /** Pausa entre as repetições da gravação pós-PUT; injetável em teste. */
  esperar?: (ms: number) => Promise<void>;
}
/** `inicio`: relógio (ms) do começo da mensagem (index.ts); sem ele, o começo do processamento. */
export interface ProcessarOpts { tentativas: number; inicio?: number }

interface Relogio { prazoEstourado: () => boolean; podeGravar: () => boolean }

/** ADR-0129 D-11: texto do sino de notificação ao concluir (sucesso) ou errar o UPDATE do lote
 * "Adicionar variação". `erro` (se informado) entra entre parênteses na mensagem de falha. */
export function mensagemNotificacaoAddVariacao(
  resultado: 'sucesso' | 'erro', nomePai: string, erro?: string,
): string {
  if (resultado === 'sucesso') return `Variações adicionadas: "${nomePai}" atualizado no Mercado Livre.`;
  return `Variações adicionadas: falha ao atualizar "${nomePai}" no Mercado Livre${erro ? ` (${erro})` : ''}.`;
}

/** ADR-0129 D-11 — só o fluxo "adicionar variação" (lote origem='manual' + família
 * operacao='UPDATE') dispara o sino; reposição por planilha continua silenciosa como sempre foi.
 * Best-effort: chamado de dentro de um try/catch, nunca deve derrubar o worker. */
async function notificarConclusaoAddVariacao(
  admin: SupabaseClient, job: Job, resultado: Extract<ResultadoProcessar, { tipo: 'ok' } | { tipo: 'erro' }>,
): Promise<void> {
  const { data: familia } = await admin.from('familias')
    .select('operacao, nome_pai, org_id').eq('id', job.familia_id).maybeSingle();
  if (!familia || familia.operacao !== 'UPDATE') return;
  const { data: lote } = await admin.from('lotes').select('origem').eq('id', job.lote_id).maybeSingle();
  if (lote?.origem !== 'manual') return;
  const texto = resultado.tipo === 'ok'
    ? mensagemNotificacaoAddVariacao('sucesso', String(familia.nome_pai))
    : mensagemNotificacaoAddVariacao('erro', String(familia.nome_pai), resultado.mensagem);
  await notificarCategoria(admin, familia.org_id as string, 'integracao', texto);
}

/** Ponto único de entrada: roda o UPDATE (Legacy ou UP) e, no desfecho final (ok/erro), dispara o
 * sino do ADR-0129 D-11 quando elegível — cobre os dois caminhos (Legacy e mini-saga UP) sem
 * duplicar a checagem de elegibilidade em cada `return` interno. */
export async function processarAtualizacaoFamilia(deps: ProcessarDeps, job: Job, opts: ProcessarOpts): Promise<ResultadoProcessar> {
  const agora = deps.agora ?? Date.now;
  const inicio = opts.inicio ?? agora();
  const relogio: Relogio = {
    prazoEstourado: () => agora() - inicio > PRAZO_ANTES_DO_PUT_MS,
    podeGravar: () => agora() - inicio < PRAZO_GRAVACAO_MS,
  };
  const adiada: { posse: string | null } = { posse: null };
  const resultado = await executarAtualizacaoFamilia(deps, job, opts, adiada, relogio);
  // ADR-0201: a linha adiada assumida só some depois do desfecho persistido; retry a devolve para a próxima entrega.
  // Rodada 4 (17/12): desfecho não gravado ou passado o corte (semStatus) não toca na linha — nenhuma consulta depois do
  // corte; o despachante a encerra (família já fora de `publicando` → concluída; ainda `publicando` → erro "confira").
  if (job.adiada_id && adiada.posse) {
    if (resultado.tipo === 'retry') await devolverEscritaAdiada(deps.admin, job.adiada_id, adiada.posse);
    else if ((resultado.tipo === 'ok' || resultado.tipo === 'erro') && !resultado.semStatus) {
      await encerrarEscritaAdiada(deps.admin, job.adiada_id, adiada.posse);
    }
  }
  // Rodada 3 (17/12): desfecho não gravado ou passado o prazo de gravação → responde já (sem o sino nem leituras).
  if ((resultado.tipo === 'ok' || resultado.tipo === 'erro') && !resultado.semStatus && relogio.podeGravar()) {
    try {
      await notificarConclusaoAddVariacao(deps.admin, job, resultado);
    } catch (e) {
      console.error('notificação (add-variação) falhou:', e instanceof Error ? e.message : String(e));
    }
  }
  return resultado;
}

async function executarAtualizacaoFamilia(
  deps: ProcessarDeps, job: Job, opts: ProcessarOpts, adiada: { posse: string | null }, relogio: Relogio,
): Promise<ResultadoProcessar> {
  const { admin, conn } = deps;
  const atualizarUP = deps.atualizarUP ?? atualizarFamiliaUP;
  const adotar = deps.adotarUP ?? adotarFamiliaMigrada;
  const descobrir = deps.descobrirUP ?? descobrirFamiliaUP;
  const finalizarLote = deps.finalizarLote ?? ((loteId: string) => talvezFinalizarLote(admin, loteId));
  const { tentativas } = opts;
  const { prazoEstourado, podeGravar } = relogio;

  // ADR-0200: o módulo da org vem embutido (sem consulta nova); `atualizarFamiliaUP` lê o mesmo embed.
  // Incidente 17/12: erro de leitura (ex.: statement timeout) nunca é "não encontrada" — nada foi escrito, retry.
  const { data: familia, error: familiaErr } = await admin.from('familias')
    .select(`*, ${EMBED_MODULOS}`).eq('id', job.familia_id).maybeSingle();
  if (familiaErr) return { tipo: 'retry', mensagem: `ler família ${job.familia_id}: ${familiaErr.message}` };
  if (!familia) return { tipo: 'familia_inexistente' };

  let conexao: Awaited<ReturnType<typeof resolverConexaoEstrita>>;
  try {
    conexao = await resolverConexaoEstrita(admin, familia.org_id, 'mercado_livre');
  } catch (e) {
    return { tipo: 'retry', mensagem: (e as Error).message };
  }

  // Idempotência: só processa o claim ativo ('publicando'). Re-entrega do QStash após
  // o lote já ter sido finalizado (status 'publicado'/'erro') é ignorada sem reprocessar.
  if (familia.status !== 'publicando') {
    return { tipo: 'skip', status: familia.status };
  }

  // Rodada 3 (17/12): o token é lido UMA vez por mensagem, antes de qualquer envio — nenhuma leitura de banco sem
  // limite (token.ts usa o cliente comum) entre os PUTs. Renovado com folga de 5 min, vale a mensagem inteira (150 s).
  // Falha aqui: nada foi escrito. Transitória (banco/rede/5xx) → retry; definitiva (token morto, invalid_grant 400/401)
  // → `erro` já na 1ª tentativa (rodada 4: retry só queimaria a fila serial). Sem gravar o erro, retry.
  let token: string | null = null;
  if (conexao) {
    try { token = await getValidAccessTokenConexao(conexao); }
    catch (e) {
      const mensagem = `token do Mercado Livre: ${(e as Error).message}`;
      if (decidirRetryTransitorio(e, tentativas) === 'retentar') return { tipo: 'retry', mensagem };
      const { error } = await admin.from('familias').update({ status: 'erro', erro_mensagem: mensagem }).eq('id', job.familia_id);
      if (error) return { tipo: 'retry', mensagem };
      await finalizarLote(job.lote_id);
      return { tipo: 'erro', mensagem };
    }
  }
  const ctx = {
    getToken: () => token != null
      ? Promise.resolve(token)
      : Promise.reject(new Error('Organização sem conexão com o Mercado Livre')),
  };

  // Caches de foto efêmeros subidos NESTE attempt: se a publicação falhar, são limpos
  // no catch para o retry re-subir (upload de foto não anexado a um item expira no ML
  // → "Picture id ... does not exist" no retry). Declarados fora do try p/ visibilidade no catch.
  let capa2SubidaAgora = false;
  let capa3SubidaAgora = false;
  // ADR-0135: decide o enqueue do push fiscal pós-atualização (caminho de sucesso do UPDATE).
  let fiscalAtivo = false;
  // ADR-0201: trava de escrita do item (null = dispensado ou ainda não adquirida).
  let trava: ReturnType<typeof controleTrava> | null = null;
  // Incidente 17/12: o ML já foi escrito (PUT ok ou saga UP concluída). Daqui em diante nada devolve retry.
  let escreveuNoML = false;
  // PUT liberado sem resposta definitiva (timeout/rede/5xx/408): a trava não é solta (vence sozinha). 429 é recusa.
  let putAmbiguo = false;

  try {
    // ADR-0135 D-7: mesmo gate do publish, antes de QUALQUER escrita no ML. `somenteEstoque`
    // NÃO passa por aqui — reposição de estoque e preço não são bloqueadas pela pendência
    // fiscal (spec §5.1). Dentro do try (não logo após montar `ctx`) para que o throw caia no
    // catch existente da função e grave `erro_mensagem` (mesmo caminho LOUD do publish).
    if (!job.somenteEstoque) {
      fiscalAtivo = await exigirFiscalCompletoSePreciso(admin, familia);
    }

    if (!familia.ml_item_id) {
      const err = new Error('Família UPDATE sem ml_item_id herdado (400)') as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    // ADR-0161 (J8): migração "preço por variação" em curso → recusa DEFINITIVA, antes do GET.
    //
    // O guard remoto do ADR-0160 (`MIGRACAO_EM_ANDAMENTO`) é retentável de propósito: ele descobre a
    // migração pela tag do ML e a espera terminar. Mas quando o próprio app disparou a migração, ele
    // já sabe — e deixar o job seguir queimaria ~10 tentativas de 30 s na fila serial da org, para
    // terminar em `erro` com as fotos das cores novas zeradas pelo catch.
    const motivoMigracao = await motivoMigracaoPxvEmCurso(
      admin, familia.org_id as string, familia.codigo_pai as string,
    );
    if (motivoMigracao) {
      const err = new Error(`${motivoMigracao} (400)`) as Error & { status?: number };
      err.status = 400;
      throw err;
    }
    // Spec reajuste C2: reajuste de preço em massa ativo → 400 definitivo (erro de consulta retenta).
    await exigirSemReajusteAtivo(admin, familia.org_id as string, familia.codigo_pai as string);

    // ADR-0223 §5: kit vinculado com base no Full para inteiro (o saldo derivado é a reserva que fica em casa).
    // Mesma trava do publish; leitura que falha não presume "fora do Full": 503 retentável.
    if (familia.kit_base_codigo_pai && familia.kit_multiplicador) {
      const baseFull = await (deps.baseTemFull ?? ((o, b) => baseTemFullML(admin, o, b, ctx.getToken)))(
        familia.org_id as string, familia.kit_base_codigo_pai as string,
      );
      if (baseFull === 'erro') {
        throw Object.assign(new Error('Não foi possível confirmar se a base do kit está no Full. Tente de novo em instantes.'),
          { status: 503 });
      }
      if (baseFull) throw Object.assign(new Error(MSG_FULL_OPERADOR), { status: 400 });
    }

    // Cores incluídas: casadas (têm ml_variation_id) repõem estoque; novas (sem
    // ml_variation_id) são criadas como variação. Excluídas ficam de fora.
    // Uma leitura só, com incluídas E desmarcadas (incidente 12/11/2026): a recusa do Adicionar variação decide
    // sobre a mesma fotografia que a saga recebe. O filtro saiu da consulta e é aplicado logo abaixo.
    const { data: variacoesTodas, error: variacoesErr } = await admin.from('variacoes')
      // ADR-0160: `atacado` por variação entra no select — o caminho UP precisa DETECTAR config
      // por cor para recusar (I7), já que aplica só a config família-level. Sem lê-la, a
      // divergência passaria despercebida.
      // ADR-0166 2026-09-24c: `tamanho` — o SKU novo de grade monta SIZE/SIZE_GRID_ROW_ID próprios.
      .select('codigo, cor, tamanho, estoque, preco_publicacao, preco_editado_pelo_operador, gtin, imagem_path, ml_picture_id, ml_variation_id, peso_gramas, altura_cm, largura_cm, comprimento_cm, atacado, excluida_da_publicacao')
      .eq('familia_id', job.familia_id);
    // Falha de leitura nunca vira "nenhuma cor": lança com a causa (o catch retenta; nada é enviado).
    if (variacoesErr) throw new Error(`ler variações da família ${job.familia_id}: ${variacoesErr.message}`);
    const variacoesDoSelect = (variacoesTodas ?? []).filter((v) => !v.excluida_da_publicacao);
    if (variacoesDoSelect.length === 0) {
      const err = new Error('Nenhuma cor incluída para atualizar (400)') as Error & { status?: number };
      err.status = 400;
      throw err;
    }
    // ADR-0151 D-8: kit vinculado atualiza floor(estoque_base/N), nunca `variacoes.estoque`
    // (que é 0 por construção). Família comum passa intocada. Precisa vir ANTES do split
    // casadas/novas — os dois ramos (existentes/novas) alimentam `desejados` do ML.
    const variacoes = await aplicarEstoqueDerivado(
      admin, familia.org_id as string, familia as never, variacoesDoSelect,
    );

    // ADR-0160: a trava de preço uniforme NÃO mora mais aqui.
    //
    // Ela protegia o colapso do `precoFamilia` (ADR-0078 F2 #1), que é real — mas só existe no
    // caminho LEGACY, onde as N cores dividem um item só e o ML exige preço único. Rodando antes
    // do roteamento, ela barrava também as famílias User Products, em que cada cor é um item
    // próprio com preço próprio: exatamente o que o ML vende como "preço por variação". Agora ela
    // roda dentro do ramo Legacy, imediatamente antes do PUT.
    //
    // Fluxo "Adicionar variação" (ADR-0129): só a cor NOVA vai ao ML; as publicadas entram como
    // no-op. Derivado do lote (`origem='manual'`), não do job, para sobreviver ao "Reenviar" da
    // Revisão, que reenfileira sem payload extra. Subiu para ANTES do roteamento (ADR-0160 I10):
    // era calculado depois do `return rodarUP` e nunca alcançava o caminho UP, onde a saga rodava
    // com somenteEstoque=false e empurrava preço a TODAS as cores vivas — repreçando as irmãs num
    // fluxo que promete tocar só a cor nova.
    const preservarPublicadas = await ehFluxoAddVariacao(admin, job.lote_id);

    // ── ADR-0088 Fase 2: roteamento User Products ────────────────────────────────────────────
    // Família UP tem N itens técnicos em `anuncios_externos_itens` (todas as `variacoes` com
    // ml_variation_id=null). Detecta pela presença dessas linhas (raiz partição 0) e roteia para a
    // mini-saga de composição ANTES da lógica Legacy. Família Legacy (inclusive item-plano-1-variação
    // do ADR-0084, que NÃO tem linhas filhas) segue EXATAMENTE como antes.
    const { data: raizUP, error: raizErr } = await admin.from('anuncios_externos')
      .select('id, titulo, criado_em')
      .eq('org_id', familia.org_id).eq('codigo_pai', familia.codigo_pai).eq('canal', CANAL).eq('particao', 0)
      .maybeSingle();
    // Fail-closed: erro na query de roteamento NUNCA pode virar "não é UP" em silêncio (cairia no
    // Legacy sobre uma família UP e a corromperia). Lança → o catch retenta (mesmo fix de vinculacao.ts).
    if (raizErr) throw new Error(`roteamento UP (raiz): ${raizErr.message}`);

    // Incidente 12/11/2026: no Adicionar variação nenhuma cor pode ser desmarcada — a saga leria a cor fora do
    // conjunto como retirada e a pausaria. Recusa aqui, antes de qualquer upload, GET ou PUT. Leitura que falha
    // lança (o catch retenta ou grava erro; nada é enviado). "Somente estoque" fica de fora: nunca muda composição.
    if (preservarPublicadas && !job.somenteEstoque) {
      const desmarcadas = await coresDesmarcadasPublicadas(admin, variacoesTodas ?? [], (raizUP as { id: string } | null)?.id ?? null);
      if (desmarcadas.length > 0) {
        const mensagem = mensagemCoresDesmarcadas(desmarcadas);
        const { error: errGravar } = await admin.from('familias')
          .update({ status: 'erro', erro_mensagem: mensagem }).eq('id', job.familia_id);
        // Sem o erro gravado a família fica `publicando` e prende o lote: retenta.
        if (errGravar) {
          throw Object.assign(new Error(`gravar erro da família: ${errGravar.message}`), { retentavel: true });
        }
        await finalizarLote(job.lote_id);
        return { tipo: 'erro', mensagem };
      }
    }
    // ADR-0186 — marca própria da org: BRAND = marca da org nos dois caminhos (UP e Legacy).

    // ADR-0195: best-effort, o erro já está gravado na família. A chave evita repetir no sino.
    const avisarSemItem = async (qtdCores: number): Promise<void> => {
      try {
        await notificarCategoria(admin, familia.org_id as string, 'estoque', montarMensagemFamiliaSemItem({
          produto: (familia.nome_pai as string | null) ?? null,
          codigoPai: familia.codigo_pai as string,
          qtdCores,
        }), { chave: `up-sem-item:${job.familia_id}` });
      } catch (e) {
        console.error('aviso de família sem item falhou:', (e as Error).message);
      }
    };

    // ADR-0195: grava o que foi ao ML e agenda a conferência. Não lança; retry que reescreve faz
    // upsert com `enviado_em` novo, e o job desta escrita perde o claim.
    const conferir = async (enviadoEm: string, itens: ItemConfirmar[]): Promise<void> => {
      // Kit: o saldo deriva do produto base e o ledger baixa o SKU base, não o do kit (ADR-0151).
      // Conferir geraria falso alarme a cada venda.
      if (familia.kit_base_codigo_pai) return;
      await registrarConfirmacao(admin, {
        orgId: familia.org_id as string, loteId: job.lote_id, familiaId: job.familia_id,
        codigoPai: familia.codigo_pai as string, enviadoEm, itens,
      });
      await agendarConfirmacao(job.familia_id, enviadoEm);
    };

    // Entrega a família à mini-saga de composição. Usada por DOIS caminhos: o atalho local (linhas
    // filhas já existem) e, depois da adoção, o caminho de família migrada pelo ML (ADR-0104).
    const rodarUP = async (raiz: { id: string; titulo: string | null }): Promise<ResultadoProcessar> => {
      if (!conexao) throw new Error('Organização sem conexão com o Mercado Livre');
      const enviadoEm = new Date().toISOString();
      const r = await atualizarUP({
        admin, conn, ctx, conexao, familia, raiz: raiz as never, variacoes: variacoes as never,
        somenteEstoque: !!job.somenteEstoque, preservarPublicadas, tentativas, marcaProduto: (familia.marca as string | null) ?? null,
        prazoEstourado, podeGravar, esperar: deps.esperar,
      });
      // `retry` da saga segue a regra dela (incompleto/filho ilegível, ADR-0223); ok/erro = desfecho já gravado.
      if (r.estado !== 'retry') escreveuNoML = true;
      // Desfecho não gravado (semStatus) ou passado o prazo de gravação: responde já, sem conferência, lote nem aviso
      // (a varredura ADR-0226 destrava). A edge morta com a família `publicando` faria a QStash repetir a saga.
      if ((r.estado !== 'retry' && r.semStatus) || !podeGravar()) {
        if (r.estado === 'retry') return { tipo: 'retry', mensagem: r.mensagem };
        return r.estado === 'ok'
          ? { tipo: 'ok', itemExternoId: familia.ml_item_id, novas: r.adicionadas, semStatus: true }
          : { tipo: 'erro', mensagem: r.mensagem, semStatus: true };
      }
      // ADR-0223: retry/erro também podem trazer irmãos já escritos (filho ilegível na reposição).
      if (r.enviados) await conferir(enviadoEm, r.enviados);
      if (r.estado === 'retry') return { tipo: 'retry', mensagem: r.mensagem };
      await finalizarLote(job.lote_id);
      if (r.estado === 'ok') {
        // ADR-0135 (fix round 1): rota UP também enfileira — o ML replica fiscal_information
        // para os itens irmãos; falha de enqueue NÃO desfaz o UPDATE (spec §3).
        if (fiscalAtivo) {
          try { await enfileirarSincronizacaoFiscal(job.familia_id); }
          catch (e) { console.error('enfileirar push fiscal falhou:', (e as Error).message); }
        }
        return { tipo: 'ok', itemExternoId: familia.ml_item_id, novas: r.adicionadas };
      }
      if (r.semItem) await avisarSemItem(r.semItem);
      return { tipo: 'erro', mensagem: r.mensagem };
    };

    if (raizUP) {
      const { data: itensUP, error: itensErr } = await admin.from('anuncios_externos_itens')
        .select('id, item_externo_id, retirado').eq('anuncio_externo_id', (raizUP as { id: string }).id);
      if (itensErr) throw new Error(`roteamento UP (itens): ${itensErr.message}`);
      if (itensUP && itensUP.length > 0) {
        // ADR-0195: filhos reservados sem nenhum item real = criação UP que parou no meio. Aqui a
        // família tem anúncio no ar, e "sem ID" não prova que ele é Legacy: nada é escrito. Sem esta
        // trava, somente-estoque terminava `publicado` sem enviar nada, e "Atualizar tudo" criaria
        // todos os itens com o anúncio antigo vendendo.
        // Filho retirado com item também prova família UP real (a saga pode reativá-lo), por isso
        // o `some` olha todos os filhos, não só os vivos.
        const vivos = itensUP.filter((i) => !i.retirado);
        if (vivos.length > 0 && !itensUP.some((i) => i.item_externo_id)) {
          const mensagem = `Criação em User Products pendente: ${vivos.length} cor(es) sem anúncio no `
            + 'Mercado Livre. Nada foi enviado. Este produto precisa de correção manual antes de atualizar.';
          const { error: errGravar } = await admin.from('familias')
            .update({ status: 'erro', erro_mensagem: mensagem }).eq('id', job.familia_id);
          // Sem o erro gravado a família fica `publicando` e prende o lote: retenta.
          if (errGravar) {
            throw Object.assign(new Error(`gravar erro da família: ${errGravar.message}`), { retentavel: true });
          }
          await finalizarLote(job.lote_id);
          await avisarSemItem(vivos.length);
          return { tipo: 'erro', mensagem };
        }
        return await rodarUP(raizUP as { id: string; titulo: string | null });
      }
    }

    const casadas = variacoes.filter((v) => v.ml_variation_id);
    const novas = variacoes.filter((v) => !v.ml_variation_id);
    // C2 (auditoria fiscal 19/10): "somente estoque" sem cor nova segue sem gate (spec §5.1), mas
    // cor nova CRIA variação no ML — mesmo gate do publish e push fiscal pós-UPDATE (:574).
    if (job.somenteEstoque && novas.length > 0) {
      fiscalAtivo = await exigirFiscalCompletoSePreciso(admin, familia);
    }

    // ADR-0201: trava de escrita por MLB ANTES de qualquer upload/GET/PUT deste item. Dispensado só o que não muda
    // fotos nem variações: somente estoque sem cor nova (ensaio da Task 1 (h)). Conflito → adia sem escrever (200).
    if (!(job.somenteEstoque && novas.length === 0)) {
      let reserva: Awaited<ReturnType<typeof reservarEscrita>>;
      try {
        reserva = await (deps.reservar ?? reservarEscrita)(admin, {
          orgId: familia.org_id as string, familiaId: job.familia_id, loteId: job.lote_id, endpoint: 'update-familia-ml',
          itens: [familia.ml_item_id as string], job: job as unknown as Record<string, unknown>, adiadaId: job.adiada_id,
        });
      } catch (e) {
        // Adiamento não gravado: 5xx e a mensagem original repete (nunca o catch genérico, que gravaria erro).
        return { tipo: 'retry', mensagem: (e as Error).message };
      }
      if (reserva.tipo === 'assumida') return { tipo: 'skip', status: 'adiada_assumida' };
      if (reserva.tipo === 'adiada') return { tipo: 'adiado' };
      adiada.posse = reserva.posseAdiada;
      trava = controleTrava(admin, familia.org_id as string, [familia.ml_item_id as string], reserva.dono);
    }

    const BUCKET = 'imagens';
    const TTL_SIGNED = 60 * 60 * 2;
    const signed = async (path: string): Promise<string> => {
      const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(path, TTL_SIGNED);
      if (error || !data) throw new Error(`Signed URL falhou para ${path}`);
      return data.signedUrl;
    };

    // Sobe a foto das cores novas (idempotente via ml_picture_id).
    const novasComFoto: Array<typeof novas[number] & { ml_picture_id: string | null }> = [];
    for (const v of novas) {
      let picId = v.ml_picture_id as string | null;
      if (!picId && v.imagem_path) {
        picId = await conn.subirFoto(ctx, await signed(v.imagem_path));
        await admin.from('variacoes').update({ ml_picture_id: picId }).eq('familia_id', job.familia_id).eq('codigo', v.codigo);
      }
      novasComFoto.push({ ...v, ml_picture_id: picId });
    }

    let capa2Pic = (familia.capa2_ml_picture_id as string | null) ?? null;
    if (!capa2Pic && familia.capa2_storage_path) {
      capa2Pic = await conn.subirFoto(ctx, await signed(familia.capa2_storage_path as string));
      await admin.from('familias').update({ capa2_ml_picture_id: capa2Pic }).eq('id', job.familia_id);
      capa2SubidaAgora = true;
    }

    let capa3Pic = (familia.capa3_ml_picture_id as string | null) ?? null;
    if (!capa3Pic && familia.capa3_storage_path) {
      capa3Pic = await conn.subirFoto(ctx, await signed(familia.capa3_storage_path as string));
      await admin.from('familias').update({ capa3_ml_picture_id: capa3Pic }).eq('id', job.familia_id);
      capa3SubidaAgora = true;
    }

    // Preço de publicação da família (todas as cores incluídas compartilham o mesmo).
    // Propagado a TODAS as variações existentes (adendo ADR-0016): o ML exige preço
    // único entre variações e o operador quer que a alteração de preço alcance a
    // família já publicada. Idempotente quando o preço não mudou.
    const precoFamiliaRaw = variacoes.find((v) => v.preco_publicacao != null)?.preco_publicacao;
    const precoFamilia = precoFamiliaRaw != null ? Number(precoFamiliaRaw) : null;
    // ADR-0016 (adendo 2026-06-05): sincroniza só o BRAND no UPDATE a partir do fornecedor,
    // preservando os demais atributos. Sem fornecedor → não envia (não sobrescreve com "Avil").
    // ADR-0018: também sincroniza dimensões/peso (SELLER_PACKAGE_*) da variação representativa
    // (principal, ou 1ª) — inválido → omite (ML mantém o que tiver). Corrige frete pós-publicação.
    // ADR-0186: org com marca própria manda sempre a marca da org, mesmo sem fornecedor.
    const marca = marcaParaUpdate(familia as { marca?: string | null; fornecedor?: string | null });
    const repUpd = variacoes.find((v) => v.codigo === familia.variacao_principal_codigo) ?? variacoes[0];
    const dimensoesUpd = repUpd ? {
      altura_cm: repUpd.altura_cm != null ? Number(repUpd.altura_cm) : null,
      largura_cm: repUpd.largura_cm != null ? Number(repUpd.largura_cm) : null,
      comprimento_cm: repUpd.comprimento_cm != null ? Number(repUpd.comprimento_cm) : null,
      peso_gramas: repUpd.peso_gramas != null ? Number(repUpd.peso_gramas) : null,
    } : null;
    // Kit vinculado (ADR-0151, bug MLB7585283770): NET_WEIGHT é atributo de categoria
    // diferente de SELLER_PACKAGE_WEIGHT acima — sem isto ficaria desatualizado mesmo com o
    // frete já corrigido. `peso_gramas` do kit já É base×N (`montarVariacaoKit`, aproximação:
    // peso de PACOTE usado como peso líquido), então basta reenviar o valor que já está certo
    // — nada de multiplicar de novo aqui. Só reenvia se a base já tinha o atributo (mesmo
    // guard "nunca inventa" do CREATE, `aplicarKitNosAtributos`) — categoria que não usa
    // NET_WEIGHT não deve ganhá-lo aqui.
    const atributosMlFamilia = (familia.atributos_ml as { id?: string }[] | null) ?? [];
    const baseTinhaNetWeight = atributosMlFamilia.some((a) => a?.id === 'NET_WEIGHT');
    const pesoLiquidoKitGramas =
      familia.kit_multiplicador != null && baseTinhaNetWeight && dimensoesUpd?.peso_gramas != null
        ? dimensoesUpd.peso_gramas
        : null;

    // ADR-0160 — a trava de preço uniforme, agora no lugar certo: ramo LEGACY, imediatamente antes
    // do PUT. Aqui as N cores dividem UM item do ML, `precoFamilia` é propagado a todas
    // (`montarVariacoesUpdate`) e o canal recusa variações com preços diferentes
    // ("Found different prices in variations"). A divergência tem que virar split por faixa.
    //
    // Em "somente estoque" nenhum preço é empurrado (ADR-0078 F2 #3), então divergência recalculada
    // é inócua e não bloqueia — invariante preservado do desenho anterior.
    if (!job.somenteEstoque) garantirPrecoUniforme(variacoes, 'UPDATE');

    // O conector encapsula o GET estado → montar variações/novas → PUT → refetch → casar
    // (reenviar TODAS as variações: o ML deleta as omitidas; comuns capa2/capa3 aplicadas a
    // todas; foto da cor nova também em item.pictures). Não lança: erro vira ResultadoCanal.
    const enviadoEm = new Date().toISOString();
    // ADR-0200: quantidade de SKU de kit com variação só a saga escreve. Falha de leitura lança antes do PUT.
    const skusSemQuantidade = [...await skusParticipantes(
      admin, familia.org_id as string, [...casadas, ...novasComFoto].map((v) => v.codigo as string), kitLigado(familia),
    )];
    // Gancho chamado pelo conector imediatamente antes do PUT, também sem trava (somente estoque). O prazo vem
    // antes da trava: barrado aqui, a trava não é estendida e o `resolver` abaixo a solta.
    let prazoBarrouPut = false;
    // Revisão Fable (17/12): `true` aqui = o PUT vai sair. Vale também sem trava (somente estoque).
    let putLiberado = false;
    const antesDoPut = async (): Promise<boolean> => {
      if (prazoEstourado()) { prazoBarrouPut = true; return false; }
      const ok = trava ? await trava.antesDoPut() : true;
      if (ok) putLiberado = true;
      return ok;
    };
    const res = await conn.atualizarAnuncio(ctx, {
      itemExternoId: familia.ml_item_id,
      existentes: casadas.map((v) => ({ sku: v.codigo, estoque: v.estoque, cor: v.cor })),
      novas: novasComFoto.map((v) => ({
        sku: v.codigo, cor: v.cor, estoque: v.estoque,
        preco: v.preco_publicacao, gtin: v.gtin, fotoId: v.ml_picture_id,
      })),
      capaFotoId: (familia.capa_ml_picture_id as string | null) ?? null,
      capa2FotoId: capa2Pic,
      capa3FotoId: capa3Pic,
      categoriaId: familia.categoria_ml_id as string | null,
      marca,
      dimensoes: dimensoesUpd,
      pesoLiquidoGramas: pesoLiquidoKitGramas,
      precoFamilia,
      somenteEstoque: job.somenteEstoque,
      preservarPublicadas,
      skusSemQuantidade,
      antesDoPut,
    });
    // Revisão Fable (17/12): liberado o PUT, só um 4xx respondido (fora 408; 429 incluso) prova que nada foi escrito.
    // Timeout, rede, 5xx e 408 contam como escrito: o desfecho é `erro` "confira no ML", nunca retry (repetiria o PUT).
    putAmbiguo = !res.ok && (res.erro?.putSaiu === true || (putLiberado && !recusaDefinitiva(res.erro?.status)));
    if (res.ok || putAmbiguo) escreveuNoML = true;
    // Solta só com resposta definitiva (ou se nenhum PUT saiu); timeout/5xx mantém a trava até vencer. No sucesso, só
    // depois de gravar o desfecho (incidente 17/12: nenhuma consulta entre o PUT e o `publicado`).
    if (!res.ok) await trava?.resolver({ ok: false, status: res.erro?.status });
    if (prazoBarrouPut) {
      return { tipo: 'retry', mensagem: 'Prazo interno do worker esgotado antes do envio ao Mercado Livre; nada foi enviado.' };
    }
    if (!res.ok) {
      const e = res.erro!;
      // ── ADR-0104: o GET ao vivo revelou que o ML migrou esta família para User Products ───────
      // Ela foi publicada como Legacy, então não tem linhas filhas locais e o atalho de roteamento
      // lá em cima não a enxergou. Adota os itens irmãos por SKU (SÓ leitura remota) e entrega à
      // saga UP no MESMO attempt — sem pedir nada ao operador.
      if (e.codigo === 'MIGRADO_PARA_UP') {
        if (!conexao?.contaExternaId) throw new Error('Organização sem conexão com o Mercado Livre');
        // ── ADR-0105: o ML DISSOLVEU a família (fechou o item Legacy e criou N itens novos) ──────
        // Não há family_id/family_name no item morto e os irmãos não têm SKU: descobre a família
        // pelo título e casa cada SKU pela COR (dados autorais do ML dos dois lados). A adoção em
        // si — validações, tudo-ou-nada, RPC — é a mesma do ADR-0104.
        const dissolvido = e.up?.dissolvido;
        const comum = {
          admin, getToken: ctx.getToken, orgId: familia.org_id, userId: familia.user_id,
          familiaId: job.familia_id, codigoPai: familia.codigo_pai,
          mlItemIdAntigo: familia.ml_item_id as string,
        };

        let portas: PortasAdocao;
        let familyName: string;

        if (dissolvido) {
          const descoberta = await descobrir(
            (url, init) => fetch(url, init as RequestInit) as unknown as ReturnType<FetchLike>,
            {
              getToken: ctx.getToken,
              sellerId: conexao.contaExternaId,
              titulo: dissolvido.titulo ?? '',
              categoriaId: dissolvido.categoriaId ?? '',
              itemMortoId: familia.ml_item_id,
            },
          );
          // Nenhuma família sucessora → o anúncio foi mesmo encerrado. Lança a mensagem ORIGINAL
          // do guard de anúncio morto (lote #45), palavra por palavra: nada mudou para esse caso.
          if (descoberta.tipo === 'nenhuma') {
            const err = new Error(dissolvido.motivoFallback) as Error & { status?: number };
            err.status = 400;
            throw err;
          }
          if (descoberta.tipo === 'truncada') {
            const err = new Error(
              `Anúncio encerrado e a busca no Mercado Livre não cobriu todos os anúncios `
              + `(${descoberta.observados} de ${descoberta.total}) — um conjunto parcial poderia `
              + 'apontar para a família errada. Nada foi alterado. (400)',
            ) as Error & { status?: number };
            err.status = 400;
            throw err;
          }
          if (descoberta.tipo === 'ambigua') {
            const err = new Error(
              `Anúncio encerrado e mais de uma família User Products candidata no Mercado Livre `
              + `(family_id ${descoberta.familyIds.join(', ')}) — não dá para escolher sem adivinhar. `
              + 'Nada foi alterado. Confira no painel do Mercado Livre. (400)',
            ) as Error & { status?: number };
            err.status = 400;
            throw err;
          }
          // SKU → COR (variações do item morto) → irmão. Os dois lados do casamento são dados
          // autorais do ML; `variacoes.cor` do nosso banco NUNCA entra aqui (ADR-0105 §2).
          const itemPorSku = new Map<string, string>();
          for (const [sku, cor] of Object.entries(dissolvido.corPorSku)) {
            const item = descoberta.familia.itemPorCor.get(cor);
            if (item) itemPorSku.set(sku, item);
          }
          familyName = descoberta.familia.familyName;
          portas = criarPortasRevinculo({ ...comum, itemPorSku });
        } else {
          const nome = e.up?.familyName;
          // Sem family_name a busca por SKU não tem como validar os irmãos — nunca adivinha.
          if (!nome) {
            const err = new Error(
              'Anúncio no modelo User Products sem family_name — não é possível localizar as cores '
              + 'automaticamente. Confira o anúncio no painel do Mercado Livre. (400)',
            ) as Error & { status?: number };
            err.status = 400;
            throw err;
          }
          familyName = nome;
          portas = criarPortasAdocao({
            ...comum, sellerId: conexao.contaExternaId,
            categoriaId: familia.categoria_ml_id ?? '', familyName,
          });
        }

        // Adota só as cores JÁ PUBLICADAS (casadas): uma cor genuinamente nova ainda não existe no
        // ML e faria a busca abortar sempre. As novas ficam para a saga de composição criar depois
        // (em "somente estoque" são ignoradas, ADR-0104 §4).
        const adocao = await adotar(portas, {
          skus: casadas.map((v) => v.codigo),
          sellerEsperado: conexao.contaExternaId,
          mlItemIdAtual: familia.ml_item_id,
          familyNameObservado: familyName,
        });
        if (adocao.tipo === 'incompleta') {
          // 400 (definitivo): retentar não muda o estado do ML e ocuparia a fila serial
          // (parallelism=1, ADR-0034) por 10 retries × 30s à toa.
          const err = new Error(`${adocao.mensagem} (400)`) as Error & { status?: number };
          err.status = 400;
          throw err;
        }
        const { data: raizAdotada, error: raizAdotErr } = await admin.from('anuncios_externos')
          .select('id, titulo, criado_em')
          .eq('org_id', familia.org_id).eq('codigo_pai', familia.codigo_pai)
          .eq('canal', CANAL).eq('particao', 0)
          .maybeSingle();
        if (raizAdotErr || !raizAdotada) {
          throw new Error(`adoção UP: raiz não encontrada após adotar (${raizAdotErr?.message ?? 'sem linha'})`);
        }
        return await rodarUP(raizAdotada as { id: string; titulo: string | null });
      }
      const err = new Error(putAmbiguo
        ? 'O Mercado Livre não confirmou o envio: o anúncio pode ter recebido parte ou toda a alteração. Confira o '
          + `anúncio antes de clicar em Reenviar. (${e.mensagemOperador})`
        : e.mensagemOperador);
      // Repassa status + retentavel p/ o catch: 5xx/429 ou foto ainda propagando → retenta.
      (err as { status?: number }).status = e.status;
      (err as { retentavel?: boolean }).retentavel = e.retentavel;
      throw err;
    }

    // Casa o ml_variation_id das cores novas (idempotente). variacoesExternas: sku → id externo.
    // Incidente 16/12: a gravação é checada (repete só ela). Sem o vínculo gravado, o próximo UPDATE criaria a cor de novo.
    const persistidas = new Set<string>();
    const vinculoNaoGravado: string[] = [];
    for (const [codigo, variationId] of Object.entries(res.valor!.variacoesExternas)) {
      if (novasComFoto.some((v) => v.codigo === codigo)) {
        const gravou = await gravarAposEscrita(() => admin.from('variacoes').update({ ml_variation_id: variationId })
          .eq('familia_id', job.familia_id).eq('codigo', codigo), `ml_variation_id ${codigo}`, deps.esperar, podeGravar);
        if (gravou) persistidas.add(codigo);
        else vinculoNaoGravado.push(codigo);
      }
    }
    if (vinculoNaoGravado.length > 0) {
      throw Object.assign(new Error(`As cores novas ${vinculoNaoGravado.join(', ')} foram criadas no Mercado Livre, mas o vínculo `
        + 'não foi gravado no banco. Confira o anúncio no ML antes de republicar para não duplicar (400)'), { status: 400 });
    }
    // Se ainda assim alguma cor nova não tem vínculo, NÃO marca publicado (evita duplicar
    // no próximo UPDATE). Falha explícita para o operador conferir antes de republicar.
    const novasSemVinculo = novasComFoto.filter((v) => !persistidas.has(v.codigo));
    if (novasSemVinculo.length > 0) {
      const err = new Error(`ML não vinculou as cores novas ${novasSemVinculo.map((v) => v.codigo).join(', ')} (sem seller_custom_field). Elas podem ter sido criadas no anúncio — confira no ML antes de republicar para não duplicar (400)`) as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    // Incidente 16-17/12: `publicado` logo depois do PUT e do vínculo, checado e repetido (só a gravação). Tudo o que
    // vem depois é best-effort: falha ali não pode virar retry (repetiria o PUT absoluto) nem `erro`.
    const gravouPublicado = await gravarAposEscrita(() => admin.from('familias').update({
      status: 'publicado',
      publicado_em: new Date().toISOString(),
      // ADR-0223: concluiu sem escrever a quantidade (item no Full); a tela mostra o aviso em vez de "atualizado" mudo.
      ...(res.valor!.estoqueNoFull ? { erro_mensagem: AVISO_ESTOQUE_FULL } : {}),
    }).eq('id', job.familia_id), `status publicado (${job.familia_id})`, deps.esperar, podeGravar);
    // Sem gravar, a família fica `publicando`: responde 200 já, sem mais consultas (a varredura ADR-0226 a marca
    // erro; a trava vence sozinha). Gravado, uma reentrega cai no `skip` e o resto não tem pressa.
    if (!gravouPublicado) {
      console.error(`família ${job.familia_id} ficou publicando após o PUT (varredura ADR-0226 destrava)`);
      return { tipo: 'ok', itemExternoId: familia.ml_item_id, novas: novasComFoto.length, semStatus: true };
    }
    // Passou do prazo de gravação: o desfecho já está gravado; responde já (a trava vence sozinha; conferência e efeitos
    // ficam de fora).
    if (!podeGravar()) return { tipo: 'ok', itemExternoId: familia.ml_item_id, novas: novasComFoto.length, semStatus: true };
    await trava?.resolver({ ok: true });

    // ADR-0195: o estoque já foi ao ML; a conferência vale mesmo se algo abaixo falhar.
    const itemConferir = itemConfirmarLegacy(familia.ml_item_id, res.valor!, variacoes);
    if (itemConferir) await conferir(enviadoEm, [itemConferir]);

    try {
      // ADR-0078 F1: grava o preço confirmado por SKU (base do badge "preço alterado"). Só no
      // sucesso do PUT; em "somente estoque" confirma o preço vivo (não o recalculado). Chaveia
      // pelos SKUs que o ML confirmou no anúncio (variacoesExternas) — existentes + novas.
      const confirmado = precoAConfirmar({
        somenteEstoque: !!job.somenteEstoque || preservarPublicadas,
        precoVivo: res.valor!.precoVivo ?? null,
        precoEnviado: precoFamilia,
      });
      if (confirmado != null) {
        await admin.from('variacoes')
          .update({ preco_publicado_ml: confirmado })
          .eq('familia_id', job.familia_id)
          .in('codigo', Object.keys(res.valor!.variacoesExternas));
      }

      // Sincroniza a descrição do anúncio (ADR-0016 adendo 2026-06-07): cor nova (seção de cores
      // muda) ou descrição corrigida/regenerada (texto muda). Reposição pura → não reenvia. O
      // conector resolve contra a descrição ao vivo e devolve a nova a persistir (ou null).
      if (familia.descricao_ml) {
        // Exclui cor indefinida ('Outra' do Vision, ADR-0044/lote #31) — não é cor real,
        // não pode entrar na lista de cores da descrição (mesmo guard do CREATE).
        const cores = [...new Set(variacoes.map((v) => v.cor).filter((c): c is string => !ehCorIndefinida(c)))];
        const nova = await conn.sincronizarDescricao(ctx, familia.ml_item_id, familia.descricao_ml as string, cores);
        if (nova) {
          await admin.from('familias').update({ descricao_ml: nova }).eq('id', job.familia_id);
        }
      }

      // Atacado (PxQ): sincroniza com o preço atual. Com faixas → reaplica; sem faixas mas já
      // aplicado antes → limpa (envia só a base). Best-effort, não derruba o update.
      // Base do PxQ = precoFamilia (cores incluídas compartilham o mesmo preço, ADR-0041).
      // ADR-0078 F1: em "somente estoque" NÃO reaplica — aplicarAtacado recalcula amount a partir
      // de precoFamilia, empurrando B2B a um preço que o operador escolheu NÃO publicar. O PxQ vivo
      // no ML é preservado (coerente com não mexer em preço).
      // ADR-0129 adendo 18/12: no Adicionar variação também — a base seria o preço LOCAL, defasado; o
      // PxQ do Legacy é do item, e a cor nova herda as faixas vivas.
      if (!job.somenteEstoque && !preservarPublicadas) {
        try {
          const faixasAtacado = Array.isArray(familia.atacado) ? (familia.atacado as FaixaAtacado[]) : [];
          const jaAplicado = familia.atacado_status === 'aplicado';
          const aplicandoFaixas = faixasAtacado.length > 0;
          if (aplicandoFaixas || jaAplicado) {
            if (aplicandoFaixas && precoFamilia == null) {
              const m = 'Atacado sem preço-base: sem preço novo nem preço vivo conhecido';
              await admin.from('familias').update({ atacado_status: 'erro', atacado_erro: m }).eq('id', job.familia_id);
            } else {
              // Limpar (faixas vazias) não precisa de preço-base real: montarFaixasPxQ ignora
              // precoBase quando faixas=[] (o POST vira {prices:[]} de qualquer forma).
              try {
                await conn.aplicarAtacado(ctx, familia.ml_item_id, precoFamilia ?? 0, faixasAtacado);
                await admin.from('familias')
                  .update({ atacado_status: aplicandoFaixas ? 'aplicado' : null, atacado_erro: null })
                  .eq('id', job.familia_id);
              } catch (e) {
                const m = e instanceof Error ? e.message : String(e);
                console.error(`atacado (update) falhou para ${familia.ml_item_id}:`, m);
                await admin.from('familias').update({ atacado_status: 'erro', atacado_erro: m }).eq('id', job.familia_id);
              }
            }
          }
        } catch (e) {
          console.error('atacado (bloco update) falhou inesperadamente:', e instanceof Error ? e.message : String(e));
        }
      }

      // Catálogo (ADR-0021): reconcilia o vínculo das cores de forma DEFERIDA (mesmo motivo do
      // CREATE: a elegibilidade de cor nova leva minutos). Enfileira o job com delay/retry;
      // variações já vinculadas são puladas (idempotente). Best-effort.
      try {
        await enfileirarVinculacaoCatalogo(job.familia_id);
      } catch (e) {
        console.error(`enfileirar catálogo (update) falhou para ${familia.ml_item_id}:`, e);
      }

      // E2 (ADR-0025): espelha o estado atualizado em anuncios_externos (best-effort).
      const { data: varsEspelho } = await admin.from('variacoes')
        .select('codigo, ml_variation_id, catalog_product_id, catalog_listing_id, catalog_status')
        .eq('familia_id', job.familia_id);
      await espelharAnuncioExterno(admin, {
        user_id: familia.user_id,
        org_id: familia.org_id,
        codigo_pai: familia.codigo_pai,
        ml_item_id: familia.ml_item_id,
        ml_permalink: familia.ml_permalink ?? null,
        publicado_em: new Date().toISOString(),
      }, varsEspelho ?? []);

      // ADR-0135: push fiscal pós-atualização. Falha de enqueue NÃO desfaz o UPDATE (spec §3).
      if (fiscalAtivo) {
        try { await enfileirarSincronizacaoFiscal(job.familia_id); }
        catch (e) { console.error('enfileirar push fiscal falhou:', (e as Error).message); }
      }
    } catch (e) {
      console.error(`pós-PUT best-effort falhou (${job.familia_id}):`, e instanceof Error ? e.message : String(e));
    }

    await finalizarLote(job.lote_id);
    return { tipo: 'ok', itemExternoId: familia.ml_item_id, novas: novasComFoto.length };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (escreveuNoML) {
      // Incidente 17/12: depois da escrita no ML, nunca retry (reenviaria o estoque absoluto). O erro é gravado antes
      // de qualquer outra consulta; sem gravar, responde já (a varredura ADR-0226 destrava).
      const gravou = await gravarAposEscrita(() => admin.from('familias').update({ status: 'erro', erro_mensagem: msg })
        .eq('id', job.familia_id), `status erro (${job.familia_id})`, deps.esperar, podeGravar);
      if (!gravou) return { tipo: 'erro', mensagem: msg, semStatus: true };
      // Passou do prazo de gravação: o `erro` já está gravado; responde já (trava, fotos e lote ficam de fora).
      if (!podeGravar()) return { tipo: 'erro', mensagem: msg, semStatus: true };
      if (!putAmbiguo) await trava?.resolver({ ok: true });
    } else {
      // ADR-0201: exceção antes de qualquer PUT solta a trava; depois de um PUT, ela vence sozinha.
      await trava?.abandonar();
      const retentavelFoto = (err as { retentavel?: boolean }).retentavel === true;
      // 5xx/429 ou foto ainda propagando (item.pictures.unavailable): reusa as fotos já subidas e
      // retenta via QStash (o retryDelay cobre a propagação, ADR-0033). NÃO limpa aqui — re-subir
      // reinicia o relógio de propagação (lote #31).
      if (decidirRetryTransitorio(err, tentativas) === 'retentar') {
        return { tipo: 'retry', mensagem: msg };
      }
      await admin.from('familias').update({
        status: 'erro',
        erro_mensagem: retentavelFoto ? mensagemErroFotoRecuperavel(msg) : msg,
      }).eq('id', job.familia_id);
    }
    // Esgotou os retries: limpa os caches de foto efêmeros p/ o próximo attempt manual re-subir
    // fresco (cobre picture id inválido/expirado — "Picture id does not exist"): cores novas ainda
    // não anexadas (ml_variation_id null) e as capas subidas neste attempt.
    await admin.from('variacoes').update({ ml_picture_id: null })
      .eq('familia_id', job.familia_id).is('ml_variation_id', null);
    const limparCapas: Record<string, null> = {};
    if (capa2SubidaAgora) limparCapas.capa2_ml_picture_id = null;
    if (capa3SubidaAgora) limparCapas.capa3_ml_picture_id = null;
    if (Object.keys(limparCapas).length > 0) {
      await admin.from('familias').update(limparCapas).eq('id', job.familia_id);
    }
    await finalizarLote(job.lote_id);
    return { tipo: 'erro', mensagem: msg };
  }
}
