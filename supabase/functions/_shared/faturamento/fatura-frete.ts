// ADR-0231 — frete de venda devolvida, lido na fatura do ML. Sem Deno/npm: testado no vitest.
// Fila ÚNICA: o limite de 5 chamadas/min do ML vale para o aplicativo inteiro, não por loja.
import { round2 } from '../dinheiro.ts';

export interface EnvioPendente { org_id: string; order_ids: number[] }
/** null = a fatura não trouxe o envio inteiro; o valor gravado antes fica como está. */
export interface FreteFatura { order_ids: number[]; cobrado: number | null; cancelado: number | null; devolucao: number | null }

export interface DepsFatura {
  /** Envios a ler de UMA loja (a mais prioritária fora de `excluir`). */
  pendentes(excluir: string[]): Promise<EnvioPendente[]>;
  token(orgId: string): Promise<string | null>;
  fatura(token: string, orderIds: number[]): Promise<{ status: number; body: unknown }>;
  gravar(orgId: string, linhas: FreteFatura[]): Promise<void>;
}

const MAX_CHAMADAS = 4;
const MAX_PEDIDOS = 20;

interface Lancamento { charge_info?: { detail_id?: number | string; detail_sub_type?: string; detail_amount?: number | string } | null }
interface PedidoFatura { order_id?: number | string; details?: Lancamento[] | null }

function resultados(body: unknown): PedidoFatura[] | null {
  const r = (body as { results?: unknown } | null)?.results;
  return Array.isArray(r) ? r as PedidoFatura[] : null;
}

export function resumirFatura(envios: EnvioPendente[], body: unknown): FreteFatura[] {
  const porPedido = new Map((resultados(body) ?? []).map((r) => [Number(r.order_id), r.details ?? []]));
  return envios.map(({ order_ids }) => {
    if (!order_ids.every((id) => porPedido.has(id))) return { order_ids, cobrado: null, cancelado: null, devolucao: null };
    // O lançamento de frete é do envio e vem em um pedido qualquer do pack; por id para nunca contar duas vezes.
    const porId = new Map<string, { tipo: string; valor: number }>();
    for (const id of order_ids) {
      for (const { charge_info: c } of porPedido.get(id)!) {
        if (c?.detail_id != null) porId.set(String(c.detail_id), { tipo: c.detail_sub_type ?? '', valor: Number(c.detail_amount) || 0 });
      }
    }
    const soma = (tipo: string) => round2([...porId.values()].reduce((s, l) => s + (l.tipo === tipo ? l.valor : 0), 0));
    return {
      order_ids, cobrado: soma('CXDE'), cancelado: soma('BXDE'),
      devolucao: Math.max(0, round2(soma('CXDED') - soma('BXDED'))),
    };
  });
}

/** O 429 da fatura às vezes vem dentro de um HTTP 400. */
const ehLimite = (status: number, body: unknown) =>
  status === 429 || (status === 400 && JSON.stringify(body ?? '').includes('[429]'));

export async function lerFaturas(deps: DepsFatura): Promise<{ chamadas: number; envios: number; limite: boolean }> {
  const puladas: string[] = [];
  let chamadas = 0, envios = 0;
  while (chamadas < MAX_CHAMADAS) {
    const fila = await deps.pendentes(puladas);
    if (fila.length === 0) break;
    const orgId = fila[0].org_id;
    const token = await deps.token(orgId);
    if (!token) { puladas.push(orgId); continue; }

    const lote: EnvioPendente[] = [];
    let pedidos = 0;
    for (const e of fila) {
      if (lote.length > 0 && pedidos + e.order_ids.length > MAX_PEDIDOS) break;
      lote.push(e);
      pedidos += e.order_ids.length;
    }
    chamadas += 1;
    const { status, body } = await deps.fatura(token, lote.flatMap((e) => e.order_ids));
    if (ehLimite(status, body)) return { chamadas, envios, limite: true };
    const recusado = status >= 400 && status < 500 && status !== 401 && status !== 403;
    if (!recusado && (status !== 200 || resultados(body) == null)) {
      console.error(`fatura do ML (org ${orgId}): HTTP ${status}`);
      puladas.push(orgId);
      continue;
    }
    if (recusado) console.error(`fatura do ML recusou o lote (org ${orgId}): HTTP ${status}`);
    await deps.gravar(orgId, resumirFatura(lote, recusado ? null : body));
    envios += lote.length;
  }
  return { chamadas, envios, limite: false };
}
