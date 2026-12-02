// Resumo diário (ADR-0190 D-6): às 08:00 BRT o disparo publica um job por org com o dia anterior
// (calculado NO DISPARO); o job da org monta o "📊 Ontem" e notifica `resumo_diario` com chave
// idempotente por dia. Toda leitura de lista é paginada ou agregada (count/head).
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { qstashClient } from '../../queue.ts';
import { enfileirarEmBlocos } from '../../enfileirar-em-blocos.ts';
import { notificarCategoria } from '../config.ts';
import { moduloHabilitadoStrict } from '../../produto/modulo.ts';
import { selecionarAlertas, type PromoAlerta } from '../../promocoes/alertas.ts';
import { carregarContexto, lerPaginas, lerVendasJanela, VolumeAcimaDoLimite, type MetricsDb } from '../../platform-admin/metrics-repository.ts';
import { abertasComPrazoAte, estornadoNoPeriodo, lerDevolucoesDoResumo, prazosDevolucao } from './devolucoes.ts';
import { diaBrt, janela30Dias, janelaDia, janelasMesFechado } from './janelas.ts';
import { selecionarEstoqueAcabando, type CatalogoEstoque, type ItemEstoque } from './estoque-acabando.ts';
import { lerCatalogoEstoque } from './catalogo-io.ts';
// Movido para catalogo-io.ts (sem QStash) para o relatório mensal da Central (ADR-0193) reusar.
export { lerCatalogoEstoque };
import { nomeSku } from './nome-sku.ts';
import { lerKpis } from './kpis.ts';
import { lerModoPiso } from '../../preco/modo-piso.ts';
import { montarResumoDiario, type DadosResumo } from './mensagens.ts';
import { contarAtencao, lucroDoPeriodo, resultadoPorItem, topPorLucro, type PrejuizoSku } from './resultado.ts';

type Consulta = ReturnType<MetricsDb['from']>;
const LOTE = 200;
const MAX_FRETE = 5;
const PRAZO_DEVOLUCAO_MS = 48 * 3_600_000;
const DIA_MS = 86_400_000;

async function paginas(build: () => unknown, rotulo: string): Promise<Record<string, unknown>[]> {
  const { rows, error } = await lerPaginas(build as () => Consulta);
  if (error) throw new Error(`${rotulo}: ${error.message}`);
  return rows;
}

const lotes = <T>(xs: T[]): T[][] => Array.from({ length: Math.ceil(xs.length / LOTE) }, (_, i) => xs.slice(i * LOTE, (i + 1) * LOTE));

/** Orgs com algum profile ativo, admin, assinante de `resumo_diario`. Não olha `telegram_ativo`:
 *  o in-app vale com o Telegram desligado (D-7). */
export async function orgsDoResumo(admin: SupabaseClient): Promise<string[]> {
  const rows = await paginas(() => admin.from('profiles').select('org_id')
    .eq('is_active', true).eq('is_admin', true).contains('telegram_categorias', ['resumo_diario'])
    .order('id', { ascending: true }), 'assinantes do resumo');
  return [...new Set(rows.map((r) => r.org_id as string).filter(Boolean))];
}

/** Contagens de promoções do resumo. NÃO usa os leitores de `depsAlertas` (sem paginação / `.limit(500)`):
 *  `prejuizo` = count dos mesmos filtros de `lerParticipandoNoPrejuizo` restrito (`!inner`) a promoções
 *  da org nos filtros de `lerPromocoes` — o `porId.get` de `selecionarAlertas`; `prazo` = `selecionarAlertas`. */
export async function contarPromocoesDoResumo(
  admin: SupabaseClient, orgId: string, agoraMs: number,
): Promise<{ prejuizo: number; prazo: number }> {
  const [contagem, promos] = await Promise.all([
    admin.from('ml_promocao_itens').select('ml_item_id, ml_promocoes!inner(status)', { count: 'exact', head: true })
      .eq('org_id', orgId).in('status', ['started', 'pending']).eq('pior_semaforo', 'vermelho')
      .in('ml_promocoes.status', ['pending', 'started']),
    paginas(() => admin.from('ml_promocoes').select('promocao_id, nome, status, prazo_adesao, contagem')
      .eq('org_id', orgId).in('status', ['pending', 'started']).order('promocao_id', { ascending: true }), 'promoções'),
  ]);
  if (contagem.error) throw new Error(`promoções no prejuízo: ${contagem.error.message}`);
  return {
    prejuizo: contagem.count ?? 0,
    prazo: selecionarAlertas(promos as unknown as PromoAlerta[], [], agoraMs).prazo.length,
  };
}

/** Piso (`variacoes.preco`) por código; duplicata de re-importação → a mais recente (como montarMapasCusto). */
async function lerPisos(admin: SupabaseClient, orgId: string, codigos: string[]): Promise<Map<string, number>> {
  const piso = new Map<string, number>();
  for (const lote of lotes(codigos)) {
    const rows = await paginas(() => admin.from('variacoes').select('codigo, preco')
      .eq('org_id', orgId).in('codigo', lote)
      .order('atualizado_em', { ascending: true }).order('id', { ascending: true }), 'piso das variações');
    for (const r of rows) {
      const p = Number(r.preco);
      if (r.preco != null && Number.isFinite(p)) piso.set(r.codigo as string, p);
    }
  }
  return piso;
}

/** Itens e datas das vendas dos 30 dias; qualquer falha (inclusive volume acima do teto) → null. */
async function ler30Dias(db: MetricsDb, orgId: string, dia: string) {
  const j30 = janela30Dias(dia);
  try {
    const [vendas, ctx] = await Promise.all([lerVendasJanela(db, orgId, j30), carregarContexto(db, orgId, j30.desde)]);
    const dataPorOrder = new Map<number, string>();
    for (const v of vendas) if (v.date_closed) dataPorOrder.set(Number(v.order_id), v.date_closed);
    return { itens: resultadoPorItem(vendas, ctx), dataPorOrder, fim: j30.ate };
  } catch (e) {
    console.error('resumo_estoque_indisponivel', e instanceof VolumeAcimaDoLimite ? 'volume' : 'leitura', e);
    return null;
  }
}

/** Pedidos com alerta `frete_subiu` no dia e os títulos distintos das vendas deles (o Telegram corta em 5). */
async function lerFreteSubiu(admin: SupabaseClient, orgId: string, dia: string): Promise<{ pedidos: number; titulos: string[] }> {
  const j = janelaDia(dia);
  const avisos = await paginas(() => admin.from('ml_notificacoes_enviadas').select('chave')
    .eq('org_id', orgId).eq('entidade', 'frete_subiu').gte('enviado_em', j.desde).lt('enviado_em', j.ate)
    .order('enviado_em', { ascending: true }).order('chave', { ascending: true }), 'avisos de frete');
  const ids = [...new Set(avisos.map((a) => Number(a.chave)).filter(Number.isSafeInteger))];
  const titulos = new Map<number, string[]>();
  for (const lote of lotes(ids)) {
    const { data, error } = await admin.from('ml_vendas').select('order_id, itens:ml_vendas_itens(titulo)')
      .eq('org_id', orgId).in('order_id', lote);
    if (error) throw new Error(`vendas do frete: ${error.message}`);
    for (const v of (data ?? []) as Array<{ order_id: number; itens: { titulo: string | null }[] | null }>) {
      titulos.set(Number(v.order_id), (v.itens ?? []).map((i) => i.titulo).filter((t): t is string => !!t));
    }
  }
  // na ordem dos avisos (enviado_em), sem repetir título
  return { pedidos: ids.length, titulos: [...new Set(ids.flatMap((id) => titulos.get(id) ?? []))] };
}

export type SecaoResumo = 'devolucoes' | 'frete' | 'pisos' | 'promocoes' | 'estoque';
export type EstadoSecao = 'ok' | 'indisponivel' | 'modulo_desligado';

/** Leitura do resumo por seções (Emenda 7 da ADR-0210). Seção que falhou sai zerada e marcada em `secoes`; o erro
 *  fica em `falhas` (na ordem de antes: devoluções, frete, pisos, promoções). Pisos que falham zeram só o "abaixo do
 *  mínimo" (prejuízo e sem custo não dependem do piso). */
export interface SecoesResumo extends Omit<DadosResumo, 'devolucoes' | 'freteSubiu'> {
  devolucoes: { estornado: number; prazoProximo: number; vencidas: number; proximas48h: number };
  frete: { pedidos: number; titulos: string[] };
  secoes: Record<SecaoResumo, EstadoSecao>;
  falhas: unknown[];
}

const valor = <T>(r: PromiseSettledResult<T>, falhas: unknown[]): T | null => {
  if (r.status === 'fulfilled') return r.value;
  falhas.push(r.reason);
  return null;
};

/** KPIs, vendas e contexto de ontem são a leitura principal: a falha deles propaga (inclusive VolumeAcimaDoLimite). */
export async function lerSecoesResumo(admin: SupabaseClient, orgId: string, dia: string, agora: Date): Promise<SecoesResumo> {
  const db = admin as unknown as MetricsDb;
  const ontem = janelaDia(dia);
  const jm = janelasMesFechado(dia);
  const secoes1 = Promise.allSettled([
    lerDevolucoesDoResumo(admin, orgId, ontem), lerFreteSubiu(admin, orgId, dia),
    moduloHabilitadoStrict(admin, orgId, 'promocoes'),
  ]);
  const [kOntem, kMes, kAnterior, ctx, vendas] = await Promise.all([
    lerKpis(admin, orgId, ontem), lerKpis(admin, orgId, jm.mes), lerKpis(admin, orgId, jm.anterior),
    carregarContexto(db, orgId, ontem.desde), lerVendasJanela(db, orgId, ontem),
  ]);
  const falhas: unknown[] = [];
  const [rDevs, rFrete, rModulo] = await secoes1;
  // Módulo ilegível: seção indisponível no meu dia, mas NÃO vai a `falhas` — o Telegram omite a seção, como
  // fazia com `exigirModulo` (erro = false).
  const comPromocoes = rModulo.status === 'fulfilled' && rModulo.value;
  const devs = valor(rDevs, falhas);
  const frete = valor(rFrete, falhas);
  const dados30 = ler30Dias(db, orgId, dia);
  const itens = resultadoPorItem(vendas, ctx);
  const codigos = [...new Set(itens.map((it) => it.codigo).filter((c): c is string => !!c))];
  const [rPisos, rPromocoes] = await Promise.allSettled([
    // Modo ilegível = pisos ilegíveis: sem piso nem modo, só o vermelho conta (ADR-0212).
    Promise.all([lerPisos(admin, orgId, codigos), lerModoPiso(admin, orgId)]),
    comPromocoes ? contarPromocoesDoResumo(admin, orgId, agora.getTime()) : null,
  ]);
  const pisosModo = valor(rPisos, falhas);
  const promocoes = valor(rPromocoes, falhas);
  const atencao = contarAtencao(itens, pisosModo?.[0] ?? new Map(), pisosModo?.[1]);
  const j30 = await dados30;
  // Um lote só de catálogo (estoque + nomes do prejuízo e do abaixo do mínimo); falha → estoque null e nomes caem no título/código.
  let catalogo: Map<string, CatalogoEstoque> | null = null;
  try {
    const cods = new Set([...(j30?.itens ?? []).map((it) => it.codigo), ...atencao.prejuizos.map((p) => p.codigo), ...atencao.abaixos.map((p) => p.codigo)]);
    catalogo = await lerCatalogoEstoque(admin, orgId, [...cods].filter((c): c is string => !!c));
  } catch (e) {
    console.error('resumo_estoque_indisponivel', 'catalogo', e);
  }
  let estoque: ItemEstoque[] | null = null;
  if (j30 && catalogo) {
    try {
      estoque = selecionarEstoqueAcabando(j30.itens, j30.dataPorOrder, catalogo, j30.fim);
    } catch (e) {
      console.error('resumo_estoque_indisponivel', 'selecao', e);
    }
  }
  const nomear = (p: PrejuizoSku) => {
    const cat = p.codigo != null ? catalogo?.get(p.codigo) : undefined;
    let nome: string | null = null;
    if (cat) {
      try { nome = nomeSku({ codigo: cat.codigo, titulo: cat.nome, nomeFamilia: cat.nomeFamilia }); } catch (e) {
        console.error('resumo_secao_falhou', 'nome_atencao', e);
      }
    }
    nome ??= p.titulo ?? p.codigo ?? 'item sem código';
    return { nome, valor: p.valor, vendas: p.vendas };
  };
  const prejuizos = atencao.prejuizos.map(nomear);
  const abaixos = atencao.abaixos.map(nomear);
  const estado = (lido: unknown): EstadoSecao => (lido == null ? 'indisponivel' : 'ok');
  return {
    dia, ontem: kOntem, lucroOntem: lucroDoPeriodo(itens, ctx.configOk), mes: kMes, anterior: kAnterior,
    rotuloMes: jm.rotuloMes, rotuloAnterior: jm.rotuloAnterior,
    top: topPorLucro(itens, 3),
    atencao: { abaixoMinimo: atencao.abaixoMinimo, prejuizo: atencao.prejuizo, semCusto: atencao.semCusto, prejuizos, abaixos },
    estoque,
    devolucoes: devs
      ? {
        estornado: estornadoNoPeriodo(devs, ontem),
        prazoProximo: abertasComPrazoAte(devs, new Date(agora.getTime() + PRAZO_DEVOLUCAO_MS).toISOString()),
        ...prazosDevolucao(devs, agora.getTime(), PRAZO_DEVOLUCAO_MS),
      }
      : { estornado: 0, prazoProximo: 0, vencidas: 0, proximas48h: 0 },
    promocoes,
    frete: frete ?? { pedidos: 0, titulos: [] },
    secoes: {
      devolucoes: estado(devs), frete: estado(frete), pisos: estado(pisosModo),
      promocoes: rModulo.status === 'rejected' ? 'indisponivel' : !comPromocoes ? 'modulo_desligado'
        : rPromocoes.status === 'fulfilled' ? 'ok' : 'indisponivel',
      estoque: estado(estoque),
    },
    falhas,
  };
}

/** Telegram: qualquer seção que falhou derruba o resumo, como antes (relança a primeira, mesmo erro). */
export async function montarDadosResumo(admin: SupabaseClient, orgId: string, dia: string, agora: Date): Promise<DadosResumo> {
  const { secoes: _s, falhas, devolucoes, frete, ...resto } = await lerSecoesResumo(admin, orgId, dia, agora);
  if (falhas.length) throw falhas[0];
  return {
    ...resto,
    devolucoes: { estornado: devolucoes.estornado, prazoProximo: devolucoes.prazoProximo },
    freteSubiu: frete.titulos.slice(0, MAX_FRETE),
  };
}

export interface JobResumo { orgId?: string; dia?: string }

/** Disparo (sem `orgId`): um job por org com `dia = ontem` fixado agora — retry tardio resume o mesmo dia.
 *  Job da org: monta e notifica com `chave 'resumo_diario:<dia>'` (idempotente por usuário/chat). */
export async function processarJobResumo(
  admin: SupabaseClient, job: JobResumo, agora: Date,
): Promise<{ publicados: number } | { enviados: number }> {
  if (!job.orgId) {
    const dia = diaBrt(new Date(agora.getTime() - DIA_MS));
    const orgs = await orgsDoResumo(admin);
    const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/resumo-diario`;
    await enfileirarEmBlocos(orgs, (orgId) => ({
      url, body: { orgId, dia }, retries: 3, deduplicationId: `resumo-diario-${orgId}-${dia}`,
    }), (msgs) => qstashClient().batchJSON(msgs));
    return { publicados: orgs.length };
  }
  const dia = job.dia!;
  const texto = montarResumoDiario(await montarDadosResumo(admin, job.orgId, dia, agora));
  return { enviados: await notificarCategoria(admin, job.orgId, 'resumo_diario', texto, { chave: `resumo_diario:${dia}` }) };
}
