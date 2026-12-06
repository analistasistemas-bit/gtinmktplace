import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useNavigate, useSearchParams } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { criarRegistroColunas } from '@/lib/colunas';
import type { ConfigView, ViewSalva } from '@/lib/views';
import { useExibicao } from '@/hooks/useExibicao';
import { useUrlViva } from '@/hooks/useUrlViva';
import { useViewsDaTela } from '@/hooks/useViewsDaTela';

// ADR-0219: armadilhas já pagas no Publicados, agora no hook genérico.
let views: ViewSalva[] = [];
let carregadas = true;
// adiar = a mutação conclui depois (corrida real); senão conclui na hora.
let adiar = false;
let pendentes: (() => void)[] = [];
const sucesso = (_: unknown, o?: { onSuccess?: (r?: unknown) => void }) => {
  const concluir = () => o?.onSuccess?.('nova');
  if (adiar) pendentes.push(concluir); else concluir();
};
const mut = () => ({ mutate: vi.fn(sucesso), mutateAsync: vi.fn(async () => 'nova'), isPending: false });
let mutacoes = { criar: mut(), atualizar: mut(), apagar: mut(), favoritar: mut() };
vi.mock('@/hooks/useViews', () => ({
  useViews: () => ({ data: views, isSuccess: carregadas }),
  useMutacoesViews: () => mutacoes,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/stores/support-store', () => ({ useSupportStore: (sel: (s: { context: null }) => unknown) => sel({ context: null }) }));

type Id = 'a' | 'b';
const registro = criarRegistroColunas<Id, { id: Id; rotulo: string }>([{ id: 'a', rotulo: 'A' }, { id: 'b', rotulo: 'B' }], ['b']);
const ESTADO = ['f', 'nao', 'view'] as const;
// ADR-0219 F5: aba com prefixo (mesma rota de outra aba que usa `view`).
let estado: readonly string[] = ESTADO;
let paramView: string | undefined;
const PADRAO: ConfigView<Id> = { v: 1, q: '', exibicao: registro.padrao };
const normalizar = (raw: unknown) => raw as ConfigView<Id>;
const qDe = (sp: URLSearchParams) => new URLSearchParams([...sp].filter(([k]) => k === 'f' || k === 'nao')).toString();
const naoBloqueia = (sp: URLSearchParams) => sp.has('deep');
const view = (id: string, q: string, extra: Partial<ViewSalva> = {}): ViewSalva => ({
  id, nome: id, favorita: false, config: { v: 1, q, exibicao: { ordem: ['b', 'a'], ocultas: [] } }, ...extra,
});

// Opções da página (aba de uma página com várias): por teste.
let podeEscrever: (() => boolean) | undefined;
let refPagina: { current: boolean } | undefined;

function useHarness() {
  const ir = useNavigate();
  const [sp, setSp] = useSearchParams();
  const url = useUrlViva(sp, setSp);
  const ex = useExibicao<Id>('teste.exibicao', registro.normalizar);
  const configAtual: ConfigView<Id> = { v: 1, q: qDe(sp), exibicao: ex.exibicao };
  const r = useViewsDaTela<Id>({
    tela: 'teste', normalizar, configPadrao: PADRAO, configAtual,
    chave: (c) => JSON.stringify([c.q, c.exibicao]),
    paramsDeEstado: estado, paramView, searchParams: sp, urlViva: url.urlViva, navegar: url.navegar,
    setExibicao: ex.setExibicao, exibicaoNaSessao: ex.exibicaoNaSessao, bloqueiaFavorita: naoBloqueia,
    podeEscrever, montagemDecidida: refPagina,
  });
  return { sp, url, ex, r, ir };
}
const montar = (rota: string) => renderHook(useHarness, {
  wrapper: ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[rota]}>{children}</MemoryRouter>,
});

beforeEach(() => {
  adiar = false;
  pendentes = [];
  views = [];
  carregadas = true;
  mutacoes = { criar: mut(), atualizar: mut(), apagar: mut(), favoritar: mut() };
  sessionStorage.clear();
  podeEscrever = undefined;
  refPagina = undefined;
  estado = ESTADO;
  paramView = undefined;
});

describe('useViewsDaTela', () => {
  it('favorita abre na montagem com a tela sem estado (busca não conta)', () => {
    views = [view('fav', 'f=1', { favorita: true })];
    const { result } = montar('/t?q=busca');
    expect(result.current.sp.get('f')).toBe('1');
    expect(result.current.sp.get('view')).toBe('fav');
    expect(result.current.sp.get('q')).toBe('busca');
    expect(result.current.ex.exibicao.ordem).toEqual(['b', 'a']);
  });

  it('favorita não abre com estado na URL nem com deep link', () => {
    views = [view('fav', 'f=1', { favorita: true })];
    expect(montar('/t?f=2').result.current.sp.get('view')).toBeNull();
    expect(montar('/t?deep=x').result.current.sp.get('view')).toBeNull();
  });

  it('favorita que chega depois de o operador filtrar não abre', () => {
    views = [view('fav', 'f=1', { favorita: true })];
    carregadas = false;
    const h = montar('/t');
    act(() => h.result.current.url.atualizarUrl((p) => { p.set('f', '9'); return p; }));
    carregadas = true;
    h.rerender();
    expect(h.result.current.sp.get('f')).toBe('9');
    expect(h.result.current.sp.get('view')).toBeNull();
  });

  it('link de view: URL é a verdade dos filtros; colunas da view só sem colunas na sessão', () => {
    views = [view('v1', 'f=1')];
    const sem = montar('/t?view=v1');
    expect(sem.result.current.sp.has('f')).toBe(false);
    expect(sem.result.current.ex.exibicao.ordem).toEqual(['b', 'a']);
    expect(sem.result.current.r.modificada).toBe(true);
    sessionStorage.setItem('teste.exibicao', JSON.stringify({ ordem: ['a', 'b'], ocultas: ['a'] }));
    const com = montar('/t?view=v1');
    expect(com.result.current.ex.exibicao).toEqual({ ordem: ['a', 'b'], ocultas: ['a'] });
  });

  it('colunas editadas enquanto as views carregam vencem o link de view', () => {
    views = [view('v1', '')];
    carregadas = false;
    const h = montar('/t?view=v1');
    act(() => h.result.current.ex.editarPeloOperador({ ordem: ['a', 'b'], ocultas: [] }));
    carregadas = true;
    h.rerender();
    expect(h.result.current.ex.exibicao).toEqual({ ordem: ['a', 'b'], ocultas: [] });
  });

  it('view inexistente na URL sai; o resto da tela fica', () => {
    const { result } = montar('/t?view=sumiu&f=1&q=x');
    expect(result.current.sp.has('view')).toBe(false);
    expect(result.current.sp.get('f')).toBe('1');
  });

  it('abrir view troca só o estado e não injeta chave fora da lista', () => {
    views = [view('v1', 'f=1&tab=injetada&q=lixo')];
    const { result } = montar('/t?q=busca&tab=x&f=7');
    act(() => result.current.r.props.onAbrir('v1'));
    expect(result.current.sp.getAll('f')).toEqual(['1']);
    expect(result.current.sp.getAll('tab')).toEqual(['x']);
    expect(result.current.sp.get('q')).toBe('busca');
  });

  it('apagar a view ativa volta à Padrão na conclusão', () => {
    views = [view('v1', 'f=1')];
    const { result } = montar('/t');
    act(() => result.current.r.props.onAbrir('v1'));
    expect(result.current.sp.get('f')).toBe('1');
    expect(result.current.r.modificada).toBe(false);
    act(() => result.current.r.props.onApagar('v1'));
    expect(result.current.sp.has('f')).toBe(false);
    expect(result.current.sp.has('view')).toBe(false);
  });

  it('dois escritores no mesmo ciclo não se desfazem', () => {
    const { result } = montar('/t');
    act(() => {
      result.current.url.atualizarUrl((p) => { p.set('f', '1'); return p; });
      result.current.url.atualizarUrl((p) => { p.set('tab', 'x'); return p; });
    });
    expect(result.current.sp.get('f')).toBe('1');
    expect(result.current.sp.get('tab')).toBe('x');
  });

  it('duplicar abre a cópia com a config da original', () => {
    // No app o criar só resolve depois do refetch: a cópia já está na lista quando a URL a marca.
    views = [view('v1', 'f=3'), view('nova', 'f=3')];
    const { result } = montar('/t');
    act(() => result.current.r.props.onDuplicar('v1'));
    expect(mutacoes.criar.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ nome: 'v1 (cópia)' }), expect.anything(),
    );
    expect(result.current.sp.get('view')).toBe('nova');
    expect(result.current.sp.get('f')).toBe('3');
  });

  it('apagar a ativa e abrir outra antes da conclusão: a outra fica', () => {
    views = [view('v1', 'f=1'), view('v2', 'f=2')];
    const { result } = montar('/t');
    act(() => result.current.r.props.onAbrir('v1'));
    adiar = true;
    act(() => result.current.r.props.onApagar('v1'));
    act(() => result.current.r.props.onAbrir('v2'));
    act(() => pendentes.forEach((f) => f()));
    expect(result.current.sp.get('view')).toBe('v2');
    expect(result.current.sp.get('f')).toBe('2');
  });

  it('duplicar concluindo depois de o operador digitar a busca: a busca fica', () => {
    views = [view('v1', 'f=3'), view('nova', 'f=3')];
    const { result } = montar('/t');
    adiar = true;
    act(() => result.current.r.props.onDuplicar('v1'));
    act(() => result.current.url.atualizarUrl((p) => { p.set('q', 'digitada'); return p; }));
    act(() => pendentes.forEach((f) => f()));
    expect(result.current.sp.get('view')).toBe('nova');
    expect(result.current.sp.get('q')).toBe('digitada');
  });

  it('apagar a ativa, abrir a Padrão e filtrar antes da conclusão: os filtros novos ficam', () => {
    views = [view('v1', 'f=1')];
    const { result } = montar('/t');
    act(() => result.current.r.props.onAbrir('v1'));
    adiar = true;
    act(() => result.current.r.props.onApagar('v1'));
    act(() => result.current.r.props.onAbrir(null));
    act(() => result.current.url.atualizarUrl((p) => { p.set('f', '5'); return p; }));
    act(() => pendentes.forEach((f) => f()));
    expect(result.current.sp.get('f')).toBe('5');
    expect(result.current.sp.has('view')).toBe(false);
  });

  it('apagar a ativa e filtrar nela antes da conclusão: só o id apagado sai', () => {
    views = [view('v1', 'f=1')];
    const { result } = montar('/t');
    act(() => result.current.r.props.onAbrir('v1'));
    adiar = true;
    act(() => result.current.r.props.onApagar('v1'));
    act(() => result.current.url.atualizarUrl((p) => { p.append('f', '7'); return p; }));
    act(() => pendentes.forEach((f) => f()));
    expect(result.current.sp.getAll('f')).toEqual(['1', '7']);
    expect(result.current.sp.has('view')).toBe(false);
  });

  it('escrita atrasada não traz o operador de volta à rota que ele deixou', () => {
    views = [view('v1', 'f=1')];
    adiar = true;
    const { result } = montar('/t?view=v1');
    act(() => result.current.r.props.onDuplicar('v1'));
    const exibicaoAntes = result.current.ex.exibicao;
    // Conclusão entre a navegação e o próximo render (no app, enquanto o chunk da rota nova carrega).
    act(() => { result.current.ir('/outra?x=1'); pendentes.forEach((f) => f()); });
    expect(result.current.sp.toString()).toBe('x=1');
    expect(result.current.ex.exibicao).toEqual(exibicaoAntes); // escrita barrada não aplica colunas
  });

  it('navegar devolve false fora da rota da tela e true nela', () => {
    const { result } = montar('/t');
    let escreveu = false;
    act(() => { escreveu = result.current.url.navegar(new URLSearchParams('f=1')); });
    expect(escreveu).toBe(true);
    act(() => { result.current.ir('/outra'); escreveu = result.current.url.navegar(new URLSearchParams('f=2')); });
    expect(escreveu).toBe(false);
  });

  it('podeEscrever falso: conclusões de duplicar, salvar como e apagar não escrevem', async () => {
    views = [view('v1', 'f=1')];
    let ativa = true;
    podeEscrever = () => ativa;
    adiar = true;
    const { result } = montar('/t?view=v1&f=1');
    act(() => result.current.r.props.onDuplicar('v1'));
    act(() => result.current.r.props.onApagar('v1'));
    ativa = false;
    act(() => pendentes.forEach((f) => f()));
    await act(async () => { await result.current.r.props.onSalvarComo('Nova'); });
    expect(result.current.sp.toString()).toBe('view=v1&f=1');
  });

  it('ref da página: remontar a aba não reabre a favorita', () => {
    views = [view('fav', 'f=1', { favorita: true })];
    refPagina = { current: false };
    const primeira = montar('/t');
    expect(primeira.result.current.sp.get('view')).toBe('fav');
    primeira.unmount();
    const segunda = montar('/t');
    expect(segunda.result.current.sp.get('view')).toBeNull();
  });

  it('sem ref da página: cada montagem decide (Publicados inalterado)', () => {
    views = [view('fav', 'f=1', { favorita: true })];
    montar('/t').unmount();
    expect(montar('/t').result.current.sp.get('view')).toBe('fav');
  });
});

describe('useViewsDaTela com paramView (ADR-0219 F5)', () => {
  const comPrefixo = () => { estado = ['f', 'nao', 'vview']; paramView = 'vview'; };

  it('id inexistente no paramView sai; o `view` da outra aba fica', () => {
    comPrefixo();
    const { result } = montar('/t?view=sku1&vview=sumiu&f=1&q=x');
    expect(result.current.sp.has('vview')).toBe(false);
    expect(result.current.sp.get('view')).toBe('sku1');
    expect(result.current.sp.get('f')).toBe('1');
  });

  it('abrir, descartar e apagar mexem só no paramView', () => {
    comPrefixo();
    views = [view('v1', 'f=1')];
    const { result } = montar('/t?view=sku1&q=x&vq=y');
    act(() => result.current.r.props.onAbrir('v1'));
    expect(result.current.sp.get('vview')).toBe('v1');
    expect(result.current.r.props.ativaId).toBe('v1');
    expect(result.current.sp.get('view')).toBe('sku1');
    act(() => result.current.r.props.onDescartar());
    expect(result.current.sp.get('vview')).toBe('v1');
    act(() => result.current.r.props.onApagar('v1'));
    expect(result.current.sp.has('vview')).toBe(false);
    expect(result.current.sp.has('f')).toBe(false);
    expect([result.current.sp.get('view'), result.current.sp.get('q'), result.current.sp.get('vq')]).toEqual(['sku1', 'x', 'y']);
  });

  it('salvar como marca o paramView; favorita abre com `view` da outra aba na URL', async () => {
    comPrefixo();
    views = [view('fav', 'f=2', { favorita: true })];
    const { result } = montar('/t?view=sku1');
    expect(result.current.sp.get('vview')).toBe('fav');
    expect(result.current.sp.get('f')).toBe('2');
    views = [...views, view('nova', 'f=2')];
    await act(async () => { await result.current.r.props.onSalvarComo('Nova'); });
    expect(result.current.sp.get('vview')).toBe('nova');
    expect(result.current.sp.get('view')).toBe('sku1');
  });

  it('tela inativa (podeEscrever falso): favorita não abre nem decide a montagem; id inválido não sai', () => {
    comPrefixo();
    views = [view('fav', 'f=2', { favorita: true })];
    podeEscrever = () => false;
    refPagina = { current: false };
    const { result } = montar('/t?vview=sumiu');
    expect(result.current.sp.get('vview')).toBe('sumiu');
    expect(result.current.sp.has('f')).toBe(false);
    expect(refPagina.current).toBe(false);
  });

  // ADR-0219 F8 (Codex r3): a aba automática do Ads decide depois que as views já carregaram, sem mexer na URL.
  it('tela que fica ativa depois das views carregadas abre a favorita', () => {
    comPrefixo();
    views = [view('fav', 'f=2', { favorita: true })];
    let ativa = false;
    podeEscrever = () => ativa;
    refPagina = { current: false };
    const h = montar('/t');
    expect(h.result.current.sp.has('vview')).toBe(false);
    ativa = true;
    h.rerender();
    expect(h.result.current.sp.get('vview')).toBe('fav');
    expect(h.result.current.sp.get('f')).toBe('2');
  });

  it('id inválido fica com a tela inativa e sai quando ela fica ativa', () => {
    comPrefixo();
    let ativa = false;
    podeEscrever = () => ativa;
    const h = montar('/t?vview=sumiu&view=sku1');
    expect(h.result.current.sp.get('vview')).toBe('sumiu');
    ativa = true;
    h.rerender();
    expect(h.result.current.sp.has('vview')).toBe(false);
    expect(h.result.current.sp.get('view')).toBe('sku1');
  });
});

describe('link de view conferindo a URL viva (ADR-0219 F8)', () => {
  it('Padrão antes das views carregarem: as colunas da view do link não voltam', () => {
    views = [view('v1', '')];
    carregadas = false;
    const h = montar('/t?view=v1');
    act(() => h.result.current.r.props.onAbrir(null));
    expect(h.result.current.sp.has('view')).toBe(false);
    carregadas = true;
    h.rerender();
    expect(h.result.current.ex.exibicao).toEqual(registro.padrao);
  });
});
