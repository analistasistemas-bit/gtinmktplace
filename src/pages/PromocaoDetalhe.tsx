import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ExternalLink, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { useSimularPrecos } from '@/hooks/useOperacoes';
import { parsePreco } from '@/lib/operacoes';
import {
  AVISO_DESCONTO, MAX_SIMULAR, aplicarSimulacao, descontoInvalido, filtrarPorBusca, filtrarPorPai, foraDaFaixa, opcoesPai, paiDoItem, precoAlvo, sobreporSimulacao, type ModoAlvo,
} from '@/lib/promocao-simulacao';
import { PageHeader } from '@/components/ui/page-header';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DataTable, type Column } from '@/components/ui/data-table';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { EmptyState } from '@/components/ui/empty-state';
import { CarregandoMarca } from '@/components/ui/carregando-marca';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useItensPromocao, usePaisPorItem, usePromocoes } from '@/hooks/usePromocoes';
import { calcularMarkup } from '@/lib/markup';
import { cn } from '@/lib/utils';
import { fmtBRL, fmtMarkup, fmtPct } from '@/lib/formato';
import { formatarNomeProduto } from '@/lib/texto';
import { ehTipoOperavel, type AcaoPromocao } from '@/lib/operacoes';
import {
  URL_PROMOCOES_ML, aguardandoMl, ehOfertaFixa, ehTipoSoSellerCenter, emPrecoMinimoVenda, ateQuantoDaLinha, convidadoAbaixoDoPiso, corDeReferencia, descontoPct, emLeitura, filtrarItens, mlbExibido, rotuloMlb, rotuloSemLiquido, rotuloTipo,
  type ItemPromocao, type PaiDoItem, type Promocao, type SemaforoPromo,
} from '@/lib/promocoes';
import { ChipFiltro, ContagemSemaforo, SEMAFORO_UI, rotuloSemaforo } from '@/components/promocoes/contagem-semaforo';
import { usePisoPlanilha } from '@/hooks/useConfiguracoes';
import type { PisoPlanilha } from '@/lib/semaforo';
import { SheetCores } from '@/components/promocoes/sheet-cores';
import { BarraSelecao } from '@/components/promocoes/barra-selecao';
import { PreviewOperacao } from '@/components/promocoes/preview-operacao';

const PESO: Record<SemaforoPromo, number> = { vermelho: 0, amarelo: 1, verde: 2, indisponivel: 3 };
const SEM_PAIS = new Map<string, PaiDoItem>();
const TODOS_PAIS = '__todos__'; // Radix Select não aceita value vazio

// Reutilizados pela coluna da tabela desktop e pelo cartão da lista mobile — mesmo conteúdo, um só lugar.
function precoPromo(r: ItemPromocao, sim?: { aviso: string | null }) {
  const d = descontoPct(r.preco_original, r.preco_avaliado);
  return (
    <span className="block">
      {/* Selo em linha própria: na coluna estreita do cartão mobile, ao lado do preço, ele invadia o Líquido. */}
      {sim && (
        <span className="block">
          <span className="inline-block rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">simulado</span>
        </span>
      )}
      <span className="block font-medium">{r.preco_avaliado != null ? fmtBRL(r.preco_avaliado) : '—'}</span>
      {r.preco_original != null && (
        <span className="block text-xs text-muted-foreground">
          <s>{fmtBRL(r.preco_original)}</s>{d != null && ` · −${d}%`}
        </span>
      )}
      {sim?.aviso && <span className="block text-xs font-medium text-danger">{sim.aviso}</span>}
    </span>
  );
}

/** Simulação ativa: itens mesclados com a projeção do servidor + preço escolhido por anúncio. */
interface Simulacao {
  itens: Map<string, ItemPromocao>; precos: Map<string, number>; ignorados: { ml_item_id: string; motivo: string }[];
}

function liquidoCel(r: ItemPromocao) {
  const c = corDeReferencia(r);
  if (!c || c.custo == null) return <span className="text-muted-foreground">{rotuloSemLiquido(r)}</span>;
  return <span className="font-medium">{fmtBRL(c.liquido!)}</span>;
}

function markupCel(r: ItemPromocao) {
  const c = corDeReferencia(r);
  if (!c || c.custo == null) return '—';
  const { markup } = calcularMarkup(c.liquido!, c.custo);
  return <span className={markup < 0 ? 'text-danger' : undefined}>{fmtMarkup(markup)}</span>;
}

function ateQuanto(r: ItemPromocao, { tooltip, precoFixo = false }: { tooltip: boolean; precoFixo?: boolean }) {
  if (r.preco_min == null || r.preco_max == null) {
    // Campanha de preço fixo não tem faixa: rotula o convidado com líquido; sem líquido o motivo é outro (custo/cadastro).
    if (!precoFixo || r.status !== 'candidate' || !corDeReferencia(r)) return '—';
    const classe = 'text-xs text-muted-foreground';
    if (!tooltip) return <span className={classe}>Preço fixo</span>;
    return (
      <Tooltip>
        <TooltipTrigger className={classe}>Preço fixo</TooltipTrigger>
        <TooltipContent>O ML define o preço desta campanha; não dá para descer.</TooltipContent>
      </Tooltip>
    );
  }
  const a = ateQuantoDaLinha(r);
  if (a.motivo === 'nenhum') {
    // O alvo é max(piso, custo): com custo acima do piso, o que falta cobrir é o custo, não o mínimo cadastrado.
    const custo = r.projecao.some((c) => c.ate_quanto_motivo === 'nenhum' && c.custo != null && c.piso != null && c.custo > c.piso);
    const rotulo = custo ? 'Custo fora da faixa' : 'Piso fora da faixa';
    const classe = cn('text-xs font-medium', custo ? 'text-danger' : 'text-muted-foreground');
    if (!tooltip) return <span className={classe}>{rotulo}</span>;
    return (
      <Tooltip>
        <TooltipTrigger className={classe}>{rotulo}</TooltipTrigger>
        <TooltipContent>{custo ? 'Nem o maior preço da faixa cobre o custo.' : emPrecoMinimoVenda(r) ? 'Nem o maior preço da faixa atinge o preço mínimo de venda e cobre o custo. Confira o lucro antes de aderir.' : 'Nem o maior preço da faixa atinge seu líquido mínimo. Confira o lucro antes de aderir.'}</TooltipContent>
      </Tooltip>
    );
  }
  if (a.motivo === 'qualquer') return <span className="text-xs text-success">Qualquer preço da faixa</span>;
  return a.valor != null ? <span className="font-medium tabular-nums">{fmtBRL(a.valor)}</span> : '—';
}

export default function PromocaoDetalhe() {
  const { promocaoId = '' } = useParams();
  const promocoes = usePromocoes();
  const promoAtual = promocoes.data?.find((p) => p.promocao_id === promocaoId);
  const itens = useItensPromocao(promocaoId, promoAtual ? emLeitura(promoAtual, Date.now()) : false);
  const [semaforo, setSemaforo] = useState<SemaforoPromo | null>(null);
  // Só rótulos (ADR-0212): a cor de cada linha vem da projeção gravada.
  const modoPiso = usePisoPlanilha().data;
  const [participando, setParticipando] = useState(false);
  const [aberto, setAberto] = useState<ItemPromocao | null>(null);
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  // Convite de outro horário (Relâmpago) está nas duas abas: vale a aba em que foi marcado (revisão Gemini) — marcado
  // em Convidados é Aderir, em Participando é Sair; trocar de aba nunca troca a ação.
  const [convitesMarcados, setConvitesMarcados] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<{ acao: AcaoPromocao; itens: ItemPromocao[] } | null>(null);
  const [busca, setBusca] = useState('');
  const [pai, setPai] = useState<string | null>(null);
  const paisPorItem = usePaisPorItem();
  const [modo, setModo] = useState<ModoAlvo>('preco');
  const [valorTexto, setValorTexto] = useState('');
  const [simulacao, setSimulacao] = useState<Simulacao | null>(null);
  const simularM = useSimularPrecos();
  // Achado 4 (Codex): cada simulação tem uma geração; resposta de geração velha (limpou, trocou aba/campanha) é descartada.
  const geracao = useRef(0);
  const limparSimulacao = () => { geracao.current++; setSimulacao(null); };

  const promo = promocoes.data?.find((p) => p.promocao_id === promocaoId) ?? null;
  // Trocar de campanha (navegação entre detalhes) não deve arrastar a seleção anterior.
  useEffect(() => { setSelecionados(new Set()); setPreview(null); setBusca(''); setPai(null); limparSimulacao(); }, [promocaoId]);

  const podeSelecionar = promo != null && ehTipoOperavel(promo.tipo) && promo.status !== 'finished';
  // Preço escolhido: convidados de DEAL/Relâmpago (aderir) e participantes de DEAL (alterar preço — emenda 2026-11-03).
  // SMART: preço do ML; Relâmpago participando: o ML exige sair e entrar de novo.
  const podeSimular = podeSelecionar && (participando ? promo.tipo === 'DEAL' : promo.tipo === 'DEAL' || promo.tipo === 'LIGHTNING');
  const podeAlterar = podeSelecionar && promo.tipo === 'DEAL';
  const precoFixo = promo?.tipo === 'SMART' || ehOfertaFixa(promo?.tipo);
  // Achado Codex (diff): sobre o item ATUAL (refetch traz status/faixa/reserva novos), só preço, projeção e semáforo
  // simulados — e só enquanto o item mantém o status de quando foi simulado (mudou → a simulação não vale mais).
  // Piso sobre o preço do sync, antes da simulação: simular abaixo de R$ 19 avisa, não some com a linha.
  const itensVisao = useMemo(() => (itens.data ?? []).filter((i) => !convidadoAbaixoDoPiso(i)).map((i) => {
    const s = simulacao?.itens.get(i.ml_item_id);
    return s && s.status === i.status ? sobreporSimulacao(i, s) : i;
  }), [itens.data, simulacao]);
  const mapaPais = paisPorItem.data ?? SEM_PAIS;
  // Opções do filtro de produto seguem o chip de semáforo ativo (chip com 0 no PAI escolhido fica desabilitado: o PAI nunca some).
  const opcoesDePai = useMemo(() => opcoesPai(filtrarItens(itensVisao, { semaforo, participando }), mapaPais), [itensVisao, semaforo, participando, mapaPais]);
  const daAba = useMemo(() => filtrarPorPai(filtrarPorBusca(filtrarItens(itensVisao, { semaforo: null, participando }), busca), mapaPais, pai), [itensVisao, participando, busca, mapaPais, pai]);
  const linhas = useMemo(() => filtrarPorPai(filtrarPorBusca(filtrarItens(itensVisao, { semaforo, participando }), busca), mapaPais, pai), [itensVisao, semaforo, participando, busca, mapaPais, pai]);
  const linhasMobile = useMemo(() => [...linhas].sort((a, b) => PESO[a.pior_semaforo] - PESO[b.pior_semaforo]), [linhas]);

  const selecionadosItens = useMemo(() => itensVisao.filter((i) => selecionados.has(i.ml_item_id)), [itensVisao, selecionados]);
  // Convite de outro horário (Relâmpago) está nas duas abas: conta como convidado em Convidados e como participante
  // em Participando, nunca nos dois (o mesmo clique não oferece Aderir e Sair).
  const convidadosSelecionados = selecionadosItens.filter((i) => i.status === 'candidate' || convitesMarcados.has(i.ml_item_id));
  const participandoSelecionados = selecionadosItens.filter((i) => (i.status === 'started' || i.status === 'pending') && !convitesMarcados.has(i.ml_item_id));
  const todosMarcadosNoFiltro = linhas.length > 0 && linhas.every((r) => selecionados.has(r.ml_item_id));
  // A simulação age sobre o grupo da aba: convidados (aderir) ou participantes (alterar preço).
  const alvoSimulacao = participando ? participandoSelecionados : convidadosSelecionados;

  const valor = parsePreco(valorTexto);
  async function simularSelecionados() {
    if (!promo || valor == null) return;
    const base = new Map((itens.data ?? []).map((i) => [i.ml_item_id, i]));
    const pedidos: { ml_item_id: string; preco: number }[] = [];
    const semPreco: { ml_item_id: string; motivo: string }[] = [];
    for (const it of alvoSimulacao) {
      const p = precoAlvo(base.get(it.ml_item_id) ?? it, modo, valor);
      if (p == null) semPreco.push({ ml_item_id: it.ml_item_id, motivo: 'Sem preço original para aplicar o desconto' });
      else pedidos.push({ ml_item_id: it.ml_item_id, preco: p });
    }
    if (!pedidos.length) { toast.error('Nenhum anúncio selecionado pode receber esse valor.'); return; }
    if (pedidos.length > MAX_SIMULAR) { toast.error(`Selecione até ${MAX_SIMULAR} anúncios por simulação.`); return; }
    const g = ++geracao.current;
    try {
      const res = await simularM.mutateAsync({ promocao_id: promo.promocao_id, itens: pedidos });
      if (g !== geracao.current) return;
      const mesclados = aplicarSimulacao(itens.data ?? [], res);
      setSimulacao({
        itens: mesclados,
        precos: new Map([...mesclados].map(([id, it]) => [id, it.preco_avaliado!])),
        ignorados: [...semPreco, ...res.flatMap((r) => (r.status === 'ignorado' ? [{ ml_item_id: r.ml_item_id, motivo: r.motivo }] : []))],
      });
    } catch (e) {
      if (g === geracao.current) toast.error(e instanceof Error ? e.message : 'Não foi possível simular agora.');
    }
  }

  function marcarConvites(ids: string[], marcar: boolean) {
    const convites = ids.filter((id) => itensVisao.some((i) => i.ml_item_id === id && i.convite_aberto));
    if (!convites.length) return;
    setConvitesMarcados((prev) => {
      const novo = new Set(prev);
      for (const id of convites) { if (marcar && !participando) novo.add(id); else novo.delete(id); }
      return novo;
    });
  }
  function alternarItem(id: string) {
    marcarConvites([id], !selecionados.has(id));
    setSelecionados((prev) => {
      const novo = new Set(prev);
      if (novo.has(id)) novo.delete(id); else novo.add(id);
      return novo;
    });
  }
  function alternarTodos(marcar: boolean) {
    // Só quem muda de estado: o convite já marcado na outra aba mantém a ação dela (revisão Grok).
    marcarConvites(linhas.filter((r) => marcar !== selecionados.has(r.ml_item_id)).map((r) => r.ml_item_id), marcar);
    setSelecionados((prev) => {
      const novo = new Set(prev);
      for (const r of linhas) { if (marcar) novo.add(r.ml_item_id); else novo.delete(r.ml_item_id); }
      return novo;
    });
  }
  const contagem = useMemo(() => {
    const c = { convidados: 0, convidados_verde: 0, participando: 0, verde: 0, amarelo: 0, vermelho: 0, indisponivel: 0, participando_vermelho: 0, ml_pct_max: null };
    for (const i of daAba) c[i.pior_semaforo]++;
    return c;
  }, [daAba]);

  // Código interno (PAI) ao lado do MLB; anúncio sem vínculo local fica só com o MLB.
  const codigoInterno = (r: ItemPromocao) => { const c = paiDoItem(r, mapaPais)?.codigo_pai; return c ? ` · Cód. ${c}` : ''; };

  const simInfo = (r: ItemPromocao) => {
    const p = simulacao?.precos.get(r.ml_item_id);
    return p == null ? undefined : { aviso: foraDaFaixa(r, p) };
  };

  const colunas: Column<ItemPromocao>[] = [
    ...(podeSelecionar ? [{
      key: 'sel', header: (
        <Checkbox aria-label="Selecionar todos" checked={todosMarcadosNoFiltro} onCheckedChange={(v) => alternarTodos(!!v)} />
      ), className: 'w-10',
      cell: (r: ItemPromocao) => (
        <Checkbox
          aria-label={`Selecionar ${mlbExibido(r)}`} checked={selecionados.has(r.ml_item_id)}
          onCheckedChange={() => alternarItem(r.ml_item_id)} onClick={(e) => e.stopPropagation()}
        />
      ),
    } satisfies Column<ItemPromocao>] : []),
    {
      key: 'semaforo', header: 'Semáforo', className: 'w-12',
      sortValue: (r) => PESO[r.pior_semaforo],
      cell: (r) => {
        const ui = SEMAFORO_UI[r.pior_semaforo];
        const label = rotuloSemaforo(r.pior_semaforo, modoPiso);
        return (
          <span title={label} className="inline-flex">
            <ui.Icon className={cn('size-4', ui.text)} aria-hidden />
            <span className="sr-only">{label}</span>
          </span>
        );
      },
    },
    {
      key: 'anuncio', header: 'Anúncio',
      cell: (r) => (
        <div className={`flex min-w-0 items-center gap-3 ${r.pior_semaforo === 'indisponivel' ? 'text-muted-foreground' : ''}`}>
          {r.thumbnail && <img src={r.thumbnail} alt="" className="size-10 shrink-0 rounded object-cover" loading="lazy" />}
          <div className="min-w-0 max-w-[14rem] 2xl:max-w-[24rem]">
            <p className="truncate" title={formatarNomeProduto(r.titulo) || r.ml_item_id}>{formatarNomeProduto(r.titulo) || r.ml_item_id}</p>
            <p className="whitespace-normal text-xs text-muted-foreground">{rotuloMlb(r)}{codigoInterno(r)}{r.estoque_min != null ? ` · Estoque mín. ${r.estoque_min}` : ''}</p>
            {r.convite_aberto && <p className="text-xs text-info">{participando ? 'Convite aberto para outro horário' : 'Já participa em outro horário'}</p>}
            {promo && aguardandoMl(r, promo) && <p className="text-xs text-warning">Aguardando o ML ativar</p>}
          </div>
        </div>
      ),
    },
    {
      key: 'preco', header: 'Preço na promoção', className: 'whitespace-normal text-right tabular-nums leading-tight',
      sortValue: (r) => r.preco_avaliado,
      cell: (r) => precoPromo(r, simInfo(r)),
    },
    {
      key: 'banca', header: 'ML banca', className: 'text-right tabular-nums',
      cell: (r) => r.ml_pct ? (
        <Tooltip>
          <TooltipTrigger className="underline decoration-dotted">{fmtPct(r.ml_pct)}</TooltipTrigger>
          <TooltipContent>Parte do desconto paga pelo Mercado Livre — não incluída no líquido.</TooltipContent>
        </Tooltip>
      ) : '—',
    },
    {
      key: 'liquido', header: 'Líquido', className: 'text-right tabular-nums',
      sortValue: (r) => corDeReferencia(r)?.liquido ?? null,
      cell: (r) => liquidoCel(r),
    },
    {
      key: 'markup', header: 'Markup', className: 'text-right tabular-nums',
      sortValue: (r) => { const c = corDeReferencia(r); return c && c.custo ? calcularMarkup(c.liquido!, c.custo).markup : null; },
      cell: (r) => markupCel(r),
    },
    {
      key: 'ate', header: 'Até quanto descer', className: 'whitespace-normal w-40 text-right leading-tight',
      cell: (r) => ateQuanto(r, { tooltip: true, precoFixo }),
    },
    {
      key: 'ml', header: <span className="sr-only">Abrir no Mercado Livre</span>, stickyRight: true,
      cell: (r) => r.permalink ? (
        <a href={r.permalink} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
          aria-label={`Abrir ${mlbExibido(r)} no Mercado Livre`} className="inline-flex size-11 items-center justify-center rounded-md hover:bg-muted">
          <ExternalLink className="size-4" aria-hidden />
        </a>
      ) : null,
    },
  ];

  if (!promocoes.isLoading && !promo) {
    return (
      <div className="flex flex-col gap-6 p-4 sm:p-6">
        <EmptyState title="Campanha não encontrada." description="Ela pode ter saído da lista do Mercado Livre na última atualização." />
      </div>
    );
  }

  return (
    <TooltipProvider>
    <div className="flex h-full flex-col gap-6 p-4 sm:p-6">
      <Breadcrumbs items={[{ label: 'Promoções', to: '/promocoes' }, { label: promo?.nome ?? promocaoId }]} />
      <PageHeader
        title={promo?.nome ?? promocaoId}
        subtitle={promo ? `${rotuloTipo(promo.tipo)}${promo.prazo_adesao ? ` · adesão até ${new Date(promo.prazo_adesao).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''}` : undefined}
        actions={<Button asChild variant="outline"><a href={URL_PROMOCOES_ML} target="_blank" rel="noreferrer">Abrir no Seller Center <ExternalLink className="size-4" aria-hidden /></a></Button>}
      />
      {promo && ehTipoSoSellerCenter(promo.tipo) && (
        <p className="rounded-lg border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          Este tipo de campanha ainda não pode ser ativado pelo PubliAI. Use o Seller Center.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <ChipFiltro ativo={semaforo == null} onClick={() => setSemaforo(null)}>
            <span className="font-semibold tabular-nums">{daAba.length}</span>
            <span className="text-muted-foreground">Todos</span>
          </ChipFiltro>
          <ContagemSemaforo contagem={contagem} ativo={semaforo} onFiltro={setSemaforo} modo={modoPiso} />
        </div>
        <Tabs value={participando ? 'participando' : 'convidados'}
          onValueChange={(v) => { setParticipando(v === 'participando'); setSemaforo(null); setPai(null); limparSimulacao(); }}>
          <TabsList aria-label="Filtrar por participação">
            <TabsTrigger value="convidados">Convidados</TabsTrigger>
            <TabsTrigger value="participando">Participando</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex w-full flex-col gap-3 sm:flex-row lg:max-w-2xl">
        <Select value={pai ?? TODOS_PAIS} onValueChange={(v) => {
          // Revisão Grok: seleção de outro PAI ficaria fora da tela mas dentro da operação.
          setPai(v === TODOS_PAIS ? null : v); setSelecionados(new Set()); setPreview(null);
        }} disabled={opcoesDePai.length === 0}>
          <SelectTrigger className="w-full sm:w-72" aria-label="Filtrar por produto PAI">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS_PAIS}>Todos os produtos</SelectItem>
            {opcoesDePai.map((o) => (
              <SelectItem key={o.codigo_pai} value={o.codigo_pai}>
                {o.nome} <span className="text-muted-foreground">({o.qtd})</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar produto, MLB ou SKU"
            aria-label="Buscar anúncios da campanha" className="pl-9 pr-9"
          />
          {busca && (
            <button type="button" onClick={() => setBusca('')} aria-label="Limpar busca"
              className="absolute right-1 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted">
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
        </div>
        {podeSimular && (
          <div className="flex flex-wrap items-center gap-2">
            <Tabs value={modo} onValueChange={(v) => setModo(v as ModoAlvo)}>
              <TabsList aria-label="Aplicar desconto ou preço">
                <TabsTrigger value="preco">Preço R$</TabsTrigger>
                <TabsTrigger value="desconto">Desconto %</TabsTrigger>
              </TabsList>
            </Tabs>
            <Input
              value={valorTexto} onChange={(e) => setValorTexto(e.target.value)} inputMode="decimal"
              placeholder={modo === 'desconto' ? 'Ex.: 15' : 'Ex.: 59,90'}
              aria-label={modo === 'desconto' ? 'Desconto em %' : 'Preço em reais'} className="w-28 tabular-nums"
            />
            <Button
              onClick={simularSelecionados}
              disabled={valor == null || descontoInvalido(modo, valor) || alvoSimulacao.length === 0 || simularM.isPending}>
              {simularM.isPending ? 'Calculando…' : `Simular ${alvoSimulacao.length || ''}`.trim()}
            </Button>
            {simulacao && <Button variant="ghost" onClick={limparSimulacao}>Limpar simulação</Button>}
            {descontoInvalido(modo, valor) && <p className="w-full text-xs text-danger">{AVISO_DESCONTO}</p>}
          </div>
        )}
      </div>
      {podeSimular && (simulacao || alvoSimulacao.length === 0) && (
        <p className="-mt-3 text-xs text-muted-foreground">
          {simulacao
            ? <>
                {simulacao.itens.size} simulado{simulacao.itens.size === 1 ? '' : 's'} com o líquido exato do Mercado Livre
                {simulacao.ignorados.length > 0 && (
                  <span title={simulacao.ignorados.slice(0, 8).map((i) => `${i.ml_item_id}: ${i.motivo}`).join('\n')} className="text-danger">
                    {` · ${simulacao.ignorados.length} não simulado${simulacao.ignorados.length === 1 ? '' : 's'} (ficam de fora)`}
                  </span>
                )}
                {participando ? '. Alterar preço usa o preço simulado.' : '. Aderir usa o preço simulado.'}
              </>
            : `Busque o produto, selecione as variações e aplique o mesmo desconto ou preço (até ${MAX_SIMULAR} por vez).`}
        </p>
      )}
      {/* Achado 1 (revisão): quem rola é este bloco, não a página — a BarraSelecao (abaixo, fora
          do scroll) fica sempre visível, presa ao rodapé da área visível. */}
      <div className="flex-1 overflow-y-auto">
        {itens.isLoading ? (
          <CarregandoMarca rotulo="Carregando" mensagem="Lendo os anúncios da campanha…" />
        ) : (<>
        <div className="hidden overflow-x-auto md:block">
          <DataTable
            columns={colunas} rows={linhas} rowKey={(r) => r.ml_item_id}
            defaultSort={{ key: 'semaforo', dir: 'asc' }}
            onRowClick={setAberto}
            empty={<p className="py-8 text-center text-sm text-muted-foreground">Nenhum anúncio neste filtro.</p>}
          />
        </div>
        <div className="md:hidden" data-testid="lista-mobile">
          {podeSelecionar && (
            <div className="mb-2 flex items-center gap-2">
              <Checkbox
                id="sel-todos-mobile" aria-label="Selecionar todos" disabled={linhas.length === 0}
                checked={todosMarcadosNoFiltro} onCheckedChange={(v) => alternarTodos(!!v)}
              />
              <label htmlFor="sel-todos-mobile" className="text-sm text-muted-foreground">Selecionar todos</label>
            </div>
          )}
          <ListaMobile
            linhas={linhasMobile} onAbrir={setAberto} simInfo={simInfo} codigoInterno={codigoInterno}
            podeSelecionar={podeSelecionar} selecionados={selecionados} onToggle={alternarItem}
            participando={participando} campanha={promo} modoPiso={modoPiso}
          />
        </div>
        </>)}
      </div>
      <BarraSelecao
        convidados={convidadosSelecionados.length} participando={participandoSelecionados.length}
        onAderir={() => {
          // Achado Codex (diff): preview aberto no meio do cálculo congelaria a projeção velha com o preço novo.
          if (simularM.isPending) { toast.info('Aguarde a simulação terminar.'); return; }
          setPreview({ acao: 'aderir', itens: convidadosSelecionados });
        }}
        onSair={() => setPreview({ acao: 'sair', itens: participandoSelecionados })}
        onAlterar={podeAlterar ? () => {
          if (simularM.isPending) { toast.info('Aguarde a simulação terminar.'); return; }
          setPreview({ acao: 'alterar_preco', itens: participandoSelecionados });
        } : undefined}
        onLimpar={() => setSelecionados(new Set())}
      />
      <SheetCores item={aberto} simulado={aberto != null && (simulacao?.precos.has(aberto.ml_item_id) ?? false)} onClose={() => setAberto(null)} />
      <PreviewOperacao
        acao={preview?.acao ?? 'aderir'} tipo={ehTipoOperavel(promo?.tipo) ? promo.tipo : 'DEAL'}
        promocaoId={promocaoId} promocaoNome={promo?.nome ?? promocaoId} itens={preview?.itens ?? []}
        aberto={preview != null} onClose={() => setPreview(null)}
        onSucesso={() => { setSelecionados(new Set()); limparSimulacao(); }}
        simulados={simulacao?.precos}
      />
    </div>
    </TooltipProvider>
  );
}

/** Cartões abaixo de `md` — a DataTable estoura a largura e some preço/líquido/markup no scroll horizontal. */
function ListaMobile({ linhas, onAbrir, podeSelecionar, selecionados, onToggle, simInfo, codigoInterno, participando, campanha, modoPiso }: {
  modoPiso?: PisoPlanilha;
  codigoInterno: (r: ItemPromocao) => string;
  participando: boolean; campanha: Pick<Promocao, 'status' | 'tipo'> | null;
  linhas: ItemPromocao[]; onAbrir: (r: ItemPromocao) => void;
  simInfo: (r: ItemPromocao) => { aviso: string | null } | undefined;
  podeSelecionar: boolean; selecionados: Set<string>; onToggle: (id: string) => void;
}) {
  if (linhas.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">Nenhum anúncio neste filtro.</p>;
  }
  return (
    <ul className="flex flex-col gap-3">
      {linhas.map((r) => {
        const ui = SEMAFORO_UI[r.pior_semaforo];
        const temFaixa = r.preco_min != null && r.preco_max != null;
        const a = temFaixa ? ateQuantoDaLinha(r) : null;
        return (
          <li key={r.ml_item_id} className="relative rounded-xl border bg-card shadow-xs">
            {podeSelecionar && (
              <div className="absolute left-3 top-4 z-10">
                <Checkbox
                  aria-label={`Selecionar ${mlbExibido(r)}`} checked={selecionados.has(r.ml_item_id)}
                  onCheckedChange={() => onToggle(r.ml_item_id)} onClick={(e) => e.stopPropagation()}
                />
              </div>
            )}
            <button type="button" onClick={() => onAbrir(r)}
              className={cn('w-full rounded-xl p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', podeSelecionar && 'pl-10')}>
              <div className={cn('flex min-w-0 items-center gap-3 pr-9', r.pior_semaforo === 'indisponivel' && 'text-muted-foreground')}>
                {r.thumbnail && <img src={r.thumbnail} alt="" className="size-12 shrink-0 rounded object-cover" loading="lazy" />}
                <span title={rotuloSemaforo(r.pior_semaforo, modoPiso)} className="inline-flex shrink-0">
                  <ui.Icon className={cn('size-4', ui.text)} aria-hidden />
                  <span className="sr-only">{rotuloSemaforo(r.pior_semaforo, modoPiso)}</span>
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{formatarNomeProduto(r.titulo) || r.ml_item_id}</p>
                  <p className="text-xs text-muted-foreground">{rotuloMlb(r)}{codigoInterno(r)}{r.estoque_min != null ? ` · Estoque mín. ${r.estoque_min}` : ''}</p>
            {r.convite_aberto && <p className="text-xs text-info">{participando ? 'Convite aberto para outro horário' : 'Já participa em outro horário'}</p>}
            {campanha && aguardandoMl(r, campanha) && <p className="text-xs text-warning">Aguardando o ML ativar</p>}
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2">
                <div>
                  <dt className="text-xs text-muted-foreground">Promo</dt>
                  <dd className="tabular-nums">{precoPromo(r, simInfo(r))}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Líquido</dt>
                  <dd className="tabular-nums font-medium">{liquidoCel(r)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Markup</dt>
                  <dd className="tabular-nums font-medium">{markupCel(r)}</dd>
                </div>
              </dl>
              {(temFaixa || r.ml_pct) && (
                <div className="mt-3 flex flex-col gap-0.5 text-xs">
                  {temFaixa && (
                    <>
                      <p><span className="text-muted-foreground">Até quanto descer:</span> {ateQuanto(r, { tooltip: false })}</p>
                      {a?.motivo === 'nenhum' && (
                        <p className="text-muted-foreground">{emPrecoMinimoVenda(r) ? 'Nem o maior preço da faixa atinge o preço mínimo de venda e cobre o custo.' : 'Nenhum preço da faixa atinge o líquido mínimo.'}</p>
                      )}
                    </>
                  )}
                  {r.ml_pct ? <p className="text-muted-foreground">ML banca {fmtPct(r.ml_pct)}</p> : null}
                </div>
              )}
            </button>
            {r.permalink && (
              <a href={r.permalink} target="_blank" rel="noreferrer"
                aria-label={`Abrir ${mlbExibido(r)} no Mercado Livre`}
                className="absolute right-1 top-1 inline-flex size-11 items-center justify-center rounded-md hover:bg-muted">
                <ExternalLink className="size-4" aria-hidden />
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
