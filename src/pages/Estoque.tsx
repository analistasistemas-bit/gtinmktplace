// E6b (ADR-0094): tela do módulo Estoque — saldo por produto, entrada de mercadoria e
// trilha de auditoria dos movimentos.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Boxes, Plus, PackagePlus, Grid3x3, FileUp, ShoppingCart, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/empty-state';
import { DialogEntrada } from '@/components/estoque/dialog-entrada';
import { DialogImportarNota } from '@/components/estoque/importar-nota/dialog-importar-nota';
import { CardPacoteContador } from '@/components/estoque/pacote-contador/card-pacote-contador';
import { SecaoNotasCompra } from '@/components/estoque/importar-nota/secao-notas-compra';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { DialogAjuste } from '@/components/estoque/dialog-ajuste';
import { DialogCadastroProduto } from '@/components/estoque/dialog-cadastro-produto';
import { DialogCadastroGrade } from '@/components/estoque/dialog-cadastro-grade';
import { DialogFiscalProduto } from '@/components/estoque/dialog-fiscal-produto';
import { DialogExcluirProduto } from '@/components/estoque/dialog-excluir-produto';
import { DialogAdicionarVariacaoRoteador } from '@/components/estoque/dialog-adicionar-variacao-roteador';
import { ProdutoCard, CabecalhoProdutos, type AlvoEntrada } from '@/components/estoque/produto-card';
import { BarraFiltrosEstoque } from '@/components/estoque/barra-filtros-estoque';
import { ResumoEstoqueKpis } from '@/components/estoque/resumo-estoque';
import { useModulosHabilitados } from '@/hooks/useModulosHabilitados';
import { foraDeLinhaDoProduto, QK_REPOSICAO, urgenciaDoProduto, useReposicao } from '@/hooks/useReposicao';
import { useTiposProdutoHabilitados } from '@/hooks/useTiposProdutoHabilitados';
import { useEmpresaFiscal } from '@/hooks/useConfiguracoes';
import { useTipoPessoaOrg } from '@/hooks/useTipoPessoaOrg';
import { canaisEfetivos, produtoFiscalPendente } from '@/lib/produtos-saldo-filtro';
import {
  CONFIG_PADRAO_ESTOQUE, PARAMS_DE_ESTADO_ESTOQUE, ROTULO_SITUACAO, SITUACOES, TELA_ESTOQUE, casaBuscaEstoque,
  casaProdutoEstoque, chaveConfigEstoque, situacaoEfetiva, configDoEstadoEstoque, contagensEstoque, escreverEstadoEstoque,
  alternarOrdem, lerEstadoEstoque, normalizarConfigEstoque, ordenarProdutos, situacaoDisponivel, type CtxEstoque, type EstadoEstoque,
  type FacetaEstoque,
} from '@/lib/estoque-url';
import { CHAVE_EXIBICAO_ESTOQUE, REGISTRO_ESTOQUE, type ColunaEstoque } from '@/lib/estoque-colunas';
import type { FiltroValores } from '@/lib/faceta';
import { normalizarParaBusca } from '@/lib/texto';
import { useUrlViva } from '@/hooks/useUrlViva';
import { useTextoBusca } from '@/hooks/useTextoBusca';
import { useExibicao } from '@/hooks/useExibicao';
import { useViewsDaTela } from '@/hooks/useViewsDaTela';
import { QK, fetchDivergenciasEstoque } from '@/lib/queries';
import {
  fetchProdutosEstoqueResumo, fetchCanaisPorProduto,
  type ProdutoComSaldo, type ProdutoEstoqueResumo,
} from '@/lib/produtos-saldo';
import {
  fetchFamiliasNaoPublicadas, statusUpdatePorProduto, loteUpdatePorProduto,
  coresSemVinculoPorProduto, codigosConcluidosComSucesso,
  type StatusUpdateProduto,
} from '@/lib/estoque-update-status';
import { useProfile } from '@/hooks/useProfile';
import type { ResumoEstoque } from '@/lib/produtos-saldo-resumo';
import { formatarNomeProduto } from '@/lib/texto';
import { CarregandoMarca } from '@/components/ui/carregando-marca';

const RESUMO_VAZIO: ResumoEstoque = {
  produtos: 0, skus: 0, unidades: 0, skusSemEstoque: 0, valorEmEstoque: 0, skusSemCusto: 0,
};

export default function Estoque() {
  const qc = useQueryClient();
  const { data: modulos, isLoading: modulosLoading } = useModulosHabilitados();
  // ADR-0207: uma leitura (cacheada, a mesma da tela de Reposição) para os selos da página inteira;
  // org sem o módulo não busca nada e vê o Estoque como antes.
  const temReposicao = !!modulos?.includes('reposicao');
  const { data: reposicao } = useReposicao({ enabled: temReposicao, staleTime: 5 * 60_000 });
  // ADR-0135 D-9 (fix round 1, I1): regime da org pro filtro fiscalPendente bater com o gate
  // real (`camposFiscaisFaltantes`); `undefined` enquanto a query não resolveu.
  const { data: empresaFiscal } = useEmpresaFiscal();
  // ADR-0181 D-13 (emenda 20/10): pacote do contador só em org PJ — PF ou "não sei" esconde.
  const { data: tipoPessoa } = useTipoPessoaOrg();
  const regimeOrg = empresaFiscal === undefined
    ? undefined
    : ((empresaFiscal?.regime_tributario ?? 'simples') as 'simples' | 'normal');
  // ADR-0219 F2: busca, Situação, Fornecedor e ordenação na URL; views salvas e Exibição das colunas.
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const url = useUrlViva(searchParams, setSearchParams);
  const estado = useMemo(() => lerEstadoEstoque(searchParams), [searchParams]);
  const busca = searchParams.get('q') ?? '';
  const [textoBusca, setBusca] = useTextoBusca(url, searchParams);
  const mudar = (m: (e: EstadoEstoque) => EstadoEstoque) => url.atualizarUrl((sp) => escreverEstadoEstoque(sp, m(lerEstadoEstoque(sp))));
  const setFaceta = (f: FacetaEstoque, v: FiltroValores | null) => mudar((e) => ({ ...e, filtros: { ...e.filtros, [f]: v } }));
  const { exibicao, setExibicao, editarPeloOperador, exibicaoNaSessao } = useExibicao<ColunaEstoque>(CHAVE_EXIBICAO_ESTOQUE, REGISTRO_ESTOQUE.normalizar);
  const colunas = REGISTRO_ESTOQUE.visiveis(exibicao, () => true);
  const viewsTela = useViewsDaTela<ColunaEstoque>({
    tela: TELA_ESTOQUE, normalizar: normalizarConfigEstoque, configPadrao: CONFIG_PADRAO_ESTOQUE,
    configAtual: configDoEstadoEstoque(estado, exibicao), chave: chaveConfigEstoque, paramsDeEstado: PARAMS_DE_ESTADO_ESTOQUE,
    searchParams, urlViva: url.urlViva, navegar: url.navegar, setExibicao, exibicaoNaSessao,
  });
  const [entradaAberta, setEntradaAberta] = useState(false);
  const [notaAberta, setNotaAberta] = useState(false);
  const [chaveDestacada, setChaveDestacada] = useState<string | null>(null);
  useEffect(() => {
    if (!chaveDestacada) return;
    const t = setTimeout(() => setChaveDestacada(null), 6000);
    return () => clearTimeout(t);
  }, [chaveDestacada]);
  const [alvoEntrada, setAlvoEntrada] = useState<AlvoEntrada | null>(null);
  const [cadastroAberto, setCadastroAberto] = useState(false);
  // spec 2026-09-19 §1: segundo botão, SÓ para org com tipo de produto habilitado (ADR-0166).
  // "Cadastrar produto" continua byte a byte igual ao de sempre — sem eixo de grade.
  const { data: tiposProduto } = useTiposProdutoHabilitados();
  const temTipoProduto = (tiposProduto?.length ?? 0) > 0;
  const [gradeAberta, setGradeAberta] = useState(false);
  const { isAdmin } = useProfile();
  const [produtoAjuste, setProdutoAjuste] = useState<ProdutoComSaldo | null>(null);
  const [produtoExcluir, setProdutoExcluir] = useState<ProdutoEstoqueResumo | null>(null);
  const [produtoAddVariacao, setProdutoAddVariacao] = useState<ProdutoEstoqueResumo | null>(null);
  // ADR-0135 D-9: id da família aberta no DialogFiscalProduto (T13) — `null` = fechado.
  const [fiscalAberto, setFiscalAberto] = useState<string | null>(null);

  const { data: estoque, isLoading, isError, dataUpdatedAt: estoqueAtualizadoEm } = useQuery({
    queryKey: QK.produtosEstoqueResumo,
    queryFn: fetchProdutosEstoqueResumo,
    enabled: !!modulos?.includes('estoque'),
    staleTime: 180_000,
  });
  // Saldo recarregado (entrada, ajuste, nota, kit…) → selo da Reposição recalcula; senão uma Ruptura
  // fica até 5 min no card depois da entrada. Ponto único: toda escrita de saldo invalida o resumo.
  const estoqueAtualizadoAntes = useRef(0);
  useEffect(() => {
    if (!temReposicao || !estoqueAtualizadoEm) return;
    if (estoqueAtualizadoAntes.current) qc.invalidateQueries({ queryKey: QK_REPOSICAO });
    estoqueAtualizadoAntes.current = estoqueAtualizadoEm;
  }, [estoqueAtualizadoEm, temReposicao, qc]);

  // ADR-0129 D-11/D-8: status de atualização por produto (badge no card) — poll de 15s, mesmo
  // ritmo de outras telas de acompanhamento de lote (é o que faz o badge sumir sozinho quando o
  // UPDATE termina, sem o operador dar F5).
  const { data: famRows } = useQuery({
    queryKey: QK.familiasNaoPublicadas,
    queryFn: fetchFamiliasNaoPublicadas,
    enabled: !!modulos?.includes('estoque'),
    refetchInterval: 15_000,
  });
  const statusMap = useMemo(() => statusUpdatePorProduto(famRows ?? []), [famRows]);
  const loteRevisaoMap = useMemo(() => loteUpdatePorProduto(famRows ?? []), [famRows]);
  const coresSemVinculoMap = useMemo(() => coresSemVinculoPorProduto(famRows ?? []), [famRows]);

  // useMemo (não literal ?? []): referência estável entre renders — o efeito de conclusão do
  // update (abaixo) depende de `produtos` só pra achar o nome do produto no toast, e um array
  // novo a cada render faria o efeito rodar toda hora à toa.
  const produtos = useMemo(() => estoque?.produtos ?? [], [estoque]);
  const resumo = estoque?.kpis ?? RESUMO_VAZIO;

  // Achado 2026-08-21: o badge "Atualizando…" só sumia quando o UPDATE terminava — sem
  // confirmação, o operador ficava sem saber se deu certo (relato do Diego). Compara o snapshot
  // do poll anterior com o atual; quem saiu de "atualizando" sem virar "erro" terminou com
  // sucesso — toast explícito + invalida a lista de variações do card (mesma lacuna que fazia a
  // tabela expandida ficar presa no cache antigo mesmo com a contagem já certa).
  const statusMapAnteriorRef = useRef<Map<string, StatusUpdateProduto>>(new Map());
  useEffect(() => {
    for (const codigoPai of codigosConcluidosComSucesso(statusMapAnteriorRef.current, statusMap)) {
      const nome = formatarNomeProduto(produtos.find((p) => p.codigoPai === codigoPai)?.nomePai) || codigoPai;
      toast.success(`✓ "${nome}" atualizado no Mercado Livre`);
      qc.invalidateQueries({ queryKey: QK.variacoesEstoque(codigoPai) });
    }
    statusMapAnteriorRef.current = statusMap;
  }, [statusMap, produtos, qc]);

  const {
    data: canaisPorProduto, isLoading: canaisLoading, isError: canaisErro,
  } = useQuery({
    queryKey: QK.canaisPorProduto,
    queryFn: fetchCanaisPorProduto,
    enabled: !!modulos?.includes('estoque'),
    staleTime: 120_000,
  });
  const canaisIndisponivel = canaisLoading || canaisErro;
  const mostrarFiscal = !!modulos?.includes('fiscal');
  // ADR-0234: diferenças avisadas entre o saldo do app e o do ML (selo no card e faceta).
  const {
    data: divergenciasData, isLoading: divergenciasLoading, isError: divergenciasErro,
  } = useQuery({
    queryKey: QK.divergenciasEstoque,
    queryFn: fetchDivergenciasEstoque,
    enabled: !!modulos?.includes('estoque'),
    staleTime: 120_000,
  });
  const divergencias = divergenciasLoading || divergenciasErro ? undefined : divergenciasData;
  const divergentes = useMemo(() => divergencias && new Set(divergencias.keys()), [divergencias]);

  // Situação indisponível (canais/regime/divergências carregando ou em erro) fica na URL e sai do filtro (estoque-url.ts).
  const ctx = useMemo<CtxEstoque>(() => ({
    canais: canaisIndisponivel ? undefined : canaisPorProduto, regimeOrg, fiscal: mostrarFiscal, divergentes,
  }), [canaisIndisponivel, canaisPorProduto, regimeOrg, mostrarFiscal, divergentes]);
  // Busca uma vez por produto (normalizar GTINs/cores é o caro); facetas e contagens em cima disso.
  const porBusca = useMemo(() => {
    const q = normalizarParaBusca(busca);
    return produtos.filter((p) => casaBuscaEstoque(p, q));
  }, [produtos, busca]);
  const lista = useMemo(
    () => ordenarProdutos(porBusca.filter((p) => casaProdutoEstoque(p, estado, ctx)), estado.ord, (p) => canaisEfetivos(p, canaisPorProduto)),
    [porBusca, estado, ctx, canaisPorProduto],
  );
  const contagens = useMemo(() => contagensEstoque(porBusca, estado, ctx), [porBusca, estado, ctx]);
  // Fiscal pendente sem o módulo: opção oculta. Valor oculto na URL é preservado ao mexer nas outras opções.
  const opcoesSituacao = SITUACOES
    .filter((v) => v !== 'fiscal-pendente' || mostrarFiscal)
    .map((v) => {
      const ok = situacaoDisponivel(v, ctx);
      return { valor: v, rotulo: ok ? ROTULO_SITUACAO[v] : `${ROTULO_SITUACAO[v]} (suspenso)`, semContagem: !ok, bloqueada: !ok };
    });
  const situacaoUrl = estado.filtros.situacao;
  const ocultosSituacao = (situacaoUrl?.valores ?? []).filter((v) => !opcoesSituacao.some((o) => o.valor === v));
  const situacaoNaBarra = situacaoUrl && situacaoUrl.valores.length > ocultosSituacao.length
    ? { ...situacaoUrl, valores: situacaoUrl.valores.filter((v) => !ocultosSituacao.includes(v)) } : null;
  const fornecedores = [...new Set([
    ...produtos.map((p) => p.fornecedor), ...(estado.filtros.fornecedor?.valores ?? []),
  ].filter((f): f is string => !!f))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  // Ativo = o que filtra de verdade (Situação suspensa não conta; ela segue marcada e removível no menu).
  const filtrosAtivos = !!busca || !!situacaoEfetiva(situacaoNaBarra, ctx) || !!estado.filtros.fornecedor?.valores.length;
  // Valor oculto (fiscal sem o módulo) sobrevive a qualquer edição da faceta, inclusive esvaziá-la; só o Limpar da
  // página o apaga. ponytail: "não é" de uma faceta só com ocultos não é herdado pela 1ª opção visível marcada.
  const mudarSituacao = (f: FiltroValores | null) => setFaceta('situacao', f
    ? { ...f, valores: [...f.valores, ...ocultosSituacao] }
    : ocultosSituacao.length ? { valores: ocultosSituacao, ...(situacaoUrl?.negar && { negar: true }) } : null);
  // Limpa busca e facetas; ordenação, view e Exibição ficam (padrão F1).
  const limparFiltros = () => url.atualizarUrl((sp) => {
    const n = escreverEstadoEstoque(sp, { ...lerEstadoEstoque(sp), filtros: { situacao: null, fornecedor: null } });
    n.delete('q');
    return n;
  });

  if (modulosLoading) {
    return <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Carregando…</div>;
  }
  if (!modulos?.includes('estoque')) return <Navigate to="/" replace />;

  // ADR-0135 D-9: fila do dialog de edição fiscal — ids dos pendentes NA ORDEM da lista atual
  // (filtro/busca/ordenação já aplicados). `familiaId` é opcional no tipo (fixtures antigos de
  // teste não o preenchem); um pendente real sempre tem — o filter descarta o resto em silêncio.
  const filaFiscal = mostrarFiscal
    ? lista
      .filter((p) => produtoFiscalPendente(p, regimeOrg))
      .map((p) => p.familiaId)
      .filter((id): id is string => !!id)
    : [];

  return (
    <div className="p-4 md:p-6">
      <PageHeader
        title="Estoque"
        subtitle="Saldo por produto, entrada de mercadoria e histórico de movimentos."
        actions={
          <>
            <Button variant="outline" onClick={() => { setAlvoEntrada(null); setEntradaAberta(true); }}>
              <PackagePlus className="mr-2 h-4 w-4" />
              Dar entrada
            </Button>
            {empresaFiscal?.cnpj ? (
              <Button variant="outline" onClick={() => setNotaAberta(true)}>
                <FileUp className="mr-2 h-4 w-4" />
                Importar nota de compra
              </Button>
            ) : (
              <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span>
                    <Button variant="outline" disabled className="pointer-events-none">
                      <FileUp className="mr-2 h-4 w-4" />
                      Importar nota de compra
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>Cadastre o CNPJ em Configurações › Fiscal</TooltipContent>
              </Tooltip>
              </TooltipProvider>
            )}
            {temReposicao && (
              <Button variant="outline" asChild>
                <Link to="/reposicao"><ShoppingCart className="mr-2 h-4 w-4" />Reposição</Link>
              </Button>
            )}
            {/* Split button: grade é variação do cadastro, não ação de 1º nível (evita quebrar a linha). */}
            <div className="flex">
              <Button onClick={() => setCadastroAberto(true)} className={temTipoProduto ? 'rounded-r-none' : undefined}>
                <Plus className="mr-2 h-4 w-4" />
                Cadastrar produto
              </Button>
              {temTipoProduto && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon" aria-label="Mais formas de cadastrar" className="rounded-l-none border-l-primary-foreground/25">
                      <ChevronDown className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setGradeAberta(true)}>
                      <Grid3x3 className="mr-2 h-4 w-4" />
                      Cadastrar com grade
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </>
        }
      />

      {isLoading ? (
        <>
          <ResumoEstoqueKpis resumo={resumo} carregando />
          <CarregandoMarca variante="compacta" rotulo="Carregando" mensagem="Lendo o estoque…" />
        </>
      ) : isError ? (
        <p className="text-sm text-muted-foreground">não foi possível carregar os produtos.</p>
      ) : produtos.length === 0 ? (
        <EmptyState
          icon={Boxes}
          title="Nenhum produto cadastrado ainda."
          description="Comece cadastrando o primeiro."
          action={<Button onClick={() => setCadastroAberto(true)}>Cadastrar produto</Button>}
        />
      ) : (
        <>
          <ResumoEstoqueKpis resumo={resumo} />
          <BarraFiltrosEstoque
            views={viewsTela.props} termo={textoBusca} onTermo={setBusca}
            situacao={{
              opcoes: opcoesSituacao, filtro: situacaoNaBarra, contagens: contagens.situacao,
              onChange: mudarSituacao,
            }}
            fornecedor={{
              opcoes: fornecedores.map((f) => ({ valor: f, rotulo: f })), filtro: estado.filtros.fornecedor,
              contagens: contagens.fornecedor, onChange: (f) => setFaceta('fornecedor', f),
            }}
            ordem={estado.ord} onOrdem={(o) => mudar((e) => ({ ...e, ord: o }))}
            filtrosAtivos={filtrosAtivos} onLimpar={limparFiltros}
            exibicao={exibicao} onExibicao={editarPeloOperador} canaisErro={canaisErro}
            divergenciasErro={divergenciasErro && !!situacaoNaBarra?.valores.includes('diferente-ml')}
          />
          {lista.length > 0 && (
            <>
              <p className="mb-2 text-xs text-muted-foreground">
                {lista.length === produtos.length
                  ? `${lista.length} ${lista.length === 1 ? 'produto' : 'produtos'}`
                  : `${lista.length} de ${produtos.length} produtos`}
              </p>
              <CabecalhoProdutos colunas={colunas} ordem={estado.ord} onOrdenar={(c) => mudar((e) => ({ ...e, ord: alternarOrdem(e.ord, c) }))} />
            </>
          )}
          <div className="flex flex-col gap-1.5">
            {lista.map((p) => (
              <ProdutoCard
                key={p.codigoPai}
                colunas={colunas}
                produto={p}
                canais={canaisEfetivos(p, canaisPorProduto)}
                divergencias={divergencias?.get(p.codigoPai)}
                onDarEntrada={(alvo) => { setAlvoEntrada(alvo); setEntradaAberta(true); }}
                onAjustar={isAdmin ? setProdutoAjuste : undefined}
                onExcluir={isAdmin ? setProdutoExcluir : undefined}
                onAdicionarVariacao={isAdmin ? setProdutoAddVariacao : undefined}
                statusUpdate={statusMap.get(p.codigoPai)}
                loteRevisaoId={loteRevisaoMap.get(p.codigoPai)}
                coresSemVinculo={coresSemVinculoMap.get(p.codigoPai)}
                onPreencherFiscal={mostrarFiscal ? (produto) => setFiscalAberto(produto.familiaId ?? null) : undefined}
                fiscalPendente={mostrarFiscal ? produtoFiscalPendente(p, regimeOrg) : false}
                // Produto fora de linha (marca de produto) não mostra Ruptura/Vai faltar/Pedir agora.
                urgencia={temReposicao && !foraDeLinhaDoProduto(reposicao, p.codigoPai)?.familiaId ? urgenciaDoProduto(reposicao, p.codigoPai) : undefined}
                foraDeLinha={temReposicao ? foraDeLinhaDoProduto(reposicao, p.codigoPai) : undefined}
              />
            ))}
            {lista.length === 0 && (
              <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                {busca.trim() !== ''
                  ? `Nenhum produto bate com “${busca}”.`
                  : 'Nenhum produto encontrado com o filtro selecionado.'}
                {filtrosAtivos && (
                  <Button variant="link" size="sm" className="ml-1 h-auto p-0 text-sm" onClick={limparFiltros}>Limpar filtros</Button>
                )}
              </p>
            )}
          </div>
        </>
      )}

      <DialogEntrada
        aberto={entradaAberta}
        onFechar={() => setEntradaAberta(false)}
        skuInicial={alvoEntrada?.sku}
        codigoPaiInicial={alvoEntrada?.codigoPai}
      />
      {tipoPessoa === 'pj' && <CardPacoteContador />}
      <SecaoNotasCompra destacarChave={chaveDestacada} />
      <DialogImportarNota
        aberto={notaAberta}
        onFechar={() => setNotaAberta(false)}
        onVerNota={(chave) => { setNotaAberta(false); setChaveDestacada(chave); }}
        onIrParaRevisao={(lotes) => { setNotaAberta(false); navigate(lotes.length === 1 ? `/revisao/${lotes[0]}` : '/revisao'); }}
      />
      <DialogAjuste
        produto={produtoAjuste}
        aberto={produtoAjuste != null}
        onFechar={() => setProdutoAjuste(null)}
      />
      <DialogExcluirProduto
        produto={produtoExcluir}
        aberto={produtoExcluir != null}
        onFechar={() => setProdutoExcluir(null)}
      />
      <DialogCadastroProduto
        aberto={cadastroAberto}
        onFechar={() => setCadastroAberto(false)}
        irParaRevisaoAoConcluir
      />
      <DialogCadastroGrade aberto={gradeAberta} onFechar={() => setGradeAberta(false)} />
      <DialogAdicionarVariacaoRoteador
        produto={produtoAddVariacao}
        onFechar={() => setProdutoAddVariacao(null)}
      />
      <DialogFiscalProduto
        familiaId={fiscalAberto}
        fila={filaFiscal}
        onFechar={() => setFiscalAberto(null)}
        onAvancar={setFiscalAberto}
        onSalvo={() => qc.invalidateQueries({ queryKey: QK.produtosEstoqueResumo })}
        csosnPadrao={empresaFiscal?.csosn_padrao_revenda ?? null}
      />
    </div>
  );
}
