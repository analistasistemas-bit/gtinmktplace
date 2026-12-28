// ADR-0231 — frete de venda devolvida, lido na fatura do ML. Sem Deno/npm: testado no vitest.
// Fila ÚNICA: o limite de 5 chamadas/min do ML vale para o aplicativo inteiro, não por loja.
import { round2 } from '../dinheiro.ts';

/** `envio`: shipping_id (ou pack_id, ou order_id) no momento da leitura; a gravação só vale se ainda for o mesmo. */
export interface EnvioPendente { org_id: string; envio: number; order_ids: number[] }
/** null = a fatura não trouxe o envio inteiro; o valor gravado antes fica como está. */
export interface FreteFatura { envio: number; order_ids: number[]; cobrado: number | null; cancelado: number | null; devolucao: number | null }

export interface DepsFatura {
  /** Envios a ler de UMA loja: a que foi tentada há mais tempo, fora de `excluir` (rodízio). */
  pendentes(excluir: string[]): Promise<EnvioPendente[]>;
  token(orgId: string): Promise<string | null>;
  fatura(token: string, orderIds: number[]): Promise<{ status: number; body: unknown }>;
  /** `falha`: a chamada nem chegou a responder (rede, 5xx, 401/403); volta em 6 h em vez de 7 dias. */
  gravar(orgId: string, linhas: FreteFatura[], falha: boolean): Promise<void>;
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
  // Sem a lista `details` não dá para afirmar que o pedido não teve frete.
  const porPedido = new Map((resultados(body) ?? []).flatMap((r) => (Array.isArray(r.details) ? [[Number(r.order_id), r.details] as const] : [])));
  return envios.map(({ envio, order_ids }) => {
    if (!order_ids.every((id) => porPedido.has(id))) return { envio, order_ids, cobrado: null, cancelado: null, devolucao: null };
    // O lançamento de frete é do envio e vem em um pedido qualquer do pack; por id para nunca contar duas vezes.
    const porId = new Map<string, { tipo: string; valor: number }>();
    for (const id of order_ids) {
      for (const { charge_info: c } of porPedido.get(id)!) {
        if (c?.detail_id != null) porId.set(String(c.detail_id), { tipo: c.detail_sub_type ?? '', valor: Number(c.detail_amount) || 0 });
      }
    }
    const soma = (tipo: string) => round2([...porId.values()].reduce((s, l) => s + (l.tipo === tipo ? l.valor : 0), 0));
    return {
      envio, order_ids, cobrado: soma('CXDE'), cancelado: soma('BXDE'),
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
    // Envio com mais de 20 pedidos: várias páginas, somadas antes de gravar. Sem espaço na rodada, espera a próxima.
    // ponytail: envio com mais de 80 pedidos (sem caso real) é registrado e adiado, não lido; retomar entre rodadas se aparecer.
    const ids = lote.flatMap((e) => e.order_ids);
    const paginas = Array.from({ length: Math.ceil(ids.length / MAX_PEDIDOS) }, (_, i) => ids.slice(i * MAX_PEDIDOS, (i + 1) * MAX_PEDIDOS));
    if (paginas.length > MAX_CHAMADAS) {
      console.error(`fatura do ML (org ${orgId}): envio com ${ids.length} pedidos não cabe em uma rodada`);
      await deps.gravar(orgId, resumirFatura(lote, null), false);
      continue;
    }
    if (chamadas + paginas.length > MAX_CHAMADAS) break;

    const results: PedidoFatura[] = [];
    let recusado = false, falha: string | null = null;
    for (const pagina of paginas) {
      chamadas += 1;
      const r = await deps.fatura(token, pagina).catch((e: Error) => ({ status: 0, body: e.message as unknown }));
      if (ehLimite(r.status, r.body)) return { chamadas, envios, limite: true };
      if (r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 403) { recusado = true; break; }
      const lidos = r.status === 200 ? resultados(r.body) : null;
      if (!lidos) { falha = r.status === 0 ? String(r.body) : `HTTP ${r.status}`; break; }
      results.push(...lidos);
    }
    if (falha) {
      console.error(`fatura do ML (org ${orgId}): ${falha}`);
      await deps.gravar(orgId, resumirFatura(lote, null), true);
      puladas.push(orgId);
      continue;
    }
    if (recusado) console.error(`fatura do ML recusou o lote (org ${orgId})`);
    await deps.gravar(orgId, resumirFatura(lote, recusado ? null : { results }), false);
    envios += lote.length;
  }
  return { chamadas, envios, limite: false };
}
