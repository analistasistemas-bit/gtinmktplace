import { useState } from 'react';
import type { UrlViva } from '@/hooks/useUrlViva';

/** ADR-0219: campo de busca gravado em `q`, com texto local. O router atualiza a URL numa transição e um input
 *  controlado por ela perde letra; o texto ressincroniza só quando a URL renderizada alcançou a URL viva (última
 *  escrita, de quem for: Limpar, voltar) — no meio da digitação o render mostra um `q` velho. */
export function useTextoBusca(
  { urlViva, atualizarUrl }: Pick<UrlViva, 'urlViva' | 'atualizarUrl'>,
  searchParams: URLSearchParams,
  param = 'q',
): [string, (q: string) => void] {
  const busca = searchParams.get(param) ?? '';
  const [texto, setTexto] = useState(busca);
  if (busca === (urlViva.current.get(param) ?? '') && texto !== busca) setTexto(busca);
  const setBusca = (q: string) => {
    setTexto(q);
    atualizarUrl((sp) => { if (q) sp.set(param, q); else sp.delete(param); return sp; });
  };
  return [texto, setBusca];
}
