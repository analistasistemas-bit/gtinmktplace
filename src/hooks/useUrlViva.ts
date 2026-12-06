import { useCallback, useEffect, useRef } from 'react';
import type { SetURLSearchParams } from 'react-router-dom';

/** ADR-0218/0219: escritor único da URL de uma tela. O `prev` do setSearchParams é o da renderização em que o
 *  callback nasceu (velho em callback assíncrono) e dois efeitos no mesmo ciclo se sobrescrevem; aqui cada
 *  escrita parte da URL mais recente (`urlViva`) e a atualiza antes do setSearchParams. Sempre `replace`. */
export function useUrlViva(searchParams: URLSearchParams, setSearchParams: SetURLSearchParams) {
  const urlViva = useRef(searchParams);
  useEffect(() => { urlViva.current = searchParams; }, [searchParams]);
  const navegar = useCallback((next: URLSearchParams) => {
    urlViva.current = next;
    setSearchParams(next, { replace: true });
  }, [setSearchParams]);
  /** Muda a URL a partir da mais recente (cópia: a função pode alterar à vontade). */
  const atualizarUrl = useCallback(
    (mudar: (atual: URLSearchParams) => URLSearchParams) => navegar(mudar(new URLSearchParams(urlViva.current))),
    [navegar],
  );
  return { urlViva, navegar, atualizarUrl };
}
