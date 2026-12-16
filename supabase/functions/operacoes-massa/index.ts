// ADR-0174 — operações em massa (aderir/sair de promoções DEAL/SMART, pausar/reativar e reajustar preço — ADR-0178). Modos:
//  - Usuário (admin ou suporte full): cria a operação a partir da Central e publica { etapa: 'executar' }.
//  - Usuário, simulação: { etapa: 'simular' } (qualquer membro) devolve o líquido exato num preço escolhido (só leitura).
//    { etapa: 'unitario_kit' } (qualquer membro): kit vinculado → avulso da base; Kit Virtual → preço de hoje de cada peça (só leitura).
//  - Usuário, reajuste: { etapa: 'preview' } (qualquer membro) grava o rascunho; { etapa: 'confirmar' } (admin/suporte full) publica;
//    { etapa: 'retomar' } (admin/suporte full) republica a execução de um reajuste executando parado (dedup novo).
//  - Usuário, pedido de preço de agente (ADR-0214), só administrador sem sessão de suporte: { etapa: 'listar_pedidos' },
//    { etapa: 'preview_pedido', pedido_id } (portões + recálculo; grava o rascunho ligado ao pedido),
//    { etapa: 'aprovar_pedido', pedido_id, operacao_id, confirmacoes } e { etapa: 'recusar_pedido', pedido_id, motivo? }.
//  - QStash { etapa: 'executar' | 'conferir', operacao_id }: executor com continuação e conferência da saída.
// Escrita no ML só em /seller-promotions (ml.ts); claim por item garante que reentrega não escreve duas vezes.
import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { requireUserOrg } from '../_shared/auth.ts';
import { auditarOperacaoSuporte } from '../_shared/support-audit.ts';
import { qstashClient, verificarAssinatura } from '../_shared/queue.ts';
import { exigirModulo, moduloHabilitadoStrict } from '../_shared/produto/modulo.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { MLApiError } from '../_shared/ml/erro-ml.ts';
import { agendarOuConcluir } from '../_shared/operacoes/laco.ts';
import { depsPortoesPedido, depsPreviewDoPedido, SemConexaoML as SemConexaoPedido } from '../_shared/agentes/pedido-preco-deps.ts';
import { lerModoPiso } from '../_shared/preco/modo-piso.ts';
import { conferir, executar, type OperacaoRow } from '../_shared/operacoes/executar.ts';
import { executarStatus, type OperacaoStatusRow } from '../_shared/operacoes/executar-status.ts';
import { MAX_ITENS, reversaoAlterarValida, validarPedido, type ItemPedido, type LinhaCentral } from '../_shared/operacoes/validar.ts';
import { reversaoValida, validarPedidoStatus, type ItemPedidoStatus } from '../_shared/operacoes/validar-status.ts';
import { lerSimular, MAX_SIMULAR, simular } from '../_shared/operacoes/simular.ts';
import { lerUnitario, MAX_UNITARIO, unitariosDosKits } from '../_shared/operacoes/unitario-kit.ts';
import { chaveValida, dispensarSugestao, lerSugestao, reativarSugestao, type DepsDispensa, type MarcaSugestao } from '../_shared/operacoes/sugestao.ts';
import {
  COLS_CENTRAL, criarDepsUnitario, criarProjecaoExata, criarSemaforoExato, dedup, depsExecutar, depsStatus, encerrarComErro, idsDaOrg, linhaCentral, urlOperacoes,
} from '../_shared/operacoes/deps.ts';
import {
  lerConexaoML, MSG_RECONECTAR, MSG_SEM_CONEXAO, respostaFalhaCriacao, SemConexaoML,
} from '../_shared/operacoes/falhas.ts';
import type { Acao, AcaoStatus } from '../_shared/operacoes/tipos.ts';
import { SemAcessoStatusML } from '../_shared/operacoes/ml-status.ts';
import { statusML } from '../_shared/operacoes/ml.ts';
import { EMBED_MODULOS, kitLigado } from '../_shared/kit-variacao/politica.ts';
import { SemAcessoPromocoes } from '../_shared/promocoes/ml.ts';
import { executarReajuste, type OperacaoReajusteRow } from '../_shared/operacoes/reajuste/executar.ts';
import { montarPreview } from '../_shared/operacoes/reajuste/preview.ts';
import { abrirPedido, aprovarPedido, MSG_SO_ADMIN_PEDIDO, portoesDoPedido, regraAntesDoPut } from '../_shared/operacoes/reajuste/pedido-agente.ts';
import { etapaReajuste } from '../_shared/operacoes/reajuste/etapa.ts';
import {
  decidirRetomar, ehUuid, idRetomada, lerConfirmar, lerPreview, lerRetomar, linhasDoRascunho, respostaConfirmar,
} from '../_shared/operacoes/reajuste/pedido.ts';
import { depsLacoReajuste, depsPreview, depsReajuste, ForaDaOrg } from '../_shared/operacoes/reajuste/deps.ts';

const EXECUCAO = { limiteMs: 90_000, lote: 20, maxItens: 100 };
const SEM_MODULO = 'A Central de Promoções não está habilitada para esta organização.';
const PROMOCAO_ENCERRADA = 'A promoção não está mais ativa no Mercado Livre';
const NAO_INICIOU = 'Não foi possível iniciar a operação. Tente de novo.';

type Admin = ReturnType<typeof adminClient>;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

/** null = org sem conta ML (ausência real); erro de leitura ou de refresh LANÇA (transitório). */
async function conexaoDaOrg(admin: Admin, orgId: string) {
  const conexao = await lerConexaoML(admin, orgId);
  if (!conexao?.contaExternaId) return null;
  return { orgId, mlUserId: conexao.contaExternaId, token: await getValidAccessTokenConexao(conexao) };
}

const ativa = (s: unknown): s is 'pending' | 'started' => s === 'pending' || s === 'started';
/** Ação que a operação de origem precisa ter para ser revertida pelo pedido. */
const INVERSA_PROMOCAO: Record<Acao, Acao> = { aderir: 'sair', sair: 'aderir', alterar_preco: 'alterar_preco' };

async function lerPromocao(admin: Admin, orgId: string, promocaoId: string) {
  const { data, error } = await admin.from('ml_promocoes').select('tipo, nome, status')
    .eq('org_id', orgId).eq('promocao_id', promocaoId).maybeSingle();
  if (error) throw new Error(`ml_promocoes: ${error.message}`);
  return data as { tipo: string; nome: string | null; status: string } | null;
}

/** QStash: executa ou confere. 200 = etapa tratada (erro por item já gravado); 500 = QStash tenta de novo. */
async function etapaQStash(admin: Admin, req: Request, body: string): Promise<Response> {
  let payload: { etapa?: string; operacao_id?: string } = {};
  try { payload = JSON.parse(body); } catch { /* corpo inválido cai abaixo */ }
  if ((payload.etapa !== 'executar' && payload.etapa !== 'conferir') || !payload.operacao_id) {
    return json({ ok: false, erro: 'mensagem inválida' });
  }
  const { data: linha, error } = await admin.from('operacoes_massa')
    .select(`id, org_id, acao, promocao_id, promocao_tipo, status, origem_id, pedido_id, ${EMBED_MODULOS}`)
    .eq('id', payload.operacao_id).maybeSingle();
  if (error) throw new Error(`operacoes_massa: ${error.message}`);
  if (!linha) return json({ ok: false, erro: 'operação não encontrada' });
  if (linha.status === 'concluida') return json({ ok: true, ignorada: true });

  // Reajuste: sem módulo `promocoes`; executar e conferir rodam o mesmo laço (conferindo vencido entra nos pendentes).
  if (linha.acao === 'reajustar') {
    if (linha.status !== 'executando') return json({ ok: true, ignorada: true }); // rascunho nunca executa
    const op: OperacaoReajusteRow = { id: linha.id, org_id: linha.org_id, origem_id: linha.origem_id ?? null, pedido_id: linha.pedido_id ?? null };
    const chave = req.headers.get('upstash-message-id') ?? crypto.randomUUID();
    // Pedido de agente (ADR-0214 §5): deps novas a cada chamada — as do pedido memorizam leituras no ML.
    const regraPedido = (o: OperacaoReajusteRow, mlb: string, alvo: number) => regraAntesDoPut(
      { pedidoId: o.pedido_id!, orgId: o.org_id, operacaoId: o.id, mlb, alvo }, () => depsPortoesPedido(admin, o.org_id));
    return json(await etapaReajuste(op, {
      conexao: () => conexaoDaOrg(admin, linha.org_id),
      banco: depsLacoReajuste(admin, op, chave),
      executar: (cx) => executarReajuste(op, { ...depsReajuste(admin, cx, op, chave), regraPedido }, EXECUCAO),
    }));
  }

  // Pausar/reativar: sem promoção nem módulo `promocoes`.
  if (linha.acao === 'pausar' || linha.acao === 'reativar') {
    let cx: Awaited<ReturnType<typeof conexaoDaOrg>>;
    try {
      cx = await conexaoDaOrg(admin, linha.org_id);
    } catch (e) {
      // Refresh recusado (invalid_grant) nunca se resolve sozinho: sem isto, toda reentrega dá 500 e os itens
      // ficam `pendente` para sempre, presos no índice anti-duplicidade. Erro transitório segue relançando.
      if (e instanceof MLApiError && e.oauthError === 'invalid_grant') {
        await encerrarComErro(admin, linha, MSG_RECONECTAR);
        return json({ ok: false, erro: MSG_RECONECTAR });
      }
      throw e;
    }
    if (!cx) {
      await encerrarComErro(admin, linha, MSG_SEM_CONEXAO);
      return json({ ok: false, erro: MSG_SEM_CONEXAO });
    }
    const op: OperacaoStatusRow = { id: linha.id, org_id: linha.org_id, acao: linha.acao };
    const chave = req.headers.get('upstash-message-id') ?? crypto.randomUUID();
    // Sem etapa de conferência: o PUT de status é síncrono (qualquer etapa executa).
    return json({ ok: true, ...(await executarStatus(op, depsStatus(admin, cx, op, chave, kitLigado(linha)), EXECUCAO)) });
  }

  // Encerrar só com ausência REAL (módulo desligado, promoção encerrada, conta não conectada): erro de leitura
  // lança → 500 → QStash reentrega. Encerrar por engano solta do índice anti-duplicidade item em saída pedida.
  if (!(await moduloHabilitadoStrict(admin, linha.org_id, 'promocoes'))) {
    await encerrarComErro(admin, linha, SEM_MODULO);
    return json({ ok: false, erro: SEM_MODULO });
  }
  const promo = await lerPromocao(admin, linha.org_id, linha.promocao_id!);
  if (!ativa(promo?.status)) {
    await encerrarComErro(admin, linha, PROMOCAO_ENCERRADA);
    return json({ ok: false, erro: PROMOCAO_ENCERRADA });
  }
  const cx = await conexaoDaOrg(admin, linha.org_id);
  if (!cx) {
    await encerrarComErro(admin, linha, MSG_SEM_CONEXAO);
    return json({ ok: false, erro: MSG_SEM_CONEXAO });
  }

  const op: OperacaoRow = {
    id: linha.id, org_id: linha.org_id, acao: linha.acao as Acao, promocao_id: linha.promocao_id!,
    promocao_tipo: linha.promocao_tipo! as OperacaoRow['promocao_tipo'], promocao_status: promo!.status as OperacaoRow['promocao_status'],
  };
  // ponytail: sem o header (não acontece em entrega do QStash) a chave é nova — perde só o dedup da continuação;
  // a escrita no ML continua protegida pelo claim.
  const chave = req.headers.get('upstash-message-id') ?? crypto.randomUUID();
  const deps = depsExecutar(admin, cx, op, chave);
  const r = payload.etapa === 'executar' ? await executar(op, deps, EXECUCAO) : await conferir(op, deps);
  return json({ ok: true, ...r });
}

type PedidoStatus = { acao: AcaoStatus; origem_id: string | null; itens: ItemPedidoStatus[] };
type Pedido =
  | { acao: Acao; promocao_id: string; origem_id: string | null; itens: ItemPedido[]; sugestao: MarcaSugestao | null }
  | PedidoStatus;
const ehStatus = (p: Pedido): p is PedidoStatus => p.acao === 'pausar' || p.acao === 'reativar';
function lerPedido(x: unknown): Pedido | null {
  const b = x as Record<string, unknown> | null;
  if (!b || (b.origem_id != null && typeof b.origem_id !== 'string') || !Array.isArray(b.itens)) return null;
  const origem_id = (b.origem_id as string | null | undefined) ?? null;
  if (b.acao === 'pausar' || b.acao === 'reativar') {
    if (b.promocao_id != null) return null;
    const itens: ItemPedidoStatus[] = [];
    for (const i of b.itens as Record<string, unknown>[]) {
      if (!i || typeof i.ml_item_id !== 'string' || !i.ml_item_id) return null;
      if (i.titulo != null && typeof i.titulo !== 'string') return null;
      itens.push({ ml_item_id: i.ml_item_id, titulo: (i.titulo as string | null | undefined) ?? null });
    }
    return { acao: b.acao, origem_id, itens };
  }
  if ((b.acao !== 'aderir' && b.acao !== 'sair' && b.acao !== 'alterar_preco') || typeof b.promocao_id !== 'string' || !b.promocao_id) return null;
  const itens: ItemPedido[] = [];
  for (const i of b.itens as Record<string, unknown>[]) {
    if (!i || typeof i.ml_item_id !== 'string' || !i.ml_item_id) return null;
    if (i.preco != null && typeof i.preco !== 'number') return null;
    itens.push({ ml_item_id: i.ml_item_id, preco: (i.preco as number | null | undefined) ?? null, confirmado_risco: i.confirmado_risco === true });
  }
  // Marcação de origem (ADR-0194 D-9): só adesão nova; Reverter e demais ações não nascem de sugestão.
  const sugestao = lerSugestao(b.sugestao);
  if (!sugestao.ok || (sugestao.valor && (b.acao !== 'aderir' || origem_id))) return null;
  return { acao: b.acao, promocao_id: b.promocao_id, origem_id, itens, sugestao: sugestao.valor };
}

/** Usuário: valida o pedido contra a Central, grava a operação e publica a 1ª etapa. */
async function criar(admin: Admin, req: Request, body: string): Promise<Response> {
  let ctx: Awaited<ReturnType<typeof requireUserOrg>>;
  try {
    ctx = await requireUserOrg(req, { access: 'write' });
  } catch (resp) {
    if (resp instanceof Response) return resp;
    throw resp;
  }
  const { orgId } = ctx;
  if (!ctx.isAdmin && ctx.support?.scope !== 'full') {
    await auditarOperacaoSuporte(admin, ctx, { type: 'org', id: orgId }, 'denied');
    return json({ erro: 'Só administradores executam operações em massa.' }, 403);
  }

  let bruto: unknown = null;
  try { bruto = JSON.parse(body); } catch { /* inválido */ }
  const pedido = lerPedido(bruto);
  if (pedido && ehStatus(pedido)) return criarStatus(admin, ctx, pedido);
  if (!(await exigirModulo(admin, orgId, 'promocoes'))) return json({ erro: SEM_MODULO }, 403);
  if (!pedido) return json({ erro: 'Pedido inválido.' }, 400);

  const promo = await lerPromocao(admin, orgId, pedido.promocao_id);
  if (!promo) return json({ erro: 'Promoção não encontrada.' }, 404);
  if (!ativa(promo.status)) return json({ erro: 'Esta promoção já terminou.' }, 400);

  // Reverter de alterar_preco: a origem também é alterar_preco (reverte com outra alteração); o resto exige a inversa.
  let esperados: Map<string, number> | null = null;
  if (pedido.origem_id) {
    const { data: origem, error } = await admin.from('operacoes_massa').select('acao, promocao_id')
      .eq('org_id', orgId).eq('id', pedido.origem_id).maybeSingle();
    if (error) throw new Error(`origem: ${error.message}`);
    const alterar = pedido.acao === 'alterar_preco';
    // Achado Codex P2: só o par exato reverte (aderir↔sair; alterar_preco↔alterar_preco) — "sair" não desfaz alteração.
    const acaoOk = origem?.acao === INVERSA_PROMOCAO[pedido.acao];
    if (!origem || !acaoOk || origem.promocao_id !== pedido.promocao_id) {
      return json({ erro: 'A operação de origem não pode ser revertida por este pedido.' }, 400);
    }
    if (alterar) {
      // Achado Codex P1: itens e preços do Reverter conferidos contra o que a origem realmente alterou.
      const { data: itensOrigem, error: eO } = await admin.from('operacoes_massa_itens')
        .select('ml_item_id, status, preco, preco_anterior').eq('org_id', orgId).eq('operacao_id', pedido.origem_id);
      if (eO) throw new Error(`itens da origem: ${eO.message}`);
      const r = reversaoAlterarValida(pedido.itens, (itensOrigem ?? []).map((x) => ({
        ml_item_id: String(x.ml_item_id), status: String(x.status),
        preco: x.preco == null ? null : Number(x.preco), preco_anterior: x.preco_anterior == null ? null : Number(x.preco_anterior),
      })));
      if (r.recusas.length) return json({ erro: 'Alguns anúncios não podem ser revertidos.', itens: r.recusas }, 400);
      esperados = r.esperados;
    }
  }

  const central = new Map<string, LinhaCentral>();
  const ids = [...new Set(pedido.itens.map((i) => i.ml_item_id))];
  if (ids.length && ids.length <= 500) {
    const { data, error } = await admin.from('ml_promocao_itens').select(COLS_CENTRAL)
      .eq('org_id', orgId).eq('promocao_id', pedido.promocao_id).in('ml_item_id', ids);
    if (error) throw new Error(`ml_promocao_itens: ${error.message}`);
    for (const r of data ?? []) central.set(String(r.ml_item_id), linhaCentral(r));
  }

  // Conexão só é aberta se algum preço editado pedir a tarifa exata.
  let exato: ReturnType<typeof criarSemaforoExato> | null = null;
  const modoPiso = await lerModoPiso(admin, orgId);
  let v: Awaited<ReturnType<typeof validarPedido>>;
  try {
    v = await validarPedido(pedido.acao, promo.tipo, pedido.itens, central, async (l, preco) => {
      if (!exato) {
        const cx = await conexaoDaOrg(admin, orgId);
        if (!cx) throw new SemConexaoML();
        exato = criarSemaforoExato(admin, cx, () => Promise.resolve(modoPiso)); // o mesmo modo da validação (E2)
      }
      return exato(l, preco);
    }, modoPiso);
  } catch (e) {
    // Conta ausente → 400; ML recusou o token → 403; o resto é transitório (500 no catch geral).
    const r = respostaFalhaCriacao(e);
    if (!r) throw e;
    return json({ erro: r.erro }, r.status);
  }
  if (!v.ok) return json({ erro: v.erro, ...(v.itens ? { itens: v.itens } : {}) }, 400);

  return gravarEPublicar(admin, ctx, {
    acao: pedido.acao, promocao_id: pedido.promocao_id, promocao_tipo: promo.tipo,
    promocao_nome: promo.nome, origem_id: pedido.origem_id, sugestao: pedido.sugestao,
  }, v.itens.map((i) => {
    const esperado = esperados?.get(i.ml_item_id);
    return {
      promocao_id: pedido.promocao_id, ml_item_id: i.ml_item_id, titulo: i.titulo,
      preco: i.preco, semaforo: i.semaforo, confirmado_risco: i.confirmado_risco,
      ...(esperado != null ? { estado_anterior: { preco_esperado: esperado } } : {}),
    };
  }));
}

const REVERSAO_INVALIDA = 'A operação de origem não pode ser revertida por este pedido.';

/** Pausar/reativar: só anúncios da org, Reverter revalidado no servidor. Não exige o módulo de promoções. */
async function criarStatus(admin: Admin, ctx: Awaited<ReturnType<typeof requireUserOrg>>, pedido: PedidoStatus): Promise<Response> {
  const { orgId } = ctx;
  const ids = [...new Set(pedido.itens.map((i) => i.ml_item_id))];
  if (pedido.origem_id) {
    const { data: origem, error } = await admin.from('operacoes_massa').select('acao, promocao_id, status')
      .eq('org_id', orgId).eq('id', pedido.origem_id).maybeSingle();
    if (error) throw new Error(`origem: ${error.message}`);
    const aplicados = new Set<string>();
    if (origem) {
      const r = await admin.from('operacoes_massa_itens').select('ml_item_id')
        .eq('org_id', orgId).eq('operacao_id', pedido.origem_id).eq('status', 'aplicado');
      if (r.error) throw new Error(`itens da origem: ${r.error.message}`);
      for (const x of r.data ?? []) aplicados.add(String(x.ml_item_id));
    }
    if (!reversaoValida(origem, aplicados, { acao: pedido.acao, ids })) return json({ erro: REVERSAO_INVALIDA }, 400);
  }

  const { daOrg, kits } = ids.length && ids.length <= MAX_ITENS
    ? await idsDaOrg(admin, orgId, ids)
    : { daOrg: new Set<string>(), kits: new Set<string>() };
  const v = validarPedidoStatus(pedido.itens, daOrg, kits);
  if (!v.ok) return json({ erro: v.erro, ...(v.itens ? { itens: v.itens } : {}) }, 400);

  return gravarEPublicar(admin, ctx, { acao: pedido.acao, origem_id: pedido.origem_id }, v.itens.map((i) => ({
    promocao_id: null, ml_item_id: i.ml_item_id, titulo: i.titulo, semaforo: null, confirmado_risco: false,
  })));
}

/** Grava cabeçalho + itens (23505 → 409), publica a 1ª etapa e audita. Comum a promoção e status. */
async function gravarEPublicar(
  admin: Admin, ctx: Awaited<ReturnType<typeof requireUserOrg>>,
  cabecalho: Record<string, unknown>, itens: Record<string, unknown>[],
): Promise<Response> {
  const { orgId, userId } = ctx;
  const { data: op, error: eOp } = await admin.from('operacoes_massa').insert({
    org_id: orgId, ...cabecalho, criado_por: userId,
  }).select('id').single();
  if (eOp || !op) throw new Error(`criar operação: ${eOp?.message}`);
  const alvo = { id: op.id as string, org_id: orgId };

  const { error: eItens } = await admin.from('operacoes_massa_itens').insert(itens.map((i) => ({
    operacao_id: alvo.id, org_id: orgId, ...i,
  })));
  if (eItens) {
    await admin.from('operacoes_massa').delete().eq('org_id', orgId).eq('id', alvo.id);
    if (eItens.code === '23505') return json({ erro: 'Algum destes anúncios já está numa operação em andamento.' }, 409);
    throw new Error(`itens da operação: ${eItens.message}`);
  }

  try {
    await qstashClient().publishJSON({
      url: urlOperacoes(), body: { etapa: 'executar', operacao_id: alvo.id }, retries: 3,
      deduplicationId: dedup(`executar_${alvo.id}_0`),
    });
  } catch (e) {
    console.error('[operacoes-massa] publicar', { operacao_id: alvo.id, erro: e instanceof Error ? e.message : String(e) });
    await encerrarComErro(admin, alvo, NAO_INICIOU);
    await auditarOperacaoSuporte(admin, ctx, { type: 'operacao_massa', id: alvo.id }, 'failed');
    return json({ erro: NAO_INICIOU }, 500);
  }
  await auditarOperacaoSuporte(admin, ctx, { type: 'operacao_massa', id: alvo.id }, 'succeeded');
  return json({ operacao_id: alvo.id }, 201);
}

type Ctx = Awaited<ReturnType<typeof requireUserOrg>>;
const podeExecutar = (ctx: Ctx) => ctx.isAdmin || ctx.support?.scope === 'full';
const SO_ADMIN = 'Só administradores executam operações em massa.';
const RASCUNHO_MS = 30 * 60_000;
const semAcesso = (e: unknown) => e instanceof SemAcessoStatusML || e instanceof SemAcessoPromocoes ||
  (e instanceof MLApiError && e.oauthError === 'invalid_grant');

async function autenticar(req: Request): Promise<Ctx | Response> {
  try {
    return await requireUserOrg(req, { access: 'write' });
  } catch (resp) {
    if (resp instanceof Response) return resp;
    throw resp;
  }
}

/** Usuário: reajuste (preview/confirmar) ou criação de promoção/status (inalterada). */
function usuario(admin: Admin, req: Request, body: string): Promise<Response> {
  let bruto: Record<string, unknown> | null = null;
  try { bruto = JSON.parse(body); } catch { /* criar responde */ }
  if (bruto?.etapa === 'preview') return previewReajuste(admin, req, bruto);
  if (bruto?.etapa === 'confirmar') return confirmarReajuste(admin, req, bruto);
  if (bruto?.etapa === 'retomar') return retomarReajuste(admin, req, bruto);
  if (bruto?.etapa === 'listar_pedidos' || bruto?.etapa === 'preview_pedido' || bruto?.etapa === 'aprovar_pedido' ||
      bruto?.etapa === 'recusar_pedido') return pedidoDeAgente(admin, req, bruto);
  if (bruto?.etapa === 'simular') return simularPrecos(admin, req, bruto);
  if (bruto?.etapa === 'unitario_kit') return unitarioKit(admin, req, bruto);
  if (bruto?.etapa === 'dispensar_sugestao' || bruto?.etapa === 'reativar_sugestao') return dispensa(admin, req, bruto);
  return criar(admin, req, body);
}

const depsDispensa = (admin: Admin): DepsDispensa => ({
  agora: () => Date.now(),
  async gravar(linha) {
    const { error } = await admin.from('promocao_sugestoes_dispensadas').upsert(linha, { onConflict: 'org_id,chave' });
    if (error) throw new Error(`dispensar: ${error.message}`);
  },
  async remover(orgId, chave) {
    const { error } = await admin.from('promocao_sugestoes_dispensadas').delete().eq('org_id', orgId).eq('chave', chave);
    if (error) throw new Error(`reativar: ${error.message}`);
  },
});

/** Dispensa e reativação de sugestão (ADR-0194 D-8): mesma autorização de quem cria operação. */
async function dispensa(admin: Admin, req: Request, bruto: Record<string, unknown>): Promise<Response> {
  let ctx: Ctx;
  try {
    ctx = await requireUserOrg(req, { access: 'write' });
  } catch (resp) {
    if (resp instanceof Response) return resp;
    throw resp;
  }
  if (!podeExecutar(ctx)) {
    await auditarOperacaoSuporte(admin, ctx, { type: 'org', id: ctx.orgId }, 'denied');
    return json({ erro: 'Só administradores dispensam sugestões.' }, 403);
  }
  if (!(await exigirModulo(admin, ctx.orgId, 'promocoes'))) return json({ erro: SEM_MODULO }, 403);
  if (!chaveValida(bruto.chave)) return json({ erro: 'Sugestão inválida.' }, 400);
  if (bruto.etapa === 'dispensar_sugestao') await dispensarSugestao(depsDispensa(admin), ctx.orgId, ctx.userId, bruto.chave);
  else await reativarSugestao(depsDispensa(admin), ctx.orgId, bruto.chave);
  return json({ ok: true });
}

/** Simulação de preço/desconto (qualquer membro): líquido exato por anúncio no preço pedido. Só leitura. */
async function simularPrecos(admin: Admin, req: Request, bruto: unknown): Promise<Response> {
  let orgId: string;
  try {
    // Só leitura: suporte com escopo `read` também simula (os demais ramos seguem exigindo escrita).
    ({ orgId } = await requireUserOrg(req, { access: 'read' }));
  } catch (resp) {
    if (resp instanceof Response) return resp;
    throw resp;
  }
  if (!(await exigirModulo(admin, orgId, 'promocoes'))) return json({ erro: SEM_MODULO }, 403);
  const pedido = lerSimular(bruto);
  if (!pedido) return json({ erro: `Pedido inválido (até ${MAX_SIMULAR} anúncios por simulação).` }, 400);
  const promo = await lerPromocao(admin, orgId, pedido.promocao_id);
  if (!promo) return json({ erro: 'Promoção não encontrada.' }, 404);
  if (!ativa(promo.status)) return json({ erro: 'Esta promoção já terminou.' }, 400);
  if (promo.tipo !== 'DEAL' && promo.tipo !== 'LIGHTNING') return json({ erro: 'Só campanhas e Relâmpago aceitam preço escolhido.' }, 400);

  const ids = [...new Set(pedido.itens.map((i) => i.ml_item_id))];
  const { data, error } = await admin.from('ml_promocao_itens').select(COLS_CENTRAL)
    .eq('org_id', orgId).eq('promocao_id', pedido.promocao_id).in('ml_item_id', ids);
  if (error) throw new Error(`ml_promocao_itens: ${error.message}`);
  const central = new Map<string, LinhaCentral>((data ?? []).map((r) => [String(r.ml_item_id), linhaCentral(r)]));

  try {
    const cx = await conexaoDaOrg(admin, orgId);
    if (!cx) throw new SemConexaoML();
    return json({ itens: await simular(pedido.itens, central, criarProjecaoExata(admin, cx)) });
  } catch (e) {
    const r = respostaFalhaCriacao(e);
    if (!r) throw e;
    return json({ erro: r.erro }, r.status);
  }
}

/** Kit na adesão (qualquer membro): o anúncio avulso da base com o mesmo desconto % do kit. Só leitura. */
async function unitarioKit(admin: Admin, req: Request, bruto: unknown): Promise<Response> {
  let orgId: string;
  try {
    ({ orgId } = await requireUserOrg(req, { access: 'read' }));
  } catch (resp) {
    if (resp instanceof Response) return resp;
    throw resp;
  }
  if (!(await exigirModulo(admin, orgId, 'promocoes'))) return json({ erro: SEM_MODULO }, 403);
  const pedido = lerUnitario(bruto);
  if (!pedido) return json({ erro: `Pedido inválido (até ${MAX_UNITARIO} anúncios).` }, 400);
  try {
    const cx = await conexaoDaOrg(admin, orgId);
    if (!cx) throw new SemConexaoML();
    return json({ itens: await unitariosDosKits(pedido, criarDepsUnitario(admin, cx)) });
  } catch (e) {
    const r = respostaFalhaCriacao(e);
    if (!r) throw e;
    return json({ erro: r.erro }, r.status);
  }
}

/** Preview do reajuste (qualquer membro; Reverter só admin/suporte full). executaveis = 0 → nada gravado (C4). */
async function previewReajuste(admin: Admin, req: Request, bruto: unknown): Promise<Response> {
  const ctx = await autenticar(req);
  if (ctx instanceof Response) return ctx;
  const { orgId, userId } = ctx;
  const pedido = lerPreview(bruto);
  if (!pedido) return json({ erro: 'Pedido inválido.' }, 400);
  if (pedido.origem_id) {
    if (!podeExecutar(ctx)) {
      await auditarOperacaoSuporte(admin, ctx, { type: 'org', id: orgId }, 'denied');
      return json({ erro: SO_ADMIN }, 403);
    }
    const { data: origem, error } = await admin.from('operacoes_massa').select('acao')
      .eq('org_id', orgId).eq('id', pedido.origem_id).maybeSingle();
    if (error) throw new Error(`origem: ${error.message}`);
    if (origem?.acao !== 'reajustar') return json({ erro: REVERSAO_INVALIDA }, 400);
  }

  const velhos = await admin.from('operacoes_massa').delete().eq('org_id', orgId).eq('acao', 'reajustar')
    .eq('status', 'rascunho').lt('expira_em', new Date().toISOString());
  if (velhos.error) throw new Error(`rascunhos expirados: ${velhos.error.message}`);

  let r: Awaited<ReturnType<typeof montarPreview>>;
  try {
    const cx = await conexaoDaOrg(admin, orgId);
    if (!cx) return json({ erro: MSG_SEM_CONEXAO }, 400);
    r = await montarPreview(pedido, depsPreview(admin, cx, { reverter: !!pedido.origem_id }));
  } catch (e) {
    if (e instanceof ForaDaOrg) {
      const motivo = 'Anúncio não encontrado nesta organização';
      return json({ erro: `${motivo}.`, itens: e.ids.map((id) => ({ ml_item_id: id, motivo })) }, 400);
    }
    if (semAcesso(e)) return json({ erro: MSG_RECONECTAR }, 403);
    throw e;
  }
  if (!r.ok) return json({ erro: r.erro }, 400);
  if (r.executaveis === 0) return json({ operacao_id: null, itens: r.itens });

  const g = await gravarRascunho(admin, orgId, userId, r, { origem_id: pedido.origem_id ?? null, pedido_id: null });
  return json({ operacao_id: g.operacao_id, itens: r.itens, expira_em: g.expira_em }, 201);
}

type PreviewOk = Extract<Awaited<ReturnType<typeof montarPreview>>, { ok: true }>;
/** Rascunho do Reajustar (cabeçalho + itens); item que falha apaga o cabeçalho. Pedido de agente: `pedido_id`. */
async function gravarRascunho(
  admin: Admin, orgId: string, userId: string, r: PreviewOk, ligacao: { origem_id: string | null; pedido_id: string | null },
): Promise<{ operacao_id: string; expira_em: string }> {
  const expira_em = new Date(Date.now() + RASCUNHO_MS).toISOString();
  const { data: op, error: eOp } = await admin.from('operacoes_massa').insert({
    org_id: orgId, acao: 'reajustar', status: 'rascunho', expira_em, ...ligacao, criado_por: userId,
    atacado_familias: r.atacado_familias.length ? r.atacado_familias : null,
  }).select('id').single();
  if (eOp || !op) throw new Error(`criar rascunho: ${eOp?.message}`);
  const { error: eItens } = await admin.from('operacoes_massa_itens').insert(linhasDoRascunho(r.itens).map((i) => ({
    operacao_id: op.id, org_id: orgId, ...i,
  })));
  if (eItens) {
    await admin.from('operacoes_massa').delete().eq('org_id', orgId).eq('id', op.id);
    throw new Error(`itens do rascunho: ${eItens.message}`);
  }
  return { operacao_id: op.id as string, expira_em };
}

/** Confirma o rascunho (RPC transacional) e publica a execução. Repetir é seguro: 'ja_confirmada' republica (dedup). */
async function confirmarReajuste(admin: Admin, req: Request, bruto: unknown): Promise<Response> {
  const ctx = await autenticar(req);
  if (ctx instanceof Response) return ctx;
  const { orgId } = ctx;
  if (!podeExecutar(ctx)) {
    await auditarOperacaoSuporte(admin, ctx, { type: 'org', id: orgId }, 'denied');
    return json({ erro: SO_ADMIN }, 403);
  }
  const pedido = lerConfirmar(bruto);
  if (!pedido) return json({ erro: 'Pedido inválido.' }, 400);

  const { data, error } = await admin.rpc('reajuste_confirmar', {
    p_org: orgId, p_operacao: pedido.operacao_id, p_confirmacoes: pedido.confirmacoes,
  });
  if (error && !(error.code === 'P0001' && /^(ocupado|sem_produto):/.test(error.message))) {
    throw new Error(`reajuste_confirmar: ${error.message}`);
  }
  const r = respostaConfirmar(error ? error.message : String(data));
  if (!r.publicar) return json(r.corpo, r.status);
  return publicarReajuste(admin, ctx, pedido.operacao_id, 'Não foi possível iniciar a execução. Tente confirmar de novo.');
}

/** Publica a 1ª etapa do reajuste confirmado. Dedup estável: confirmar ou aprovar de novo republica igual. */
async function publicarReajuste(admin: Admin, ctx: Ctx, operacaoId: string, falha: string): Promise<Response> {
  const alvo = { type: 'operacao_massa', id: operacaoId } as const;
  try {
    await qstashClient().publishJSON({
      url: urlOperacoes(), body: { etapa: 'executar', operacao_id: operacaoId }, retries: 3,
      deduplicationId: dedup(`executar_${operacaoId}_0`),
    });
  } catch (e) {
    // Sem encerrarComErro: a operação já está `executando`; o retry recebe 'ja_confirmada'/'ja_aprovado' e republica.
    console.error('[operacoes-massa] publicar reajuste', { operacao_id: operacaoId, erro: e instanceof Error ? e.message : String(e) });
    await auditarOperacaoSuporte(admin, ctx, alvo, 'failed');
    return json({ erro: falha }, 500);
  }
  await auditarOperacaoSuporte(admin, ctx, alvo, 'succeeded');
  return json({ operacao_id: operacaoId });
}

/** Retomada manual (C3): a mensagem QStash de conferência esgotou os retries e há item `conferindo` vencido ou
 *  `enviando` parado. Republica `executar` com dedup novo; o claim por item impede escrita dupla. */
async function retomarReajuste(admin: Admin, req: Request, bruto: unknown): Promise<Response> {
  const ctx = await autenticar(req);
  if (ctx instanceof Response) return ctx;
  const { orgId } = ctx;
  if (!podeExecutar(ctx)) {
    await auditarOperacaoSuporte(admin, ctx, { type: 'org', id: orgId }, 'denied');
    return json({ erro: SO_ADMIN }, 403);
  }
  const pedido = lerRetomar(bruto);
  if (!pedido) return json({ erro: 'Pedido inválido.' }, 400);
  const { data, error } = await admin.from('operacoes_massa').select('acao, status, atacado_familias, pedido_id')
    .eq('org_id', orgId).eq('id', pedido.operacao_id).maybeSingle();
  if (error) throw new Error(`operacoes_massa: ${error.message}`);
  const d = decidirRetomar(data);
  if (!d.ok) return json({ erro: d.erro }, d.status);
  if (data?.pedido_id) {
    // ADR-0214: pedido de agente só retoma com administrador (sem suporte) e portões ok; senão encerra sem escrita.
    if (!adminDePedido(ctx)) {
      await auditarOperacaoSuporte(admin, ctx, { type: 'org', id: orgId }, 'denied');
      return json({ erro: MSG_SO_ADMIN_PEDIDO }, 403);
    }
    const motivo = await portoesOuMotivo(admin, orgId, data.pedido_id as string);
    if (motivo) {
      await encerrarPedidoSemEscrita(admin, orgId, pedido.operacao_id, data.pedido_id as string, motivo);
      return json({ operacao_id: pedido.operacao_id, encerrada: true, motivo });
    }
  }
  // Solta a família que já terminou, sem esperar os itens de outro produto que seguem em conferência.
  const atacado = await admin.rpc('reajuste_atacado_concluir', { p_org: orgId, p_operacao: pedido.operacao_id });
  if (atacado.error) throw new Error(`reajuste_atacado_concluir: ${atacado.error.message}`);

  const alvo = { type: 'operacao_massa', id: pedido.operacao_id } as const;
  if (!d.publicar) {
    await auditarOperacaoSuporte(admin, ctx, alvo, 'succeeded');
    return json({ operacao_id: pedido.operacao_id });
  }
  try {
    await qstashClient().publishJSON({
      url: urlOperacoes(), body: { etapa: 'executar', operacao_id: pedido.operacao_id }, retries: 3,
      deduplicationId: dedup(idRetomada(pedido.operacao_id, Date.now())),
    });
  } catch (e) {
    console.error('[operacoes-massa] retomar', { operacao_id: pedido.operacao_id, erro: e instanceof Error ? e.message : String(e) });
    await auditarOperacaoSuporte(admin, ctx, alvo, 'failed');
    return json({ erro: 'Não foi possível retomar. Tente de novo.' }, 500);
  }
  await auditarOperacaoSuporte(admin, ctx, alvo, 'succeeded');
  return json({ operacao_id: pedido.operacao_id });
}

// ── Pedido de preço por agente (ADR-0214 §5) ──

const adminDePedido = (ctx: Ctx) => ctx.isAdmin === true && !ctx.support;
const PEDIDO_NAO_PENDENTE = 'Este pedido não está mais pendente.';
const PEDIDO_NAO_ENCONTRADO = 'Pedido não encontrado.';

/** Portões do pedido; conta ML ausente ou sem acesso também fecha (não dá para conferir o vendedor do MLB). */
async function portoesOuMotivo(admin: Admin, orgId: string, pedidoId: string): Promise<string | null> {
  try {
    return await portoesDoPedido(pedidoId, orgId, depsPortoesPedido(admin, orgId));
  } catch (e) {
    if (e instanceof SemConexaoPedido) return MSG_SEM_CONEXAO;
    if (semAcesso(e)) return MSG_RECONECTAR;
    throw e;
  }
}

/** Portão falhou no `retomar`: pedido ainda pendente → cancelado; itens sem etapa → `mudou` (reserva liberada); item com
 *  escrita pedida segue `conferindo` (só leitura no ML) até o desfecho — o caminho do encerramento por conta sem acesso. */
async function encerrarPedidoSemEscrita(admin: Admin, orgId: string, operacaoId: string, pedidoId: string, motivo: string) {
  await depsPortoesPedido(admin, orgId).fechar(orgId, pedidoId, 'cancelado', motivo);
  const banco = depsLacoReajuste(admin, { id: operacaoId, org_id: orgId }, crypto.randomUUID());
  await banco.encerrarSemEtapa(operacaoId, motivo, 'mudou');
  await agendarOuConcluir(banco, await banco.itensAConferir(operacaoId));
}

/** As quatro etapas do pedido: só administrador ativo da loja, nenhuma sessão de suporte (nem `full`). */
async function pedidoDeAgente(admin: Admin, req: Request, bruto: Record<string, unknown>): Promise<Response> {
  const ctx = await autenticar(req);
  if (ctx instanceof Response) return ctx;
  const { orgId, userId } = ctx;
  if (!adminDePedido(ctx)) {
    await auditarOperacaoSuporte(admin, ctx, { type: 'org', id: orgId }, 'denied');
    return json({ erro: MSG_SO_ADMIN_PEDIDO }, 403);
  }
  if (bruto.etapa === 'listar_pedidos') return listarPedidos(admin, orgId);
  if (!ehUuid(bruto.pedido_id)) return json({ erro: 'Pedido inválido.' }, 400);
  const pedidoId = bruto.pedido_id;

  if (bruto.etapa === 'recusar_pedido') {
    const motivo = bruto.motivo ?? null;
    if (motivo !== null && (typeof motivo !== 'string' || motivo.length > 500)) return json({ erro: 'Motivo inválido.' }, 400);
    const { data, error } = await admin.rpc('reajuste_recusar_pedido', { p_org: orgId, p_pedido: pedidoId, p_user: userId, p_motivo: motivo });
    if (error) throw new Error(`reajuste_recusar_pedido: ${error.message}`);
    if (data === 'ok' || data === 'ja_recusado') return json({ ok: true });
    if (data === 'nao_encontrado') return json({ erro: PEDIDO_NAO_ENCONTRADO }, 404);
    if (data === 'sem_permissao') return json({ erro: MSG_SO_ADMIN_PEDIDO }, 403);
    return json({ erro: PEDIDO_NAO_PENDENTE, estado: data }, 409);
  }

  try {
    if (bruto.etapa === 'preview_pedido') {
      const cx = await conexaoDaOrg(admin, orgId);
      if (!cx) return json({ erro: MSG_SEM_CONEXAO }, 400);
      // Uma instância para portões, recálculo e preview: cada leitura no ML (e a tarifa fresca) acontece uma vez.
      const portoes = depsPortoesPedido(admin, orgId);
      const r = await abrirPedido(pedidoId, orgId, {
        ...portoes,
        async montarPreview(mlb, preco, conexaoId) {
          const leituras = await portoes.leituras(conexaoId);
          leituras.preler(mlb);
          try {
            return await montarPreview(
              { familias: [], ml_item_ids: [mlb], ajuste: { tipo: 'definir', sentido: '+', valor: preco }, origem_id: null },
              depsPreviewDoPedido(admin, cx, leituras),
            );
          } catch (e) {
            if (e instanceof ForaDaOrg) return { ok: false, erro: 'Anúncio não encontrado nesta organização' };
            throw e;
          }
        },
        gravarRascunho: (pv, id) => gravarRascunho(admin, orgId, userId, pv, { origem_id: null, pedido_id: id }),
      });
      if (r.tipo === 'nao_encontrado') return json({ erro: PEDIDO_NAO_ENCONTRADO }, 404);
      if (r.tipo === 'fechado') return json({ erro: r.motivo ?? PEDIDO_NAO_PENDENTE, estado: r.estado }, 409);
      return json({ operacao_id: r.operacao_id, itens: r.itens, expira_em: r.expira_em, pedido: r.pedido }, 201);
    }

    // aprovar_pedido
    const conf = lerConfirmar(bruto);
    if (!conf) return json({ erro: 'Pedido inválido.' }, 400);
    const r = await aprovarPedido({ pedidoId, operacaoId: conf.operacao_id, userId, confirmacoes: conf.confirmacoes }, orgId, {
      ...depsPortoesPedido(admin, orgId),
      async aprovar(org, pedido, operacao, user, confirmacoes) {
        const { data, error } = await admin.rpc('reajuste_aprovar_pedido', {
          p_org: org, p_pedido: pedido, p_operacao: operacao, p_user: user, p_confirmacoes: confirmacoes,
        });
        if (error && !(error.code === 'P0001' && /^(ocupado|sem_produto):/.test(error.message))) {
          throw new Error(`reajuste_aprovar_pedido: ${error.message}`);
        }
        return error ? error.message : String(data);
      },
    });
    if (!('publicar' in r)) return json(r.corpo, r.status);
    return publicarReajuste(admin, ctx, r.publicar, 'Não foi possível iniciar a execução. Tente aprovar de novo.');
  } catch (e) {
    if (e instanceof SemConexaoPedido) return json({ erro: MSG_SEM_CONEXAO }, 400);
    if (semAcesso(e)) return json({ erro: MSG_RECONECTAR }, 403);
    // Limite do ML na abertura é transitório: o pedido segue pendente (nada foi fechado nem gravado).
    if (bruto.etapa === 'preview_pedido' && statusML(e) === 429) return json({ erro: MSG_ML_OCUPADO }, 503);
    throw e;
  }
}

const MSG_ML_OCUPADO = 'O Mercado Livre está ocupado. Tente abrir de novo em instantes.';
const SETE_DIAS_MS = 7 * 24 * 60 * 60_000;

/** Pendentes da loja e os decididos dos últimos 7 dias (contexto), com a foto. Pendente vencido vira `expirado` e
 *  pendente de conexão revogada ou vencida vira `cancelado` aqui. */
async function listarPedidos(admin: Admin, orgId: string): Promise<Response> {
  const agora = new Date();
  const venc = await admin.from('agente_pedidos_preco').update({ estado: 'expirado', motivo: 'Pedido vencido (24 h)' })
    .eq('org_id', orgId).eq('estado', 'pendente').lte('expira_em', agora.toISOString());
  if (venc.error) throw new Error(`pedidos vencidos: ${venc.error.message}`);
  // Pendente de conexão revogada ou vencida (mesma fronteira de `situacaoDaConexao`) é cancelado, como nos portões.
  // Parte dos pendentes (poucos: teto diário × 24 h) e consulta só as conexões deles: nenhuma página de conexões mortas.
  const pend = await admin.from('agente_pedidos_preco').select('conexao_id').eq('org_id', orgId).eq('estado', 'pendente');
  if (pend.error) throw new Error(`pedidos pendentes: ${pend.error.message}`);
  const idsPend = [...new Set((pend.data ?? []).map((p) => String(p.conexao_id)))];
  const mortas = idsPend.length
    ? await admin.from('agente_conexoes').select('id').eq('org_id', orgId).in('id', idsPend)
      .or(`revogada_em.not.is.null,expira_em.lte.${agora.toISOString()}`)
    : { data: [], error: null };
  if (mortas.error) throw new Error(`conexões revogadas: ${mortas.error.message}`);
  const idsMortas = (mortas.data ?? []).map((c) => String(c.id));
  if (idsMortas.length) {
    const canc = await admin.from('agente_pedidos_preco')
      .update({ estado: 'cancelado', motivo: 'Conexão do agente revogada ou vencida', decidido_em: agora.toISOString() })
      .eq('org_id', orgId).eq('estado', 'pendente').in('conexao_id', idsMortas);
    if (canc.error) throw new Error(`pedidos de conexão revogada: ${canc.error.message}`);
  }
  const desde = new Date(agora.getTime() - SETE_DIAS_MS).toISOString();
  const { data, error } = await admin.from('agente_pedidos_preco')
    .select('id, conexao_id, ml_item_id, preco_pedido, foto, estado, motivo, criado_em, expira_em, decidido_em, operacao_id')
    .eq('org_id', orgId).or(`estado.eq.pendente,criado_em.gte.${desde}`)
    .order('criado_em', { ascending: false }).limit(100);
  if (error) throw new Error(`agente_pedidos_preco: ${error.message}`);
  const linhas = data ?? [];
  const ids = [...new Set(linhas.map((l) => String(l.conexao_id)))];
  const nomes = new Map<string, string>();
  if (ids.length) {
    const cx = await admin.from('agente_conexoes').select('id, nome').eq('org_id', orgId).in('id', ids);
    if (cx.error) throw new Error(`agente_conexoes: ${cx.error.message}`);
    for (const c of cx.data ?? []) nomes.set(String(c.id), String(c.nome));
  }
  return json({
    pedidos: linhas.map((l) => ({ ...l, preco_pedido: Number(l.preco_pedido), conexao_nome: nomes.get(String(l.conexao_id)) ?? null })),
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleOptions();
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  const body = await req.text();
  const admin = adminClient();
  try {
    if (req.headers.get('upstash-signature')) {
      if (!(await verificarAssinatura(req, body))) return new Response('Invalid signature', { status: 401, headers: corsHeaders });
      return await etapaQStash(admin, req, body);
    }
    return await usuario(admin, req, body);
  } catch (e) {
    console.error('[operacoes-massa]', e instanceof Error ? e.message : String(e));
    return json({ ok: false, erro: e instanceof Error ? e.message : String(e) }, 500);
  }
});
