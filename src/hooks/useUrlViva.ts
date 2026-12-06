import { useCallback, useContext, useEffect, useRef } from 'react';
import { UNSAFE_NavigationContext, useLocation, type SetURLSearchParams } from 'react-router-dom';

/** ADR-0218/0219: escritor único da URL de uma tela. O `prev` do setSearchParams é o da renderização em que o
 *  callback nasceu (velho em callback assíncrono) e dois efeitos no mesmo ciclo se sobrescrevem; aqui cada
 *  escrita parte da URL mais recente (`urlViva`) e a atualiza antes do setSearchParams. Sempre `replace`.
 *  Escrita atrasada (conclusão de mutação) depois que o operador saiu da rota não o traz de volta: `navegar`
 *  confere a rota efetiva do history do router e devolve se escreveu. */
export function useUrlViva(searchParams: URLSearchParams, setSearchParams: SetURLSearchParams) {
  const urlViva = useRef(searchParams);
  // Sincroniza no render (só quando a URL do router muda), não num efeito: o efeito do pai roda depois dos
  // efeitos dos filhos e desfaria a escrita que uma aba acabou de fazer no mesmo ciclo (ex.: a favorita).
  const ultimaDoRouter = useRef(searchParams);
  if (ultimaDoRouter.current !== searchParams) {
    ultimaDoRouter.current = searchParams;
    urlViva.current = searchParams;
  }
  const { pathname } = useLocation();
  const rotaDaTela = useRef(pathname);
  rotaDaTela.current = pathname;
  // Callback guardado de uma instância já desmontada (toast, mutação) não escreve: a tela pode ter sido
  // reaberta na mesma rota com outra query, que a comparação de pathname abaixo não distingue.
  const montado = useRef(true);
  useEffect(() => { montado.current = true; return () => { montado.current = false; }; }, []);
  // Data router sem location libera a comparação de rota.
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const navegar = useCallback((next: URLSearchParams): boolean => {
    if (!montado.current) return false;
    const efetiva = (navigator as { location?: { pathname: string } }).location?.pathname;
    if (efetiva != null && efetiva !== rotaDaTela.current) return false;
    urlViva.current = next;
    setSearchParams(next, { replace: true });
    return true;
  }, [setSearchParams, navigator]);
  /** Muda a URL a partir da mais recente (cópia: a função pode alterar à vontade). */
  const atualizarUrl = useCallback(
    (mudar: (atual: URLSearchParams) => URLSearchParams) => navegar(mudar(new URLSearchParams(urlViva.current))),
    [navegar],
  );
  return { urlViva, navegar, atualizarUrl };
}

export type UrlViva = ReturnType<typeof useUrlViva>;
