import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useSearchParams } from 'react-router-dom';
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
});
