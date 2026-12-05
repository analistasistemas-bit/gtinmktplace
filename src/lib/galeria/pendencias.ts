// Galeria (ADR-0201/0215, revisão Codex 05/12): o que a aba ainda deve ao servidor sobrevive a recarga e a desmontar.
// - Confirmações pendentes: imagens que ESTA aba exibiu e validou e cuja cobrança ainda não teve resposta ok.
// - Pedidos incertos: envio do galeria-gerar sem resposta definitiva; reabrir o mesmo cartão repete o MESMO pedido_id
//   (a edge é idempotente por pedido_id). Expira em 15 min (a edge termina bem antes).
// sessionStorage por ml_item_id: só esta aba (localStorage cruzaria abas e contas). Indisponível/corrompido = vazio.
const EXPIRA_MS = 15 * 60_000;

export interface PedidoIncerto {
  pedido_id: string; cores: string[]; missoes: number[]; correcao: string | null; correcao_de: string | null; em: number;
}

function ler(chave: string): unknown[] {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(chave) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}
function gravar(chave: string, v: unknown[]) {
  try {
    if (v.length === 0) sessionStorage.removeItem(chave);
    else sessionStorage.setItem(chave, JSON.stringify(v));
  } catch { /* sem storage: fica só a memória da tela */ }
}

const chaveExibir = (ml: string) => `galeria:exibir:${ml}`;
export const lerAConfirmar = (ml: string): string[] => ler(chaveExibir(ml)).filter((x): x is string => typeof x === 'string');
export function adicionarAConfirmar(ml: string, id: string) {
  const a = lerAConfirmar(ml);
  if (!a.includes(id)) gravar(chaveExibir(ml), [...a, id]);
}
export const removerAConfirmar = (ml: string, id: string) => gravar(chaveExibir(ml), lerAConfirmar(ml).filter((x) => x !== id));

const chaveIncerto = (ml: string) => `galeria:pedido-incerto:${ml}`;
const valido = (r: unknown): r is PedidoIncerto => {
  const x = r as PedidoIncerto | null;
  return !!x && typeof x.pedido_id === 'string' && Array.isArray(x.cores) && Array.isArray(x.missoes) && typeof x.em === 'number';
};
/** Os que ainda valem (não expirados); regrava sem os expirados. */
export function lerPedidosIncertos(ml: string): PedidoIncerto[] {
  const todos = ler(chaveIncerto(ml));
  const vivos = todos.filter(valido).filter((r) => Date.now() - r.em <= EXPIRA_MS);
  if (vivos.length !== todos.length) gravar(chaveIncerto(ml), vivos);
  return vivos;
}
export function guardarPedidoIncerto(ml: string, r: PedidoIncerto) {
  gravar(chaveIncerto(ml), [...lerPedidosIncertos(ml).filter((x) => x.pedido_id !== r.pedido_id), r]);
}
export function apagarPedidosListados(ml: string, pedidoIds: Iterable<string>) {
  const fora = new Set(pedidoIds);
  const atuais = lerPedidosIncertos(ml);
  const resto = atuais.filter((r) => !fora.has(r.pedido_id));
  if (resto.length !== atuais.length) gravar(chaveIncerto(ml), resto);
}
export const apagarPedidoIncerto = (ml: string, pedidoId: string) => apagarPedidosListados(ml, [pedidoId]);
