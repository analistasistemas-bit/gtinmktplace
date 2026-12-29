// ADR-0207 / spec 2026-11-16-reposicao §2 a §7: tela de Reposição, aba Sugestões.
// ADR-0219 F6: Urgência e Fornecedor facetados, switches e busca na URL; Exibição das colunas e views salvas.
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { PackageCheck, Search } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Switch } from '@/components/ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { FiltroFacetado } from '@/components/filtro-facetado';
import { ExibicaoColunas } from '@/components/exibicao-colunas';
import { AbasViews } from '@/components/abas-views';
import { useUrlViva } from '@/hooks/useUrlViva';
import { useTextoBusca } from '@/hooks/useTextoBusca';
import { useExibicao } from '@/hooks/useExibicao';
import { useViewsDaTela } from '@/hooks/useViewsDaTela';
import type { FiltroValores } from '@/lib/faceta';
import { CHAVE_EXIBICAO_REPOSICAO, REGISTRO_REPOSICAO, type ColunaReposicao } from '@/lib/reposicao-colunas';
import {
  CONFIG_PADRAO_REPOSICAO, PARAMS_DE_ESTADO_REPOSICAO, SEM_FORNECEDOR, TELA_REPOSICAO, URGENCIAS, chaveConfigReposicao,
  configDoEstadoReposicao, escreverEstadoReposicao, lerEstadoReposicao, normalizarConfigReposicao, normalizarUrlReposicao, opcoesFornecedor,
  recorteReposicao, type EstadoReposicao, type FacetaReposicao,
} from '@/lib/reposicao-url';
import { diaBRT } from '@/lib/calendario-brt';
import { usePodeExecutarOperacao } from '@/hooks/useOperacoes';
import { montarVisao, useReposicao, type FamiliaVisao, type SkuVisao } from '@/hooks/useReposicao';
import { AvisoLoja } from '@/components/reposicao/aviso-loja';
import { CardsUrgencia, type CardFiltro } from '@/components/reposicao/cards-urgencia';
import { ROTULO_URGENCIA } from '@/components/reposicao/por-que';
import { ConfigInicial } from '@/components/reposicao/config-inicial';
import { ListaFamilias, type AcoesLista, rascunhoDaFamilia } from '@/components/reposicao/lista-familias';
import { BarraRascunho } from '@/components/reposicao/barra-rascunho';
import { SheetPedido } from '@/components/reposicao/sheet-pedido';
import { AbaEnvioFull, type EstadoEnvio } from '@/components/reposicao/aba-envio-full';
import { AbaPedidos, type AcoesPedidos } from '@/components/reposicao/aba-pedidos';

const OPCOES_URGENCIA = URGENCIAS.map((u) => ({ valor: u, rotulo: ROTULO_URGENCIA[u] }));
const rotuloFornecedor = (v: string) => (v === SEM_FORNECEDOR ? 'Sem fornecedor' : v);

/** Card ativo: só o valor positivo isolado da Urgência sem `comprar`, ou `comprar` sem Urgência (exclusivos, como o
 *  Select de antes). */
function cardAtivo(e: EstadoReposicao): CardFiltro | null {
  const u = e.filtros.urgencia;
  if (!u) return e.comprar ? 'comprar' : null;
  if (e.comprar || u.negar || u.valores.length !== 1 || u.valores[0] === 'em_dia') return null;
  return u.valores[0] as CardFiltro;
}

const falhou = (e: unknown) => toast.error(e instanceof Error ? e.message : 'Não foi possível salvar agora.');

function Carregando() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Carregando a reposição">
      <div className="grid gap-3 md:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
      <div className="flex flex-col gap-2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-14" />)}</div>
    </div>
  );
}

export default function Reposicao() {
  const r = useReposicao();
  // Config e múltiplo valem para a org inteira: só quem aprova pedido muda (a edge também recusa).
  const admin = usePodeExecutarOperacao();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlBruta = useUrlViva(searchParams, setSearchParams);
  // Toda escrita (filtros e busca) sai no formato canônico: link antigo não sobrevive à 1ª edição.
  const url = {
    ...urlBruta,
    atualizarUrl: (f: (sp: URLSearchParams) => URLSearchParams) => urlBruta.atualizarUrl((sp) => normalizarUrlReposicao(f(sp))),
    navegar: (next: URLSearchParams) => urlBruta.navegar(normalizarUrlReposicao(next)),
  };
  const produto = searchParams.get('produto');
  const estado = useMemo(() => lerEstadoReposicao(searchParams), [searchParams]);
  const busca = searchParams.get('q') ?? '';
  const [textoBusca, setBusca] = useTextoBusca(url, searchParams);
  const mudar = (m: (e: EstadoReposicao) => EstadoReposicao) =>
    url.atualizarUrl((sp) => escreverEstadoReposicao(sp, m(lerEstadoReposicao(sp))));
  const setFaceta = (f: FacetaReposicao, v: FiltroValores | null) => mudar((e) => ({ ...e, filtros: { ...e.filtros, [f]: v } }));
  // Cards exclusivos: clicar no ativo desliga; nos demais aplica só aquele e limpa o outro.
  const clicarCard = (c: CardFiltro) => mudar((e) => {
    const desliga = cardAtivo(e) === c;
    if (c === 'comprar') return { ...e, comprar: !desliga, filtros: { ...e.filtros, urgencia: null } };
    return { ...e, comprar: false, filtros: { ...e.filtros, urgencia: desliga ? null : { valores: [c] } } };
  });
  // Limpa facetas, atalho, switches e busca; `view` e `produto` ficam (padrão F2).
  const limparFiltros = () => url.atualizarUrl((sp) => {
    const n = escreverEstadoReposicao(sp, { filtros: { urgencia: null, fornecedor: null }, comprar: false, emdia: false, fora: false });
    n.delete('q');
    return n;
  });
  const { exibicao, setExibicao, editarPeloOperador, exibicaoNaSessao } =
    useExibicao<ColunaReposicao>(CHAVE_EXIBICAO_REPOSICAO, REGISTRO_REPOSICAO.normalizar);
  const colunas = REGISTRO_REPOSICAO.visiveis(exibicao, () => true);
  // A rota é só desta tela e a aba Pedidos não lê a URL: sem `podeEscrever`. Deep link do Estoque não abre a favorita.
  const viewsTela = useViewsDaTela<ColunaReposicao>({
    tela: TELA_REPOSICAO, normalizar: normalizarConfigReposicao, configPadrao: CONFIG_PADRAO_REPOSICAO,
    configAtual: configDoEstadoReposicao(estado, exibicao), chave: chaveConfigReposicao, paramsDeEstado: PARAMS_DE_ESTADO_REPOSICAO,
    searchParams, urlViva: url.urlViva, navegar: url.navegar, setExibicao, exibicaoNaSessao,
    bloqueiaFavorita: (sp) => sp.has('produto'),
  });
  const [aba, setAba] = useState('sugestoes');
  const [expandidos, setExpandidos] = useState<Set<string>>(() => new Set(produto ? [produto] : []));
  const [envioFull, setEnvioFull] = useState<EstadoEnvio>({ marcados: [], ajustes: {} });
  const [ajustando, setAjustando] = useState(false);
  const [pedidoAberto, setPedidoAberto] = useState<string | null>(null);
  const hoje = diaBRT(Date.now());

  const visao = useMemo(() => (r.data?.resultado ? montarVisao(r.data, hoje) : null), [r.data, hoje]);

  // Porta de entrada pelo selo do Estoque: leva a linha à vista.
  useEffect(() => {
    if (produto && visao) document.getElementById(`familia-${produto}`)?.scrollIntoView({ block: 'start' });
  }, [produto, !!visao]); // eslint-disable-line react-hooks/exhaustive-deps

  // Linha aberta fica na lista: Não repor (tamanho) pode levar a família a "Em dia", e a reversão é na mesma tela.
  // Fora de linha não: só aparece com o switch, que o mostra qualquer que seja a urgência escolhida.
  const recorte = useMemo(() => {
    if (!visao) return null;
    const fixos = new Set(expandidos);
    if (produto) fixos.add(produto);
    return recorteReposicao(visao.familias, estado, busca, fixos);
  }, [visao, estado, busca, produto, expandidos]);
  const lista = recorte?.familias ?? [];

  const alternar = (pai: string) => setExpandidos((s) => {
    const n = new Set(s);
    if (!n.delete(pai)) n.add(pai);
    return n;
  });

  const salvarConfig = async (c: { prazo: number; cobertura: number }) => {
    try { await r.salvarConfig(c); setAjustando(false); } catch (e) { falhou(e); }
  };
  const acoes: AcoesLista = {
    adicionar: async (f: FamiliaVisao) => {
      // Só o que tem a pedir e não está em Não repor: quantidade 0 apagaria item que outro membro pôs no rascunho.
      const itens = f.skus.filter((s) => s.sug.pedir > 0 && !s.tela.naoReporId)
        .map((s) => ({ codigo: s.tela.codigo, codigoPai: f.codigoPai, quantidade: s.sug.pedir, sugerida: s.sug.pedir }));
      try {
        await r.salvarRascunho({ fornecedorNome: f.fornecedor.nome, itens });
        toast.success(`Adicionado ao rascunho de ${f.fornecedor.nome}.`);
      } catch (e) { falhou(e); }
    },
    definirMultiplo: admin ? async (p) => {
      try { await r.definirMultiplo(p); toast.success('Múltiplo de compra salvo.'); } catch (e) { falhou(e); }
    } : undefined,
  };
  const acoesPedidos: AcoesPedidos = {
    onAbrir: setPedidoAberto,
    onEncerrar: async (pedidoId) => {
      try { await r.encerrarSaldo({ pedidoId }); toast.success('Saldo encerrado.'); } catch (e) { falhou(e); }
    },
    onReabrir: async (pedidoId, codigo) => {
      try { await r.reabrirSaldo({ pedidoId, codigos: [codigo] }); toast.success('Saldo reaberto: o item volta a vir.'); } catch (e) { falhou(e); }
    },
  };
  const ctx = {
    prazo: r.data?.config?.prazo ?? 0, cobertura: r.data?.config?.cobertura ?? 0, hoje, pendente: r.pendente,
    onRemoverNaoRepor: async (id: string) => { try { await r.removerNaoRepor(id); } catch (e) { falhou(e); } },
    onNaoRepor: async (s: SkuVisao) => {
      try { await r.naoRepor({ escopo: 'sku', codigoPai: s.tela.codigoPai, codigo: s.tela.codigo }); } catch (e) { falhou(e); }
    },
    onIncluirCompletar: async (f: FamiliaVisao, s: SkuVisao) => {
      const n = s.sug.completarGrade;
      try {
        await r.salvarRascunho({ fornecedorNome: f.fornecedor.nome, itens: [{ codigo: s.tela.codigo, codigoPai: f.codigoPai, quantidade: n, sugerida: n }] });
        toast.success(`Adicionado ao rascunho de ${f.fornecedor.nome}.`);
      } catch (e) { falhou(e); }
    },
  };

  const config = r.data?.config;
  let corpo: React.ReactNode;
  if (r.isLoading) corpo = <Carregando />;
  // Erro num refetch de fundo mantém os dados na tela; o estado de erro é só sem dados.
  else if (!r.data) {
    corpo = (
      <EmptyState title="Não foi possível carregar a reposição." description={r.error instanceof Error ? r.error.message : undefined}
        action={<Button variant="outline" onClick={() => void r.refetch()}>Tentar de novo</Button>} />
    );
  } else if (!config || !visao) {
    corpo = <ConfigInicial onSalvar={salvarConfig} salvando={r.pendente} somenteLeitura={!admin} />;
  } else {
    const filtrado = !!estado.filtros.urgencia || !!estado.filtros.fornecedor || estado.comprar || estado.emdia
      || estado.fora || busca.trim() !== '';
    corpo = (
      <Tabs value={aba} onValueChange={setAba} className="flex flex-col gap-5">
        {r.isError && (
          <p role="status" className="text-sm text-muted-foreground">Não foi possível atualizar agora; mostrando os últimos dados.</p>
        )}
        <TabsList className="group-data-horizontal/tabs:h-auto md:group-data-horizontal/tabs:h-8">
          <TabsTrigger value="sugestoes" className="min-h-11 md:min-h-0">Sugestões</TabsTrigger>
          <TabsTrigger value="pedidos" className="min-h-11 md:min-h-0">Pedidos</TabsTrigger>
          <TabsTrigger value="full" className="min-h-11 md:min-h-0">Envio ao Full</TabsTrigger>
        </TabsList>
        {aba === 'pedidos' ? (
          <AbaPedidos pedidos={[...r.data.rascunhos, ...r.data.pedidos]} skus={r.data.skus} familias={r.data.familias} hoje={hoje}
            acoes={acoesPedidos} pendente={r.pendente} />
        ) : aba === 'full' ? (
          <AbaEnvioFull familias={visao.familias} rascunhos={r.data.rascunhos} pendente={r.pendente} estado={envioFull} onEstado={setEnvioFull}
            onRascunho={async (f, itens) => {
              try {
                // Relê antes de gravar: outra pessoa pode ter aumentado o rascunho, e salvar troca a quantidade.
                const atual = await r.refetch();
                if (atual.isError || !atual.data) throw new Error('Não foi possível conferir o rascunho agora. Tente de novo.');
                const jaTem = new Map(rascunhoDaFamilia(f, atual.data.rascunhos)?.itens.map((i) => [i.codigo, i]));
                // Item que já estava no rascunho mantém a sugestão da Reposição como referência.
                const novos = itens.filter((i) => i.quantidade > (jaTem.get(i.codigo)?.quantidade ?? 0))
                  .map((i) => ({ ...i, sugerida: jaTem.has(i.codigo) ? jaTem.get(i.codigo)!.sugerida : i.sugerida }));
                if (!novos.length) { toast.info('O rascunho já tem essa falta.'); return; }
                await r.salvarRascunho({ fornecedorNome: f.fornecedor.nome, itens: novos });
                toast.success(`Falta adicionada ao rascunho de ${f.fornecedor.nome}.`);
              } catch (e) { falhou(e); }
            }} />
        ) : visao.semVendas ? (
          <EmptyState icon={PackageCheck} title="Nenhuma venda nos últimos 60 dias. Assim que vender, a reposição aparece aqui." />
        ) : (
          <>
            {visao.avisoLoja !== null && <AvisoLoja pct={visao.avisoLoja} />}
            <CardsUrgencia cards={visao.cards} ativo={cardAtivo(estado)} onFiltro={clicarCard} ocultarVendaPerdida={visao.avisoLoja !== null} />
            <AbasViews {...viewsTela.props} />
            <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
              <div className="relative md:w-72">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input type="search" value={textoBusca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar produto…"
                  aria-label="Buscar produto" className="h-11 pl-8 md:h-9" />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <FiltroFacetado titulo="Urgência" opcoes={OPCOES_URGENCIA} filtro={estado.filtros.urgencia}
                  contagens={recorte!.contagens.urgencia} onChange={(v) => setFaceta('urgencia', v)} />
                <FiltroFacetado titulo="Fornecedor" filtro={estado.filtros.fornecedor} contagens={recorte!.contagens.fornecedor}
                  opcoes={opcoesFornecedor(visao.familias, estado).map((v) => ({ valor: v, rotulo: rotuloFornecedor(v) }))}
                  onChange={(v) => setFaceta('fornecedor', v)} />
                {estado.comprar && (
                  <Button variant="outline" size="sm" className="h-11 gap-1 md:h-8" aria-label="Remover filtro: Com sugestão de compra"
                    onClick={() => mudar((e) => ({ ...e, comprar: false }))}>
                    Com sugestão de compra <X className="h-3.5 w-3.5" aria-hidden />
                  </Button>
                )}
                {filtrado && (
                  <Button variant="ghost" size="sm" className="h-11 px-2.5 text-xs text-muted-foreground md:h-7" onClick={limparFiltros}>
                    Limpar
                  </Button>
                )}
              </div>
              <div className="flex min-h-11 items-center gap-2 text-sm md:min-h-9">
                <Switch id="mostrar-em-dia" checked={estado.emdia} onCheckedChange={(v) => mudar((e) => ({ ...e, emdia: v }))} />
                <label htmlFor="mostrar-em-dia">Mostrar em dia</label>
              </div>
              <div className="flex min-h-11 items-center gap-2 text-sm md:min-h-9">
                <Switch id="mostrar-fora-de-linha" checked={estado.fora} onCheckedChange={(v) => mudar((e) => ({ ...e, fora: v }))} />
                <label htmlFor="mostrar-fora-de-linha">Mostrar fora de linha</label>
              </div>
              <div className="flex items-center gap-2 md:ml-auto">
                <span className="text-caption">Ordenado por urgência</span>
                <ExibicaoColunas registro={REGISTRO_REPOSICAO} fixasInicio={['Produto']} fixasFim={[]} exibicao={exibicao}
                  disponivel={() => true} onChange={editarPeloOperador} />
              </div>
            </div>
            {lista.length ? (
              <ListaFamilias familias={lista} colunas={colunas} expandidos={expandidos} onAlternar={alternar} ctx={ctx} acoes={acoes} rascunhos={r.data.rascunhos} mostrarForaDeLinha={estado.fora} />
            ) : filtrado ? (
              <EmptyState title="Nenhum produto com esse filtro." />
            ) : (
              <EmptyState icon={PackageCheck} title="Nada para pedir hoje." />
            )}
          </>
        )}
        {/* Na aba Pedidos o rascunho já está na lista; a barra só cobriria a dica do último pedido. */}
        {aba === 'sugestoes' && <BarraRascunho rascunhos={r.data.rascunhos} skus={r.data.skus} onRevisar={setPedidoAberto} />}
        <SheetPedido pedidoId={pedidoAberto} data={r.data} hoje={hoje} acoes={r} onFechar={() => setPedidoAberto(null)} />
      </Tabs>
    );
  }

  return (
    // Folga no celular para o botão flutuante "Rascunhos (N)" (só na aba Sugestões) não cobrir a última linha.
    <div className={`flex flex-col gap-4 p-4 sm:p-6 ${aba === 'sugestoes' && r.data?.rascunhos.length ? 'pb-24 md:pb-6' : ''}`}>
        <PageHeader
          className="mb-0"
          title="Reposição"
          subtitle={aba === 'full' ? 'Quanto mandar ao Full, por produto, cor e tamanho.' : 'O que pedir hoje e quanto, por fornecedor.'}
          actions={config && aba !== 'full' && (
            <div className="flex items-center gap-2 text-sm">
              <span className="tabular-nums text-muted-foreground">Entrega em {config.prazo} dias · Estoque para {config.cobertura} dias</span>
              <Popover open={ajustando} onOpenChange={setAjustando}>
                <PopoverTrigger asChild><Button variant="outline" size="sm" className="h-11 md:h-7">Ajustar</Button></PopoverTrigger>
                <PopoverContent align="end" className="w-auto">
                  <ConfigInicial compacto inicial={config} onSalvar={salvarConfig} salvando={r.pendente} somenteLeitura={!admin} />
                </PopoverContent>
              </Popover>
            </div>
          )}
        />
      {corpo}
    </div>
  );
}
