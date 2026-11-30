// Regra de período de Ads compartilhada (front via src/lib/sku-ads.ts e edge Deno). Sem imports do front.
// Dia = data BRT; hoje nunca entra no período.

const DIA_MS = 86_400_000;
const FMT_BRT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Data BRT (YYYY-MM-DD) do instante `ms`. */
export const diaBRT = (ms: number): string => FMT_BRT.format(new Date(ms));

const somarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);
const difDias = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DIA_MS);

export function diasEntre(desde: string, ate: string): string[] {
  const out: string[] = [];
  for (let d = desde; d <= ate; d = somarDias(d, 1)) out.push(d);
  return out;
}

/** A atribuição do dia fecha quando ele foi relido 15+ dias depois (D-1 + 14 dias de janela). Medido pelo
 *  coletado_em: com o worker parado, o dia continua em aberto por mais velho que seja. */
export const atribuicaoFinal = (dia: string, coletadoEm: string) => difDias(diaBRT(Date.parse(coletadoEm)), dia) >= 15;

/** Último dia BRT que a coleta ok leu (ela lê até D-1). */
export const ultimoDiaColetado = (ultimoOkEm: string | null): string | null =>
  ultimoOkEm ? somarDias(diaBRT(Date.parse(ultimoOkEm)), -1) : null;

/** Fim do período de Ads (painel e dossiê): ontem, ou anteontem enquanto a coleta do dia não rodou (ela roda
 *  ~11:17 BRT). Recuo de no máximo 1 dia: sync nulo ou worker parado → ontem, e a cobertura/aviso cobrem. */
export function fimDiasAds(agora: Date, ultimoOkEm: string | null): string {
  const ontem = somarDias(diaBRT(agora.getTime()), -1);
  const u = ultimoDiaColetado(ultimoOkEm);
  return u === somarDias(ontem, -1) ? u : ontem;
}

/** Último dia que uma coleta ok cobriu (ela lê até D-1). Coberto = dentro de [cobertura_desde, ultimoDia].
 *  Dentro da cobertura, dia sem linha = gasto zero real (conferido no worker: ele grava a série densa de
 *  todo grupo com gasto na janela; grupo sem gasto não tem linha). Fora dela = sem dado. */
export function diaCoberto(d: string, sync: { cobertura_desde: string | null; ultimo_ok_em: string | null }): boolean {
  const ultimoDia = ultimoDiaColetado(sync.ultimo_ok_em);
  return sync.cobertura_desde != null && ultimoDia != null && d >= sync.cobertura_desde && d <= ultimoDia;
}

export type PeriodoAgente = 'mes' | '7d' | '30d';

/** Janela de datas BRT inclusivas para as ferramentas de Ads dos agentes; fim = fimDiasAds. */
export function janelaAgente(
  periodo: string, agora: Date, ultimoOkEm: string | null,
): { estado: 'ok'; desde: string; ate: string } | { estado: 'aguardando_mes' | 'periodo_invalido' } {
  const ate = fimDiasAds(agora, ultimoOkEm);
  if (periodo === '7d' || periodo === '30d') {
    return { estado: 'ok', desde: somarDias(ate, -(Number.parseInt(periodo, 10) - 1)), ate };
  }
  if (periodo !== 'mes') return { estado: 'periodo_invalido' };
  const inicioMes = `${diaBRT(agora.getTime()).slice(0, 7)}-01`;
  return ate < inicioMes ? { estado: 'aguardando_mes' } : { estado: 'ok', desde: inicioMes, ate };
}
