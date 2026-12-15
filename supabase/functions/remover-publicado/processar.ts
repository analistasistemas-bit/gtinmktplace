import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { pathsDaFamilia, filtrarPathsDeDonos } from '../_shared/lote/exclusao.ts';
import { recontarOuRemoverLote } from '../_shared/lote/recontar.ts';
import { limparMovimentosOrfaos } from '../_shared/estoque/limpeza.ts';
import type { ContextoCanal } from '../_shared/canais/contrato.ts';
import type { ConexaoCanal } from '../_shared/canais/conexao.ts';
import {
  atualizarStatusML, buscarItemML, excluirItemML, itemJaExcluidoML, type ItemMLAtual,
} from '../_shared/ml/atualizar-item.ts';
import { buscarItemUP, type FetchLike } from '../_shared/ml/buscar-item.ts';
import {
  removerComposicaoUP, type PortasRemocao, type FilhoComp, type ResultadoRemocaoUP,
} from '../_shared/user-products/remover-composicao.ts';
import { STATUS_KIT_VIVO } from '../_shared/estoque/kit.ts';
import { EMBED_MODULOS, kitLigado, skusParticipantes } from '../_shared/kit-variacao/politica.ts';
import { estenderTrava, soltarItens, travarItens } from '../_shared/ml/trava-item.ts';
import { ehFull } from '../_shared/ml/full.ts';
import { idDerivado } from '../_shared/galeria/pedido.ts';

export interface RemoverPublicadoInput {
  familiaId: string;
  orgId: string;
  canal: string;
  preservarFamilia?: boolean;
}

export interface RemoverPublicadoDeps {
  admin: SupabaseClient;
  /** Obrigatório no Remover destrutivo (ADR-0168: GET sold_quantity + close/delete no ML).
   *  No modo republicar (`preservarFamilia`), também pausa filhos UP e o anúncio raiz Legacy. */
  ctx?: ContextoCanal;
  conexao?: ConexaoCanal;
  /** Injetável em teste; produção usa a saga real (`removerComposicaoUP`). */
  removerComposicao?: (portas: PortasRemocao, filhos: FilhoComp[]) => Promise<ResultadoRemocaoUP>;
  fetchLike?: FetchLike;
}

export type ResultadoRemocao =
  | { tipo: 'nao_encontrada' }
  | { tipo: 'nao_publicada' }
  | { tipo: 'em_voo' }
  /** ADR-0088: 1+ filhos não confirmaram pausado no ML nesta tentativa. Nada foi deletado
   *  (raiz e filhas preservadas) — o operador pode clicar "Remover" de novo (idempotente). */
  | { tipo: 'remocao_pendente'; pendentes: string[] }
  /** ADR-0151 D-14: base com kit vinculado ativo não é removível — a guard de banco
   *  (trigger `familias_bloquear_remocao_com_kit`) é a última linha; esta é a mensagem
   *  clara ANTES do DELETE. */
  | { tipo: 'kit_vinculado_ativo'; kits: { codigoPai: string; multiplicador: number }[] }
  /** ADR-0154 D-13: componente de Kit Virtual publicado não pode ser removido nem
   *  republicado — republicar cria um `user_product_id` novo e o kit fica preso ao UP
   *  morto, um `out_of_stock` permanente sem mensagem de erro nenhuma. Guard de app,
   *  espelha `kit_vinculado_ativo` acima; a trigger `familias_bloquear_remocao_componente_kit_virtual`
   *  (migration 20260906140450) é a última linha, esta é a mensagem clara ANTES da mutação. */
  | { tipo: 'kit_virtual_publicado'; kits: string[] }
  /** ADR-0200: Remover apagaria saldo e composição de SKU em kit com variação (exclusão física bloqueada). */
  | { tipo: 'kit_com_variacao'; skus: string[] }
  /** ADR-0200: republicar com transferência de kit aberta — o vínculo que ela usa não pode sumir. */
  | { tipo: 'kit_em_transferencia' }
  /** ADR-0200: exclusão de publicação pendente (dono = raiz antiga). Republicar apagaria o único dono capaz de
   *  soltá-la, e ela pode ser criação remota incerta: o operador reenvia a publicação pendente primeiro. */
  | { tipo: 'kit_publicacao_pendente' }
  /** ADR-0168: sold_quantity > 0 em qualquer MLB do codigo_pai — zero mutação ML, zero delete local. */
  | { tipo: 'tem_movimentacao' }
  /** ADR-0185: a cópia vigente do produto ainda está sendo processada/publicada — espera e repete. */
  | { tipo: 'em_processamento' }
  | { tipo: 'preservada'; familiaId: string; loteId: string }
  | { tipo: 'ok'; familiasRemovidas: number; lotesRemovidos: number }
  /** ADR-0201: algum MLB do produto está travado (saga da galeria, quarentena ou outro escritor). Nada mudou. */
  | { tipo: 'item_ocupado' }
  /** ADR-0223: algum MLB do produto está no Full — o estoque é do ML, o PubliAI não remove nem republica. Nada mudou. */
  | { tipo: 'item_full' };

interface SnapshotMLRemocao {
  id: string;
  item: ItemMLAtual | null;
}

function coletarIdsMLRemover(mlItemId: string | null, filhos: FilhoComp[], idsRaizes: string[]): string[] {
  const ids = new Set<string>(idsRaizes);
  if (mlItemId) ids.add(mlItemId);
  for (const f of filhos) {
    if (f.itemExternoId) ids.add(f.itemExternoId);
  }
  return [...ids];
}

async function verificarVendasRemocaoML(
  getToken: () => Promise<string>,
  ids: string[],
): Promise<{ temMovimentacao: boolean; temFull: boolean; snapshots: SnapshotMLRemocao[] }> {
  const snapshots: SnapshotMLRemocao[] = [];
  for (const id of ids) {
    const token = await getToken();
    try {
      const item = await buscarItemML(token, id);
      if ((item.soldQuantity ?? 0) > 0) {
        return { temMovimentacao: true, temFull: false, snapshots: [] };
      }
      snapshots.push({ id, item });
    } catch (e) {
      const st = (e as { status?: number }).status;
      if (st === 404 || st === 410) {
        snapshots.push({ id, item: null });
        continue;
      }
      throw new Error(`remover-publicado: consultar anúncio ${id} no ML falhou: ${(e as Error).message}`);
    }
  }
  return { temMovimentacao: false, temFull: snapshots.some((s) => ehFull(s.item?.logisticType)), snapshots };
}

async function encerrarItensMLRemocao(
  getToken: () => Promise<string>,
  snapshots: SnapshotMLRemocao[],
): Promise<void> {
  for (const { id, item } of snapshots) {
    if (!item || itemJaExcluidoML(item)) continue;
    const token = await getToken();
    await excluirItemML(token, id, item);
  }
}

/**
 * ADR-0154 D-13: títulos dos Kits Virtuais PUBLICADOS que usam este produto como componente —
 * casado por `codigo_pai` (enriquecimento do catálogo local, D-12, pode ser nulo) OU por
 * `item_externo_id` (o próprio anúncio raiz e/ou seus itens técnicos User Products). Só estas
 * duas colunas: `familias` não tem `user_product_id` (só a trigger de banco, via join com
 * `anuncios_externos_itens`, consegue casar por ele — ver comentário da migration).
 *
 * Duas queries simples (`.eq`/`.in`, sem embed nem `.or()`) em vez de um join filtrado: o match
 * por `codigo_pai`/`item_externo_id` roda aqui em JS. Kits são dezenas por org (D-14), a
 * segunda ida ao banco é barata.
 */
async function kitsVirtuaisPublicadosBloqueando(
  admin: SupabaseClient, orgId: string, codigoPai: string, itemExternoIds: (string | null)[],
): Promise<string[]> {
  // `publicando` entra junto com `publicado`: entre gravar os componentes e o CREATE do ML
  // voltar existe uma janela em que remover o componente produz exatamente o UP morto que a
  // D-13 evita — o kit nasceria já preso a um user product que não existe mais. Mesmo conjunto
  // "vivo" do guard de kit vinculado (ADR-0151), que também bloqueia com o CREATE em voo.
  const { data: kits, error: kitsErr } = await admin.from('kits_virtuais')
    .select('id, titulo').eq('org_id', orgId).in('status', ['publicando', 'publicado']);
  if (kitsErr) throw new Error(`remover-publicado: consultar kits virtuais falhou: ${kitsErr.message}`);
  if (!kits || kits.length === 0) return [];

  const { data: comps, error: compsErr } = await admin.from('kits_virtuais_componentes')
    .select('kit_id, codigo_pai, item_externo_id')
    .eq('org_id', orgId).in('kit_id', kits.map((k) => k.id as string));
  if (compsErr) throw new Error(`remover-publicado: consultar componentes de kit falhou: ${compsErr.message}`);

  const ids = new Set(itemExternoIds.filter((v): v is string => !!v));
  const tituloPorKit = new Map(kits.map((k) => [k.id as string, k.titulo as string]));
  const titulos = new Set<string>();
  for (const c of comps ?? []) {
    const bate = c.codigo_pai === codigoPai || ids.has(c.item_externo_id as string);
    if (bate) {
      const titulo = tituloPorKit.get(c.kit_id as string);
      if (titulo) titulos.add(titulo);
    }
  }
  return [...titulos];
}

/**
 * Trava mantida quando o fluxo para no meio (pausou e não concluiu): o retry é um clique do operador ("tente de novo em
 * instantes"). Bem abaixo do teto de 240 min dos escritores adiados (`update-familia-ml`/split), que esperam em vez de
 * virar `erro`; cada retry que para de novo renova.
 */
export const TTL_PENDENTE_S = 30 * 60;

/** Dono estável por produto: o retry (de qualquer cópia do mesmo `codigo_pai`) reconhece a própria trava. */
const donoRemocao = (orgId: string, canal: string, codigoPai: string) => idDerivado(orgId, `remover:${canal}:${codigoPai}`, 0, 0);

interface EstadoTrava {
  dono: string | null; itens: string[];
  /** Esta chamada já pediu uma ação destrutiva no ML (marcado ANTES da chamada: exceção nela conta). */
  mexeu: boolean;
  /** A trava própria já existia: uma chamada anterior parou no meio e esta é a continuação. */
  continuacao: boolean;
}

/**
 * ADR-0201 (adendo 6; revisão T14): Remover e Republicar adquirem a trava `escritor` de todos os MLB do produto antes da
 * primeira ação destrutiva (pausar/encerrar no ML, `preparar_republicacao`, deletes). Só soltam com o fluxo concluído
 * (`ok`/`preservada`) ou quando nada foi mexido (nem nesta chamada nem numa anterior). Parou no meio (pausa parcial,
 * `em_processamento`/`remocao_pendente`/`em_voo` depois de pausar, exceção) → a trava é MANTIDA e estendida por
 * `TTL_PENDENTE_S`: a galeria não troca fotos no meio de um Republicar/Remover.
 */
export async function removerPublicado(deps: RemoverPublicadoDeps, input: RemoverPublicadoInput): Promise<ResultadoRemocao> {
  const trava: EstadoTrava = { dono: null, itens: [], mexeu: false, continuacao: false };
  let r: ResultadoRemocao;
  try {
    r = await removerPublicadoTravado(deps, input, trava);
  } catch (e) {
    await fecharTrava(deps.admin, input.orgId, trava, false);
    throw e;
  }
  await fecharTrava(deps.admin, input.orgId, trava, r.tipo === 'ok' || r.tipo === 'preservada');
  return r;
}

async function fecharTrava(admin: SupabaseClient, orgId: string, t: EstadoTrava, concluido: boolean): Promise<void> {
  if (!t.dono) return;
  if (concluido || (!t.mexeu && !t.continuacao)) return soltarItens(admin, orgId, t.dono);
  // Falha ao estender: a trava segue com o TTL que já tinha (vence sozinha); nunca solta aqui.
  if (!(await estenderTrava(admin, orgId, t.itens, t.dono, TTL_PENDENTE_S))) {
    console.error('[remover-publicado] estender trava pendente falhou', t.itens.join(','));
  }
}

async function removerPublicadoTravado(
  deps: RemoverPublicadoDeps, input: RemoverPublicadoInput, trava: EstadoTrava,
): Promise<ResultadoRemocao> {
  const { admin } = deps;
  const { familiaId, orgId, canal } = input;

  const { data: alvo, error: alvoErr } = await admin.from('familias')
    .select(`id, lote_id, codigo_pai, ml_item_id, org_id, kit_multiplicador, status, ${EMBED_MODULOS}`)
    .eq('id', familiaId).eq('org_id', orgId).maybeSingle();
  if (alvoErr) throw new Error(`remover-publicado: consultar família falhou: ${alvoErr.message}`);
  if (!alvo) return { tipo: 'nao_encontrada' };
  // Invariante ADR-0019: este escape hatch só remove famílias PUBLICADAS. Em User Products,
  // porém, `familias.ml_item_id` só é gravado quando a saga chega a `ativo`
  // (publicar-familia-up.ts) — uma saga que parou no meio deixa filhos VIVOS no ML sem esse
  // campo. Desde o guard de 2026-09-10 essa família também não pode ser excluída (o item remoto
  // recusa), então exigir `ml_item_id` aqui a deixaria presa nas duas portas: nem removível nem
  // excluível, com anúncio vivo lá fora — o oposto do que o guard existe para evitar. Filho com
  // `item_externo_id` é a mesma prova de publicação que o guard usa, e a mini-saga abaixo já
  // opera por `idsExternos`, não por `ml_item_id`.
  if (!alvo.ml_item_id) {
    const { data: raizes, error: raizesErr } = await admin.from('anuncios_externos')
      .select('anuncios_externos_itens(item_externo_id)')
      .eq('org_id', alvo.org_id).eq('canal', canal).eq('codigo_pai', alvo.codigo_pai);
    if (raizesErr) throw new Error(`remover-publicado: consultar itens remotos falhou: ${raizesErr.message}`);
    const temFilhoVivo = ((raizes ?? []) as Array<{ anuncios_externos_itens?: Array<{ item_externo_id: string | null }> }>)
      .some((r) => (r.anuncios_externos_itens ?? []).some((i) => !!i.item_externo_id));
    if (!temFilhoVivo) return { tipo: 'nao_publicada' };
  }

  // Guarda: bloqueia se há família do mesmo codigo_pai em 'publicando' (UPDATE em voo depende do ml_item_id).
  const { data: emVoo, error: emVooErr } = await admin.from('familias')
    .select('id').eq('codigo_pai', alvo.codigo_pai).eq('org_id', alvo.org_id).eq('status', 'publicando').limit(1);
  if (emVooErr) throw new Error(`remover-publicado: consultar em_voo falhou: ${emVooErr.message}`);
  if (emVoo && emVoo.length > 0) return { tipo: 'em_voo' };

  // ADR-0151 D-14: base com kit vinculado ativo não é removível — o kit venderia contra
  // uma base que não existe mais e a venda não teria onde debitar. Roda ANTES de qualquer
  // mutação (mini-saga UP incluída): a guard de banco é a última linha, esta é a primeira.
  //
  // Consulta inline (não `listarKitsVivos` da Task 1) DE PROPÓSITO: aquele helper é fail-open
  // (loga e devolve `[]` em erro de query) porque o chamador dele no push é a venda, que é
  // sagrada. Aqui é o oposto — o que vem depois é irreversível (a mini-saga pausa filhos no
  // ML e depois `storage.remove()` apaga fotos), e toda query irmã desta função já é
  // fail-closed (`alvoErr`, `emVooErr`, `externosErr`, `filhosErr`, `familiasErr`...). Um erro
  // transiente aqui virando "sem kit" removeria a base por baixo de um kit vivo — degradar
  // errado do lado mais caro possível.
  if (alvo.kit_multiplicador == null) {
    const { data: kitsRaw, error: kitsErr } = await admin.from('familias')
      .select('codigo_pai, kit_multiplicador')
      .eq('org_id', alvo.org_id).eq('kit_base_codigo_pai', alvo.codigo_pai)
      .not('kit_multiplicador', 'is', null)
      .in('status', STATUS_KIT_VIVO as unknown as string[]);
    if (kitsErr) throw new Error(`remover-publicado: consultar kits vinculados falhou: ${kitsErr.message}`);
    // Um `codigo_pai` por kit (ciclos de UPDATE deixam várias linhas do mesmo kit) — mesma
    // regra de canonicidade do resto do sistema.
    const porPai = new Map<string, number>();
    for (const k of kitsRaw ?? []) {
      const pai = k.codigo_pai as string;
      if (!porPai.has(pai)) porPai.set(pai, Number(k.kit_multiplicador));
    }
    if (porPai.size > 0) {
      return {
        tipo: 'kit_vinculado_ativo',
        kits: [...porPai].map(([codigoPai, multiplicador]) => ({ codigoPai, multiplicador })),
      };
    }
  }

  // ADR-0200: SKU de qualquer cópia do pai em kit com variação. Antes de qualquer mutação no ML. Remover
  // recusa sempre (spec, item 15); republicar recusa com a exclusão do SKU tomada — transferência ou ativação
  // (o vínculo que ela usa não pode sumir) ou publicação pendente. A RPC disputa a mesma exclusão de novo,
  // na transação. Org sem o módulo não consulta nada.
  if (kitLigado(alvo)) {
    const { data: copias, error: copiasErr } = await admin.from('familias')
      .select('variacoes(codigo)').eq('org_id', alvo.org_id).eq('codigo_pai', alvo.codigo_pai);
    if (copiasErr) throw new Error(`remover-publicado: consultar SKUs do produto falhou: ${copiasErr.message}`);
    const codigos = [...new Set(((copias ?? []) as Array<{ variacoes?: Array<{ codigo: string }> }>)
      .flatMap((f) => (f.variacoes ?? []).map((v) => v.codigo)))];
    const participantes = [...await skusParticipantes(admin, alvo.org_id as string, codigos, true)].sort();
    if (participantes.length > 0 && !input.preservarFamilia) return { tipo: 'kit_com_variacao', skus: participantes };
    if (participantes.length > 0) {
      const { data: exclusoes, error: exErr } = await admin.from('kit_exclusoes').select('codigo, dono_tipo')
        .eq('org_id', alvo.org_id).in('codigo', participantes);
      if (exErr) throw new Error(`remover-publicado: consultar exclusões de kit falhou: ${exErr.message}`);
      const donos = ((exclusoes ?? []) as Array<{ dono_tipo: string }>).map((x) => x.dono_tipo);
      if (donos.includes('publicacao')) return { tipo: 'kit_publicacao_pendente' };
      if (donos.length > 0) return { tipo: 'kit_em_transferencia' };
    }
  }

  // Mini-saga de remoção User Products (ADR-0088, "Remoção de família UP — pausar todos os
  // filhos no ML, depois deletar local em cascata"): comportamento NOVO, escopado só a UP — o
  // Legacy nunca toca o ML na remoção (ADR-0019), intocado. Detecta UP pela presença de linhas
  // em anuncios_externos_itens (mesmo sinal que update-familia-ml usa pro roteamento).
  const { data: externos, error: externosErr } = await admin.from('anuncios_externos')
    .select('id, mudando_composicao, item_externo_id').eq('org_id', alvo.org_id).eq('codigo_pai', alvo.codigo_pai).eq('canal', canal);
  if (externosErr) throw new Error(`remover-publicado: consultar anuncios_externos falhou: ${externosErr.message}`);
  const idsExternos = (externos ?? []).map((e: { id: string }) => e.id);
  // Produto dividido (ADR-0048): `familias.ml_item_id` é só a partição 0 — as demais partições
  // são anúncios vivos que só existem aqui. Remover/Republicar/guard de kit precisam de todos.
  const idsRaizes = [...new Set((externos ?? [])
    .map((e: { item_externo_id?: string | null }) => e.item_externo_id)
    .filter((id): id is string => !!id))];
  // true ⇔ a mini-saga UP abaixo rodou sobre 1+ filhos (e só chegamos adiante se TODOS
  // confirmaram pausado). false ⇔ Legacy ou UP já esvaziada — ninguém pausou nada no ML.
  let filhosUPPausadosPelaSaga = false;
  let filhos: FilhoComp[] = [];
  // Guarda (revisão Codex): uma mudança de composição em andamento/travada deixa uma janela real
  // onde um filho `retirado=true` pode já estar ATIVO no ML (crash entre ativar-remoto e
  // marcarAtivo, que só então limpa retirado), ou um filho `criacao_incerta` pode ter um POST real
  // já feito no ML sem o id salvo ainda. `mudando_composicao=true` é ligado ANTES de qualquer
  // mutação remota e só limpo DEPOIS de tudo confirmado (atualizar-composicao.ts) — cobre as DUAS
  // janelas por completo. Bloquear aqui evita que a remoção confie em `retirado`/`itemExternoId`
  // ambíguos durante essa janela, em vez de re-verificar por GET cada linha "tombstone" (mais caro
  // e desnecessário fora dessa janela).
  if ((externos ?? []).some((e: { mudando_composicao?: boolean }) => e.mudando_composicao)) {
    return { tipo: 'em_voo' };
  }
  if (idsExternos.length > 0) {
    const { data: filhosRaw, error: filhosErr } = await admin.from('anuncios_externos_itens')
      .select('sku, item_externo_id, retirado, status').in('anuncio_externo_id', idsExternos);
    // Fail-closed (mesmo padrão do roteamento em update-familia-ml/processar.ts): erro de query
    // NUNCA pode virar "não tem filhos UP" em silêncio — arriscaria deletar uma família UP real
    // sem pausar nada primeiro.
    if (filhosErr) throw new Error(`remover-publicado: consultar filhos UP falhou: ${filhosErr.message}`);
    filhosUPPausadosPelaSaga = (filhosRaw ?? []).length > 0;
    filhos = ((filhosRaw ?? []) as Array<Record<string, unknown>>).map((f) => ({
      sku: f.sku as string,
      status: f.status as FilhoComp['status'],
      retirado: !!f.retirado,
      itemExternoId: (f.item_externo_id as string | null) ?? null,
      familyId: null,
    }));
  }

  // ADR-0154 D-13: componente de Kit Virtual publicado não pode ser removido nem republicado —
  // roda ANTES de qualquer mutação (mini-saga UP incluída), nos DOIS ramos (a checagem é comum
  // aos dois: `preservarFamilia` e remoção de verdade passam pelo mesmo `return` abaixo).
  const kitsVirtuaisBloqueando = await kitsVirtuaisPublicadosBloqueando(
    admin, alvo.org_id as string, alvo.codigo_pai as string,
    // `ml_item_id` pode ser null aqui desde 2026-09-10 (UP com saga interrompida): só os filhos
    // provam a publicação. Filtra para não passar null adiante como se fosse id de item.
    [alvo.ml_item_id as string | null, ...idsRaizes, ...filhos.map((f) => f.itemExternoId)].filter((id): id is string => !!id),
  );
  if (kitsVirtuaisBloqueando.length > 0) {
    return { tipo: 'kit_virtual_publicado', kits: kitsVirtuaisBloqueando };
  }

  // ADR-0201: daqui em diante tudo é destrutivo — trava todos os MLB do produto (partições, raiz e filhos UP).
  const itensTrava = coletarIdsMLRemover(alvo.ml_item_id as string | null, filhos, idsRaizes);
  if (itensTrava.length > 0) {
    const dono = donoRemocao(orgId, canal, alvo.codigo_pai as string);
    const { data: proprias, error: propriasErr } = await admin.from('ml_item_travas').select('item_id')
      .eq('org_id', orgId).eq('dono_id', dono).eq('dono_tipo', 'escritor').limit(1);
    if (propriasErr) throw new Error(`remover-publicado: consultar trava própria falhou: ${propriasErr.message}`);
    if (!(await travarItens(admin, orgId, itensTrava, dono))) return { tipo: 'item_ocupado' };
    Object.assign(trava, { dono, itens: itensTrava, continuacao: (proprias ?? []).length > 0 });
  }

  if (input.preservarFamilia) {
    // ADR-0185: a RPC prepara a cópia mais nova com vínculo; se ela ainda está em processamento a
    // RPC recusaria DEPOIS da pausa no ML — checar antes evita pausar à toa.
    const { data: vigente, error: vigErr } = await admin.from('familias')
      .select('status').eq('org_id', alvo.org_id).eq('codigo_pai', alvo.codigo_pai)
      .not('ml_item_id', 'is', null)
      .order('criado_em', { ascending: false }).limit(1).maybeSingle();
    if (vigErr) throw new Error(`remover-publicado: consultar família vigente falhou: ${vigErr.message}`);
    // Sem cópia com vínculo (UP com saga interrompida) a RPC preserva a família pedida — o status
    // que importa é o dela.
    const statusVigente = (vigente as { status?: string } | null)?.status ?? (alvo.status as string | undefined);
    if (statusVigente && ['pendente', 'processando', 'publicando'].includes(statusVigente)) {
      return { tipo: 'em_processamento' };
    }
    // ADR-0223: item Full não é pausado nem desvinculado pelo PubliAI. Lê o `shipping` ao vivo ANTES
    // de qualquer PUT; leitura que falha lança (fail-closed, nunca vira "não é Full"). Sem conexão não há como ler: lança.
    if (itensTrava.length > 0) {
      if (!deps.ctx) throw new Error('Organização sem conexão com o Mercado Livre');
      const ctx = deps.ctx;
      for (const id of itensTrava) {
        try {
          if (ehFull((await buscarItemML(await ctx.getToken(), id)).logisticType)) return { tipo: 'item_full' };
        } catch (e) {
          const st = (e as { status?: number } | null)?.status;
          if (st === 404 || st === 410) continue;
          throw new Error(`remover-publicado: consultar anúncio ${id} no ML falhou: ${(e as Error).message}`);
        }
      }
    }
    // ADR-0088: republicar pausa todos os filhos UP no ML antes de cortar o vínculo local.
    if (filhos.length > 0) {
      if (!deps.ctx || !deps.conexao) throw new Error('Organização sem conexão com o Mercado Livre');
      const { ctx, conexao } = deps;
      const fetchLike = deps.fetchLike ?? fetch;
      const portas: PortasRemocao = {
        async jaFinalizado(itemExternoId) {
          const item = await buscarItemML(await ctx.getToken(), itemExternoId);
          // Lança (vira pendente) em vez de devolver false: nenhum PUT em item de outra conta.
          if (item.sellerId == null || item.sellerId !== (conexao.contaExternaId ?? '')) {
            throw new Error(`item ${itemExternoId} não é da conta conectada`);
          }
          return item.status === 'closed' || (item.status !== 'active' && itemJaExcluidoML(item));
        },
        pausar: (itemExternoId) => ctx.getToken().then((token) => atualizarStatusML(token, itemExternoId, 'paused')),
        async confirmar(itemExternoId) {
          const item = await buscarItemUP(fetchLike, { accessToken: await ctx.getToken() }, itemExternoId);
          const sellerEsperado = conexao.contaExternaId ?? '';
          if (!item) return { ok: false, status: null };
          if (item.sellerId == null || item.sellerId !== sellerEsperado) {
            return { ok: false, status: item.status, inesperado: true };
          }
          return { ok: true, status: item.status };
        },
        salvarStatus: async (sku, status) => {
          const { error } = await admin.from('anuncios_externos_itens')
            .update({ status }).eq('sku', sku).in('anuncio_externo_id', idsExternos);
          if (error) throw new Error(`salvarStatus (${sku}): ${error.message}`);
        },
      };
      const removerComposicao = deps.removerComposicao ?? removerComposicaoUP;
      trava.mexeu = true;
      const resultado = await removerComposicao(portas, filhos);
      if (resultado.tipo === 'incompleto') {
        return { tipo: 'remocao_pendente', pendentes: resultado.pendentes };
      }
    }
    if (idsExternos.length > 0) {
      const { data: recheck, error: recheckErr } = await admin.from('anuncios_externos')
        .select('mudando_composicao').in('id', idsExternos);
      if (recheckErr) throw new Error(`remover-publicado: re-checar mudando_composicao falhou: ${recheckErr.message}`);
      if ((recheck ?? []).some((e: { mudando_composicao?: boolean }) => e.mudando_composicao)) {
        return { tipo: 'em_voo' };
      }
    }
    // Família Legacy (ou UP já esvaziada): a saga acima não pausou nada — pausa o PRÓPRIO anúncio
    // antes de cortar o vínculo local, senão ele fica ATIVO e órfão no ML e a republicação
    // (CREATE) gera um duplicado. GET primeiro decide: `active` → PUT pausar (o PUT também enforça
    // posse — item de outro seller responde 403 e aborta); já pausado/closed/moderado → nada a
    // pausar (PUT em closed daria 400 e travaria justamente a recuperação de anúncio moderado);
    // 404/410 → item já sumiu, seguro seguir. Erro transiente (GET ou PUT) aborta ANTES de
    // qualquer mutação local — fail-closed, o operador clica de novo (idempotente).
    // Partições de split (ADR-0048) são anúncios Legacy próprios: pausar todas, inclusive quando a
    // partição 0 é UP e a saga acima já cuidou dos filhos dela.
    const aPausar = new Set(idsRaizes);
    if (!filhosUPPausadosPelaSaga) {
      // Invariante implícita (revisão do Fable, 2026-09-10): chegar aqui sem `ml_item_id` só seria
      // possível se o gate lá em cima tivesse aceitado a família por um filho vivo e, 150 linhas
      // depois, `filhos` viesse vazia — os dois leem o MESMO canal e codigo_pai, então não pode.
      // Explícito porque o próximo passo pausaria `null` no ML como se fosse um id.
      if (!alvo.ml_item_id) throw new Error('remover-publicado: família sem ml_item_id e sem filhos UP — inconsistência');
      aPausar.add(alvo.ml_item_id as string);
    }
    if (aPausar.size > 0) {
      if (!deps.ctx) throw new Error('Organização sem conexão com o Mercado Livre');
      // Todos os GET/PUT antes de qualquer mutação local: um erro no meio aborta com o vínculo
      // intacto e o clique seguinte repete (PUT em item já pausado é pulado pelo GET).
      for (const id of aPausar) {
        const token = await deps.ctx.getToken();
        let statusItem: string | null = null;
        let itemSumiu = false;
        try {
          statusItem = (await buscarItemML(token, id)).status;
        } catch (e) {
          const st = (e as { status?: number } | null)?.status;
          if (st === 404 || st === 410) itemSumiu = true;
          else throw new Error(`remover-publicado: consultar anúncio ${id} no ML falhou: ${(e as Error).message}`);
        }
        if (!itemSumiu && statusItem === 'active') {
          trava.mexeu = true;
          await atualizarStatusML(token, id, 'paused');
        }
      }
    }
    // ADR-0185 D-2: uma transação só — escolhe a cópia vigente, apaga as anteriores do pai, zera o
    // vínculo da vigente, apaga as raízes e devolve o lote à Revisão. Antes eram updates soltos só na
    // família pedida (a mais antiga): as mais novas seguiam ligadas ao anúncio pausado.
    const { data: prep, error: prepErr } = await admin.rpc('preparar_republicacao', {
      p_org: alvo.org_id, p_canal: canal, p_codigo_pai: alvo.codigo_pai, p_familia_alvo: alvo.id,
    });
    if (prepErr) {
      const motivo = /republicar:(\w+)/.exec(prepErr.message)?.[1];
      if (motivo === 'nao_publicada') return { tipo: 'nao_publicada' };
      if (motivo === 'nao_encontrada') return { tipo: 'nao_encontrada' };
      if (motivo === 'em_processamento') return { tipo: 'em_processamento' };
      if (motivo === 'kit_em_transferencia') return { tipo: 'kit_em_transferencia' };
      if (motivo === 'kit_publicacao_pendente') return { tipo: 'kit_publicacao_pendente' };
      throw new Error(`remover-publicado: preparar republicação falhou: ${prepErr.message}`);
    }
    const linha = (Array.isArray(prep) ? prep[0] : prep) as { familia_id: string; lote_id: string; lotes_afetados: string[] | null };
    // Lotes que perderam a cópia antiga: reconta (ou remove se vazio), como o Remover.
    for (const loteId of linha.lotes_afetados ?? []) {
      if (loteId !== linha.lote_id) await recontarOuRemoverLote(admin, loteId, false);
    }
    return { tipo: 'preservada', familiaId: linha.familia_id, loteId: linha.lote_id };
  }

  // ADR-0168 D-1/D-2/D-5: Remover destrutivo sempre consulta o ML antes de qualquer delete local.
  if (!deps.ctx) throw new Error('Organização sem conexão com o Mercado Livre');
  const idsML = coletarIdsMLRemover(alvo.ml_item_id as string | null, filhos, idsRaizes);
  const { temMovimentacao, temFull, snapshots } = await verificarVendasRemocaoML(deps.ctx.getToken, idsML);
  if (temMovimentacao) return { tipo: 'tem_movimentacao' };
  if (temFull) return { tipo: 'item_full' }; // ADR-0223: antes de qualquer close/delete
  // Re-checagem ANTES do close/delete irreversível (nit Fable): composição pode ter começado
  // durante os GETs de sold_quantity — abortar aqui evita encerrar itens enquanto a saga UP
  // ainda está criando/ativando filhos. A re-checagem pós-ML (abaixo, antes do Storage) permanece.
  if (idsExternos.length > 0) {
    const { data: recheckPre, error: recheckPreErr } = await admin.from('anuncios_externos')
      .select('mudando_composicao').in('id', idsExternos);
    if (recheckPreErr) throw new Error(`remover-publicado: re-checar mudando_composicao pré-ML falhou: ${recheckPreErr.message}`);
    if ((recheckPre ?? []).some((e: { mudando_composicao?: boolean }) => e.mudando_composicao)) {
      return { tipo: 'em_voo' };
    }
  }
  trava.mexeu = true;
  await encerrarItensMLRemocao(deps.ctx.getToken, snapshots);

  // Codex P2: o vínculo de UPDATE é GLOBAL por (user_id, codigo_pai, ml_item_id not null) —
  // o ingest-lote casa por codigo_pai. Após ciclos de UPDATE existem várias linhas publicadas
  // do mesmo codigo_pai (uma por lote). Remover só a selecionada deixaria outra satisfazendo a
  // busca → a próxima planilha ainda viraria UPDATE no anúncio morto. Removemos TODAS as linhas
  // publicadas do mesmo codigo_pai para realmente cortar o vínculo.
  const { data: familias, error: familiasErr } = await admin.from('familias')
    .select('id, lote_id, user_id, capa_storage_path, capa2_storage_path, capa3_storage_path, variacoes(imagem_path)')
    .eq('codigo_pai', alvo.codigo_pai).eq('org_id', orgId).not('ml_item_id', 'is', null);
  // Fail-closed (revisão Codex): erro aqui virando `alvos=[]` reportaria `ok` sem remover nada.
  if (familiasErr) throw new Error(`remover-publicado: listar famílias pra excluir falhou: ${familiasErr.message}`);
  const alvos = familias ?? [];

  // A família UP com saga interrompida (2026-09-10) não tem `ml_item_id` — só os filhos provam a
  // publicação —, então o filtro acima não a traz. Sem isto ela ficaria no banco depois da
  // remoção, apontando para um anúncio que esta função acabou de encerrar no ML.
  if (!alvos.some((f: { id: string }) => f.id === alvo.id)) {
    const { data: propria, error: propriaErr } = await admin.from('familias')
      .select('id, lote_id, user_id, capa_storage_path, capa2_storage_path, capa3_storage_path, variacoes(imagem_path)')
      .eq('id', alvo.id).eq('org_id', orgId).maybeSingle();
    if (propriaErr) throw new Error(`remover-publicado: reler família alvo falhou: ${propriaErr.message}`);
    if (propria) alvos.push(propria);
  }

  // Re-checagem TOCTOU (revisão Codex): entre o gate de mudando_composicao lá em cima e aqui, o
  // loop de pausar-todos os filhos levou tempo real (N chamadas HTTP) — uma NOVA composição pode
  // ter começado nesse meio-tempo (iniciarComposicao roda ANTES de qualquer mutação remota, então
  // pega qualquer composição que já começou). ANTES de QUALQUER ação destrutiva — inclusive a
  // remoção de fotos do Storage logo abaixo, que não é reversível por um simples "não deletar do
  // banco" (achado round 3: re-checar só antes do delete do banco ainda apagaria fotos de uma
  // família cuja composição começou no meio-tempo, mesmo abortando o delete local depois). Não
  // elimina o TOCTOU por completo (residual: composição pode começar entre esta re-checagem e as
  // ações abaixo, uma janela de milissegundos) — mesma classe de risco "sem lock contra
  // concorrência" já aceita no resto do ADR-0088 (mini-saga de composição, ponytail comment em
  // atualizar-familia-up.ts). Reduz a janela de "toda a duração da remoção" pra "um instante".
  if (idsExternos.length > 0) {
    const { data: recheck, error: recheckErr } = await admin.from('anuncios_externos')
      .select('mudando_composicao').in('id', idsExternos);
    if (recheckErr) throw new Error(`remover-publicado: re-checar mudando_composicao falhou: ${recheckErr.message}`);
    if ((recheck ?? []).some((e: { mudando_composicao?: boolean }) => e.mudando_composicao)) {
      return { tipo: 'em_voo' };
    }
  }

  // Guard de posse: `capa*_storage_path` é editável por QUALQUER membro da org (RLS
  // "familias: update org"), e este remove roda com service_role — a RLS de storage, que só
  // deixa apagar sob o próprio prefixo ("imagens: delete own"), não se aplica aqui. Cada
  // família só pode apagar arquivo sob o prefixo do SEU dono: travar na org seria mais frouxo
  // que a RLS que esta função substitui, e deixaria um membro apagar arquivo de um colega.
  const paths = [...new Set(alvos.flatMap((f) => filtrarPathsDeDonos(
    pathsDaFamilia({
      capa_storage_path: f.capa_storage_path,
      capa2_storage_path: f.capa2_storage_path,
      capa3_storage_path: f.capa3_storage_path,
      variacoes: f.variacoes ?? [],
    }),
    new Set([f.user_id as string]),
  )))];
  if (paths.length > 0) {
    const { error } = await admin.storage.from('imagens').remove(paths);
    if (error) console.warn('remover-publicado storage falhou (segue):', error.message);
  }

  const lotesAfetados = [...new Set(alvos.map((f) => f.lote_id))];
  const { error: delFamiliasErr } = await admin.from('familias').delete().in('id', alvos.map((f) => f.id));
  if (delFamiliasErr) throw new Error(`remover-publicado: deletar familias falhou: ${delFamiliasErr.message}`);
  const { error: delExternosErr } = await admin.from('anuncios_externos')
    .delete()
    .eq('org_id', alvo.org_id)          // E7: escopo por org — não apagar anúncio de outra org com mesmo codigo_pai
    .eq('canal', canal)
    .eq('codigo_pai', alvo.codigo_pai);
  // `familias` já foi apagada quando este erro acontece — não é atômico (revisão Codex, limitação
  // aceita: sem transação/RPC cross-table nesta camada). Propagar pelo menos torna o erro visível
  // em vez de reportar `ok` com o espelho `anuncios_externos` órfão.
  if (delExternosErr) throw new Error(`remover-publicado: deletar anuncios_externos falhou: ${delExternosErr.message}`);

  // ADR-0097: o ledger não tem FK para variacoes, então o cascade das famílias não o
  // alcança. Depois do delete — antes dele o conjunto órfão sairia vazio. Aqui a varredura
  // pode levar HISTÓRICO DE VENDA junto (decisão registrada no ADR): esta é a única porta
  // que remove família publicada, e o operador pediu exclusão sem resíduo.
  await limparMovimentosOrfaos(admin, alvo.org_id as string);

  // Reconta (ou remove se vazio) cada lote afetado. Remover não "conclui" o lote → setConcluido=false.
  let lotesRemovidos = 0;
  for (const loteId of lotesAfetados) {
    if (await recontarOuRemoverLote(admin, loteId, false)) lotesRemovidos++;
  }

  return { tipo: 'ok', familiasRemovidas: alvos.length, lotesRemovidos };
}
