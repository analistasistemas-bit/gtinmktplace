// E6b (ADR-0094): push de estoque por VALOR ABSOLUTO para os canais publicados.
// Chamado pela fila serial estoque-{orgId} (parallelism=1), então a ordem é garantida
// e repetir é sempre seguro.
//
// O miolo vive aqui, com dependências injetadas: sem isso o teste com o conector
// `fake` não roda — resolverConexao devolveria null para um canal sem credencial real
// e getValidAccessTokenConexao é específico do ML.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { resolverConexao } from '../_shared/canais/conexao.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { MSG_FULL_OPERADOR } from '../_shared/ml/full.ts';
import { baseTemFullML } from '../_shared/ml/base-full.ts';
import { getConnector } from '../_shared/canais/registry.ts';
import { resolverAlvosPush, type AlvoPush } from '../_shared/estoque/alvos.ts';
import { confirmarPush, lerPedidosPush, lerReservasFull, vendavel } from '../_shared/estoque/reserva-full.ts';
import { listarKitsVivos, resolverOrigemEstoque, saldoDoKit } from '../_shared/estoque/kit.ts';
import { EMBED_MODULOS, kitLigado, podeEscreverQuantidade, skusParticipantes } from '../_shared/kit-variacao/politica.ts';
import { criarTransferencia } from '../_shared/kit-variacao/saga.ts';
import { codigosDosKits, kitsDosCodigos } from '../_shared/kit-variacao/reposicao.ts';
import type { SincronizarEstoqueJob } from '../_shared/queue.ts';
import type { ChannelConnector, ContextoCanal } from '../_shared/canais/contrato.ts';
import { notificarCategoria } from '../_shared/notificacoes/config.ts';
import { paginarTudo } from '../_shared/pagina.ts';
import {
  montarMensagemEstoqueZerado, montarMensagemTetoAnuncio, montarMensagemVoltaAoAr, type VariacaoZerada,
} from '../_shared/notificacoes/estoque.ts';

/**
 * Obtenção de token POR CANAL. Hoje só o ML existe; a Shopee entra aqui no E5.
 * Um mapa explícito impede que a semântica de refresh rotativo do ML seja aplicada
 * silenciosamente a outro canal quando ele chegar.
 */
export function fabricarTokenPadrao(
  canal: string, conexao: unknown,
): (() => Promise<string>) | null {
  if (canal === 'mercado_livre') {
    return () => getValidAccessTokenConexao(conexao as Parameters<typeof getValidAccessTokenConexao>[0]);
  }
  return null;
}

export interface DepsSincronizacao {
  admin: SupabaseClient;
  resolverConexao: typeof resolverConexao;
  getConnector: typeof getConnector;
  /** OBRIGATORIAMENTE injetável — ver comentário no topo. */
  fabricarToken: (canal: string, conexao: unknown) => (() => Promise<string>) | null;
  /** Injetável para o teste ver o texto do alerta sem Telegram nem tabela (ADR-0134). */
  notificar?: typeof notificarCategoria;
  /** ADR-0200: `enfileirarSaga` de queue.ts (injetado: o qstash não carrega no vitest). */
  enfileirarSaga: (transferenciaId: string, orgId: string) => Promise<void>;
  /** ADR-0223: `shipping.logistic_type` do item (`buscarItemML`). Injetado: o teste não fala com o ML. */
  /** ADR-0223 §5: `itemNoFullML` (itens, cópias de catálogo e meli_facility); id no Full, null, ou lança se ilegível. */
  itemNoFullML: (token: string, ids: string[]) => Promise<string | null>;
  /** ADR-0223: a base do kit vinculado tem item no Full? Ausente = leitura real pelo multiget. */
  baseTemFull?: (orgId: string, baseCodigoPai: string) => Promise<boolean | 'erro'>;
  /** ADR-0223 §5: oferta do UP do SKU de kit com variação tem Full (`lerOferta(...).temFull`). Lança em falha. */
  temFullKit: (orgId: string, upId: string, itemIds: string[]) => Promise<boolean>;
}

export interface RespostaSincronizacao { status: number; body: Record<string, unknown> }

/**
 * ADR-0111 — devolve o anúncio de `pausado` para `ativo` depois de uma reposição.
 *
 * O status é LIDO antes de escrever, por dois motivos. Idempotência: o QStash reentrega o job e a
 * reconciliação repete o push, então agir às cegas viraria N escritas para o mesmo fim. E porque
 * só `pausado` é reversível sem decisão humana — `moderado`, `encerrado`, `inativo` e
 * `indisponivel` ficam intocados (forçar `active` num anúncio moderado é a escrita que fez o ML
 * cancelar um anúncio em 2026-08-06).
 *
 * 'retentavel' = quem chama devolve 500 e o QStash tenta de novo. Erro definitivo é só logado: o
 * saldo já chegou ao canal e é a verdade; a reativação tenta de novo na próxima reposição.
 */
async function reativarSePausado(
  conn: ChannelConnector, ctx: ContextoCanal, canal: string, itemExternoId: string,
  /** Só com o item lido pausado, antes do PUT: `true` não reativa. */
  bloquear?: () => Promise<boolean>,
): Promise<'ok' | 'retentavel' | 'reativado'> {
  const vivo = await conn.lerStatus(ctx, [itemExternoId]);
  if (vivo[itemExternoId]?.status !== 'pausado') return 'ok';
  if (bloquear && await bloquear()) return 'ok';

  const r = await conn.atualizarStatus(ctx, itemExternoId, 'ativo', { automatico: true });
  // ADR-0223: item Full não foi tocado — não é "voltou ao ar".
  if (r.ok && r.valor && r.valor.full) {
    console.log('estoque_status_full', canal, itemExternoId);
    return 'ok';
  }
  if (r.ok) {
    console.log('estoque_reativou_anuncio', canal, itemExternoId);
    // 'reativado' só sai na transição real (leu pausado + PUT ok) — é a própria dedup do aviso de
    // volta ao ar (ADR-0134): na reentrega do QStash o anúncio já está ativo e nada é enviado.
    return 'reativado';
  }
  if (r.erro?.retentavel) return 'retentavel';
  console.error('estoque_reativar_definitivo', canal, itemExternoId, r.erro);
  return 'ok';
}

/**
 * ADR-0111 estendido ao Kit Virtual (emenda 2026-10-28 do ADR-0154). O ML pausa o kit quando um
 * componente zera e NÃO o reativa quando o componente volta (MLB5433591725 ficou pausado com 100
 * em estoque) — e o kit nunca é alvo de push, então a reativação do componente não o alcança.
 *
 * O kit continua fora do push de estoque (o ML calcula o saldo dele): aqui só se escreve status,
 * e só se TODOS os componentes têm saldo local para pelo menos 1 kit — reativar com um componente
 * zerado seria publicar o que não dá para vender. Componente que é kit vinculado (ADR-0151) tem o
 * saldo derivado da base, por isso passa por `resolverOrigemEstoque`; origem não resolvida = não
 * reativa (o operador ainda pode reativar no ML).
 */
async function reativarKitsVirtuais(
  admin: SupabaseClient, orgId: string, conn: ChannelConnector, ctx: ContextoCanal,
  itensRepostos: string[], itemNoFull: DepsSincronizacao['itemNoFullML'], notificar: typeof notificarCategoria,
): Promise<{ retentavel: boolean; reativados: Origem[] }> {
  const out = { retentavel: false, reativados: [] as Origem[] };
  if (itensRepostos.length === 0) return out;

  // Erro de leitura LANÇA: quem chama trata como retentável. Engolir o erro deixaria a composição
  // vazia e o kit seria reativado sem nenhum componente conferido.
  const { data: tocados, error: e1 } = await admin.from('kits_virtuais_componentes')
    .select('kit_id').eq('org_id', orgId).in('item_externo_id', itensRepostos);
  if (e1) throw new Error(`kits_virtuais_componentes: ${e1.message}`);
  const kitIds = [...new Set((tocados ?? []).map((c) => c.kit_id as string))];
  if (kitIds.length === 0) return out;

  const { data: kits, error: e2 } = await admin.from('kits_virtuais')
    .select('id, ml_item_id, titulo, ml_permalink')
    .eq('org_id', orgId).eq('status', 'publicado').in('id', kitIds);
  if (e2) throw new Error(`kits_virtuais: ${e2.message}`);
  const { data: comps, error: e3 } = await admin.from('kits_virtuais_componentes')
    .select('kit_id, codigo, quantidade, item_externo_id').eq('org_id', orgId).in('kit_id', kitIds);
  if (e3) throw new Error(`kits_virtuais_componentes: ${e3.message}`);

  const reservas = await lerReservasFull(admin, orgId); // ADR-0236: componente reservado para o Full não religa o kit
  for (const kit of kits ?? []) {
    const componentes = (comps ?? []).filter((x) => x.kit_id === kit.id);
    if (!kit.ml_item_id || componentes.length === 0) continue;
    let todosComSaldo = true;
    for (const c of componentes) {
      const origem = await resolverOrigemEstoque(admin, orgId, c.codigo as string);
      if (origem.erro) { todosComSaldo = false; break; }
      // Família canônica, mesma âncora do ledger (`order by f.criado_em desc limit 1`, ver kit.ts).
      const { data: canon, error: e4 } = await admin.from('variacoes')
        .select('estoque, familias!inner(criado_em)')
        .eq('org_id', orgId).eq('codigo', origem.codigoCanonico)
        .order('criado_em', { referencedTable: 'familias', ascending: false })
        .limit(1).maybeSingle();
      if (e4) throw new Error(`variacoes ${origem.codigoCanonico}: ${e4.message}`);
      const saldo = saldoDoKit(vendavel(reservas, origem.codigoCanonico, (canon?.estoque as number) ?? 0), origem.multiplicador);
      if (saldo < ((c.quantidade as number) ?? 1)) { todosComSaldo = false; break; }
    }
    if (!todosComSaldo) continue;

    // ADR-0223 §5: kit ou componente no Full não é reativado pela automação e o operador é avisado (chave por kit).
    // Lido só com o kit pausado, antes do PUT. Leitura que falha segura este kit e o job repete; os outros seguem.
    const ids = [kit.ml_item_id as string, ...componentes.map((c) => c.item_externo_id as string).filter(Boolean)];
    const bloquear = async () => {
      let full: string | null;
      try {
        full = await itemNoFull(await ctx.getToken(), ids);
      } catch (e) {
        console.error('estoque_kit_virtual_logistica_falhou', kit.ml_item_id, String(e));
        out.retentavel = true;
        return true;
      }
      if (!full) return false;
      console.log('estoque_kit_virtual_full', kit.ml_item_id, full);
      await notificar(admin, orgId, 'estoque',
        `🧩 Kit virtual ${(kit.titulo as string | null) ?? kit.ml_item_id} não foi reativado: o anúncio ${full} está no `
          + `Mercado Envios Full. ${MSG_FULL_OPERADOR}`,
        { chave: `kit_virtual_full:${kit.id}` },
      ).catch((e) => console.error('estoque_alerta_kit_virtual_full_falhou', kit.ml_item_id, String(e)));
      return true;
    };

    const r = await reativarSePausado(conn, ctx, 'mercado_livre', kit.ml_item_id as string, bloquear);
    if (r === 'retentavel') out.retentavel = true;
    if (r === 'reativado') {
      out.reativados.push({
        codigoPai: kit.ml_item_id as string,
        produto: (kit.titulo as string | null) ?? null,
        permalink: (kit.ml_permalink as string | null) ?? null,
      });
    }
  }
  return out;
}

interface ContextoAlerta {
  orgId: string;
  codigoPai: string;
  produto: string | null;
  permalink: string | null;
  /** Rótulo de cada SKU do produto, para nomear a variação zerada na mensagem. */
  rotuloPorSku: Map<string, { nome: string | null; cor: string | null }>;
  estoquePorSku: Record<string, number>;
  /**
   * Existe anúncio publicado do produto — NÃO é "este push tem alvos". Na venda, o job carrega o
   * canal onde ela ocorreu e `resolverAlvosPush` exclui esse canal (já se decrementou sozinho);
   * com um canal só, `alvos` fica vazio justamente quando o anúncio acabou de ser pausado por
   * falta de estoque. Sem anúncio nenhum não há "anúncio pausado" a anunciar: marca e não envia.
   */
  temAnuncio: boolean;
}

/**
 * ADR-0134 — avisa que o estoque zerou (e que, se tudo zerou, o anúncio saiu do ar).
 *
 * A transição vem de `estoque_movimentos` (>0 → 0), não do saldo atual: `variacoes.estoque = 0`
 * não diz QUANDO zerou e re-alertaria a cada push. A dedup é a marca `alertado_em`, gravada com
 * `is('alertado_em', null)` + `select()` — só o que a marcação devolve é notificado, então a
 * reentrega do QStash (push idempotente, repete de propósito) não duplica o aviso.
 *
 * Best-effort: falha aqui é logada e não derruba o push, que já cumpriu seu papel.
 *
 * ADR-0200: o aviso acompanha o envio confirmado. `fora`: SKUs cujo alvo saiu do push sem PUT (kit com variação),
 * nem marcados nem anunciados. `so` e `soLocais`: caminho da saga, só os códigos com a redução confirmada e só
 * movimentos locais (o da própria transferência — montar, repor, sair_sobra — não é "estoque zerado").
 * `pausadoConfirmado: false`: algum SKU do anúncio ainda não teve o zero confirmado, então o texto não afirma
 * "anúncio pausado". Filtros no servidor e leitura paginada: pendentes deliberados não escondem elegíveis.
 */
async function alertarEstoqueZerado(
  admin: SupabaseClient, notificar: typeof notificarCategoria, ctx: ContextoAlerta,
  f: { fora?: string[]; so?: string[]; soLocais?: boolean; pausadoConfirmado?: boolean } = {},
): Promise<void> {
  try {
    type Mov = { id: string; codigo: string; criado_em: string; ordem: number | null };
    const candidatos = await paginarTudo<Mov>((de, ate) => {
      let q = admin.from('estoque_movimentos')
        .select('id, codigo, criado_em, ordem')
        .eq('org_id', ctx.orgId).eq('codigo_pai', ctx.codigoPai)
        .eq('estoque_resultante', 0).gt('estoque_anterior', 0)
        .is('alertado_em', null);
      if (f.so) q = q.in('codigo', f.so);
      if (f.fora && f.fora.length > 0) q = q.not('codigo', 'in', `(${f.fora.map((c) => `"${c}"`).join(',')})`);
      if (f.soLocais) q = q.is('transferencia_id', null);
      return q.order('id').range(de, ate);
    });
    const ids = candidatos.map((m) => m.id);
    if (ids.length === 0) return;

    const { data: marcados } = await admin.from('estoque_movimentos')
      .update({ alertado_em: new Date().toISOString() })
      .in('id', ids).is('alertado_em', null)
      .select('id, codigo');

    // Zero já reposto depois (ex.: kit_saida sem aviso e depois kit_entrada): é história, não estoque zerado.
    // Fica marcado e sem aviso — a venda seguinte não pode anunciar como zerada uma cor que voltou a ter saldo.
    // Lido DEPOIS da marca: reposição gravada até aqui entra na conta. Ordem do ledger pela `ordem` (sequência
    // no insert); linha legada sem `ordem` cai no `criado_em`, com 1h de folga na busca (now() é o início da transação).
    const desde = new Date(Math.min(...candidatos.map((m) => Date.parse(m.criado_em))) - 3_600_000).toISOString();
    // Falha aqui não pode perder o aviso de um zero real (a marca já foi gravada): sem a leitura, avisa como antes.
    const reposicoes = await paginarTudo<Omit<Mov, 'id'>>((de, ate) =>
      admin.from('estoque_movimentos')
        .select('codigo, criado_em, ordem')
        .eq('org_id', ctx.orgId).eq('codigo_pai', ctx.codigoPai)
        .in('codigo', [...new Set(candidatos.map((m) => m.codigo))])
        .gt('estoque_resultante', 0).gt('criado_em', desde)
        .order('id').range(de, ate))
      .catch((e) => { console.error('estoque_alerta_reposicoes_falhou', ctx.codigoPai, String(e)); return []; });
    const depois = (r: Omit<Mov, 'id'>, m: Mov) => (r.ordem != null && m.ordem != null
      ? r.ordem > m.ordem
      : Date.parse(r.criado_em) > Date.parse(m.criado_em));
    const superados = new Set(candidatos
      .filter((m) => reposicoes.some((r) => r.codigo === m.codigo && depois(r, m))).map((m) => m.id));
    const codigos = [...new Set((marcados ?? []).filter((m) => !superados.has(m.id as string)).map((m) => m.codigo as string))];
    if (codigos.length === 0) return;
    // Marcado mas não enviado: publicar um produto velho não pode despejar a história inteira de
    // zeradas de uma vez (mesmo erro do primeiro run do alerta de cancelamento, ADR-0121).
    if (!ctx.temAnuncio) return;

    const zeradas: VariacaoZerada[] = codigos.map((codigo) => ({
      codigo,
      nome: ctx.rotuloPorSku.get(codigo)?.nome ?? null,
      cor: ctx.rotuloPorSku.get(codigo)?.cor ?? null,
    }));
    const totais = Object.values(ctx.estoquePorSku);
    const todos = totais.length > 0 && totais.every((q) => q <= 0);
    await notificar(admin, ctx.orgId, 'estoque', montarMensagemEstoqueZerado({
      produto: ctx.produto,
      codigoPai: ctx.codigoPai,
      zeradas,
      produtoInteiroZerado: todos,
      semSituacao: todos && !(f.pausadoConfirmado ?? true),
      permalink: ctx.permalink,
    }));
  } catch (e) {
    console.error('estoque_alerta_zerado_falhou', ctx.codigoPai, String(e));
  }
}

/**
 * ADR-0200 (revisão final, achado 5): a saga confirmou no ML a redução destes SKUs para zero. Só agora o aviso de
 * "estoque zerado" (ADR-0134) sai para eles, com a mesma marca `alertado_em` e por produto. Best-effort.
 */
export async function alertarZeradosConfirmados(
  admin: SupabaseClient, notificar: typeof notificarCategoria, orgId: string, codigos: string[],
): Promise<void> {
  if (codigos.length === 0) return;
  try {
    const { data, error } = await admin.from('estoque_movimentos').select('codigo_pai')
      .eq('org_id', orgId).in('codigo', codigos).eq('estoque_resultante', 0).gt('estoque_anterior', 0)
      .is('alertado_em', null).is('transferencia_id', null);
    if (error) throw new Error(error.message);
    const so = new Set(codigos);
    for (const codigoPai of new Set((data ?? []).map((m) => m.codigo_pai as string))) {
      const f = await lerFamiliaComSaldo(admin, orgId, codigoPai);
      if (!f) continue;
      // "Anúncio pausado" só com prova de que TODO SKU do anúncio teve o zero confirmado agora (participante ou
      // comum: o push do comum pode estar falhando). Sem a prova, o aviso sai só com o zerado local.
      const pausadoConfirmado = Object.keys(f.estoquePorSku).every((c) => so.has(c));
      await alertarEstoqueZerado(admin, notificar, {
        orgId, codigoPai, produto: f.nome, permalink: f.permalink,
        rotuloPorSku: f.rotuloPorSku, estoquePorSku: f.estoquePorSku, temAnuncio: true,
      }, { so: codigos, soLocais: true, pausadoConfirmado });
    }
  } catch (e) {
    console.error('kit_alerta_zerado_confirmado_falhou', orgId, String(e));
  }
}

/** Identifica de quem (base ou qual kit) um alvo de push veio, só para o aviso de reativação. */
type Origem = { codigoPai: string; produto: string | null; permalink: string | null };
type AlvoComOrigem = AlvoPush & { origem: Origem };

interface FamiliaComSaldo {
  familiaId: string;
  codigoPai: string;
  nome: string | null;
  permalink: string | null;
  estoquePorSku: Record<string, number>;
  rotuloPorSku: Map<string, { nome: string | null; cor: string | null }>;
}

/** Família canônica de um `codigo_pai` + o mapa de saldos das variações dela. */
async function lerFamiliaComSaldo(
  admin: SupabaseClient, orgId: string, codigoPai: string,
): Promise<FamiliaComSaldo | null> {
  const { data: familia, error: e1 } = await admin.from('familias')
    .select('id, nome_pai, ml_permalink').eq('org_id', orgId).eq('codigo_pai', codigoPai)
    .order('criado_em', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle();
  if (e1) throw new Error(`familias: ${e1.message}`);
  if (!familia) return null;

  const { data: variacoes, error: e2 } = await admin.from('variacoes')
    .select('codigo, estoque, nome, cor').eq('familia_id', familia.id);
  if (e2) throw new Error(`variacoes: ${e2.message}`);
  const estoquePorSku: Record<string, number> = {};
  const rotuloPorSku = new Map<string, { nome: string | null; cor: string | null }>();
  for (const v of variacoes ?? []) {
    estoquePorSku[v.codigo as string] = (v.estoque as number) ?? 0;
    rotuloPorSku.set(v.codigo as string, {
      nome: (v.nome as string | null) ?? null, cor: (v.cor as string | null) ?? null,
    });
  }
  return {
    familiaId: familia.id as string, codigoPai,
    nome: (familia.nome_pai as string | null) ?? null,
    permalink: (familia.ml_permalink as string | null) ?? null,
    estoquePorSku, rotuloPorSku,
  };
}

/** Alvos de push de UMA família. `resolverAlvosPush` roda com o mapa só dela.
 *  `inativos`: filho UP que o push descarta só pelo status local (não retirado, com item). Só interessa ao
 *  kit com variação (ADR-0200): participante nessa situação vira transferência, não some em silêncio.
 *  `descartados` (ADR-0134, adendo 23/11): o mesmo descarte, SEM a exclusão do canal de origem (na venda o
 *  canal se exclui e `alvos` fica vazio, mas o anúncio continua publicado e defasado). Fora: remoção pelo
 *  operador (`remocao_pendente`) e raiz com composição em andamento (`mudando_composicao`). */
async function alvosDaFamilia(
  admin: SupabaseClient, orgId: string, codigoPai: string,
  estoquePorSku: Record<string, number>, canalOrigem: string | null,
): Promise<{ alvos: AlvoPush[]; temAnuncio: boolean; inativos: AlvoPush[]; descartados: Descartado[] }> {
  // Falha de leitura lança: lista vazia por erro responderia 200 e o saldo nunca iria ao canal.
  const { data: anuncios, error: e1 } = await admin.from('anuncios_externos')
    .select('id, canal, item_externo_id, variacoes_externas, mudando_composicao')
    .eq('org_id', orgId).eq('codigo_pai', codigoPai).eq('status', 'publicado');
  if (e1) throw new Error(`anuncios_externos: ${e1.message}`);
  const idsAnuncio = (anuncios ?? []).map((a) => a.id as string);
  const { data: itensUP, error: e2 } = idsAnuncio.length > 0
    ? await admin.from('anuncios_externos_itens')
      .select('anuncio_externo_id, sku, item_externo_id, retirado, status')
      .eq('org_id', orgId).in('anuncio_externo_id', idsAnuncio)
    : { data: [], error: null };
  if (e2) throw new Error(`anuncios_externos_itens: ${e2.message}`);
  const alvos = resolverAlvosPush(
    (anuncios ?? []) as never, (itensUP ?? []) as never, estoquePorSku, canalOrigem,
  );
  const canalDe = new Map((anuncios ?? []).map((a) => [a.id as string, a.canal as string]));
  const compondo = new Set((anuncios ?? []).filter((a) => a.mudando_composicao).map((a) => a.id as string));
  const inativos: AlvoPush[] = [];
  const descartados: Descartado[] = [];
  for (const i of itensUP ?? []) {
    const canal = canalDe.get(i.anuncio_externo_id as string);
    if (!canal) continue;
    if (i.retirado || i.status === 'ativo' || !i.item_externo_id) continue;
    const estoque = estoquePorSku[i.sku as string];
    if (estoque === undefined) continue;
    if (i.status !== 'remocao_pendente' && !compondo.has(i.anuncio_externo_id as string)) {
      descartados.push({ sku: i.sku as string, itemExternoId: i.item_externo_id as string });
    }
    if (canalOrigem !== null && canal === canalOrigem) continue;
    inativos.push({ canal, itemExternoId: i.item_externo_id as string, estoques: [{ sku: i.sku as string, estoque }] });
  }
  return { alvos, temAnuncio: (anuncios ?? []).length > 0, inativos, descartados };
}

type Descartado = { sku: string; itemExternoId: string };

/**
 * ADR-0134 (adendo 23/11): filho UP com item no ML descartado pelo status local não recebe saldo e o anúncio
 * vende sem estoque (SKU 02749572). Avisa uma vez por item. Fora: participante de kit com variação (ADR-0200,
 * saída pela saga). Relê filho e raiz depois do push: composição ou republicação que começou entre as leituras
 * não pode consumir a chave. Best-effort: nada aqui derruba o push. O Telegram sem timeout (telegram.ts) segura
 * a resposta do job como já fazem os avisos de zerado e de teto; o PUT já saiu.
 */
async function avisarDescartados(
  admin: SupabaseClient, notificar: typeof notificarCategoria, orgId: string,
  descartados: Array<Descartado & { produto: string }>, kitVariacao: boolean,
): Promise<void> {
  if (descartados.length === 0) return;
  try {
    const { data: itens, error: e1 } = await admin.from('anuncios_externos_itens')
      .select('item_externo_id, anuncio_externo_id, status, retirado')
      .eq('org_id', orgId).in('item_externo_id', descartados.map((d) => d.itemExternoId));
    if (e1) throw new Error(e1.message);
    const { data: raizes, error: e2 } = await admin.from('anuncios_externos')
      .select('id, mudando_composicao, status').eq('org_id', orgId)
      .in('id', [...new Set((itens ?? []).map((i) => i.anuncio_externo_id as string))]);
    if (e2) throw new Error(e2.message);
    // Raiz que deixou de estar `publicado` ou entrou em composição durante o push não avisa.
    const vivas = new Set((raizes ?? []).filter((r) => r.status === 'publicado' && !r.mudando_composicao)
      .map((r) => r.id as string));
    const participantes = await skusParticipantes(admin, orgId, descartados.map((d) => d.sku), kitVariacao);
    for (const d of descartados) {
      const i = (itens ?? []).find((x) => x.item_externo_id === d.itemExternoId);
      if (!i || i.retirado || i.status === 'ativo' || i.status === 'remocao_pendente') continue;
      if (!vivas.has(i.anuncio_externo_id as string) || participantes.has(d.sku)) continue;
      // ponytail: chave por item = 1 aviso na vida do item; se ele quebrar de novo depois de consertado, não
      // reavisa. Pôr o status (ou atualizado_em) na chave quando isso aparecer.
      await notificar(admin, orgId, 'estoque', `⚠️ Estoque não enviado ao Mercado Livre: SKU ${d.sku} (${d.produto})\n`
        + 'O anúncio está publicado, mas o vínculo desta cor no PubliAI não está ativo, então o saldo não vai ao ML. '
        + 'Reenvie o produto em "Atualizar tudo"; se o reenvio recusar, a cor precisa de correção manual.',
      { chave: `up-descartado:${d.itemExternoId}` })
        .catch((e) => console.error('estoque_alerta_up_descartado_falhou', d.itemExternoId, String(e)));
    }
  } catch (e) {
    console.error('estoque_alerta_up_descartado_falhou', orgId, String(e));
  }
}

/**
 * ADR-0200: a transferência não nasceu (recusa retentável ou erro). Zera `push_enfileirado_em` do último
 * movimento de cada SKU, para o outbox (sync-venda e reconciliação) enfileirar o push de novo, independente
 * dos 3 retries da fila. Não enfileira nada aqui: o ritmo é o do outbox, sem laço quente. A triagem diária
 * segue como rede. Falha aqui só loga: o job já vai devolver 500.
 */
async function devolverAoOutbox(admin: SupabaseClient, orgId: string, codigos: string[]): Promise<void> {
  try {
    // Só push local (entrada, ajuste, estorno): venda do ML (`push_canal_origem`) e movimento da saga
    // (`transferencia_id`) nunca são reabertos. "Último" pela ordem do ledger, não pelo relógio.
    const { data, error } = await admin.from('estoque_movimentos').select('id, codigo, ordem')
      .eq('org_id', orgId).in('codigo', codigos).is('push_canal_origem', null).is('transferencia_id', null)
      .order('ordem', { ascending: false });
    if (error) throw new Error(error.message);
    const ultimo = new Map<string, { id: string; ordem: number }>();
    for (const m of data ?? []) {
      const atual = ultimo.get(m.codigo as string);
      if (!atual || Number(m.ordem) > atual.ordem) ultimo.set(m.codigo as string, { id: m.id as string, ordem: Number(m.ordem) });
    }
    const ids = [...ultimo.values()].map((u) => u.id);
    if (ids.length === 0) return;
    const { error: e2 } = await admin.from('estoque_movimentos').update({ push_enfileirado_em: null }).in('id', ids);
    if (e2) throw new Error(e2.message);
  } catch (e) {
    console.error('kit_outbox_devolver_falhou', orgId, codigos, String(e));
  }
}

/**
 * ADR-0200: entrada, ajuste e estorno de SKU participante viram transferência `entrada`, que escreve o
 * saldo local só com o UP pausado e conciliado. Devolve a chave retentável, ou null.
 * `up_ocupado`: outra transferência ou publicação tem o SKU; a fila repete.
 */
async function transferirParaSaga(
  deps: DepsSincronizacao, orgId: string, fora: AlvoPush[], participantes: Set<string>,
): Promise<string | null> {
  const itemIds = fora.map((a) => a.itemExternoId);
  const { data, error } = await deps.admin.from('anuncios_externos_itens')
    .select('sku, item_externo_id, user_product_id, catalog_listing_id')
    .eq('org_id', orgId).in('item_externo_id', itemIds);
  if (error) throw new Error(`anuncios_externos_itens: ${error.message}`);
  const alvos: Array<{ codigo: string; upId: string; itemIds: string[] }> = [];
  for (const i of data ?? []) {
    const codigo = i.sku as string;
    // Kit com variação só existe em user products (spec): sem UP não há como escrever com segurança.
    if (!participantes.has(codigo) || !i.user_product_id || alvos.some((a) => a.codigo === codigo)) continue;
    alvos.push({
      codigo, upId: i.user_product_id as string,
      itemIds: [i.item_externo_id as string, ...(i.catalog_listing_id ? [i.catalog_listing_id as string] : [])],
    });
  }
  // Sem escrita e sem transferência: SKU comum preso num item com participante, ou participante sem UP.
  // Não termina em silêncio: o operador precisa saber que esse saldo não chegou ao ML.
  const alertar = (texto: string, chave?: string) => (deps.notificar ?? notificarCategoria)(
    deps.admin, orgId, 'estoque', texto, ...(chave ? [{ chave }] : []),
  ).catch((e) => console.error('kit_alerta_falhou', orgId, String(e)));
  const semSaida = fora.flatMap((a) => a.estoques.map((e) => e.sku)).filter((s) => !alvos.some((a) => a.codigo === s));
  if (semSaida.length > 0) {
    await alertar(`Kit com variação: saldo de ${semSaida.join(', ')} não foi ao Mercado Livre (sem user product `
      + 'ou anúncio com variações). Confira o vínculo do anúncio.');
  }
  if (alvos.length === 0) return null;

  // ADR-0223 §5: SKU com peça no Full — em qualquer peça do kit, não só nos alvos do job — não vira transferência
  // (zero reserva, zero exclusão): só o aviso, deduplicado pela mesma chave da triagem. Oferta ilegível isola o kit:
  // só os alvos dele ficam sem transferência e voltam ao outbox (a fila repete); os de outros kits seguem.
  const kitsDe = await kitsDosCodigos(deps.admin, orgId, alvos.map((a) => a.codigo));
  const pecasDoKit = await codigosDosKits(deps.admin, orgId, [...new Set([...kitsDe.values()].flat())]);
  const pecasDe = (codigo: string) => [...new Set([codigo, ...(kitsDe.get(codigo) ?? []).flatMap((k) => pecasDoKit.get(k) ?? [])])];
  // Todos os UPs vivos de cada código (inclusive os do job): um SKU pode ter um vínculo próprio e outro Full.
  const ofertas = new Map(alvos.map((a) => [a.codigo, [{ upId: a.upId, itemIds: a.itemIds }]]));
  const codigosLidos = [...new Set(alvos.flatMap((a) => pecasDe(a.codigo)))];
  const { data: irmaos, error: e3 } = await deps.admin.from('anuncios_externos_itens')
    .select('sku, item_externo_id, user_product_id, catalog_listing_id').eq('org_id', orgId).in('sku', codigosLidos)
    .eq('retirado', false);
  if (e3) throw new Error(`anuncios_externos_itens: ${e3.message}`);
  for (const i of irmaos ?? []) {
    const lista = ofertas.get(i.sku as string) ?? [];
    if (!i.user_product_id || !i.item_externo_id || lista.some((o) => o.upId === i.user_product_id)) continue;
    ofertas.set(i.sku as string, [...lista, {
      upId: i.user_product_id as string,
      itemIds: [i.item_externo_id as string, ...(i.catalog_listing_id ? [i.catalog_listing_id as string] : [])],
    }]);
  }
  const full = new Map<string, boolean | 'erro'>();   // por UP
  const lerFull = async (codigo: string) => {
    const lidos: Array<boolean | 'erro'> = [];   // sem user product: não há oferta de kit com variação a ler
    for (const o of ofertas.get(codigo) ?? []) {
      if (!full.has(o.upId)) {
        try {
          full.set(o.upId, await deps.temFullKit(orgId, o.upId, o.itemIds));
        } catch (e) {
          console.error('kit_entrada_oferta_falhou', orgId, codigo, String(e));
          full.set(o.upId, 'erro');
        }
      }
      lidos.push(full.get(o.upId)!);
    }
    return lidos.includes(true) ? true : lidos.includes('erro') ? 'erro' : false;
  };
  const semFull: typeof alvos = [];
  const ilegiveis: string[] = [];
  for (const a of alvos) {
    const lidos = [];
    for (const c of pecasDe(a.codigo)) lidos.push(await lerFull(c));
    if (lidos.includes(true)) {
      await alertar(`Kit com variação: ${a.codigo} tem peça no Mercado Envios Full; o PubliAI não ajusta o estoque desse `
        + `SKU. ${MSG_FULL_OPERADOR}`, `kit_full:${a.codigo}`);
    } else if (lidos.includes('erro')) ilegiveis.push(a.codigo);
    else semFull.push(a);
  }
  if (ilegiveis.length > 0) await devolverAoOutbox(deps.admin, orgId, ilegiveis);
  const leitura = ilegiveis.length > 0 ? 'kit:leitura_oferta' : null;
  alvos.splice(0, alvos.length, ...semFull);
  if (alvos.length === 0) return leitura;

  let r: Awaited<ReturnType<typeof criarTransferencia>>;
  try {
    r = await criarTransferencia(deps.admin, {
      orgId, kitId: null, tipo: 'entrada',
      itens: alvos.map((a) => ({ codigo: a.codigo, quantidade: 0 })),
      alvos,
    });
  } catch (e) {
    await devolverAoOutbox(deps.admin, orgId, alvos.map((a) => a.codigo));
    throw e;
  }
  if ('id' in r) {
    await deps.enfileirarSaga(r.id, orgId);
    return leitura;
  }
  console.error('kit_transferencia_entrada_recusada', orgId, r.motivo);
  if (r.motivo !== 'alvos_invalidos') {
    await devolverAoOutbox(deps.admin, orgId, alvos.map((a) => a.codigo));
    return `kit:${r.motivo}`;
  }
  await alertar(`Kit com variação: a entrada de ${alvos.map((a) => a.codigo).join(', ')} não virou transferência `
    + '(alvos inválidos). O saldo não foi ao Mercado Livre.');
  return leitura;
}

export async function processarSincronizacao(
  deps: DepsSincronizacao, job: SincronizarEstoqueJob,
): Promise<RespostaSincronizacao> {
  const { org_id, codigo_pai, canal_origem } = job;
  const admin = deps.admin;

  // 1) Base: família canônica + saldo real das variações.
  //
  // Defensivo: se o job veio com o `codigo_pai` de um KIT, redireciona para a base. Nenhum
  // caminho grava o `codigo_pai` de um kit no ledger hoje (a baixa resolve para a base, e
  // entrada/ajuste em SKU de kit são recusados no banco), mas se acontecesse, o kit seria
  // tratado como produto e o push mandaria a coluna crua `estoque = 0` para um anúncio vivo.
  let codigoPaiBase = codigo_pai;
  // ADR-0200: o módulo da org vem embutido nesta leitura, para org sem kit não ganhar consulta nova.
  // Erro aqui lança: sem saber o módulo, nenhum push.
  const { data: familiaDoJob, error: erroFamiliaDoJob } = await admin.from('familias')
    .select(`kit_base_codigo_pai, kit_multiplicador, ${EMBED_MODULOS}`)
    .eq('org_id', org_id).eq('codigo_pai', codigo_pai)
    .order('criado_em', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle();
  if (erroFamiliaDoJob) throw new Error(`familias: ${erroFamiliaDoJob.message}`);
  if (familiaDoJob?.kit_multiplicador != null && familiaDoJob.kit_base_codigo_pai) {
    console.log('estoque_push_job_de_kit_redirecionado', codigo_pai, '->', familiaDoJob.kit_base_codigo_pai);
    codigoPaiBase = familiaDoJob.kit_base_codigo_pai as string;
  }

  const base = await lerFamiliaComSaldo(admin, org_id, codigoPaiBase);
  if (!base) return { status: 200, body: { ok: true, skip: 'produto sem família' } };
  if (Object.keys(base.estoquePorSku).length === 0) {
    return { status: 200, body: { ok: true, skip: 'sem variações' } };
  }

  // ADR-0236: o que vai ao canal é casa menos reservado para o Full. `base.estoquePorSku` segue sendo a casa (aviso de zerado).
  const pedidos = await lerPedidosPush(admin, org_id, Object.keys(base.estoquePorSku));
  const skusDoJob = job.reserva ? (job.skus ?? []).filter((s) => pedidos.has(s)) : job.skus;
  if (job.reserva && !skusDoJob?.length) return { status: 200, body: { ok: true, skip: 'reserva já enviada' } };
  const reservas = await lerReservasFull(admin, org_id);
  const vendavelPorSku = Object.fromEntries(
    Object.entries(base.estoquePorSku).map(([sku, casa]) => [sku, vendavel(reservas, sku, casa)]),
  );

  const kits = await listarKitsVivos(admin, org_id, codigoPaiBase);

  // ADR-0151 D-7 (revisada) — com kit vinculado, a exclusão por canal de origem NÃO se
  // aplica: reempurra base + todos os tamanhos, sempre. Base e kits dividem o mesmo canal em
  // anúncios diferentes, e a exclusão por canal pularia todos eles. Identificar e pular só o
  // anúncio de origem foi DESCARTADO pelo Diego: o push é ABSOLUTO e recalculado do zero,
  // então o resultado final é idêntico — custa 1-2 chamadas de API a mais por evento, e
  // poupa uma coluna no ledger mais plumbing por todo o outbox. Não "otimize" isto de volta.
  //
  // Produto sem kit segue com o comportamento de hoje, intocado.
  const exclusao = kits.length > 0 ? null : canal_origem;

  // 2) Alvos da base + de CADA kit, um `resolverAlvosPush` por família.
  //
  // ATENÇÃO: NÃO junte os SKUs de base e kits num mapa só. Quando `variacoes_externas` é
  // vazio (anúncio de kit é item plano de 1 SKU), `resolverAlvosPush` cai no fallback
  // "manda o produto inteiro" (alvos.ts:57-58) e o anúncio do kit receberia os SKUs da base.
  // `job.skus` (fluxo "Adicionar variação"): o push cobre só a cor recém-criada. As demais NÃO
  // entram no mapa, e `montarVariacoesUpdate` mantém para elas o `available_quantity` que já está
  // no canal — ficam intactas no anúncio, não são removidas. O mapa completo continua valendo
  // para os kits e para o alerta de "produto zerado", que falam do produto inteiro.
  const estoqueBaseParaPush = skusDoJob && skusDoJob.length > 0
    ? Object.fromEntries(Object.entries(vendavelPorSku).filter(([sku]) => skusDoJob.includes(sku)))
    : vendavelPorSku;
  const { alvos: alvosBase, temAnuncio: baseTemAnuncio, inativos, descartados: descBase } =
    await alvosDaFamilia(admin, org_id, codigoPaiBase, estoqueBaseParaPush, exclusao);
  const descartados = descBase.map((d) => ({ ...d, produto: base.nome ?? codigoPaiBase }));
  // Cada alvo carrega a origem (base ou kit) de quem o gerou — sem isto, o aviso de "voltou ao
  // ar" (ADR-0111) não teria como saber, no laço de push abaixo, se quem reativou foi a base ou
  // um kit específico (AlvoPush não carrega codigo_pai — ver alvos.ts).
  const origemBase: Origem = { codigoPai: codigoPaiBase, produto: base.nome, permalink: base.permalink };
  const alvos: AlvoComOrigem[] = alvosBase.map((a) => ({ ...a, origem: origemBase }));
  let temAnuncio = baseTemAnuncio;

  // O saldo do kit é sempre floor(estoque_base / N), calculado ao vivo (ADR-0151 D-6). A
  // coluna `variacoes.estoque` do kit fica em 0 para sempre e NUNCA é lida aqui.
  //
  // A UMA variação da base — nunca a soma das variações. O ledger (`baixar_estoque`) resolve
  // UMA variação por `(org_id, codigo)` e decrementa AQUELA linha; derivar de uma soma faria
  // o kit e o ledger falarem de números diferentes no dia em que a trava de "só produto sem
  // cor" (D-10) for afrouxada. Com mais de uma variação, falha LOUD em vez de inventar um
  // número plausível.
  const skusBase = Object.keys(vendavelPorSku);
  const estoqueBaseUnico = skusBase.length === 1 ? vendavelPorSku[skusBase[0]] : null;

  const retentaveis: string[] = [];
  // ADR-0223: SKUs de item Full. Não entram em `semPush` (o aviso de zerado deve sair), mas o texto não afirma pausa.
  const full = new Set<string>();
  // ADR-0223: base no Full → kit vinculado fora dos alvos (não recebe PUT de quantidade). Lida uma vez por execução.
  const kitsDeBaseFull: Array<{ codigoPai: string; titulo: string }> = [];
  let baseFull: boolean | 'erro' = false;
  if (kits.length > 0 && estoqueBaseUnico !== null) {
    baseFull = await (deps.baseTemFull ?? ((o, b) => baseTemFullML(admin, o, b, async () => {
      const conexao = await deps.resolverConexao(admin, o, 'mercado_livre');
      const fab = conexao ? deps.fabricarToken('mercado_livre', conexao) : null;
      if (!fab) throw new Error('sem conexão com o Mercado Livre');
      return fab();
    })))(org_id, codigoPaiBase);
    if (baseFull === 'erro') retentaveis.push('mercado_livre:kit_vinculado:base_full');
  }

  for (const kit of kits) {
    if (estoqueBaseUnico === null) {
      console.error('kit_com_base_multivariacao', { org_id, codigoPaiBase, skus: skusBase.length });
      continue;   // não empurra saldo inventado para o ML
    }
    const kitComSaldo = await lerFamiliaComSaldo(admin, org_id, kit.codigo_pai);
    if (!kitComSaldo) continue;
    if (baseFull === 'erro') continue;   // sem saber se a base está no Full, o kit não recebe PUT; o job retenta
    if (baseFull) {
      for (const sku of Object.keys(kitComSaldo.estoquePorSku)) full.add(sku);
      kitsDeBaseFull.push({ codigoPai: kit.codigo_pai, titulo: kitComSaldo.nome ?? kit.codigo_pai });
      continue;
    }
    const derivado: Record<string, number> = {};
    for (const sku of Object.keys(kitComSaldo.estoquePorSku)) {
      derivado[sku] = saldoDoKit(estoqueBaseUnico, kit.kit_multiplicador);
    }
    // `exclusao` aqui é sempre null (só chegamos neste laço com kits.length > 0).
    const r = await alvosDaFamilia(admin, org_id, kit.codigo_pai, derivado, exclusao);
    const origemKit: Origem = {
      codigoPai: kit.codigo_pai, produto: kitComSaldo.nome, permalink: kitComSaldo.permalink,
    };
    alvos.push(...r.alvos.map((a) => ({ ...a, origem: origemKit })));
    descartados.push(...r.descartados.map((d) => ({ ...d, produto: kitComSaldo.nome ?? kit.codigo_pai })));
    temAnuncio = temAnuncio || r.temAnuncio;
  }

  // 3) ADR-0200: SKU de kit com variação só recebe quantidade pela saga, com o anúncio pausado. O alvo
  // sai inteiro: num item com variações o conector regravaria as demais com a quantidade lida.
  // SKUs cujo alvo saiu do push sem PUT (participantes e SKU comum preso no mesmo item): o zero deles não foi ao
  // ML nesta execução (ADR-0134). O do participante a saga avisa ao confirmar a redução.
  const semPush = new Set<string>();
  // Filho de participante fora de `ativo` no vínculo local também entra: o push o descartaria em silêncio.
  if (alvos.length + inativos.length > 0) {
    const participantes = await skusParticipantes(
      admin, org_id, [...new Set([...alvos, ...inativos].flatMap((a) => a.estoques.map((e) => e.sku)))],
      kitLigado(familiaDoJob),
    );
    const naoEscreve = (a: AlvoPush) =>
      a.estoques.some((e) => !podeEscreverQuantidade({ participa: participantes.has(e.sku), origem: 'outro' }));
    const fora = [...alvos.filter(naoEscreve), ...inativos.filter(naoEscreve)];
    if (fora.length > 0) {
      for (const a of fora) for (const e of a.estoques) semPush.add(e.sku);
      alvos.splice(0, alvos.length, ...alvos.filter((a) => !naoEscreve(a)));
      if (!job.sem_transferencia_kit) {
        const r = await transferirParaSaga(deps, org_id, fora, participantes);
        if (r) retentaveis.push(r);
      }
    }
  }

  // O zero do filho descartado não foi ao ML: o aviso de zerado não pode afirmar "anúncio pausado" por ele.
  for (const d of descartados) semPush.add(d.sku);

  const notificar = deps.notificar ?? notificarCategoria;
  for (const k of kitsDeBaseFull) {
    console.log('estoque_kit_vinculado_base_full', k.codigoPai);
    await notificar(admin, org_id, 'estoque',
      `🧩 Kit ${k.titulo} não recebe estoque do PubliAI: a base ${codigoPaiBase} está no Mercado Envios Full. ${MSG_FULL_OPERADOR}`,
      { chave: `kit_vinculado_full:${k.codigoPai}` },
    ).catch((e) => console.error('estoque_alerta_kit_vinculado_full_falhou', k.codigoPai, String(e)));
  }
  // Depois do push (o aviso não atrasa o PUT) e antes de qualquer retorno, inclusive o 500.
  const avisar = () => avisarDescartados(admin, notificar, org_id, descartados, kitLigado(familiaDoJob));
  const ctxAlerta: ContextoAlerta = {
    orgId: org_id,
    codigoPai: codigoPaiBase,
    produto: base.nome,
    permalink: base.permalink,
    rotuloPorSku: base.rotuloPorSku,
    estoquePorSku: base.estoquePorSku,
    temAnuncio,
  };
  if (alvos.length === 0 && retentaveis.length > 0) {
    await avisar();
    return { status: 500, body: { retry: retentaveis } };
  }
  if (alvos.length === 0) {
    await avisar();
    // Sem canal publicado o saldo não pausa anúncio nenhum: fecha os movimentos sem avisar.
    await alertarEstoqueZerado(admin, notificar, ctxAlerta, { fora: [...semPush], pausadoConfirmado: semPush.size === 0 && full.size === 0 });
    return { status: 200, body: { ok: true, alvos: 0 } };
  }

  // 4) Push absoluto, um alvo por vez. Falha de um canal nunca afeta outro.
  // Chave = codigo_pai de quem reativou (base ou kit) — Map dedupa User Products (N filhos da
  // MESMA família reativando no mesmo run geram 1 entrada só, ADR-0088).
  const reativados = new Map<string, Origem>();
  const tokenPorCanal = new Map<string, () => Promise<string>>();
  // Itens do ML que receberam saldo > 0 com sucesso — candidatos a destravar um Kit Virtual.
  const repostosMl: string[] = [];
  // Alvos que o canal aceitou (ou já no Full, ADR-0223): só eles confirmam o pedido da reserva (ADR-0236).
  const aceitos = new Set<AlvoComOrigem>();

  for (const alvo of alvos) {
    // try/catch por ALVO: resolverConexao, getConnector e atualizarEstoque podem
    // lançar. Sem isto, uma exceção num canal aborta o laço inteiro e "falha de um
    // canal nunca afeta outro" seria mentira.
    try {
      let getToken = tokenPorCanal.get(alvo.canal);
      if (!getToken) {
        const conexao = await deps.resolverConexao(admin, org_id, alvo.canal);
        if (!conexao) continue;                     // canal desconectado: nada a fazer
        const fabricado = deps.fabricarToken(alvo.canal, conexao);
        if (!fabricado) {
          console.error('estoque_push_sem_fabrica_de_token', alvo.canal);
          continue;
        }
        getToken = fabricado;
        tokenPorCanal.set(alvo.canal, getToken);
      }
      const conn = deps.getConnector(alvo.canal);
      if (!conn.capabilities.atualizarEstoque) {
        console.log('estoque_push_nao_suportado', alvo.canal);
        continue;
      }
      const r = await conn.atualizarEstoque({ getToken }, alvo.itemExternoId, alvo.estoques);
      // ADR-0223: item Full não recebe escrita. O zero dele não foi ao ML (semPush), então o aviso
      // de zerado não afirma pausa; nada de reativar nem de repor kit virtual por ele.
      if (r.ok && r.valor?.full) {
        for (const e of alvo.estoques) full.add(e.sku);
        aceitos.add(alvo);
        console.log('estoque_push_full', alvo.itemExternoId);
        continue;
      }
      if (r.ok) aceitos.add(alvo);
      // ADR-0195: uma vez por anúncio, e falha aqui nunca vira retentativa do push.
      if (r.ok && r.valor?.capados) {
        await notificar(admin, org_id, 'estoque', montarMensagemTetoAnuncio({
          codigoPai: alvo.origem.codigoPai, itemExternoId: alvo.itemExternoId, capados: r.valor.capados,
        }), { chave: `teto:${alvo.itemExternoId}` })
          .catch((e) => console.error('estoque_alerta_teto_falhou', alvo.itemExternoId, String(e)));
      }
      if (!r.ok && r.erro?.retentavel) retentaveis.push(`${alvo.canal}:${alvo.itemExternoId}`);
      if (!r.ok && !r.erro?.retentavel) {
        console.error('estoque_push_definitivo', alvo.canal, alvo.itemExternoId, r.erro);
      }
      // ADR-0111 — reposição reativa o anúncio pausado. Só depois do push OK: publicar com o
      // canal defasado seria pior que continuar pausado. Saldo zero não reativa nada.
      if (r.ok && job.reativar && alvo.estoques.some((e) => e.estoque > 0)) {
        const reativacao = await reativarSePausado(conn, { getToken }, alvo.canal, alvo.itemExternoId);
        if (reativacao === 'retentavel') retentaveis.push(`${alvo.canal}:${alvo.itemExternoId}:status`);
        // Uma família user products reativa N itens filhos no mesmo run (ADR-0088); o aviso é
        // sobre a FAMÍLIA (base ou kit) que reativou, então sai uma vez por família, depois do
        // laço — não uma vez por alvo, e sempre com o contexto de quem de fato reativou.
        if (reativacao === 'reativado') reativados.set(alvo.origem.codigoPai, alvo.origem);
        if (alvo.canal === 'mercado_livre') repostosMl.push(alvo.itemExternoId);
      }
    } catch (e) {
      // Exceção inesperada é tratada como RETENTÁVEL: melhor o QStash tentar de novo
      // (push absoluto é idempotente) do que perder a propagação em silêncio.
      console.error('estoque_push_excecao', alvo.canal, alvo.itemExternoId, String(e));
      retentaveis.push(`${alvo.canal}:${alvo.itemExternoId}`);
    }
  }

  // Kit Virtual: só o ML tem, e o token do canal já foi resolvido no laço acima.
  const tokenMl = tokenPorCanal.get('mercado_livre');
  if (job.reativar && tokenMl && repostosMl.length > 0) {
    try {
      const k = await reativarKitsVirtuais(
        admin, org_id, deps.getConnector('mercado_livre'), { getToken: tokenMl }, repostosMl, deps.itemNoFullML, notificar,
      );
      if (k.retentavel) retentaveis.push('mercado_livre:kits_virtuais:status');
      for (const o of k.reativados) reativados.set(`kit:${o.codigoPai}`, o);
    } catch (e) {
      console.error('estoque_reativar_kit_excecao', String(e));
      retentaveis.push('mercado_livre:kits_virtuais:status');
    }
  }

  // A reativação já aconteceu de fato (PUT ok), então o aviso sai antes do eventual 500: na
  // retentativa o anúncio já está `ativo`, ninguém reativa nada e o aviso se perderia.
  for (const o of reativados.values()) {
    await notificar(admin, org_id, 'estoque', montarMensagemVoltaAoAr({
      produto: o.produto, codigoPai: o.codigoPai, permalink: o.permalink,
    })).catch((e) => console.error('estoque_alerta_volta_falhou', o.codigoPai, String(e)));
  }

  // Push é absoluto: repetir é seguro, então 500 para o QStash re-tentar.
  // O alerta fica para a retentativa: dizer "anúncio pausado" antes de o canal ter recebido o
  // zero seria mentira (ADR-0134).
  await avisar();
  // ADR-0236: confirma o pedido só do SKU que foi ao ML em todos os anúncios dele, com os kits da base juntos. Venda no ML
  // (`exclusao`) não gera alvo ML, então não confirma nada.
  // Antes do 500: falha em outro canal ou outra cor não segura o que o ML já aceitou.
  const noMl = alvos.filter((a) => a.canal === 'mercado_livre');
  if (baseFull !== 'erro' && noMl.filter((a) => a.origem !== origemBase).every((a) => aceitos.has(a))) {
    await confirmarPush(admin, org_id, new Map([...pedidos].filter(([sku]) => {
      const dele = noMl.filter((a) => a.origem === origemBase && a.estoques.some((e) => e.sku === sku));
      return dele.length > 0 && !semPush.has(sku) && dele.every((a) => aceitos.has(a));
    })));
  }

  if (retentaveis.length > 0) return { status: 500, body: { retry: retentaveis } };

  await alertarEstoqueZerado(admin, notificar, ctxAlerta, { fora: [...semPush], pausadoConfirmado: semPush.size === 0 && full.size === 0 });
  return { status: 200, body: { ok: true, alvos: alvos.length } };
}
