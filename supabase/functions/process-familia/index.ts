import { temItemNoML } from '../_shared/user-products/item-no-ml.ts';
import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { verificarAssinatura } from '../_shared/queue.ts';
import { extrairCorDeVariacao, extrairCorECodigo } from '../_shared/cor/extrair.ts';
import { pool } from '../_shared/concorrencia/pool.ts';
import { cacheCorGet, cacheCorSet, type OrigemCor } from '../_shared/redis/cache-cor.ts';
import { extrairCorPorVision } from '../_shared/ai/vision.ts';
import { extrairEstampa } from '../_shared/ai/eixo-variacao.ts';
import { gerarCopy } from '../_shared/ai/copywriter.ts';
import { diagnosticarTitulo, type DescarteTitulo } from '../_shared/ai/titulo-pos.ts';
import { tituloBeleza } from '../_shared/ai/titulo-beleza.ts';
import { TituloInviavelError, mensagemTituloInviavel } from '../_shared/ai/titulo-montar.ts';
import { posProcessarDescricao, tamanhosDaGradeCopy } from '../_shared/ai/copywriter-prompt.ts';
import { ehCorIndefinida } from '../_shared/cor/indefinida.ts';
import { descricaoDizCoresSortidas } from '../_shared/cor/sortido.ts';
import { categoriaAceitaCor, corSemAtributo, removerCorDosSlots, removerCorDaDescricao } from '../_shared/cor/sem-atributo.ts';
import { buscarConcorrencia } from '../_shared/ml/concorrencia.ts';
import { sugerirPrecoVenda, grossUp, precoProprioEstavel, PRECO_REF_COMISSAO } from '../_shared/preco/sugerir.ts';
import { criarTarifaEm } from '../_shared/promocoes/deps.ts';
import { arredondar5Proximo } from '../_shared/preco/arredondar.ts';
import { calcularPrecoLiderMaisVendas } from '../_shared/preco/piso-lider.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { resolverConexao } from '../_shared/canais/conexao.ts';
import { getConnector } from '../_shared/canais/registry.ts';
import { preSubirFotosFamilia } from '../_shared/anuncios/pre-subir-fotos.ts';
import { decidirRetryPorErro } from '../_shared/publicacao/retry.ts';
import { buscarListingPrice, buscarComissaoParaPreco, comissaoDe } from '../_shared/ml/listing-prices.ts';
import { buscarFreteVendedor } from '../_shared/ml/frete.ts';
import { montarAtributosML, preencherUnitsPerPack, preencherNomeObrigatorio, faltanteKitSemContagem, categoriaParaTipo, type AtributoML } from '../_shared/categoria/atributos.ts';
import { resolverAtributosGenericos, type AtributoPorFoto } from '../_shared/categoria/resolver-atributos-genericos.ts';
import { atributosPorVisaoLLM } from '../_shared/ai/atributos-visao.ts';
import { resolverCategoria, type InputCategoria } from '../_shared/categoria/resolver.ts';
import { inputCategoriaDaFamilia, categoriaPorCatalogo, categoriaPorBuscaCatalogo } from './categoria-familia.ts';
import { buscarProdutoCatalogoPorGtin, buscarCategoriaFicha, buscarFichasCatalogoPorTexto } from '../_shared/ml/catalogo.ts';
import { buscarCategoriaPreditor, buscarDominioCategoria, buscarNomeCategoria, type CategoriaCandidata } from '../_shared/ml/domain-discovery.ts';
import { calcularSugestaoCatalogo, type SugestaoCatalogoPersistir } from './sugestao-catalogo.ts';
import { lerSchemaAtributos, type AtributoSchema } from '../_shared/categoria/schema.ts';
import { resolverModeloDaFamilia, type ModeloBusca } from '../_shared/categoria/modelo-busca.ts';
import { lerBuscasCategoria } from '../_shared/ml/trends.ts';
import { modeloBuscaLLM } from '../_shared/ai/modelo-busca-llm.ts';
import { comPrazo, lerRaizCategoria } from '../_shared/categoria/raiz.ts';
import { coresCandidatas, decidirCorBeleza, ehRamoBeleza, removerBlocoCorExato, trocarEmojiIntroBeleza } from '../_shared/cor/decisao-beleza.ts';
import { desempatarCategoriaLLM } from '../_shared/ai/categoria-llm.ts';
import { preencherAtributosClosedSet, desempatarAtributosLLM } from '../_shared/ai/atributos-llm.ts';
import { analisarMercado } from '../_shared/ml/mercado.ts';
import { resolverModeloTexto } from '../_shared/ai/modelos.ts';
import { ehFamiliaDeKit } from '../_shared/kit-variacao/familia-kit.ts';
import { forcarMarcaDoProduto, lerMarcaOrg, marcaParaCriacao } from '../_shared/categoria/marca-org.ts';

interface Job { familia_id: string; lote_id: string; }

const POOL_VISION = 5;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleOptions();
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  }

  const body = await req.text();
  const ok = await verificarAssinatura(req, body);
  if (!ok) return new Response('Invalid signature', { status: 401, headers: corsHeaders });

  let job: Job;
  try {
    job = JSON.parse(body);
  } catch {
    return new Response('Invalid JSON', { status: 400, headers: corsHeaders });
  }
  if (!job.familia_id || !job.lote_id) {
    return new Response('familia_id e lote_id obrigatórios', { status: 400, headers: corsHeaders });
  }

  const admin = adminClient();

  // 1. Claim atômico (UPDATE pendente -> processando, RETURNING)
  const { data: claimed, error: claimErr } = await admin
    .from('familias')
    .update({ status: 'processando' })
    .eq('id', job.familia_id)
    .eq('status', 'pendente')
    .select('id, user_id, org_id, nome_pai, descricao_pai, lote_id, operacao, fornecedor, marca, origem, unidade, categoria_ml_id, tipo_aviamento, atributos_ml, atributos_faltantes, atributos_editados_pelo_operador, modelo_busca, codigo_pai, variacao_principal_codigo, kit_multiplicador, kit_variacao_pedido, titulo_ml, genero, grade_tamanho')
    .maybeSingle();
  if (claimErr) {
    return new Response(`Claim: ${claimErr.message}`, { status: 500, headers: corsHeaders });
  }
  if (!claimed) {
    return new Response('Already processed', { status: 200, headers: corsHeaders });
  }

  // Kit vinculado não tem pipeline de IA (ADR-0151): título e descrição nascem compostos a partir
  // da base (`Kit N Unidades …` + descrição adaptada por seção) no diálogo de criação. Deixar o
  // kit seguir daqui reescreve os dois como produto comum — foi o que apagou o título do primeiro
  // kit real (2026-09-03, virou "… 700g 2un"). Devolve a família ao estado publicável sem tocar em
  // nada: o caminho de recuperação do kit é republicar, nunca reprocessar.
  // Kit com variação (ADR-0200) tem o mesmo problema: título e descrição vêm de gerar-texto-kit.
  if (ehFamiliaDeKit(claimed)) {
    console.error('process_familia_recusa_kit', { familiaId: job.familia_id, orgId: claimed.org_id });
    await admin.from('familias').update({ status: 'pronto' }).eq('id', job.familia_id);
    return new Response('Kit vinculado não passa por process-familia (ADR-0151)', { status: 200, headers: corsHeaders });
  }

  const orgId = claimed.org_id as string;
  const conexao = await resolverConexao(admin, orgId, 'mercado_livre');
  const modeloTexto = await resolverModeloTexto(admin, orgId);

  try {
    // LOUD do imposto (ADR-0086 refina ADR-0055) — CEDO, antes de foto/LLM e ANTES do return do
    // UPDATE parcial (senão UPDATE republicaria com 8/16 sem confirmação): sem as alíquotas
    // CONFIRMADAS pela org, não publica precificando com o default em silêncio. cfgAliq é reusado
    // no cálculo de preço abaixo. Erro de QUERY aqui é transitório → relança (retry via QStash),
    // NÃO é tratado como "não confirmado" (senão um blip de banco marcaria a família erro terminal).
    const { data: cfgAliq, error: cfgAliqErr } = await admin
      .from('configuracoes')
      .select('aliquota_nacional_pct, aliquota_importado_pct, desconto_concorrencia_pct, reancora_lider_ativa, aliquotas_confirmadas_em')
      .eq('org_id', orgId)
      .maybeSingle();
    if (cfgAliqErr) {
      // Erro TRANSITÓRIO de leitura da config: devolve a família à fila (pendente) e pede retry ao
      // QStash (500). NÃO marca erro terminal — o catch marcaria 'erro' e o claim só reprocessa
      // 'pendente', então um blip de banco encerraria o processamento para sempre.
      await admin.from('familias').update({ status: 'pendente' }).eq('id', job.familia_id);
      return new Response(`Configuração da org (transitório): ${cfgAliqErr.message}`, { status: 500, headers: corsHeaders });
    }
    if (!cfgAliq?.aliquotas_confirmadas_em) {
      const { error: upErr } = await admin.from('familias').update({
        status: 'erro',
        erro_mensagem: 'Confirme as alíquotas de imposto em Configurações antes de publicar (evita precificar com o padrão 8%/16% sem sua confirmação).',
      }).eq('id', job.familia_id);
      if (upErr) {
        // Não conseguiu marcar 'erro' (transitório) → volta à fila e retenta, em vez de encerrar 200.
        await admin.from('familias').update({ status: 'pendente' }).eq('id', job.familia_id);
        return new Response(`Persist erro-alíquota (transitório): ${upErr.message}`, { status: 500, headers: corsHeaders });
      }
      // Definitivo: falta CONFIRMAR o imposto (exige ação humana). Erro terminal, sem retry.
      return new Response('Alíquotas de imposto não confirmadas', { status: 200, headers: corsHeaders });
    }

    // 2. Carregar variações
    const { data: variacoes, error: varErr } = await admin
      .from('variacoes')
      .select('id, codigo, gtin, cor, cor_origem, nome, tamanho, excluida_da_publicacao, preco, custo, preco_editado_pelo_operador, imagem_path, peso_gramas, altura_cm, largura_cm, comprimento_cm')
      .eq('familia_id', job.familia_id);
    if (varErr) throw new Error(`Variacoes: ${varErr.message}`);

    type Variacao = NonNullable<typeof variacoes>[number];

    // Pré-upload das fotos ao ML (ADR-0033): antecipa a propagação (~2,5 min, pior caso ~5 min) para
    // que, no publish, o item.create ache o picture_id já pronto e crie o anúncio em segundos — em vez
    // de esperar os retries do QStash cobrirem a janela. Roda enquanto o resto do processamento
    // (copy/categoria/preço) segue, dando ainda mais folga de propagação. Best-effort e idempotente:
    // falha aqui não trava o processamento (o montar-canonico re-sobe no publish como rede de segurança).
    if (conexao) {
      try {
        const conn = getConnector('mercado_livre');
        const ctxFoto = { getToken: () => getValidAccessTokenConexao(conexao) };
        const subiu = await preSubirFotosFamilia(admin, conn, ctxFoto, job.familia_id);
        if (subiu > 0) console.log(`pré-upload: ${subiu} foto(s) da família ${job.familia_id} enviadas ao ML`);
      } catch (e) {
        console.warn(`pré-upload de fotos falhou (segue sem bloquear): ${(e as Error).message}`);
      }
    }

    // 3. Resolver cor de cada variação (pool máx 5 paralelas)
    const resolvidasBrutas = await pool(POOL_VISION, variacoes ?? [], async (v: Variacao) => {
      if (v.cor) return v;

      // Estampa nomeada na planilha vence cor: o Vision responderia a cor predominante da foto.
      const estampa = extrairEstampa(v.nome, claimed.nome_pai, claimed.descricao_pai);
      if (estampa) return { ...v, cor: estampa, cor_origem: 'descricao' as OrigemCor };

      // Camada 0 — código + nome literal da cor quando o NOME tem "{número} {cor}".
      const comCodigo = extrairCorECodigo(v.nome ?? '');
      if (comCodigo) {
        return { ...v, cor: `${comCodigo.cor} ${comCodigo.codigo}`, cor_origem: 'descricao' as OrigemCor };
      }

      // Camada 1 — dicionário (só nome da variação + nome do pai; a descrição é prosa
      // de marketing com cores incidentais → falso positivo, ver extrairCorDeVariacao)
      const corTexto = extrairCorDeVariacao(v.nome, claimed.nome_pai);
      if (corTexto) return { ...v, cor: corTexto, cor_origem: 'descricao' as OrigemCor };

      // Cache Redis
      try {
        const cached = await cacheCorGet(orgId, v.codigo);
        if (cached) return { ...v, cor: cached.cor, cor_origem: cached.origem };
      } catch (e) {
        console.warn(`Cache miss (erro): ${(e as Error).message}`);
      }

      // Camada 2 — Vision (só se variação tem imagem)
      if (!v.imagem_path) return v;
      try {
        const { data: signed, error: signErr } = await admin.storage
          .from('imagens')
          .createSignedUrl(v.imagem_path, 3600);
        if (signErr || !signed?.signedUrl) return v;
        const visionResult = await extrairCorPorVision(signed.signedUrl, descricaoDizCoresSortidas(claimed.descricao_pai));
        try {
          await cacheCorSet(orgId, v.codigo, { cor: visionResult.cor, origem: 'vision' });
        } catch (e) {
          console.warn(`Cache set falhou: ${(e as Error).message}`);
        }
        return { ...v, cor: visionResult.cor, cor_origem: 'vision' as OrigemCor };
      } catch (e) {
        console.warn(`Vision falhou para ${v.codigo}: ${(e as Error).message}`);
        return v;
      }
    });

    // Emenda ADR-0044 (2026-10-27): categoria sem COLOR → a cor que só o Vision achou é da
    // embalagem e vira indefinida. Categoria já conhecida (UPDATE/reprocesso): resolve aqui, antes
    // da copy e do UPDATE parcial; no CREATE a categoria só sai no passo 5c (ver passo 6).
    // Inclui o veredito 'Outra' (ADR-0198): sem isso o produto simples o mandaria como COLOR ao ML.
    const corDaFoto = (v: { cor_origem: string | null }) => v.cor_origem === 'vision';
    // Categoria cujo schema foi de fato lido: o passo 6 só pula a checagem dela, não a de uma
    // categoria cuja leitura falhou aqui (token/rede) e pode dar certo depois.
    let categoriaChecada: string | null = null;
    const descartaCorDaFoto = async (categoriaId: string | null): Promise<boolean> => {
      if (!categoriaId || !conexao) return false;
      const tok = await getValidAccessTokenConexao(conexao).catch(() => null);
      if (!tok) return false;
      const schema = await lerSchemaAtributos(tok, categoriaId).catch(() => []);
      if (schema.length) categoriaChecada = categoriaId;
      return !categoriaAceitaCor(schema);
    };
    const resolvidas = resolvidasBrutas.some(corDaFoto) && await descartaCorDaFoto(claimed.categoria_ml_id)
      ? resolvidasBrutas.map((v) => {
        if (!corDaFoto(v)) return v;
        const cor = corSemAtributo(resolvidasBrutas.length, claimed.tipo_aviamento, claimed.operacao);
        return { ...v, cor, cor_origem: cor ? v.cor_origem : null };
      })
      : resolvidasBrutas;

    // 4. Persistir cores (UPDATE em batch — só as que mudaram)
    const updatesVar = resolvidas
      .filter((v, i) => {
        const original = (variacoes ?? [])[i];
        return v.cor !== original?.cor || v.cor_origem !== original?.cor_origem;
      })
      .map((v) =>
        admin.from('variacoes')
          .update({ cor: v.cor, cor_origem: v.cor_origem })
          .eq('id', v.id)
      );
    // Erro de escrita não pode passar calado: a cor 'Outra' não persistida voltaria na regeneração.
    const falhaCor = (await Promise.all(updatesVar)).find((r) => r.error);
    if (falhaCor?.error) throw new Error(`Persistir cores: ${falhaCor.error.message}`);

    // UPDATE parcial: a família herdou título/descrição/categoria/concorrência do anúncio
    // anterior; aqui só precisávamos resolver a cor das cores novas (feito nos passos 3-4).
    // Não roda copy/concorrência/categoria/mercado. Marca pronto e encerra.
    if (claimed.operacao === 'UPDATE') {
      // A herança acima ASSUME que o anúncio anterior tinha titulo_ml válido (ingest-lote copia
      // `ant.titulo_ml`) — se o anterior TAMBÉM tinha nulo, marcar 'pronto' propagaria o vazio
      // pra sempre. Falha LOUD em vez de silenciar.
      if (!claimed.titulo_ml?.trim()) {
        await admin.from('familias').update({
          status: 'erro',
          erro_mensagem: 'Família herdou título vazio do anúncio anterior — edite o título desta família e reprocesse.',
        }).eq('id', job.familia_id);
        return new Response('UPDATE parcial sem titulo_ml herdado — marcado erro', { status: 200, headers: corsHeaders });
      }
      await admin.from('familias').update({ status: 'pronto' }).eq('id', job.familia_id);
      return new Response('OK (update parcial)', { status: 200, headers: corsHeaders });
    }

    // 5. Copywriter (1 chamada por família)
    // Eixo de variação (ADR-0115): o sufixo de `nome` em relação ao nome_pai é o que discrimina
    // de verdade a variação. Sem ele a copy só enxerga `cor` e descreve uma família de estampas
    // como se fosse de cores. A MESMA lista vai para gerarCopy e para posProcessarDescricao — se
    // divergissem, o prompt e os guards resolveriam eixos diferentes para a mesma família.
    const variacoesCopy = resolvidas.map((v) => ({
      codigo: v.codigo,
      cor: v.cor,
      preco: Number(v.preco),
      nome: v.nome,
      // ADR-0183: tamanho decide o template de grade (guia 📏, sem 🎯/📦).
      tamanho: v.tamanho,
      excluida_da_publicacao: v.excluida_da_publicacao,
    }));
    const copy = await gerarCopy({
      nome: claimed.nome_pai,
      descricao_detalhado: claimed.descricao_pai ?? '',
      unidade: (claimed.unidade as string | null) ?? null,
      variacoes: variacoesCopy,
      genero: (claimed.genero as string | null) ?? null,
    }, modeloTexto);

    // 5b. Busca de concorrência (1x por família) — ADR-0014. Resiliente: erro → "nenhuma".
    // Sem conexão ML: buscarConcorrencia lança internamente e cai no próprio catch → NENHUMA.
    const concorrencia = await buscarConcorrencia(conexao, {
      nome_pai: claimed.nome_pai,
      variacoes: resolvidas.map((v) => ({ gtin: v.gtin })),
    });

    // 5c. Categoria + atributos (ADR-0026 / E3). Resolução em camadas: override (aviamento)
    // → preditor nativo do ML → desempate LLM (ambíguo) → manual. Token içado 1x (resolver +
    // gross-up). Resiliente: falha de token/rede → cai p/ override-ou-'outro', nunca quebra.
    // Calculado ANTES do preço porque o gross-up usa categoriaMlId.
    let token: string | null = null;
    try { if (!conexao) throw new Error('Organização sem conexão com o Mercado Livre'); token = await getValidAccessTokenConexao(conexao); } catch (e) { console.error('token p/ categoria/preço falhou:', e); }

    // Marca padrão por org (D-E7.3): fallback do BRAND/MANUFACTURER quando o produto não
    // traz marca. Default 'Avil' preservado dentro de montarAtributosML/Base. ADR-0188: a marca do
    // produto (`familias.marca`) vence o fornecedor — na org com marca própria ela já nasce preenchida.
    const marca = marcaParaCriacao(claimed as { marca?: string | null; fornecedor?: string | null });
    const marcaPadrao = (await lerMarcaOrg(admin, orgId)).marcaPadrao;
    // Acumula o custo de IA dos desempates (categoria + atributos) p/ somar ao custo_centavos da
    // família — antes eram descartados (só o custo do gerarCopy entrava em custo_centavos).
    let custoDesempateLLM = 0;
    const acumularDesempate = (centavos: number) => { custoDesempateLLM += centavos; };
    const inputCategoria = inputCategoriaDaFamilia(claimed, copy.tipo_produto_busca);
    const depsCategoria = {
      preditor: (q: string) => (token ? buscarCategoriaPreditor(token, q) : Promise.resolve([])),
      llm: (input: InputCategoria, candidatos: CategoriaCandidata[]) => desempatarCategoriaLLM(input, candidatos, modeloTexto, acumularDesempate),
    };
    const cat = await resolverCategoria(inputCategoria, depsCategoria);
    let tipo = cat.tipo;
    let categoriaMlId = cat.categoriaId;
    let categoriaNome = cat.categoriaNome;
    let categoriaOrigem = cat.origem;

    // Categoria via NOME de catálogo (lote #27): quando o preditor TEXTUAL cai em genérica
    // ("Outros") ou manual por nome ruidoso ("BARROCO MAXCOLOR BRILHO 200GR"), mas a concorrência
    // achou o produto no catálogo do ML, o NOME CANÔNICO do catálogo ("Fio Barroco Maxcolor Brilho
    // ... Crochê") resolve a categoria certa. Re-roda o preditor com ele e pega o 1º candidato
    // específico. Verificado: o nome de catálogo do BRILHO → MLB271471 "Lãs". O category_id do
    // produto de catálogo NÃO é exposto pela API (só domain_id), por isso vamos pelo nome.
    // Os candidatos passam pelo MESMO desempate do resolver (ADR-0026 emenda 2026-10-17).
    // Resiliente: falha/rede/só genérico/abstenção → mantém o resultado do preditor textual.
    // Sem nome de catálogo (GTIN não casou): resgate pela busca textual (ADR-0026 emenda 2026-11-07).
    if ((cat.origem === 'generico' || cat.origem === 'manual') && token) {
      const tokenCatalogo = token;
      const porCatalogo = concorrencia.product_name
        ? await categoriaPorCatalogo(inputCategoria, concorrencia.product_name, depsCategoria)
        : await categoriaPorBuscaCatalogo(inputCategoria, depsCategoria, (nome) => buscarFichasCatalogoPorTexto(tokenCatalogo, nome));
      if (porCatalogo) {
        categoriaMlId = porCatalogo.categoriaId;
        categoriaNome = porCatalogo.categoriaNome;
        tipo = porCatalogo.tipo;
        categoriaOrigem = porCatalogo.origem; // 'preditor' (1º específico) ou 'ia' (desempate trocou)
      }
    }

    // Emenda ADR-0044 (2026-12-02): schema da categoria FINAL, se já lido aqui, é reusado pela
    // trava de cor em Beleza (passo 6) sem nova leitura.
    let schemaFinal: AtributoSchema[] | null = null;
    let atributosMl: AtributoML[] = [];
    let faltantes: string[] = [];
    // ADR-0202: undefined = preserva a coluna (edição do operador); null = limpa; lista = pela foto.
    let atributosPorFoto: AtributoPorFoto[] | null | undefined = null;
    if (claimed.atributos_editados_pelo_operador && categoriaMlId === claimed.categoria_ml_id) {
      atributosPorFoto = undefined;
      // Camada 2B (ADR-0052): o operador completou atributos manualmente na Revisão. Preserva a
      // edição contra o reprocessamento (espelha título/descrição) — SÓ se a categoria não mudou;
      // se o preditor recalcular outra categoria, a edição é de outro schema → deixa recalcular.
      atributosMl = (claimed.atributos_ml as AtributoML[] | null) ?? [];
      faltantes = (claimed.atributos_faltantes as string[] | null) ?? [];
    } else if (categoriaParaTipo(tipo) != null) {
      // Tipo de aviamento conhecido (via regex OU categoria do preditor mapeada de volta ao
      // tipo): obrigatórios curados (BRAND, MODEL, RIBBON_TYPE…) — determinísticos, têm
      // prioridade e não dependem do schema/IA (que podem falhar e deixar atributos vazios).
      atributosMl = montarAtributosML(tipo, claimed.nome_pai, marca, claimed.descricao_pai ?? undefined, marcaPadrao);
      // Enriquece com os demais atributos da categoria p/ melhorar a nota de qualidade do anúncio:
      // closed-set opcionais (ex.: Formato da fita) + numéricos (ex.: Comprimento) via IA, validados
      // contra o schema (nunca inventa) e sem sobrescrever os curados. Resiliente: falha → só os curados.
      if (token && categoriaMlId) {
        try {
          const schema = await lerSchemaAtributos(token, categoriaMlId);
          schemaFinal = schema;
          atributosMl = await preencherAtributosClosedSet(
            schema, atributosMl,
            { nome: claimed.nome_pai, descricao: claimed.descricao_pai ?? undefined },
            (input, alvos) => desempatarAtributosLLM(input, alvos, modeloTexto, acumularDesempate),
          );
          atributosMl = preencherUnitsPerPack(schema, atributosMl, claimed.nome_pai, claimed.descricao_pai ?? undefined);
          atributosMl = preencherNomeObrigatorio(schema, atributosMl, claimed.nome_pai);
          // Emenda ADR-0071 (2ª): Kit sem quantidade trava na Revisão até o operador informar.
          faltantes = faltanteKitSemContagem(schema, atributosMl);
        } catch (e) { console.error('enriquecimento de atributos (regex) falhou:', e); }
      }
    } else if (categoriaMlId) {
      // Categoria genérica (não-aviamento): _shared/categoria/resolver-atributos-genericos.ts
      // (mesmo fluxo reusado pelo seletor manual de categoria livre, ADR-0057).
      const r = await resolverAtributosGenericos(
        categoriaMlId,
        { nome: claimed.nome_pai, descricao: claimed.descricao_pai ?? undefined, fornecedor: marca },
        {
          lerSchema: (id) => {
            if (!token) return Promise.reject(new Error('sem token p/ ler schema da categoria'));
            return lerSchemaAtributos(token, id).then((s) => { if (id === categoriaMlId) schemaFinal = s; return s; });
          },
          llm: (input, alvos) => desempatarAtributosLLM(input, alvos, modeloTexto, acumularDesempate),
          // ADR-0202: atributo visual (ex.: Tipo de manga) pela foto da 1ª variação com imagem.
          visao: async (alvos) => {
            const comFoto = resolvidas.find((v) => v.imagem_path && !v.excluida_da_publicacao);
            if (!comFoto?.imagem_path) return {};
            const { data: signed } = await admin.storage.from('imagens').createSignedUrl(comFoto.imagem_path, 3600);
            if (!signed?.signedUrl) return {};
            return atributosPorVisaoLLM(signed.signedUrl, alvos, acumularDesempate);
          },
        },
        marcaPadrao,
      );
      atributosMl = r.atributosMl;
      faltantes = r.faltantes;
      atributosPorFoto = r.porFoto.length ? r.porFoto : null;
    }
    // ADR-0188: a marca do produto vale também para o ramo de atributos editados pelo operador.
    atributosMl = forcarMarcaDoProduto(atributosMl, claimed.marca as string | null);
    // categoriaMlId null (origem 'manual') → faltantes fica [] aqui, mas o gate de publicação
    // bloqueia por categoria ausente até o operador escolhê-la na Revisão.

    // 5d. Estratégia de preço v2 (ADR-0020). PRECO = líquido mínimo desejado.
    // Com concorrente → mercado (× 0,95). Sem concorrente → gross-up (busca comissão 1x).
    const conc = { vendedores: concorrencia.vendedores, preco_min: concorrencia.preco_min };
    const precoMinFamilia = resolvidas.length
      ? Math.min(...resolvidas.map((v) => Number(v.preco)))
      : 0;
    const competitivo = conc.vendedores > 0 && conc.preco_min != null;

    // Imposto por origem (ADR-0055): entra no gross-up. cfgAliq foi lido e CONFIRMADO no início do
    // processamento (guard LOUD do ADR-0086, antes de foto/LLM e do return do UPDATE).
    const aliquotaPct = claimed.origem === 'importado'
      ? Number(cfgAliq.aliquota_importado_pct ?? 16)
      : Number(cfgAliq.aliquota_nacional_pct ?? 8);
    // ADR-0059: desconto sobre o menor preço concorrente, configurável (default 5%).
    const descontoConcorrenciaPct = Number(cfgAliq?.desconto_concorrencia_pct ?? 5);
    // ADR-0065: toggle da re-âncora no preço do MercadoLíder com mais vendas.
    const reancoraAtiva = Boolean(cfgAliq?.reancora_lider_ativa);

    let comissao: { percentual: number; fixa: number } | null = null;
    let frete = 0;
    let precoAncoraLider: number | null = null;
    if (!competitivo && categoriaMlId && token) {
      // ADR-0023: lê a comissão ACIMA do abismo de R$ 12,50; no piso (precoMinFamilia)
      // pegaríamos a tarifa fixa de 50% e o gross-up subestimaria o preço.
      // Emenda ADR-0020 (2026-10-27): sem comissão oficial a família falha — antes caía no piso em
      // silêncio (429 do ML no lote Hairfly saiu a R$ 55,20 com as irmãs a R$ 78,00).
      try {
        comissao = await buscarComissaoParaPreco(token, PRECO_REF_COMISSAO, categoriaMlId);
      } catch (e) {
        console.error('comissão p/ gross-up falhou:', e);
        // 'erro' é re-publicável (retry de publicação), então só a falha não bloqueia: sem preço, o
        // gate "sem preço de publicação" trava — inclusive o preço velho de um reprocessamento.
        const { error: limpaErr } = await admin.from('variacoes').update({ preco_publicacao: null })
          .eq('familia_id', job.familia_id).eq('preco_editado_pelo_operador', false);
        if (limpaErr) {
          // Sem a limpeza confirmada, 'erro' deixaria o preço velho publicável (revisão Codex):
          // volta à fila ('pendente' não publica) e pede retry ao QStash, como a leitura de alíquota.
          await admin.from('familias').update({ status: 'pendente' }).eq('id', job.familia_id);
          return new Response(`Limpar preço sem comissão (transitório): ${limpaErr.message}`, { status: 500, headers: corsHeaders });
        }
        const err = new Error(
          'Comissão do Mercado Livre indisponível — o preço não foi calculado para não vender abaixo do seu mínimo. Reprocesse a família.',
        ) as Error & { status?: number; retentavel?: boolean };
        err.status = 422;
        err.retentavel = false;
        throw err;
      }
      const com = comissao;
      try {
        // Frete grátis que o vendedor absorve também entra no gross-up: o líquido tem que
        // cobrir o piso depois de comissão E frete (ADR-0020). Avaliado no preço de 1ª passada
        // (só comissão) — que já cai na faixa de frete grátis, dando o list_cost representativo.
        // Dimensões da variação de menor preço (a "representativa" do painel de análise).
        // Resiliente: sem credencial/dimensões/rede → frete 0 (comportamento anterior).
        if (conexao?.contaExternaId && resolvidas.length) {
          const rep = resolvidas.reduce((m, v) => (Number(v.preco) < Number(m.preco) ? v : m), resolvidas[0]);
          const dimRep = {
            altura_cm: rep.altura_cm != null ? Number(rep.altura_cm) : null,
            largura_cm: rep.largura_cm != null ? Number(rep.largura_cm) : null,
            comprimento_cm: rep.comprimento_cm != null ? Number(rep.comprimento_cm) : null,
            peso_gramas: rep.peso_gramas != null ? Number(rep.peso_gramas) : null,
          };
          const precoPrimeiraPassada = grossUp(precoMinFamilia, com.percentual, com.fixa, 0, aliquotaPct);
          frete = await buscarFreteVendedor(token, conexao.contaExternaId, precoPrimeiraPassada, categoriaMlId, dimRep);
        }
      } catch (e) {
        // Resiliente (ADR-0050): falha de frete → frete 0, gross-up só com comissão.
        console.error('frete p/ gross-up falhou:', e);
      }
    }

    // ADR-0065: re-âncora no preço do MercadoLíder com mais vendas — só no ramo competitivo, gated pelo
    // toggle. O gatilho 🔴 avalia o líquido do PREÇO COMPETITIVO, então comissão e faixa de
    // frete são estimadas nesse preço (não no da âncora). Resiliente: falha → sem re-âncora.
    if (competitivo && reancoraAtiva && categoriaMlId && token) {
      try {
        const lp = await buscarListingPrice(token, PRECO_REF_COMISSAO, categoriaMlId, 'gold_special');
        comissao = comissaoDe(lp);
        precoAncoraLider = await calcularPrecoLiderMaisVendas(token, concorrencia.ofertas?.ofertas_detalhe ?? []);
        if (conexao?.contaExternaId && resolvidas.length) {
          const rep = resolvidas.reduce((m, v) => (Number(v.preco) < Number(m.preco) ? v : m), resolvidas[0]);
          const dimRep = {
            altura_cm: rep.altura_cm != null ? Number(rep.altura_cm) : null,
            largura_cm: rep.largura_cm != null ? Number(rep.largura_cm) : null,
            comprimento_cm: rep.comprimento_cm != null ? Number(rep.comprimento_cm) : null,
            peso_gramas: rep.peso_gramas != null ? Number(rep.peso_gramas) : null,
          };
          const precoEstimado = arredondar5Proximo(conc.preco_min! * (1 - descontoConcorrenciaPct / 100));
          frete = await buscarFreteVendedor(token, conexao.contaExternaId, precoEstimado, categoriaMlId, dimRep);
        }
      } catch (e) {
        console.error('comissão/piso-líder p/ re-âncora falhou:', e);
        precoAncoraLider = null;
      }
    }

    // Decisão FAMÍLIA-level (pior caso de custo): o mesmo precoAncoraLider/custo se aplica a
    // todas as cores, senão o preço competitivo divergiria entre variações da família.
    // Invariante: só é família-level-safe porque este worker roda no CREATE fresco — nenhuma
    // variação tem preco_editado_pelo_operador ainda. Se um dia repricar família já revisada,
    // a flag (família) poderia mentir sobre uma variação com preço manual (ver ADR-0065/e6dee14).
    const maiorCustoFamilia = resolvidas.length ? Math.max(...resolvidas.map((v) => Number(v.custo))) : 0;
    const reancora = { ativa: reancoraAtiva, precoAncoraLider, custo: maiorCustoFamilia, comissao };

    // ADR-0076 + emenda 2026-11-09: no ramo próprio, comissão E frete são lidos no preço candidato,
    // POR VARIAÇÃO, até o preço estabilizar. O frete grátis salta ao cruzar faixas do ML (~R$79)
    // (Laranja 🟡) e a comissão % muda com o preço em algumas categorias (MLB277368: 12% a R$20,
    // 11% acima de ~R$100 → franja Avil saía R$231,60 em vez de R$228,45). `criarTarifaEm` traz
    // cache Redis por preço, disjuntor no 429 e recusa tarifa estimada (frete 0 de erro ≠ frete
    // real). Uma instância por família: o disjuntor vale para todas as cores. Memoiza por (piso,
    // dimensões): cores de mesmo piso/embalagem (ex.: split ADR-0048) iteram uma vez só.
    // Competitivo / sem conta ML: comissão@R$20 + frete família, como antes.
    const tarifaEm = token && conexao?.contaExternaId
      ? criarTarifaEm({ orgId, mlUserId: conexao.contaExternaId, token })
      : null;
    const precoMemo = new Map<string, Promise<number | null>>();
    const precoProprioDaVariacao = (v: typeof resolvidas[number]): Promise<number | null> | null => {
      if (competitivo || !comissao || !tarifaEm || !categoriaMlId) return null;
      const dimV = {
        altura_cm: v.altura_cm != null ? Number(v.altura_cm) : null,
        largura_cm: v.largura_cm != null ? Number(v.largura_cm) : null,
        comprimento_cm: v.comprimento_cm != null ? Number(v.comprimento_cm) : null,
        peso_gramas: v.peso_gramas != null ? Number(v.peso_gramas) : null,
      };
      const key = `${Number(v.preco)}:${dimV.altura_cm}x${dimV.largura_cm}x${dimV.comprimento_cm}x${dimV.peso_gramas}`;
      let p = precoMemo.get(key);
      if (!p) {
        const com = comissao;
        const categoria = categoriaMlId;
        p = precoProprioEstavel(
          Number(v.preco), aliquotaPct, com,
          (preco) => tarifaEm({ preco, categoria, listingType: 'gold_special', dim: dimV }),
        ).catch((e) => {
          // ML indisponível sem nenhum preço verificado: cálculo antigo (ADR-0050), não trava o lote.
          console.error('tarifa no preço candidato falhou; comissão@R$20 + frete família:', e);
          return grossUp(Number(v.preco), com.percentual, com.fixa, frete, aliquotaPct);
        });
        precoMemo.set(key, p);
      }
      return p;
    };

    const semPrecoVerificado: string[] = [];
    await Promise.all(
      resolvidas
        .filter((v) => !v.preco_editado_pelo_operador)
        .map(async (v) => {
          const proprio = precoProprioDaVariacao(v);
          const preco = proprio
            ? await proprio
            : sugerirPrecoVenda(Number(v.preco), conc, comissao, frete, aliquotaPct, descontoConcorrenciaPct, reancora).preco;
          if (preco == null) semPrecoVerificado.push(v.codigo);
          const { error: precoErr } = await admin.from('variacoes').update({ preco_publicacao: preco }).eq('id', v.id);
          if (precoErr) throw new Error(`gravar preco_publicacao: ${precoErr.message}`);
        }),
    );
    if (semPrecoVerificado.length) {
      // Nenhum preço conferido na tarifa dele cobre o piso (tarifa não estabilizou): sem preço o
      // gate "sem preço de publicação" trava — nunca publica abaixo do mínimo (emenda ADR-0020).
      const err = new Error(
        `Preço não estabilizou na tarifa do Mercado Livre (${semPrecoVerificado.join(', ')}) — o preço não foi calculado para não vender abaixo do seu mínimo. Reprocesse a família.`,
      ) as Error & { status?: number; retentavel?: boolean };
      err.status = 422;
      err.retentavel = false;
      throw err;
    }

    const estrategiaFamilia = sugerirPrecoVenda(precoMinFamilia, conc, comissao, frete, aliquotaPct, descontoConcorrenciaPct, reancora);

    // 5e. Potencial de venda (ADR-0015) — só quando há produto de catálogo (origem gtin).
    const analiseMercado =
      concorrencia.origem === 'gtin' && concorrencia.product_id && concorrencia.ofertas
        ? await analisarMercado(conexao, concorrencia.product_id, categoriaMlId, concorrencia.ofertas)
        : null;

    // 5f. Sugestão de categoria pela ficha de catálogo (spec 2026-08-22, estende ADR-0057).
    // Best-effort, nunca aplicada sozinha (ADR-0054 Fase 2). Só no CREATE — o UPDATE parcial
    // retorna cedo lá em cima, de propósito: categoria de anúncio publicado não muda.
    // 1 chamada só: a variação principal responde pela família (cores irmãs, mesmo domínio).
    let sugestaoCatalogo: SugestaoCatalogoPersistir | null = null;
    if (token && categoriaMlId) {
      const tokenSug = token;
      const principal = resolvidas.find((v) => v.codigo === claimed.variacao_principal_codigo) ?? resolvidas[0];
      sugestaoCatalogo = await calcularSugestaoCatalogo({
        buscarFicha: (g) => buscarProdutoCatalogoPorGtin(tokenSug, g),
        buscarDominio: (c) => buscarDominioCategoria(tokenSug, c),
        buscarItensFicha: (f) => buscarCategoriaFicha(tokenSug, f),
        buscarNome: (c) => buscarNomeCategoria(tokenSug, c),
      }, { gtin: principal?.gtin ?? null, categoriaMlId, atributosMl });
    }

    // 6. Persistir título + descrição + custos + concorrência + estratégia + categoria + status final.
    // estrategia_preco já vem minúscula de sugerirPrecoVenda (bate com o enum); garante tipo_origem
    // válido (regex/ia/manual). Checa o erro do update para não marcar 'pronto' em silêncio.
    // Cor única → crava a cor no título (anti-duplicado do ML, ADR-0044): famílias-irmãs que
    // diferem só na cor (PAI separado) não podem ter título idêntico.
    // DadosFonteTitulo.cores é documentado como "cores REAIS (sem 'Outra' nem placeholder)" —
    // filtra aqui na origem, defesa em profundidade além da trava interna do guard.
    // Emenda ADR-0044 (2026-10-27), CREATE: a categoria acabou de sair, mas a copy já foi escrita
    // vendo a cor da foto. Persiste indefinida (regenerar/UPDATE não a trazem de volta) e tira a
    // cor dos slots e da seção de cores que a IA escreveu.
    const descartadas = categoriaMlId !== categoriaChecada && resolvidas.some(corDaFoto)
      && await descartaCorDaFoto(categoriaMlId)
      ? resolvidas.filter(corDaFoto)
      : [];
    const corDescartada = corSemAtributo(resolvidas.length, tipo, claimed.operacao);
    if (descartadas.length) {
      const { error: corErr } = await admin.from('variacoes')
        .update(corDescartada ? { cor: corDescartada } : { cor: null, cor_origem: null })
        .in('id', descartadas.map((v) => v.id));
      if (corErr) throw new Error(`Cor sem atributo: ${corErr.message}`);
    }
    const semCor = new Set(descartadas.map((v) => v.codigo));
    const variacoesFinais = variacoesCopy.map((v) => (semCor.has(v.codigo) ? { ...v, cor: corDescartada } : v));
    // ADR-0198: só o NOME respalda cor. Na descrição, "CORANTE VERMELHO 33" é ingrediente.
    const coresDaFoto = descartadas.map((v) => v.cor).filter((c): c is string => !ehCorIndefinida(c));
    const slotsTitulo = coresDaFoto.length
      ? removerCorDosSlots(copy.titulo_slots, coresDaFoto,
        [claimed.nome_pai, ...resolvidas.map((v) => v.nome ?? '')].join(' '))
      : copy.titulo_slots;
    const descricaoBase = coresDaFoto.length
      ? removerCorDaDescricao(copy.descricao, coresDaFoto,
        `${claimed.nome_pai} ${claimed.descricao_pai ?? ''}`)
      : copy.descricao;
    const coresUnicas = [...new Set(variacoesFinais.map((v) => v.cor).filter((c): c is string => !!c && !ehCorIndefinida(c)))];
    // Emenda ADR-0044 (2026-12-02): Beleza sem atributo de cor → a cor não é cravada no título
    // ("Shampoo Rosa Mosqueta … Rosa"). Schema/raiz da categoria FINAL são lidos sempre que há token e
    // categoria (também alimenta o título de cosmético, ADR-0213), em até 4 s; falha ou atraso →
    // caminho de hoje, sem veto.
    const neutra = { coresVetadas: [] as string[], descartarCampo: false };
    const candidatas = coresCandidatas(coresUnicas, variacoesFinais, claimed.nome_pai);
    const tokenCor = token;
    const categoriaCor = categoriaMlId;
    // Fase 2 (ADR-0213): a mesma leitura serve o título de cosmético, com ou sem cor candidata.
    const semLeitura = { schema: [] as AtributoSchema[], raizId: null as string | null };
    const { schema: schemaCor, raizId } = !tokenCor || !categoriaCor ? semLeitura : await comPrazo((async () => {
      const schema = schemaFinal?.length ? schemaFinal : await lerSchemaAtributos(tokenCor, categoriaCor);
      return { schema, raizId: schema.length && !categoriaAceitaCor(schema) ? await lerRaizCategoria(categoriaCor) : null };
    })(), 4000, semLeitura);
    const decisao = !candidatas.length ? neutra
      : decidirCorBeleza({ schema: schemaCor, raizId, operacao: claimed.operacao, candidatas, variacoes: resolvidas });
    const grade = tamanhosDaGradeCopy(variacoesFinais) !== null;
    // Grade fica fora do ramo inteiro (título E emoji 🧴): mesmo recorte nos dois.
    const ramoBeleza = ehRamoBeleza(schemaCor, raizId) && !grade;
    const tituloRamo = ramoBeleza
      ? tituloBeleza(claimed.nome_pai, { descricaoPai: claimed.descricao_pai ?? '', produto: slotsTitulo.produto, medida: slotsTitulo.medida })
      : null;
    // TituloInviavelError significa que produto+medida+cor obrigatórios não cabem em 60 chars.
    // A família falha de propósito (nunca truncar nem fundir produtos), mas o operador precisa
    // saber O QUE encurtar na planilha — daí nomear os slots em vez de deixar subir cru.
    let tituloFinal: string;
    // ADR-0116 — o que o pipeline alterou/descartou. Diagnóstico puro: só é persistido.
    let tituloDescartes: DescarteTitulo[] = [];
    try {
      if (tituloRamo !== null) {
        tituloFinal = tituloRamo;
        tituloDescartes = [];
      } else {
      const diagnostico = diagnosticarTitulo(slotsTitulo, {
        nomePai: claimed.nome_pai,
        descricaoPai: claimed.descricao_pai ?? '',
        tipoProdutoBusca: copy.tipo_produto_busca,
        cores: coresUnicas,
        coresVetadas: decisao.coresVetadas,
        fornecedor: claimed.fornecedor ?? null,
        // ADR-0099 (emenda 11/12): o código REF fica na variação, nunca no título.
        // Só publicáveis: o REF de linha excluída não limpa a cor do título.
        nomesVariacoes: variacoesFinais.filter((v) => !v.excluida_da_publicacao).map((v) => v.nome ?? ''),
        // ADR-0184: grade → título de roupa (Peça + Público + Marca + Característica + Material).
        grade,
        genero: (claimed.genero as string | null) ?? null,
      });
      tituloFinal = diagnostico.titulo;
      tituloDescartes = diagnostico.descartes;
      }
    } catch (e) {
      if (e instanceof TituloInviavelError) {
        // Determinístico: a mesma família vai gerar o mesmo título curto demais toda vez.
        // Sem marcar retentavel=false, decidirRetryPorErro (status desconhecido → retenta por
        // padrão) repetia gerarCopy até 10x pagando IA de novo a cada tentativa, sempre pra
        // falhar do mesmo jeito. Mesmo idiom já usado em publicar-split-ml/update-familia-ml.
        const err = new Error(mensagemTituloInviavel(e)) as Error & { status?: number; retentavel?: boolean };
        err.status = 422;
        err.retentavel = false;
        throw err;
      }
      throw e;
    }
    // Emenda ADR-0044 (2026-12-02): título já validado → descarta a cor do texto do campo (CREATE,
    // 1 variação). Os 4 filtros só deixam passar a linha exatamente como foi lida: edição
    // concorrente do operador vence e nada muda.
    let variacoesDescricao = variacoesFinais;
    let corRemovida: string | null = null;
    if (decisao.descartarCampo) {
      const alvo = resolvidas[0];
      const { data: linhas, error: corBelezaErr } = await admin.from('variacoes')
        .update(corDescartada ? { cor: corDescartada } : { cor: null, cor_origem: null })
        .eq('id', alvo.id).eq('familia_id', job.familia_id)
        .eq('cor_origem', 'descricao').eq('cor', alvo.cor)
        .select('id');
      if (corBelezaErr) throw new Error(`Cor sem atributo (Beleza): ${corBelezaErr.message}`);
      if (linhas?.length === 1) {
        variacoesDescricao = variacoesFinais.map((v) => ({ ...v, cor: corDescartada }));
        // A copy foi escrita vendo a cor: o bloco literal "🎨 CORES DISPONÍVEIS / - {cor} / aviso"
        // sai depois do pós-processamento (removerBlocoCorExato). Prosa nunca é tocada.
        corRemovida = alvo.cor;
      } else console.warn('cor_beleza_nao_descartada', { familiaId: job.familia_id, variacaoId: alvo.id });
    }
    // ADR-0216: Modelo (MODEL) como termos de busca, decidido com o título FINAL (regra "nada do
    // título"). Um valor por família (decisão 8); edição do operador na mesma categoria é preservada.
    // Schema não lido aqui (ramo de atributos editados) → lê agora; sem token → não mexe.
    const schemaModelo = schemaFinal
      ?? (token && categoriaMlId ? await lerSchemaAtributos(token, categoriaMlId).catch(() => null) : null);
    const tokenModelo = token;
    // CREATE parcial (revisão Codex): item já criado no ML → o Modelo não muda no reprocesso, senão a
    // retomada criaria o próximo item com outro PARENT_PK.
    // Vale também p/ família antiga: o 1º item pode ter saído com o MODEL do ERP (Codex r4).
    // Erro na consulta lança (Codex r6): travar sem MODEL anterior removeria o recém-calculado.
    const travadoNoML = await temItemNoML(admin, claimed.codigo_pai as string, orgId);
    const modelo = await resolverModeloDaFamilia({
      schema: schemaModelo,
      atributos: atributosMl,
      titulo: tituloFinal,
      nome: claimed.nome_pai,
      descricao: claimed.descricao_pai ?? undefined,
      marcas: [claimed.marca as string | null, marcaPadrao], // fornecedor só via BRAND (Fable)
      anterior: {
        atributos: (claimed.atributos_ml as AtributoML[] | null) ?? null,
        modeloBusca: (claimed.modelo_busca as ModeloBusca | null) ?? null,
        mesmaCategoria: categoriaMlId === claimed.categoria_ml_id,
        travado: travadoNoML,
      },
    }, {
      buscas: () => (tokenModelo && categoriaMlId ? lerBuscasCategoria(tokenModelo, categoriaMlId) : Promise.resolve([])),
      llm: modeloBuscaLLM(modeloTexto, acumularDesempate),
    });
    atributosMl = modelo.atributos;
    const { error: persistErr } = await admin.from('familias').update({
      titulo_ml: tituloFinal,
      titulo_descartes: tituloDescartes,
      descricao_ml: ((d: string) => (ramoBeleza ? trocarEmojiIntroBeleza(d) : d))(
        ((d: string) => (corRemovida ? removerBlocoCorExato(d, corRemovida) : d))(
          posProcessarDescricao(descricaoBase, claimed.nome_pai, claimed.descricao_pai ?? '', variacoesDescricao, claimed.genero as string | null))),
      tokens_input: copy.tokens_input,
      tokens_output: copy.tokens_output,
      custo_centavos: copy.custo_centavos + custoDesempateLLM,
      concorrencia_vendedores: concorrencia.vendedores,
      concorrencia_preco_min: concorrencia.preco_min,
      concorrencia_origem: concorrencia.origem,
      concorrencia_classe: concorrencia.classe,
      concorrencia_categoria_id: concorrencia.ofertas?.category_id ?? null,
      catalogo_categoria_sugerida_id: sugestaoCatalogo?.id ?? null,
      catalogo_categoria_sugerida_nome: sugestaoCatalogo?.nome ?? null,
      catalogo_categoria_sugerida_vendedores: sugestaoCatalogo?.vendedores ?? null,
      estrategia_preco: estrategiaFamilia.estrategia,
      estrategia_motivo: estrategiaFamilia.motivo,
      preco_reancorado_lider: estrategiaFamilia.reancorado,
      tipo_aviamento: tipo,
      tipo_origem: categoriaOrigem,
      categoria_ml_id: categoriaMlId,
      categoria_nome: categoriaNome,
      atributos_ml: atributosMl,
      atributos_faltantes: faltantes,
      ...(atributosPorFoto !== undefined ? { atributos_por_foto: atributosPorFoto } : {}),
      ...(modelo.modeloBusca !== undefined ? { modelo_busca: modelo.modeloBusca } : {}),
      analise_mercado: analiseMercado,
      status: 'pronto',
    }).eq('id', job.familia_id);
    if (persistErr) throw new Error(`Persist final: ${persistErr.message}`);

    return new Response('OK', { status: 200, headers: corsHeaders });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await admin.from('familias').update({
      status: 'erro',
      erro_mensagem: msg,
    }).eq('id', job.familia_id);
    // Retenta transitórios (5xx/429/retentável); 4xx conhecido → 200 (já persistido). Ver plans/005.
    const retry = decidirRetryPorErro(err);
    return new Response(`Erro: ${msg}`, {
      status: retry ? 500 : 200,
      headers: corsHeaders,
    });
  }
});
