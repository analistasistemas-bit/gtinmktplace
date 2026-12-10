// Falha TRANSITÓRIA de infraestrutura (DNS, Cloudflare, gateway, rede) ao falar com o Supabase.
//
// Incidente de 2026-12-10: o Cloudflare devolveu a página HTML "Error 1001 – DNS resolution error"
// no lugar do JSON do PostgREST. O supabase-js trata o corpo não-JSON como `error.message`, então
// (1) `resolverOrigemEstoque` falhou na primeira tentativa e (2) o alerta do Telegram saiu com a página
// HTML inteira. Duas correções, uma por sintoma: retry curto aqui e resumo curto da mensagem.

export interface ErroLike {
  message?: string;
  code?: string;
}

/** Corpo de página de erro de proxy/CDN no lugar da resposta da API. */
const PADROES_INFRA: RegExp[] = [
  /<!doctype html/i,
  /<html[\s>]/i,
  /DNS resolution error/i,
  /fetch failed/i,
  /failed to fetch/i,
  /error sending request/i,
  /network (error|request failed)/i,
  /ECONN(RESET|REFUSED|ABORTED)/i,
  /ENOTFOUND|EAI_AGAIN|ETIMEDOUT/i,
  /connection (closed|reset|refused)/i,
  /bad gateway|service unavailable|gateway time-?out/i,
];

/** 408 e 5xx de gateway/CDN (502–504 e 520–530 do Cloudflare, onde 530 acompanha o erro 1001). */
function statusTransitorio(status: number | undefined): boolean {
  if (status == null) return false;
  return status === 408 || (status >= 502 && status <= 504) || (status >= 520 && status <= 530);
}

/** `true` quando o erro é da infraestrutura entre nós e o Supabase — nunca da regra de negócio. */
export function erroDeInfra(erro: ErroLike | null | undefined, status?: number): boolean {
  if (!erro) return false;
  if (statusTransitorio(status)) return true;
  const msg = erro.message ?? '';
  return PADROES_INFRA.some((p) => p.test(msg));
}

export interface OpcoesRetryInfra {
  /** Total de tentativas, incluindo a primeira. Padrão 3. */
  tentativas?: number;
  /** Espera antes da 2ª tentativa; a seguinte multiplica por 3. Padrão 300 ms. */
  baseMs?: number;
  /** Injetável para teste; padrão `setTimeout`. */
  esperar?: (ms: number) => Promise<void>;
  /** Jitter em [0,1); injetável para teste. */
  aleatorio?: () => number;
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Repete `f` só enquanto o erro for de infraestrutura, com backoff exponencial e jitter
 * (~300 ms, ~900 ms ±50%). Qualquer outro erro — ou sucesso — volta na hora, sem espera.
 *
 * Só use em leitura ou em operação idempotente: repetir uma chamada cujo primeiro envio pode ter
 * sido aplicado não é seguro para escrita sem chave de idempotência.
 */
export async function comRetryInfra<T extends { error: ErroLike | null; status?: number }>(
  f: () => PromiseLike<T>,
  opts: OpcoesRetryInfra = {},
): Promise<T> {
  const { tentativas = 3, baseMs = 300, esperar = dormir, aleatorio = Math.random } = opts;
  let r = await f();
  for (let i = 1; i < tentativas && erroDeInfra(r.error, r.status); i++) {
    await esperar(baseMs * 3 ** (i - 1) * (0.5 + aleatorio()));
    r = await f();
  }
  return r;
}

const LIMITE_MENSAGEM = 300;

/**
 * Mensagem de erro própria para log e alerta: página HTML vira uma linha (usa o `<title>`),
 * e qualquer texto longo é cortado. Alerta de operador nunca deve carregar HTML.
 */
export function resumirErro(message: string | null | undefined): string {
  const bruto = (message ?? '').trim();
  if (/<!doctype html|<html[\s>]/i.test(bruto)) {
    const titulo = bruto.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, ' ').trim();
    return `Supabase/Cloudflare indisponível${titulo ? ` (${titulo})` : ' (resposta HTML inesperada)'}`
      .slice(0, LIMITE_MENSAGEM);
  }
  return bruto.length > LIMITE_MENSAGEM ? `${bruto.slice(0, LIMITE_MENSAGEM)}…` : bruto;
}
