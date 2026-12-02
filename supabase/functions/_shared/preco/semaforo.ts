// Cópia de src/lib/semaforo.ts para as edges (ADR-0190). Mudou lá, muda aqui.
import type { PisoPlanilha } from './tipo-piso.ts';
export type Semaforo = 'verde' | 'amarelo' | 'vermelho' | 'indisponivel';

/**
 * Semáforo "vale a pena publicar?" (ADR-0020). `liquido` = preço − comissão ML;
 * `piso` = PRECO (líquido mínimo desejado); `custo` = CUSTO (null = sem dado).
 * `regua` (ADR-0212): em `preco_venda` o PRECO é preço mínimo de venda, comparado ao preço pago (`preco`).
 */
export function calcularSemaforo(
  liquido: number | null,
  piso: number,
  custo: number | null,
  regua?: { modo: PisoPlanilha; preco: number | null },
): Semaforo {
  if (liquido == null) return 'indisponivel';
  // Prejuízo vence o piso: piso abaixo do custo nunca pinta de verde uma venda no vermelho.
  if (custo != null && custo > 0 && liquido < custo) return 'vermelho';
  if (regua?.modo === 'preco_venda') {
    if (regua.preco == null) return 'indisponivel';
    return regua.preco >= piso ? 'verde' : 'amarelo';
  }
  if (liquido >= piso) return 'verde';
  return 'amarelo';
}
