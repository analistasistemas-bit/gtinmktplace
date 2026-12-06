import { useCallback, useEffect, useRef, type ComponentProps, type MutableRefObject } from 'react';
import { toast } from 'sonner';
import type { AbasViews } from '@/components/abas-views';
import { useMutacoesViews, useViews } from '@/hooks/useViews';
import type { Exibicao } from '@/lib/colunas';
import { nomeDeCopia, paramsComView, semEstadoDeView, type ConfigView } from '@/lib/views';
import { useSupportStore } from '@/stores/support-store';

interface Opcoes<Id extends string> {
  /** Identificador da tela em telas_views (ex.: 'publicados'). */
  tela: string;
  /** Leitura tolerante da config da tela; referência estável (vai para o queryFn). */
  normalizar: (raw: unknown) => ConfigView<Id>;
  /** Config da "Padrão": abrir a Padrão, Descartar sem view e base do "modificada". */
  configPadrao: ConfigView<Id>;
  /** Estado atual da tela no formato da view. */
  configAtual: ConfigView<Id>;
  /** Chave canônica do "modificada": duas configs com a mesma tela visível dão a mesma chave. */
  chave: (c: ConfigView<Id>) => string;
  /** Parâmetros da URL que uma view controla (inclui `view`); o resto (busca, aba, deep links) fica. */
  paramsDeEstado: readonly string[];
  searchParams: URLSearchParams;
  /** Do useUrlViva: todo escritor de URL da tela passa por ele. */
  urlViva: MutableRefObject<URLSearchParams>;
  navegar: (next: URLSearchParams) => boolean;
  setExibicao: (e: Exibicao<Id>) => void;
  /** Do useExibicao: a sessão já tinha colunas próprias (ou o operador já as editou)? */
  exibicaoNaSessao: MutableRefObject<boolean>;
  /** Deep link que também mexe na URL na montagem (ex.: `kit=` no Publicados): a favorita não abre. */
  bloqueiaFavorita?: (sp: URLSearchParams) => boolean;
  /** Escrita pós-mutação só se a tela ainda é a ativa (ex.: aba de uma página com várias). Lê a URL viva. */
  podeEscrever?: () => boolean;
  /** Ref da página: a decisão de montagem (favorita/colunas do link) vale uma vez por montagem da página,
   *  não a cada remontagem de uma aba. Sem ele, uma vez por montagem do hook. */
  montagemDecidida?: MutableRefObject<boolean>;
  /** Parâmetro do id da view (default `view`). Aba que divide a rota com outra usa o próprio (ex.: `vview`). */
  paramView?: string;
}


/** ADR-0218/0219: views salvas de uma tela. A URL é a verdade dos filtros; aba ativa = `view=<id>`;
 *  "modificada" compara a chave canônica. Devolve as props de AbasViews. */
export function useViewsDaTela<Id extends string>(o: Opcoes<Id>) {
  const { tela, configPadrao, configAtual, chave, paramsDeEstado, searchParams, urlViva, navegar, setExibicao, exibicaoNaSessao } = o;
  const { data: views = [], isSuccess: viewsCarregadas } = useViews<Id>(tela, o.normalizar);
  const mut = useMutacoesViews(tela);
  const somenteLeitura = useSupportStore((s) => s.context?.scope === 'read');
  const paramView = o.paramView ?? 'view';
  /** URL sem o id da view, para comparar "o operador mexeu na tela?". */
  const semView = (sp: URLSearchParams) => { const n = new URLSearchParams(sp); n.delete(paramView); return n.toString(); };
  const viewId = searchParams.get(paramView);
  const viewAtiva = views.find((v) => v.id === viewId) ?? null;
  const modificada = chave(configAtual) !== chave(viewAtiva?.config ?? configPadrao);

  // Troca só os parâmetros de estado: busca, aba e deep links ficam.
  // Escrita barrada (operador saiu da rota) não aplica colunas sem `view` na URL.
  const aplicarConfig = useCallback((cfg: ConfigView<Id>, id: string | null) => {
    if (navegar(paramsComView(urlViva.current, cfg, id, paramsDeEstado, paramView))) setExibicao(cfg.exibicao);
  }, [navegar, urlViva, paramsDeEstado, setExibicao, paramView]);
  const marcarView = useCallback((id: string | null) => {
    const n = new URLSearchParams(urlViva.current);
    if (id) n.set(paramView, id); else n.delete(paramView);
    navegar(n);
  }, [navegar, urlViva, paramView]);
  const abrirView = useCallback((id: string | null) => {
    const cfg = id ? views.find((v) => v.id === id)?.config : configPadrao;
    if (cfg) aplicarConfig(cfg, id);
  }, [views, configPadrao, aplicarConfig]);

  // Escrita automática (limpeza e favorita) só com a tela ativa: aba que divide a rota não mexe na URL da outra.
  // Por ref: a página passa uma arrow nova a cada render e ela não pode reexecutar os efeitos.
  const ativaRef = useRef(o.podeEscrever);
  useEffect(() => { ativaRef.current = o.podeEscrever; });
  const ativa = useCallback(() => ativaRef.current?.() ?? true, []);
  // Lida no render: a tela que fica ativa sem mudar a URL (aba automática do Ads, F8) reroda os efeitos abaixo.
  const ativaAgora = o.podeEscrever?.() ?? true;
  // View apagada (ou de outra org) na URL: tira só o id, o resto da tela fica — se ele ainda é o da URL viva.
  useEffect(() => {
    if (viewsCarregadas && viewId && !viewAtiva && urlViva.current.get(paramView) === viewId && ativa()) marcarView(null);
  }, [viewsCarregadas, viewId, viewAtiva, marcarView, urlViva, paramView, ativa, ativaAgora]);

  // Na montagem, uma vez. A URL é a verdade dos filtros (view limpa até o padrão fica só `view=<id>` e não pode
  // voltar a filtrar no reload): link de view só traz as colunas, se a sessão não tem as suas. Sem nenhum
  // estado, abre a favorita — exceto com deep link que também mexe na URL.
  const urlInicial = useRef(searchParams);
  const montagemPropria = useRef(false);
  const montagemDecidida = o.montagemDecidida ?? montagemPropria;
  const bloqueiaFavorita = o.bloqueiaFavorita;
  useEffect(() => {
    if (montagemDecidida.current || !viewsCarregadas || !ativa()) return;
    montagemDecidida.current = true;
    const sp = urlInicial.current;
    const idUrl = sp.get(paramView);
    if (idUrl) {
      const v = views.find((x) => x.id === idUrl);
      // O operador já saiu do link (Padrão, outra view) antes de as views chegarem: as colunas não voltam.
      if (v && !exibicaoNaSessao.current && urlViva.current.get(paramView) === idUrl) setExibicao(v.config.exibicao);
      return;
    }
    const fav = views.find((v) => v.favorita);
    // URL mais recente (urlViva), não a da renderização: um filtro escrito no mesmo ciclo não é sobrescrito.
    const agora = urlViva.current;
    if (fav && !bloqueiaFavorita?.(sp) && !bloqueiaFavorita?.(agora)
        && semEstadoDeView(sp, paramsDeEstado) && semEstadoDeView(agora, paramsDeEstado)) {
      abrirView(fav.id);
    }
  }, [viewsCarregadas, views, abrirView, urlViva, paramsDeEstado, bloqueiaFavorita, exibicaoNaSessao, setExibicao, montagemDecidida, ativa, paramView, ativaAgora]);

  // Conclusão de mutação chega depois: só escreve na URL com a tela montada e ainda ativa.
  const montado = useRef(true);
  useEffect(() => { montado.current = true; return () => { montado.current = false; }; }, []);
  const podeEscreverFn = o.podeEscrever;
  const podeEscrever = () => montado.current && (podeEscreverFn?.() ?? true);

  const avisarErro = (e: unknown) => toast.error((e as Error).message);
  const props: ComponentProps<typeof AbasViews> = {
    views,
    ativaId: viewAtiva?.id ?? null,
    modificada,
    somenteLeitura,
    salvando: mut.criar.isPending || mut.atualizar.isPending,
    onAbrir: abrirView,
    onSalvar: () => {
      if (!viewAtiva) return;
      mut.atualizar.mutate({ id: viewAtiva.id, config: configAtual }, {
        onSuccess: () => toast.success(`View “${viewAtiva.nome}” salva.`), onError: avisarErro,
      });
    },
    onDescartar: () => abrirView(viewAtiva?.id ?? null),
    onSalvarComo: async (nome) => {
      const id = await mut.criar.mutateAsync({ nome, config: configAtual });
      if (podeEscrever()) marcarView(id);
      toast.success(`View “${nome}” criada.`);
    },
    onRenomear: async (id, nome) => { await mut.atualizar.mutateAsync({ id, nome }); },
    onDuplicar: (id) => {
      const v = views.find((x) => x.id === id);
      if (!v) return;
      mut.criar.mutate({ nome: nomeDeCopia(v.nome, views.map((x) => x.nome)), config: v.config }, {
        onSuccess: (novo) => { if (podeEscrever()) aplicarConfig(v.config, novo); }, onError: avisarErro,
      });
    },
    onApagar: (id) => {
      const eraAtiva = id === viewId;
      const antes = semView(urlViva.current);
      // Decide na conclusão: se o operador já abriu outra view, ela fica. Sem `view` na URL = o refetch já tirou
      // o id apagado (efeito de limpeza). Só volta para a Padrão se o resto da URL não mudou desde o pedido;
      // se o operador já mexeu (abriu a Padrão, filtrou), o que ele escolheu fica e só o id apagado sai.
      mut.apagar.mutate(id, {
        onSuccess: () => {
          if (!podeEscrever()) return;
          const naUrl = urlViva.current.get(paramView);
          if (naUrl !== id && !(eraAtiva && naUrl === null)) return;
          if (semView(urlViva.current) === antes) abrirView(null);
          else if (naUrl === id) marcarView(null);
        },
        onError: avisarErro,
      });
    },
    onFavoritar: (id) => mut.favoritar.mutate(id, { onError: avisarErro }),
  };
  return { props, viewAtiva, modificada };
}
