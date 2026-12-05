import { temItemNoML } from '../_shared/user-products/item-no-ml.ts';
import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { userClient, adminClient } from '../_shared/supabase.ts';
import { requireUserOrg } from '../_shared/auth.ts';
import { auditarOperacaoSuporte } from '../_shared/support-audit.ts';
import { aplicarKitNosAtributos, formatoKitDaCategoria, montarAtributosML, tipoParaCategoria, unidadesPorPack } from '../_shared/categoria/atributos.ts';
import { resolverAtributosGenericos } from '../_shared/categoria/resolver-atributos-genericos.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { resolverConexao } from '../_shared/canais/conexao.ts';
import { lerSchemaAtributos, ehCategoriaMlValida } from '../_shared/categoria/schema.ts';
import { desempatarAtributosLLM } from '../_shared/ai/atributos-llm.ts';
import { resolverModeloTexto } from '../_shared/ai/modelos.ts';
import { lerMarcaOrg, marcaParaCriacao } from '../_shared/categoria/marca-org.ts';
import { resolverModeloDaFamilia, type ModeloBusca } from '../_shared/categoria/modelo-busca.ts';
import { lerBuscasCategoria } from '../_shared/ml/trends.ts';
import { modeloBuscaLLM } from '../_shared/ai/modelo-busca-llm.ts';
import type { AtributoML } from '../_shared/categoria/atributos.ts';

// Seletor de categoria livre (ADR-0057, estende o escape hatch do ADR-0009/0022): o operador
// escolhe qualquer categoria real do ML (busca em atributos-familia/buscar-categoria). Categoria
// conhecida (linha/fita/botao/cola) → caminho curado (montarAtributosML, zero mudança de
// comportamento). Categoria genérica → resolverAtributosGenericos (mesmo fluxo do process-familia,
// sem duplicar lógica). Contrato antigo {tipo} removido: app de deploy único, sem consumidor externo.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleOptions();
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders });
  }

  const auth = req.headers.get('authorization');
  if (!auth?.startsWith('Bearer ')) {
    return new Response('Missing auth', { status: 401, headers: corsHeaders });
  }

  const sb = userClient(auth.slice(7));
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return new Response('Invalid token', { status: 401, headers: corsHeaders });

  let orgId: string;
  let context: Awaited<ReturnType<typeof requireUserOrg>>;
try { ({ orgId } = context = await requireUserOrg(req, { access: 'write' })); }
  catch (resp) { if (resp instanceof Response) return resp; throw resp; }
  const modeloTexto = await resolverModeloTexto(adminClient(), orgId);

  let body: { familia_id?: string; categoria_ml_id?: string; categoria_nome?: string };
  try { body = await req.json(); } catch { return new Response('Bad JSON', { status: 400, headers: corsHeaders }); }

  const categoriaMlId = body.categoria_ml_id?.trim();
  const categoriaNome = body.categoria_nome?.trim();
  if (!body.familia_id || !categoriaMlId || !categoriaNome) {
    return new Response('familia_id, categoria_ml_id e categoria_nome obrigatórios', { status: 400, headers: corsHeaders });
  }
  // O id vai para o caminho de uma chamada autenticada à API do ML (lerSchemaAtributos).
  // Sem esta checagem, '../' colapsava a URL e virava um GET com o token do vendedor em
  // qualquer outro endpoint da api.mercadolibre.com.
  if (!ehCategoriaMlValida(categoriaMlId)) {
    return new Response('categoria_ml_id inválido (formato esperado: MLB seguido de dígitos)', { status: 400, headers: corsHeaders });
  }

  // Operação compartilhada (ADR-0047/0056): a RLS is_membro_operacao já restringe à
  // operação; qualquer membro define a categoria. Sem filtro por user.id.
  const { data: familia, error } = await sb
    .from('familias')
    .select('id, user_id, nome_pai, descricao_pai, fornecedor, marca, kit_multiplicador, kit_base_codigo_pai, kit_variacao_pedido, titulo_ml, operacao, atributos_ml, modelo_busca, codigo_pai, status')
    .eq('id', body.familia_id)
    .maybeSingle();

  if (error || !familia) {
    return new Response(`Família não encontrada: ${error?.message ?? ''}`, { status: 404, headers: corsHeaders });
  }

  const tipo = tipoParaCategoria(categoriaMlId);

  // Marca padrão por org (D-E7.3): fallback do BRAND/MANUFACTURER quando o produto não
  // traz marca própria. Default 'Avil' preservado dentro de montarAtributosML/Base.
  // ADR-0186: org com marca própria usa sempre a marca da org, nunca o fornecedor.
  const marcaOrg = await lerMarcaOrg(adminClient(), orgId);
  const marcaPadrao = marcaOrg.marcaPadrao;
  const marca = marcaParaCriacao(familia as { marca?: string | null; fornecedor?: string | null });

  let token: string | null = null;
  const obterToken = async (): Promise<string | null> => {
    if (token) return token;
    try {
      const conexao = await resolverConexao(adminClient(), orgId, 'mercado_livre');
      if (!conexao) throw new Error('Organização sem conexão com o Mercado Livre');
      token = await getValidAccessTokenConexao(conexao);
    } catch (e) { console.error('token p/ atributos genéricos falhou:', e); }
    return token;
  };

  let atributosMl;
  let atributosFaltantes: string[];
  if (tipo !== 'outro') {
    // Categoria conhecida (linha/fita/botao/cola): caminho curado, sem chamada de rede.
    atributosMl = montarAtributosML(tipo, familia.nome_pai, marca, familia.descricao_pai ?? undefined, marcaPadrao);
    atributosFaltantes = [];
  } else {
    await obterToken();
    const r = await resolverAtributosGenericos(
      categoriaMlId,
      { nome: familia.nome_pai, descricao: familia.descricao_pai ?? undefined, fornecedor: marca },
      {
        lerSchema: (id) => {
          if (!token) return Promise.reject(new Error('sem token p/ ler schema da categoria'));
          return lerSchemaAtributos(token, id);
        },
        llm: (input, alvos) => desempatarAtributosLLM(input, alvos, modeloTexto),
      },
      marcaPadrao,
    );
    atributosMl = r.atributosMl;
    atributosFaltantes = r.faltantes;
  }

  // Kit vinculado (ADR-0151): a contagem real é o kit_multiplicador, não a regex do título. Sem
  // reaplicá-la, "Kit" sem contagem no texto ficaria sem quantidade (emenda ADR-0071) — e um kit
  // nunca deve sair com outra quantidade que não N. Categoria sem "Kit" → 400 da função.
  const n = Number(familia.kit_multiplicador ?? 1);
  if (n > 1) {
    const tok = await obterToken();
    if (!tok) {
      return new Response('Sem conexão com o Mercado Livre para validar o formato Kit desta categoria.', { status: 503, headers: corsHeaders });
    }
    try {
      const schemaKit = await lerSchemaAtributos(tok, categoriaMlId);
      // Emenda ADR-0151 (13/11): em Pack a quantidade é base × N — lida da BASE (mesma org, a família não-kit
      // mais recente do PAI). Sem conseguir ler a base, recusa: assumir N declararia menos conteúdo (36 → 3).
      let unidadesBase: number | undefined;
      const formatoKit = formatoKitDaCategoria(schemaKit);
      if (formatoKit === 'pack' || formatoKit === 'unidades') {
        const { data: bases, error: errBase } = familia.kit_base_codigo_pai
          ? await sb.from('familias').select('atributos_ml').eq('org_id', orgId)
            .eq('codigo_pai', familia.kit_base_codigo_pai).is('kit_multiplicador', null)
            .order('criado_em', { ascending: false }).limit(1)
          : { data: null, error: null };
        if (errBase || !bases?.[0]) {
          return new Response('Não foi possível ler o produto-base do kit para calcular a quantidade do Pack. Tente de novo.', { status: 409, headers: corsHeaders });
        }
        unidadesBase = unidadesPorPack((bases[0].atributos_ml as Parameters<typeof unidadesPorPack>[0] | null) ?? []);
      }
      atributosMl = aplicarKitNosAtributos(schemaKit, atributosMl, n, undefined, unidadesBase);
      // N preencheu a quantidade: o faltante "Kit sem quantidade" do resolver deixa de valer.
      const nomeUnits = schemaKit.find((s) => s.id === 'UNITS_PER_PACK')?.nome;
      atributosFaltantes = atributosFaltantes.filter((f) => f !== nomeUnits);
    } catch (e) {
      return new Response((e as Error).message, { status: (e as { status?: number }).status ?? 500, headers: corsHeaders });
    }
  }

  // ADR-0216 (revisão Codex): categoria nova = schema novo. O Modelo é decidido de novo com o limite da
  // categoria nova (edição do operador da categoria antiga não vale). Kit, UPDATE ou schema não lido →
  // sem Modelo como termos de busca (coluna null: nada de limite velho).
  // undefined = não mexe (kit/UPDATE: a coluna protege a cor nova UP — revisão Codex r4).
  let modeloBusca: ModeloBusca | null | undefined;
  const kit = familia.kit_multiplicador != null || familia.kit_variacao_pedido != null;
  if (!kit && familia.operacao !== 'UPDATE') {
    // Publicando ou CREATE parcial: o Modelo já foi (ou está indo) ao ML e não muda (PARENT_PK).
    let comItem: boolean;
    try { comItem = await temItemNoML(sb, familia.codigo_pai as string); } catch (e) {
      return new Response(`Erro ao conferir anúncio: ${(e as Error).message}`, { status: 500, headers: corsHeaders });
    }
    if (familia.status === 'publicando' || comItem) {
      // Revisão Codex r3: categoria nova com o Modelo velho ou ficha nova num CREATE parcial abriria
      // família diferente no ML. Recusa em vez de misturar.
      return new Response('A categoria não pode mudar: este produto já foi (ou está sendo) enviado ao Mercado Livre.', { status: 409, headers: corsHeaders });
    }
    const tokModelo = await obterToken();
    const schemaModelo = tokModelo ? await lerSchemaAtributos(tokModelo, categoriaMlId).catch(() => null) : null;
    const modelo = await resolverModeloDaFamilia({
      schema: schemaModelo,
      atributos: atributosMl as AtributoML[],
      titulo: (familia.titulo_ml as string | null) ?? familia.nome_pai,
      nome: familia.nome_pai,
      descricao: familia.descricao_pai ?? undefined,
      marcas: [familia.marca as string | null, marcaPadrao],
      anterior: { atributos: (familia.atributos_ml as AtributoML[] | null) ?? null, modeloBusca: (familia.modelo_busca as ModeloBusca | null) ?? null, mesmaCategoria: false },
    }, {
      buscas: () => (tokModelo ? lerBuscasCategoria(tokModelo, categoriaMlId) : Promise.resolve([])),
      llm: modeloBuscaLLM(modeloTexto),
    });
    atributosMl = modelo.atributos;
    // undefined = schema não lido: sem Modelo de busca (nada de limite velho).
    modeloBusca = modelo.modeloBusca ?? null;
  }

  // Condicional (revisão Codex r3): a publicação pode ter reservado a família durante as chamadas acima.
  const { data: gravadas, error: upErr } = await sb
    .from('familias')
    .update({
      categoria_ml_id: categoriaMlId,
      categoria_nome: categoriaNome,
      tipo_aviamento: tipo,
      tipo_origem: 'manual',
      atributos_ml: atributosMl,
      atributos_faltantes: atributosFaltantes,
      atributos_por_foto: null, // ADR-0202: categoria nova = schema novo; o que veio da foto não vale mais.
      ...(modeloBusca !== undefined ? { modelo_busca: modeloBusca } : {}),
    })
    .eq('id', body.familia_id).neq('status', 'publicando').select('id');

  if (!upErr && (gravadas ?? []).length === 0) {
    return new Response('A família entrou em publicação: a categoria não foi trocada.', { status: 409, headers: corsHeaders });
  }
  if (upErr) {
    await auditarOperacaoSuporte(adminClient(), context, { type: 'familia', id: familia.id }, 'failed');
    return new Response(`Erro ao atualizar: ${upErr.message}`, { status: 500, headers: corsHeaders });
  }

  await auditarOperacaoSuporte(adminClient(), context, { type: 'familia', id: familia.id }, 'succeeded');
  return new Response(
    JSON.stringify({ categoria_ml_id: categoriaMlId, categoria_nome: categoriaNome, tipo_aviamento: tipo, atributos_faltantes: atributosFaltantes }),
    { status: 200, headers: { ...corsHeaders, 'content-type': 'application/json' } },
  );
});
