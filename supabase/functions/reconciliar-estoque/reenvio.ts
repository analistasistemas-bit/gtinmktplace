// ADR-0234: quem a reconciliação reenvia ao canal. Produto com diferença de estoque registrada fica fora, senão o
// reenvio desfaria, antes do aviso, a mudança feita direto no Mercado Livre.
import { JANELA_CONFIRMACAO_MS } from '../_shared/estoque/divergencia.ts';

export interface CasoAberto {
  org_id: string;
  codigo_pai: string;
  avisada_em: string | null;
  ultima_rodada: string;
}

/**
 * Caso avisado segura o reenvio até 48 h sem leitura: tolera rodadas perdidas ou SKU adiado, sem que uma conferência
 * parada desligue a rede para sempre.
 */
const JANELA_TRAVA_AVISADO_MS = 48 * 60 * 60 * 1000;

/** Caso sem leitura na janela não trava: 48 h se avisado, 13 h (a de confirmação) se não. */
export function produtosComCaso(casos: CasoAberto[], agora: Date): Set<string> {
  return new Set(casos
    .filter((c) => agora.getTime() - Date.parse(c.ultima_rodada)
      <= (c.avisada_em !== null ? JANELA_TRAVA_AVISADO_MS : JANELA_CONFIRMACAO_MS))
    .map((c) => `${c.org_id}|${c.codigo_pai}`));
}

/** `null` = não deu para saber o que travar: quem chama não reenvia nada. */
export async function lerProdutosComCaso(
  ler: () => Promise<CasoAberto[]>, agora: Date,
): Promise<Set<string> | null> {
  try {
    return produtosComCaso(await ler(), agora);
  } catch (e) {
    console.error('reconciliar_estoque_casos_falhou', e);
    return null;
  }
}

/** Chaves `org|codigo_pai`, sem repetição. */
export function alvosDoReenvio(
  movs: { org_id: string; codigo_pai: string }[], pendentes: Set<string>, comCaso: Set<string>,
): string[] {
  return [...new Set(movs.map((m) => `${m.org_id}|${m.codigo_pai}`))]
    .filter((chave) => !pendentes.has(chave) && !comCaso.has(chave));
}
