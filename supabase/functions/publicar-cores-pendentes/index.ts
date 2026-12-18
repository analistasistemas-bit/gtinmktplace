// ADR-0129 adendo 2026-12-17 — publicar pela Revisão as cores novas que vieram na planilha sem foto.
// A família já foi atualizada (status 'publicado') e não é mais publicável no lote dela. Esta edge
// monta o MESMO lote manual do "Adicionar variação" (clone da família publicada mais recente),
// só marca as cores escolhidas e encadeia `publicar-familias`. O worker trata o lote manual com
// `preservarPublicadas`: as cores já no ar não têm preço, estoque nem nome tocados.
import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { requireUserOrg } from '../_shared/auth.ts';
import { auditarOperacaoSuporte } from '../_shared/support-audit.ts';
import { resolverConexao } from '../_shared/canais/conexao.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { lerPrecoBaseVivo } from '../_shared/preco/preco-base-vivo.ts';
import { comRetryConcorrencia } from '../_shared/estoque/baixa.ts';
import {
  checarNcmDaFamilia, clonarFamilia, clonarVariacao, decidirIncompleto, ERRO_ORIGEM_MUDOU, estoqueOrigemMudou, haFamiliaEmVoo, limparFamiliaOrfa, precoPublicacaoNova,
} from '../adicionar-variacoes-familia/processar.ts';
import { decidirPendentes, marcarPendentes, validarCorpo, type VariacaoViva } from './processar.ts';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

const CODIGO_8_DIGITOS = /^[0-9]{8}$/;

// ponytail: cópia de adicionar-variacoes-familia/index.ts (encadearPublicacao); mover para _shared
// redeployaria as duas edges por 15 linhas. `enfileiradas > 0` é a prova, não o 200.
async function encadearPublicacao(authorization: string, familiaId: string): Promise<boolean> {
  try {
    const resp = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/publicar-familias`, {
      method: 'POST',
      headers: { Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({ familia_ids: [familiaId] }),
    });
    const corpo = await resp.json().catch(() => null) as { enfileiradas?: number } | null;
    return resp.ok && Number(corpo?.enfileiradas ?? 0) > 0;
  } catch (e) {
    console.error('publicar_cores_pendentes_publicar_falhou', { familiaId, erro: String(e) });
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleOptions();
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  let userId: string, orgId: string;
  let context: Awaited<ReturnType<typeof requireUserOrg>>;
  try { ({ userId, orgId } = context = await requireUserOrg(req, { access: 'write' })); }
  catch (resp) { if (resp instanceof Response) return resp; throw resp; }

  const admin = adminClient();

  // D-7: muda a composição de anúncio publicado → admin-only também na edge.
  if (!context.isAdmin && context.support?.scope !== 'full') {
    await auditarOperacaoSuporte(admin, context, { type: 'org', id: orgId }, 'denied');
    return json({ error: 'Somente administradores podem executar esta ação' }, 403);
  }

  let body: { familia_id?: unknown; chave?: unknown; codigos?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'JSON inválido' }, 400); }
  const corpo = validarCorpo(body);
  if (!corpo.ok) return json({ error: corpo.error }, corpo.status);
  const { familiaId: familiaIdRecebida, chave } = corpo;
  const target = { type: 'familia', id: familiaIdRecebida };

  // Idempotência: retry com a mesma chave reusa o que já foi gravado. Ainda 'pronto' = a 1ª
  // tentativa morreu antes de encadear → encadeia agora (claim de publicar-familias é idempotente).
  const { data: jaExistente } = await admin.from('familias')
    .select('id, lote_id, status, criado_em, mudanca_estrutural').eq('org_id', orgId).eq('chave_cadastro', chave).maybeSingle();
  if (jaExistente) {
    const gravadas = ((jaExistente.mudanca_estrutural as { novas?: string[] } | null)?.novas ?? []).slice().sort();
    if (gravadas.join() !== corpo.codigos.slice().sort().join()) {
      return json({ error: 'Esta solicitação difere da original. Recarregue a tela.' }, 409);
    }
    // Codex r1 #5: 1ª tentativa morreu entre o insert da família e o das variações → nunca
    // enfileirar família vazia. Antiga = limpa; recente = pode estar em voo.
    const { count, error: cErr } = await admin.from('variacoes')
      .select('id', { count: 'exact', head: true }).eq('familia_id', jaExistente.id as string);
    if (cErr || count == null) return json({ error: 'Falha conferindo a solicitação anterior.' }, 500);
    if (count === 0) {
      if (decidirIncompleto(jaExistente.criado_em as string, new Date()) === 'aguardar') {
        return json({ error: 'Solicitação em andamento. Tente novamente.' }, 409);
      }
      await limparFamiliaOrfa(admin, { id: jaExistente.id as string, lote_id: jaExistente.lote_id as string });
      return json({ error: 'A tentativa anterior não terminou. Tente novamente.' }, 409);
    }
    let publicacaoOk = jaExistente.status !== 'erro';
    if (jaExistente.status === 'pronto') {
      publicacaoOk = await encadearPublicacao(req.headers.get('Authorization')!, jaExistente.id as string);
      await admin.from('lotes').update({ status: publicacaoOk ? 'publicando' : 'revisao' }).eq('id', jaExistente.lote_id as string);
    }
    return json({ jaExistia: true, familiaId: jaExistente.id, loteId: jaExistente.lote_id, publicacaoOk, codigos: gravadas });
  }

  const { data: familiaRecebida } = await admin.from('familias')
    .select('codigo_pai').eq('id', familiaIdRecebida).eq('org_id', orgId).maybeSingle();
  if (!familiaRecebida) {
    await auditarOperacaoSuporte(admin, context, target, 'failed');
    return json({ error: 'Produto não encontrado.' }, 404);
  }
  const codigoPai = familiaRecebida.codigo_pai as string;

  // Mesma resolução do adicionar-variacoes-familia: a publicada mais recente é o anúncio vivo.
  const { data: anterior } = await admin.from('familias').select('*')
    .eq('org_id', orgId).eq('codigo_pai', codigoPai).not('ml_item_id', 'is', null)
    .order('publicado_em', { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
  if (!anterior) return json({ error: 'Família ainda não publicada no Mercado Livre.' }, 409);
  // Codex r1 #3: a origem tem de ser a família que está no ar (não uma tentativa em 'erro').
  if (anterior.status !== 'publicado') {
    return json({ error: 'A última atualização deste produto não terminou. Resolva pela tela Lotes antes.' }, 409);
  }
  const { data: variacoesVivas, error: errVivas } = await admin.from('variacoes')
    .select('*').eq('familia_id', anterior.id as string);
  if (errVivas || !variacoesVivas) {
    return json({ error: `Falha lendo variações da família publicada: ${errVivas?.message ?? 'sem dados'}` }, 500);
  }

  const erroNcm = await checarNcmDaFamilia(admin, (anterior.ncm as string | null) ?? null);
  if (erroNcm) return json({ error: erroNcm.error }, erroNcm.status);
  if (!CODIGO_8_DIGITOS.test(codigoPai) || variacoesVivas.some((v) => !CODIGO_8_DIGITOS.test(v.codigo as string))) {
    return json({ error: 'Produto com código fora do padrão de 8 dígitos — não é possível atualizar por este fluxo.' }, 409);
  }

  // D-8: nunca dois lotes da mesma família em voo.
  let emVoo: boolean;
  try { emVoo = await haFamiliaEmVoo(admin, orgId, codigoPai, new Date()); }
  catch (e) {
    console.error('publicar_cores_pendentes_emvoo_falhou', { orgId, codigoPai, erro: String(e) });
    return json({ error: 'Falha verificando atualização em andamento.' }, 500);
  }
  if (emVoo) return json({ error: 'Já existe uma atualização em andamento para este produto.' }, 409);

  // User Products: SKUs vivos no canal (cor já no ar não é "nova") e ids para o preço base.
  // Fail-closed: sem leitura confiável não se decide nem se inventa preço.
  const msg503 = 'Não consegui ler o anúncio no Mercado Livre. Tente novamente em instantes.';
  const { data: raiz, error: raizErr } = await admin.from('anuncios_externos').select('id')
    .eq('org_id', orgId).eq('codigo_pai', codigoPai).eq('canal', 'mercado_livre').eq('particao', 0).maybeSingle();
  if (raizErr) return json({ error: msg503 }, 503);
  const { data: itens, error: itensErr } = raiz
    ? await admin.from('anuncios_externos_itens').select('sku, item_externo_id')
      .eq('anuncio_externo_id', raiz.id as string).eq('retirado', false).not('item_externo_id', 'is', null)
    : { data: [] as { sku: string; item_externo_id: string }[], error: null };
  if (itensErr || !itens) return json({ error: msg503 }, 503);
  const skusVivos = new Set(itens.map((i) => i.sku as string));

  // Preço BASE vivo das irmãs (adendo 2026-11-12). Legacy: menor preco_publicacao das incluídas
  // (garantirPrecoUniforme no worker).
  const idsUP = itens.map((i) => i.item_externo_id as string);
  let preco: number | null;
  if (idsUP.length > 0) {
    const conexao = await resolverConexao(admin, orgId, 'mercado_livre');
    preco = conexao ? await lerPrecoBaseVivo(await getValidAccessTokenConexao(conexao), idsUP) : null;
    if (preco === null) return json({ error: msg503 }, 503);
  } else {
    preco = precoPublicacaoNova(
      variacoesVivas as unknown as { preco_publicacao: number | null; excluida_da_publicacao: boolean }[], 0,
    );
    if (preco <= 0) return json({ error: 'Não achei o preço das cores já publicadas.' }, 409);
  }

  // Estoque canônico = família mais recente do produto (mesma regra do adicionar-variacoes-familia).
  // Lido DEPOIS da chamada de preço ao ML (Codex r2 #1): a janela até o insert fica igual à de lá.
  const { data: maisRecente, error: errRecente } = await admin.from('familias').select('id')
    .eq('org_id', orgId).eq('codigo_pai', codigoPai).order('criado_em', { ascending: false }).limit(1).maybeSingle();
  if (errRecente) return json({ error: `Falha lendo estoque canônico: ${errRecente.message}` }, 500);
  let estoqueCanonico = new Map<string, number>();
  // Releitura SEMPRE, mesmo quando a mais recente é a publicada (Codex r3 #1): `variacoesVivas` foi
  // lido antes da chamada ao ML e pode estar defasado.
  if (maisRecente) {
    const { data: canon, error: errCanon } = await admin.from('variacoes')
      .select('codigo, estoque').eq('familia_id', maisRecente.id as string);
    if (errCanon) return json({ error: `Falha lendo estoque canônico: ${errCanon.message}` }, 500);
    estoqueCanonico = new Map((canon ?? []).map((v) => [v.codigo as string, v.estoque as number]));
  }

  const decisao = decidirPendentes({
    familiaIdRecebida, anteriorId: anterior.id as string, vivas: variacoesVivas as unknown as VariacaoViva[],
    codigos: corpo.codigos, skusVivosNoCanal: skusVivos, estoqueCanonico,
  });
  if (!decisao.ok) return json({ error: decisao.error }, decisao.status);

  const { data: loteNovo, error: loteErr } = await admin.from('lotes')
    .insert({ user_id: userId, org_id: orgId, status: 'publicando', origem: 'manual' }).select('id').single();
  if (loteErr || !loteNovo) {
    await auditarOperacaoSuporte(admin, context, target, 'failed');
    return json({ error: 'Falha criando lote de atualização.' }, 500);
  }
  const loteId = loteNovo.id as string;
  const { data: numeroOrg } = await admin.rpc('proximo_numero_lote', { p_org: orgId });
  if (numeroOrg != null) await admin.from('lotes').update({ numero_org: numeroOrg }).eq('id', loteId);

  const familiaClonada = clonarFamilia(anterior as Record<string, unknown>, { loteId, userId, chave });
  // `intencao` só para a limpeza de órfã do D-8 (`candidataOrfa`) reconhecer esta família.
  familiaClonada.mudanca_estrutural = {
    novas: decisao.codigos, removidas: [], intencao: decisao.codigos.map((codigo) => ({ codigo })),
  };
  const { data: familiaCriada, error: famErr } = await admin.from('familias').insert(familiaClonada).select('id').single();
  if (famErr) {
    await admin.from('lotes').delete().eq('id', loteId);
    if (famErr.code === '23505') return json({ error: 'Solicitação em andamento. Tente novamente.' }, 409);
    await auditarOperacaoSuporte(admin, context, target, 'failed');
    return json({ error: famErr.message }, 500);
  }
  const familiaId = familiaCriada.id as string;

  const clones = variacoesVivas.map((v) => clonarVariacao(
    v as Record<string, unknown>,
    { familiaId, userId, estoqueCanonico: estoqueCanonico.get(v.codigo as string) },
  )) as Array<Record<string, unknown> & { codigo: unknown; excluida_da_publicacao: unknown; preco_publicacao: unknown }>;
  // ADR-0129 adendo 18/12 (6): venda na origem depois da leitura. Relida a cada tentativa, logo antes do insert
  // (antes dele nenhuma baixa escolhe o clone; Codex r3 #1).
  // Fable r4 #3: SKU fora da mais recente clona o estoque da publicada; a baixa dele cai nela — confere também.
  const lidoNaPublicada = new Map(variacoesVivas
    .filter((v) => !estoqueCanonico.has(v.codigo as string)).map((v) => [v.codigo as string, v.estoque as number]));
  const { error: varErr } = await comRetryConcorrencia(async () => (
    (maisRecente && await estoqueOrigemMudou(admin, maisRecente.id as string, estoqueCanonico))
      || (lidoNaPublicada.size > 0 && await estoqueOrigemMudou(admin, anterior.id as string, lidoNaPublicada))
      ? { error: ERRO_ORIGEM_MUDOU }
      : await admin.from('variacoes').insert(marcarPendentes(clones, decisao.codigos, preco, (c) => skusVivos.has(c)
        || !!(variacoesVivas.find((v) => v.codigo === c)?.ml_variation_id)))
  ));
  if (varErr) {
    await admin.from('familias').delete().eq('id', familiaId);
    await admin.from('lotes').delete().eq('id', loteId);
    await auditarOperacaoSuporte(admin, context, target, 'failed');
    if (varErr.code === '40001' || varErr.code === '40P01' || varErr.code === ERRO_ORIGEM_MUDOU.code) {
      return json({ error: 'Estoque deste produto mudou durante a gravação. Tente novamente.' }, 409);
    }
    return json({ error: varErr.message }, 500);
  }

  const publicacaoOk = await encadearPublicacao(req.headers.get('Authorization')!, familiaId);
  if (!publicacaoOk) await admin.from('lotes').update({ status: 'revisao' }).eq('id', loteId);

  await auditarOperacaoSuporte(admin, context, { type: 'familia', id: familiaId }, 'succeeded');
  return json({ loteId, familiaId, publicacaoOk, codigos: decisao.codigos });
});
