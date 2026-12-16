// ADR-0174 — fiação real do motor de operações em massa (service role). Só ligação, nenhuma decisão: a regra vive
// em decidir.ts / executar.ts / executar-status.ts / validar.ts (vitest). Service role ignora RLS → toda query filtra por org_id.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import type { ResultadoCanal } from '../canais/contrato.ts';
import { qstashClient } from '../queue.ts';
import { buscarItensML, criarGetJson } from '../promocoes/ml.ts';
import { carregarCadastro, criarTarifaEm, lerAliquotas, type Cx } from '../promocoes/deps.ts';
import { projetarItem } from '../promocoes/sincronizar.ts';
import { contar } from '../promocoes/projecao.ts';
import { paginarTudo } from '../pagina.ts';
import type { Cadastro } from '../promocoes/cadastro.ts';
import type { Aliquotas, LinhaItem, ProjecaoCor, Semaforo } from '../promocoes/tipos.ts';
import { criarClienteML } from './ml.ts';
import { lerModoPiso } from '../preco/modo-piso.ts';
import type { PisoPlanilha } from '../preco/tipo-piso.ts';
import { semaforoReal, type LinhaCentral, type SemaforoExato } from './validar.ts';
import type { ProjecaoExata } from './simular.ts';
import type { DepsUnitario } from './unitario-kit.ts';
import { lerSalePriceML } from '../ml/sale-price.ts';
import type { DepsExecutar, ItemRow, OperacaoRow } from './executar.ts';
import type { DepsLaco } from './laco.ts';
import type { DepsStatus, OperacaoStatusRow } from './executar-status.ts';
import { lerStatusML, lerStatusMLEstrito } from './ml-status.ts';
import { getConnector } from '../canais/registry.ts';
import { motivoMigracaoPxvPorItem } from '../user-products/guard-migracao-pxv.ts';
import { prepararStatusOperador } from '../kit-variacao/politica.ts';
import { notificarCategoria } from '../notificacoes/config.ts';

const ITENS = 'operacoes_massa_itens';
const COLS_ITEM = 'ml_item_id, preco, status, conferencias, semaforo, confirmado_risco, proxima_conferencia, saida_pedida_em, etapa, preco_anterior, estado_anterior, offer_id';
export const COLS_CENTRAL = 'ml_item_id, status, titulo, preco_original, preco_min, preco_max, preco_sugerido, preco_promo, preco_avaliado, projecao, convite_aberto';
const ENVIANDO_PARADO_MS = 2 * 60_000; // mesmo limite da RPC operacoes_massa_reivindicar
// ponytail: teto por tempo. Passados 30 min, `candidate` é aceito como verdade (o ML reflete em ~2 min) e nova adesão posta.
// Sem expiração não dá: o ML devolve o mesmo CANDIDATE após a saída, e quem sai pelo Seller Center ficaria travado para
// sempre. Upgrade: persistir o CANDIDATE usado e liberar só com saída observada.
export const JANELA_PROPAGACAO_MS = 30 * 60_000;

const falhou = (onde: string, e: { message: string } | null) => { if (e) throw new Error(`${onde}: ${e.message}`); };
export const urlOperacoes = () => `${Deno.env.get('SUPABASE_URL')}/functions/v1/operacoes-massa`;
/** Ids do QStash só com [A-Za-z0-9_-] (mesmo filtro de promocoes/deps.ts). */
export const dedup = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_');
const agoraIso = () => new Date().toISOString();
// PostgREST devolve numeric como number, mas não custa garantir.
const numOuNull = (x: unknown) => (x == null ? null : Number(x));

export function linhaCentral(r: Record<string, unknown>): LinhaCentral {
  return {
    ml_item_id: String(r.ml_item_id), status: String(r.status), titulo: (r.titulo as string | null) ?? null,
    preco_original: numOuNull(r.preco_original), preco_min: numOuNull(r.preco_min), preco_max: numOuNull(r.preco_max), preco_sugerido: numOuNull(r.preco_sugerido),
    preco_promo: numOuNull(r.preco_promo), preco_avaliado: numOuNull(r.preco_avaliado),
    projecao: (r.projecao as ProjecaoCor[] | null) ?? [], convite_aberto: r.convite_aberto === true,
  };
}

/**
 * Semáforo com a tarifa EXATA do preço (Ajuste 5): reprojeta o anúncio pelo mesmo caminho do sync (projetarItem +
 * tarifaEm com cache `promo:`), com o preço pedido no lugar do avaliado. Cadastro e alíquotas carregados 1x.
 */
export function criarSemaforoExato(admin: SupabaseClient, cx: Cx, modo?: () => Promise<PisoPlanilha>): SemaforoExato {
  const projetar = criarProjecaoExata(admin, cx, modo);
  return async (l, preco) => (await projetar(l, preco))?.pior_semaforo ?? 'indisponivel';
}

/** Projeção completa no preço exato — fonte da simulação de desconto e da trava acima (mesmo número).
 *  `modo`: leitura do modo já feita por quem chama (uma por execução, ADR-0212 E2); sem ela, lê aqui. */
export function criarProjecaoExata(admin: SupabaseClient, cx: Cx, modo = () => lerModoPiso(admin, cx.orgId)): ProjecaoExata {
  const get = criarGetJson(cx.token);
  const tarifaEm = criarTarifaEm(cx);
  let base: Promise<[Cadastro, Aliquotas | null]> | null = null;
  return async (l, preco) => {
    // Modo lido 1x junto do cadastro; erro de leitura propaga como o do cadastro.
    base ??= Promise.all([modo().then((m) => carregarCadastro(admin, cx.orgId, m)), lerAliquotas(admin, cx.orgId)]);
    const [cad, aliq] = await base;
    if (!aliq) return null;
    const ml = (await buscarItensML(get, [l.ml_item_id])).get(l.ml_item_id) ?? null;
    // Convidado com min/max nulos: precoAvaliado = preco_sugerido (o pedido) e não roda o "até quanto".
    const r = await projetarItem({
      ml_item_id: l.ml_item_id, status: 'candidate', preco_original: null, preco_promo: preco, preco_sugerido: preco,
      preco_min: null, preco_max: null, ml_pct: null, vendedor_pct: null, estoque_min: null, estoque_max: null,
    }, ml, cad, aliq, tarifaEm);
    return { projecao: r.projecao, pior_semaforo: r.pior_semaforo };
  };
}

/** Kit vinculado → anúncio avulso da base (unitario-kit.ts). Mesma âncora do kit: família mais recente (ADR-0151). */
export function criarDepsUnitario(admin: SupabaseClient, cx: Cx): DepsUnitario {
  return {
    async baseDoKit(kitItemId) {
      const { data: kit, error } = await admin.from('familias').select('kit_base_codigo_pai, kit_multiplicador')
        .eq('org_id', cx.orgId).eq('ml_item_id', kitItemId).not('kit_base_codigo_pai', 'is', null)
        .order('criado_em', { ascending: false }).limit(1).maybeSingle();
      falhou('familias (kit)', error);
      if (!kit?.kit_base_codigo_pai || !(Number(kit.kit_multiplicador) >= 2)) return null;
      const base = kit.kit_base_codigo_pai as string;
      const [pai, porSku] = await Promise.all([
        admin.from('anuncios_externos').select('item_externo_id')
          .eq('org_id', cx.orgId).eq('canal', 'mercado_livre').eq('codigo_pai', base).not('item_externo_id', 'is', null),
        admin.from('anuncios_externos_itens').select('item_externo_id, anuncios_externos!inner(codigo_pai)')
          .eq('org_id', cx.orgId).eq('anuncios_externos.codigo_pai', base).eq('retirado', false).not('item_externo_id', 'is', null),
      ]);
      falhou('anuncios_externos (base)', pai.error);
      falhou('anuncios_externos_itens (base)', porSku.error);
      const itens = new Set([...(pai.data ?? []), ...(porSku.data ?? [])].map((r) => String(r.item_externo_id)));
      // ponytail: base com mais de um anúncio (UP por SKU, partição) → sem bloco; escolher qual exigiria regra nova.
      return itens.size === 1 ? { item_id: [...itens][0], unidades: Number(kit.kit_multiplicador) } : null;
    },
    async componentesDoKitVirtual(kitItemId) {
      const { data: kit, error } = await admin.from('kits_virtuais').select('id')
        .eq('org_id', cx.orgId).eq('ml_item_id', kitItemId).eq('status', 'publicado')
        .order('criado_em', { ascending: false }).limit(1).maybeSingle();
      falhou('kits_virtuais', error);
      if (!kit) return null;
      const { data: comps, error: e2 } = await admin.from('kits_virtuais_componentes')
        .select('item_externo_id, quantidade, codigo')
        .eq('org_id', cx.orgId).eq('kit_id', kit.id).order('ordem');
      falhou('kits_virtuais_componentes', e2);
      // ponytail: peça sem anúncio local (família legada) → sem bloco; soma parcial daria veredito falso.
      if (!comps?.length || comps.some((c) => !c.item_externo_id)) return null;
      return comps.map((c) => ({ item_id: String(c.item_externo_id), quantidade: Number(c.quantidade), codigo: c.codigo ?? null }));
    },
    async precoAtual(itemId) {
      const v = await lerSalePriceML(cx.token, itemId);
      return v ? { preco: v.preco, precoRegular: v.precoRegular } : null;
    },
  };
}

/**
 * `chave` = id da mensagem QStash que está sendo processada (`upstash-message-id`, igual nas reentregas):
 * a continuação de uma mensagem tem sempre o mesmo deduplicationId, e mensagens diferentes nunca colidem.
 */
export function depsLaco(admin: SupabaseClient, op: { id: string; org_id: string }, chave: string): DepsLaco {
  const linhas = (data: unknown): ItemRow[] => ((data ?? []) as Record<string, unknown>[])
    .map((r) => ({
      ...(r as unknown as ItemRow), preco: numOuNull(r.preco), preco_anterior: numOuNull(r.preco_anterior),
      // Reverter de alterar_preco: o preço que a operação de origem deixou (gravado na criação).
      preco_esperado: numOuNull((r.estado_anterior as { preco_esperado?: unknown } | null)?.preco_esperado),
    }));
  const publicar = async (etapa: 'executar' | 'conferir', delay?: number) => {
    await qstashClient().publishJSON({
      url: urlOperacoes(), body: { etapa, operacao_id: op.id }, retries: 3,
      ...(delay ? { delay } : {}), deduplicationId: dedup(`${etapa}_${op.id}_${chave}`),
    });
  };

  return {
    agora: () => Date.now(),

    async reivindicar(operacaoId, mlItemId) {
      const { data, error } = await admin.rpc('operacoes_massa_reivindicar', { p_org: op.org_id, p_operacao: operacaoId, p_ml_item: mlItemId });
      falhou('reivindicar', error);
      return data === true;
    },

    async itensPendentes(_operacaoId, limite) {
      const parado = new Date(Date.now() - ENVIANDO_PARADO_MS).toISOString();
      const { data, error } = await admin.from(ITENS).select(COLS_ITEM).eq('org_id', op.org_id).eq('operacao_id', op.id)
        .or(`status.eq.pendente,and(status.eq.enviando,atualizado_em.lt.${parado})`)
        .order('ml_item_id').limit(limite);
      falhou('itensPendentes', error);
      return linhas(data);
    },

    async temEnviando() {
      const { count, error } = await admin.from(ITENS).select('ml_item_id', { count: 'exact', head: true }).eq('org_id', op.org_id).eq('operacao_id', op.id)
        .eq('status', 'enviando');
      falhou('temEnviando', error);
      return (count ?? 0) > 0;
    },

    async itensAConferir() {
      const { data, error } = await admin.from(ITENS).select(COLS_ITEM).eq('org_id', op.org_id).eq('operacao_id', op.id)
        .eq('status', 'saida_solicitada').not('proxima_conferencia', 'is', null).order('ml_item_id');
      falhou('itensAConferir', error);
      return linhas(data);
    },

    async gravarItem(_operacaoId, mlItemId, campos) {
      const { error } = await admin.from(ITENS).update({ ...campos, atualizado_em: agoraIso() }).eq('org_id', op.org_id).eq('operacao_id', op.id).eq('ml_item_id', mlItemId);
      falhou('gravarItem', error);
    },

    continuar: (delaySeg) => publicar('executar', delaySeg),
    agendarConferencia: (delaySeg) => publicar('conferir', delaySeg),

    async concluir() {
      const { error } = await admin.from('operacoes_massa').update({ status: 'concluida', concluido_em: agoraIso() })
        .eq('org_id', op.org_id).eq('id', op.id);
      falhou('concluir', error);
    },
  };
}

export function depsExecutar(admin: SupabaseClient, cx: Cx, op: OperacaoRow, chave: string): DepsExecutar {
  // Uma projeção (cadastro + alíquotas carregados 1×) para a trava e para o espelho do preço; o modo, lido 1× e
  // compartilhado entre a trava e a projeção exata (ADR-0212 E2).
  let modoLido: Promise<PisoPlanilha> | null = null;
  const modo = () => (modoLido ??= lerModoPiso(admin, op.org_id));
  const projetar = criarProjecaoExata(admin, cx, modo);
  const semaforoExato: SemaforoExato = async (l, preco) => (await projetar(l, preco))?.pior_semaforo ?? 'indisponivel';
  const syncEmCurso = async (promocaoId: string): Promise<boolean> => {
    const { data, error } = await admin.from('ml_promocoes').select('rodada_em_curso')
      .eq('org_id', op.org_id).eq('promocao_id', promocaoId).maybeSingle();
    falhou('syncEmCurso', error);
    return data?.rodada_em_curso != null;
  };
  return {
    ...depsLaco(admin, op, chave),
    ml: criarClienteML(cx.token),

    async semaforoAtual(promocaoId, mlItemId, preco): Promise<Semaforo | null> {
      const { data, error } = await admin.from('ml_promocao_itens').select(COLS_CENTRAL)
        .eq('org_id', op.org_id).eq('promocao_id', promocaoId).eq('ml_item_id', mlItemId).maybeSingle();
      falhou('semaforoAtual', error);
      if (!data) return null;
      return semaforoReal(linhaCentral(data), preco, semaforoExato, await modo());
    },

    async espelharStatusCentral(promocaoId, tipo, mlItemId, espelho) {
      const tab = admin.from('ml_promocao_itens');
      // DEAL: saiu volta a convidado; SMART: o item some da campanha (o sync também o apagaria).
      const q = espelho === 'saiu' && tipo === 'SMART'
        ? tab.delete()
        // A marca de convite de outro horário vale só até a próxima mudança; o sync a refaz se o ML abrir outro.
        : tab.update({ status: espelho === 'saiu' ? 'candidate' : espelho, convite_aberto: false });
      const { error } = await q.eq('org_id', op.org_id).eq('promocao_id', promocaoId).eq('ml_item_id', mlItemId);
      falhou('espelharStatusCentral', error);
    },

    async espelharPreco(promocaoId, mlItemId, preco, estados = ['pending', 'started']) {
      // Achado Codex P2: com sync em curso ele mesmo grava o estado real do ML — não disputar a linha.
      if (await syncEmCurso(promocaoId)) return;
      const linha = () => admin.from('ml_promocao_itens');
      const { data, error } = await linha().select(COLS_CENTRAL)
        .eq('org_id', op.org_id).eq('promocao_id', promocaoId).eq('ml_item_id', mlItemId).maybeSingle();
      falhou('espelharPreco.ler', error);
      if (!data) return;
      // Líquido no preço aplicado pelo mesmo caminho da trava. Sem projeção (achado Codex P2): o preço confirmado
      // entra com o líquido INDISPONÍVEL — nunca preço novo com líquido velho; o sync recalcula depois.
      const central = linhaCentral(data);
      const r = await projetar(central, preco).catch(() => null);
      const semCalculo = central.projecao.map((c) => ({
        ...c, comissao_pct: null, comissao_fixa: null, frete: null, aliquota_pct: null,
        liquido: null, ate_quanto: null, ate_quanto_motivo: null, semaforo: 'indisponivel' as const, motivo: 'erro_tarifa' as const,
      }));
      const patch = r
        ? { preco_promo: preco, preco_avaliado: preco, projecao: r.projecao, pior_semaforo: r.pior_semaforo }
        : { preco_promo: preco, preco_avaliado: preco, projecao: semCalculo, pior_semaforo: 'indisponivel' };
      // Padrão só participando: um lote do sync que voltou a gravar `candidate` não fica com preço aplicado.
      // `candidate` só no `mudou` de oferta fixa (preço novo do convite lido agora do ML).
      const upd = await linha().update(patch).eq('org_id', op.org_id).eq('promocao_id', promocaoId).eq('ml_item_id', mlItemId)
        .in('status', estados);
      falhou('espelharPreco', upd.error);
    },

    async adesaoRecente(promocaoId, mlItemId) {
      // `atualizado_em` é a última gravação do item: a da escrita ou depois dela, então a janela só erra para mais.
      const { data, error } = await admin.from(ITENS).select('operacao_id, operacoes_massa!inner(acao)')
        .eq('org_id', op.org_id).eq('promocao_id', promocaoId).eq('ml_item_id', mlItemId).neq('operacao_id', op.id)
        .eq('operacoes_massa.acao', 'aderir').or('etapa.eq.escrita_pedida,status.in.(aplicado,ja_estava)')
        .gt('atualizado_em', new Date(Date.now() - JANELA_PROPAGACAO_MS).toISOString()).limit(1);
      falhou('adesaoRecente', error);
      return (data ?? []).length > 0;
    },

    async adquirirEscrita(operacaoId, mlItemId, campos) {
      const { data, error } = await admin.from(ITENS).update({ ...campos, atualizado_em: agoraIso() })
        .eq('org_id', op.org_id).eq('operacao_id', operacaoId).eq('ml_item_id', mlItemId)
        .eq('status', 'enviando').is('etapa', null).select('ml_item_id');
      falhou('adquirirEscrita', error);
      return (data ?? []).length > 0;
    },

    async recontarCentral(promocaoId) {
      const linhas = await paginarTudo<Pick<LinhaItem, 'status' | 'pior_semaforo' | 'ml_pct' | 'preco_avaliado'>>((de, ate) =>
        admin.from('ml_promocao_itens').select('ml_item_id, status, pior_semaforo, ml_pct, preco_avaliado')
          .eq('org_id', op.org_id).eq('promocao_id', promocaoId).order('ml_item_id').range(de, ate) as never);
      // Achado Codex P2: só sem rodada do sync reservada (atômico no UPDATE) — com sync em curso, o concluir dele conta.
      const { error } = await admin.from('ml_promocoes').update({ contagem: contar(linhas) })
        .eq('org_id', op.org_id).eq('promocao_id', promocaoId).is('rodada_em_curso', null);
      falhou('recontarCentral', error);
    },
  };
}

/** Pausar/reativar: leitura e escrita pelo conector ML (ADR-0060), token da conexão da org. */
/** `kitLigado`: módulo `kit_variacao` lido no embed da linha da operação (`EMBED_MODULOS`), sem consulta nova. */
export function depsStatus(admin: SupabaseClient, cx: Cx, op: OperacaoStatusRow, chave: string, kitLigado: boolean): DepsStatus {
  const conn = getConnector('mercado_livre');
  const ctx = { getToken: () => Promise.resolve(cx.token) };
  return {
    ...depsLaco(admin, op, chave),
    lerStatus: (mlItemId) => lerStatusML(cx.token, mlItemId), // 401/403 lança SemAcessoStatusML (fatal)
    migracaoPxv: (mlItemId) => motivoMigracaoPxvPorItem(admin, op.org_id, mlItemId),
    // Manual (sem opts): nunca devolve `full` (ADR-0223), então o valor é sempre void.
    atualizarStatus: (mlItemId, alvo) => conn.atualizarStatus(ctx, mlItemId, alvo) as Promise<ResultadoCanal<void>>,
    prepararKit: (mlItemId, alvo) => prepararStatusOperador(admin, {
      orgId: op.org_id, mlItemId, alvo, ligado: kitLigado, origem: op.id,
      lerStatus: (id) => lerStatusMLEstrito(cx.token, id),
      alertar: (texto) => notificarCategoria(admin, op.org_id, 'estoque', texto),
    }),
    async encerrarRestantes(mensagem) {
      const { error } = await admin.from(ITENS).update({ status: 'erro', mensagem, atualizado_em: agoraIso() })
        .eq('org_id', op.org_id).eq('operacao_id', op.id).in('status', ['pendente', 'enviando']);
      falhou('encerrarRestantes', error);
    },
  };
}

/** Quais ids são anúncios da org (mesmas 3 fontes de status-publicados) e quais são Kit Virtual. */
export async function idsDaOrg(admin: SupabaseClient, orgId: string, ids: string[]): Promise<{ daOrg: Set<string>; kits: Set<string> }> {
  const daOrg = new Set<string>();
  const kits = new Set<string>();
  // Blocos de 100: `.in()` com 500 ids (~7 KB) encosta no limite de URL do PostgREST.
  for (let i = 0; i < ids.length; i += 100) {
    const bloco = ids.slice(i, i + 100);
    const [f, e, u, k] = await Promise.all([
      admin.from('familias').select('ml_item_id').eq('org_id', orgId).in('ml_item_id', bloco),
      admin.from('anuncios_externos').select('item_externo_id').eq('org_id', orgId).in('item_externo_id', bloco),
      admin.from('anuncios_externos_itens').select('item_externo_id').eq('org_id', orgId).in('item_externo_id', bloco),
      admin.from('kits_virtuais').select('ml_item_id').eq('org_id', orgId).eq('status', 'publicado').in('ml_item_id', bloco),
    ]);
    for (const [onde, r] of [['familias', f], ['anuncios_externos', e], ['anuncios_externos_itens', u], ['kits_virtuais', k]] as const) falhou(onde, r.error);
    for (const r of f.data ?? []) daOrg.add(String(r.ml_item_id));
    for (const r of e.data ?? []) daOrg.add(String(r.item_externo_id));
    for (const r of u.data ?? []) daOrg.add(String(r.item_externo_id));
    for (const r of k.data ?? []) kits.add(String(r.ml_item_id));
  }
  for (const id of kits) daOrg.add(id); // kit é da org; a recusa vem pelo motivo "Kit Virtual"
  return { daOrg, kits };
}

/** Encerra a operação sem executar (módulo desligado, sem conexão, promoção encerrada): nada fica em andamento. */
export async function encerrarComErro(admin: SupabaseClient, op: { id: string; org_id: string }, mensagem: string): Promise<void> {
  const itens = await admin.from(ITENS).update({ status: 'erro', mensagem, proxima_conferencia: null, atualizado_em: agoraIso() })
    .eq('org_id', op.org_id).eq('operacao_id', op.id).in('status', ['pendente', 'enviando', 'saida_solicitada']);
  falhou('encerrarComErro', itens.error);
  const r = await admin.from('operacoes_massa').update({ status: 'concluida', concluido_em: agoraIso() })
    .eq('org_id', op.org_id).eq('id', op.id);
  falhou('encerrarComErro.concluir', r.error);
}
