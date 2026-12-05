// Cobrança = exibição (ADR-0201): fila ÚNICA de confirmação por anúncio, fora do React (revisão Codex rodada 3).
// O painel só `adicionar` a imagem que passou em `imagemValida` nesta aba; a fila confirma sozinha, monte ou desmonte
// o painel. Fonte de verdade: memória do módulo, espelhada em `galeria:exibir:<ml>` (sessionStorage); a 1ª vez que o
// anúncio é usado une o que estava guardado. Storage falhando = só memória.
// - ok → sai da memória e do storage e avisa os ouvintes (o painel marca `exibida` local).
// - status 0 ou ≥ 500 (decide o STATUS, nunca o rótulo) → repete com intervalo 5 s → 60 s.
// - 4xx → pausa SÓ aquele id (continua no storage) até `retomarPausados` (próxima montagem do painel).
// Uma confirmação em voo por anúncio+imagem. RPC idempotente: repetir nunca cobra duas vezes.
import { confirmarExibicao } from './api';
import { adicionarAConfirmar, lerAConfirmar, removerAConfirmar } from './pendencias';

const INICIO_MS = 5_000;
const TETO_MS = 60_000;

interface Fila {
  ativos: Set<string>; pausados: Set<string>; emVoo: Set<string>; ouvintes: Set<(id: string) => void>;
  timer?: ReturnType<typeof setTimeout>; atraso: number;
}
const filas = new Map<string, Fila>();

function fila(ml: string): Fila {
  let f = filas.get(ml);
  if (!f) {
    f = { ativos: new Set(lerAConfirmar(ml)), pausados: new Set(), emVoo: new Set(), ouvintes: new Set(), atraso: INICIO_MS };
    filas.set(ml, f);
  }
  return f;
}

/** `so`: tenta só esse id, sem mexer no timer nem no intervalo dos que esperam. */
function tentar(ml: string, so?: string) {
  const f = fila(ml);
  if (so === undefined) { clearTimeout(f.timer); f.timer = undefined; }
  const lote = (so === undefined ? [...f.ativos] : [so]).filter((id) => f.ativos.has(id) && !f.emVoo.has(id));
  if (lote.length === 0) return; // os em voo reagendam ao terminar
  void Promise.all(lote.map(async (id) => {
    f.emVoo.add(id);
    const r = await confirmarExibicao(ml, [id]).catch(() => null).finally(() => f.emVoo.delete(id));
    if (r?.ok) {
      f.ativos.delete(id); removerAConfirmar(ml, id);
      f.ouvintes.forEach((cb) => cb(id));
    } else if (r && r.status !== 0 && r.status < 500) {
      f.ativos.delete(id); f.pausados.add(id);
    }
  })).then(() => {
    if (f.ativos.size === 0 || f.timer !== undefined) return;
    f.timer = setTimeout(() => { f.timer = undefined; tentar(ml); }, f.atraso);
    f.atraso = Math.min(f.atraso * 2, TETO_MS);
  });
}

/** Só para imagem que passou em `imagemValida` nesta aba. */
export function adicionar(ml: string, id: string) {
  const f = fila(ml);
  f.pausados.delete(id); f.ativos.add(id);
  adicionarAConfirmar(ml, id);
  tentar(ml, id);
}

/** O `listar` já diz `exibida`: nada a confirmar. */
export function remover(ml: string, id: string) {
  const f = fila(ml);
  if (!f.ativos.has(id) && !f.pausados.has(id)) return;
  f.ativos.delete(id); f.pausados.delete(id); removerAConfirmar(ml, id);
  if (f.ativos.size === 0) { clearTimeout(f.timer); f.timer = undefined; }
}

/** Nova carga da galeria do anúncio: pausados e o que está no storage voltam a ser tentados já. */
export function retomarPausados(ml: string) {
  const f = fila(ml);
  [...lerAConfirmar(ml), ...f.pausados].forEach((id) => f.ativos.add(id));
  f.pausados.clear(); f.atraso = INICIO_MS;
  tentar(ml);
}

export function ouvir(ml: string, cb: (id: string) => void): () => void {
  const f = fila(ml);
  f.ouvintes.add(cb);
  return () => { f.ouvintes.delete(cb); };
}

export const pendentes = (ml: string) => fila(ml).ativos.size;

/** Só para testes: zera filas e timers. */
export function limparFilas() {
  filas.forEach((f) => clearTimeout(f.timer));
  filas.clear();
}
