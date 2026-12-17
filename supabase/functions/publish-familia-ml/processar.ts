// Miolo testável do worker `publish-familia-ml` (extraído do Deno.serve). Publica UMA família
// no Mercado Livre (CREATE) e — ADR-0088 — roteia famílias multi-cor em categorias User Products
// (item plano) para a saga `publicarFamiliaUP`. O caminho de 1 cor e o multi-cor Legacy ficam
// EXATAMENTE como antes (retry de 1 cor do ADR-0087 intocado).
import { MSG_CRIACAO_NAO_CONFIRMADA } from '../_shared/ml/erro-ml.ts';
import { gravarAposEscrita, PRAZO_ANTES_DO_PUT_MS, PRAZO_GRAVACAO_MS } from '../_shared/publicacao/prazo.ts';
import { temItemNoML } from '../_shared/user-products/item-no-ml.ts';
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { resolverConexao } from '../_shared/canais/conexao.ts';
import type { ChannelConnector } from '../_shared/canais/contrato.ts';
import type { FaixaAtacado } from '../_shared/ml/atacado.ts';
import { atributosFaltantes, categoriaParaTipo } from '../_shared/categoria/atributos.ts';
import type { TipoAviamento } from '../_shared/categoria/detectar.ts';
import { espelharAnuncioExterno } from '../_shared/anuncios/espelhar.ts';
import { montarAnuncioCanonico } from '../_shared/anuncios/montar-canonico.ts';
import { aplicarEstoqueDerivado } from '../_shared/estoque/kit.ts';
import { garantirPrecoUniforme } from '../_shared/preco/grupos.ts';
import { exigirFiscalCompletoSePreciso } from '../_shared/fiscal/gate.ts';
import {
  decidirErroCriarAnuncio, mensagemErroFotoRecuperavel, decidirRetryTransitorio, MAX_RETRIES_TRANSIENTES,
} from '../_shared/publicacao/retry.ts';
import { exigirSemReajusteAtivo } from '../_shared/publicacao/guard-reajuste.ts';
import {
  enfileirarVinculacaoCatalogo, enfileirarSincronizacaoFiscal, enfileirarPublicacoes,
} from '../_shared/queue.ts';
import {
  lerFormatoPublicacao, confirmarFormatoPublicacao, formatoRepoSupabase, type FormatoRepo,
} from '../_shared/ml/formato-publicacao.ts';
import { lerSchemaAtributos } from '../_shared/categoria/schema.ts';
import { completarObrigatorios, type LlmAtributos } from '../_shared/categoria/completar-obrigatorios.ts';
import type { AtributoML } from '../_shared/categoria/atributos.ts';
import { MODELO_MAX_CHARS, marcasProibidas, modeloParaPublicar, type ModeloBusca } from '../_shared/categoria/modelo-busca.ts';
import { aplicarAtacadoPorItem, type ItemAtacado } from '../_shared/user-products/atacado-por-item.ts';
import { publicarFamiliaUP, type PublicarFamiliaUPArgs, type ResultadoUP } from '../_shared/user-products/publicar-familia-up.ts';
import { talvezFinalizarLote } from '../_shared/lote/finalizar.ts';
import { itemConfirmarCriado } from '../_shared/confirmacao/registrar.ts';
import { notificarCategoria } from '../_shared/notificacoes/config.ts';
import { montarMensagemTetoAnuncio } from '../_shared/notificacoes/estoque.ts';
import { EMBED_MODULOS, kitLigado, skusParticipantes } from '../_shared/kit-variacao/politica.ts';
import { fotosDaColuna } from '../_shared/kit-variacao/galeria-coluna.ts';
import { revalidarGaleria } from '../_shared/kit-variacao/galeria-leitura.ts';
import { prepararGaleria } from '../_shared/kit-variacao/galeria-criar.ts';
import { baseTemFullML } from '../_shared/ml/base-full.ts';
import { MSG_FULL_OPERADOR } from '../_shared/ml/full.ts';
import { rebaixarGaleriaSeRecusada, type ErroFoto } from './galeria-recusa.ts';

export interface Job {
  familia_id: string; lote_id: string; listing_type_id?: string;
  /** ADR-0200: versão da política dos SKUs de kit, capturada no enfileiramento (publicar-familias). */
  versoes_kit?: Record<string, number>;
}

export type ResultadoProcessar =
  | { tipo: 'familia_inexistente' }
  | { tipo: 'ja_publicado' }
  | { tipo: 'ok'; itemExternoId: string }
  | { tipo: 'erro'; mensagem: string }
  | { tipo: 'retry'; mensagem: string };

export interface ProcessarDeps {
  admin: SupabaseClient;
  conn: ChannelConnector;
  /** Injetáveis em teste; produção usa os reais. */
  formatoRepo?: FormatoRepo;
  publicarUP?: (args: PublicarFamiliaUPArgs) => Promise<ResultadoUP>;
  finalizarLote?: (loteId: string) => Promise<void>;
  notificar?: typeof notificarCategoria;
  /** Kit vinculado: schema atual da categoria e IA para completar obrigatórios novos (testes injetam). */
  lerSchema?: typeof lerSchemaAtributos;
  /** IA da org (montada no index.ts — o import do SDK não roda no vitest). Ausente = sem IA: obrigatório novo vira erro. */
  llmParaOrg?: (orgId: string) => LlmAtributos;
  /** ADR-0223: a base do kit vinculado tem item no Full? Ausente = leitura real pelo multiget. */
  baseTemFull?: (orgId: string, baseCodigoPai: string) => Promise<boolean | 'erro'>;
}
/** `inicio`: começo do request (orçamento da edge, `_shared/publicacao/prazo.ts`); ausente = agora. */
export interface ProcessarOpts { tentativas: number; inicio?: number }

/** GTIN da unidade que o kit multiplica (ADR-0151 D-5 revisada). Escopo por `org_id` — a mesma
 *  base pode ter homônimo em outra org, e filtrar só por `codigo_pai` vazaria entre tenants.
 *  Base sem código real devolve null: o kit segue sem GTIN, como sempre publicou. */
async function gtinDaUnidadeBase(
  admin: SupabaseClient, orgId: string, codigoPaiBase: string,
): Promise<string | null> {
  const { data } = await admin.from('variacoes')
    .select('gtin, familias!inner(codigo_pai, org_id)')
    .eq('familias.org_id', orgId)
    .eq('familias.codigo_pai', codigoPaiBase)
    .not('gtin', 'is', null)
    .limit(1);
  const linha = (data as Array<{ gtin: string | null }> | null)?.[0];
  return linha?.gtin ?? null;
}

/** Erro definitivo de foto cujo picture_id cacheado expirou ou não existe mais no ML. */
function ehErroDefinitivoFoto(msg: string): boolean {
  return /does not exist|não existe mais no Mercado Livre/i.test(msg) || /Problema nas fotos/i.test(msg);
}

async function limparCacheFotosFamilia(admin: SupabaseClient, familiaId: string): Promise<void> {
  await admin.from('variacoes').update({ ml_picture_id: null }).eq('familia_id', familiaId);
  await admin.from('familias').update({
    capa_ml_picture_id: null,
    capa2_ml_picture_id: null,
    capa3_ml_picture_id: null,
  }).eq('id', familiaId);
}

/** Itens do anúncio no retry do atacado. UP: `ml_item_id` é só o 1º filho, cada filho tem o seu preço. Legacy: um item,
 *  com preço único (ADR-0160); preços diferentes ficam sem base e viram erro. */
async function itensDoAtacado(
  admin: SupabaseClient, orgId: string, mlItemId: string, precos: Map<string, number | null>,
): Promise<ItemAtacado[]> {
  const tabela = () => admin.from('anuncios_externos_itens');
  const raiz = await tabela().select('anuncio_externo_id').eq('org_id', orgId).eq('item_externo_id', mlItemId);
  if (raiz.error) throw new Error(`atacado (retry): ${raiz.error.message}`);
  const rootId = raiz.data?.[0]?.anuncio_externo_id;
  if (!rootId) {
    const distintos = new Set([...precos.values()].filter((p) => p !== null));
    return [{ id: mlItemId, preco: distintos.size === 1 ? [...distintos][0] : null }];
  }
  const filhos = await tabela().select('sku, item_externo_id, status, retirado').eq('org_id', orgId).eq('anuncio_externo_id', rootId);
  if (filhos.error) throw new Error(`atacado (retry): ${filhos.error.message}`);
  return (filhos.data ?? []).filter((f) => !f.retirado && f.status === 'ativo' && f.item_externo_id)
    .map((f) => ({ id: f.item_externo_id as string, preco: precos.get(f.sku as string) ?? null }));
}

export async function processarFamiliaML(deps: ProcessarDeps, job: Job, opts: ProcessarOpts): Promise<ResultadoProcessar> {
  const { admin, conn } = deps;
  const formatoRepo = deps.formatoRepo ?? formatoRepoSupabase(admin);
  const publicarUP = deps.publicarUP ?? publicarFamiliaUP;
  const finalizarLote = deps.finalizarLote ?? ((loteId: string) => talvezFinalizarLote(admin, loteId));
  const { tentativas } = opts;
  const inicio = opts.inicio ?? Date.now();
  const podeGravar = () => Date.now() - inicio < PRAZO_GRAVACAO_MS;
  // Rodada 5 (17/12): o POST de criação saiu com sucesso (item criado). Daqui em diante nunca retry (duplicaria).
  let itemCriado: string | null = null;

  // ADR-0200: o módulo da org vem embutido (sem consulta nova); `publicarFamiliaUP` lê o mesmo embed.
  const { data: familia } = await admin.from('familias').select(`*, ${EMBED_MODULOS}`).eq('id', job.familia_id).single();
  if (!familia) return { tipo: 'familia_inexistente' };

  const conexao = await resolverConexao(admin, familia.org_id, 'mercado_livre');
  const ctx = {
    getToken: () => conexao
      ? getValidAccessTokenConexao(conexao)
      : Promise.reject(new Error('Organização sem conexão com o Mercado Livre')),
  };

  if (familia.ml_item_id) {
    // Já publicado: garante só a descrição (recurso separado pode ter faltado antes).
    if (familia.descricao_ml) {
      try {
        await conn.garantirDescricao(ctx, familia.ml_item_id, familia.descricao_ml);
      } catch (e) {
        console.error(`descrição (retry) falhou para ${familia.ml_item_id}:`, e);
      }
    }
    // Atacado (PxQ): garante a aplicação se há faixas e ainda não aplicado (retry/idempotência).
    try {
      const faixasJa = Array.isArray(familia.atacado) ? (familia.atacado as FaixaAtacado[]) : [];
      if (faixasJa.length > 0 && familia.atacado_status !== 'aplicado') {
        const { data: vs } = await admin.from('variacoes')
          .select('codigo, preco_publicacao').eq('familia_id', job.familia_id).eq('excluida_da_publicacao', false);
        const precos = new Map((vs ?? []).map((v) => [v.codigo as string, v.preco_publicacao == null ? null : Number(v.preco_publicacao)]));
        const itens = await itensDoAtacado(admin, familia.org_id, familia.ml_item_id, precos);
        const erro = await aplicarAtacadoPorItem(conn, ctx, itens, faixasJa);
        await admin.from('familias').update(erro
          ? { atacado_status: 'erro', atacado_erro: erro }
          : { atacado_status: 'aplicado', atacado_erro: null }).eq('id', job.familia_id);
      }
    } catch (e) {
      console.error('atacado (bloco retry) falhou inesperadamente:', e instanceof Error ? e.message : String(e));
    }
    return { tipo: 'ja_publicado' };
  }

  // ADR-0204: o payload deste CREATE levou a galeria da base do kit vinculado. Fora do `try` porque o rebaixamento da
  // recusa de foto (item 4) também roda no `catch`, onde `anuncio` não existe.
  let galeriaUsada = false;
  let codigoGaleria = '';
  const rebaixarGaleria = (erro: ErroFoto) => rebaixarGaleriaSeRecusada({
    admin, orgId: familia.org_id as string, familiaId: job.familia_id, codigo: codigoGaleria, galeriaUsada, tentativas,
    erro, notificar: deps.notificar,
  });
  // Rodada 4b (17/12): desfecho do POST de criação sem resposta definitiva (Legacy e saga UP). Sem limpar fotos: o
  // anúncio que pode ter nascido usa esses ids.
  // Rodada 5: nunca lança — banco fora aqui viraria retry no catch. Sem gravar, responde 200 (varredura ADR-0226).
  const erroPostAmbiguo = async (): Promise<ResultadoProcessar> => {
    const gravou = await gravarAposEscrita(() => admin.from('familias')
      .update({ status: 'erro', erro_mensagem: MSG_CRIACAO_NAO_CONFIRMADA }).eq('id', job.familia_id),
    `status erro POST ambíguo (${job.familia_id})`, undefined, podeGravar);
    if (gravou && podeGravar()) {
      await finalizarLote(job.lote_id).catch((e) => console.error('finalizar lote (POST ambíguo):', (e as Error).message));
    }
    return { tipo: 'erro', mensagem: MSG_CRIACAO_NAO_CONFIRMADA };
  };
  try {
    // Spec reajuste C2: reajuste de preço em massa ativo → 400 definitivo (erro de consulta retenta).
    await exigirSemReajusteAtivo(admin, familia.org_id as string, familia.codigo_pai as string);

    // ADR-0223: kit vinculado não nasce sobre base no Full (o estoque é do ML). Antes de qualquer escrita; leitura
    // que falha não presume "fora do Full": 503 retentável.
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

    const { data: variacoes } = await admin.from('variacoes')
      .select('*').eq('familia_id', job.familia_id).eq('excluida_da_publicacao', false);
    if (!variacoes || variacoes.length === 0) throw new Error('Sem cores incluídas para publicar');

    // ADR-0160: a trava de preço uniforme desceu para imediatamente antes do POST Legacy.
    //
    // Ela rodava aqui, antes de `lerFormatoPublicacao`, e por isso barrava também as categorias
    // User Products — onde cada cor vira um item ML próprio e preços diferentes são o recurso
    // oferecido pelo ML, não um bug de roteamento. O gate financeiro continua inteiro: nenhum
    // caminho Legacy publica preço divergente.

    // ADR-0135 D-7: fiscal completo antes de QUALQUER escrita no ML (org com módulo).
    const fiscalAtivo = await exigirFiscalCompletoSePreciso(admin, familia);

    // Kit vinculado não passa pela Revisão: a categoria pode ter ganhado obrigatório depois que a base publicou
    // (PRODUCT_CONSERVATION em MLB455708, 15/11). Completa pela IA e grava antes do gate — é o que faz o Reenviar
    // de um kit que falhou por isso funcionar. Leitura do schema falhou → segue como antes (o ML responde).
    if (familia.kit_base_codigo_pai && familia.kit_multiplicador && familia.categoria_ml_id) {
      let schemaKit: Awaited<ReturnType<typeof lerSchemaAtributos>> = [];
      try {
        schemaKit = await (deps.lerSchema ?? lerSchemaAtributos)(await ctx.getToken(), familia.categoria_ml_id as string);
      } catch (e) { console.warn('kit_schema_indisponivel', String(e)); }
      if (schemaKit.length > 0) {
        const llm: LlmAtributos = deps.llmParaOrg?.(familia.org_id as string) ?? (() => Promise.resolve({}));
        const c = await completarObrigatorios(
          schemaKit, (familia.atributos_ml as AtributoML[] | null) ?? [],
          { nome: (familia.titulo_ml ?? familia.nome_pai) as string, descricao: (familia.descricao_ml as string | null) ?? undefined },
          llm,
        );
        if (c.faltam.length > 0) {
          // Definitivo (400), sem retentar: medido em 15/11 com o kit 4 de 00000182 — a IA omite 5 de 5 vezes, porque
          // conservação não consta no título nem na descrição (e ela não pode inventar). Só o operador sabe: o diálogo
          // do kit mostra o campo (EditorAtributosFaltantes) e o Reenviar seguinte passa por aqui com a ficha completa.
          // Grava os faltantes: é o que faz a Revisão (card da categoria) também oferecer o campo. Best-effort.
          await admin.from('familias').update({ atributos_faltantes: c.faltam }).eq('id', job.familia_id);
          const err = new Error(
            `A categoria passou a exigir: ${c.faltam.join(', ')}. Abra o kit no produto-base, escolha o valor em `
            + '"Complete para publicar" e clique em Reenviar. Nada foi enviado ao Mercado Livre.',
          ) as Error & { status?: number };
          err.status = 400;
          throw err;
        }
        if (c.resolvidos.length > 0) {
          const faltantes = ((familia.atributos_faltantes as string[] | null) ?? []).filter((f) => !c.resolvidos.includes(f));
          const { error } = await admin.from('familias')
            .update({ atributos_ml: c.atributos, atributos_faltantes: faltantes }).eq('id', job.familia_id);
          if (error) throw new Error(`Não foi possível salvar os atributos do kit: ${error.message}`);
          familia.atributos_ml = c.atributos;
          familia.atributos_faltantes = faltantes;
        }
      }
    }

    // Gate de atributos obrigatórios. Aviamento conhecido (override) → validador por-tipo (atual);
    // categoria prevista/manual → lista genérica persistida (E3/E4, schema da API); sem categoria → bloqueia.
    const tipoAviamento = (familia.tipo_aviamento ?? 'outro') as TipoAviamento;
    const faltam = categoriaParaTipo(tipoAviamento) != null
      ? atributosFaltantes(tipoAviamento, familia.atributos_ml ?? [])
      : (familia.categoria_ml_id ? ((familia.atributos_faltantes as string[] | null) ?? []) : ['CATEGORIA']);
    if (faltam.length) throw new Error(`Atributos obrigatórios faltando: ${faltam.join(', ')}`);

    // ADR-0216 decisão 10: revalida o Modelo contra o título de agora (o operador pode ter mudado o
    // título depois). Só família com `modelo_busca` (CREATE pós-ADR); kit e antigas passam intocadas.
    // CREATE parcial (revisão Codex r3): item já no ML → o Modelo enviado não muda (PARENT_PK).
    const revalidar = familia.operacao !== 'UPDATE' && !!familia.modelo_busca
      && !(await temItemNoML(admin, familia.codigo_pai as string, familia.org_id as string).catch(() => true));
    if (revalidar) {
      const mb = familia.modelo_busca as ModeloBusca;
      const atuais = (familia.atributos_ml as AtributoML[] | null) ?? [];
      const revisado = modeloParaPublicar(atuais, mb, {
        titulo: (familia.titulo_ml as string | null) ?? '',
        marcas: marcasProibidas(atuais, [familia.marca as string | null, familia.fornecedor as string | null]),
        max: mb.max ?? MODELO_MAX_CHARS,
      });
      if (revisado !== atuais) {
        const { error: modeloErr } = await admin.from('familias').update({ atributos_ml: revisado }).eq('id', job.familia_id);
        if (modeloErr) throw new Error(`Modelo revisado: ${modeloErr.message}`);
        familia.atributos_ml = revisado;
      }
    }

    // ADR-0151 D-8: kit vinculado publica floor(estoque_base/N), nunca `variacoes.estoque`
    // (que é 0 por construção). Família comum passa intocada.
    const variacoesParaPublicar = await aplicarEstoqueDerivado(
      admin, familia.org_id as string, familia as never, variacoes,
    );
    const anuncio = await montarAnuncioCanonico(admin, conn, ctx, familia, variacoesParaPublicar, job.listing_type_id);
    // Rodada 6 (17/12): fotos e leituras vêm antes; nenhum POST (Legacy ou saga UP) sai depois de 75 s do início do request.
    // Barrado = nada criado → retry. Sem isso a edge podia morrer depois do POST e antes de gravar o ml_item_id.
    anuncio.antesDoPost = () => Date.now() - inicio <= PRAZO_ANTES_DO_PUT_MS;

    // ADR-0151 D-5 (revisada): o kit continua publicando SEM GTIN por padrão. Só se o canal
    // recusar o item por GTIN obrigatório (alimentos e afins) o conector reenvia com o código da
    // unidade-base — é assim que o ML modela pack (GTIN da unidade + UNITS_PER_PACK, tag
    // `pack_multiplier`). Sem esse valor o kit fica preso em 'erro' nessas categorias.
    if (familia.kit_base_codigo_pai) {
      anuncio.gtinPackFallback = await gtinDaUnidadeBase(
        admin, familia.org_id as string, familia.kit_base_codigo_pai as string,
      );
    }

    // ADR-0204: kit vinculado leva a galeria da base (`variacoes.galeria_ml_fotos`). Só aqui — nunca no canônico, que é
    // o mesmo do kit com variação. Relida no ML antes do POST; o que sumiu/foi moderado sai. Nunca trava a publicação.
    if (familia.kit_base_codigo_pai && familia.kit_multiplicador) {
      const vk = variacoes.find((v) => (fotosDaColuna(v.galeria_ml_fotos)?.length ?? 0) > 0);
      if (vk) {
        const prep = await prepararGaleria(
          fotosDaColuna(vk.galeria_ml_fotos) ?? [], async (fs) => revalidarGaleria(await ctx.getToken(), fs),
        );
        if (prep.aviso) {
          try {
            await (deps.notificar ?? notificarCategoria)(admin, familia.org_id, 'estoque', `Kit ${vk.codigo}: ${prep.aviso}`, {
              chave: `kit_galeria:${vk.codigo}:reduzida`,
            });
          } catch (e) { console.warn('kit_galeria_aviso_falhou', String(e)); }
        }
        if (prep.fotos.length > 0) {
          anuncio.galeriaFotoIds = prep.fotos.map((x) => x.id);
          galeriaUsada = true;
          codigoGaleria = vk.codigo as string;
        }
      }
    }

    // ── ADR-0088: roteamento multi-cor User Products ────────────────────────────────────────
    // Multi-cor (>1 variação) OU qualquer variação com tamanho entra em jogo. O caso de 1 cor
    // SEM tamanho e o multi-cor Legacy seguem pelo caminho de sempre (retry ADR-0087 intocado).
    //
    // ADR-0167: o Spike 051 provou (chamada real /items/validate) que categorias de roupa/calçado
    // recusam `variations[]` incondicionalmente — inclusive com 1 SKU só. O retry reativo de 1
    // cor do ADR-0087 (dentro de `criarAnuncio`) NÃO sabe resolver o guia de tamanhos (isso só
    // acontece dentro da saga UP, `publicarFamiliaUP`) — deixar 1 SKU com tamanho cair em
    // `criarAnuncio` publicaria sem SIZE_GRID_ID (rejeitado pelo ML) ou falharia com uma
    // mensagem confusa. Por isso `temTamanho` entra no gate mesmo com `variacoes.length === 1`.
    const categoria = anuncio.categoriaId;
    const temTamanho = anuncio.variacoes.some((v) => !!v.tamanho);
    const podeUP = (anuncio.variacoes.length > 1 || temTamanho) && !!categoria && !!conexao;

    // Dispara a saga UP e mapeia o desfecho. publicarFamiliaUP já persiste familias/variacoes/raiz
    // e marca 'publicado' só quando TODAS as cores ficam ativas; aqui só finaliza o lote + resposta.
    const rotaSagaUP = async (): Promise<ResultadoProcessar> => {
      // aceitaEmptyGtin: mesma leitura de schema do conector (o fallback hard-coded dos aviamentos
      // pode devolver false p/ uma categoria UP recém-detectada → EMPTY_GTIN_REASON omitido → POST falha).
      let aceitaEmptyGtin: boolean | undefined;
      try {
        const schema = await lerSchemaAtributos(await ctx.getToken(), categoria!);
        if (schema.length) aceitaEmptyGtin = schema.some((s) => s.id === 'EMPTY_GTIN_REASON');
      } catch { /* fallback hard-coded do montarPayloadItem */ }
      const r = await publicarUP({
        admin, conn, ctx, conexao: conexao!, familia, anuncio, categoriaId: categoria!, aceitaEmptyGtin,
        versoesKit: job.versoes_kit,
      });
      await finalizarLote(job.lote_id);
      if (r.estado === 'ativo') {
        // ADR-0135 (fix round 1): rota UP também enfileira — o ML replica fiscal_information
        // para os itens irmãos; falha de enqueue NÃO desfaz a publicação (spec §3).
        if (fiscalAtivo) {
          try { await enfileirarSincronizacaoFiscal(job.familia_id); }
          catch (e) { console.error('enfileirar push fiscal falhou:', (e as Error).message); }
        }
        return { tipo: 'ok', itemExternoId: r.itemExternoId };
      }
      if (r.mensagem && ehErroDefinitivoFoto(r.mensagem)) {
        await limparCacheFotosFamilia(admin, job.familia_id);
      }
      return { tipo: 'erro', mensagem: r.mensagem };
    };

    // ADR-0167: família com tamanho vai direto pra saga — sem cache, sem tentar Legacy. O Spike
    // 051 já provou que a Legacy nunca funciona nessas categorias; sondar aqui só gastaria 1 POST
    // fadado a falhar e correria o risco de `criarAnuncio` tentar o retry reativo de 1 SKU
    // (ADR-0087) sem saber resolver o guia de tamanhos.
    if (temTamanho) {
      if (!podeUP) {
        throw new Error(
          `Família ${job.familia_id}: variação com tamanho mas categoria/conexão indisponível `
          + 'para publicar via User Products (ADR-0167).',
        );
      }
      return await rotaSagaUP();
    }

    // Cache hit `user_products`: pula a tentativa `variations` de vez (zero POST desperdiçado, §3).
    const formatoConhecido = podeUP
      ? await lerFormatoPublicacao(formatoRepo, conexao!.id, categoria!)
      : null;
    if (formatoConhecido === 'user_products') {
      return await rotaSagaUP();
    }

    // ADR-0160 — ramo LEGACY: um item, N variações, preço único exigido pelo ML. Divergência aqui
    // tem que virar split por faixa (publicar-split-ml), nunca colapso silencioso.
    //
    // Limitação conhecida e deliberada: numa categoria cujo formato ainda não está no cache, o
    // formato só se revela quando este POST falha com a assinatura UP — ou seja, uma família
    // divergente em categoria nunca publicada é barrada aqui e não chega a descobrir que seria UP.
    // Sondar exigiria criar um anúncio real (o ML não tem sandbox). A mensagem do guard ensina a
    // saída: publicar uniforme uma vez semeia o cache, e a partir daí a categoria roteia para UP.
    garantirPrecoUniforme(variacoes, 'CREATE');

    // ADR-0200: o CREATE Legacy (inclusive o item plano de 1 SKU) publicaria quantidade de SKU de kit com
    // variação fora da exclusão e da política. Só a saga UP é protegida: aqui recusa antes do POST.
    const participantes = await skusParticipantes(
      admin, familia.org_id as string, anuncio.variacoes.map((v) => v.sku), kitLigado(familia),
    );
    if (participantes.size > 0) {
      const err = new Error(
        `${[...participantes].join(', ')} participa(m) de kit com variação, que só é publicado como user products: `
        + 'o anúncio Legacy não foi criado. Nada foi enviado ao Mercado Livre.',
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    let res = await conn.criarAnuncio(ctx, anuncio);
    // Rodada 4b (17/12): POST sem resposta definitiva (timeout/rede/5xx/408) pode ter criado o anúncio. Nunca reenvia
    // (nem o reenvio da galeria abaixo, nem retry da QStash): 'erro' com a mensagem do erro-ml.ts, conferência manual.
    const postAmbiguo = (r: typeof res) => !r.ok && (r.erro!.raw as { postAmbiguo?: boolean } | undefined)?.postAmbiguo === true;
    // ADR-0204 item 4: foto recusada com a galeria no payload → zera a coluna e reenvia já, só com a capa (4xx = nada
    // criado). FORMATO_INCOMPATIVEL fica fora: vai para a saga UP como sempre. Falha do 2º POST segue o caminho abaixo.
    if (!res.ok && !postAmbiguo(res) && res.erro!.codigo !== 'FORMATO_INCOMPATIVEL' && await rebaixarGaleria({
      status: res.erro!.status,
      mlCauses: (res.erro!.raw as { mlCauses?: unknown } | undefined)?.mlCauses,
      retentavel: res.erro!.codigo === 'FOTO',
    })) {
      delete anuncio.galeriaFotoIds;
      galeriaUsada = false;
      res = await conn.criarAnuncio(ctx, anuncio);
    }
    if (postAmbiguo(res)) return await erroPostAmbiguo();
    if (!res.ok) {
      const e = res.erro!;
      // ADR-0088: o ML rejeitou o payload `variations` numa categoria UP multi-cor. Decisão:
      // CONFIRMAR o cache SEMPRE que FORMATO_INCOMPATIVEL vier. O conector só emite esse código em
      // dois pontos — categoria já no Set estático do ADR-0084, ou assinatura reativa 369+374 —, e
      // ambos são sinais legítimos de UP. Confirmar sempre é mais simples e nunca gera dado errado:
      // o pior caso (categoria do Set) é semear um cache já correto e poupar 1 POST futuro.
      if (e.codigo === 'FORMATO_INCOMPATIVEL' && podeUP) {
        await confirmarFormatoPublicacao(formatoRepo, conexao!.id, categoria!, 'user_products');
        return await rotaSagaUP();
      }
      // item.pictures.unavailable: a foto recém-subida ainda propaga no ML (~2,5 min, medido no
      // lote #31). Enquanto durar o retry, NÃO re-subimos nem limpamos o picture_id — reusamos o
      // mesmo id via QStash. Só ao ESGOTAR os retries (ramo abaixo) é que vira 'erro' visível e o
      // cache é limpo: nesse ponto o id não propagou a tempo (ou está morto) e o próximo Reenviar
      // precisa re-subir do zero.
      if (decidirErroCriarAnuncio(e, tentativas) === 'retentar') {
        return { tipo: 'retry', mensagem: e.mensagemOperador };
      }
      const msg = e.codigo === 'FOTO' ? mensagemErroFotoRecuperavel(e.mensagemOperador) : e.mensagemOperador;
      await admin.from('familias').update({ status: 'erro', erro_mensagem: msg }).eq('id', job.familia_id);
      // codigo 'FOTO' cobre estruturalmente qualquer erro de foto (ex.: item.pictures.unavailable
      // esgotado); o regex é o fallback pro caso raro em que a classificação vier DESCONHECIDO mas
      // a mensagem crua do ML ainda denuncia foto morta (ver ehErroDefinitivoFoto).
      if (e.codigo === 'FOTO' || ehErroDefinitivoFoto(msg)) {
        await limparCacheFotosFamilia(admin, job.familia_id);
      }
      await finalizarLote(job.lote_id);
      return { tipo: 'erro', mensagem: msg };
    }
    const ref = res.valor!;
    itemCriado = ref.itemExternoId;

    // ADR-0195: multi-cor aceito com `variations` prova Legacy, e é esse registro que libera a divisão
    // por soma em `publicar-familias`. 1 cor não prova nada: item plano também passa. Best-effort.
    if (anuncio.variacoes.length > 1 && conexao && categoria) {
      try {
        await confirmarFormatoPublicacao(formatoRepo, conexao.id, categoria, 'legacy');
      } catch (e) {
        console.error('gravar formato legacy falhou:', (e as Error).message);
      }
    }

    // Rodada 5: sem o ml_item_id gravado, um retry criaria outro anúncio. Repete só a gravação; não gravou → 200 já
    // (família fica `publicando`; a varredura do ADR-0226 a destrava) e nada mais roda.
    const gravouItem = await gravarAposEscrita(() => admin.from('familias').update({
      ml_item_id: ref.itemExternoId,
      ml_permalink: ref.permalink,
      status: 'publicado',
      publicado_em: new Date().toISOString(),
    }).eq('id', job.familia_id), `ml_item_id ${ref.itemExternoId} (${job.familia_id})`, undefined, podeGravar);
    if (!gravouItem) {
      console.error(`CRÍTICO: item ${ref.itemExternoId} criado no ML mas falhou ao persistir`);
      return { tipo: 'ok', itemExternoId: ref.itemExternoId };
    }

    if (familia.descricao_ml) {
      try {
        await conn.garantirDescricao(ctx, ref.itemExternoId, familia.descricao_ml);
      } catch (e) {
        console.error(`descrição falhou para ${ref.itemExternoId}:`, e);
      }
    }

    const precoEnviadoPorSku = new Map(anuncio.variacoes.map((v) => [v.sku, v.preco]));
    for (const [codigo, variationId] of Object.entries(ref.variacoesExternas)) {
      const precoSku = precoEnviadoPorSku.get(codigo);
      const patch: { ml_variation_id: string; preco_publicado_ml?: number } = { ml_variation_id: variationId };
      if (precoSku != null) patch.preco_publicado_ml = Number(precoSku);
      await admin.from('variacoes').update(patch)
        .eq('familia_id', job.familia_id).eq('codigo', codigo);
    }

    // ADR-0135: push fiscal pós-publicação. Falha de enqueue NÃO desfaz a publicação (spec §3).
    if (fiscalAtivo) {
      try { await enfileirarSincronizacaoFiscal(job.familia_id); }
      catch (e) { console.error('enfileirar push fiscal falhou:', (e as Error).message); }
    }

    try {
      const faixasAtacado = Array.isArray(familia.atacado) ? (familia.atacado as FaixaAtacado[]) : [];
      if (faixasAtacado.length > 0) {
        const baseRaw = anuncio.variacoes.find((v) => v.preco != null)?.preco;
        const base = baseRaw != null ? Number(baseRaw) : null;
        if (base != null) {
          try {
            await conn.aplicarAtacado(ctx, ref.itemExternoId, base, faixasAtacado);
            await admin.from('familias').update({ atacado_status: 'aplicado', atacado_erro: null }).eq('id', job.familia_id);
          } catch (e) {
            const m = e instanceof Error ? e.message : String(e);
            console.error(`atacado falhou para ${ref.itemExternoId}:`, m);
            await admin.from('familias').update({ atacado_status: 'erro', atacado_erro: m }).eq('id', job.familia_id);
          }
        }
      }
    } catch (e) {
      console.error('atacado (bloco criacao) falhou inesperadamente:', e instanceof Error ? e.message : String(e));
    }

    try {
      await enfileirarVinculacaoCatalogo(job.familia_id);
    } catch (e) {
      console.error(`enfileirar catálogo falhou para ${ref.itemExternoId}:`, e);
    }

    const { data: varsEspelho } = await admin.from('variacoes')
      .select('codigo, ml_variation_id, catalog_product_id, catalog_listing_id, catalog_status')
      .eq('familia_id', job.familia_id);
    await espelharAnuncioExterno(admin, {
      user_id: familia.user_id,
      org_id: familia.org_id,
      codigo_pai: familia.codigo_pai,
      ml_item_id: ref.itemExternoId,
      ml_permalink: ref.permalink ?? null,
      publicado_em: new Date().toISOString(),
    }, varsEspelho ?? []);

    // ADR-0195: CREATE acima do teto sem formato `legacy` confirmado não divide e sai cortado.
    const { capados } = itemConfirmarCriado(ref, anuncio.variacoes);
    if (capados > 0) {
      await (deps.notificar ?? notificarCategoria)(admin, familia.org_id, 'estoque', montarMensagemTetoAnuncio({
        codigoPai: familia.codigo_pai, itemExternoId: ref.itemExternoId, capados,
      }), { chave: `teto:${ref.itemExternoId}` })
        .catch((e) => console.error(`aviso de teto falhou para ${ref.itemExternoId}:`, (e as Error).message));
    }

    // ADR-0151 D-2 — sequenciamento: os kits marcados na Revisão só publicam DEPOIS que o
    // CREATE da base confirmou. Se a base falha, nenhum kit vai ao ar; o operador corrige e
    // reenvia o lote da base, e este bloco dispara no sucesso.
    //
    // Best-effort de propósito: esta chamada roda dentro do `try` do worker, e uma exceção
    // aqui marcaria como `erro` uma família JÁ publicada com sucesso no ML — o mesmo motivo
    // pelo qual `talvezFinalizarLote` não lança (ADR-0094, correção 3).
    try {
      // CLAIM ATÔMICO ANTES DE ENFILEIRAR — o mesmo de `publicar-familias/index.ts:48-56`.
      // Dois motivos, os dois obrigatórios:
      //  (a) `decidirStatusLote` (_shared/lote/finalizar.ts:22) devolve 'revisao' quando há
      //      família em 'pronto'. Sem o claim, o `talvezFinalizarLote` do PRIMEIRO kit publicado
      //      veria o segundo ainda em 'pronto' e abriria o lote técnico como card de Revisão,
      //      com botão Publicar — exatamente o que a Decisão 2 proíbe.
      //  (b) reentrega do QStash: sem o claim, o mesmo kit é reenfileirado sem proteção. Hoje
      //      isso é inofensivo só porque `publish-familia-ml:75` pula família com `ml_item_id`
      //      já setado — não dependa desse acaso.
      // O `.select()` no fim é o que torna o claim atômico: só volta o que ESTA execução mudou.
      const { data: reclamados } = await admin.from('familias')
        .update({ status: 'publicando', erro_mensagem: null })
        .eq('org_id', familia.org_id)
        .eq('kit_base_codigo_pai', familia.codigo_pai)
        .not('kit_multiplicador', 'is', null)
        .in('status', ['pronto', 'erro'])
        .is('ml_item_id', null)
        .select('id, lote_id');

      if ((reclamados ?? []).length > 0) {
        await enfileirarPublicacoes(
          (reclamados ?? []).map((k) => ({
            job: { familia_id: k.id as string, lote_id: k.lote_id as string },
            alvo: 'publish' as const,
          })),
          familia.user_id as string,
        );
      }
    } catch (e) {
      console.error('kit_encadear_apos_base_falhou', familia.codigo_pai, String(e));
    }

    await finalizarLote(job.lote_id);
    return { tipo: 'ok', itemExternoId: ref.itemExternoId };
  } catch (err) {
    // Rodada 4b (17/12): POST do item plano da saga UP sem resposta definitiva — o item pode ter nascido. Nunca retry
    // automático: a busca por SKU da saga não prova que ele não existe (o índice de busca do ML atrasa).
    if ((err as { postAmbiguo?: boolean } | null)?.postAmbiguo === true) return await erroPostAmbiguo();
    // Rodada 5: item já criado nesta mensagem (ml_item_id gravado): falha num passo seguinte só loga, nunca retry.
    if (itemCriado) {
      console.error(`passo pós-CREATE falhou para ${itemCriado}:`, err instanceof Error ? err.message : String(err));
      return { tipo: 'ok', itemExternoId: itemCriado };
    }
    const msg = err instanceof Error ? err.message : String(err);
    const retentavelFoto = (err as { retentavel?: boolean }).retentavel === true;
    // ADR-0204 item 4 (rota UP: `criarPlano` lança cru com `mlCauses`): foto recusada com a galeria → coluna zerada; o
    // QStash reentrega e o retry relê a coluna vazia. Na última tentativa vira erro. Nunca limpa o cache da capa.
    if (await rebaixarGaleria({
      status: (err as { status?: number }).status, mlCauses: (err as { mlCauses?: unknown }).mlCauses, retentavel: retentavelFoto,
    })) {
      if (tentativas < MAX_RETRIES_TRANSIENTES) return { tipo: 'retry', mensagem: msg };
      await admin.from('familias').update({ status: 'erro', erro_mensagem: msg }).eq('id', job.familia_id);
      await finalizarLote(job.lote_id);
      return { tipo: 'erro', mensagem: msg };
    }
    // Transitório enquanto houver tentativa do QStash: relança (mantém 'publicando'); ao esgotar
    // vira definitivo. Mesma decisão dos workers irmãos.
    if (decidirRetryTransitorio(err, tentativas) === 'retentar') {
      return { tipo: 'retry', mensagem: msg };
    }
    await admin.from('familias').update({
      status: 'erro',
      erro_mensagem: retentavelFoto ? mensagemErroFotoRecuperavel(msg) : msg,
    }).eq('id', job.familia_id);
    // Mesma lógica do ramo criarAnuncio acima: `retentavelFoto` é o sinal estrutural (a exceção
    // já chega marcada como erro de foto retentável), o regex é o fallback por texto.
    if (retentavelFoto || ehErroDefinitivoFoto(msg)) {
      await limparCacheFotosFamilia(admin, job.familia_id);
    }
    await finalizarLote(job.lote_id);
    return { tipo: 'erro', mensagem: msg };
  }
}
