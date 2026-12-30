// Worker QStash do SPLIT (ADR-0048): publica um produto que excede 100 cores em N anúncios ML
// ("partições"). Isolado de publish-familia-ml/update-familia-ml — o caminho dos produtos normais
// (≤100 cores) NÃO passa por aqui (o roteamento só manda >100 cores pra este worker).
//
// Cada partição é uma linha de anuncios_externos (fonte de verdade): item_externo_id + titulo +
// mapa variacoes_externas. A ancoragem (sku → partição) vem desse mapa e nunca migra uma cor de
// anúncio entre updates. O cap de 99.999 de estoque é aplicado pelo conector ML (criar/atualizar).
import { corsHeaders, handleOptions } from '../_shared/cors.ts';
// Incidente 17/12/2026: cada chamada ao Supabase tem 15 s (o abort vira `{ error }`), como no update-familia-ml.
import { adminClientComPrazo } from '../_shared/supabase-prazo.ts';
import {
  correrNoPrazo, gravarAposEscrita, PRAZO_ANTES_DO_PUT_MS, PRAZO_EFEITOS_MS, PRAZO_GRAVACAO_MS,
} from '../_shared/publicacao/prazo.ts';
import {
  verificarAssinatura, enfileirarVinculacaoCatalogo, enfileirarSincronizacaoFiscal, enfileirarPublicacoes,
  enfileirarJobPublicacaoML,
} from '../_shared/queue.ts';
import {
  acordarEscritaAdiada, controleTrava, devolverEscritaAdiada, encerrarEscritaAdiada, reservarEscrita,
} from '../_shared/ml/trava-item.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { resolverConexao } from '../_shared/canais/conexao.ts';
import { lerReservasFull, vendavel } from '../_shared/estoque/reserva-full.ts';
import { ordenarVariacoesPrincipal } from '../_shared/ml/publicar.ts';
import { atributosFaltantes, categoriaParaTipo } from '../_shared/categoria/atributos.ts';
import type { TipoAviamento } from '../_shared/categoria/detectar.ts';
import { getConnector } from '../_shared/canais/registry.ts';
import type { AnuncioCanonico, ContextoCanal } from '../_shared/canais/contrato.ts';
import { espelharAnuncioExterno } from '../_shared/anuncios/espelhar.ts';
import { montarAncoragem } from '../_shared/split/ancoragem.ts';
import { particionarPorPreco, MAX_VARIACOES_ML } from '../_shared/split/particionar.ts';
import { lerFormatoPublicacao, confirmarFormatoPublicacao, formatoRepoSupabase } from '../_shared/ml/formato-publicacao.ts';
import { gerarTituloParticao } from '../_shared/split/titulo-particao.ts';
import { decidirRetryTransitorio, mensagemErroFotoRecuperavel } from '../_shared/publicacao/retry.ts';
import { exigirSemReajusteAtivo } from '../_shared/publicacao/guard-reajuste.ts';
import { exigirFiscalCompletoSePreciso } from '../_shared/fiscal/gate.ts';
import { resolverModeloTexto } from '../_shared/ai/modelos.ts';
import { precoAConfirmar } from '../_shared/preco/preco-confirmado.ts';
import { precosDivergentes, precoCentavos } from '../_shared/preco/grupos.ts';
import { resolverConfigGrupo, agregarAtacadoStatus } from '../_shared/preco/config-grupo.ts';
import { talvezFinalizarLote } from '../_shared/lote/finalizar.ts';
import { mensagemDissolvidoSemRevinculo } from '../_shared/canais/dissolvido-sem-revinculo.ts';
import { ehFluxoAddVariacao } from '../_shared/update/fluxo-add-variacao.ts';
import { marcaParaUpdate } from '../_shared/categoria/marca-org.ts';
import { agendarConfirmacao, itemConfirmarCriado, itemConfirmarLegacy, registrarConfirmacao } from '../_shared/confirmacao/registrar.ts';
import { EMBED_MODULOS, kitLigado, skusParticipantes } from '../_shared/kit-variacao/politica.ts';

// `versoes_kit` só atravessa: o reenfileiramento no `publish` (ADR-0160) repassa o body inteiro.
// `adiada_id`/`acordar`: ADR-0201 (escrita adiada pela trava de escrita por MLB).
interface Job {
  familia_id: string; lote_id: string; listing_type_id?: string; somenteEstoque?: boolean;
  versoes_kit?: Record<string, number>;
  adiada_id?: string; acordar?: boolean;
}

const BUCKET = 'imagens';
const TTL_SIGNED = 60 * 60 * 2; // 2h — ML baixa a foto de forma assíncrona.

type Conn = ReturnType<typeof getConnector>;

// Cria o anúncio da partição. Em falha, lança Error com status + retentavel → o catch externo
// retenta via QStash (foto ainda propagando: item.pictures.unavailable, reusando o picture_id;
// o retryDelay cobre a propagação de minutos, ADR-0033) ou marca erro definitivo.
async function criarAnuncioParticao(conn: Conn, ctx: ContextoCanal, anuncio: AnuncioCanonico, p: number) {
  const res = await conn.criarAnuncio(ctx, anuncio);
  if (!res.ok) {
    const e = res.erro!;
    const err = new Error(e.mensagemOperador) as Error & {
      status?: number; retentavel?: boolean; codigo?: string; postAmbiguo?: boolean;
    };
    err.status = e.status;
    err.retentavel = e.retentavel;
    err.codigo = e.codigo;
    // ADR-0160: categoria User Products. O conector não manda status; sem ele o catch retentaria 10x.
    if (e.codigo === 'FORMATO_INCOMPATIVEL') err.status = 400;
    // Rodada 4 (17/12): só um 4xx respondido (fora 408; 429 incluso) prova que nada foi criado. Timeout, rede, 5xx e 408
    // podem ter criado o anúncio: repetir o POST duplicaria. O chamador marca escrita e o catch grava `erro` "confira".
    // Revisão Fable (17/12): só o conector sabe se o POST saiu (raw.postAmbiguo); erro antes do POST não é ambíguo.
    if ((e.raw as { postAmbiguo?: boolean } | undefined)?.postAmbiguo === true) {
      // Rodada 4b: o texto cru (abort, corpo do 5xx) fica no log do criarItemML; o operador vê só a orientação.
      err.message = `O Mercado Livre não confirmou a criação da partição ${p}: o anúncio pode ter sido criado. `
        + 'Confira o anúncio antes de clicar em Reenviar.';
      err.status = 400;
      err.retentavel = false;
      err.postAmbiguo = true;
    }
    throw err;
  }
  return res.valor!;
}

Deno.serve(async (req) => {
  // Rodada 3 (17/12): orçamento da edge (150 s) desde o começo do request. Depois de 75 s nenhuma partição é enviada;
  // depois de 130 s nenhuma gravação começa (o worker responde já). Ver `_shared/publicacao/prazo.ts`.
  const inicio = Date.now();
  const prazoEstourado = () => Date.now() - inicio > PRAZO_ANTES_DO_PUT_MS;
  const podeGravar = () => Date.now() - inicio < PRAZO_GRAVACAO_MS;
  // Rodada 4 (17/12): o que sobra até 140 s para os passos e efeitos depois da escrita.
  const restante = () => PRAZO_EFEITOS_MS - (Date.now() - inicio);
  const tentativas = Number(req.headers.get('Upstash-Retried') ?? '0');
  if (req.method === 'OPTIONS') return handleOptions();
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  const body = await req.text();
  if (!(await verificarAssinatura(req, body))) {
    return new Response('Invalid signature', { status: 401, headers: corsHeaders });
  }

  let job: Job;
  try { job = JSON.parse(body); }
  catch { return new Response('Body inválido', { status: 400, headers: corsHeaders }); }

  const admin = adminClientComPrazo();
  const json200 = (obj: unknown) => new Response(JSON.stringify(obj), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  // ADR-0201: mensagem de acordar (fora da fila serial). Nunca escreve no ML.
  if (job.acordar && typeof job.adiada_id === 'string') {
    try {
      await acordarEscritaAdiada(admin, job.adiada_id, {
        agora: new Date(), base: Deno.env.get('SUPABASE_URL')!,
        publicar: () => Promise.resolve([]), garantirFila: () => Promise.resolve(), enfileirar: enfileirarJobPublicacaoML,
      });
      return json200({ acordar: true });
    } catch (e) {
      return new Response((e as Error).message, { status: 500, headers: corsHeaders });
    }
  }
  // ADR-0200: o módulo da org vem embutido (sem consulta nova).
  // Erro de leitura (ex.: statement timeout) nunca é "não encontrada": nada foi escrito, 500 e a QStash retenta.
  const { data: familia, error: familiaErr } = await admin.from('familias').select(`*, ${EMBED_MODULOS}`)
    .eq('id', job.familia_id).maybeSingle();
  if (familiaErr) return new Response(`ler família ${job.familia_id}: ${familiaErr.message}`, { status: 500, headers: corsHeaders });
  if (!familia) return new Response('familia não encontrada', { status: 404, headers: corsHeaders });

  // Idempotência: só processa o claim ativo ('publicando'). Re-entrega do QStash após o lote já
  // ter sido finalizado é ignorada sem reprocessar (mesma regra do update-familia-ml).
  if (familia.status !== 'publicando') {
    return new Response(JSON.stringify({ skip: true, status: familia.status }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const conn = getConnector('mercado_livre');
  const conexao = await resolverConexao(admin, familia.org_id, 'mercado_livre');
  const modeloTexto = await resolverModeloTexto(admin, familia.org_id as string);
  // Rodada 3 (17/12): um token por mensagem. A 1ª leitura sai antes do 1º envio (GET/upload/POST pedem o token antes);
  // as partições seguintes reusam — nenhuma leitura de banco sem limite (token.ts usa o cliente comum) entre os PUTs.
  // Falha na leitura chega ao catch antes de qualquer escrita: `decidirRetryTransitorio` separa token morto
  // (invalid_grant 400/401 → `erro` já na 1ª) de banco/rede fora (retry).
  let tokenLido: Promise<string> | null = null;
  const ctx: ContextoCanal = {
    getToken: () => conexao
      ? (tokenLido ??= getValidAccessTokenConexao(conexao).catch((e) => { tokenLido = null; throw e; }))
      : Promise.reject(new Error('Organização sem conexão com o Mercado Livre')),
  };

  // Caches de foto efêmeros subidos NESTE attempt: se a publicação falhar (foto morta/retries
  // esgotados), são limpos no catch p/ o retry manual re-subir do zero. Declarados fora do try
  // p/ visibilidade no catch (mesmo padrão de update-familia-ml).
  let capaSubidaAgora = false;
  let capa2SubidaAgora = false;
  let capa3SubidaAgora = false;
  // C1 (auditoria fiscal 19/10): módulo fiscal ativo (retorno do gate) e se alguma partição já foi
  // criada/atualizada NESTE attempt — o push fiscal precisa sair também em erro parcial.
  let fiscalAtivo = false;
  let particaoNoAr = false;
  // Rodada 3 (17/12): algo pode ter sido escrito no ML nesta mensagem (partição no ar ou PUT ambíguo) — nunca retry.
  let escreveuNoML = false;
  // ADR-0195: uma versão para todas as partições, porque o job confere a família inteira. Capturada
  // antes de qualquer PUT.
  const enviadoEm = new Date().toISOString();
  let conferenciaRegistrada = false;
  // ADR-0201: trava de escrita dos itens já no ar e posse da linha adiada assumida (quando houver).
  let trava: ReturnType<typeof controleTrava> | null = null;
  let posseAdiada: string | null = null;
  // ADR-0160 (emenda 2026-11-09): família sem nada no ar em categoria User Products volta para o
  // `publish` (saga UP). Preenchidos no try, lidos também no catch (reativo).
  let nadaNoAr = false;
  let qtdCores = 0;
  // Rodada 4 (17/12): efeitos secundários pendentes das partições já escritas (definido no try; o catch também roda).
  let rodarEfeitos: () => Promise<void> = () => Promise.resolve();
  // Reenfileira o body parseado inteiro (inclui `versoes_kit` e `listing_type_id`) na mesma fila
  // serial do dono. Sem trava nova: o 2º `publish` é barrado pelos guards dele (ja_publicado,
  // reuso/adoção por SKU na saga). Falha → false; o caller grava erro com instrução.
  const reenfileirarNoPublish = async (): Promise<boolean> => {
    try {
      await enfileirarPublicacoes([{ job, alvo: 'publish' }], familia.user_id as string);
      return true;
    } catch (e) {
      console.error(`reenfileirar no publish falhou para familia ${job.familia_id}:`, e);
      return false;
    }
  };
  const msgPubliqueDeNovo = `Categoria ${familia.categoria_ml_id} identificada como User Products. Selecione a família e publique de novo.`;
  const reroteado = () => new Response(JSON.stringify({ ok: true, reroteado: 'publish' }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

  try {
    // Spec reajuste C2: reajuste de preço em massa ativo → 400 definitivo (erro de consulta retenta).
    // Dentro do try (não logo após o check de 'publicando') para cair no catch de retry/erro.
    await exigirSemReajusteAtivo(admin, familia.org_id as string, familia.codigo_pai as string);

    const { data: variacoesLidas, error: erroVariacoes } = await admin.from('variacoes')
      .select('*').eq('familia_id', job.familia_id).eq('excluida_da_publicacao', false);
    // Falha de leitura nunca vira "Sem cores" (400 definitivo): lança sem status, o catch retenta; nada foi enviado.
    if (erroVariacoes) throw new Error(`ler variações da família ${job.familia_id}: ${erroVariacoes.message}`);
    // ADR-0236: a peça reservada para o Full não é anunciada. Uma vez só, antes de qualquer uso do estoque.
    const reservas = await lerReservasFull(admin, familia.org_id as string);
    const variacoes = variacoesLidas?.map((v) => ({ ...v, estoque: vendavel(reservas, v.codigo as string, v.estoque as number) }));
    // Partições já no ar (fonte da ancoragem) — lidas aqui, antes das fotos, para o gate fiscal.
    const { data: linhas, error: erroLinhas } = await admin.from('anuncios_externos')
      .select('particao, item_externo_id, permalink, titulo, variacoes_externas, atacado_status')
      .eq('org_id', familia.org_id).eq('canal', 'mercado_livre').eq('codigo_pai', familia.codigo_pai);
    // Falha de leitura não pode virar "nenhuma partição no ar": reroteia família já publicada ou
    // recria partição. 500 → o QStash retenta, sem enqueue nem escrita no ML.
    if (erroLinhas) {
      const err = new Error(`Leitura de anuncios_externos falhou: ${erroLinhas.message}`) as Error & { status?: number };
      err.status = 500;
      throw err;
    }
    const ancoragem = montarAncoragem(linhas ?? []);

    // "Nada no ar": sem ml_item_id e nenhuma linha com item_externo_id. A raiz da saga UP
    // (item_externo_id nulo) não conta — redelivery depois da saga começar cai nos guards dela.
    nadaNoAr = !familia.ml_item_id && !(linhas ?? []).some((l) => l.item_externo_id);
    qtdCores = (variacoes ?? []).length;
    // Pré-check (antes de qualquer efeito colateral: foto, título, POST): categoria já conhecida
    // como User Products → a família é da saga. >100 cores segue no split (ADR-0048). Cobre o
    // redelivery do QStash depois de um reenfileiramento (o 200 pode se perder).
    if (nadaNoAr && conexao && familia.categoria_ml_id && qtdCores > 0 && qtdCores <= MAX_VARIACOES_ML
      && await lerFormatoPublicacao(formatoRepoSupabase(admin), conexao.id, familia.categoria_ml_id) === 'user_products') {
      if (await reenfileirarNoPublish()) return reroteado();
      const err = new Error(msgPubliqueDeNovo) as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    // ADR-0135 D-7 + ADR-0187: mesmo gate fiscal do publish/update, antes de QUALQUER escrita no
    // ML (esta rota não tinha gate). 400 = definitivo; erro de leitura (sem status) = retenta.
    // Só pula em `somenteEstoque` SEM criação (spec §5.1): toda cor já ancorada numa partição.
    // Cor nova abre partição (CREATE) mesmo em somenteEstoque, e partição ancorada ainda sem item
    // no ML também cai no CREATE (mesma regra do `itemExternoId` do laço abaixo) — aí o gate roda.
    const particoesNoAr = new Set((linhas ?? []).filter((l) => l.item_externo_id).map((l) => l.particao));
    if (familia.ml_item_id) particoesNoAr.add(0);
    const semCriacao = !!job.somenteEstoque && (variacoes ?? []).every((v) =>
      ancoragem.has(v.codigo) && particoesNoAr.has(ancoragem.get(v.codigo)!));
    if (!semCriacao) fiscalAtivo = await exigirFiscalCompletoSePreciso(admin, familia);

    if (!variacoes || variacoes.length === 0) {
      const err = new Error('Sem cores incluídas para publicar') as Error & { status?: number };
      err.status = 400;
      throw err;
    }
    // ADR-0200: kit com variação só existe em user products. A partição Legacy escreveria quantidade
    // (CREATE e reposição) fora da saga do kit: recusa antes de qualquer chamada ao ML.
    const participantes = await skusParticipantes(
      admin, familia.org_id as string, variacoes.map((v) => v.codigo as string), kitLigado(familia),
    );
    if (participantes.size > 0) {
      const err = new Error(
        `${[...participantes].join(', ')} participa(m) de kit com variação, que só existe em user products: `
        + 'a publicação dividida não escreve quantidade dessas cores. Nada foi enviado ao Mercado Livre.',
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    // Gate de atributos obrigatórios (igual ao publish): vale para todas as partições.
    const tipoAviamento = (familia.tipo_aviamento ?? 'outro') as TipoAviamento;
    const faltam = categoriaParaTipo(tipoAviamento) != null
      ? atributosFaltantes(tipoAviamento, familia.atributos_ml ?? [])
      : (familia.categoria_ml_id ? ((familia.atributos_faltantes as string[] | null) ?? []) : ['CATEGORIA']);
    if (faltam.length) {
      const err = new Error(`Atributos obrigatórios faltando: ${faltam.join(', ')}`) as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    // ADR-0201: trava de escrita de TODAS as partições já no ar, antes de qualquer upload/GET/PUT. Dispensado só
    // somente estoque sem cor nova (não reenvia fotos nem cria variação). Conflito → adia sem escrever (200).
    const itensNoAr = [...new Set([
      ...(linhas ?? []).filter((l) => l.item_externo_id).map((l) => l.item_externo_id as string),
      ...(familia.ml_item_id ? [familia.ml_item_id as string] : []),
    ])];
    if (itensNoAr.length > 0 && !(job.somenteEstoque && variacoes.every((v) => v.ml_variation_id))) {
      let reserva: Awaited<ReturnType<typeof reservarEscrita>>;
      try {
        reserva = await reservarEscrita(admin, {
          orgId: familia.org_id as string, familiaId: job.familia_id, loteId: job.lote_id, endpoint: 'publicar-split-ml',
          itens: itensNoAr, job: job as unknown as Record<string, unknown>, adiadaId: job.adiada_id,
        });
      } catch (e) {
        return new Response((e as Error).message, { status: 500, headers: corsHeaders });
      }
      if (reserva.tipo === 'assumida') return json200({ skip: true, status: 'adiada_assumida' });
      if (reserva.tipo === 'adiada') return json200({ adiado: true });
      posseAdiada = reserva.posseAdiada;
      trava = controleTrava(admin, familia.org_id as string, itensNoAr, reserva.dono);
    }

    const signed = async (path: string): Promise<string> => {
      const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(path, TTL_SIGNED);
      if (error || !data) throw new Error(`Signed URL falhou para ${path}`);
      return data.signedUrl;
    };

    // Capas comuns: reusa o picture_id já subido (idempotente em retries).
    let capaPictureId: string | null = familia.capa_ml_picture_id ?? null;
    if (!capaPictureId && familia.capa_storage_path) {
      capaPictureId = await conn.subirFoto(ctx, await signed(familia.capa_storage_path));
      await admin.from('familias').update({ capa_ml_picture_id: capaPictureId }).eq('id', job.familia_id);
      capaSubidaAgora = true;
    }
    let capa2PictureId: string | null = familia.capa2_ml_picture_id ?? null;
    if (!capa2PictureId && familia.capa2_storage_path) {
      capa2PictureId = await conn.subirFoto(ctx, await signed(familia.capa2_storage_path));
      await admin.from('familias').update({ capa2_ml_picture_id: capa2PictureId }).eq('id', job.familia_id);
      capa2SubidaAgora = true;
    }
    let capa3PictureId: string | null = familia.capa3_ml_picture_id ?? null;
    if (!capa3PictureId && familia.capa3_storage_path) {
      capa3PictureId = await conn.subirFoto(ctx, await signed(familia.capa3_storage_path));
      await admin.from('familias').update({ capa3_ml_picture_id: capa3PictureId }).eq('id', job.familia_id);
      capa3SubidaAgora = true;
    }

    // Foto de cada variação (idempotente via ml_picture_id).
    const variacoesComFoto: Array<typeof variacoes[number] & { ml_picture_id: string | null }> = [];
    for (const v of variacoes) {
      let picId = v.ml_picture_id as string | null;
      if (!picId && v.imagem_path) {
        picId = await conn.subirFoto(ctx, await signed(v.imagem_path));
        await admin.from('variacoes').update({ ml_picture_id: picId }).eq('id', v.id);
      }
      variacoesComFoto.push({ ...v, ml_picture_id: picId });
    }

    // Ancoragem (lida acima) + particionamento por PREÇO (ADR-0078 F2).
    const divergente = precosDivergentes(variacoesComFoto);

    // Faixa VIVA por partição: preco_publicado_ml das ancoradas; faltando, GET ao vivo
    // (lerStatus) — nunca inferência local ambígua (spec ADR-0078, "Particionamento").
    const faixaVivaPorParticao = new Map<number, number>();
    for (const l of linhas ?? []) {
      const skus = new Set(Object.keys((l.variacoes_externas as Record<string, unknown>) ?? {}));
      const viva = variacoesComFoto.find((v) => skus.has(v.codigo) && v.preco_publicado_ml != null);
      const cent = viva ? precoCentavos(viva.preco_publicado_ml) : null;
      if (cent != null) faixaVivaPorParticao.set(l.particao, cent);
    }
    if (job.somenteEstoque) {
      const semFaixa = (linhas ?? []).filter((l) => l.item_externo_id && !faixaVivaPorParticao.has(l.particao));
      if (semFaixa.length > 0) {
        const status = await conn.lerStatus(ctx, semFaixa.map((l) => l.item_externo_id as string));
        for (const l of semFaixa) {
          const preco = status[l.item_externo_id as string]?.preco;
          const cent = precoCentavos(preco ?? null);
          if (cent != null) faixaVivaPorParticao.set(l.particao, cent);
        }
      }
    }

    const particionamento = particionarPorPreco({
      cores: variacoesComFoto.map((v) => ({
        sku: v.codigo, cor: v.cor, precoCentavos: precoCentavos(v.preco_publicacao),
        // ADR-0195: "somente estoque" nunca divide por soma.
        estoque: job.somenteEstoque ? undefined : v.estoque,
      })),
      ancoragem,
      faixaVivaPorParticao,
      somenteEstoque: !!job.somenteEstoque,
    });
    // Invariante #4: cruzar faixa / anúncio ficaria divergente → LOUD, nada é enviado. O
    // operador decide na Revisão (repreçar uniforme, "somente estoque", ou remover+republicar).
    if (particionamento.conflitos.length > 0) {
      const err = new Error(
        `Preços exigem dividir/migrar anúncio publicado — decida na Revisão (nada foi enviado): ` +
        `${particionamento.conflitos.join('; ')} (400)`,
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }
    const mapaParticao = particionamento.mapa;

    const grupos = new Map<number, typeof variacoesComFoto>();
    for (const v of variacoesComFoto) {
      const p = mapaParticao.get(v.codigo) ?? 0;
      (grupos.get(p) ?? grupos.set(p, []).get(p)!).push(v);
    }
    const linhaPorParticao = new Map<number, NonNullable<typeof linhas>[number]>();
    for (const l of linhas ?? []) linhaPorParticao.set(l.particao, l);

    // ADR-0186: org com marca própria manda sempre a marca da org.
    const marca = marcaParaUpdate(familia as { marca?: string | null; fornecedor?: string | null });

    // Status de atacado por partição (agregado vai a familias no fim). Em "somente estoque"
    // o PxQ vivo é preservado (F1) — nada é registrado nem sobrescrito.
    const atacadoPorParticao: Array<{ status: 'aplicado' | 'erro' | null; erro: string | null }> = [];

    const dimensoesDe = (rep: typeof variacoesComFoto[number] | undefined) => rep ? {
      altura_cm: rep.altura_cm != null ? Number(rep.altura_cm) : null,
      largura_cm: rep.largura_cm != null ? Number(rep.largura_cm) : null,
      comprimento_cm: rep.comprimento_cm != null ? Number(rep.comprimento_cm) : null,
      peso_gramas: rep.peso_gramas != null ? Number(rep.peso_gramas) : null,
    } : null;

    // Rodada 3 (17/12): tudo o que espera sem limite (IA do título, leitura do lote) sai antes do laço — depois da 1ª
    // partição escrita só cabem envio e gravação.
    const preservarPublicadas = await ehFluxoAddVariacao(admin, job.lote_id);
    const tituloPorParticao = new Map<number, string>();
    for (const [p, coresP] of grupos) {
      tituloPorParticao.set(p, p === 0
        ? familia.titulo_ml
        : (linhaPorParticao.get(p)?.titulo ?? await gerarTituloParticao({
            nome: familia.nome_pai,
            descricao_detalhado: familia.descricao_pai ?? '',
            unidade: (familia.unidade as string | null) ?? null,
            cores: coresP.map((v) => ({ codigo: v.codigo, cor: v.cor, preco: Number(v.preco_publicacao ?? 0) })),
            tituloBase: familia.titulo_ml ?? familia.nome_pai,
            particao: p,
            modelo: modeloTexto,
            fornecedor: (familia.fornecedor as string | null) ?? null,
          })));
    }
    // Prazo checado antes de CADA envio (CREATE ou PUT). Sem nada escrito, 503 = retry; com partição escrita, o catch
    // grava `erro` "confira" (nunca retry: repetiria o PUT absoluto da partição já enviada).
    const erroPrazo = (p: number) => Object.assign(new Error(`Prazo interno do worker esgotado antes de enviar a partição ${p} `
      + 'ao Mercado Livre; ela não foi enviada.'), { status: 503 });
    // Depois de escrever, cada passo essencial (vínculo, conferência, espelho da ancoragem) só começa antes de 130 s e
    // corre contra o tempo até 140 s; estourou, lança e o catch responde 200 já (a edge morta com a família `publicando`
    // faria a QStash repetir o PUT). Rodada 4: um portão só no começo não segurava passo com várias chamadas.
    const aposEscrita = <T>(passo: () => Promise<T>): Promise<T> => (podeGravar()
      ? correrNoPrazo(passo, restante())
      : Promise.reject(new Error('Prazo de gravação esgotado depois de enviar ao Mercado Livre.')));

    // ADR-0160: sem nada no ar, as faixas com ≥2 cores vão primeiro — só elas revelam
    // FORMATO_INCOMPATIVEL (1 cor vira item plano). Assim a família volta para a saga sem ter
    // criado um item solto. Muda só a ordem; o índice `p` (título, espelho, ml_item_id) é o mesmo.
    // Rodada 4 (17/12): efeitos secundários de cada partição (descrição, atacado, preço confirmado, espelho de refresco)
    // ficam para depois do desfecho gravado: no laço só cabem envio, vínculo, conferência e ancoragem.
    const efeitos: Array<{ rotulo: string; rodar: () => Promise<unknown> }> = [];
    rodarEfeitos = async () => {
      for (const ef of efeitos.splice(0)) {
        try { await ef.rodar(); }
        catch (e) { console.error(`${ef.rotulo} falhou (${job.familia_id}):`, e instanceof Error ? e.message : String(e)); }
      }
    };
    const prioridade = (p: number) => (nadaNoAr && grupos.get(p)!.length < 2 ? 1 : 0);
    for (const p of [...grupos.keys()].sort((a, b) => prioridade(a) - prioridade(b) || a - b)) {
      // Nenhuma partição começa (nem o GET) depois do prazo de envio.
      if (prazoEstourado()) throw erroPrazo(p);
      const coresP = grupos.get(p)!;
      const linhaP = linhaPorParticao.get(p);
      const precoGrupoCent = particionamento.precoPorParticao.get(p) ?? null;
      // Preço único do anúncio desta partição. null (só em UPDATE sem preço novo) = preserva o vivo.
      const precoGrupo = precoGrupoCent != null ? precoGrupoCent / 100 : null;
      // Config financeira POR GRUPO (invariante #2: LOUD se herdaria config ativa em divergência).
      const cfgGrupo = resolverConfigGrupo(familia, coresP, divergente);
      // Partição 0 herda o ml_item_id já publicado da família quando um produto que era de 1
      // anúncio passa a split (anuncios_externos pode não ter a linha ainda) — evita recriar e
      // abandonar o anúncio existente.
      const itemExternoId = linhaP?.item_externo_id ?? (p === 0 ? (familia.ml_item_id as string | null) : null);

      const tituloP = tituloPorParticao.get(p)!;

      let itemIdP = itemExternoId;
      let permalinkP = linhaP?.permalink ?? null;

      // Espelha a partição em anuncios_externos (fonte de verdade da ancoragem). Também chamada antes
      // do erro de "cores novas sem vínculo": a cor já confirmada no ML precisa estar espelhada
      // para o push fiscal do catch não tratá-la como órfã (C1 r1, review Codex).
      const espelharParticao = async () => {
        const { data: varsEspelho } = await admin.from('variacoes')
          .select('codigo, ml_variation_id, catalog_product_id, catalog_listing_id, catalog_status')
          .eq('familia_id', job.familia_id).in('codigo', coresP.map((v) => v.codigo));
        await espelharAnuncioExterno(admin, {
          user_id: familia.user_id,
          org_id: familia.org_id,
          codigo_pai: familia.codigo_pai,
          ml_item_id: itemIdP,
          ml_permalink: permalinkP,
          publicado_em: new Date().toISOString(),
        }, varsEspelho ?? [], { particao: p, titulo: tituloP });
      };

      if (!itemExternoId) {
        if (prazoEstourado()) throw erroPrazo(p);
        // CREATE da partição.
        const ordenadas = ordenarVariacoesPrincipal(coresP, familia.variacao_principal_codigo ?? null);
        const anuncio: AnuncioCanonico = {
          titulo: tituloP,
          descricao: familia.descricao_ml,
          categoriaId: familia.categoria_ml_id,
          atributos: familia.atributos_ml ?? [],
          capaFotoId: capaPictureId,
          capa2FotoId: capa2PictureId,
          capa3FotoId: capa3PictureId,
          listingTypeId: job.listing_type_id,
          dimensoes: dimensoesDe(ordenadas[0]),
          variacoes: ordenadas.map((v) => ({
            sku: v.codigo, cor: v.cor, estoque: v.estoque,
            preco: v.preco_publicacao ?? precoGrupo, gtin: v.gtin, fotoId: v.ml_picture_id,
          })),
        };
        // Rodada 5 (17/12): prazo checado de novo imediatamente antes do POST (o schema da categoria vem antes dele).
        let prazoBarrouPost = false;
        anuncio.antesDoPost = () => !(prazoBarrouPost = prazoEstourado());
        let ref: Awaited<ReturnType<typeof criarAnuncioParticao>>;
        try {
          ref = await criarAnuncioParticao(conn, ctx, anuncio, p);
        } catch (e) {
          // Barrado pelo prazo: o POST não saiu (nunca é ambíguo).
          if (prazoBarrouPost) throw erroPrazo(p);
          // POST sem resposta definitiva: pode ter criado o anúncio (nunca retry).
          if ((e as { postAmbiguo?: boolean }).postAmbiguo) escreveuNoML = true;
          throw e;
        }
        escreveuNoML = true;
        itemIdP = ref.itemExternoId;
        permalinkP = ref.permalink ?? null;

        // Crava o item da partição + seus SKUs em anuncios_externos ANTES de casar no banco
        // local: se algo falhar no meio, o retry do QStash vê o item (e a ancoragem dos SKUs) e
        // entra no ramo UPDATE — não recria o anúncio (sem duplicar) nem move a cor de partição.
        const varsRef = Object.entries(ref.variacoesExternas).map(([codigo, vid]) => ({
          codigo, ml_variation_id: vid,
          catalog_product_id: null, catalog_listing_id: null, catalog_status: null,
        }));
        await aposEscrita(() => espelharAnuncioExterno(admin, {
          user_id: familia.user_id, org_id: familia.org_id, codigo_pai: familia.codigo_pai,
          ml_item_id: itemIdP, ml_permalink: permalinkP, publicado_em: new Date().toISOString(),
        }, varsRef, { particao: p, titulo: tituloP }));

        // ADR-0195: o CREATE entra na conferência, que também avisa se a partição saiu cortada.
        await aposEscrita(() => registrarConfirmacao(admin, {
          orgId: familia.org_id as string, loteId: job.lote_id, familiaId: job.familia_id,
          codigoPai: familia.codigo_pai as string, enviadoEm, itens: [itemConfirmarCriado(ref, anuncio.variacoes)],
        }));
        conferenciaRegistrada = true;

        // ADR-0078 F1: no CREATE não há "só estoque" — grava o preço enviado por SKU
        // (preco_publicacao, base do badge "preço alterado"), espelhando o publish normal.
        const precoEnviadoPorSku = new Map(anuncio.variacoes.map((v) => [v.sku, v.preco]));
        await aposEscrita(async () => {
          for (const [codigo, variationId] of Object.entries(ref.variacoesExternas)) {
            const precoSku = precoEnviadoPorSku.get(codigo);
            const patch: { ml_variation_id: string; preco_publicado_ml?: number } = { ml_variation_id: variationId };
            if (precoSku != null) patch.preco_publicado_ml = Number(precoSku);
            await admin.from('variacoes').update(patch)
              .eq('familia_id', job.familia_id).eq('codigo', codigo);
          }
          if (p === 0) {
            await admin.from('familias').update({
              ml_item_id: ref.itemExternoId, ml_permalink: ref.permalink ?? null,
            }).eq('id', job.familia_id);
          }
        });
        particaoNoAr = true;

        const itemCriado = ref.itemExternoId;
        if (familia.descricao_ml) {
          efeitos.push({ rotulo: `descrição ${itemCriado}`, rodar: () => conn.garantirDescricao(ctx, itemCriado, familia.descricao_ml) });
        }
        // Atacado (PxQ) POR PARTIÇÃO (ADR-0078 F2 — o split nunca aplicava). Base = preço do
        // grupo. Best-effort: falha não derruba o anúncio já criado; vira atacado_status='erro'.
        if (cfgGrupo.faixasAtacado.length > 0 && precoGrupo != null) {
          efeitos.push({ rotulo: `atacado (split CREATE) partição ${p}`, rodar: async () => {
            try {
              await conn.aplicarAtacado(ctx, itemCriado, precoGrupo, cfgGrupo.faixasAtacado);
              atacadoPorParticao.push({ status: 'aplicado', erro: null });
              await admin.from('anuncios_externos')
                .update({ atacado_status: 'aplicado', atacado_erro: null })
                .eq('org_id', familia.org_id).eq('canal', 'mercado_livre')
                .eq('codigo_pai', familia.codigo_pai).eq('particao', p);
            } catch (e) {
              const m = e instanceof Error ? e.message : String(e);
              console.error(`atacado (split CREATE) falhou na partição ${p}:`, m);
              atacadoPorParticao.push({ status: 'erro', erro: m });
              await admin.from('anuncios_externos')
                .update({ atacado_status: 'erro', atacado_erro: m })
                .eq('org_id', familia.org_id).eq('canal', 'mercado_livre')
                .eq('codigo_pai', familia.codigo_pai).eq('particao', p);
            }
          } });
        } else {
          atacadoPorParticao.push({ status: null, erro: null });
        }
        efeitos.push({ rotulo: `espelho partição ${p}`, rodar: espelharParticao });
      } else {
        // UPDATE da partição já no ar: repõe estoque das casadas + cria as cores novas.
        const casadas = coresP.filter((v) => v.ml_variation_id);
        const novas = coresP.filter((v) => !v.ml_variation_id);
        const repUpd = coresP.find((v) => v.codigo === familia.variacao_principal_codigo) ?? coresP[0];
        // Gancho imediatamente antes do PUT (depois do GET): prazo primeiro, depois a trava (ADR-0201). Vale também sem
        // trava (somente estoque).
        let prazoBarrou = false;
        const antesDoPut = (): Promise<boolean> => {
          if (prazoEstourado()) { prazoBarrou = true; return Promise.resolve(false); }
          return trava ? trava.antesDoPut() : Promise.resolve(true);
        };
        const res = await conn.atualizarAnuncio(ctx, {
          itemExternoId,
          existentes: casadas.map((v) => ({ sku: v.codigo, estoque: v.estoque, cor: v.cor })),
          novas: novas.map((v) => ({
            sku: v.codigo, cor: v.cor, estoque: v.estoque,
            preco: v.preco_publicacao ?? precoGrupo, gtin: v.gtin, fotoId: v.ml_picture_id,
          })),
          capaFotoId: capaPictureId,
          capa2FotoId: capa2PictureId,
          capa3FotoId: capa3PictureId,
          categoriaId: familia.categoria_ml_id,
          marca,
          dimensoes: dimensoesDe(repUpd),
          precoFamilia: precoGrupo,
          // ADR-0078 F1: mesmo conector do update normal — o flag suprime precoFamilia.
          // Sem isso, família >100 cores publicaria preço mesmo com "somente estoque" marcado.
          somenteEstoque: job.somenteEstoque,
          // Mesmo conector do update normal: adicionar cor por esta tela não toca nas publicadas.
          preservarPublicadas,
          // ADR-0201: cada partição estende a trava antes do seu PUT.
          antesDoPut,
        });
        if (!res.ok) {
          const e = res.erro!;
          // Barrado pelo prazo: nenhum PUT desta partição saiu; a trava (de todas as partições) vence sozinha.
          if (prazoBarrou) throw erroPrazo(p);
          if (e.putSaiu) escreveuNoML = true;
          if (escreveuNoML) await aposEscrita(() => trava?.resolver({ ok: false, status: e.status }) ?? Promise.resolve());
          else await trava?.resolver({ ok: false, status: e.status });
          // ADR-0105 §7: o conector é compartilhado e sinaliza anúncio dissolvido pelo ML, mas só o
          // `update-familia-ml` sabe re-vincular — e para partição única. Aqui o sinal viraria uma
          // mensagem prometendo verificação que não acontece; devolve a causa real, com a ressalva.
          const semRevinculo = mensagemDissolvidoSemRevinculo(e);
          // Revisão Fable (17/12): PUT liberado sem resposta definitiva pode ter sido aplicado; retry o repetiria.
          const ambiguo = e.putSaiu
            ? `O Mercado Livre não confirmou o envio da partição ${p}: o anúncio pode ter recebido parte ou toda a `
              + `alteração. Confira o anúncio antes de clicar em Reenviar. (${e.mensagemOperador})`
            : null;
          const err = new Error(semRevinculo ?? ambiguo ?? e.mensagemOperador) as Error & { status?: number; retentavel?: boolean };
          // 400 definitivo: retentar não ressuscita anúncio dissolvido (ocuparia a fila serial à toa) nem pode repetir um PUT.
          err.status = semRevinculo || ambiguo ? 400 : e.status;
          err.retentavel = semRevinculo || ambiguo ? false : e.retentavel;
          throw err;
        }
        particaoNoAr = true;
        escreveuNoML = true;
        // Por partição, logo depois do PUT: falha numa partição seguinte não perde a conferência desta.
        const itemConferir = itemConfirmarLegacy(itemExternoId, res.valor!, coresP);
        if (itemConferir) {
          await aposEscrita(() => registrarConfirmacao(admin, {
            orgId: familia.org_id as string, loteId: job.lote_id, familiaId: job.familia_id,
            codigoPai: familia.codigo_pai as string, enviadoEm, itens: [itemConferir],
          }));
          conferenciaRegistrada = true;
        }
        // Incidente 16/12: o vínculo da cor nova é checado (repete só a gravação). Sem ele, o próximo UPDATE a recriaria.
        const persistidas = new Set<string>();
        await aposEscrita(async () => {
          for (const [codigo, variationId] of Object.entries(res.valor!.variacoesExternas)) {
            if (novas.some((v) => v.codigo === codigo)) {
              const gravou = await gravarAposEscrita(() => admin.from('variacoes').update({ ml_variation_id: variationId })
                .eq('familia_id', job.familia_id).eq('codigo', codigo), `ml_variation_id ${codigo}`, undefined, podeGravar);
              if (gravou) persistidas.add(codigo);
            }
          }
        });
        const novasSemVinculo = novas.filter((v) => !persistidas.has(v.codigo));
        if (novasSemVinculo.length > 0) {
          await aposEscrita(espelharParticao);
          const err = new Error(`ML não vinculou as cores novas ${novasSemVinculo.map((v) => v.codigo).join(', ')} na partição ${p} — confira no ML antes de republicar para não duplicar (400)`) as Error & { status?: number };
          err.status = 400;
          throw err;
        }
        // ADR-0078 F1: grava o preço confirmado por SKU desta partição (base do badge "preço
        // alterado"). Sem isso, família que migra ≤100→>100 fica com badge permanente. Em "só
        // estoque" confirma o preço vivo desta partição; chaveia pelos SKUs confirmados no ML.
        const confirmado = precoAConfirmar({
          somenteEstoque: !!job.somenteEstoque,
          precoVivo: res.valor!.precoVivo ?? null,
          precoEnviado: precoGrupo,
        });
        if (confirmado != null) {
          const codigosConfirmados = Object.keys(res.valor!.variacoesExternas);
          efeitos.push({ rotulo: `preço confirmado partição ${p}`, rodar: async () => {
            await admin.from('variacoes')
              .update({ preco_publicado_ml: confirmado })
              .eq('familia_id', job.familia_id)
              .in('codigo', codigosConfirmados);
          } });
        }
        // Atacado (PxQ) por partição no UPDATE: com faixas → reaplica na base do grupo; sem
        // faixas mas já 'aplicado' nesta partição → limpa. Em "somente estoque" NÃO mexe (F1).
        // ADR-0129 adendo 18/12: no Adicionar variação também não (base seria o preço local, defasado).
        if (!job.somenteEstoque && !preservarPublicadas) {
          const jaAplicado = linhaP?.atacado_status === 'aplicado';
          const aplicandoFaixas = cfgGrupo.faixasAtacado.length > 0;
          if (aplicandoFaixas || jaAplicado) {
            efeitos.push({ rotulo: `atacado (split UPDATE) partição ${p}`, rodar: async () => {
              if (aplicandoFaixas && precoGrupo == null) {
                const m = 'Atacado sem preço-base: partição sem preço novo nem preço vivo conhecido';
                atacadoPorParticao.push({ status: 'erro', erro: m });
                await admin.from('anuncios_externos')
                  .update({ atacado_status: 'erro', atacado_erro: m })
                  .eq('org_id', familia.org_id).eq('canal', 'mercado_livre')
                  .eq('codigo_pai', familia.codigo_pai).eq('particao', p);
                return;
              }
              // Limpar (faixas vazias) não precisa de preço-base real: montarFaixasPxQ ignora
              // precoBase quando faixas=[] (o POST vira {prices:[]} de qualquer forma).
              try {
                await conn.aplicarAtacado(ctx, itemExternoId, precoGrupo ?? 0, cfgGrupo.faixasAtacado);
                const st = aplicandoFaixas ? 'aplicado' as const : null;
                atacadoPorParticao.push({ status: st, erro: null });
                await admin.from('anuncios_externos')
                  .update({ atacado_status: st, atacado_erro: null })
                  .eq('org_id', familia.org_id).eq('canal', 'mercado_livre')
                  .eq('codigo_pai', familia.codigo_pai).eq('particao', p);
              } catch (e) {
                const m = e instanceof Error ? e.message : String(e);
                console.error(`atacado (split UPDATE) falhou na partição ${p}:`, m);
                atacadoPorParticao.push({ status: 'erro', erro: m });
                await admin.from('anuncios_externos')
                  .update({ atacado_status: 'erro', atacado_erro: m })
                  .eq('org_id', familia.org_id).eq('canal', 'mercado_livre')
                  .eq('codigo_pai', familia.codigo_pai).eq('particao', p);
              }
            } });
          } else {
            atacadoPorParticao.push({ status: null, erro: null });
          }
        }
        // Cor nova: o espelho é a ancoragem dela (sem ele, a próxima publicação a poria em outra partição) — no laço.
        // Sem cor nova é só refresco: efeito secundário.
        if (novas.length > 0) await aposEscrita(espelharParticao);
        else efeitos.push({ rotulo: `espelho partição ${p}`, rodar: espelharParticao });
      }
    }

    // Incidente 16-17/12: `publicado` checado e repetido (só a gravação) logo depois dos envios, antes de qualquer efeito
    // secundário. Sem gravar, responde 200 já: retry repetiria os PUTs absolutos (a varredura ADR-0226 destrava a
    // família; a trava vence sozinha; a linha adiada assumida o despachante encerra).
    const gravouPublicado = await gravarAposEscrita(() => admin.from('familias').update({
      status: 'publicado', publicado_em: new Date().toISOString(),
    }).eq('id', job.familia_id), `status publicado split (${job.familia_id})`, undefined, podeGravar);
    if (!gravouPublicado) {
      console.error(`família ${job.familia_id} ficou publicando após o split (varredura ADR-0226 destrava)`);
      return json200({ ok: true, particoes: grupos.size, semStatus: true });
    }
    if (!podeGravar()) return json200({ ok: true, particoes: grupos.size });
    // O desfecho está gravado (reentrega cai no skip): o resto é best-effort e corre contra o tempo até 140 s; estourou,
    // loga e responde 200.
    try {
      await correrNoPrazo(async () => {
        if (conferenciaRegistrada) await agendarConfirmacao(job.familia_id, enviadoEm);
        await talvezFinalizarLote(admin, job.lote_id);
        if (job.adiada_id && posseAdiada) await encerrarEscritaAdiada(admin, job.adiada_id, posseAdiada);
        await rodarEfeitos();
        // Todos os PUTs responderam 2xx: solta a trava depois dos efeitos que ainda escrevem no item (PxQ, descrição).
        await trava?.resolver({ ok: true });
        // C1 (auditoria 19/10): D-8 valia só no publish/update normal; o split nunca empurrava o fiscal
        // (SKU nascia sem dados fiscais no ML). Falha de enqueue NUNCA desfaz a publicação (§3 ADR-0135);
        // o worker vincula cada SKU no item da sua partição (listarItensFiscais).
        if (fiscalAtivo) {
          try { await enfileirarSincronizacaoFiscal(job.familia_id, { split: true }); }
          catch (e) { console.error(`enfileirar push fiscal (split) falhou para familia ${job.familia_id}:`, e); }
        }
        // Catálogo (ADR-0021): best-effort, deferido. TODO(ADR-0048): vincular-catalogo lê só
        // familias.ml_item_id (partição 0); o opt-in por-partição (itera por item_externo_id) é
        // follow-up. Por ora cobre a partição 0; não bloqueia o restante.
        try {
          await enfileirarVinculacaoCatalogo(job.familia_id);
        } catch (e) {
          console.error(`enfileirar catálogo (split) falhou para familia ${job.familia_id}:`, e);
        }
        // Agregado do atacado (familias.atacado_status representa o pior caso entre as partições).
        if (!job.somenteEstoque && atacadoPorParticao.length > 0) {
          await admin.from('familias').update(agregarAtacadoStatus(atacadoPorParticao)).eq('id', job.familia_id);
        }
      }, restante());
    } catch (e) {
      console.error(`pós-publicado do split falhou (${job.familia_id}):`, e instanceof Error ? e.message : String(e));
    }
    return new Response(JSON.stringify({ ok: true, particoes: grupos.size }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    let msg = err instanceof Error ? err.message : String(err);
    const retentavelFoto = (err as { retentavel?: boolean }).retentavel === true;
    // ADR-0201: exceção antes de qualquer PUT solta a trava; depois de um PUT, ela vence sozinha. Fica antes de
    // TODA saída do catch — retry, erro e o reroteamento UP (que enfileira um job novo no `publish`).
    // Revisão Fable (17/12): com escrita (inclusive POST de partição), a trava vence sozinha — soltar aqui gastaria até
    // 15 s de RPC antes de gravar o 'erro' e poderia estourar os 150 s.
    if (!escreveuNoML) await trava?.abandonar();
    if ((err as { codigo?: string }).codigo === 'FORMATO_INCOMPATIVEL') {
      // ADR-0160: a categoria é User Products. Nunca retenta. Semeia o cache e, se nada desta
      // família está no ar, devolve ao `publish` (saga UP). Senão vira erro pelo caminho comum
      // abaixo (conferência, push fiscal da partição criada e talvezFinalizarLote).
      const cat = familia.categoria_ml_id;
      let cacheOk = false;
      if (conexao && cat) {
        try {
          await confirmarFormatoPublicacao(formatoRepoSupabase(admin), conexao.id, cat, 'user_products');
          cacheOk = true;
        } catch (e) { console.error(`semear formato UP falhou para ${cat}:`, e); }
      }
      if (!particaoNoAr && nadaNoAr && qtdCores <= MAX_VARIACOES_ML) {
        // Sem o cache o `publish` cairia na trava de preço uniforme; publicar de novo refaz a descoberta.
        if (cacheOk && await reenfileirarNoPublish()) {
          // Job entregue ao `publish`: desfecho da linha adiada (senão o despachante reexecutaria o split).
          if (job.adiada_id && posseAdiada) await encerrarEscritaAdiada(admin, job.adiada_id, posseAdiada);
          return reroteado();
        }
        msg = msgPubliqueDeNovo;
      } else if (qtdCores > MAX_VARIACOES_ML) {
        msg = `Categoria ${cat} é User Products e a família tem mais de 100 cores — o ML não aceita mais de 100 itens por família; divida a família na planilha.`;
      } else {
        msg = `Categoria ${cat} é User Products, mas parte desta família já está no ar como anúncio antigo — não dá para misturar os dois modelos automaticamente (ADR-0160).`;
      }
    } else if (escreveuNoML) {
      // Revisão 17/12: partição já escrita nesta mensagem — retry repetiria o PUT absoluto dela. Erro para o operador.
      if (!/Confira o anúncio antes de clicar em Reenviar/.test(msg)) {
        msg = 'Atualização interrompida depois de enviar ao Mercado Livre: parte das partições já foi atualizada. '
          + `Confira o anúncio antes de clicar em Reenviar. (${msg})`;
      }
    } else if (decidirRetryTransitorio(err, tentativas) === 'retentar') {
      // 5xx/429 ou foto ainda propagando (item.pictures.unavailable): reusa o picture_id e retenta
      // via QStash (o retryDelay cobre a propagação de minutos, ADR-0033).
      if (job.adiada_id && posseAdiada) await devolverEscritaAdiada(admin, job.adiada_id, posseAdiada);
      return new Response(msg, { status: 500, headers: corsHeaders });
    }
    // Esgotou os retries ou erro definitivo: persiste erro e reavalia o lote.
    const erroMensagem = retentavelFoto ? mensagemErroFotoRecuperavel(msg) : msg;
    if (escreveuNoML) {
      // Rodada 3 (17/12): depois de escrever no ML, o `erro` é gravado antes de tudo (repete só a gravação). Sem gravar,
      // ou passado o prazo de gravação, responde 200 já: a edge morta com a família `publicando` faria a QStash repetir
      // os PUTs (a varredura ADR-0226 destrava).
      // A linha adiada assumida fica: o despachante a encerra como interrompida (rodada 4), sem consulta depois do corte.
      const gravou = await gravarAposEscrita(() => admin.from('familias').update({ status: 'erro', erro_mensagem: erroMensagem })
        .eq('id', job.familia_id), `status erro split (${job.familia_id})`, undefined, podeGravar);
      if (!gravou || !podeGravar()) return json200({ erro: msg });
    } else {
      await admin.from('familias').update({ status: 'erro', erro_mensagem: erroMensagem }).eq('id', job.familia_id);
    }
    // Rodada 4 (17/12): depois de escrever, a cauda corre contra o tempo até 140 s (estourou → loga e responde 200).
    const cauda = async () => {
    if (conferenciaRegistrada) await agendarConfirmacao(job.familia_id, enviadoEm);
    // C1: erro definitivo DEPOIS de partição(ões) já no ar — o que subiu precisa do push fiscal.
    if (fiscalAtivo && particaoNoAr) {
      try { await enfileirarSincronizacaoFiscal(job.familia_id, { split: true }); }
      catch (e) { console.error(`enfileirar push fiscal (split, erro parcial) falhou para familia ${job.familia_id}:`, e); }
    }
    // Esgotou os retries de foto (item.pictures.unavailable) ou o picture_id cacheado já morreu
    // no ML ("does not exist"): limpa os caches efêmeros subidos NESTE attempt p/ o próximo
    // Reenviar re-subir do zero, em vez de martelar o mesmo id morto (espelha update-familia-ml).
    // Escopo: só cores ainda sem `ml_variation_id` — partições já publicadas não perdem o id.
    if (retentavelFoto || /does not exist|não existe mais no Mercado Livre|Problema nas fotos/i.test(msg)) {
      await admin.from('variacoes').update({ ml_picture_id: null })
        .eq('familia_id', job.familia_id).is('ml_variation_id', null);
      const limparCapas: Record<string, null> = {};
      if (capaSubidaAgora) limparCapas.capa_ml_picture_id = null;
      if (capa2SubidaAgora) limparCapas.capa2_ml_picture_id = null;
      if (capa3SubidaAgora) limparCapas.capa3_ml_picture_id = null;
      if (Object.keys(limparCapas).length > 0) {
        await admin.from('familias').update(limparCapas).eq('id', job.familia_id);
      }
    }
    await talvezFinalizarLote(admin, job.lote_id);
    if (job.adiada_id && posseAdiada) await encerrarEscritaAdiada(admin, job.adiada_id, posseAdiada);
    // Efeitos secundários das partições já escritas (descrição, atacado, preço confirmado, espelho).
    await rodarEfeitos();
    };
    if (escreveuNoML) {
      try { await correrNoPrazo(cauda, restante()); }
      catch (e) { console.error(`cauda do erro do split falhou (${job.familia_id}):`, e instanceof Error ? e.message : String(e)); }
    } else {
      await cauda();
    }
    return new Response(JSON.stringify({ erro: msg }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }
});
