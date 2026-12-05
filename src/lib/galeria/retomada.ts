// Revisão Codex (rodadas 1 e 2): painel desmontado (navegou para outra tela) com cobrança pendente segue confirmando
// fora do React: ids que o painel entrega (memória, para quando o sessionStorage não grava) + `galeria:exibir:<ml>`,
// com intervalo crescente 5 s → 60 s, até esvaziar, até recusa definitiva (4xx: a pendência fica no storage para a
// próxima abertura) ou até o painel do mesmo anúncio montar de novo (ele assume). Uma retomada por anúncio.
// `confirmarUma` é o ponto único da chamada: painel e retomada compartilham a confirmação em voo (sem duplicar).
// RPC idempotente: repetir nunca cobra duas vezes.
import { confirmarExibicao, type Res } from './api';
import { lerAConfirmar, removerAConfirmar } from './pendencias';

const INICIO_MS = 5_000;
const TETO_MS = 60_000;
type Resposta = Res<{ cobradas: number }>;
interface Retomada { timer?: ReturnType<typeof setTimeout>; memoria: Set<string> }
const ativas = new Map<string, Retomada>();
const emVoo = new Map<string, Promise<Resposta>>();

/** Falha que pode passar sozinha (rede, 5xx): vale repetir. 4xx é recusa definitiva. */
export const transitoria = (r: Resposta) => !r.ok && (r.erro === 'rede' || r.status === 0 || r.status >= 500);

export function confirmarUma(ml: string, id: string): Promise<Resposta> {
  const chave = `${ml}\n${id}`;
  let p = emVoo.get(chave);
  if (!p) {
    p = confirmarExibicao(ml, [id]).finally(() => emVoo.delete(chave));
    emVoo.set(chave, p);
  }
  return p;
}

export const retomadaAtiva = (ml: string) => ativas.has(ml);

export function pararRetomada(ml: string) {
  clearTimeout(ativas.get(ml)?.timer);
  ativas.delete(ml);
}

export function retomarConfirmacoes(ml: string, daMemoria: Iterable<string> = []) {
  const eu: Retomada = { memoria: new Set(daMemoria) };
  const pendentes = () => [...new Set([...eu.memoria, ...lerAConfirmar(ml)])];
  if (ativas.has(ml) || pendentes().length === 0) return;
  ativas.set(ml, eu);
  const passo = (atraso: number) => {
    eu.timer = setTimeout(async () => {
      for (const id of pendentes()) {
        if (ativas.get(ml) !== eu) return; // o painel voltou e assumiu
        const r = await confirmarUma(ml, id);
        if (r.ok) { eu.memoria.delete(id); removerAConfirmar(ml, id); }
        else if (!transitoria(r)) { if (ativas.get(ml) === eu) ativas.delete(ml); return; }
      }
      if (ativas.get(ml) !== eu) return;
      if (pendentes().length === 0) { ativas.delete(ml); return; }
      passo(Math.min(atraso * 2, TETO_MS));
    }, atraso);
  };
  passo(INICIO_MS);
}
