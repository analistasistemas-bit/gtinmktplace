// ADR-0223: critério único de "item Mercado Envios Full". Estrito: só 'fulfillment'.
export type Logistica = 'propria' | 'fulfillment' | 'desconhecida';

export const MSG_FULL_OPERADOR =
  'Este anúncio está no Mercado Envios Full: o estoque é do Mercado Livre e o PubliAI não altera variações, quantidade nem encerra o anúncio. Faça a mudança no painel do Mercado Livre.';

/** Aviso do UPDATE que concluiu sem escrever a quantidade porque o item está no Full (familias.erro_mensagem em 'publicado'). */
export const AVISO_ESTOQUE_FULL =
  'Estoque não alterado: este anúncio está no Mercado Envios Full e o estoque é do Mercado Livre.';

export function ehFull(logisticType: string | null | undefined): boolean {
  return logisticType === 'fulfillment';
}

export function logisticaDaVenda(envio: { logistic: string | null } | null): Logistica {
  // Formato inválido (não texto, vazio) nunca vira própria: abre a obrigação durável.
  if (!envio || typeof envio.logistic !== 'string' || envio.logistic.trim() === '') return 'desconhecida';
  return envio.logistic === 'fulfillment' ? 'fulfillment' : 'propria';
}

export function ofertaTemFull(locais: Array<{ type: string }>, logisticas: Array<string | null>): boolean {
  return locais.some((l) => l.type === 'meli_facility') || logisticas.some(ehFull);
}
