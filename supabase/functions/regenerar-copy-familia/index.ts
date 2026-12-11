import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { userClient } from '../_shared/supabase.ts';
import { adminClient } from '../_shared/supabase.ts';
import { requireUserOrg } from '../_shared/auth.ts';
import { auditarOperacaoSuporte } from '../_shared/support-audit.ts';
import { gerarCopy } from '../_shared/ai/copywriter.ts';
import { diagnosticarTitulo, type DescarteTitulo } from '../_shared/ai/titulo-pos.ts';
import { tituloBeleza } from '../_shared/ai/titulo-beleza.ts';
import { TituloInviavelError, mensagemTituloInviavel } from '../_shared/ai/titulo-montar.ts';
import { posProcessarDescricao, tamanhosDaGradeCopy } from '../_shared/ai/copywriter-prompt.ts';
import { resolverModeloTexto } from '../_shared/ai/modelos.ts';
import { ehCorIndefinida } from '../_shared/cor/indefinida.ts';
import { coresCandidatas, decidirCorBeleza, ehRamoBeleza, trocarEmojiIntroBeleza } from '../_shared/cor/decisao-beleza.ts';
import { categoriaAceitaCor } from '../_shared/cor/sem-atributo.ts';
import { ehFamiliaDeKit } from '../_shared/kit-variacao/familia-kit.ts';
import { resolverConexao } from '../_shared/canais/conexao.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { ehCategoriaMlValida, lerSchemaAtributos, type AtributoSchema } from '../_shared/categoria/schema.ts';
import { comPrazo, lerRaizCategoria } from '../_shared/categoria/raiz.ts';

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
  let context;
  try { context = await requireUserOrg(req, { access: 'write' }); }
  catch (response) { if (response instanceof Response) return response; throw response; }

  let body: { familia_id?: string };
  try { body = await req.json(); } catch { return new Response('Bad JSON', { status: 400, headers: corsHeaders }); }
  if (!body.familia_id) {
    return new Response('familia_id obrigatório', { status: 400, headers: corsHeaders });
  }

  // Operação compartilhada (ADR-0047/0056): qualquer membro regenera a copy de qualquer
  // família; a RLS is_membro_operacao já restringe à operação. Sem filtro por user.id.
  const { data: familia, error } = await sb
    .from('familias')
    // fornecedor entra só para o mapa de marcas corrigir a grafia (ADR-0099) — sem ele a
    // regeneração perde em silêncio a correção que a publicação original tinha (ex.: "Bufalo" no
    // lugar de "Búfalo").
    // `variacoes.nome` alimenta o eixo de variação (ADR-0115). Sem ele a regeneração cairia no
    // caminho de cor e desfaria, em silêncio, a lista de estampas que a publicação original tinha.
    // categoria/operação/kit e `cor_origem`: veto de cor em Beleza (emenda ADR-0044 2026-12-02).
    .select('id, org_id, nome_pai, descricao_pai, unidade, fornecedor, genero, categoria_ml_id, operacao, kit_multiplicador, kit_variacao_pedido, variacoes(codigo, nome, cor, cor_origem, preco, tamanho, excluida_da_publicacao)')
    .eq('id', body.familia_id)
    .eq('org_id', context.orgId)
    .maybeSingle();

  if (error || !familia) {
    return new Response(`Família não encontrada: ${error?.message ?? ''}`, { status: 404, headers: corsHeaders });
  }

  try {
    const modeloTexto = await resolverModeloTexto(sb, familia.org_id as string);
    const variacoes = (familia.variacoes ?? []).map((v: Record<string, unknown>) => ({
      codigo: String(v.codigo ?? ''),
      cor: typeof v.cor === 'string' ? v.cor : null,
      preco: Number(v.preco ?? 0),
      nome: typeof v.nome === 'string' ? v.nome : null,
      // ADR-0183: sem tamanho a regeneração desfaria o template de grade.
      tamanho: typeof v.tamanho === 'string' ? v.tamanho : null,
      excluida_da_publicacao: v.excluida_da_publicacao === true,
    }));

    // Cor única → crava a cor no título (anti-duplicado do ML, ADR-0044).
    // DadosFonteTitulo.cores é documentado como "cores REAIS (sem 'Outra' nem placeholder)" —
    // filtra aqui na origem, defesa em profundidade além da trava interna do guard.
    const coresUnicas = [...new Set(variacoes.map((v) => v.cor).filter((c): c is string => !!c && !ehCorIndefinida(c)))];

    // Emenda ADR-0044 (2026-12-02): Beleza sem atributo de cor → a cor não é cravada no título.
    // Schema+raiz são lidos sempre que há categoria válida e conexão, exceto em kit (também alimenta
    // o título de cosmético, ADR-0213). Tudo cabe em 4 s; falha ou atraso → caminho de hoje, sem veto.
    // A regeneração nunca escreve em `variacoes`.
    const neutra = { coresVetadas: [] as string[], descartarCampo: false };
    const origens = (familia.variacoes ?? []).map((v: Record<string, unknown>) => ({
      cor: typeof v.cor === 'string' ? v.cor : null,
      cor_origem: typeof v.cor_origem === 'string' ? v.cor_origem : null,
    }));
    const kit = ehFamiliaDeKit(familia);
    const candidatas = kit ? [] : coresCandidatas(coresUnicas, variacoes, familia.nome_pai);
    const categoriaId = familia.categoria_ml_id as string | null;
    // Fase 2 (ADR-0213): a mesma leitura serve o título de cosmético, com ou sem cor candidata.
    const semLeitura = { schema: [] as AtributoSchema[], raizId: null as string | null };
    const { schema: schemaCor, raizId } = kit || !ehCategoriaMlValida(categoriaId) ? semLeitura : await comPrazo((async () => {
      const conexao = await resolverConexao(adminClient(), context.orgId, 'mercado_livre');
      if (!conexao) return semLeitura;
      const token = await getValidAccessTokenConexao(conexao);
      const schema = await lerSchemaAtributos(token, categoriaId!);
      return { schema, raizId: schema.length && !categoriaAceitaCor(schema) ? await lerRaizCategoria(categoriaId!) : null };
    })(), 4000, semLeitura);
    const decisao = !candidatas.length ? neutra
      : decidirCorBeleza({ schema: schemaCor, raizId, operacao: familia.operacao as string | null, candidatas, variacoes: origens });
    // Copy e descrição sem a cor que o campo ainda guarda (só família de 1 variação, cor do texto).
    const variacoesTexto = decisao.coresVetadas.length && origens.length === 1 && origens[0].cor_origem === 'descricao'
      ? variacoes.map((v) => ({ ...v, cor: null }))
      : variacoes;

    const result = await gerarCopy({
      nome: familia.nome_pai,
      descricao_detalhado: familia.descricao_pai ?? '',
      unidade: (familia.unidade as string | null) ?? null,
      variacoes: variacoesTexto,
      genero: (familia.genero as string | null) ?? null,
    }, modeloTexto);
    // TituloInviavelError significa que produto+medida+cor obrigatórios não cabem em 60 chars.
    // Aqui há resposta HTTP direta ao operador, então devolve 422 acionável em vez de 500 cru.
    let tituloFinal: string;
    // ADR-0116 — mesmo diagnóstico do process-familia. A regeneração é justamente onde o
    // operador testa alternativas de copy, então é onde saber o que o pipeline descartou mais
    // ajuda a explicar um resultado inesperado.
    let tituloDescartes: DescarteTitulo[] = [];
    const grade = tamanhosDaGradeCopy(variacoes) !== null;
    // Grade fica fora do ramo inteiro (título E emoji 🧴): mesmo recorte nos dois.
    const ramoBeleza = ehRamoBeleza(schemaCor, raizId) && !grade;
    const tituloRamo = ramoBeleza
      ? tituloBeleza(familia.nome_pai, { descricaoPai: familia.descricao_pai ?? '', produto: result.titulo_slots.produto, medida: result.titulo_slots.medida })
      : null;
    try {
      if (tituloRamo !== null) {
        tituloFinal = tituloRamo;
        tituloDescartes = [];
      } else {
      const diagnostico = diagnosticarTitulo(result.titulo_slots, {
        nomePai: familia.nome_pai,
        descricaoPai: familia.descricao_pai ?? '',
        tipoProdutoBusca: result.tipo_produto_busca,
        cores: coresUnicas,
        coresVetadas: decisao.coresVetadas,
        fornecedor: (familia.fornecedor as string | null) ?? null,
        // ADR-0099 (emenda 11/12): o código REF fica na variação, nunca no título.
        // Só publicáveis; nome vazio fica como '' (sem evidência quebra a unanimidade).
        nomesVariacoes: variacoes.filter((v) => !v.excluida_da_publicacao).map((v) => v.nome ?? ''),
        grade,
        genero: (familia.genero as string | null) ?? null,
      });
      tituloFinal = diagnostico.titulo;
      tituloDescartes = diagnostico.descartes;
      }
    } catch (e) {
      if (e instanceof TituloInviavelError) {
        return new Response(mensagemTituloInviavel(e), { status: 422, headers: corsHeaders });
      }
      throw e;
    }
    // Sem limpeza de seção aqui: a variação vetada já foi a gerarCopy com cor null, e o prompt
    // sem cor proíbe a seção "🎨" (copywriter-prompt.ts, montarUserPrompt). Plano Fable 2026-12-03.
    const descricaoPos = posProcessarDescricao(result.descricao, familia.nome_pai, familia.descricao_pai ?? '', variacoesTexto, familia.genero as string | null);
    const descricaoFinal = ramoBeleza ? trocarEmojiIntroBeleza(descricaoPos) : descricaoPos;

    const { error: upErr } = await sb
      .from('familias')
      .update({
        titulo_ml: tituloFinal,
        titulo_descartes: tituloDescartes,
        descricao_ml: descricaoFinal,
        tokens_input: result.tokens_input,
        tokens_output: result.tokens_output,
        custo_centavos: result.custo_centavos,
        titulo_editado_pelo_operador: false,
        descricao_editada_pelo_operador: false,
      })
      .eq('id', body.familia_id);

    if (upErr) {
      await auditarOperacaoSuporte(adminClient(), context, { type: 'familia', id: body.familia_id }, 'failed');
      return new Response(`Erro ao atualizar: ${upErr.message}`, { status: 500, headers: corsHeaders });
    }
    await auditarOperacaoSuporte(adminClient(), context, { type: 'familia', id: body.familia_id }, 'succeeded');

    return new Response(
      JSON.stringify({
        titulo: tituloFinal,
        descricao: descricaoFinal,
        custo_centavos: result.custo_centavos,
      }),
      { status: 200, headers: { ...corsHeaders, 'content-type': 'application/json' } },
    );
  } catch (e) {
    return new Response(`Erro IA: ${(e as Error).message}`, { status: 500, headers: corsHeaders });
  }
});
