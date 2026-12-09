// ADR-0181 (adendo 09/12/2026) — leitura pura do envio de retorno e da nota original da venda, para a seção
// Devoluções do pacote do contador. Sem Deno/npm: testável por vitest. A IO fica em devolucoes-io.ts.

export interface NotaOriginalItem {
  sku: string | null; descricao: string | null; ncm: string | null; cfop: string | null; csosn: string | null;
  quantidade: number | null; valorC: number | null; descontoC: number | null;
}
export interface NotaOriginal {
  chave: string | null; numero: string | null; serie: string | null; emissao: string | null; cancelada: boolean;
  destinatario: { nome: string | null; documento: string | null; uf: string | null };
  itens: NotaOriginalItem[];
}

export type EstadoRetorno =
  | { tipo: 'recebida'; recebidaEm: string; destino: 'vendedor' | 'outro' }
  | { tipo: 'final_sem_entrega' }
  | { tipo: 'em_transito' };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null);
const txt = (v: unknown): string | null => (v == null || v === '' ? null : String(v));
const numero = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** Centavos exatos pelo TEXTO do decimal (mesmo critério de src/lib/pacote-contador/ler.ts), sem float. */
const centavos = (v: unknown): number | null => {
  const n = numero(v);
  if (n == null || n < 0) return null;
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(n));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
};

/** Recorte da nota de venda do Faturador do ML (GET /users/{conta}/invoices/orders/{pedido}). null = sem forma de nota. */
export function lerNotaOriginal(invoice: unknown): NotaOriginal | null {
  const inv = obj(invoice);
  if (!inv) return null;
  const at = obj(inv.attributes) ?? {};
  const itensBrutos = Array.isArray(inv.items) ? inv.items : [];
  const chaveBruta = txt(at.invoice_key) ?? txt(inv.invoice_key);
  if (!chaveBruta && itensBrutos.length === 0) return null;
  const dest = obj(inv.recipient) ?? {};
  const ids = obj(dest.identifications) ?? {};
  return {
    chave: chaveBruta && /^\d{44}$/.test(chaveBruta) ? chaveBruta : null,
    numero: txt(inv.invoice_number), serie: txt(inv.invoice_series), emissao: txt(inv.issued_date),
    cancelada: at.cancellation_date != null,
    destinatario: { nome: txt(dest.name), documento: txt(ids.cpf) ?? txt(ids.cnpj), uf: txt(obj(dest.address)?.state) },
    itens: itensBrutos.map((i): NotaOriginalItem => {
      const it = obj(i) ?? {};
      const fiscal = obj(obj(it.fiscal_data)?.attributes) ?? {};
      return {
        sku: txt(obj(it.attributes)?.sku), descricao: txt(it.product_name),
        ncm: txt(fiscal.ncm), cfop: txt(fiscal.cfop), csosn: txt(fiscal.csosn),
        quantidade: numero(it.quantity), valorC: centavos(it.total_amount), descontoC: centavos(obj(it.discount_amount)?.unconditional),
      };
    }),
  };
}

const FINAIS_SEM_ENTREGA = new Set(['cancelled', 'not_delivered', 'returned']);

/** Envio de retorno (GET /shipments/{id}). `date_delivered` = chegou; `receiver_id` diz para quem. */
export function lerEstadoRetorno(shipment: unknown, contaExternaId: string): EstadoRetorno {
  const s = obj(shipment);
  if (!s) return { tipo: 'em_transito' };
  const entregue = txt(obj(s.status_history)?.date_delivered);
  if (entregue) return { tipo: 'recebida', recebidaEm: entregue, destino: String(s.receiver_id ?? '') === String(contaExternaId) ? 'vendedor' : 'outro' };
  return FINAIS_SEM_ENTREGA.has(String(s.status ?? '')) ? { tipo: 'final_sem_entrega' } : { tipo: 'em_transito' };
}

export interface LinhaRetorno {
  recebida_em: string | null; retorno_checado_em: string | null; return_shipment_id: number | null; nota_checada_em: string | null;
}
export interface LeiturasRetorno {
  shipmentId?: number | null;
  estado?: EstadoRetorno;
  nota?: { tipo: 'ok'; nota: NotaOriginal } | { tipo: 'nao_existe' };
}

/** O que gravar na linha. Só transições (null → valor): leitura sem novidade devolve {} e nada é gravado (Disk IO). */
export function patchRetorno(linha: LinhaRetorno, l: LeiturasRetorno, agoraIso: string): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  if (l.shipmentId != null && linha.return_shipment_id == null) p.return_shipment_id = l.shipmentId;
  if (linha.recebida_em == null && linha.retorno_checado_em == null && l.estado) {
    if (l.estado.tipo === 'recebida') {
      p.recebida_em = l.estado.recebidaEm;
      p.retorno_destino = l.estado.destino;
      p.recebida_detectada_em = agoraIso;
    } else if (l.estado.tipo === 'final_sem_entrega') p.retorno_checado_em = agoraIso;
  }
  if (linha.nota_checada_em == null && l.nota) {
    if (l.nota.tipo === 'ok') p.nota_original = l.nota.nota;
    p.nota_checada_em = agoraIso;
  }
  return p;
}
