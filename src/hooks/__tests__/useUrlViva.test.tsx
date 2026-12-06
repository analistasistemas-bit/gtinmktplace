import { act, render, renderHook } from '@testing-library/react';
import { StrictMode, useEffect, type ReactNode } from 'react';
import { MemoryRouter, useLocation, useSearchParams } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { useUrlViva } from '@/hooks/useUrlViva';

function useHarness() {
  const [sp, setSp] = useSearchParams();
  return useUrlViva(sp, setSp);
}
const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={['/publicados?f=1']}>{children}</MemoryRouter>;

describe('useUrlViva', () => {
  it('escreve enquanto montado; callback guardado de instância desmontada (toast) não escreve', () => {
    const { result, unmount } = renderHook(useHarness, { wrapper });
    let ok = false;
    act(() => { ok = result.current.atualizarUrl((p) => { p.set('aba', 'x'); return p; }); });
    expect(ok).toBe(true);
    const guardado = result.current.atualizarUrl;
    unmount();
    expect(guardado((p) => { p.set('aba', 'operacoes'); return p; })).toBe(false);
  });

  it('render com search atrás do history (transição interrompida) não sobrescreve a URL viva', () => {
    let sp = new URLSearchParams('q=ab');
    const { result, rerender } = renderHook(() => useUrlViva(sp, () => {}), {
      wrapper: ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={['/faturamento?q=ab']}>{children}</MemoryRouter>,
    });
    sp = new URLSearchParams(''); // render velho: o history já está em q=ab
    rerender();
    expect(result.current.urlViva.current.get('q')).toBe('ab');
    sp = new URLSearchParams('q=ab'); // router alcançou o history
    rerender();
    expect(result.current.urlViva.current).toBe(sp);
  });

  it('StrictMode: efeito de filho na remontagem dupla ainda escreve', () => {
    const resultados: boolean[] = [];
    let busca = '';
    function Filho({ escrever }: { escrever: ReturnType<typeof useUrlViva>['atualizarUrl'] }) {
      useEffect(() => { resultados.push(escrever((p) => { p.set('x', '1'); return p; })); }, [escrever]);
      return null;
    }
    function Pagina() {
      const [sp, setSp] = useSearchParams();
      busca = useLocation().search;
      return <Filho escrever={useUrlViva(sp, setSp).atualizarUrl} />;
    }
    render(<StrictMode><MemoryRouter initialEntries={['/p']}><Pagina /></MemoryRouter></StrictMode>);
    expect(resultados.length).toBeGreaterThan(1);
    expect(resultados.every(Boolean)).toBe(true);
    expect(busca).toBe('?x=1');
  });
});
