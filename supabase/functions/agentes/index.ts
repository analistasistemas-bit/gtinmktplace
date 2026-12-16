// Acesso de agentes (ADR-0210, fatia 1): servidor MCP público (verify_jwt=false) autenticado por chave de agente.
// Roda com service role, então a RLS não isola nada aqui: TODA dep é fechada no `orgId` que `autenticar` devolveu.
// Só montagem: HTTP em `_shared/agentes/http.ts`, protocolo em `mcp.ts`, regra em `margens.ts`, banco em
// `deps-banco.ts`. Conexão ML e token são preguiçosos e memorizados por requisição (nunca no escopo do módulo):
// alvo inexistente, cursor/preço inválido, sem alíquota ou cota esgotada não renovam token nem tocam o ML.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { adminClient } from '../_shared/supabase.ts';
import { resolverConexaoEstrita } from '../_shared/canais/conexao.ts';
import { getValidAccessTokenConexao } from '../_shared/ml/token.ts';
import { criarLeitorPreco } from '../_shared/ml/preco-comprador.ts';
import { caminhoMultiget, comoEnvelopeAntigo } from '../_shared/ml/multiget.ts';
import { buscarItensML, criarGetJson, type GetJson } from '../_shared/promocoes/ml.ts';
import { carregarCadastro, criarTarifaEm, lerAliquotas } from '../_shared/promocoes/deps.ts';
import type { QueryTarifa } from '../_shared/promocoes/sincronizar.ts';
import type { Tarifa } from '../_shared/promocoes/tipos.ts';
import { autenticarAgente } from '../_shared/agentes/auth-agente.ts';
import { comDiagnostico } from '../_shared/agentes/diagnostico-tarifa.ts';
import { reservarLeituras, reservarPedidoPreco, reservarRecalculoVendas, reservarTarifas } from '../_shared/agentes/limite.ts';
import { permissoesEfetivas } from '../_shared/agentes/credencial.ts';
import { cacheVendas, type DepsVendas, diaDeOntem, GRAVAR, LIBERAR, meuDia, vendas } from '../_shared/agentes/vendas.ts';
import { adsAbaixoDoMinimo, adsAnuncio, adsPeriodo, type DepsAds, PRAZO_ADS_MS } from '../_shared/agentes/ads.ts';
import { estoqueAcabando, estoqueProduto, estoqueReposicao, estoqueValor } from '../_shared/agentes/estoque.ts';
import { VolumeAcimaDoLimite } from '../_shared/platform-admin/metrics-repository.ts';
import { exigirModulo } from '../_shared/produto/modulo.ts';
import { lerDados } from '../_shared/reposicao/dados.ts';
import { calcularReposicao } from '../_shared/reposicao/calculo.ts';
import { diaBrt } from '../_shared/notificacoes/gerencial/janelas.ts';
import { comPrazo, lerSaldos, lerUltimaVenda, lerUnidades30, PRAZO_ESTOQUE_MS } from '../_shared/agentes/estoque-io.ts';
import { redisEvalInteiro, redisGet, redisSetNX } from '../_shared/redis/client.ts';
import { lerSecoesResumo } from '../_shared/notificacoes/gerencial/resumo-io.ts';
import { consultarHoje, consultarMes } from '../_shared/notificacoes/gerencial/consultas.ts';
import { avisarDono, registrarRecusa } from '../_shared/agentes/recusas.ts';
import { soDoVendedor } from '../_shared/agentes/so-do-vendedor.ts';
import { compararPrecos, type DepsMargens, margemDoAlvo, margensDoCatalogo, simularMargem } from '../_shared/agentes/margens.ts';
import { type Ferramentas, ipDoCliente, tratarMcp } from '../_shared/agentes/mcp.ts';
import { consultarPedidos, prepararPedido } from '../_shared/agentes/pedido-preco.ts';
import { comPedido, criarDepsPedido, SemConexaoML } from '../_shared/agentes/pedido-preco-deps.ts';
import { tratarRequisicao } from '../_shared/agentes/http.ts';
import {
  buscarConexaoPorHash, buscarPorTitulo, chamarPreparar, criadorAdminAtivo, gravarChamada, itemDaOperacao, lerContaAds,
  lerGruposAds, lerLoja, lerPedidos, lerSyncAds, listarMlbs, marcarUso, mlbsDoCadastro, nomesDasFamilias, orgAtivaComModulo,
  vinculos,
} from '../_shared/agentes/deps-banco.ts';

// Global do runtime do Supabase: mantém a tarefa viva depois de a resposta sair.
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

/** Status por MLB, em blocos de 20, pelo `get` que confere o vendedor. Bloco que falha só fica sem status. */
async function lerStatus(get: GetJson, ids: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 20) {
    const bloco = ids.slice(i, i + 20);
    try {
      const r = comoEnvelopeAntigo(await get(caminhoMultiget(bloco, 'id,status')), bloco);
      for (const e of Array.isArray(r) ? r : []) {
        const b = e?.code === 200 ? e.body : null;
        if (typeof b?.id === 'string' && typeof b.status === 'string' && b.status) m.set(b.id, b.status);
      }
    } catch {
      console.warn('[agentes] status indisponível');
    }
  }
  return m;
}

/** Deps de margem de UMA chamada de ferramenta, fechadas na org; o ML só é tocado na primeira dep que precisa dele. */
function depsMargens(admin: SupabaseClient, orgId: string): DepsMargens {
  type ML = { preco: ReturnType<typeof criarLeitorPreco>; get: GetJson; tarifaEm: (q: QueryTarifa) => Promise<Tarifa> };
  let ml: Promise<ML> | null = null;
  const doML = () => ml ??= (async () => {
    const cx = await resolverConexaoEstrita(admin, orgId, 'mercado_livre');
    if (!cx?.contaExternaId) throw new SemConexaoML();
    const token = await getValidAccessTokenConexao(cx);
    return {
      preco: criarLeitorPreco(token),
      get: soDoVendedor(criarGetJson(token), cx.contaExternaId),
      // Uma instância por chamada: o disjuntor de `semRetentativa` vale para a chamada inteira.
      tarifaEm: comDiagnostico(criarTarifaEm({ orgId, mlUserId: cx.contaExternaId, token }, { semRetentativa: true })),
    };
  })();
  const agora = new Date();
  return {
    orgId,
    resolver: {
      vinculos: (f) => vinculos(admin, orgId, f),
      buscarPorTitulo: (t) => buscarPorTitulo(admin, orgId, t),
    },
    carregarCadastro: () => carregarCadastro(admin, orgId),
    lerAliquotas: () => lerAliquotas(admin, orgId),
    buscarItensML: async (ids) => buscarItensML((await doML()).get, ids),
    lerStatus: async (ids) => lerStatus((await doML()).get, ids),
    lerPrecos: async (ids) => (await doML()).preco.lerPrecos(ids),
    lerFimPromocao: async (alvos) => (await doML()).preco.lerFimPromocao(alvos),
    tarifaEm: async (q) => (await doML()).tarifaEm(q),
    reservarTarifas: (n) => reservarTarifas(orgId, n, agora),
    reservarLeituras: (n) => reservarLeituras(orgId, n, agora),
    listarMlbs: (depois, limite) => listarMlbs(admin, orgId, depois, limite),
    agora,
  };
}

async function comDeps<T>(admin: SupabaseClient, orgId: string, fn: (d: DepsMargens) => Promise<T>) {
  try {
    return await fn(depsMargens(admin, orgId));
  } catch (e) {
    if (e instanceof SemConexaoML) return { estado: 'sem_conexao_ml' } as const;
    throw e;
  }
}

/** Deps de vendas (Emenda 7): só banco e Redis, fechadas na org autenticada; sem `depsMargens` nem token de ML. */
function depsVendas(admin: SupabaseClient, orgId: string, agora: Date): DepsVendas {
  return {
    agora,
    cache: cacheVendas(orgId),
    reservar: () => reservarRecalculoVendas(orgId, agora),
    lerSecoes: (dia) => lerSecoesResumo(admin, orgId, dia, agora),
    consultarHoje: () => consultarHoje(admin, orgId, agora),
    consultarMes: () => consultarMes(admin, orgId, agora),
  };
}

/** Deps de Ads (Emenda 8): banco e Redis fechados na org; o token do ML só abre se `margens.calcular` rodar. */
function depsAds(admin: SupabaseClient, orgId: string, agora: Date): DepsAds {
  const margens = depsMargens(admin, orgId);
  const trava = `agt:ads:v1:${orgId}:trava`;
  return {
    agora,
    prazoAte: agora.getTime() + PRAZO_ADS_MS,
    lerSync: () => lerSyncAds(admin, orgId),
    lerConta: (desde, ate) => lerContaAds(admin, orgId, desde, ate),
    lerGrupos: (desde, ate) => lerGruposAds(admin, orgId, desde, ate),
    mlbsDoCadastro: (mlbs) => mlbsDoCadastro(admin, orgId, mlbs),
    nomes: (familias) => nomesDasFamilias(admin, orgId, familias),
    resolver: margens.resolver,
    margens,
    cache: {
      ler: (chave) => redisGet(chave),
      gravar: async (chave, valor, token) => { await redisEvalInteiro(GRAVAR, [chave, trava], [token, valor, 600]); },
      travar: (token) => redisSetNX(trava, token, 60),
      liberar: async (token) => { await redisEvalInteiro(LIBERAR, [trava], [token]); },
    },
  };
}

async function comAds<T>(admin: SupabaseClient, orgId: string, agora: Date, fn: (d: DepsAds) => Promise<T>) {
  try {
    return await fn(depsAds(admin, orgId, agora));
  } catch (e) {
    if (e instanceof SemConexaoML) return { estado: 'sem_conexao_ml' } as const;
    throw e;
  }
}


Deno.serve((req) => {
  let cliente: SupabaseClient | null = null;
  const admin = () => cliente ??= adminClient();
  return tratarRequisicao(req, {
    autenticar(r) {
      const agora = new Date();
      return autenticarAgente(r, {
        buscarConexaoPorHash: (hash) => buscarConexaoPorHash(admin(), hash),
        orgAtivaComModulo: (orgId) => orgAtivaComModulo(admin(), orgId),
        marcarUso: (conexaoId, orgId) => marcarUso(admin(), orgId, conexaoId, agora),
        agora,
        ip: ipDoCliente(r),
      });
    },
    // Bot da Daludi no chat do dono do SaaS, como em varrer-anuncios-orfaos.
    aoRecusar: () => EdgeRuntime.waitUntil(registrarRecusa(new Date(), (texto) =>
      avisarDono(Deno.env.get('TELEGRAM_BOT_TOKEN') ?? null, Deno.env.get('TELEGRAM_LEADS_CHAT_ID') ?? null, texto))),
    async despachar(corpo, { orgId, conexaoId, permissoes, criadaPor }) {
      const db = admin();
      const agora = new Date();
      // Uma vez por requisição, antes de tudo: criador que deixou de ser admin ativo da loja tira `vendas` da chave
      // (some do tools/list e o tools/call responde sem_permissao, sem tocar cache nem cálculo).
      const efetivas = await permissoesEfetivas(permissoes, () => criadorAdminAtivo(db, orgId, criadaPor));
      const ferramentas: Ferramentas = {
        loja: () => lerLoja(db, orgId),
        margem: (id) => comDeps(db, orgId, (d) => margemDoAlvo(id, d)),
        catalogo: (cursor, filtro) => comDeps(db, orgId, (d) => margensDoCatalogo(cursor, d, filtro)),
        simular: (id, preco) => comDeps(db, orgId, (d) => simularMargem(id, preco, d)),
        comparar: (id, precos) => comDeps(db, orgId, (d) => compararPrecos(id, precos, d)),
        meuDia: () => meuDia(depsVendas(db, orgId, agora)),
        vendas: (periodo) => vendas(periodo, depsVendas(db, orgId, agora)),
        diaOntem: () => diaDeOntem(agora),
        adsPeriodo: (periodo) => comAds(db, orgId, agora, (d) => adsPeriodo(periodo, d)),
        adsAbaixo: (periodo) => comAds(db, orgId, agora, (d) => adsAbaixoDoMinimo(periodo, d)),
        adsAnuncio: (id, periodo) => comAds(db, orgId, agora, (d) => adsAnuncio(id, periodo, d)),
        pedirPreco: (mlb, preco) => comPedido(() => prepararPedido({ mlb, preco_brl: preco }, {
          ...criarDepsPedido(db, orgId, { id: conexaoId, org_id: orgId, criada_por: criadaPor, permissoes }, {
            leituras: (n) => reservarLeituras(orgId, n, agora),
            tarifas: (n) => reservarTarifas(orgId, n, agora),
          }),
          reservar: () => reservarPedidoPreco(orgId, agora),
          preparar: (m, p, foto) => chamarPreparar(db, orgId, conexaoId, m, p, foto),
        })),
        // `temMargens` vem das permissões efetivas desta chamada (mcp.ts).
        pedidoPreco: (id, temMargens) => consultarPedidos(id, temMargens, {
          lerPedidos: (i) => lerPedidos(db, orgId, conexaoId, i),
          itemDaOperacao: (op, mlb) => itemDaOperacao(db, orgId, op, mlb),
          agora,
        }),
        // Só banco; prazo contado da entrada. Estourou → `indisponivel` (falha para o agente).
        estoqueProduto: (id) => comPrazo(lerSaldos(db, orgId).then((linhas) => estoqueProduto(id, linhas, { vinculos: (f) => vinculos(db, orgId, f) })), agora.getTime() + PRAZO_ESTOQUE_MS),
        // Volume de vendas acima do limite → indisponível (falha para o agente), nunca número parcial.
        estoqueAcabando: (cursor) => comPrazo(
          // SKU canônico pela família mais nova que o tem, como a tela Vendas por SKU (`vendas_sku_catalogo`).
          Promise.all([lerSaldos(db, orgId, true), lerUnidades30(db, orgId, agora)])
            .then(([linhas, u30]) => estoqueAcabando(linhas, u30, cursor, { orgId, agora }))
            .catch((e): { estado: 'indisponivel' } => {
              if (!(e instanceof VolumeAcimaDoLimite)) throw e;
              return { estado: 'indisponivel' };
            }),
          agora.getTime() + PRAZO_ESTOQUE_MS),
        estoqueValor: () => comPrazo(
          Promise.all([lerSaldos(db, orgId), lerUltimaVenda(db, orgId)]).then(([linhas, ult]) => estoqueValor(linhas, ult, agora)),
          agora.getTime() + PRAZO_ESTOQUE_MS),
        // Mesma conta da tela Reposição (`GET /reposicao`); `hoje` em BRT como lá.
        estoqueReposicao: (cursor, urgencia) => comPrazo(estoqueReposicao(cursor, urgencia, {
          moduloLigado: () => exigirModulo(db, orgId, 'reposicao'),
          lerDados: () => lerDados(db, orgId, diaBrt(agora)),
          calcular: (d) => calcularReposicao(d.entrada),
        }, { orgId, hoje: diaBrt(agora) }), agora.getTime() + PRAZO_ESTOQUE_MS),
      };
      return await tratarMcp(corpo, ferramentas, (ferramenta, alvo, resultado) =>
        gravarChamada(db, { orgId, conexaoId, ferramenta, alvo, resultado }), efetivas);
    },
  });
});
