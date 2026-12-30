// E6b (ADR-0094, D-12): rede de segurança do PUSH — não do WEBHOOK.
//
// ESCOPO DELIBERADAMENTE ESTREITO: só re-empurra produtos que TÊM movimento no ledger
// (outbox pendente ou movimento recente). Um re-push "preventivo" de produto SEM
// movimento seria ativamente perigoso: webhook perdido significa que a venda nunca
// baixou e o saldo local está ALTO DEMAIS; empurrar esse saldo para todos os canais
// — inclusive aquele onde a venda ocorreu — RESTAURARIA unidades já vendidas e
// ampliaria o oversell. Recuperar webhook perdido exige importar o pedido faltante e
// aplicar a baixa; isso NÃO existe hoje e está registrado como fora de escopo.
import { corsHeaders, handleOptions } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { verificarAssinatura, enfileirarSincronizacaoEstoque, enfileirarSaga, enfileirarReposicao } from '../_shared/queue.ts';
import { dispararReposicaoDiaria } from '../_shared/kit-variacao/reposicao.ts';
import { paginarTudo } from '../_shared/pagina.ts';
import { filtroNotIn, listarOrgsArquivadas } from '../_shared/orgs-arquivadas.ts';
import { lerPushPendente, despacharPushPendente } from '../_shared/estoque/baixa.ts';
import { despacharPushReservas } from '../_shared/estoque/reserva-full.ts';
import {
  alertarPublicacoesParadas, conferirAtivacoesPendentes, retomarTransferenciasParadas, triarParticipantes,
} from './transferencias.ts';
import { alvosDoReenvio, lerProdutosComCaso, produtosComCaso, type CasoAberto } from './reenvio.ts';
import { resolverConexaoEstrita } from '../_shared/canais/conexao.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { lerOferta } from '../_shared/kit-variacao/ml-oferta.ts';
import { notificarCategoria } from '../_shared/notificacoes/config.ts';
import { avisarKitsZeradosDasOrgs } from '../_shared/kit-variacao/venda.ts';
import { avisarKitsEncerradosDasOrgs } from '../_shared/kit-variacao/encerrar.ts';
import { avisarFinsPendentes } from '../_shared/kit-variacao/aviso-fim.ts';

/** Teto operacional por execução: 5 páginas × 200 = 1.000 movimentos por org. */
const MAX_PAGINAS = 5;
const TAMANHO_PAGINA = 200;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return handleOptions();
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: corsHeaders });

  const body = await req.text();
  if (!(await verificarAssinatura(req, body))) {
    return new Response('Invalid signature', { status: 401, headers: corsHeaders });
  }

  const admin = adminClient();
  const desde = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  // ADR-0175: org arquivada fica fora das duas consultas (antes de paginar).
  const arquivadas = filtroNotIn(await listarOrgsArquivadas(admin));

  // PAGINAÇÃO OBRIGATÓRIA: o PostgREST trunca em ~1000 linhas. Sem isto a
  // reconciliação ignoraria movimentos em silêncio.

  // (a) Produtos com movimento nas últimas 24h.
  const movs = await paginarTudo<{ org_id: string; codigo_pai: string }>(
    (de, ate) => {
      let q = admin.from('estoque_movimentos')
        .select('org_id, codigo_pai').gte('criado_em', desde).neq('codigo_pai', '');
      if (arquivadas) q = q.not('org_id', 'in', arquivadas);
      return q.range(de, ate);
    },
  );

  // (b) Outbox: movimento aplicado cujo push nunca foi entregue, de qualquer idade.
  const pendentes = await paginarTudo<{ org_id: string; codigo_pai: string }>(
    (de, ate) => {
      let q = admin.from('estoque_movimentos')
        .select('org_id, codigo_pai')
        .is('push_enfileirado_em', null).neq('codigo_pai', '');
      if (arquivadas) q = q.not('org_id', 'in', arquivadas);
      return q.range(de, ate);
    },
  );

  // 1) OUTBOX: drena pelo MESMO dispatcher do sync-venda, para que a intenção de
  //    propagação venha do movimento e o `push_enfileirado_em` seja de fato marcado.
  const orgsComPendencia = new Set(pendentes.map((m) => m.org_id));
  let drenados = 0;
  for (const orgId of orgsComPendencia) {
    try {
      // Drena em páginas, mas PARA no primeiro sinal de falha ou de não-progresso.
      // Sem isso, uma falha persistente faria o laço reler os mesmos pendentes e
      // repetir a chamada remota N vezes na mesma execução.
      for (let volta = 0; volta < MAX_PAGINAS; volta++) {
        const pagina = await lerPushPendente(admin, orgId, TAMANHO_PAGINA);
        if (pagina.length === 0) break;
        const r = await despacharPushPendente(admin, orgId, pagina, enfileirarSincronizacaoEstoque);
        drenados += r.marcados;
        if (r.falhas > 0 || r.marcados === 0) {
          console.error('reconciliar_outbox_interrompido', { orgId, ...r });
          break;
        }
        // Teto atingido com a página ainda cheia: sobrou backlog. Logar em vez de
        // truncar em silêncio.
        if (volta === MAX_PAGINAS - 1 && pagina.length === TAMANHO_PAGINA) {
          console.warn('reconciliar_outbox_backlog', { orgId, teto: MAX_PAGINAS * TAMANHO_PAGINA });
        }
      }
    } catch (e) {
      console.error('reconciliar_outbox_falhou', orgId, e);   // uma org nunca bloqueia outra
    }
  }

  // 2) Re-push dos produtos com movimento recente JÁ DESPACHADO. Cobre o caso em que o
  //    job foi enfileirado mas o push falhou em definitivo no canal. O saldo aqui é
  //    fresco — houve movimento —, então empurrar para todos os canais é seguro.
  //    Pendentes ficam FORA: já foram tratados no passo 1 com a intenção correta.
  //    ADR-0234: produto com diferença de estoque aberta também fica fora; sem ler os casos, não reenvia nada.
  //    Exceção: caso não avisado e sem leitura nas últimas 13 h não segura o reenvio (ver reenvio.ts).
  const chavesPendentes = new Set(pendentes.map((m) => `${m.org_id}|${m.codigo_pai}`));
  let casos: (CasoAberto & { saldo_local: number; saldo_ml: number })[] = [];
  const comCaso = await lerProdutosComCaso(async () => casos = await paginarTudo<typeof casos[number]>(
    (de, ate) => admin.from('estoque_divergencias')
      .select('org_id, codigo_pai, avisada_em, ultima_rodada, saldo_local, saldo_ml')
      .is('resolvida_em', null).order('id').range(de, ate),
  ), new Date());
  const alvos = comCaso ? alvosDoReenvio(movs, chavesPendentes, comCaso) : [];

  // ADR-0236: reserva para o Full que mudou e cujo envio não foi enfileirado ou não foi confirmado. Sem ler os casos, só o primeiro.
  // ML acima da casa não segura: é a própria reserva que não chegou, e o envio só diminui a venda.
  const reservasFull = await despacharPushReservas(admin, enfileirarSincronizacaoEstoque, {
    foraOrgs: arquivadas, naoAplicados: comCaso !== null, comCaso: produtosComCaso(casos.filter((c) => c.saldo_ml < c.saldo_local), new Date()),
  }).catch((e) => { console.error('reconciliar_reservas_full_falhou', e); return null; });

  let enfileirados = 0;
  for (const chave of alvos) {
    const [orgId, codigoPai] = chave.split('|');
    try {
      // ADR-0200: SKU de kit com variação sai do reempurrão sem abrir transferência (a saga é o push dele).
      await enfileirarSincronizacaoEstoque(
        { org_id: orgId, codigo_pai: codigoPai, canal_origem: null, sem_transferencia_kit: true }, orgId,
      );
      enfileirados++;
    } catch (e) {
      console.error('reconciliar_estoque_enfileirar_falhou', orgId, codigoPai, e);
    }
  }

  // 3) ADR-0200: kit com variação. Transferência parada volta para a fila; todo SKU participante tem o
  //    saldo comparado com o ML (só leitura) e a diferença vira transferência `entrada`; publicação que
  //    segura a exclusão sem confirmação gera alerta.
  const alertar = async (orgId: string, texto: string, chave?: string) => {
    await notificarCategoria(admin, orgId, 'estoque', texto, chave ? { chave } : undefined);
  };
  const tokens = new Map<string, Promise<string>>();
  const token = (orgId: string) => {
    if (!tokens.has(orgId)) {
      tokens.set(orgId, (async () => {
        const cx = await resolverConexaoEstrita(admin, orgId, 'mercado_livre');
        if (!cx) throw new Error('org sem conexão com o Mercado Livre');
        return await getValidAccessTokenConexao(cx);
      })());
    }
    return tokens.get(orgId)!;
  };
  let transferencias = 0;
  let triadas = 0;
  let publicacoesParadas = 0;
  try {
    transferencias = await retomarTransferenciasParadas(admin, enfileirarSaga);
  } catch (e) {
    console.error('reconciliar_transferencias_falhou', e);
  }
  try {
    triadas = await triarParticipantes({
      admin, enfileirarSaga, alertar,
      lerOfertaResumo: async (orgId, upId, itemIds) => {
        const o = await lerOferta(await token(orgId), upId, itemIds);
        return { quantidade: o.quantidade, temFull: o.temFull };
      },
    });
  } catch (e) {
    console.error('reconciliar_kit_triagem_falhou', e);
  }
  try {
    publicacoesParadas = await alertarPublicacoesParadas(admin, alertar);
  } catch (e) {
    console.error('reconciliar_kit_publicacoes_falhou', e);
  }
  await conferirAtivacoesPendentes(admin, {
    token,
    alertar,
  }).catch((e) => console.error('reconciliar_kit_ativacoes_falhou', e));
  // ADR-0200 (Task 8): aviso de kit zerado que não saiu (envio falhou ou nenhuma venda nova desde então).
  const avisosKit = await avisarKitsZeradosDasOrgs(admin, { notificar: notificarCategoria })
    .catch((e) => { console.error('reconciliar_kit_avisos_zerado_falhou', e); return 0; });
  // Emenda "Encerrar kit": conclusão e saldo preso em kit encerrado que não foram avisados.
  await avisarKitsEncerradosDasOrgs(admin, notificarCategoria)
    .catch((e) => console.error('reconciliar_kit_avisos_encerrado_falhou', e));
  // ADR-0200 (adendo 08/11): aviso de fim de montagem/desmontagem/reposição que não saiu na hora.
  const avisosFimKit = await avisarFinsPendentes(admin, notificarCategoria)
    .catch((e) => { console.error('reconciliar_kit_avisos_fim_falhou', e); return 0; });
  // ADR-0200 (Task 14): rede da reposição automática (gatilho perdido, pausa da automação a desfazer).
  const reposicoesKit = await dispararReposicaoDiaria(admin, enfileirarReposicao)
    .catch((e) => { console.error('reconciliar_kit_reposicao_falhou', e); return 0; });

  return new Response(
    JSON.stringify({ ok: true, drenados, reservasFull, enfileirados, avaliados: alvos.length, comCaso: comCaso?.size ?? null, transferencias, triadas, publicacoesParadas, avisosKit, avisosFimKit, reposicoesKit }),
    { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  );
});
