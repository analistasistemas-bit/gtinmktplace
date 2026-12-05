// Revisão Codex (rodada 1): painel desmontado (navegou para outra tela) com cobrança pendente segue confirmando fora
// do React, lendo `galeria:exibir:<ml>`, com intervalo crescente 5 s → 60 s, até esvaziar ou o painel do mesmo anúncio
// montar de novo (ele assume). No máximo uma retomada por anúncio. RPC idempotente: repetir nunca cobra duas vezes.
import { confirmarExibicao } from './api';
import { lerAConfirmar, removerAConfirmar } from './pendencias';

const INICIO_MS = 5_000;
const TETO_MS = 60_000;
const ativas = new Map<string, { timer?: ReturnType<typeof setTimeout> }>();

export const retomadaAtiva = (ml: string) => ativas.has(ml);

export function pararRetomada(ml: string) {
  clearTimeout(ativas.get(ml)?.timer);
  ativas.delete(ml);
}

export function retomarConfirmacoes(ml: string) {
  if (ativas.has(ml) || lerAConfirmar(ml).length === 0) return;
  const eu: { timer?: ReturnType<typeof setTimeout> } = {};
  ativas.set(ml, eu);
  const passo = (atraso: number) => {
    eu.timer = setTimeout(async () => {
      for (const id of lerAConfirmar(ml)) {
        if (ativas.get(ml) !== eu) return; // o painel voltou e assumiu
        const r = await confirmarExibicao(ml, [id]);
        if (r.ok) removerAConfirmar(ml, id);
      }
      if (ativas.get(ml) !== eu) return;
      if (lerAConfirmar(ml).length === 0) { ativas.delete(ml); return; }
      passo(Math.min(atraso * 2, TETO_MS));
    }, atraso);
  };
  passo(INICIO_MS);
}
