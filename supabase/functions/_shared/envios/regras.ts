// ADR-0217 — regras puras de Envios (prazo de despacho, punição, agenda, reputação, mensagens).
// Módulo sem Deno/IO: usado pela edge `envios-despacho` e pela aba Envios do front.
import { diaBrt } from '../notificacoes/gerencial/janelas.ts';

// Cópia de `blocos` (notificacoes/telegram.ts): importar telegram.ts puxaria `Intl.Segmenter` para o build do front.
type Linha = string | null | false | undefined;
const blocos = (...bs: Linha[][]): string =>
  bs.map((b) => b.filter((l): l is string => !!l)).filter((b) => b.length).map((b) => b.join('\n')).join('\n\n');

export type Situacao =
  | 'sem_prazo' | 'no_prazo' | 'vence_hoje' | 'atrasado_nao_despachado'
  | 'entregue_no_prazo' | 'fora_do_horario' | 'fora_do_dia' | 'cancelado';

export interface EnvioEstado {
  prazo: string | null;
  entregue_em: string | null;
  cancelado: boolean;
  sla_status?: string | null;
  shipping_status?: string | null;
  shipping_substatus?: string | null;
  venda_status?: string | null;
}

// Substatus em que o pacote já saiu do vendedor (mesma lista de src/lib/ml-status.ts).
const SUBSTATUS_SAIU = new Set(['dropped_off', 'picked_up', 'in_hub', 'in_warehouse', 'arrived_at_warehouse', 'in_packing_list']);
const STATUS_SAIU = new Set(['shipped', 'delivered', 'not_delivered']);

const ms = (iso: string) => Date.parse(iso);
const BRT_MS = 3 * 3600_000;

export function saiuDoVendedor(e: Pick<EnvioEstado, 'entregue_em' | 'shipping_status' | 'shipping_substatus'>): boolean {
  return !!e.entregue_em || STATUS_SAIU.has(e.shipping_status ?? '') || SUBSTATUS_SAIU.has(e.shipping_substatus ?? '');
}

/** Cancelado antes de sair do vendedor. Na fraude o ML cancela o pedido e deixa o envio `pending/fraudulent`. */
export function envioCancelado(
  e: Pick<EnvioEstado, 'entregue_em' | 'shipping_status' | 'shipping_substatus'> & { cancelado?: boolean; venda_status?: string | null },
): boolean {
  return !!e.cancelado || e.shipping_status === 'cancelled' || e.shipping_substatus === 'fraudulent'
    || (e.venda_status === 'cancelled' && !saiuDoVendedor(e));
}

/** Situação do despacho (glossário "Situação do despacho"). Dia sempre em BRT. */
export function situacaoDespacho(e: EnvioEstado, agora: Date): Situacao {
  if (envioCancelado(e)) return 'cancelado';
  if (saiuDoVendedor(e)) {
    // Nunca lido no ML (carga dos 60 dias ainda não chegou): sem sinal, não presume "no prazo".
    if (!e.sla_status && !e.prazo && !e.entregue_em) return 'sem_prazo';
    if (!e.entregue_em || !e.prazo) return e.sla_status === 'delayed' ? 'fora_do_horario' : 'entregue_no_prazo';
    if (ms(e.entregue_em) <= ms(e.prazo)) return 'entregue_no_prazo';
    return diaBrt(new Date(e.entregue_em)) === diaBrt(new Date(e.prazo)) ? 'fora_do_horario' : 'fora_do_dia';
  }
  if (!e.prazo) return 'sem_prazo';
  if (agora.getTime() > ms(e.prazo)) return 'atrasado_nao_despachado';
  return diaBrt(agora) === diaBrt(new Date(e.prazo)) ? 'vence_hoje' : 'no_prazo';
}

const SEIS_HORAS = 6 * 3600_000;

/** O envio sai da varredura? Cancelado; ou entregue e (punição do ML com data, ou 6 h após entrega e prazo). */
export function envioFinal(
  e: { prazo: string | null; entregue_em: string | null; cancelado: boolean; sla_status: string | null; punido_em: string | null },
  agora: Date,
): boolean {
  if (e.cancelado) return true;
  if (!e.entregue_em) return false;
  if (e.sla_status === 'delayed' && e.punido_em) return true;
  const base = Math.max(ms(e.entregue_em), e.prazo ? ms(e.prazo) : 0);
  // delayed sem a data da punição (/delays falhou): relê por até 48 h antes de desistir.
  return agora.getTime() - base >= (e.sla_status === 'delayed' ? 8 * SEIS_HORAS : SEIS_HORAS);
}

export interface EventoHistorico { date: string; status: string | null; substatus: string | null }

/** Hora em que o pacote saiu do vendedor (1º dropped_off/picked_up/shipped do /history), ISO UTC. */
export function extrairEntrega(hist: EventoHistorico[] | null | undefined): string | null {
  // Só a lista de eventos (exige `x-format-new: true`); o formato antigo é objeto `date_history` → null.
  const tempos = (Array.isArray(hist) ? hist : [])
    .filter((h) => SUBSTATUS_SAIU.has(h.substatus ?? '') || STATUS_SAIU.has(h.status ?? ''))
    .map((h) => ms(h.date)).filter((t) => Number.isFinite(t));
  return tempos.length ? new Date(Math.min(...tempos)).toISOString() : null;
}

export const maisCedo = (a: string | null, b: string | null): string | null =>
  (a && b ? (ms(a) <= ms(b) ? a : b) : a ?? b);

/**
 * O atraso (`delayed`) deixou a reputação intacta? A API do ML não informa; a regra foi medida contra o painel dele
 * (ADR-0217, adendo 23/12): etiqueta impressa até o prazo e entrega no mesmo dia não afetaram em 64 de 65 vendas e
 * 75 de 75 envios. Fora disso, pode afetar (false). null = ainda não dá para saber.
 */
export function atrasoSemImpacto(
  prazo: string | null, hist: EventoHistorico[] | null, agora: Date, entregueConhecida: string | null = null,
): boolean | null {
  if (!prazo || !Array.isArray(hist) || !hist.length) return null;
  const entregue = maisCedo(extrairEntrega(hist), entregueConhecida); // histórico parcial não atrasa a entrega já lida
  const impressoes = hist.filter((h) => h.substatus === 'printed');
  if (!impressoes.length && entregue) return null; // pacote entregue sempre teve etiqueta: histórico incompleto
  if (!impressoes.some((h) => ms(h.date) <= ms(prazo))) return false;
  const mesmoDia = diaBrt(new Date(entregue ?? agora)) === diaBrt(new Date(prazo));
  // Ainda com o vendedor no dia do prazo: a entrega de hoje decide.
  return mesmoDia ? (entregue ? true : null) : false;
}

// ---- Agenda de despacho ----------------------------------------------------------------------------------------

export const DIAS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
export type DiaSemana = (typeof DIAS)[number];
export const ROTULO_DIA: Record<DiaSemana, string> = {
  monday: 'Seg', tuesday: 'Ter', wednesday: 'Qua', thursday: 'Qui', friday: 'Sex', saturday: 'Sáb', sunday: 'Dom',
};
export interface DiaAgenda { work: boolean; corte: string | null; limite: string | null }
export interface Agenda { tipo: string; dias: Record<DiaSemana, DiaAgenda> }

const hhmm = (v: unknown) => (typeof v === 'string' && /^\d{2}:\d{2}$/.test(v) ? v : null);

/** Normaliza `GET /users/{id}/shipping/schedule/{tipo}`: corte = `cutoff`, limite = `from` (Agências/Correios). */
export function normalizarAgenda(tipo: string, raw: unknown): Agenda | null {
  const sch = (raw as { schedule?: Record<string, { work?: boolean; detail?: Array<{ cutoff?: string; from?: string }> | null }> })?.schedule;
  if (!sch || typeof sch !== 'object') return null;
  const dias = {} as Record<DiaSemana, DiaAgenda>;
  for (const d of DIAS) {
    const det = sch[d]?.detail?.[0];
    const work = !!sch[d]?.work && !!det;
    dias[d] = { work, corte: work ? hhmm(det?.cutoff) : null, limite: work ? hhmm(det?.from) : null };
  }
  return { tipo, dias };
}

/** Índice do dia da semana em BRT (0 = segunda … 6 = domingo). */
export function indiceDiaBrt(agora: Date): number {
  return (new Date(agora.getTime() - BRT_MS).getUTCDay() + 6) % 7;
}

const igual = (a: DiaAgenda, b: DiaAgenda) => a.work === b.work && a.corte === b.corte && a.limite === b.limite;

/** Dias de hoje (índice) até domingo cuja agenda mudou; troca de tipo logístico muda todos. */
export function diffAgenda(antes: Agenda | null, atual: Agenda, hojeIdx: number): DiaSemana[] {
  if (!antes) return [];
  return DIAS.slice(hojeIdx).filter((d) => antes.tipo !== atual.tipo || !igual(antes.dias[d], atual.dias[d]));
}

// ---- Reputação ---------------------------------------------------------------------------------------------------

export const NIVEIS = ['1_red', '2_orange', '3_yellow', '4_light_green', '5_green'] as const;
export const ROTULO_NIVEL: Record<string, string> = {
  '1_red': '🔴 Vermelho', '2_orange': '🟠 Laranja', '3_yellow': '🟡 Amarelo', '4_light_green': '🟢 Verde-claro', '5_green': '🟢 Verde',
};
export const rotuloNivel = (n: string | null | undefined) => (n && ROTULO_NIVEL[n]) || 'Sem reputação ainda';
export const pct = (rate: number) => `${(rate * 100).toFixed(2).replace('.', ',')}%`;

// ---- Mensagens Telegram (layout em blocos, ADR-0190) ------------------------------------------------------------

const RODAPE = 'Ver no PubliAI › Faturamento › Envios';
const p2 = (n: number) => String(n).padStart(2, '0');
function brt(iso: string): { dia: string; hora: string } {
  const d = new Date(ms(iso) - BRT_MS);
  return { dia: `${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)}`, hora: `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}` };
}
export const horaBrt = (iso: string) => brt(iso).hora;
export const diaHoraBrt = (iso: string) => { const b = brt(iso); return `${b.dia} ${b.hora}`; };

export function mensagemAgendaSemana(
  a: Agenda, rep: { nivel: string | null; atrasos?: { value: number; rate: number } | null } | null, semanaDe: string,
): string {
  const com = DIAS.filter((d) => a.dias[d].work);
  const sem = DIAS.filter((d) => !a.dias[d].work).map((d) => ROTULO_DIA[d]);
  return blocos(
    [`🚚 Horário de despacho da semana (${semanaDe})`],
    com.map((d) => `${ROTULO_DIA[d]} · vendas até ${a.dias[d].corte ?? '?'} · levar até ${a.dias[d].limite ?? '?'}`),
    [sem.length ? `Sem despacho: ${sem.join(', ')}` : null],
    rep ? [`Reputação: ${rotuloNivel(rep.nivel)}`, rep.atrasos ? `Atrasos: ${rep.atrasos.value} (${pct(rep.atrasos.rate)})` : null] : [],
    [RODAPE],
  );
}

export function mensagemAgendaMudou(antes: Agenda, atual: Agenda, dias: DiaSemana[]): string {
  const linhas: string[] = [];
  if (antes.tipo !== atual.tipo) linhas.push('O tipo de envio da conta mudou.');
  for (const d of dias) {
    const [a, n] = [antes.dias[d], atual.dias[d]];
    const r = ROTULO_DIA[d];
    if (!n.work) { linhas.push(`${r} · sem despacho${a.work ? ` (antes levar até ${a.limite})` : ''}`); continue; }
    if (a.limite !== n.limite || !a.work) linhas.push(`${r} · levar até ${n.limite}${a.work ? ` (antes ${a.limite})` : ' (antes sem despacho)'}`);
    if (a.work && a.corte !== n.corte) linhas.push(`${r} · vendas até ${n.corte} (antes ${a.corte})`);
  }
  return blocos(['⚠️ Horário de despacho mudou'], linhas, [RODAPE]);
}

export function mensagemPreventivo(limite: string, n: number): string {
  return blocos(
    [`⏰ Limite de hoje às ${limite}: falta cerca de 1 h`],
    [n === 1 ? '1 venda ainda não entregue na agência' : `${n} vendas ainda não entregues na agência`],
    [RODAPE],
  );
}

export interface PunidaMsg { orderId: number; titulo: string | null; prazo: string | null; entregue_em: string | null }
const MAX_LISTA = 20;

export function mensagemPunidas(itens: PunidaMsg[], envios: number): string {
  const n = itens.length;
  const lista = itens.slice(0, MAX_LISTA).map((i) => [
    `#${i.orderId}${i.titulo ? ` · ${i.titulo}` : ''}`,
    `prazo ${i.prazo ? diaHoraBrt(i.prazo) : '?'} · ${i.entregue_em ? `entregue ${diaHoraBrt(i.entregue_em)}` : 'ainda não entregue'}`,
  ]);
  return blocos(
    [`🔴 ${n === 1 ? '1 venda' : `${n} vendas`} (${envios === 1 ? '1 envio' : `${envios} envios`}) com atraso que pode afetar a reputação`],
    ...lista,
    [n > MAX_LISTA ? `e mais ${n - MAX_LISTA}` : null],
    [RODAPE],
  );
}

export function mensagemCorMudou(de: string | null, para: string | null, atrasos?: { value: number; rate: number } | null): string {
  return blocos(
    ['⚠️ Reputação mudou'],
    [`${rotuloNivel(de)} → ${rotuloNivel(para)}`, atrasos ? `Atrasos: ${atrasos.value} (${pct(atrasos.rate)})` : null],
    [RODAPE],
  );
}
