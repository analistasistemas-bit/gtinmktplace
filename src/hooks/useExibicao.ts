import { useCallback, useEffect, useRef, useState } from 'react';
import type { Exibicao } from '@/lib/colunas';

/** ADR-0218/0219: Exibição de colunas de uma tela, guardada na sessão do navegador (as views salvas a levam
 *  para o banco). `exibicaoNaSessao` é lido antes do efeito que grava: a sessão já tinha colunas próprias?
 *  (link de view não as sobrescreve). Edição do operador marca a sessão: vence uma view que ainda carrega. */
export function useExibicao<Id extends string>(chaveSessao: string, normalizar: (raw: unknown) => Exibicao<Id>) {
  const exibicaoNaSessao = useRef(((): boolean => {
    try { return sessionStorage.getItem(chaveSessao) !== null; } catch { return false; }
  })());
  const [exibicao, setExibicao] = useState<Exibicao<Id>>(() => {
    try { return normalizar(JSON.parse(sessionStorage.getItem(chaveSessao) ?? 'null')); } catch { return normalizar(null); }
  });
  useEffect(() => {
    // Sessão cheia/bloqueada não derruba a tela: a exibição segue valendo em memória.
    try { sessionStorage.setItem(chaveSessao, JSON.stringify(exibicao)); } catch { /* sem persistência */ }
  }, [chaveSessao, exibicao]);
  const editarPeloOperador = useCallback((e: Exibicao<Id>) => {
    exibicaoNaSessao.current = true;
    setExibicao(e);
  }, []);
  return { exibicao, setExibicao, editarPeloOperador, exibicaoNaSessao };
}
