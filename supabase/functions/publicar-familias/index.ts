import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { requireUserOrg } from '../_shared/auth.ts';
import { auditarOperacaoSuporte } from '../_shared/support-audit.ts';
import { adminClient } from '../_shared/supabase.ts';
import {
  enfileirarPublicacoes, garantirFilaSerial, enfileirarPublicacaoCanal,
  type AlvoPublicacao,
} from '../_shared/queue.ts';
import { resolverConexao } from '../_shared/canais/conexao.ts';
import { garantirAnuncioExterno, claimAnuncioExterno } from '../_shared/anuncios/estado.ts';
import { separarCanais } from '../_shared/canais/selecao.ts';
import { resolverSomenteEstoque } from './somente-estoque.ts';
import { decidirSplit } from './decidir-split.ts';
import { formatoPorFamilia } from './formato-legacy.ts';
import { LIMITE_ESTOQUE_ML } from '../_shared/split/capar-estoque.ts';
import { precoCentavos } from '../_shared/preco/grupos.ts';
import { reservarFamilias, mensagemTudoRecusado, type FamiliaRecusada } from './reservar.ts';
import { recusasDoLote } from '../_shared/publicacao/trava-oferta.ts';
import { recusasCategoriaDoLote } from '../_shared/publicacao/trava-categoria.ts';
import { EMBED_MODULOS, kitLigado, versoesKit } from '../_shared/kit-variacao/politica.ts';
import { gravarMessageIds } from './gravar-message-ids.ts';
import { paginarTudo } from '../_shared/pagina.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleOptions();
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  // Gate de auth: membro autenticado da operação (ADR-0047/0056) + org (E7).
  let userId: string, orgId: string;
  let context: Awaited<ReturnType<typeof requireUserOrg>>;
try { ({ userId, orgId } = context = await requireUserOrg(req, { access: 'write' })); }
  catch (resp) { if (resp instanceof Response) return resp; throw resp; }

  const { familia_ids, listing_type_id, canais, somente_estoque_global, somente_estoque_overrides } = await req.json().catch(() => ({}));
  if (!Array.isArray(familia_ids) || familia_ids.length === 0) {
    return new Response('familia_ids obrigatório', { status: 400, headers: corsHeaders });
  }
  const target = { type: 'familia', id: familia_ids[0] as string };
  // Clássico (default) ou Premium; ignora qualquer outro valor.
  const listingType = listing_type_id === 'gold_pro' ? 'gold_pro' : 'gold_special';
  // ADR-0078 F1: escolha "somente estoque" da operação (global) + overrides por família que
  // invertem o global. Sem os campos → default false → comportamento 100% atual (preço propaga).
  const somenteEstoqueGlobal: boolean = somente_estoque_global ?? false;
  const somenteEstoqueOverrides: string[] = somente_estoque_overrides ?? [];
  // Canais a publicar (E6). Default ['mercado_livre'] → chamadas atuais 100% compatíveis.
  const { incluiML, extras: canaisExtras } = separarCanais(canais);

  const admin = adminClient();
  let enfileiradas = 0;
  let loteId: string | null = null;
  const recusadas: FamiliaRecusada[] = [];

  // ─── Caminho ML (intocado — roda quando 'mercado_livre' está entre os canais) ───────────
  if (incluiML) {
    // Trava da oferta (emenda ADR-0196): antes da reserva, para o produto recusado não mudar de status nem subir foto.
    let recusasOferta: FamiliaRecusada[];
    try {
      recusasOferta = await recusasDoLote(admin, orgId, familia_ids, (id) =>
        resolverSomenteEstoque(id, somenteEstoqueGlobal, somenteEstoqueOverrides));
    } catch (e) {
      await auditarOperacaoSuporte(admin, context, target, 'failed');
      return new Response(`Erro ao conferir ofertas: ${(e as Error).message}`, { status: 500, headers: corsHeaders });
    }
    // Trava de categoria no CREATE (ADR-0026, emenda 2026-12-11): categoria fora das sugestões do ML é finalizada.
    let recusasCategoria: FamiliaRecusada[];
    try {
      const ofertaRecusou = new Set(recusasOferta.map((r) => r.familia_id));
      recusasCategoria = await recusasCategoriaDoLote(admin, orgId, familia_ids.filter((id: string) => !ofertaRecusou.has(id)));
    } catch (e) {
      await auditarOperacaoSuporte(admin, context, target, 'failed');
      return new Response(`Erro ao conferir categorias: ${(e as Error).message}`, { status: 500, headers: corsHeaders });
    }
    recusadas.push(...recusasOferta, ...recusasCategoria);
    const reprovadas = new Set([...recusasOferta, ...recusasCategoria].map((r) => r.familia_id));
    const liberadas = (familia_ids as string[]).filter((id) => !reprovadas.has(id));

    // Rodada 3 (17/12): status anterior das famílias, para devolver as reservas se algo falhar antes de enfileirar (o RPC
    // do claim não devolve o status anterior e zera `erro_mensagem`). Falha aqui: nada foi reservado, 500.
    const anteriores = new Map<string, { status: string; erro_mensagem: string | null }>();
    try {
      for (let i = 0; i < liberadas.length; i += 100) {
        const { data, error } = await admin.from('familias').select('id, status, erro_mensagem')
          .eq('org_id', orgId).in('id', liberadas.slice(i, i + 100));
        if (error) throw new Error(error.message);
        for (const r of (data ?? []) as Array<{ id: string; status: string; erro_mensagem: string | null }>) {
          anteriores.set(r.id, { status: r.status, erro_mensagem: r.erro_mensagem });
        }
      }
    } catch (e) {
      await auditarOperacaoSuporte(admin, context, target, 'failed');
      return new Response(`Erro ao ler as famílias: ${(e as Error).message}`, { status: 500, headers: corsHeaders });
    }
    // Reservadas (em 'publicando') que ainda não têm mensagem na fila. Uma falha entre a reserva e o enfileiramento as
    // devolve ao status anterior: sem isso ficariam presas em 'publicando' sem nenhum worker para processá-las.
    const reservadasIds = new Set<string>();
    const enfileiradasIds = new Set<string>();
    const falhaAposReserva = async (mensagem: string): Promise<Response> => {
      const pendentes = [...reservadasIds].filter((id) => !enfileiradasIds.has(id));
      const grupos = new Map<string, { status: string; erro_mensagem: string | null; ids: string[] }>();
      for (const id of pendentes) {
        // Sem leitura do anterior (não deveria acontecer): 'erro' é reenviável e diz o que houve.
        const a = anteriores.get(id) ?? { status: 'erro', erro_mensagem: `Nada foi enviado ao Mercado Livre: ${mensagem}` };
        const chave = `${a.status}\u0000${a.erro_mensagem ?? ''}`;
        (grupos.get(chave) ?? grupos.set(chave, { ...a, ids: [] }).get(chave)!).ids.push(id);
      }
      for (const g of grupos.values()) {
        for (let i = 0; i < g.ids.length; i += 100) {
          const { error } = await admin.from('familias').update({ status: g.status, erro_mensagem: g.erro_mensagem })
            .in('id', g.ids.slice(i, i + 100)).eq('status', 'publicando');
          if (error) console.error('devolver reservas ao status anterior falhou:', error.message);
        }
      }
      await auditarOperacaoSuporte(admin, context, target, 'failed');
      return new Response(mensagem, { status: 500, headers: corsHeaders });
    };

    // Claim CREATE: 'pronto'/'erro', ainda não publicado. Escopo da operação (sem filtro por
    // user.id): qualquer membro publica as famílias selecionadas (ADR-0047/0056).
    // Via RPC (spec reajuste C2): mesmos filtros de antes, sob o lock do produto; produto com
    // reajuste de preço em massa ativo volta em `recusadas`, intocado.
    const { reservadas: novos, recusadas: recC, error: errC } = await reservarFamilias(admin, orgId, liberadas, 'CREATE');
    if (errC) {
      await auditarOperacaoSuporte(admin, context, target, 'failed');
      return new Response(`Erro no claim CREATE: ${errC.message}`, { status: 500, headers: corsHeaders });
    }
    for (const f of novos ?? []) reservadasIds.add(f.id);

    // Claim UPDATE: 'pronto'/'erro', já publicado (tem ml_item_id herdado).
    const { reservadas: updates, recusadas: recU, error: errU } = await reservarFamilias(admin, orgId, liberadas, 'UPDATE');
    if (errU) return await falhaAposReserva(`Erro no claim UPDATE: ${errU.message}`);
    for (const f of updates ?? []) reservadasIds.add(f.id);
    recusadas.push(...recC, ...recU);

    // Serializa as escritas no ML por CONTA de vendedor (ADR-0034): parallelism=1 evita
    // publicações concorrentes que tornam o processamento de foto do ML lento. A fila é keyed
    // pelo dono da família (familias.user_id = conta ML da operação, ADR-0056) — o mesmo id que
    // o worker usa para resolver o token —, não pelo chamador. Publica uma de cada vez.
    const donos = [...new Set([...(novos ?? []), ...(updates ?? [])].map((f) => f.user_id as string))];
    try {
      for (const dono of donos) await garantirFilaSerial(dono);
    } catch (e) {
      return await falhaAposReserva(`Erro ao preparar a fila: ${(e as Error).message}`);
    }

    // Split (ADR-0048 + ADR-0078 F2): >100 cores, OU preços divergentes entre as cores
    // incluídas, OU produto que já tem N partições no ar → worker de split. O resto segue o
    // caminho normal (publish/update), intocado.
    const todas = [...(novos ?? []), ...(updates ?? [])];
    const idsParaEnfileirar = todas.map((f) => f.id);
    const precosPorFamilia = new Map<string, Array<number | null>>();
    // ADR-0167: família com QUALQUER variação de tamanho nunca é Legacy — ver decidir-split.ts.
    const temTamanhoPorFamilia = new Set<string>();
    const somaEstoquePorFamilia = new Map<string, number>();
    const codigosPorFamilia = new Map<string, string[]>();
    let kitNaOrg = false;
    if (idsParaEnfileirar.length > 0) {
      // ADR-0200: `codigo` e o módulo da org (embed, sem consulta nova) para capturar a versão da política do kit.
      // Paginado com ordem estável: o PostgREST corta em 1000 linhas e o split decidiria com dado parcial.
      let vrs;
      try {
        vrs = await paginarTudo((de, ate) => admin.from('variacoes')
          .select(`familia_id, codigo, preco_publicacao, tamanho, estoque, ${EMBED_MODULOS}`)
          .in('familia_id', idsParaEnfileirar).eq('excluida_da_publicacao', false)
          .order('id').range(de, ate));
      } catch (e) {
        return await falhaAposReserva(`Erro ao carregar preços das variações: ${(e as Error).message}`);
      }
      for (const v of vrs) {
        (precosPorFamilia.get(v.familia_id) ?? precosPorFamilia.set(v.familia_id, []).get(v.familia_id)!)
          .push(precoCentavos(v.preco_publicacao));
        if (v.tamanho) temTamanhoPorFamilia.add(v.familia_id);
        somaEstoquePorFamilia.set(v.familia_id, (somaEstoquePorFamilia.get(v.familia_id) ?? 0) + Math.max(0, v.estoque ?? 0));
        (codigosPorFamilia.get(v.familia_id) ?? codigosPorFamilia.set(v.familia_id, []).get(v.familia_id)!).push(v.codigo);
        if (kitLigado(v)) kitNaOrg = true;
      }
    }
    // ADR-0200: versão da política de cada SKU de kit do CREATE, comparada pela publicação sob a exclusão.
    let versoes: Record<string, number> = {};
    try {
      const codigosNovos = (novos ?? []).flatMap((f) => codigosPorFamilia.get(f.id as string) ?? []);
      versoes = await versoesKit(admin, orgId, codigosNovos, kitNaOrg);
    } catch (e) {
      return await falhaAposReserva(`Erro ao ler a política do kit: ${(e as Error).message}`);
    }
    const versoesDaFamilia = (familiaId: string) => {
      const doKit = (codigosPorFamilia.get(familiaId) ?? []).filter((c) => c in versoes);
      return doKit.length > 0 ? { versoes_kit: Object.fromEntries(doKit.map((c) => [c, versoes[c]])) } : {};
    };
    const paiPorFamilia = new Map(todas.map((f) => [f.id as string, f.codigo_pai as string]));
    const particoesPorPai = new Map<string, number>();
    if (todas.length > 0) {
      let parts;
      try {
        parts = await paginarTudo((de, ate) => admin.from('anuncios_externos')
          .select('codigo_pai, particao')
          .eq('org_id', orgId).eq('canal', 'mercado_livre')
          .in('codigo_pai', [...new Set(paiPorFamilia.values())])
          .order('id').range(de, ate));
      } catch (e) {
        return await falhaAposReserva(`Erro ao carregar partições existentes: ${(e as Error).message}`);
      }
      for (const p of parts) {
        particoesPorPai.set(p.codigo_pai, (particoesPorPai.get(p.codigo_pai) ?? 0) + 1);
      }
    }
    // ADR-0160: quais pais já vivem no modelo User Products (têm itens técnicos por SKU). Sob UP
    // cada cor é um item ML próprio, então preço divergente NÃO exige dividir o anúncio.
    // Sinal estrutural, não o cache de formato por categoria: o cache diria "esta categoria é UP"
    // mesmo para uma família Legacy que o ML ainda não migrou — e aí o worker Legacy a barraria.
    const paisUP = new Set<string>();
    if (todas.length > 0) {
      // Fail-closed: sem saber quem é UP, tratar todos como Legacy manteria o comportamento
      // anterior (split), que é conservador — mas silenciosamente. Erro de query é erro.
      let itensUP;
      try {
        itensUP = await paginarTudo((de, ate) => admin.from('anuncios_externos')
          .select('codigo_pai, anuncios_externos_itens!inner(id)')
          .eq('org_id', orgId).eq('canal', 'mercado_livre')
          .in('codigo_pai', [...new Set(paiPorFamilia.values())])
          .order('id').range(de, ate));
      } catch (e) {
        return await falhaAposReserva(`Erro ao carregar itens User Products: ${(e as Error).message}`);
      }
      for (const r of itensUP) paisUP.add(r.codigo_pai as string);
    }
    // ADR-0160 (emenda 2026-11-09): o cache de formato é lido só no CREATE (`novos`). Categoria
    // `user_products` conhecida → `ehUP`: preço divergente vai à saga (`publish`), não ao split.
    // ADR-0195: CREATE acima do teto só divide com formato `legacy` confirmado. Sem isso segue o
    // `publish`: o split não tem a saga UP, e o publish avisa se sair cortado.
    const idsNovos = (novos ?? []).map((f) => f.id as string);
    const formatos = await formatoPorFamilia(admin, orgId, idsNovos);
    const acimaDoTeto = idsNovos.filter((id) => (somaEstoquePorFamilia.get(id) ?? 0) > LIMITE_ESTOQUE_ML);
    const formatoLegacy = new Set(acimaDoTeto.filter((id) => formatos.get(id) === 'legacy'));
    const ehSplit = (familiaId: string, somenteEstoque = false, somaEstoqueCreate?: number, categoriaUP = false) => {
      const precos = precosPorFamilia.get(familiaId) ?? [];
      const pai = paiPorFamilia.get(familiaId) ?? '';
      return decidirSplit({
        qtdCores: precos.length,
        precosCentavos: precos,
        qtdParticoes: particoesPorPai.get(pai) ?? 0,
        ehUP: paisUP.has(pai) || categoriaUP,
        temTamanho: temTamanhoPorFamilia.has(familiaId),
        somenteEstoque,
        somaEstoqueCreate,
      });
    };

    // Um batch por (dono, alvo) em vez de 1 publish por família em loop. Lote #45: o loop
    // sequencial morreu no meio com 126 famílias — 68 enfileiradas, 58 presas em 'publicando'
    // sem mensagem, invisíveis (não são 'erro', então o "Reenviar" nem as enxergava).
    const aEnfileirar = [
      ...(novos ?? []).map((f) => ({
        f,
        alvo: (ehSplit(f.id, false, formatoLegacy.has(f.id) ? somaEstoquePorFamilia.get(f.id) : undefined,
          formatos.get(f.id as string) === 'user_products')
          ? 'split' : 'publish') as AlvoPublicacao,
        job: { familia_id: f.id as string, lote_id: f.lote_id as string, listing_type_id: listingType, ...versoesDaFamilia(f.id as string) },
      })),
      ...(updates ?? []).map((f) => {
        // ADR-0078 F1: propaga a escolha "somente estoque" resolvida por família (global±override).
        const somenteEstoque = resolverSomenteEstoque(f.id, somenteEstoqueGlobal, somenteEstoqueOverrides);
        const ehS = ehSplit(f.id, somenteEstoque);
        return {
          f,
          alvo: (ehS ? 'split' : 'update') as AlvoPublicacao,
          job: ehS
            ? { familia_id: f.id as string, lote_id: f.lote_id as string, listing_type_id: listingType, somenteEstoque }
            : { familia_id: f.id as string, lote_id: f.lote_id as string, somenteEstoque },
        };
      }),
    ];

    // Uma fila serial por dono (ADR-0056: familias.user_id = conta ML), então agrupa por dono.
    const porDono = new Map<string, typeof aEnfileirar>();
    for (const it of aEnfileirar) {
      const dono = it.f.user_id as string;
      if (!porDono.has(dono)) porDono.set(dono, []);
      porDono.get(dono)!.push(it);
    }

    // Gravação dos ids termina depois da resposta (o EdgeRuntime segura a instância). Registrada assim
    // que começa: um `throw` de outro dono mais adiante não a descarta. Fora do runtime (testes), espera no fim.
    const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
    const gravacoes: Promise<void>[] = [];
    for (const [dono, itens] of porDono) {
      let messageIds: string[];
      try {
        messageIds = await enfileirarPublicacoes(itens.map(({ job, alvo }) => ({ job, alvo })), dono);
      } catch (e) {
        // Sem isto a família fica presa em 'publicando' para sempre: nenhum worker a processa
        // e `reprocessar-familia` (o "Reenviar" da UI) só alcança status 'erro'. Marca só as que
        // NÃO chegaram a ter mensagem — um bloco anterior pode já ter publicado de verdade.
        const enfileirados = new Set(
          ((e as Error & { enfileirados?: { job: { familia_id: string } }[] }).enfileirados ?? [])
            .map((x) => x.job.familia_id),
        );
        for (const id of enfileirados) enfileiradasIds.add(id);
        const orfas = itens.filter((it) => !enfileirados.has(it.f.id as string)).map((it) => it.f.id as string);
        if (orfas.length > 0) {
          await admin.from('familias')
            .update({ status: 'erro', erro_mensagem: `Falha ao enfileirar: ${(e as Error).message}` })
            .in('id', orfas)
            .eq('status', 'publicando');
        }
        // Rodada 3 (17/12): as dos donos seguintes também não têm mensagem — voltam ao status anterior.
        return await falhaAposReserva(`Falha ao enfileirar: ${(e as Error).message}`);
      }
      // Sem await: o código da mensagem é só diagnóstico e não pode segurar a resposta nem o lote.
      const gravacao = gravarMessageIds(itens.map((it, i) => ({ id: it.f.id as string, messageId: messageIds[i] })), async (id, messageId) => {
        const { error } = await admin.from('familias').update({ qstash_message_id: messageId }).eq('id', id);
        if (error) throw new Error(error.message);
      });
      if (runtime) runtime.waitUntil(gravacao); else gravacoes.push(gravacao);
      for (const it of itens) {
        loteId = it.f.lote_id as string;
        enfileiradas++;
        enfileiradasIds.add(it.f.id as string);
      }
    }
    if (loteId) {
      await admin.from('lotes').update({ status: 'publicando' }).eq('id', loteId);
    }
    await Promise.all(gravacoes);
  }

  // ─── Fan-out dos canais ≠ ML (E6/ADR-0061): cada (família, canal) tem claim próprio na
  //     linha de anuncios_externos; falha de um canal nunca toca outro nem o fluxo ML. ─────
  const porCanal: Record<string, number> = {};
  const canaisIgnorados: string[] = [];
  if (canaisExtras.length > 0) {
    // Elegibilidade por canal é do claim da linha do canal, não do familias.status: carrega
    // TODAS as famílias pedidas (codigo_pai é a identidade por canal).
    const { data: familiasAlvo } = await admin.from('familias')
      .select('id, lote_id, codigo_pai').in('id', familia_ids).eq('org_id', orgId);
    for (const canal of canaisExtras) {
      const conexao = await resolverConexao(admin, orgId, canal);
      if (!conexao) { canaisIgnorados.push(canal); continue; } // org não conectou o canal
      for (const familia of familiasAlvo ?? []) {
        await garantirAnuncioExterno(admin, { orgId, userId, canal, codigoPai: familia.codigo_pai as string });
        const claim = await claimAnuncioExterno(admin, { orgId, canal, codigoPai: familia.codigo_pai as string });
        if (!claim) continue; // já publicando/publicado nesse canal (idempotência)
        const messageId = await enfileirarPublicacaoCanal(
          { familia_id: familia.id as string, lote_id: familia.lote_id as string, canal }, orgId,
        );
        await admin.from('anuncios_externos').update({ qstash_message_id: messageId })
          .eq('org_id', orgId).eq('canal', canal).eq('codigo_pai', familia.codigo_pai as string).eq('particao', 0);
        porCanal[canal] = (porCanal[canal] ?? 0) + 1;
        enfileiradas++;
      }
    }
  }

  const tudoRecusado = mensagemTudoRecusado(enfileiradas, recusadas);
  if (tudoRecusado) {
    await auditarOperacaoSuporte(admin, context, target, 'denied');
    return new Response(tudoRecusado, { status: 409, headers: corsHeaders });
  }

  await auditarOperacaoSuporte(admin, context, target, 'succeeded');
  return new Response(JSON.stringify({ enfileiradas, porCanal, canaisIgnorados, recusadas }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
