// ADR-0217 — orquestração da edge `envios-despacho` (fan-out por org, ADR-0173).
// Sem import Deno: dependências de rede/fila entram por `DepsEnvios` (testável no vitest).
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { diaBrt } from '../notificacoes/gerencial/janelas.ts';
import {
  atrasoSemImpacto, diffAgenda, envioCancelado, envioFinal, extrairEntrega, horaBrt, indiceDiaBrt, maisCedo, mensagemAgendaMudou, mensagemAgendaSemana,
  mensagemCorMudou, mensagemPreventivo, mensagemPunidas, normalizarAgenda, saiuDoVendedor,
  type Agenda, type EventoHistorico, type PunidaMsg,
} from './regras.ts';

export type TipoJob = 'agenda' | 'varredura';
export interface JobEnvios { orgId?: string; tipo?: TipoJob }

export interface RespostaML { status: number; body: unknown }
export interface DepsEnvios {
  /** Token válido + id da conta ML da org; null = sem conexão. */
  conta(orgId: string): Promise<{ token: string; contaId: string } | null>;
  mlGet(token: string, path: string): Promise<RespostaML>;
  /** notificarCategoria(admin, org, 'envios', texto, { chave }) — sino 1× por usuário, Telegram 1× por chat. */
  notificar(orgId: string, texto: string, chave: string): Promise<number>;
  publicar(jobs: Array<{ orgId: string; tipo: TipoJob; dedupe: string }>): Promise<void>;
}

// ponytail: lote fixo + orçamento de tempo por rodada; cursor/posse por org (ADR-0173) se uma org passar disso.
// Reserva alta: com ~70 urgentes por rodada, 30 vagas levavam ~5 dias para cobrir os 60 dias da aba.
const LIMITE_POR_RODADA = 300;
const RESERVA_HISTORICO = 200; // vagas garantidas para carga histórica/reconferência
const CONCORRENCIA = 6;
const ORCAMENTO_MS = 60_000; // depois disso não começa envio novo; grava o que leu
const JANELA_PREVENTIVO_MS = 75 * 60_000; // rodada de hora em hora: avisa entre 45 e 75 min antes do limite
const TIPOS_COBERTOS = ['xd_drop_off', 'drop_off'];

/** Hash curto e estável para compor chaves de dedupe (não é segurança). */
export function hashCurto(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

async function emLotes<T>(itens: T[], n: number, fn: (t: T) => Promise<void>, ate = Infinity): Promise<void> {
  let i = 0;
  const trabalhador = async () => { while (i < itens.length && Date.now() < ate) { const t = itens[i++]; await fn(t); } };
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, trabalhador));
}

interface ContaRow {
  org_id: string; agenda: Agenda | null; agenda_semana: Agenda | null;
  reputacao: Record<string, unknown> | null; reputacao_nivel: string | null; ativado_em: string;
}

async function lerConta(admin: SupabaseClient, orgId: string): Promise<ContaRow> {
  const sel = 'org_id, agenda, agenda_semana, reputacao, reputacao_nivel, ativado_em';
  const { data, error } = await admin.from('envios_conta').select(sel).eq('org_id', orgId).maybeSingle();
  if (error) throw new Error(`ler envios_conta: ${error.message}`);
  if (data) return data as ContaRow;
  const { data: nova, error: e2 } = await admin.from('envios_conta')
    .upsert({ org_id: orgId }, { onConflict: 'org_id', ignoreDuplicates: false }).select(sel).single();
  if (e2) throw new Error(`criar envios_conta: ${e2.message}`);
  return nova as ContaRow;
}

async function atualizarConta(admin: SupabaseClient, orgId: string, campos: Record<string, unknown>): Promise<void> {
  const { error } = await admin.from('envios_conta').update(campos).eq('org_id', orgId);
  if (error) throw new Error(`atualizar envios_conta: ${error.message}`);
}

interface Reputacao { nivel: string | null; metricas: Record<string, unknown>; atrasos: { value: number; rate: number } | null }

async function lerReputacao(deps: DepsEnvios, token: string, contaId: string): Promise<Reputacao | null> {
  const r = await deps.mlGet(token, `/users/${contaId}`);
  if (r.status !== 200) return null;
  const rep = (r.body as { seller_reputation?: { level_id?: string | null; metrics?: Record<string, unknown> } })?.seller_reputation;
  if (!rep) return null;
  const at = rep.metrics?.delayed_handling_time as { value?: number; rate?: number } | undefined;
  return {
    nivel: rep.level_id ?? null,
    metricas: rep.metrics ?? {},
    atrasos: at && typeof at.value === 'number' && typeof at.rate === 'number' ? { value: at.value, rate: at.rate } : null,
  };
}

// ---- Fan-out ----------------------------------------------------------------------------------------------------

export async function orgsComML(admin: SupabaseClient): Promise<string[]> {
  const { data, error } = await admin.from('marketplace_connections').select('org_id')
    .eq('canal', 'mercado_livre').order('org_id').range(0, 999);
  if (error) throw new Error(`ler conexões: ${error.message}`);
  return [...new Set((data ?? []).map((r) => r.org_id as string))];
}

export async function processarJobEnvios(
  admin: SupabaseClient, job: JobEnvios, agora: Date, deps: DepsEnvios,
): Promise<Record<string, unknown>> {
  const tipo: TipoJob = job.tipo === 'agenda' ? 'agenda' : 'varredura';
  if (!job.orgId) {
    const orgs = await orgsComML(admin);
    const janela = `${diaBrt(agora)}T${agora.getUTCHours()}`;
    await deps.publicar(orgs.map((orgId) => ({ orgId, tipo, dedupe: `envios-${tipo}-${orgId}-${janela}` })));
    return { publicados: orgs.length };
  }
  const conta = await lerConta(admin, job.orgId);
  const ml = await deps.conta(job.orgId);
  if (!ml) {
    await atualizarConta(admin, job.orgId, { erro: 'Mercado Livre desconectado' });
    return { semConexao: true };
  }
  return tipo === 'agenda'
    ? processarAgenda(admin, job.orgId, conta, ml, agora, deps)
    : processarVarredura(admin, job.orgId, conta, ml, agora, deps);
}

// ---- Agenda (07:00 BRT) -----------------------------------------------------------------------------------------

async function processarAgenda(
  admin: SupabaseClient, orgId: string, conta: ContaRow, ml: { token: string; contaId: string }, agora: Date, deps: DepsEnvios,
): Promise<Record<string, unknown>> {
  const pref = await deps.mlGet(ml.token, `/users/${ml.contaId}/shipping_preferences`);
  if (pref.status !== 200) throw new Error(`shipping_preferences ${pref.status}`);
  const logistics = (pref.body as { logistics?: Array<{ mode?: string; types?: Array<{ type?: string; status?: string }> }> })?.logistics ?? [];
  const tipo = logistics.filter((l) => l.mode === 'me2').flatMap((l) => l.types ?? [])
    .find((t) => t.status === 'active' && TIPOS_COBERTOS.includes(t.type ?? ''))?.type ?? null;
  if (!tipo) {
    await atualizarConta(admin, orgId, { agenda_tipo: null, agenda: null, erro: null, sincronizado_em: agora.toISOString() });
    return { semAgenda: true };
  }
  const sch = await deps.mlGet(ml.token, `/users/${ml.contaId}/shipping/schedule/${tipo}`);
  const agenda = sch.status === 200 ? normalizarAgenda(tipo, sch.body) : null;
  if (!agenda) throw new Error(`schedule/${tipo} ${sch.status}`);

  const dia = diaBrt(agora);
  const hoje = indiceDiaBrt(agora);
  let avisada = conta.agenda_semana;
  let enviados = 0;
  if (hoje === 0 || !conta.agenda_semana) {
    const rep = await lerReputacao(deps, ml.token, ml.contaId);
    const [, m, d] = dia.split('-');
    enviados = await deps.notificar(orgId, mensagemAgendaSemana(agenda, rep, `${d}/${m}`), `envios_agenda:${orgId}:${dia}`);
    avisada = agenda;
  } else {
    const mudou = diffAgenda(conta.agenda_semana, agenda, hoje);
    if (mudou.length) {
      enviados = await deps.notificar(orgId, mensagemAgendaMudou(conta.agenda_semana, agenda, mudou),
        `envios_agenda_mudou:${orgId}:${dia}:${hashCurto(JSON.stringify(agenda))}`);
      avisada = agenda;
    }
  }
  await atualizarConta(admin, orgId, {
    agenda_tipo: tipo, agenda, agenda_semana: avisada, erro: null, sincronizado_em: agora.toISOString(),
  });
  return { enviados };
}

// ---- Varredura (hora em hora, 08–22 BRT) ------------------------------------------------------------------------

interface Candidato {
  shipping_id: number; shipping_status: string | null; shipping_substatus: string | null; logistica: string | null;
  tem_linha: boolean; prazo: string | null; sla_status: string | null; entregue_em: string | null;
  punido_em: string | null; detectada_em: string | null; historico?: boolean | null;
  sem_impacto?: boolean | null;
}

async function processarVarredura(
  admin: SupabaseClient, orgId: string, conta: ContaRow, ml: { token: string; contaId: string }, agora: Date, deps: DepsEnvios,
): Promise<Record<string, unknown>> {
  const agoraIso = agora.toISOString();
  let enviados = 0;

  // 1. Reputação: alerta só em troca de cor já conhecida (1ª leitura não alerta).
  const rep = await lerReputacao(deps, ml.token, ml.contaId);
  if (rep) {
    if (conta.reputacao && rep.nivel !== conta.reputacao_nivel) {
      enviados += await deps.notificar(orgId, mensagemCorMudou(conta.reputacao_nivel, rep.nivel, rep.atrasos),
        `envios_cor:${orgId}:${diaBrt(agora)}:${conta.reputacao_nivel}>${rep.nivel}`);
    }
    await atualizarConta(admin, orgId, { reputacao: { level_id: rep.nivel, metrics: rep.metricas }, reputacao_nivel: rep.nivel });
  }

  // 2. Envios: relê prazo/sinal até o resultado final.
  const { data: cands, error } = await admin.rpc('envios_candidatos', {
    p_org: orgId, p_limite: LIMITE_POR_RODADA, p_reserva: RESERVA_HISTORICO,
  });
  if (error) throw new Error(`envios_candidatos: ${error.message}`);
  const ativado = Date.parse(conta.ativado_em);
  const linhas: Record<string, unknown>[] = [];
  const falhas: Record<string, unknown>[] = [];
  await emLotes((cands ?? []) as Candidato[], CONCORRENCIA, async (c) => {
    // Falha (timeout, 5xx, 404 sem cancelamento) num envio não derruba a rodada: o envio só ganha
    // verificado_em, vai para o fim da fila e é relido na próxima.
    const linha = await lerEnvio(deps, ml.token, c, agora, ativado).catch(() => null);
    const base = { org_id: orgId, shipping_id: c.shipping_id, logistica: c.logistica, verificado_em: agoraIso };
    if (linha) linhas.push({ ...base, ...linha }); else falhas.push(base);
  }, Date.now() + ORCAMENTO_MS);
  // Duas gravações: cada lote tem um conjunto uniforme de colunas (o upsert em lote não mistura formatos).
  for (const lote of [linhas, falhas]) {
    if (!lote.length) continue;
    const { error: e } = await admin.from('envios_despacho').upsert(lote, { onConflict: 'org_id,shipping_id' });
    if (e) throw new Error(`gravar envios_despacho: ${e.message}`);
  }

  // 3. Punições novas → 1 mensagem agrupada.
  enviados += await notificarPunidas(admin, orgId, agoraIso, deps);
  // 4. Aviso preventivo: prazos de hoje que vencem em até 60 min, ainda com o vendedor.
  enviados += await avisarPreventivo(admin, orgId, agora, deps);

  await atualizarConta(admin, orgId, { erro: null, sincronizado_em: agoraIso });
  return { lidos: linhas.length, enviados };
}

/** Lê /sla (+ /history e /delays quando preciso) e devolve as colunas do envio; null = não mexe. */
export async function lerEnvio(
  deps: DepsEnvios, token: string, c: Candidato, agora: Date, ativadoMs: number,
): Promise<Record<string, unknown> | null> {
  const sla = await deps.mlGet(token, `/shipments/${c.shipping_id}/sla`);
  if (sla.status === 404 && c.shipping_status === 'cancelled') {
    // Mesmo conjunto de colunas das demais linhas (upsert em lote) e o que já se sabia preservado.
    return {
      prazo: c.prazo, sla_status: c.sla_status, entregue_em: c.entregue_em, punido_em: c.punido_em,
      detectada_em: c.detectada_em, historico: c.historico ?? false, cancelado: true, final: true,
      // Sem /sla não há mais o que ler: atraso não classificado fica como "pode afetar" e sai da fila.
      sem_impacto: c.sem_impacto ?? (c.sla_status === 'delayed' ? false : null),
    };
  }
  if (sla.status !== 200) return null; // 429/5xx/404 sem cancelamento: tenta na próxima rodada
  const s = sla.body as { status?: string; expected_date?: string | null };
  const prazo = s.expected_date ?? c.prazo;
  const slaStatus = s.status ?? c.sla_status;

  let entregue = c.entregue_em;
  let semImpacto = c.sem_impacto ?? null;
  const prazoPassou = prazo ? Date.parse(prazo) < agora.getTime() : false;
  if ((!entregue && (saiuDoVendedor(c) || slaStatus === 'delayed' || prazoPassou))
    || (slaStatus === 'delayed' && semImpacto === null)) {
    // Falha no /history ou /delays não descarta o /sla já lido: grava o que tem e relê depois.
    const h = await deps.mlGet(token, `/shipments/${c.shipping_id}/history`).catch(() => ({ status: 0, body: null }));
    if (h.status === 200) {
      const hist = h.body as EventoHistorico[];
      entregue = maisCedo(extrairEntrega(hist), entregue);
      // Já saiu do vendedor, mas o histórico não traz a entrega: leitura incompleta, espera a próxima.
      const incompleto = !entregue && saiuDoVendedor(c);
      if (slaStatus === 'delayed' && !incompleto) semImpacto = atrasoSemImpacto(prazo, hist, agora, entregue) ?? semImpacto;
    }
  }

  let punido = c.punido_em;
  if (slaStatus === 'delayed' && !punido) {
    const d = await deps.mlGet(token, `/shipments/${c.shipping_id}/delays`).catch(() => ({ status: 0, body: null }));
    const lista = (d.body as { delays?: Array<{ type?: string; date?: string }> })?.delays ?? [];
    punido = lista.find((x) => x.type === 'sla_delayed')?.date ?? null;
  }

  // Punição anterior à ativação (carga inicial): fica na aba, sem Telegram e sem badge. Sem a data da
  // punição (/delays falhou), usa o prazo com 2 h de folga (o ML marca ~1 h após o limite). A notificação
  // de punição sem data espera a releitura confirmar (notificarPunidas), então este palpite raramente decide.
  const historico = slaStatus === 'delayed' && (punido
    ? Date.parse(punido) < ativadoMs
    : !!prazo && Date.parse(prazo) < ativadoMs - 2 * 3600_000);
  // Punição que era palpite de histórico e a releitura mostrou ser nova: conta como detectada agora,
  // para entrar no badge e no destaque mesmo que o cursor do usuário já tenha passado da 1ª detecção.
  const virouNova = !!c.historico && !historico;
  const detectada = virouNova ? agora.toISOString()
    : c.detectada_em ?? (slaStatus === 'delayed' ? agora.toISOString() : null);
  const cancelado = envioCancelado({ ...c, entregue_em: null });
  const final = envioFinal({ prazo, entregue_em: entregue, cancelado: false, sla_status: slaStatus, punido_em: punido }, agora);
  return {
    prazo, sla_status: slaStatus, entregue_em: entregue, punido_em: punido, detectada_em: detectada,
    // Cancelado (ex.: fraude com /sla 200) sai da varredura, salvo punição ainda sem data (/delays falhou).
    sem_impacto: semImpacto, historico, cancelado, final: final || (cancelado && (slaStatus !== 'delayed' || !!punido)),
  };
}

async function vendasDosEnvios(admin: SupabaseClient, orgId: string, shippingIds: number[]) {
  const { data, error } = await admin.from('ml_vendas').select('id, order_id, shipping_id')
    .eq('org_id', orgId).in('shipping_id', shippingIds).order('order_id').range(0, 999);
  if (error) throw new Error(`ler vendas: ${error.message}`);
  const vendas = (data ?? []) as Array<{ id: string; order_id: number; shipping_id: number }>;
  const titulos = new Map<string, string>();
  if (vendas.length) {
    const { data: itens } = await admin.from('ml_vendas_itens').select('venda_id, titulo')
      .in('venda_id', vendas.map((v) => v.id)).order('id').range(0, 1999);
    for (const i of (itens ?? []) as Array<{ venda_id: string; titulo: string | null }>) {
      if (i.titulo && !titulos.has(i.venda_id)) titulos.set(i.venda_id, i.titulo);
    }
  }
  return vendas.map((v) => ({ ...v, titulo: titulos.get(v.id) ?? null }));
}

// Só o atraso que pode afetar a reputação. O ainda não classificado espera a releitura por até 48 h do prazo;
// depois avisa assim mesmo, para uma falha contínua do /history não esconder o atraso.
const ESPERA_CLASSIFICACAO_MS = 48 * 3600_000;
const vencido = (agoraIso: string) => `prazo.lt.${new Date(Date.parse(agoraIso) - ESPERA_CLASSIFICACAO_MS).toISOString()}`;
const podeAfetar = (agoraIso: string) => `sem_impacto.eq.false,and(sem_impacto.is.null,${vencido(agoraIso)})`;

// Lote com membros fixos: a chave é gravada nas linhas ANTES do envio. Um retry (falha ao marcar
// notificado_em) reenvia o mesmo lote com a mesma chave, e a reserva por chat (reservarNotificacao) não duplica.
export async function notificarPunidas(admin: SupabaseClient, orgId: string, agoraIso: string, deps: DepsEnvios): Promise<number> {
  const campos = 'shipping_id, prazo, entregue_em, notificacao_chave, sem_impacto';
  const pend = await admin.from('envios_despacho').select(campos)
    .eq('org_id', orgId).not('notificacao_chave', 'is', null).is('notificado_em', null)
    .order('shipping_id').range(0, 499);
  if (pend.error) throw new Error(`ler lote pendente: ${pend.error.message}`);
  type Linha = { shipping_id: number; prazo: string | null; entregue_em: string | null; notificacao_chave: string | null; sem_impacto: boolean | null };
  let envios = (pend.data ?? []) as Linha[];
  let chave = envios[0]?.notificacao_chave ?? null;
  if (chave) {
    envios = envios.filter((e) => e.notificacao_chave === chave);
  } else {
    // Punição sem data (/delays falhou) espera a releitura confirmar, salvo se o envio já saiu da varredura.
    const { data, error } = await admin.from('envios_despacho').select('shipping_id')
      .eq('org_id', orgId).eq('sla_status', 'delayed').eq('historico', false).is('notificado_em', null)
      .is('notificacao_chave', null).or(`punido_em.not.is.null,final.eq.true,${vencido(agoraIso)}`).or(podeAfetar(agoraIso))
      .order('shipping_id').range(0, 499);
    if (error) throw new Error(`ler punidas: ${error.message}`);
    const ids = ((data ?? []) as Array<{ shipping_id: number }>).map((e) => e.shipping_id);
    if (!ids.length) return 0;
    chave = `envios_punidas:${orgId}:${hashCurto(`${agoraIso}:${ids.join(',')}`)}`;
    // Fixa só as linhas ainda sem chave (update condicional, atômico por linha): um job concorrente
    // nunca pega a mesma venda; cada um envia só o que de fato fixou.
    const { data: fix, error: eFix } = await admin.from('envios_despacho').update({ notificacao_chave: chave })
      .eq('org_id', orgId).in('shipping_id', ids).is('notificacao_chave', null)
      .eq('sla_status', 'delayed').eq('historico', false).is('notificado_em', null).or(podeAfetar(agoraIso)).select(campos);
    if (eFix) throw new Error(`fixar lote: ${eFix.message}`);
    envios = (fix ?? []) as Linha[];
  }
  if (!envios.length) return 0;
  const porEnvio = new Map(envios.map((e) => [e.shipping_id, e]));
  // Lote pendente de rodada anterior: quem foi classificado como "não afeta" depois da reserva sai do texto.
  const avisar = envios.filter((e) => e.sem_impacto !== true).map((e) => e.shipping_id);
  const vendas = avisar.length ? await vendasDosEnvios(admin, orgId, avisar) : [];
  const itens: PunidaMsg[] = vendas.map((v) => ({
    orderId: v.order_id, titulo: v.titulo, prazo: porEnvio.get(v.shipping_id)?.prazo ?? null,
    entregue_em: porEnvio.get(v.shipping_id)?.entregue_em ?? null,
  }));
  const ids = envios.map((e) => e.shipping_id);
  const n = itens.length ? await deps.notificar(orgId, mensagemPunidas(itens, new Set(vendas.map((v) => v.shipping_id)).size), chave) : 0;
  const { error: e } = await admin.from('envios_despacho').update({ notificado_em: agoraIso })
    .eq('org_id', orgId).in('shipping_id', ids);
  if (e) throw new Error(`marcar notificadas: ${e.message}`);
  return n;
}

async function avisarPreventivo(admin: SupabaseClient, orgId: string, agora: Date, deps: DepsEnvios): Promise<number> {
  const ate = new Date(agora.getTime() + JANELA_PREVENTIVO_MS).toISOString();
  const { data, error } = await admin.from('envios_despacho').select('shipping_id, prazo')
    .eq('org_id', orgId).is('entregue_em', null).eq('cancelado', false)
    .gt('prazo', agora.toISOString()).lte('prazo', ate).order('shipping_id').range(0, 999);
  if (error) throw new Error(`ler pendentes: ${error.message}`);
  const envios = (data ?? []) as Array<{ shipping_id: number; prazo: string }>;
  if (!envios.length) return 0;
  // Status do ML mais novo que o /history: venda já despachada não entra no aviso.
  const { data: vs, error: e2 } = await admin.from('ml_vendas').select('order_id, shipping_id, shipping_status, shipping_substatus')
    .eq('org_id', orgId).in('shipping_id', envios.map((e) => e.shipping_id)).order('order_id').range(0, 1999);
  if (e2) throw new Error(`ler vendas pendentes: ${e2.message}`);
  const prazoDe = new Map(envios.map((e) => [e.shipping_id, e.prazo]));
  const porPrazo = new Map<string, number>();
  for (const v of (vs ?? []) as Array<{ shipping_id: number; shipping_status: string | null; shipping_substatus: string | null }>) {
    if (envioCancelado({ ...v, entregue_em: null }) || saiuDoVendedor({ entregue_em: null, ...v })) continue;
    const p = prazoDe.get(v.shipping_id)!;
    porPrazo.set(p, (porPrazo.get(p) ?? 0) + 1);
  }
  let n = 0;
  for (const [prazo, qtd] of porPrazo) {
    n += await deps.notificar(orgId, mensagemPreventivo(horaBrt(prazo), qtd), `envios_preventivo:${orgId}:${prazo}`);
  }
  return n;
}
