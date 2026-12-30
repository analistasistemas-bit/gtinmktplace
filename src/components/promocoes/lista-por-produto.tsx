// ADR-0170, emenda 2026-12-29 (2) — aba "Por produto": consulta. Aderir e Sair levam ao detalhe da campanha,
// que é quem confere os dados e envia; nada é enviado daqui.
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BadgePercent, ExternalLink, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CarregandoMarca } from '@/components/ui/carregando-marca';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { StatusPill } from '@/components/ui/status-pill';
import { Pagination } from '@/components/ui/pagination';
import { FotoAmpliavel } from '@/components/foto-ampliavel';
import { usePisoPlanilha } from '@/hooks/useConfiguracoes';
import { usePodeExecutarOperacao } from '@/hooks/useOperacoes';
import { usePaginacao } from '@/hooks/usePaginacao';
import { usePromocoesPorProduto } from '@/hooks/usePromocoesPorProduto';
import { useTextoBusca } from '@/hooks/useTextoBusca';
import { useUrlViva } from '@/hooks/useUrlViva';
import { fmtBRL } from '@/lib/formato';
import { urlMlGrande } from '@/lib/produtos-saldo';
import { resumoLucro } from '@/lib/promocao-simulacao';
import { URL_PROMOCOES_ML, aguardandoMl, descontoPct, ehTipoOperavel, rotuloMlb, rotuloTipo, type ItemPromocao } from '@/lib/promocoes';
import { MIN_BUSCA, buscaValida, buscarProdutos, convitesInativos, urlDetalhe, type LinhaCampanha, type ProdutoPromocoes } from '@/lib/promocoes-por-produto';
import { cn } from '@/lib/utils';
import { SEMAFORO_UI, rotuloSemaforo } from './contagem-semaforo';
import { SheetCores } from './sheet-cores';

const TAMANHOS = [20, 50, 100];
const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function ListaPorProduto() {
  const [searchParams, setSearchParams] = useSearchParams();
  const url = useUrlViva(searchParams, setSearchParams);
  const [texto, setTexto] = useTextoBusca(url, searchParams);
  return (
    <div className="mt-4 flex flex-col gap-4">
      <div className="relative w-full sm:max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Nome, MLB, SKU ou código do produto"
          aria-label="Buscar promoções de um produto" className="pl-9 pr-9" />
        {texto && (
          <button type="button" onClick={() => setTexto('')} aria-label="Limpar busca"
            className="absolute right-1 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted">
            <X className="size-4" aria-hidden />
          </button>
        )}
      </div>
      {/* Montado só com busca válida: sem ela, nada é lido do banco. */}
      {buscaValida(texto) ? <Resultado termo={texto} /> : (
        <EmptyState icon={Search} title="Busque um produto"
          description={`Digite pelo menos ${MIN_BUSCA} letras ou números para ver em quais campanhas ele está e para quais foi convidado.`} />
      )}
    </div>
  );
}

function Resultado({ termo }: { termo: string }) {
  const { linhas, isLoading, isError, semMapa, leiturasIncompletas, refetch } = usePromocoesPorProduto();
  const podeExecutar = usePodeExecutarOperacao();
  const termoAdiado = useDeferredValue(termo);
  const produtos = useMemo(() => buscarProdutos(linhas ?? [], termoAdiado), [linhas, termoAdiado]);
  const ocultos = useMemo(() => convitesInativos(linhas ?? [], termoAdiado), [linhas, termoAdiado]);
  // Mesmo painel do detalhe da campanha: comissão, imposto, frete e custo de cada cor.
  const [calculo, setCalculo] = useState<ItemPromocao | null>(null);
  const pag = usePaginacao(produtos, { tamanhoInicial: TAMANHOS[0] });
  const { reset } = pag;
  useEffect(() => reset(), [termoAdiado, reset]);
  const topo = useRef<HTMLDivElement>(null);
  const irPara = (n: number) => {
    pag.irPara(n);
    topo.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  if (isError) {
    return (
      <EmptyState icon={BadgePercent} title="Não foi possível carregar as promoções dos produtos." description="Os dados das campanhas não responderam."
        action={<Button variant="outline" onClick={refetch}>Tentar novamente</Button>} />
    );
  }
  if (isLoading || !linhas) return <CarregandoMarca rotulo="Carregando" mensagem="Lendo as campanhas dos produtos…" />;

  return (
    <div ref={topo} className="flex scroll-mt-6 flex-col gap-4">
      {leiturasIncompletas > 0 && (
        <p className="text-sm text-warning">
          {leiturasIncompletas === 1 ? 'A leitura de 1 campanha falhou ou ainda não terminou' : `A leitura de ${leiturasIncompletas} campanhas falhou ou ainda não terminou`}; pode faltar resultado aqui.
        </p>
      )}
      {semMapa && <p className="text-sm text-warning">Não foi possível juntar as cores de cada produto agora. Os resultados estão separados por anúncio.</p>}
      {ocultos > 0 && (
        <p className="text-sm text-muted-foreground">
          {ocultos === 1 ? '1 convite oculto' : `${ocultos} convites ocultos`}: anúncio inativo no Mercado Livre (pausado, sem estoque ou encerrado).
        </p>
      )}
      {produtos.length === 0 ? (
        <EmptyState icon={BadgePercent} title="Nenhuma campanha para essa busca"
          description="Só aparecem produtos em campanha ativa ou futura, ou com convite a partir de R$ 19,00, na última leitura do Mercado Livre." />
      ) : pag.itensPagina.map((p) => <BlocoProduto key={p.chave} produto={p} podeExecutar={podeExecutar} onCalculo={setCalculo} />)}
      <SheetCores item={calculo} onClose={() => setCalculo(null)} />
      {pag.total > TAMANHOS[0] && (
        <Pagination rotuloItem="produto" tamanhos={TAMANHOS} paginaAtual={pag.paginaAtual} totalPaginas={pag.totalPaginas}
          inicio={pag.inicio} fim={pag.fim} total={pag.total} tamanho={pag.tamanho} onIrPara={irPara} onTamanho={pag.setTamanho} />
      )}
    </div>
  );
}

interface PropsLinha { podeExecutar: boolean; onCalculo: (i: ItemPromocao) => void }

function BlocoProduto({ produto: p, ...props }: { produto: ProdutoPromocoes } & PropsLinha) {
  const id = `produto-${p.chave}`;
  return (
    <section aria-labelledby={id} className="rounded-xl border bg-card shadow-xs">
      <header className="flex items-center gap-3 border-b p-4">
        {p.thumbnail && (
          <FotoAmpliavel temFoto urlGrande={urlMlGrande(p.thumbnail)} urlReserva={p.thumbnail} nome={p.nome}>
            <img src={p.thumbnail} alt="" className="size-10 shrink-0 rounded object-cover" loading="lazy" />
          </FotoAmpliavel>
        )}
        <div className="min-w-0">
          <h3 id={id} className="line-clamp-2 font-semibold sm:line-clamp-1">{p.nome}</h3>
          {p.codigoPai && <p className="text-xs text-muted-foreground">Cód. {p.codigoPai}</p>}
        </div>
      </header>
      <Grupo titulo="Participando" linhas={p.participando} {...props} />
      <Grupo titulo="Convidado" linhas={p.convidado} {...props} />
    </section>
  );
}

function Grupo({ titulo, linhas, ...props }: { titulo: string; linhas: LinhaCampanha[] } & PropsLinha) {
  if (linhas.length === 0) return null;
  return (
    <div className="border-b last:border-b-0">
      <h4 className="px-4 pt-3 text-xs font-medium text-muted-foreground">
        {titulo} <span className="tabular-nums">{linhas.length}</span>
      </h4>
      <ul className="divide-y">
        {linhas.map((l) => <Linha key={`${l.promocao.promocao_id}:${l.item.ml_item_id}`} l={l} {...props} />)}
      </ul>
    </div>
  );
}

function Linha({ l, podeExecutar, onCalculo }: { l: LinhaCampanha } & PropsLinha) {
  const { promocao: p, item: i } = l;
  const modoPiso = usePisoPlanilha().data;
  const nome = p.nome ?? rotuloTipo(p.tipo);
  const convidado = l.grupo === 'convidado';
  const cores = i.projecao.map((c) => [c.cor, c.sku].filter(Boolean).join(' ')).filter(Boolean);
  const prazo = convidado && p.prazo_adesao ? `adesão até ${dataHora(p.prazo_adesao)}` : p.fim ? `até ${dataHora(p.fim)}` : null;
  const espera = convidado || i.status !== 'pending' ? null : aguardandoMl(i, p) ? 'aguardando o ML' : 'começa depois';
  const desconto = descontoPct(i.preco_original, i.preco_avaliado);
  const lucro = i.preco_avaliado != null ? resumoLucro(i, { preco: i.preco_avaliado, projecao: i.projecao, pior_semaforo: i.pior_semaforo })?.lucro : null;
  const ui = SEMAFORO_UI[i.pior_semaforo];
  const rotulo = rotuloSemaforo(i.pior_semaforo, modoPiso);
  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium"><Link to={urlDetalhe(l)} className="hover:underline">{nome}</Link>{l.inativo && <StatusPill tone="neutral" className="ml-2">Anúncio inativo</StatusPill>}</p>
        <p className="text-xs text-muted-foreground">{[rotuloTipo(p.tipo), prazo, espera].filter(Boolean).join(' · ')}</p>
        <p className="text-xs text-muted-foreground">
          {rotuloMlb(i)}
          {cores.length > 0 && <span title={cores.join(', ')}>{` · ${cores[0]}${cores.length > 1 ? ` e mais ${cores.length - 1}` : ''}`}</span>}
        </p>
        <p className="text-xs text-muted-foreground">{p.itens_sincronizados_em ? `Lido em ${dataHora(p.itens_sincronizados_em)}` : 'Leitura pendente'}</p>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
        {l.outroHorario ? <p className="text-sm text-info">Convite para outro horário</p> : (
          <button type="button" onClick={() => onCalculo(i)} title="Ver o cálculo"
            className="flex min-h-11 items-center gap-3 rounded-md px-2 text-left text-sm tabular-nums leading-tight hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-right">
            <span>
              <span className="block font-medium">{i.preco_avaliado != null ? fmtBRL(i.preco_avaliado) : '—'}{desconto != null && <span className="font-normal text-muted-foreground"> · −{desconto}%</span>}</span>
              {lucro != null && <span className={cn('block text-xs underline decoration-dotted underline-offset-2', lucro < 0 ? 'text-danger' : 'text-muted-foreground')}>lucro estimado {fmtBRL(lucro)}</span>}
            </span>
            <span title={rotulo} className="inline-flex shrink-0">
              <ui.Icon className={cn('size-4', ui.text)} aria-hidden />
              <span className="sr-only">{rotulo}</span>
            </span>
            <span className="sr-only">{`Ver cálculo de ${nome} com ${i.ml_item_id}`}</span>
          </button>
        )}
        {!ehTipoOperavel(p.tipo) ? (
          <Button asChild size="sm" variant="ghost">
            <a href={URL_PROMOCOES_ML} target="_blank" rel="noreferrer">Gerenciar no Mercado Livre <ExternalLink className="size-4" aria-hidden /></a>
          </Button>
        ) : podeExecutar && (
          <Button asChild size="sm" variant={convidado ? 'default' : 'outline'} className="min-h-11 sm:min-h-8">
            <Link to={urlDetalhe(l)} aria-label={convidado ? `Aderir a ${nome} com ${i.ml_item_id}` : `Sair de ${nome} com ${i.ml_item_id}`}>{convidado ? 'Aderir' : 'Sair'}</Link>
          </Button>
        )}
      </div>
    </li>
  );
}
