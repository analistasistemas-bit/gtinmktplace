// Textos das mensagens gerenciais do Telegram (ADR-0190). Só formatação — sem acesso a banco.
// Texto puro (sem parse_mode); dinheiro `R$ 1.234,56`; nunca traz nome de comprador.
import type { ItemEstoque } from './estoque-acabando.ts';
import type { Kpis } from './kpis.ts';
import type { LucroPeriodo, ResultadoCarrinho } from './resultado.ts';
import { urlVendaML } from '../telegram.ts';

export const brl = (n: number): string => {
  const [int, dec] = Math.abs(n).toFixed(2).split('.');
  return `${n < 0 && Number(`${int}.${dec}`) > 0 ? '−' : ''}R$ ${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`;
};

/** Título curto para o Telegram: corta no último espaço antes de `max` (ou seco) e põe `…`. */
export function encurtar(titulo: string, max = 40): string {
  const t = titulo.trim();
  if (t.length <= max) return t;
  const corte = t.lastIndexOf(' ', max);
  return `${t.slice(0, corte > 0 ? corte : max)}…`;
}

const pct1 = (frac: number): string => {
  const t = Math.abs(frac * 100).toFixed(1).replace('.', ',');
  return `${frac < 0 && Number(t.replace(',', '.')) > 0 ? '−' : ''}${t}`;
};

export function linhaCrescimento(mes: number, anterior: number, rotuloAnterior: string): string {
  if (!(anterior > 0)) return 'sem base de comparação';
  const v = Number((((mes - anterior) / anterior) * 100).toFixed(1));
  return `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1).replace('.', ',')}% vs ${rotuloAnterior}`;
}

/** `ontem` (opcional) = ontem até a mesma hora de agora, p/ comparar o dia contra dia. */
export interface KpisPeriodo {
  hoje: Kpis; mes: Kpis; anterior: Kpis; rotuloMes: string; rotuloAnterior: string;
  ontem?: { kpis: Kpis; rotulo: string };
}
/** Só o que o `/hoje` e o `/mes` leem (Emenda 7 da ADR-0210: cada consulta lê só as suas janelas). */
export type KpisHoje = Pick<KpisPeriodo, 'hoje' | 'ontem'>;
export type KpisMes = Pick<KpisPeriodo, 'mes' | 'anterior' | 'rotuloMes' | 'rotuloAnterior'>;

type Linha = string | null | false | undefined;
/** Layout para celular: uma informação por linha, blocos separados por linha em branco; bloco vazio some. */
const blocos = (...bs: Linha[][]): string =>
  bs.map((b) => b.filter((l): l is string => !!l)).filter((b) => b.length).map((b) => b.join('\n')).join('\n\n');

const linhasKpis = (x: Kpis): string[] =>
  [`💰 Faturamento: ${brl(x.faturamento)}`, `🧾 Pedidos: ${x.pedidos}`, `🎟️ Ticket médio: ${brl(x.ticket)}`];

const linhaVariacao = (k: KpisMes): string => {
  const t = linhaCrescimento(k.mes.faturamento, k.anterior.faturamento, k.rotuloAnterior);
  return k.anterior.faturamento > 0 ? `${k.mes.faturamento < k.anterior.faturamento ? '📉' : '📈'} ${t}` : t;
};

/** Período resumido (contexto): faturamento e pedidos numa linha curta, ticket na seguinte. */
const linhaDiaContraDia = (k: KpisHoje): string | undefined => {
  if (!k.ontem) return undefined;
  const t = linhaCrescimento(k.hoje.faturamento, k.ontem.kpis.faturamento, k.ontem.rotulo);
  return k.ontem.kpis.faturamento > 0 ? `${k.hoje.faturamento < k.ontem.kpis.faturamento ? '📉' : '📈'} ${t}` : t;
};

const blocoPeriodo = (titulo: string, x: Kpis, variacao?: string): string[] =>
  [titulo, `${brl(x.faturamento)} · ${x.pedidos} pedidos`, `Ticket médio: ${brl(x.ticket)}`, ...(variacao ? [variacao] : [])];

export function montarMensagemCarrinho(
  c: ResultadoCarrinho, k: KpisPeriodo, chaveNumerica: number,
  estado: { parcial: { recebidos: number; total: number } | null; composicaoIncerta: boolean },
): string {
  const sufixo = estado.parcial ? ` (parcial: ${estado.parcial.recebidos} de ${estado.parcial.total} itens)`
    : estado.composicaoIncerta ? ' (composição do carrinho não confirmada)' : '';
  let lucro: string[];
  // Carrinho incompleto: o líquido gravado já descontou o frete do envio inteiro → lucro pessimista.
  if (estado.parcial || estado.composicaoIncerta) {
    lucro = ['💵 Lucro: — (carrinho incompleto)'];
  } else if (c.lucro != null) {
    lucro = [
      `💵 Lucro: ${brl(c.lucro)}`,
      ...(c.margemSobreVenda != null ? [`📊 Margem s/ venda: ${pct1(c.margemSobreVenda)}%`] : []),
      ...(c.markup != null ? [`📈 Markup: ${pct1(c.markup)}%`] : []),
    ];
  } else {
    lucro = [`💵 Lucro: — (${c.motivo === 'sem_custo' ? `sem custo em ${c.semCusto.length} ${c.semCusto.length === 1 ? 'item' : 'itens'}`
      : c.motivo === 'frete_nao_lido' ? 'frete não lido no ML' : 'alíquotas de imposto não confirmadas'})`];
  }
  return blocos(
    [`💼 Venda ${brl(c.venda)} — ${c.itens} ${c.itens === 1 ? 'item' : 'itens'}${sufixo}`, ...lucro],
    [
      ...c.semCusto.map((t) => `⚠️ ${encurtar(t)}: sem custo cadastrado`),
      // Prejuízo por item usa o mesmo líquido pessimista: some quando o carrinho está incompleto.
      ...(estado.parcial || estado.composicaoIncerta ? [] : c.prejuizos).map((p) => `⚠️ ${encurtar(p.titulo)}: prejuízo de ${brl(Math.abs(p.valor))}`),
    ],
    blocoPeriodo('📅 Hoje', k.hoje, linhaDiaContraDia(k)),
    blocoPeriodo(`📆 ${k.rotuloMes}`, k.mes, linhaVariacao(k)),
    [`🔗 Pedido ${chaveNumerica}`, urlVendaML(chaveNumerica)],
  );
}

const linhasLucro = (l: LucroPeriodo): string[] =>
  l.motivo === 'aliquota_nao_confirmada' ? ['💵 Lucro: — (alíquotas de imposto não confirmadas)']
    : l.lucro != null ? [`💵 Lucro: ${brl(l.lucro)}`, ...(l.markup != null ? [`📈 Markup: ${pct1(l.markup)}%`] : [])] : [];

const linhasCobertura = (l: LucroPeriodo): string[] => {
  const partes = [
    l.vendaSemCusto > 0 ? `${brl(l.vendaSemCusto)} sem custo` : '',
    l.vendaCustoEstimado > 0 ? `${brl(l.vendaCustoEstimado)} com custo estimado` : '',
    l.vendaSemImposto > 0 ? `${brl(l.vendaSemImposto)} sem alíquota de imposto` : '',
    l.pedidosFreteNaoLido > 0 ? `${l.pedidosFreteNaoLido} ${l.pedidosFreteNaoLido === 1 ? 'pedido' : 'pedidos'} sem frete lido` : '',
  ].filter(Boolean);
  if (l.pctVendaComLucro <= 0 && !partes.length) return [];
  return [`Lucro calculado em ${Math.round(l.pctVendaComLucro * 100)}% das vendas`, ...partes.map((p) => `• ${p}`)];
};

const secao = (titulo: string, itens: string[]): string[] => (itens.length ? [titulo, ...itens] : []);

export interface DadosResumo {
  /** `YYYY-MM-DD` (diaBrt); impresso como `dd/mm`. */
  dia: string; ontem: Kpis; lucroOntem: LucroPeriodo; mes: Kpis; anterior: Kpis;
  rotuloMes: string; rotuloAnterior: string;
  top: { titulo: string; lucro: number }[];
  atencao: {
    abaixoMinimo: number; prejuizo: number; semCusto: number;
    prejuizos: { nome: string; valor: number; vendas: number }[];
    abaixos: { nome: string; valor: number; vendas: number }[];
  };
  /** null = seção indisponível (falha de leitura/catálogo). */
  estoque: ItemEstoque[] | null;
  devolucoes: { estornado: number; prazoProximo: number };
  promocoes: { prejuizo: number; prazo: number } | null;
  freteSubiu: string[];
}

const itens = (xs: (string | null)[]): string[] => xs.filter((x): x is string => !!x).map((x) => `• ${x}`);

const MAX_LINHAS = 3;
/** Até 3 linhas + `• e mais N{sufixo}`. */
const limitar = (linhas: string[], sufixo = ''): string[] =>
  linhas.length > MAX_LINHAS ? [...linhas.slice(0, MAX_LINHAS), `• e mais ${linhas.length - MAX_LINHAS}${sufixo}`] : linhas;

/** 1 casa decimal em pt-BR, sem `,0`. */
const porDiaTxt = (n: number): string => `${Number(n.toFixed(1))}`.replace('.', ',');

const linhaEstoque = (e: ItemEstoque): string =>
  e.zerado ? `• ${encurtar(e.nome)} — zerado (vendia ${porDiaTxt(e.porDia)}/dia)`
    : `• ${encurtar(e.nome)} — ${e.estoque} un. · ${porDiaTxt(e.porDia)}/dia${e.cobertura == null ? '' : ` · ${e.cobertura} ${e.cobertura === 1 ? 'dia' : 'dias'}`}`;

export function montarResumoDiario(d: DadosResumo): string {
  const { atencao: a, devolucoes: dv, promocoes: p } = d;
  // Seção nova que falhar sai sem a seção (estoque) ou com a linha contada antiga (prejuízo); o resumo nunca deixa de sair.
  const isolar = <T>(secao: string, fallback: T, f: () => T): T => {
    try { return f(); } catch (e) { console.error('resumo_secao_falhou', secao, e); return fallback; }
  };
  const prejuizos = isolar('prejuizos', [] as string[], () => limitar(a.prejuizos.map((x) =>
    `• Prejuízo: ${encurtar(x.nome)} — ${brl(x.valor)} (${x.vendas} ${x.vendas === 1 ? 'venda' : 'vendas'})`), ' com prejuízo'));
  const abaixos = isolar('abaixos', [] as string[], () => limitar(a.abaixos.map((x) =>
    `• Abaixo do mínimo: ${encurtar(x.nome)} (${x.vendas} ${x.vendas === 1 ? 'venda' : 'vendas'})`), ' abaixo do mínimo'));
  const blocoEstoque = isolar('estoque', [] as string[], () => secao('📦 Estoque acabando', limitar((d.estoque ?? []).map(linhaEstoque))));
  const k: KpisPeriodo = { hoje: d.ontem, mes: d.mes, anterior: d.anterior, rotuloMes: d.rotuloMes, rotuloAnterior: d.rotuloAnterior };
  return blocos(
    [`📊 Ontem · ${d.dia.replace(/^\d{4}-(\d{2})-(\d{2})$/, '$2/$1')}`],
    [...linhasKpis(d.ontem), ...linhasLucro(d.lucroOntem)],
    blocoPeriodo(`📆 ${d.rotuloMes}`, d.mes, linhaVariacao(k)),
    blocoEstoque,
    secao('🏆 Top lucro', d.top.map((t, i) => `${i + 1}. ${encurtar(t.titulo)} — ${brl(t.lucro)}`)),
    secao('⚠️ Atenção', [
      // Sem lista nomeada (não deveria ocorrer) cai na contagem.
      ...(prejuizos.length ? prejuizos : itens([a.prejuizo > 0 ? `${a.prejuizo} com prejuízo` : null])),
      ...(abaixos.length ? abaixos : itens([a.abaixoMinimo > 0 ? `${a.abaixoMinimo} abaixo do mínimo` : null])),
      ...itens([a.semCusto > 0 ? `${a.semCusto} sem custo` : null]),
    ]),
    secao('↩️ Devoluções', itens([
      dv.estornado > 0 ? `${brl(dv.estornado)} estornados` : null,
      dv.prazoProximo > 0 ? `${dv.prazoProximo} ${dv.prazoProximo === 1 ? 'reclamação' : 'reclamações'} com prazo em até 48 h` : null,
    ])),
    secao('🏷️ Promoções', p ? itens([
      p.prejuizo > 0 ? `${p.prejuizo} com prejuízo` : null,
      p.prazo > 0 ? `${p.prazo} ${p.prazo === 1 ? 'oportunidade' : 'oportunidades'} com adesão vencendo` : null,
    ]) : []),
    secao('🚚 Frete subiu', itens(d.freteSubiu.map((t) => encurtar(t)))),
  );
}

export function montarHoje(k: KpisHoje, l: LucroPeriodo): string {
  return blocos(['📅 Hoje'], [...linhasKpis(k.hoje), linhaDiaContraDia(k), ...linhasLucro(l)], linhasCobertura(l));
}

export function montarMes(k: KpisMes, l: LucroPeriodo): string {
  return blocos([`📆 ${k.rotuloMes}`], [...linhasKpis(k.mes), linhaVariacao(k), ...linhasLucro(l)], linhasCobertura(l));
}

export function montarTop(top: { titulo: string; lucro: number }[], rotuloMes: string, cobertura: LucroPeriodo): string {
  if (cobertura.motivo === 'aliquota_nao_confirmada') return blocos([`🏆 Top lucro — ${rotuloMes}`], linhasLucro(cobertura));
  if (!top.length) return `Sem lucro calculado em ${rotuloMes} até agora.`;
  return blocos(
    [`🏆 Top lucro — ${rotuloMes}`],
    top.map((t, i) => `${i + 1}. ${encurtar(t.titulo)} — ${brl(t.lucro)}`),
    linhasCobertura(cobertura),
  );
}

export const TEXTO_AJUDA = [
  '🤖 Comandos do PubliAI',
  '',
  '/hoje — vendas e lucro de hoje',
  '/ontem — vendas e lucro de ontem',
  '/mes — vendas e lucro do mês',
  '/top — produtos de maior lucro do mês',
  '/ajuda — esta lista',
].join('\n');
export const TEXTO_SEM_ACESSO = 'Este chat não tem acesso. Peça a um administrador para vincular o seu Telegram no PubliAI.';
export const TEXTO_SO_PRIVADO = 'Os comandos só funcionam em conversa privada com o bot.';
export const TEXTO_ERRO = 'Não consegui buscar os números agora. Tente de novo em instantes.';
export const TEXTO_VOLUME = 'O volume do mês passou do limite do bot. Veja os números no PubliAI.';
