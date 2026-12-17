// Orçamento de tempo dos workers de UPDATE que escrevem estoque absoluto no ML (update-familia-ml, saga UP,
// publicar-split-ml). A edge morre aos 150 s e a QStash reentrega: tudo o que vem depois do 1º PUT tem que caber.
// Pior caso depois do corte do PUT: trava 15 s + PUT 20 s + releitura 20 s = 130 s; a gravação começa até 130 s e
// termina até 145 s (cliente com 15 s, `_shared/supabase-prazo.ts`).

/** Passado este prazo desde o início da mensagem, nenhum envio novo ao ML sai (antes da 1ª escrita = retry). */
export const PRAZO_ANTES_DO_PUT_MS = 75_000;
/** Depois de escrever, só começa uma gravação no banco antes deste ponto; passou dele, o worker responde já. */
export const PRAZO_GRAVACAO_MS = 130_000;
/** Rodada 4 (17/12): teto de tudo o que corre depois da escrita (passos e efeitos secundários). A edge morre aos 150 s. */
export const PRAZO_EFEITOS_MS = 140_000;

/**
 * Corre `passo` contra `restanteMs`. Estourou: rejeita (o passo segue solto; ninguém o espera). Rodada 4 (17/12): um
 * portão de tempo só no começo não segura passo com várias chamadas (3 × 15 s) nem fetch sem prazo.
 */
export function correrNoPrazo<T>(passo: () => Promise<T>, restanteMs: number): Promise<T> {
  const estourou = () => new Error('Prazo esgotado depois de enviar ao Mercado Livre.');
  if (restanteMs <= 0) return Promise.reject(estourou());
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, rejeitar) => { timer = setTimeout(() => rejeitar(estourou()), restanteMs); });
  return Promise.race([passo(), limite]).finally(() => clearTimeout(timer));
}

const TENTATIVAS_GRAVACAO = 3;
const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Incidente 16-17/12/2026: gravação no banco DEPOIS que o ML já foi escrito. O estoque vai em valor absoluto, então
 * o envio nunca se repete: aqui só a gravação é repetida (3 vezes, pausa crescente). Nunca lança; `false` = desistiu
 * (o chamador loga e responde 200; a varredura do ADR-0226 destrava a família presa em `publicando`).
 */
export async function gravarAposEscrita(
  gravar: () => PromiseLike<{ error: { message: string } | null }>, rotulo: string,
  esperar: (ms: number) => Promise<void> = dormir, podeTentar: () => boolean = () => true,
): Promise<boolean> {
  for (let i = 1; i <= TENTATIVAS_GRAVACAO; i++) {
    // Sem tempo para mais uma tentativa antes do corte da edge: desiste (o chamador responde 200 já).
    if (!podeTentar()) { console.error(`${rotulo}: sem tempo para gravar (tentativa ${i})`); return false; }
    let motivo: string;
    try {
      const { error } = await gravar();
      if (!error) return true;
      motivo = error.message;
    } catch (e) {
      motivo = e instanceof Error ? e.message : String(e);
    }
    console.error(`${rotulo}: gravação ${i}/${TENTATIVAS_GRAVACAO} falhou: ${motivo}`);
    if (i < TENTATIVAS_GRAVACAO) await esperar(500 * i);
  }
  return false;
}
