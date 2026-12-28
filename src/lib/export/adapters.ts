import type { SaldoPendente } from '@/lib/saldo-pendente';
import { fmtBRL, fmtInt, fmtMarkup, fmtPct } from '@/lib/formato';
import { fmtDataCurta, labelStatusPedido, labelStatusEnvio, rotuloChaveEnvio } from '@/lib/ml-status';
import { filtroAtivo, rotuloTipo, textoFaceta, type FiltroValores, type PublicadoItem, type FiltroPublicados } from '@/lib/publicados';
import { calcularResumoPublicados } from '@/lib/resumo-publicados';
import type { Periodo } from '@/lib/metricas';
import type { ResumoViabilidade } from '@/lib/analise-viabilidade';
import { nomeExibicaoComprador, retidoDoPedido, rotuloNaoFaturavel, type Pedido, type KpisPedidos } from '@/lib/pedidos-faturamento';
import type { Devolucao } from '@/lib/devolucoes';
import { labelTipoDevolucao } from '@/lib/devolucoes';
import { labelStatusLiberacao, statusLiberacao } from '@/lib/status-liberacao';
import { ROTULO_GRUPO, ROTULO_SITUACAO, type LinhaAnalise, type ResumoAnalise } from '@/lib/analise-devolucoes';
import type { EstadoDev } from '@/lib/analise-devolucoes-url';
import type { Pergunta } from '@/lib/perguntas';
import type { GeografiaVendas } from '@/lib/geografia-vendas';
import type { ResumoVendas, PontoSerie } from '@/lib/resumo-vendas';
import type { ProdutoTop } from '@/lib/cockpit';
import type { CanalAtivo } from '@/lib/canal-ativo';
import { infoCanal } from '@/lib/canais';
import type {
  ReportData,
  ExportConfig,
  Coluna,
  Kpi,
  BlocoResumo,
  DashboardMetrica,
  DashboardPontoVisual,
  DashboardPdfVisual,
  DashboardLiberacaoVisual,
} from './tipos';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fmtData(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('pt-BR');
}

/** Rótulo legível do período para o cabeçalho do relatório. */
const ROTULO_PENDENTES = 'Pendentes de saque, todas as datas';

export function rotuloPeriodo(p: Periodo): string {
  if (p.tipo === 'hoje') return 'Hoje';
  if (p.tipo === 'mes_atual') return 'Mês atual';
  return p.tipo === 'preset' ? `Últimos ${p.dias} dias` : `${fmtData(p.desde)} – ${fmtData(p.ate)}`;
}

const DIR = 'right' as const;

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

const COLS_DASHBOARD: Coluna[] = [
  { chave: 'periodo', titulo: 'Período' },
  { chave: 'faturamento', titulo: 'Faturamento', alinhamento: DIR },
  { chave: 'liquido', titulo: 'Líquido', alinhamento: DIR },
  { chave: 'pedidos', titulo: 'Pedidos', alinhamento: DIR },
];

export interface DashboardReportArgs {
  resumo: ResumoVendas;
  kpisPedidos: KpisPedidos;
  serie: PontoSerie[];
  top: ProdutoTop[];
  geografia: GeografiaVendas;
  periodo: Periodo;
  canal: CanalAtivo;
  config: ExportConfig;
  visual?: {
    metrica: DashboardMetrica;
    pontos: DashboardPontoVisual[];
    principais: DashboardPdfVisual['principais'];
    secundarios: DashboardPdfVisual['secundarios'];
    alertas: string[];
    liberacoes: DashboardLiberacaoVisual[];
    totalAReceber: number;
  };
}

export function buildDashboardReport(args: DashboardReportArgs): ReportData {
  const { resumo, kpisPedidos, serie, top, geografia, periodo, canal, config, visual } = args;
  const blocos: BlocoResumo[] = [];
  if (top.length > 0) {
    blocos.push({
      titulo: 'Top produtos do período',
      itens: top.map((produto) => ({
        label: produto.titulo,
        valor: `${fmtBRL(produto.valor)} · ${fmtInt(produto.unidades)} un.`,
      })),
    });
  }
  if (geografia.porUf.length > 0) {
    blocos.push({
      titulo: 'Distribuição geográfica',
      itens: geografia.porUf.map((uf) => ({
        label: uf.uf,
        valor: `${fmtInt(uf.pedidos)} pedidos · ${String(uf.pctPedidos).replace('.', ',')}%`,
      })),
    });
  }

  return {
    titulo: 'Dashboard',
    periodo: rotuloPeriodo(periodo),
    filtros: [`Canal: ${canal === 'todos' ? 'Todos' : infoCanal(canal)?.nome ?? canal}`],
    kpis: config.incluirKpis
      ? [
          { label: 'Faturamento bruto', valor: fmtBRL(resumo.bruto) },
          { label: 'Líquido das vendas', valor: fmtBRL(resumo.liquido) },
          { label: 'Líquido no faturamento', valor: fmtBRL(kpisPedidos.liquido) },
          { label: 'Markup no período', valor: fmtMarkup(resumo.markup) },
          { label: 'Compradores', valor: fmtInt(kpisPedidos.compradoresUnicos) },
          { label: 'Pedidos', valor: fmtInt(kpisPedidos.pedidos) },
          { label: 'Ticket médio', valor: fmtBRL(kpisPedidos.ticket) },
          { label: 'A receber', valor: fmtBRL(resumo.aLiberar) },
        ]
      : undefined,
    blocos: config.incluirKpis && blocos.length > 0 ? blocos : undefined,
    dashboardPdf: config.formato === 'pdf' && visual
      ? {
          tipo: 'dashboard',
          periodo: rotuloPeriodo(periodo),
          canal: canal === 'todos' ? 'Todos' : infoCanal(canal)?.nome ?? canal,
          metrica: visual.metrica,
          serie: visual.pontos,
          principais: visual.principais,
          secundarios: visual.secundarios,
          alertas: visual.alertas,
          produtos: top.slice(0, 5).map((produto, index) => ({
            posicao: index + 1,
            titulo: produto.titulo,
            unidades: produto.unidades,
            faturamento: produto.valor,
          })),
          liberacoes: visual.liberacoes.slice(0, 6),
          totalAReceber: resumo.aLiberar,
          geografia: geografia.porUf.slice(0, 5).map((item) => ({
            uf: item.uf,
            pedidos: item.pedidos,
            participacao: item.pctPedidos,
          })),
          semLocalizacao: geografia.semGeo,
        }
      : undefined,
    colunas: COLS_DASHBOARD,
    linhas: serie.map((ponto) => ({
      celulas: {
        periodo: ponto.rotulo,
        faturamento: fmtBRL(ponto.bruto),
        liquido: fmtBRL(ponto.liquido),
        pedidos: fmtInt(ponto.pedidos),
      },
    })),
  };
}

// ---------------------------------------------------------------------------
// Publicados
// ---------------------------------------------------------------------------

const COLS_PUBLICADOS: Coluna[] = [
  { chave: 'titulo', titulo: 'Título' },
  { chave: 'codigo', titulo: 'Código' },
  { chave: 'fornecedor', titulo: 'Fornecedor' },
  { chave: 'tipo', titulo: 'Tipo' },
  { chave: 'precoPub', titulo: 'Preço publicado', alinhamento: DIR },
  { chave: 'estoque', titulo: 'Estoque atual', alinhamento: DIR },
  { chave: 'precoAtual', titulo: 'Preço atual', alinhamento: DIR },
  { chave: 'unidades', titulo: 'Unid. vendidas', alinhamento: DIR },
  { chave: 'valorVendido', titulo: 'Valor vendido', alinhamento: DIR },
  { chave: 'status', titulo: 'Status' },
  { chave: 'publicadoEm', titulo: 'Publicado em' },
];

const COLS_VIABILIDADE: Coluna[] = [
  { chave: 'precoPub', titulo: 'Preço publicação', alinhamento: DIR },
  { chave: 'custo', titulo: 'Custo', alinhamento: DIR },
  { chave: 'vendedores', titulo: 'Concorrentes', alinhamento: DIR },
  { chave: 'menorConc', titulo: 'Menor preço conc.', alinhamento: DIR },
  { chave: 'mercado', titulo: 'Faixa de mercado' },
];

const STATUS_LABEL_PUB: Record<string, string> = {
  ativo: 'Ativo', pausado: 'Pausado', encerrado: 'Encerrado',
  moderado: 'Moderado', inativo: 'Inativo', indisponivel: 'Indisponível',
};

interface PublicadosArgs {
  /** Itens exibidos (filtrados/ordenados) — viram as linhas da tabela. */
  itens: PublicadoItem[];
  /** TODOS os itens publicados — base de Saúde/Encalhados/Top, igual à tela. */
  todosItens: PublicadoItem[];
  totais: { faturamento: number; unidades: number; pedidos: number };
  /** Líquido recebido no período (banner "você recebe" na tela). */
  liquido: number;
  markupPct: number | null;
  lucro: number | null;
  filtro: FiltroPublicados;
  periodo: Periodo;
  config: ExportConfig;
  /** familiaId → resumo de viabilidade (só quando expandido; prefetch na página). */
  viabilidades?: Map<string, ResumoViabilidade>;
}

function filtrosPublicados(f: FiltroPublicados): string[] {
  const out: string[] = [];
  if (f.busca) out.push(`Busca: "${f.busca}"`);
  if (filtroAtivo(f.fornecedor)) out.push(`Fornecedor: ${textoFaceta(f.fornecedor)}`);
  if (filtroAtivo(f.status)) out.push(`Status: ${textoFaceta(f.status, (s) => STATUS_LABEL_PUB[s] ?? s)}`);
  if (filtroAtivo(f.tipo)) out.push(`Tipo: ${textoFaceta(f.tipo)}`);
  if (f.somenteEncalhados) out.push('Somente encalhados');
  return out;
}

export function buildPublicadosReport(args: PublicadosArgs): ReportData {
  const { itens, todosItens, totais, liquido, markupPct, lucro, filtro, periodo, config, viabilidades } = args;
  // KPIs idênticos ao DashboardPublicados: Markup/Lucro só existem quando há custo cadastrado.
  const ticket = totais.pedidos > 0 ? totais.faturamento / totais.pedidos : 0;
  const temCusto = markupPct != null;
  // Saúde/Encalhados/Top usam a base completa (todosItens), como na tela.
  const saude = calcularResumoPublicados(todosItens);
  const kpis: Kpi[] = [];
  // Banner "Líquido das vendas (você recebe)": só aparece com pedidos no período (igual à tela).
  if (totais.pedidos > 0) kpis.push({ label: 'Líquido das vendas (você recebe)', valor: fmtBRL(liquido) });
  kpis.push(
    { label: 'Faturamento', valor: fmtBRL(totais.faturamento) },
    { label: 'Unidades vendidas', valor: String(totais.unidades) },
    { label: 'Pedidos', valor: String(totais.pedidos) },
    { label: 'Ticket médio', valor: fmtBRL(ticket) },
  );
  if (temCusto) kpis.push({ label: 'Markup no período', valor: fmtMarkup(markupPct) });
  if (temCusto && lucro != null) kpis.push({ label: 'Lucro no período', valor: fmtBRL(lucro) });
  // Cards de saúde (espelham "Saúde dos anúncios" + "Encalhados" da tela).
  kpis.push(
    { label: 'Ativos', valor: `${saude.ativos}/${saude.total}` },
    { label: 'Com problema', valor: String(saude.comProblema) },
    { label: 'Variações publicadas', valor: String(saude.variacoesPublicadas) },
    { label: 'Encalhados (sem venda no período)', valor: String(saude.encalhados) },
  );
  // Bloco "Top produtos (faturamento)" — top 5, mesmo card da tela.
  const blocos: BlocoResumo[] = [];
  if (saude.topFat.length > 0) {
    blocos.push({
      titulo: 'Top produtos (faturamento)',
      itens: saude.topFat.map((i) => ({ label: i.titulo, valor: fmtBRL(i.valorVendido ?? 0) })),
    });
  }
  return {
    titulo: 'Publicados',
    periodo: rotuloPeriodo(periodo),
    filtros: filtrosPublicados(filtro),
    kpis: config.incluirKpis ? kpis : undefined,
    blocos: config.incluirKpis && blocos.length > 0 ? blocos : undefined,
    colunas: COLS_PUBLICADOS,
    linhas: itens.map((it) => {
      const via = config.expandido ? viabilidades?.get(it.familiaId) : undefined;
      return {
        celulas: {
          titulo: it.titulo,
          codigo: it.codigoPai,
          fornecedor: it.fornecedor ?? '—',
          tipo: rotuloTipo(it),
          precoPub: it.precoPublicacao > 0 ? fmtBRL(it.precoPublicacao) : '—',
          estoque: it.estoque ?? '—',
          precoAtual: it.precoAtual != null ? fmtBRL(it.precoAtual) : '—',
          unidades: it.unidadesVendidas ?? '—',
          valorVendido: it.valorVendido != null && it.valorVendido > 0 ? fmtBRL(it.valorVendido) : '—',
          status: STATUS_LABEL_PUB[it.status ?? 'indisponivel'] ?? '—',
          publicadoEm: fmtData(it.publicadoEm),
        },
        sublinhas: via
          ? {
              colunas: COLS_VIABILIDADE,
              linhas: [
                {
                  precoPub: fmtBRL(via.precoPublicacao),
                  custo: via.custo != null ? fmtBRL(via.custo) : '—',
                  vendedores: via.concorrenciaVendedores,
                  menorConc: via.concorrenciaPrecoMin != null ? fmtBRL(via.concorrenciaPrecoMin) : '—',
                  mercado:
                    via.concorrenciaPrecoMin != null && via.mercadoMax != null
                      ? `${fmtBRL(via.concorrenciaPrecoMin)} – ${fmtBRL(via.mercadoMax)}`
                      : '—',
                },
              ],
            }
          : undefined,
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Faturamento · Vendas
// ---------------------------------------------------------------------------

const COLS_VENDAS: Coluna[] = [
  { chave: 'data', titulo: 'Data' },
  { chave: 'comprador', titulo: 'Comprador' },
  // A tela mostra miniaturas dos produtos; no export, os códigos dos itens (texto equivalente).
  { chave: 'produtos', titulo: 'Produtos' },
  { chave: 'unidades', titulo: 'Un.', alinhamento: DIR },
  { chave: 'valor', titulo: 'Valor', alinhamento: DIR },
  { chave: 'liquido', titulo: 'Líquido', alinhamento: DIR },
  { chave: 'markup', titulo: 'Markup', alinhamento: DIR },
  { chave: 'pagamento', titulo: 'Pagamento' },
  { chave: 'envio', titulo: 'Envio' },
  { chave: 'origem', titulo: 'Origem' },
];

const COLS_ITENS_PEDIDO: Coluna[] = [
  { chave: 'item', titulo: 'Item' },
  { chave: 'cor', titulo: 'Cor' },
  { chave: 'codigo', titulo: 'Código' },
  { chave: 'ean', titulo: 'EAN' },
  { chave: 'qtd', titulo: 'Qtd', alinhamento: DIR },
  { chave: 'preco', titulo: 'Preço un.', alinhamento: DIR },
  { chave: 'custo', titulo: 'Custo', alinhamento: DIR },
  { chave: 'liquido', titulo: 'Líquido', alinhamento: DIR },
  { chave: 'markup', titulo: 'Markup', alinhamento: DIR },
];

const ORIGEM_LABEL: Record<string, string> = { publiai: 'PubliAI', fora: 'Fora' };

interface VendasArgs {
  pedidos: Pedido[];
  kpis: KpisPedidos;
  periodo: Periodo;
  /** Facetas da aba (ADR-0219 F5); inativas não entram no relatório. */
  filtros: { origem?: FiltroValores | null; envio?: FiltroValores | null };
  busca: string;
  config: ExportConfig;
}

export function buildVendasReport(args: VendasArgs): ReportData {
  const { pedidos, kpis, periodo, filtros: f, busca, config } = args;
  const filtros: string[] = [];
  if (filtroAtivo(f.origem)) filtros.push(`Origem: ${textoFaceta(f.origem, (v) => ORIGEM_LABEL[v] ?? v)}`);
  if (filtroAtivo(f.envio)) filtros.push(`Envio: ${textoFaceta(f.envio, rotuloChaveEnvio)}`);
  if (busca.trim()) filtros.push(`Busca: ${busca.trim()}`);
  return {
    titulo: 'Faturamento · Vendas',
    periodo: rotuloPeriodo(periodo),
    filtros,
    kpis: config.incluirKpis
      ? [
          { label: 'Faturamento', valor: fmtBRL(kpis.bruto) },
          { label: 'Pedidos', valor: fmtInt(kpis.pedidos) },
          { label: 'Unidades', valor: fmtInt(kpis.unidades) },
          { label: 'Ticket médio', valor: fmtBRL(kpis.ticket) },
          { label: 'Itens / pedido', valor: kpis.itensPorPedido.toFixed(1).replace('.', ',') },
          { label: 'Markup', valor: fmtMarkup(kpis.markup) },
          { label: 'Compradores', valor: fmtInt(kpis.compradoresUnicos) },
          { label: '% recompra', valor: `${kpis.pctRecompra.toFixed(1).replace('.', ',')}%` },
          // Status de envio do recorte exportado (o card da tela ignora o próprio filtro de envio, ADR-0219 F5).
          ...Object.entries(kpis.porStatusEnvio)
            .sort((a, b) => b[1] - a[1])
            .map(([status, n]) => ({ label: `Envio · ${status}`, valor: String(n) })),
        ]
      : undefined,
    colunas: COLS_VENDAS,
    linhas: pedidos.map((p) => ({
      celulas: {
        data: fmtDataCurta(p.data),
        comprador: nomeExibicaoComprador(p),
        produtos: p.itens.map((it) => it.codigo ?? it.titulo ?? '?').join(', '),
        unidades: fmtInt(p.unidades),
        valor: fmtBRL(p.bruto),
        liquido: fmtBRL(p.liquido),
        markup: fmtMarkup(p.markup),
        pagamento: labelStatusPedido(p.status).label,
        envio: labelStatusEnvio(p.shipping_status, p.shipping_substatus).label,
        origem: p.is_publiai ? 'PubliAI' : 'Fora',
      },
      sublinhas: config.expandido
        ? {
            colunas: COLS_ITENS_PEDIDO,
            linhas: p.itens.map((it) => ({
              item: it.titulo ?? '—',
              cor: it.cor ?? '—',
              codigo: it.codigo ?? '—',
              ean: it.ean ?? '—',
              qtd: it.quantity,
              preco: fmtBRL(it.unit_price),
              custo: it.custo != null ? fmtBRL(it.custo) : '—',
              liquido: fmtBRL(it.liquido),
              markup: fmtMarkup(it.markup),
            })),
          }
        : undefined,
    })),
  };
}

// ---------------------------------------------------------------------------
// Faturamento · Devoluções
// ---------------------------------------------------------------------------

const COLS_DEVOLUCOES: Coluna[] = [
  { chave: 'aberta', titulo: 'Aberta' },
  { chave: 'pedido', titulo: 'Pedido' },
  { chave: 'motivo', titulo: 'Motivo' },
  { chave: 'tipo', titulo: 'Tipo' },
  { chave: 'status', titulo: 'Status' },
  { chave: 'valor', titulo: 'Estornado', alinhamento: DIR },
  { chave: 'acoes', titulo: 'Ações pendentes' },
];

// Mesmos rótulos de ação exibidos na aba Devoluções.
const ACAO_DEVOLUCAO_LABEL: Record<string, string> = {
  send_money_back: 'Devolver dinheiro',
  review_return: 'Revisar devolução',
  open_dispute: 'Abrir disputa',
  allow_return: 'Autorizar devolução',
  ship_product: 'Enviar produto',
};

export function buildDevolucoesReport(lista: Devolucao[]): ReportData {
  return {
    titulo: 'Faturamento · Devoluções',
    colunas: COLS_DEVOLUCOES,
    linhas: lista.map((d) => ({
      celulas: {
        aberta: fmtDataCurta(d.aberto_em),
        pedido: d.order_id ?? '—',
        motivo: d.reason_texto ?? '—',
        tipo: labelTipoDevolucao(d.type),
        status: d.status === 'opened' ? 'Aberta' : 'Fechada',
        valor: d.valor_estornado != null ? fmtBRL(d.valor_estornado) : '—',
        acoes: d.acoes_pendentes?.length
          ? d.acoes_pendentes.map((a) => ACAO_DEVOLUCAO_LABEL[a.action] ?? a.action.replace(/_/g, ' ')).join(', ')
          : '—',
      },
    })),
  };
}

// ---------------------------------------------------------------------------
// Faturamento · Análise de devoluções (ADR-0232)
// ---------------------------------------------------------------------------

const COLS_ANALISE_DEVOLUCOES: Coluna[] = [
  { chave: 'data', titulo: 'Estorno' },
  { chave: 'pedido', titulo: 'Pedido' },
  { chave: 'sku', titulo: 'SKU' },
  { chave: 'produto', titulo: 'Produto' },
  { chave: 'grupo', titulo: 'Grupo' },
  { chave: 'motivo', titulo: 'Motivo' },
  { chave: 'valor', titulo: 'Estornado', alinhamento: DIR },
  { chave: 'retorno', titulo: 'Retorno do produto' },
  { chave: 'custo', titulo: 'Custo não recuperado', alinhamento: DIR },
  { chave: 'frete', titulo: 'Frete perdido', alinhamento: DIR },
  { chave: 'dias', titulo: 'Dias até voltar', alinhamento: DIR },
  { chave: 'reputacao', titulo: 'Afeta a reputação' },
];

export function buildAnaliseDevolucoesReport({ linhas, resumo, taxa, periodo, filtros: f, busca, config }: {
  linhas: LinhaAnalise[]; resumo: ResumoAnalise; taxa: number | null; periodo: Periodo;
  filtros: EstadoDev['filtros']; busca: string; config: ExportConfig;
}): ReportData {
  const filtros: string[] = [];
  if (filtroAtivo(f.grupo)) filtros.push(`Grupo: ${textoFaceta(f.grupo, (v) => ROTULO_GRUPO[v as LinhaAnalise['grupo']])}`);
  if (filtroAtivo(f.motivo)) filtros.push(`Motivo: ${textoFaceta(f.motivo)}`);
  if (filtroAtivo(f.retorno)) filtros.push(`Retorno: ${textoFaceta(f.retorno, (v) => ROTULO_SITUACAO[v as LinhaAnalise['situacao']])}`);
  if (filtroAtivo(f.reputacao)) filtros.push(`Reputação: ${textoFaceta(f.reputacao, (v) => ({ afeta: 'Afeta', nao_afeta: 'Não afeta' })[v] ?? 'Não informado')}`);
  if (busca.trim()) filtros.push(`Busca: ${busca.trim()}`);
  return {
    titulo: 'Faturamento · Devoluções',
    periodo: rotuloPeriodo(periodo),
    filtros,
    kpis: config.incluirKpis ? [
      { label: 'Valor estornado', valor: fmtBRL(resumo.valor) },
      { label: 'Pedidos estornados', valor: fmtInt(resumo.pedidos) },
      { label: 'Taxa de devolução (período inteiro)', valor: taxa == null ? '—' : `${(taxa * 100).toFixed(1).replace('.', ',')}%` },
      { label: 'Custo não recuperado', valor: resumo.custo == null ? 'Não informado' : fmtBRL(resumo.custo) },
      { label: 'Frete perdido', valor: resumo.frete == null ? 'Não informado' : fmtBRL(resumo.frete) },
      { label: resumo.incompletos > 0 ? 'Perda conhecida' : 'Perda', valor: resumo.perda == null ? 'Não informada' : fmtBRL(resumo.perda) },
      { label: 'Pedidos com dado de perda faltando', valor: fmtInt(resumo.incompletos) },
    ] : undefined,
    colunas: COLS_ANALISE_DEVOLUCOES,
    linhas: linhas.map((l) => ({
      celulas: {
        data: fmtDataCurta(l.data), pedido: String(l.packId ?? l.orderId ?? 'Não informado'), sku: l.codigo ?? '—',
        produto: [l.titulo, l.cor].filter(Boolean).join(' · ') || '—', grupo: ROTULO_GRUPO[l.grupo], motivo: l.motivo,
        valor: l.valor == null ? 'Não informado' : fmtBRL(l.valor), retorno: ROTULO_SITUACAO[l.situacao],
        custo: l.custoNaoRecuperado == null ? 'Não informado' : fmtBRL(l.custoNaoRecuperado),
        frete: l.fretePerdido == null ? 'Não informado' : fmtBRL(l.fretePerdido),
        dias: l.diasRetorno == null ? '—' : fmtInt(l.diasRetorno),
        reputacao: l.afetaReputacao == null ? 'Não informado' : l.afetaReputacao ? 'Sim' : 'Não',
      },
    })),
  };
}

// ---------------------------------------------------------------------------
// Faturamento · Perguntas
// ---------------------------------------------------------------------------

const COLS_PERGUNTAS: Coluna[] = [
  { chave: 'item', titulo: 'Item' },
  { chave: 'criada', titulo: 'Criada em' },
  { chave: 'pergunta', titulo: 'Pergunta' },
  { chave: 'status', titulo: 'Status' },
  { chave: 'resposta', titulo: 'Resposta' },
];

export function buildPerguntasReport(lista: Pergunta[]): ReportData {
  return {
    titulo: 'Faturamento · Perguntas',
    colunas: COLS_PERGUNTAS,
    linhas: lista.map((p) => ({
      celulas: {
        item: p.item_titulo ?? p.item_id ?? '—',
        criada: fmtDataCurta(p.criada_em),
        pergunta: p.texto,
        status: p.status !== 'UNANSWERED' ? 'Respondida' : p.dispensada_em ? 'Dispensada' : 'Pendente',
        resposta: p.resposta ?? '—',
      },
    })),
  };
}

// ---------------------------------------------------------------------------
// Faturamento · Geografia (cidades aninhadas sob cada UF)
// ---------------------------------------------------------------------------

const COLS_GEO_UF: Coluna[] = [
  { chave: 'uf', titulo: 'UF' },
  { chave: 'pedidos', titulo: 'Pedidos', alinhamento: DIR },
  { chave: 'pct', titulo: '%', alinhamento: DIR },
  { chave: 'valor', titulo: 'Valor', alinhamento: DIR },
  { chave: 'ticket', titulo: 'Ticket', alinhamento: DIR },
  { chave: 'frete', titulo: 'Frete méd.', alinhamento: DIR },
  { chave: 'markup', titulo: 'Markup', alinhamento: DIR },
];

const COLS_GEO_CIDADE: Coluna[] = [
  { chave: 'cidade', titulo: 'Cidade' },
  { chave: 'pedidos', titulo: 'Pedidos', alinhamento: DIR },
  { chave: 'valor', titulo: 'Valor', alinhamento: DIR },
];

interface GeografiaArgs {
  geo: GeografiaVendas;
  periodo: Periodo;
  config: ExportConfig;
}

export function buildGeografiaReport(args: GeografiaArgs): ReportData {
  const { geo, periodo, config } = args;
  const topUf = geo.porUf[0];
  const kpis: Kpi[] = [
    { label: 'Estados atingidos', valor: fmtInt(geo.estadosAtingidos) },
    { label: 'Top estado', valor: topUf ? `${topUf.uf} · ${topUf.pctPedidos}% dos pedidos` : '—' },
    { label: 'Cidades', valor: fmtInt(geo.porCidade.length) },
  ];
  if (geo.concentracao) {
    const { estados, pctValor } = geo.concentracao;
    kpis.push({
      label: 'Concentração',
      valor: `${estados} ${estados === 1 ? 'estado' : 'estados'} · ${fmtPct(pctValor)} do valor`,
    });
  }
  if (geo.semGeo > 0) kpis.push({ label: 'Sem localização', valor: fmtInt(geo.semGeo) });
  return {
    titulo: 'Faturamento · Geografia',
    periodo: rotuloPeriodo(periodo),
    kpis: config.incluirKpis ? kpis : undefined,
    colunas: COLS_GEO_UF,
    linhas: geo.porUf.map((u) => ({
      celulas: {
        uf: u.uf,
        pedidos: fmtInt(u.pedidos),
        pct: `${u.pctPedidos}%`,
        valor: fmtBRL(u.valor),
        ticket: fmtBRL(u.ticketMedio),
        frete: fmtBRL(u.freteMedio),
        markup: fmtMarkup(u.markup),
      },
      sublinhas: {
        colunas: COLS_GEO_CIDADE,
        linhas: geo.porCidade
          .filter((c) => c.uf === u.uf)
          .map((c) => ({ cidade: c.cidade, pedidos: fmtInt(c.pedidos), valor: fmtBRL(c.valor) })),
      },
    })),
  };
}

// ---------------------------------------------------------------------------
// Financeiro (principal) — KPIs + série do gráfico
// ---------------------------------------------------------------------------

const COLS_FIN_SERIE: Coluna[] = [
  { chave: 'periodo', titulo: 'Período' },
  { chave: 'bruto', titulo: 'Bruto', alinhamento: DIR },
  { chave: 'liquido', titulo: 'Líquido', alinhamento: DIR },
];

interface FinanceiroArgs {
  r: ResumoVendas;
  /** Fila de recebimento, sem corte por período (ADR-0230). */
  saldo: SaldoPendente;
  serie: PontoSerie[];
  periodo: Periodo;
  config: ExportConfig;
}

export function buildFinanceiroReport(args: FinanceiroArgs): ReportData {
  const { r, saldo, serie, periodo, config } = args;
  return {
    titulo: 'Financeiro',
    periodo: rotuloPeriodo(periodo),
    kpis: config.incluirKpis
      ? [
          // Espelha a tela: o menu Financeiro controla liberação e saque; lucratividade vive no
          // Faturamento e no Dashboard (code-review-v11).
          { label: 'Líquido das vendas', valor: fmtBRL(r.liquido) },
          { label: 'Faturamento bruto', valor: fmtBRL(r.bruto) },
          { label: 'Taxas e frete (ML)', valor: fmtBRL(r.descontos) },
          { label: 'Estornos', valor: fmtBRL(r.estornos) },
          { label: 'Liberado a sacar (todas as datas)', valor: fmtBRL(saldo.aSacar) },
          { label: 'A liberar (todas as datas)', valor: fmtBRL(saldo.aLiberar) },
          { label: 'Já sacado no período', valor: fmtBRL(Math.max(0, r.liberado - r.aSacar)) },
        ]
      : undefined,
    colunas: COLS_FIN_SERIE,
    linhas: serie.map((pt) => ({
      celulas: { periodo: pt.rotulo, bruto: fmtBRL(pt.bruto), liquido: fmtBRL(pt.liquido) },
    })),
  };
}

// ---------------------------------------------------------------------------
// Financeiro · Detalhe
// ---------------------------------------------------------------------------

const COLS_FIN_DETALHE: Coluna[] = [
  { chave: 'data', titulo: 'Data' },
  { chave: 'comprador', titulo: 'Comprador' },
  // A tela mostra miniaturas dos produtos; no export, os títulos dos itens (texto).
  { chave: 'produtos', titulo: 'Produtos' },
  { chave: 'unidades', titulo: 'Un.', alinhamento: DIR },
  { chave: 'liberacao', titulo: 'Liberação' },
  { chave: 'bruto', titulo: 'Bruto', alinhamento: DIR },
  { chave: 'retido', titulo: 'Retido (ML)', alinhamento: DIR },
  { chave: 'liquido', titulo: 'Líquido', alinhamento: DIR },
  { chave: 'markup', titulo: 'Markup', alinhamento: DIR },
];

interface FinanceiroDetalheArgs {
  pedidos: Pedido[];
  totais: { bruto: number; retido: number; liquido: number; markup: number | null };
  /** Rótulos dos filtros da tela (ADR-0219 F3), ex.: "Liberação: Liberado, Sacado", "Busca: ana". */
  filtros: string[];
  /** null = fila pendente, sem período (ADR-0230). */
  periodo: Periodo | null;
  config: ExportConfig;
  /** Devoluções reais (type=returns): classifica devolvido × cancelado como a tabela (ADR-0106). */
  orderIdsDevolucao?: Set<number>;
  /** O instante do recorte da tela: a coluna Liberação bate com o filtro impresso. */
  agora?: number;
}

export function buildFinanceiroDetalheReport(args: FinanceiroDetalheArgs): ReportData {
  const { pedidos, totais, filtros, periodo, config, orderIdsDevolucao, agora = Date.now() } = args;
  return {
    titulo: 'Financeiro · Detalhe',
    periodo: periodo ? rotuloPeriodo(periodo) : ROTULO_PENDENTES,
    filtros,
    kpis: config.incluirKpis
      ? [
          { label: 'Bruto', valor: fmtBRL(totais.bruto) },
          { label: 'Retido (ML)', valor: fmtBRL(totais.retido) },
          { label: 'Líquido', valor: fmtBRL(totais.liquido) },
          { label: 'Markup', valor: fmtMarkup(totais.markup) },
        ]
      : undefined,
    colunas: COLS_FIN_DETALHE,
    linhas: pedidos.map((p) => ({
      celulas: {
        data: fmtData(p.data),
        comprador: (() => {
          const motivo = rotuloNaoFaturavel(p, orderIdsDevolucao);
          return motivo ? `${nomeExibicaoComprador(p)} (${motivo})` : nomeExibicaoComprador(p);
        })(),
        produtos: p.itens.map((it) => it.codigo ?? it.titulo ?? '?').join(', '),
        unidades: fmtInt(p.unidades),
        liberacao: (() => {
          const status = statusLiberacao({
            money_release_date: p.money_release_date,
            sacado_em: p.sacado_em,
            temMembrosSemDataLiberacao: p.temMembrosSemDataLiberacao,
            faturavel: p.faturavel,
          }, agora);
          if (status === 'sem_data') return '—';
          // 'sem_direito' (devolvido): a data do ML continua gravada mas não vale mais — imprimi-la
          // ao lado do rótulo sugeriria um recebimento que não existe.
          if (status === 'sem_direito') return labelStatusLiberacao(status);
          return p.money_release_date
            ? `${fmtData(p.money_release_date)} · ${labelStatusLiberacao(status)}`
            : labelStatusLiberacao(status);
        })(),
        bruto: fmtBRL(p.bruto),
        // Devolvido/cancelado não teve retenção nem líquido — imprimir "R$ 0,00" faria a linha
        // parecer uma venda que rendeu zero, em vez de dinheiro que voltou ao comprador.
        retido: rotuloNaoFaturavel(p, orderIdsDevolucao) ? '—' : fmtBRL(retidoDoPedido(p)),
        // Bate com o Mercado Pago: não desconta imposto (ver DetalheFinanceiro.tsx).
        liquido: rotuloNaoFaturavel(p, orderIdsDevolucao) ? '—' : fmtBRL(p.liquido + p.imposto),
        markup: fmtMarkup(p.markup),
      },
      sublinhas: config.expandido
        ? {
            colunas: COLS_ITENS_PEDIDO,
            linhas: p.itens.map((it) => ({
              item: it.titulo ?? '—',
              cor: it.cor ?? '—',
              codigo: it.codigo ?? '—',
              ean: it.ean ?? '—',
              qtd: it.quantity,
              preco: fmtBRL(it.unit_price),
              custo: it.custo != null ? fmtBRL(it.custo) : '—',
              liquido: fmtBRL(it.liquido + it.imposto),
              markup: fmtMarkup(it.markup),
            })),
          }
        : undefined,
    })),
  };
}
