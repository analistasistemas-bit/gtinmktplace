import { temItemNoML } from '../_shared/user-products/item-no-ml.ts';
import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { userClient, adminClient } from '../_shared/supabase.ts';
import { requireUserOrg } from '../_shared/auth.ts';
import { auditarOperacaoSuporte } from '../_shared/support-audit.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { resolverConexao } from '../_shared/canais/conexao.ts';
import { lerSchemaAtributos } from '../_shared/categoria/schema.ts';
import { atributosFaltantesGenerico, faltanteKitSemContagem, type AtributoML } from '../_shared/categoria/atributos.ts';
import { contextoFaltantes, faltantesEditaveis, validarValorAtributo, type ContextoFaltantes } from '../_shared/categoria/faltantes-editaveis.ts';
import { buscarCategoriaPreditor, buscarNomeCategoria, type CategoriaCandidata } from '../_shared/ml/domain-discovery.ts';
import { forcarMarcaDoProduto, lerMarcaOrg } from '../_shared/categoria/marca-org.ts';
import {
  aplicarModelo, errosModelo, gerarModeloBusca, limiteModelo, marcasProibidas, type ModeloBusca,
} from '../_shared/categoria/modelo-busca.ts';
import { lerBuscasCategoria } from '../_shared/ml/trends.ts';
import { modeloBuscaLLM } from '../_shared/ai/modelo-busca-llm.ts';
import { resolverModeloTexto } from '../_shared/ai/modelos.ts';
import { ehFamiliaDeKit } from '../_shared/kit-variacao/familia-kit.ts';

// Camada 2B (ADR-0052) + busca livre de categoria (ADR-0057). Fallback manual de atributos e
// categoria na Revisão. RLS via userClient(jwt).
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleOptions();
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  const auth = req.headers.get('authorization');
  if (!auth?.startsWith('Bearer ')) return new Response('Missing auth', { status: 401, headers: corsHeaders });

  const sb = userClient(auth.slice(7));
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return new Response('Invalid token', { status: 401, headers: corsHeaders });

  let orgId: string;
  let context: Awaited<ReturnType<typeof requireUserOrg>>;
  try { ({ orgId } = context = await requireUserOrg(req, { access: 'write' })); }
  catch (resp) { if (resp instanceof Response) return resp; throw resp; }
  const conexao = await resolverConexao(adminClient(), orgId, 'mercado_livre');

  let body: { action?: string; familia_id?: string; atributo_id?: string; valor?: string; query?: string; modelo_busca?: unknown };
  try { body = await req.json(); } catch { return new Response('Bad JSON', { status: 400, headers: corsHeaders }); }
  if (!body.familia_id) return new Response('familia_id obrigatório', { status: 400, headers: corsHeaders });

  // RLS garante que só famílias visíveis ao usuário são lidas/escritas.
  const { data: familia, error } = await sb.from('familias')
    .select('id, categoria_ml_id, atributos_ml, user_id, concorrencia_categoria_id, genero, marca, fornecedor, titulo_ml, nome_pai, descricao_pai, status, operacao, modelo_busca, custo_centavos, kit_multiplicador, kit_variacao_pedido, codigo_pai, ml_item_id')
    .eq('id', body.familia_id).maybeSingle();
  if (error || !familia) return new Response('Família não encontrada', { status: 404, headers: corsHeaders });

  if (body.action === 'buscar-categoria') {
    let token: string;
    try {
      if (!conexao) throw new Error('Organização sem conexão com o Mercado Livre');
      token = await getValidAccessTokenConexao(conexao);
    }
    catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return new Response(`Não foi possível autenticar com o ML: ${msg}`, { status: 502, headers: corsHeaders });
    }
    const query = (body.query ?? '').trim();
    const candidatos = query ? await buscarCategoriaPreditor(token, query).catch(() => []) : [];
    let sugestaoConcorrente: CategoriaCandidata | null = null;
    if (familia.concorrencia_categoria_id) {
      const nome = await buscarNomeCategoria(token, familia.concorrencia_categoria_id).catch(() => null);
      if (nome) {
        sugestaoConcorrente = {
          categoriaId: familia.concorrencia_categoria_id, categoriaNome: nome, domainId: '', domainName: '',
        };
      }
    }
    return new Response(JSON.stringify({ candidatos, sugestaoConcorrente }),
      { headers: { ...corsHeaders, 'content-type': 'application/json' } });
  }

  // Ações abaixo (faltantes/salvar) exigem categoria já definida.
  if (!familia.categoria_ml_id) return new Response('Família sem categoria', { status: 400, headers: corsHeaders });

  // Token/schema são falíveis (sem credencial ML, timeout, rede). Sem tratamento, um throw vira
  // 500 e o editor some silenciosamente enquanto o gate segue bloqueando. Retorna erro explícito
  // p/ o front exibir "não foi possível carregar" em vez de sumir.
  let schema;
  let token: string;
  try {
    if (!conexao) throw new Error('Organização sem conexão com o Mercado Livre');
    token = await getValidAccessTokenConexao(conexao);
    schema = await lerSchemaAtributos(token, familia.categoria_ml_id);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return new Response(`Não foi possível carregar os atributos da categoria: ${msg}`,
      { status: 502, headers: corsHeaders });
  }
  const atuais = (familia.atributos_ml as AtributoML[] | null) ?? [];

  if (body.action === 'faltantes') {
    // SIZE/GENDER já resolvidos pela grade/gênero da família não são pedidos (ADR-0167). Erro ao
    // ler as variações → sem contexto (comportamento antigo): nunca esconder campo por falha.
    const { data: vivas, error: vErr } = await sb.from('variacoes')
      .select('tamanho, excluida_da_publicacao').eq('familia_id', familia.id);
    const contexto: ContextoFaltantes = vErr || !vivas
      ? {}
      : contextoFaltantes(familia.genero as string | null, vivas as { tamanho: string | null; excluida_da_publicacao: boolean }[]);
    return new Response(JSON.stringify({ campos: faltantesEditaveis(schema, atuais, contexto) }),
      { headers: { ...corsHeaders, 'content-type': 'application/json' } });
  }

  if (body.action === 'salvar') {
    if (!body.atributo_id || body.valor == null) {
      return new Response('atributo_id e valor obrigatórios', { status: 400, headers: corsHeaders });
    }
    const validado = validarValorAtributo(schema, body.atributo_id, body.valor);
    if (!validado) return new Response('Valor inválido para o atributo', { status: 422, headers: corsHeaders });
    // ADR-0216 (Fable): MODEL de família com Modelo de busca só pelas ações com trava (salvar-modelo).
    if (validado.id === 'MODEL' && familia.modelo_busca) {
      return new Response('Use o campo Modelo · termos de busca.', { status: 409, headers: corsHeaders });
    }
    // ADR-0186: na org com marca própria o operador não grava outra marca (o fornecedor voltaria).
    const merged = forcarMarcaDoProduto([...atuais.filter((a) => a.id !== validado.id), validado],
      familia.marca as string | null);
    // Kit com 1 unidade o ML recusa (emenda 2 ADR-0071): avisa na hora em vez de gravar e seguir travado.
    const formatoKit = faltanteKitSemContagem(schema, merged.filter((a) => a.id !== 'UNITS_PER_PACK')).length > 0;
    if (validado.id === 'UNITS_PER_PACK' && formatoKit && !(Number(validado.value_name) > 1)) {
      return new Response('Formato "Kit" precisa de 2 ou mais unidades.', { status: 422, headers: corsHeaders });
    }
    // Mesma regra do process-familia: salvar outro atributo não pode apagar a trava "Kit sem quantidade".
    const faltantes = [...new Set([
      ...atributosFaltantesGenerico(merged, schema),
      ...faltanteKitSemContagem(schema, merged),
    ])];
    const { error: upErr } = await sb.from('familias')
      .update({ atributos_ml: merged, atributos_faltantes: faltantes, atributos_editados_pelo_operador: true })
      .eq('id', familia.id);
    if (upErr) {
      await auditarOperacaoSuporte(adminClient(), context, { type: 'familia', id: familia.id }, 'failed');
      return new Response(`Erro ao salvar: ${upErr.message}`, { status: 500, headers: corsHeaders });
    }
    await auditarOperacaoSuporte(adminClient(), context, { type: 'familia', id: familia.id }, 'succeeded');
    return new Response(JSON.stringify({ ok: true, atributos_faltantes: faltantes }),
      { headers: { ...corsHeaders, 'content-type': 'application/json' } });
  }

  // ADR-0216: Modelo como termos de busca. Publicado, UPDATE e kit são só leitura (decisões 3, 8 e 9):
  // mudar o MODEL de anúncio vivo pode desagrupar a família User Products.
  if (body.action === 'salvar-modelo' || body.action === 'sugerir-modelo') {
    // Só antes de qualquer item ir ao ML: 'pronto' ou 'erro' sem anúncio externo (CREATE parcial já
    // criou o 1º item; trocar o Modelo agora faria a retomada criar o 2º com outro PARENT_PK).
    let comItem: boolean;
    try { comItem = await temItemNoML(sb, familia.codigo_pai as string); } catch (e) {
      return new Response(`Erro ao conferir anúncio: ${(e as Error).message}`, { status: 500, headers: corsHeaders });
    }
    // Só 'pronto' (revisão Codex r3): em 'erro' um CREATE parcial pode já ter criado item sem o vínculo
    // gravado ainda. Família em erro volta a 'pronto' pelo reprocesso, que mantém o Modelo se travada.
    const editavel = familia.status === 'pronto' && familia.operacao !== 'UPDATE'
      && !familia.ml_item_id && !ehFamiliaDeKit(familia) && !comItem;
    if (!editavel) {
      return new Response('O Modelo deste anúncio não pode mudar agora: ele já foi (ou está sendo) enviado ao Mercado Livre.', { status: 409, headers: corsHeaders });
    }
    const max = limiteModelo(schema);
    if (max == null) return new Response('Esta categoria não tem campo Modelo de texto livre.', { status: 422, headers: corsHeaders });
    const marcaPadrao = (await lerMarcaOrg(adminClient(), orgId)).marcaPadrao;
    const ctx = {
      titulo: (familia.titulo_ml as string | null) ?? '',
      marcas: marcasProibidas(atuais, [familia.marca as string | null, marcaPadrao]),
      max,
    };
    const anterior = familia.modelo_busca as ModeloBusca | null;
    let valor: string;
    let modeloBusca: ModeloBusca;
    let custo = 0;
    if (body.action === 'salvar-modelo') {
      valor = (body.valor ?? '').trim().replace(/\s+/g, ' ');
      const erros = errosModelo(valor, ctx);
      // Revalidação no servidor (decisão 10): mesmas regras e mensagens da tela.
      if (erros.length) return new Response(JSON.stringify({ erros }), { status: 422, headers: { ...corsHeaders, 'content-type': 'application/json' } });
      modeloBusca = { origem: 'operador', buscas: anterior?.buscas ?? [] };
    } else {
      const buscas = await lerBuscasCategoria(token!, familia.categoria_ml_id);
      const llm = modeloBuscaLLM(await resolverModeloTexto(adminClient(), orgId), (c) => { custo += c; });
      ({ valor, modeloBusca } = await gerarModeloBusca(
        { nome: familia.nome_pai as string, descricao: (familia.descricao_pai as string | null) ?? undefined, titulo: ctx.titulo, buscas },
        ctx, llm,
      ));
    }
    // Condicional (revisão Codex): se a publicação reservou a família ou a categoria mudou entre a leitura
    // e aqui, nada é gravado — evita repor o Modelo/limite velho depois da reserva.
    const { data: gravadas, error: upErr } = await sb.from('familias').update({
      atributos_ml: aplicarModelo(atuais, valor),
      modelo_busca: { ...modeloBusca, max },
      ...(custo > 0 ? { custo_centavos: Number(familia.custo_centavos ?? 0) + custo } : {}),
    }).eq('id', familia.id).eq('status', 'pronto').is('ml_item_id', null)
      .eq('categoria_ml_id', familia.categoria_ml_id).select('id');
    if (!upErr && (gravadas ?? []).length === 0) {
      return new Response('A família mudou enquanto o Modelo era salvo (publicação ou categoria). Recarregue.', { status: 409, headers: corsHeaders });
    }
    if (upErr) {
      await auditarOperacaoSuporte(adminClient(), context, { type: 'familia', id: familia.id }, 'failed');
      return new Response(`Erro ao salvar: ${upErr.message}`, { status: 500, headers: corsHeaders });
    }
    await auditarOperacaoSuporte(adminClient(), context, { type: 'familia', id: familia.id }, 'succeeded');
    return new Response(JSON.stringify({ valor, modelo_busca: { ...modeloBusca, max } }),
      { headers: { ...corsHeaders, 'content-type': 'application/json' } });
  }

  return new Response('action inválida', { status: 400, headers: corsHeaders });
});
