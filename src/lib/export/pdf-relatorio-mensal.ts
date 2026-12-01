// ADR-0193: Relatório mensal do cliente (PDF A4 retrato, 3 páginas). Renderer puro: recebe o
// contrato `MonthlyReport` + snapshot do demonstrativo fechado + dados de recebimento e devolve o
// jsPDF. Nada é recalculado aqui além de razões de exibição; desconhecido vira "—" com motivo,
// nunca zero. Fonte base é a Helvetica embutida (WinAnsi): sem "−" U+2212 nem glifos de seta, os
// triângulos de variação são desenhados.
import { jsPDF } from 'jspdf';
import logoDaludiUrl from '@/assets/relatorio/logo-daludi.png';
import logoPubliaiUrl from '@/assets/relatorio/logo-publiai-icone.png';
import { fmtBRL, fmtInt } from '@/lib/formato';
import { vencimentoDaCompetencia } from '@/lib/platform-admin';
import { barraCascata, linhasCascata, lucroDoMes, nomeDoMes, type LinhaCascata } from '@/lib/relatorio-mensal-ui';
import type {
  AdsKpis,
  BillingLine,
  BillingStatement,
  MonthlyReport,
  PaymentProfile,
  PeriodKpis,
  SeriesPoint,
} from '@/lib/platform-admin';

type Rgb = [number, number, number];

// Tokens do DS (src/index.css, tema claro; oklch convertido para sRGB). Paleta única do relatório.
const INK: Rgb = [22, 24, 34]; // foreground #161822
const MUTED: Rgb = [102, 104, 117]; // muted-foreground #666875
const HAIR: Rgb = [227, 228, 235]; // border #E3E4EB
const PANEL: Rgb = [242, 243, 248]; // muted bg #F2F3F8
const INDIGO: Rgb = [90, 92, 226]; // primary / chart-1 #5A5CE2
const VIOLET: Rgb = [144, 81, 225]; // chart-2 #9051E1
const AMBER: Rgb = [159, 89, 0]; // warning #9F5900
const GOOD: Rgb = [0, 124, 50]; // success #007C32
const BAD: Rgb = [210, 3, 34]; // destructive #D20322
const WHITE: Rgb = [255, 255, 255];
const BAND: Rgb = [17, 19, 28]; // faixa do cabeçalho #11131C
const BAND_AI: Rgb = [167, 139, 250]; // "AI" sobre fundo escuro #A78BFA
const BAND_SUB: Rgb = [150, 150, 185]; // cinza-lilás sobre fundo escuro
const GOOD_BG: Rgb = [235, 246, 239];
const BAD_BG: Rgb = [253, 238, 240];
const BRAND_BG: Rgb = [243, 242, 253];
const WARN_BG: Rgb = [253, 247, 232];

const W = 210;
const M = 14;
const CW = W - 2 * M;
const TOTAL_PAGES = 3;
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export type RelatorioMensalArgs = {
  report: MonthlyReport;
  statementSnapshot: BillingStatement;
  paymentProfile: PaymentProfile | null;
  /** PNG data URL do QR do Pix (valor exato). Ausente = sem QR. */
  qrDataUrl?: string | null;
  /** Payload "copia e cola" do mesmo Pix. */
  pixPayload?: string | null;
  /** Logos como PNG data URL. Ausente/null = cabeçalho cai para texto. */
  logos?: Logos;
};

/** `cliente`: logo da loja (PNG data URL), opcional; ausente/inválido = layout sem logo. */
export type Logos = { daludi: string | null; publiai: string | null; cliente?: string | null };

// Logo é enfeite: resposta não-PNG (ex.: 404 em HTML), erro ou demora > 4 s viram "sem logo" (achado Codex).
async function dataUrlDe(url: string): Promise<string | null> {
  const controle = new AbortController();
  const prazo = setTimeout(() => controle.abort(), 4000);
  try {
    const resposta = await fetch(url, { signal: controle.signal });
    if (!resposta.ok) return null;
    const blob = await resposta.blob();
    if (blob.type && blob.type !== 'image/png') return null;
    return await new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(r.result as string);
      r.onerror = () => no(r.error);
      r.readAsDataURL(blob);
    });
  } catch {
    return null; // sem logo o PDF sai igual, com o nome em texto
  } finally {
    clearTimeout(prazo);
  }
}

/** addImage que nunca derruba o PDF: imagem inválida (assinatura PNG errada) → false, e o chamador usa texto. */
function imagem(doc: jsPDF, dataUrl: string, x: number, y: number, w: number, h: number): boolean {
  try {
    doc.addImage(dataUrl, 'PNG', x, y, w, h);
    return true;
  } catch {
    return false;
  }
}

/** Logo da loja numa caixa máx. w×h preservando proporção. Devolve a largura desenhada; 0 = sem logo
 *  (ausente ou imagem inválida: o chamador mantém o layout sem logo). `direita`: x é a borda direita. */
function logoCliente(doc: jsPDF, dataUrl: string | null | undefined, x: number, y: number, maxW: number, maxH: number, alinhar: 'esquerda' | 'direita' | 'centro' = 'esquerda'): number {
  if (!dataUrl) return 0;
  let w: number;
  let h: number;
  try {
    const p = doc.getImageProperties(dataUrl);
    if (!p.width || !p.height) return 0;
    const esc = Math.min(maxW / p.width, maxH / p.height);
    w = p.width * esc;
    h = p.height * esc;
  } catch {
    return 0;
  }
  const lx = alinhar === 'direita' ? x - w : alinhar === 'centro' ? x - w / 2 : x;
  // Centro: também centraliza na altura da caixa (logo largo fica mais baixo que a caixa).
  const ly = alinhar === 'centro' ? y + (maxH - h) / 2 : y;
  return imagem(doc, dataUrl, lx, ly, w, h) ? w : 0;
}

export async function carregarLogosRelatorio(): Promise<Logos> {
  const [daludi, publiai] = await Promise.all([dataUrlDe(logoDaludiUrl), dataUrlDe(logoPubliaiUrl)]);
  return { daludi, publiai };
}

// ---------------------------------------------------------------------------------------------
// Formatação
// ---------------------------------------------------------------------------------------------
const brl = (cents: number) => fmtBRL(cents / 100).replace(/\u00a0/g, ' ');
const brlOuTraco = (cents: number | null | undefined) => (cents == null ? '—' : brl(cents));
const pct = (fracao: number | null | undefined, casas = 1) =>
  fracao == null ? '—' : `${(fracao * 100).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;

export function mesPorExtenso(month: string): string {
  const [ano, mes] = month.split('-').map(Number);
  return `${MESES[mes - 1]} de ${ano}`;
}

function dataBr(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

function dataHora(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso)).replace(',', '');
}

function documentoBr(doc: string): string {
  const d = doc.replace(/\D/g, '');
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return doc;
}

const MOTIVO_APOS_ADS: Record<string, string> = {
  lucro_indisponivel: 'lucro não calculável no mês',
  lucro_parcial: 'há itens sem lucro calculável',
  ads_indisponivel: 'dados de Ads indisponíveis',
  ads_cobertura_parcial: 'Ads sem cobertura completa do mês',
};

// ---------------------------------------------------------------------------------------------
// Variações
// ---------------------------------------------------------------------------------------------
type Delta = { texto: string; tom: 'up' | 'down' | 'flat'; bom: boolean } | null;

/** Variação relativa. Base anterior zero/ausente → sem % (nunca "∞"). `inverso`: subir é ruim. */
function deltaRel(atual: number | null, anterior: number | null | undefined, inverso = false): Delta {
  if (atual == null || anterior == null || anterior === 0) return null;
  const v = (atual - anterior) / Math.abs(anterior);
  const arred = Math.round(Math.abs(v) * 1000) / 10;
  if (arred === 0) return { texto: '0,0% vs mês anterior', tom: 'flat', bom: true };
  const sobe = v > 0;
  return {
    texto: `${arred.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}% vs mês anterior`,
    tom: sobe ? 'up' : 'down',
    bom: inverso ? !sobe : sobe,
  };
}

/** Margens: diferença em pontos percentuais. */
function deltaPp(atual: number | null, anterior: number | null | undefined): Delta {
  if (atual == null || anterior == null) return null;
  const pp = Math.round((atual - anterior) * 1000) / 10;
  if (pp === 0) return { texto: '0,0 p.p. vs mês anterior', tom: 'flat', bom: true };
  return {
    texto: `${Math.abs(pp).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p.p. vs mês anterior`,
    tom: pp > 0 ? 'up' : 'down',
    bom: pp > 0,
  };
}

// ---------------------------------------------------------------------------------------------
// Primitivas
// ---------------------------------------------------------------------------------------------
function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as Rgb;
}

function faixaMarca(doc: jsPDF, x: number, y: number, w: number, h: number) {
  const n = 48;
  const passo = w / n;
  for (let i = 0; i < n; i++) {
    doc.setFillColor(...mix(INDIGO, VIOLET, i / (n - 1)));
    doc.rect(x + i * passo, y, passo + 0.15, h, 'F');
  }
}

function texto(doc: jsPDF, s: string, x: number, y: number, o: { max?: number; size?: number; bold?: boolean; color?: Rgb; align?: 'left' | 'right' | 'center'; font?: string; spacing?: number } = {}) {
  doc.setFont(o.font ?? 'helvetica', o.bold ? 'bold' : 'normal').setFontSize(o.size ?? 8).setTextColor(...(o.color ?? INK));
  if (o.max) s = ajustar(doc, s, o.max);
  doc.text(s, x, y, { align: o.align ?? 'left', ...(o.spacing ? { charSpace: o.spacing } : {}) });
}

function ajustar(doc: jsPDF, s: string, largura: number): string {
  if (doc.getTextWidth(s) <= largura) return s;
  let c = s;
  while (c.length > 1 && doc.getTextWidth(`${c}…`) > largura) c = c.slice(0, -1);
  return `${c.trimEnd()}…`;
}

function paineis(doc: jsPDF, x: number, y: number, w: number, h: number, fill: Rgb = PANEL) {
  doc.setFillColor(...fill).setDrawColor(...HAIR).setLineWidth(0.25).roundedRect(x, y, w, h, 2.2, 2.2, 'FD');
}

function secao(doc: jsPDF, titulo: string, y: number, nota?: string) {
  texto(doc, titulo.toUpperCase(), M, y, { size: 8.5, bold: true, color: INDIGO, spacing: 0.2 });
  if (nota) texto(doc, nota, W - M, y, { size: 7, color: MUTED, align: 'right' });
}

function seta(doc: jsPDF, x: number, y: number, tom: 'up' | 'down' | 'flat', cor: Rgb) {
  doc.setFillColor(...cor);
  if (tom === 'up') doc.triangle(x, y + 0.8, x + 2.4, y + 0.8, x + 1.2, y - 1.4, 'F');
  else if (tom === 'down') doc.triangle(x, y - 1.4, x + 2.4, y - 1.4, x + 1.2, y + 0.8, 'F');
  else doc.rect(x, y - 0.3, 2.4, 0.7, 'F');
}

function linhaDelta(doc: jsPDF, d: Delta, x: number, y: number, vazio = 'sem comparação', curto = false) {
  if (!d) {
    texto(doc, vazio, x, y, { size: 7, color: MUTED });
    return;
  }
  const cor = d.tom === 'flat' ? MUTED : d.bom ? GOOD : BAD;
  seta(doc, x, y - 0.4, d.tom, cor);
  texto(doc, curto ? d.texto.replace('mês anterior', 'mês ant.') : d.texto, x + 3.6, y, { size: 7.2, bold: true, color: cor });
}

const SEM_LOGOS: Logos = { daludi: null, publiai: null };

/** Faixa escura de marca (PubliAI à esquerda, Daludi à direita) + rótulo da competência. */
function cabecalho(doc: jsPDF, report: MonthlyReport, logos: Logos) {
  const y = 8;
  const h = 17;
  doc.setFillColor(...BAND).roundedRect(M, y, CW, h, 2, 2, 'F');
  let x = M + 6;
  if (logos.publiai && imagem(doc, logos.publiai, x, y + 3.5, 10, 10)) x += 13.5;
  texto(doc, 'Publi', x, y + 8, { size: 13, bold: true, color: WHITE });
  texto(doc, 'AI', x + doc.getTextWidth('Publi'), y + 8, { size: 13, bold: true, color: BAND_AI });
  texto(doc, 'INTELIGÊNCIA DE MERCADO', x, y + 12.4, { size: 6, color: BAND_SUB, spacing: 0.2 });
  const dx = M + CW - 6;
  const lw = 24;
  if (!logos.daludi || !imagem(doc, logos.daludi, dx - lw, y + 2.6, lw, (lw * 188) / 620)) {
    texto(doc, 'DALUDI', dx, y + 8, { size: 11, bold: true, color: WHITE, align: 'right' });
  }
  texto(doc, 'Innovit Consult', dx, y + 13.8, { size: 6, color: [200, 202, 222], align: 'right' });
  texto(doc, `RELATÓRIO MENSAL  ·  ${mesPorExtenso(report.month).toUpperCase()}`, M, y + h + 4.8, { size: 7, bold: true, color: MUTED, spacing: 0.25 });
}

function rodape(doc: jsPDF, report: MonthlyReport, pagina: number) {
  doc.setDrawColor(...HAIR).setLineWidth(0.25).line(M, 285, W - M, 285);
  texto(doc, `PubliAI  ·  Daludi  ·  gerado em ${dataHora(report.generated_at)}`, M, 290, { size: 7, color: MUTED });
  texto(doc, `Página ${pagina}/${TOTAL_PAGES}`, W - M, 290, { size: 7, color: MUTED, align: 'right' });
}

/** Cabeçalho comum das páginas 2 e 3 e rodapé. */
function moldura(doc: jsPDF, report: MonthlyReport, pagina: number, titulo: string, logos: Logos) {
  cabecalho(doc, report, logos);
  if (titulo) texto(doc, titulo, M, 39, { size: 16, bold: true });
  logoCliente(doc, logos.cliente, W - M, 32.5, 30, 8, 'direita');
  rodape(doc, report, pagina);
}

// ---------------------------------------------------------------------------------------------
// Página 1: Seu mês em números
// ---------------------------------------------------------------------------------------------
function destaque(doc: jsPDF, x: number, y: number, w: number, h: number, o: {
  rotulo: string; valor: string; delta: Delta; legenda?: string; tom?: Rgb; fundo?: Rgb; vazio?: string;
}) {
  // Caixa de destaque: contorno e barra lateral na cor do tom, fundo levemente tingido.
  if (o.tom) {
    doc.setFillColor(...(o.fundo ?? BRAND_BG)).setDrawColor(...o.tom).setLineWidth(0.4).roundedRect(x, y, w, h, 2.2, 2.2, 'FD');
    doc.setFillColor(...o.tom).rect(x, y + 3, 1.2, h - 6, 'F');
  } else paineis(doc, x, y, w, h, WHITE);
  texto(doc, o.rotulo, x + 5, y + 7, { size: 8.5, bold: true, color: MUTED });
  texto(doc, o.valor, x + 5, y + 18.5, { size: 21, bold: true, color: o.valor === '—' ? MUTED : o.tom ?? INK });
  linhaDelta(doc, o.delta, x + 5, y + 24.6, o.vazio);
  if (o.legenda) texto(doc, o.legenda, x + 5, y + h - 3.2, { max: w - 10, size: 7.2, color: MUTED });
}

function compacto(doc: jsPDF, x: number, y: number, w: number, h: number, rotulo: string, valor: string, delta: Delta) {
  paineis(doc, x, y, w, h, WHITE);
  texto(doc, rotulo, x + 3, y + 5.6, { max: w - 4.5, size: 7.4, bold: true, color: MUTED });
  texto(doc, valor, x + 3, y + 12.6, { size: 11.5, bold: true, color: valor === '—' ? MUTED : INK });
  linhaDelta(doc, delta, x + 3, y + 17.6, '', true);
}

/** Rótulos leigos só no PDF: a tela segue com os de `linhasCascata` (módulo compartilhado). */
const ROTULO_PDF: Partial<Record<LinhaCascata['chave'], string>> = {
  bruto: 'Vendas do mês',
  canal: 'Taxas e frete do Mercado Livre',
  liquido: 'Depois das taxas e do imposto',
  lucro: 'Sobra antes dos anúncios',
  ads: 'Anúncios (Mercado Ads)',
  apos_ads: 'O que sobrou',
};

function cascata(doc: jsPDF, k: PeriodKpis, y0: number): number {
  secao(doc, 'Das vendas ao que sobrou', y0, k.profit_partial ? `parcial · cobertura ${pct(k.profit_coverage, 0)} das vendas` : undefined);
  // Mesmas linhas e saldos da tela (`linhasCascata`, contrato); aqui só desenho e rótulo leigo.
  const linhas = linhasCascata(k).map((l, i) => {
    const base = ROTULO_PDF[l.chave] ?? l.rotulo;
    const nome = l.chave === 'lucro' && k.profit_partial ? `${base} (parcial)` : base;
    return { ...l, rotulo: `${l.tipo === 'menos' ? '– ' : i > 0 ? '= ' : ''}${nome}` };
  });
  const barX = M + 62;
  const barW = 74;
  const valX = W - M;
  const rh = 7.4;
  let y = y0 + 4.5;
  linhas.forEach((l, i) => {
    if (i % 2 === 0) doc.setFillColor(251, 251, 254).rect(M, y, CW, rh, 'F');
    const final = l.tipo === 'final';
    texto(doc, l.rotulo, M + 2, y + 5, { max: barX - M - 4, size: 8.4, bold: l.tipo !== 'menos', color: l.tipo === 'menos' ? MUTED : INK });
    if (l.valor == null) {
      texto(doc, '—', valX - 2, y + 5, { size: 8.5, bold: true, color: MUTED, align: 'right' });
      if (l.sub) texto(doc, l.sub, barX, y + 4.9, { size: 7.2, color: MUTED });
    } else {
      const cor: Rgb = final ? GOOD : l.tipo === 'total' ? INDIGO : BAD;
      const negativo = l.valor < 0;
      const b = barraCascata(l, k.gross_cents);
      if (b) {
        const bw = Math.max(b.larg * barW, l.valor === 0 ? 0 : 0.8);
        if (bw > 0) doc.setFillColor(...(negativo ? BAD : cor)).roundedRect(barX + b.esq * barW, y + 1.6, bw, 4.2, 0.8, 0.8, 'F');
      }
      const txt = l.tipo === 'menos' ? `– ${brl(Math.abs(l.valor))}` : brl(l.valor);
      texto(doc, txt, valX - 2, y + 5, { size: final ? 10 : 8.6, bold: l.tipo !== 'menos', color: final ? (l.valor < 0 ? BAD : GOOD) : INK, align: 'right' });
    }
    y += rh;
  });
  if (k.profit_partial || k.excluded_items > 0) {
    y += 1.5;
    texto(doc, `Itens sem lucro calculável: ${fmtInt(k.excluded_items)} (${brl(k.excluded_gross_cents)} de vendas fora da sobra).`, M + 2, y + 2.5, { size: 7.4, color: AMBER, bold: true });
    texto(doc, 'As taxas e o imposto contam todos os itens; custo, sobra, margem e markup contam só os itens com lucro calculável.', M + 2, y + 6.2, { size: 7, color: MUTED });
    y += 7;
  }
  return y + 2;
}

function abreviar(cents: number): string {
  const v = Math.abs(cents) / 100;
  const sinal = cents < 0 ? '-' : '';
  if (v >= 1_000_000) return `${sinal}${(v / 1_000_000).toFixed(1).replace('.', ',').replace(/,0$/, '')} mi`;
  if (v >= 1_000) return `${sinal}${(v / 1_000).toFixed(v >= 100_000 ? 0 : 1).replace('.', ',').replace(/,0$/, '')} mil`;
  return `${sinal}${Math.round(v)}`;
}

/** Passo "redondo" do eixo (1; 2; 2,5; 5 × 10ⁿ) ≥ `bruto`: 0 / 100 mil / 200 mil em vez de 92,3 mil. */
export function passoRedondo(bruto: number): number {
  if (!(bruto > 0)) return 1;
  const e = 10 ** Math.floor(Math.log10(bruto));
  const f = bruto / e;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e;
}

function rotuloMes(month: string, comAno = true): string {
  const [a, m] = month.split('-').map(Number);
  return comAno ? `${MES_CURTO[m - 1]}/${String(a).slice(2)}` : MES_CURTO[m - 1];
}

function evolucao(doc: jsPDF, series: SeriesPoint[], y0: number) {
  const pts = series.slice(-12);
  secao(doc, 'Evolução dos últimos meses', y0);
  // Escolha por mês (contrato): após Ads quando disponível, senão antes de Ads, marcado com "°".
  const val = (p: SeriesPoint) => lucroDoMes(p).lucro;
  const todosApos = pts.every((p) => p.unavailable_reason != null || lucroDoMes(p).aposAds);
  const nenhumApos = pts.every((p) => !lucroDoMes(p).aposAds);
  const rotuloLucro = todosApos ? 'O que sobrou' : nenhumApos ? 'Sobra antes dos anúncios (pode ser parcial)' : 'O que sobrou (° = antes dos anúncios)';
  // Painel de barras
  const px = M;
  const py = y0 + 3.5;
  const pw = 118;
  // Gráfico + nota de lucro parcial sempre acima do rodapé (linha em 285 mm), achado Codex.
  const notaH = pts.some((p) => p.partial) ? 6 : 2;
  const ph = Math.max(46, Math.min(70, 285 - notaH - py));
  paineis(doc, px, py, pw, ph, WHITE);
  // legenda
  doc.setFillColor(...INDIGO).rect(px + 4, py + 4.2, 3, 3, 'F');
  texto(doc, 'Vendas do mês', px + 8.5, py + 6.8, { size: 7.4, color: MUTED });
  doc.setFillColor(...GOOD).rect(px + 33, py + 4.2, 3, 3, 'F');
  texto(doc, rotuloLucro, px + 37.5, py + 6.8, { size: 7.4, color: MUTED });
  const gx = px + 16;
  const gy = py + 13;
  const gw = pw - 20;
  const gh = ph - 13 - 10;
  const maxV = Math.max(1, ...pts.flatMap((p) => [p.gross_cents ?? 0, Math.max(val(p) ?? 0, 0)]));
  const minV = Math.min(0, ...pts.map((p) => val(p) ?? 0));
  const passo = passoRedondo((maxV - minV) / 2);
  const lo = Math.floor(minV / passo) * passo;
  const hi = Math.max(Math.ceil(maxV / passo) * passo, lo + passo);
  const yDe = (v: number) => gy + gh - ((v - lo) / (hi - lo)) * gh;
  for (let v = lo; v <= hi + passo / 1000; v += passo) {
    doc.setDrawColor(...HAIR).setLineWidth(0.2).line(gx, yDe(v), gx + gw, yDe(v));
    texto(doc, abreviar(v), gx - 1.5, yDe(v) + 1, { size: 7, color: MUTED, align: 'right' });
  }
  const slot = gw / pts.length;
  const bw = Math.min(slot * 0.34, 4.6);
  let idxMax = -1;
  pts.forEach((p, i) => { if (p.gross_cents != null && (idxMax < 0 || p.gross_cents > (pts[idxMax].gross_cents ?? 0))) idxMax = i; });
  // Rótulo de valor no pico e no mês atual; se as caixas colidem, fica só o do mês atual.
  const rotuloBarra = (i: number) => ({ txt: abreviar(pts[i].gross_cents ?? 0), y: yDe(Math.max(pts[i].gross_cents ?? 0, 0)) - 1.4 });
  const ultimoIdx = pts.length - 1;
  const rotulos = new Set([ultimoIdx]);
  if (idxMax >= 0 && idxMax !== ultimoIdx) {
    doc.setFont('helvetica', 'bold').setFontSize(8);
    const [a, b] = [rotuloBarra(idxMax), rotuloBarra(ultimoIdx)];
    const larguras = (doc.getTextWidth(a.txt) + doc.getTextWidth(b.txt)) / 2;
    const colide = slot * (ultimoIdx - idxMax) < larguras + 1 && Math.abs(a.y - b.y) < 3.6;
    if (!colide) rotulos.add(idxMax);
  }
  const base = yDe(Math.max(lo, 0));
  pts.forEach((p, i) => {
    const cx = gx + slot * i + slot / 2;
    if (p.gross_cents != null) {
      doc.setFillColor(...INDIGO).rect(cx - bw - 0.3, yDe(p.gross_cents), bw, base - yDe(p.gross_cents), 'F');
    } else {
      texto(doc, '—', cx - bw / 2 - 0.3, base - 1, { size: 7, color: MUTED, align: 'center' });
    }
    const l = val(p);
    if (l != null) {
      const topo = yDe(Math.max(l, 0));
      const bas = yDe(Math.min(l, 0));
      doc.setFillColor(...(l < 0 ? BAD : GOOD)).rect(cx + 0.3, topo, bw, Math.max(bas - topo, 0.3), 'F');
    }
    if (rotulos.has(i)) texto(doc, rotuloBarra(i).txt, cx - 0.3, rotuloBarra(i).y, { size: 8, bold: true, color: INDIGO, align: 'center' });
    texto(doc, rotuloMes(p.month, i === 0 || i === pts.length - 1 || p.month.endsWith('-01')), cx, gy + gh + 4.4, { size: 7, color: MUTED, align: 'center' });
    const marcas = `${p.partial ? '*' : ''}${!todosApos && !nenhumApos && p.unavailable_reason == null && !lucroDoMes(p).aposAds ? '°' : ''}`;
    if (marcas) texto(doc, marcas, cx, gy + gh + 8.6, { size: 10, bold: true, color: AMBER, align: 'center' });
  });
  // Painel de margem
  const mx = px + pw + 4;
  const mw = CW - pw - 4;
  paineis(doc, mx, py, mw, ph, WHITE);
  texto(doc, todosApos ? 'Margem do que sobrou' : nenhumApos ? 'Margem antes dos anúncios' : 'Margem (° antes dos anúncios)',
    mx + 4, py + 6.8, { size: 7.4, bold: true, color: MUTED });
  const mpts = pts.map((p) => lucroDoMes(p).margem);
  const validos = mpts.filter((v): v is number => v != null);
  const lx = mx + 11;
  const lw = mw - 15;
  const ly = py + 14;
  const lh = ph - 14 - 12;
  if (validos.length === 0) {
    texto(doc, 'indisponível nos meses exibidos', mx + mw / 2, py + ph / 2, { size: 7.4, color: MUTED, align: 'center' });
  } else {
    const mlo = Math.min(0, ...validos);
    const mhi = Math.max(...validos, mlo + 0.01);
    const yy = (v: number) => ly + lh - ((v - mlo) / (mhi - mlo)) * lh;
    [mlo, (mlo + mhi) / 2, mhi].forEach((v) => {
      doc.setDrawColor(...HAIR).setLineWidth(0.2).line(lx, yy(v), lx + lw, yy(v));
      texto(doc, pct(v, 0), lx - 1.5, yy(v) + 1, { size: 7, color: MUTED, align: 'right' });
    });
    const passoX = lw / Math.max(pts.length - 1, 1);
    let ant: [number, number] | null = null;
    doc.setDrawColor(...GOOD).setLineWidth(0.7);
    mpts.forEach((v, i) => {
      if (v == null) { ant = null; return; }
      const cur: [number, number] = [lx + passoX * i, yy(v)];
      if (ant) doc.line(ant[0], ant[1], cur[0], cur[1]);
      ant = cur;
    });
    mpts.forEach((v, i) => {
      if (v == null) return;
      doc.setFillColor(...WHITE).setDrawColor(...GOOD).setLineWidth(0.5).circle(lx + passoX * i, yy(v), 0.9, 'FD');
    });
    const ultimo = mpts.length - 1;
    const vu = mpts[ultimo];
    if (vu != null) texto(doc, pct(vu, 1), lx + passoX * ultimo, yy(vu) - 2.4, { size: 8, bold: true, color: GOOD, align: 'right' });
    [0, ultimo].forEach((i) => texto(doc, rotuloMes(pts[i].month), lx + passoX * i, ly + lh + 5, { size: 7, color: MUTED, align: i === 0 ? 'left' : 'right' }));
  }
  if (pts.some((p) => p.partial)) texto(doc, '* mês com sobra parcial (itens sem lucro calculável).', px, py + ph + 4, { size: 7, color: MUTED });
}

const um = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Frase-resumo da página 1, montada só com números do contrato e do demonstrativo fechado (snapshot). */
export function fraseResumo(report: MonthlyReport, s: BillingStatement): string {
  const k = report.summary.current;
  const ant = report.summary.previous?.gross_cents;
  const mes = mesPorExtenso(report.month);
  let f = `Em ${mes.charAt(0).toLowerCase()}${mes.slice(1)} a loja vendeu ${brl(k.gross_cents)}`;
  if (ant) {
    // "igual" só com centavos idênticos; diferença que arredonda a 0,0% vira "menos de 0,1%", com o sinal.
    const dif = k.gross_cents - ant;
    const v = Math.round((Math.abs(dif) / Math.abs(ant)) * 1000) / 10;
    const sobre = nomeDoMes(report.previous_month);
    f += dif === 0 ? ` (igual a ${sobre})` : ` (${dif > 0 ? 'alta' : 'queda'} de ${v === 0 ? 'menos de 0,1' : um(v)}% sobre ${sobre})`;
  }
  const sobra = (cents: number, depois: string) => (cents >= 0 ? ` e sobraram ${brl(cents)} ${depois}` : ` e ficou um prejuízo de ${brl(-cents)} ${depois}`);
  if (k.profit_after_ads_cents != null) f += sobra(k.profit_after_ads_cents, 'depois de taxas, imposto, custo dos produtos e anúncios');
  else if (k.profit_cents != null) f += sobra(k.profit_cents, `antes dos anúncios${k.profit_partial ? ' (parcial)' : ''}`);
  else f += ' e a sobra do mês ficou indisponível';
  f += '.';
  f += s.total_cents > 0
    ? ` Valor a depositar à Daludi: ${brl(s.total_cents)} até ${dataBr(vencimentoDaCompetencia(report.month, s.due_day ?? 5))}.`
    : ' Neste mês não há valor a depositar à Daludi.';
  return f;
}

/** "Margem: de cada R$ 100 vendidos, sobraram R$ X. Markup: …" com os valores reais. */
function notaMargem(margem: number | null | undefined, markup: number | null | undefined, apos: boolean, parcial: boolean): string {
  const partes: string[] = [];
  if (margem != null) partes.push(`Margem: de cada R$ 100 vendidos, ${margem < 0 ? 'faltaram' : 'sobraram'} ${brl(Math.round(Math.abs(margem) * 10_000))}.`);
  if (markup != null) partes.push(`Markup: sobra sobre o custo dos produtos (${pct(markup, 0)} do custo).`);
  if (!partes.length) return '';
  if (!apos) partes.push('Valores antes dos anúncios.');
  if (parcial) partes.push('Só itens com lucro calculável.');
  return partes.join(' ');
}

function pagina1(doc: jsPDF, report: MonthlyReport, s: BillingStatement, logos: Logos) {
  const k = report.summary.current;
  const p = report.summary.previous;
  cabecalho(doc, report, logos);
  // Com logo da loja: só a logo, centralizada (o nome e o mês já estão na marca e no rótulo do
  // cabeçalho — pedido do dono em 01/12/2026). Sem logo (ou logo inválida): nome + mês como antes.
  if (!logoCliente(doc, logos.cliente, W / 2, 33, 60, 16, 'centro')) {
    texto(doc, report.org.nome, M, 41, { max: CW, size: 20, bold: true });
    texto(doc, mesPorExtenso(report.month), M, 48, { size: 12, bold: true, color: INDIGO });
    texto(doc, 'Seu mês em números', W - M, 48, { size: 9, color: MUTED, align: 'right' });
  }

  // Frase-resumo: 10 → 9 pt até caber em 2 linhas (nunca corta o valor/vencimento do fim).
  let tam = 10;
  let frase: string[];
  for (;;) {
    doc.setFont('helvetica', 'normal').setFontSize(tam);
    frase = doc.splitTextToSize(fraseResumo(report, s), CW) as string[];
    if (frase.length <= 2 || tam <= 9) break;
    tam -= 0.25;
  }
  doc.setTextColor(...INK).text(frase, M, 55.5, { lineHeightFactor: 1.3 });

  // Destaques
  const hy = 55.5 + (frase.length - 1) * tam * 0.4586 + 4.5;
  const hw = (CW - 4) / 2;
  destaque(doc, M, hy, hw, 31, {
    rotulo: 'Vendas do mês', valor: brl(k.gross_cents), delta: deltaRel(k.gross_cents, p?.gross_cents),
    legenda: 'Total vendido no mês, já sem os cupons de desconto da loja', vazio: p ? 'sem base de comparação' : 'sem mês anterior',
  });
  const apos = k.profit_after_ads_cents != null;
  const parcial = k.profit_partial;
  destaque(doc, M + hw + 4, hy, hw, 31, apos ? {
    rotulo: 'O que sobrou', valor: brl(k.profit_after_ads_cents!), delta: deltaRel(k.profit_after_ads_cents, p?.profit_after_ads_cents),
    legenda: 'Depois de taxas, imposto, custo e anúncios', tom: k.profit_after_ads_cents! < 0 ? BAD : GOOD, fundo: k.profit_after_ads_cents! < 0 ? BAD_BG : GOOD_BG, vazio: 'sem comparação',
  } : {
    rotulo: parcial ? 'Sobra antes dos anúncios (parcial)' : 'Sobra antes dos anúncios',
    valor: brlOuTraco(k.profit_cents), delta: deltaRel(k.profit_cents, p?.profit_cents),
    legenda: `Sem a conta dos anúncios: ${MOTIVO_APOS_ADS[k.unavailable_reason ?? ''] ?? 'dado ausente'}`, tom: INDIGO, vazio: 'sem comparação',
  });

  // Faixa compacta
  const cy = hy + 34;
  const cw = (CW - 4 * 3) / 5;
  const margem = apos ? k.margin_after_ads : k.margin;
  const margemAnt = apos ? p?.margin_after_ads : p?.margin;
  const mk = apos ? k.markup_after_ads : k.markup;
  const mkAnt = apos ? p?.markup_after_ads : p?.markup;
  const celulas: Array<[string, string, Delta]> = [
    ['Pedidos', fmtInt(k.orders), deltaRel(k.orders, p?.orders)],
    ['Unidades', fmtInt(k.units), deltaRel(k.units, p?.units)],
    ['Valor médio do pedido', brl(k.ticket_cents), deltaRel(k.ticket_cents, p?.ticket_cents)],
    ['Margem*', pct(margem), deltaPp(margem, margemAnt)],
    ['Markup*', mk == null ? '—' : pct(mk, 0), deltaPp(mk, mkAnt)],
  ];
  celulas.forEach(([r, v, d], i) => compacto(doc, M + i * (cw + 3), cy, cw, 21, r, v, d));
  let y = cy + 21;
  const nota = notaMargem(margem, mk, apos, parcial);
  if (nota) {
    doc.setFont('helvetica', 'normal').setFontSize(7.2);
    const ls = (doc.splitTextToSize(`* ${nota}`, CW) as string[]).slice(0, 2);
    doc.setTextColor(...MUTED).text(ls, M, y + 4, { lineHeightFactor: 1.25 });
    y += 4 + ls.length * 3.2;
  }

  y = cascata(doc, k, y + 6);
  // Pela quantidade de competências: mês não calculado é lacuna, não some com a série.
  if (report.series.length > 1) evolucao(doc, report.series, y + 6);
  rodape(doc, report, 1);
}

// ---------------------------------------------------------------------------------------------
// Página 2: Desempenho da loja
// ---------------------------------------------------------------------------------------------
function tile(doc: jsPDF, x: number, y: number, w: number, h: number, rotulo: string, valor: string, delta: Delta, aux?: string, vazioDelta = '') {
  paineis(doc, x, y, w, h, WHITE);
  texto(doc, rotulo, x + 3.5, y + 5.8, { max: w - 6, size: 7.6, bold: true, color: MUTED });
  texto(doc, valor, x + 3.5, y + 13.2, { size: 13, bold: true, color: valor === '—' ? MUTED : INK });
  if (aux) texto(doc, aux, x + 3.5, y + h - 2.8, { max: w - 7, size: 7.2, color: MUTED });
  else linhaDelta(doc, delta, x + 3.5, y + h - 2.8, vazioDelta);
}

// Faturamento, pedidos, unidades e ticket já estão na página 1: aqui só o que ela não mostra.
function desempenho(doc: jsPDF, report: MonthlyReport, y0: number): number {
  const k = report.summary.current;
  const p = report.summary.previous;
  const t = report.traffic;
  const rh = 23;
  const naoComparavel = p ? '' : 'sem mês anterior';
  const linha1: Array<[string, string, Delta, string?]> = [
    ['Preço médio por unidade', brlOuTraco(k.unit_price_cents), deltaRel(k.unit_price_cents, p?.unit_price_cents)],
    ['Visitas dos anúncios medidos', t ? fmtInt(t.visits) : '—', null, t ? `${fmtInt(t.listings)} anúncio${t.listings === 1 ? '' : 's'} · ${t.days_covered}/${t.days_in_month} dias` : 'dado indisponível'],
    ['Conversão dos anúncios medidos', t ? pct(t.conversion, 2) : '—', null, t ? (t.conversion == null ? 'sem visitas no período' : `${fmtInt(t.orders)} pedido${t.orders === 1 ? '' : 's'} nesses anúncios`) : 'dado indisponível'],
  ];
  const linha2: Array<[string, string, Delta, string?]> = [
    ['Vendas canceladas', fmtInt(k.cancelled_orders), deltaRel(k.cancelled_orders, p?.cancelled_orders, true)],
    ['Devoluções', brlOuTraco(k.refunds_cents), deltaRel(k.refunds_cents, p?.refunds_cents, true), k.refunds_cents == null ? 'indisponível' : undefined],
  ];
  [linha1, linha2].forEach((itens, row) => {
    const w = (CW - (itens.length - 1) * 3) / itens.length;
    itens.forEach(([r, v, d, aux], i) => tile(doc, M + i * (w + 3), y0 + row * (rh + 3), w, rh, r, v, d, aux, naoComparavel));
  });
  return y0 + 2 * (rh + 3);
}

function produtos(doc: jsPDF, report: MonthlyReport, y0: number): number {
  secao(doc, 'Principais produtos do mês', y0, 'por produto · ordenado por vendas');
  const tf = report.top_families;
  let y = y0 + 4;
  if (!tf) {
    paineis(doc, M, y, CW, 14, WARN_BG);
    texto(doc, 'Indisponível: o catálogo de produtos não pôde ser lido neste momento.', M + 4, y + 8.4, { size: 8, color: AMBER, bold: true });
    return y + 16;
  }
  const rows = tf.rows.slice(0, 5);
  const cols = [
    { t: '#', w: 7, a: 'left' as const }, { t: 'Produto', w: 62, a: 'left' as const }, { t: 'Un.', w: 11, a: 'right' as const },
    { t: 'Vendas', w: 26, a: 'right' as const }, { t: '% mês', w: 14, a: 'right' as const }, { t: 'Sobra*', w: 26, a: 'right' as const },
    { t: 'Margem', w: 15, a: 'right' as const }, { t: 'Markup', w: 15, a: 'right' as const },
  ];
  const total = cols.reduce((s, c) => s + c.w, 0);
  const esc = CW / total;
  const xs: number[] = [];
  let acc = M;
  cols.forEach((c) => { xs.push(acc); acc += c.w * esc; });
  const ancora = (i: number) => (cols[i].a === 'right' ? xs[i] + cols[i].w * esc - 2 : xs[i] + 2);
  doc.setFillColor(...PANEL).rect(M, y, CW, 7, 'F');
  cols.forEach((c, i) => texto(doc, c.t.toUpperCase(), ancora(i), y + 4.7, { size: 7, bold: true, color: MUTED, align: c.a, spacing: 0.15 }));
  y += 7;
  if (rows.length === 0) {
    texto(doc, 'Sem vendas de produtos com código no mês.', M + 2, y + 6, { size: 8, color: MUTED });
    y += 10;
  }
  const maxShare = Math.max(0.0001, ...rows.map((r) => r.share ?? 0));
  rows.forEach((r, n) => {
    const ry = y + n * 10.5;
    if (n % 2 === 1) doc.setFillColor(...PANEL).rect(M, ry, CW, 10.5, 'F');
    doc.setDrawColor(...HAIR).setLineWidth(0.2).line(M, ry + 10.5, M + CW, ry + 10.5);
    const marca = r.partial ? ' (p)' : '';
    const cel = [String(n + 1), r.name ?? `Código ${r.key}`, fmtInt(r.units), brl(r.gross_cents), pct(r.share), r.profit_cents == null ? '—' : `${brl(r.profit_cents)}${marca}`, pct(r.margin), r.markup == null ? '—' : pct(r.markup, 0)];
    cel.forEach((c, i) => {
      const txt = i === 1 ? (doc.setFont('helvetica', 'bold').setFontSize(8.2), ajustar(doc, c, cols[1].w * esc - 4)) : c;
      texto(doc, txt, ancora(i), ry + 6.5, { size: 8.2, bold: i === 1 || i === 3, color: c === '—' ? MUTED : INK, align: cols[i].a });
    });
    if (r.share != null && r.share > 0) {
      const bx = xs[4] + 1.5;
      const bw = cols[4].w * esc - 3.5;
      doc.setFillColor(...HAIR).roundedRect(bx, ry + 8, bw, 1, 0.5, 0.5, 'F');
      doc.setFillColor(...VIOLET).roundedRect(bx, ry + 8, Math.max(bw * (r.share / maxShare), 0.6), 1, 0.5, 0.5, 'F');
    }
  });
  y += rows.length * 10.5 + 4.8;
  texto(doc, `Top 5 = ${pct(tf.top_share, 0)} das vendas`, M + 2, y, { size: 8.2, bold: true });
  texto(doc, `* Sobra, margem e markup antes dos anúncios.${rows.some((r) => r.partial) ? ' (p) parcial: só itens com lucro calculável.' : ''}`, W - M, y, { size: 7.2, color: MUTED, align: 'right' });
  if (tf.without_code_gross_cents > 0) { y += 4.4; texto(doc, `Vendas sem código de produto (fora do ranking): ${brl(tf.without_code_gross_cents)}`, M + 2, y, { size: 7.2, color: MUTED }); }
  if (tf.unknown_family_gross_cents > 0) { y += 4.4; texto(doc, `Família desconhecida (fora do ranking): ${brl(tf.unknown_family_gross_cents)}`, M + 2, y, { size: 7.2, color: MUTED }); }
  return y + 4;
}

function motivoAds(ads: AdsKpis | null): string {
  if (!ads) return 'Dados de Ads indisponíveis neste momento.';
  if (ads.coverage === 'none') return 'Sem coleta de Ads para este período.';
  return `Cobertura parcial do mês (${ads.days_covered} de ${ads.days_expected} dias): métricas de Ads não são exibidas para não induzir a erro.`;
}

function blocoAds(doc: jsPDF, ads: AdsKpis | null, y0: number) {
  secao(doc, 'Anúncios patrocinados (Mercado Ads)', y0);
  let y = y0 + 4;
  if (!ads || ads.coverage !== 'complete') {
    paineis(doc, M, y, CW, 14, WARN_BG);
    texto(doc, motivoAds(ads), M + 4, y + 8.4, { max: CW - 8, size: 8, bold: true, color: AMBER });
    return;
  }
  if (ads.attribution === 'open') {
    const ate = ads.attribution_expected_final_on ? dataBr(ads.attribution_expected_final_on).slice(0, 5) : null;
    doc.setFillColor(253, 247, 232).setDrawColor(240, 214, 150).setLineWidth(0.25).roundedRect(M, y, CW, 7.2, 1.6, 1.6, 'FD');
    texto(doc, `Atribuição do ML em fechamento${ate ? ` até ${ate}` : ''} — valores podem variar levemente`, M + 4, y + 4.8, { size: 7.6, bold: true, color: AMBER });
    y += 10;
  }
  const colW = (CW - 2 * 3) / 3;
  const h = 21;
  const roas = ads.roas == null ? '—' : brl(Math.round(ads.roas * 100));
  const itens: Array<[string, string]> = [
    ['Investido em anúncios', brlOuTraco(ads.cost_cents)],
    ['Vendas que vieram dos anúncios', brlOuTraco(ads.revenue_cents)],
    ['Retorno: cada R$ 1 investido trouxe', roas],
  ];
  itens.forEach(([r, v], i) => {
    const x = M + i * (colW + 3);
    paineis(doc, x, y, colW, h, WHITE);
    texto(doc, r, x + 3.5, y + 6, { max: colW - 6, size: 7.6, bold: true, color: MUTED });
    texto(doc, v, x + 3.5, y + 15.4, { size: 14, bold: true, color: v === '—' ? MUTED : INK });
  });
  y += h + 5;
  const det = [
    `ACOS ${pct(ads.acos)}`, `TACOS ${pct(ads.tacos)}`, `impressões ${ads.prints == null ? '—' : fmtInt(ads.prints)}`,
    `cliques ${ads.clicks == null ? '—' : fmtInt(ads.clicks)}`, `CTR ${pct(ads.ctr, 2)}`, `CPC ${brlOuTraco(ads.cpc_cents)}`,
  ].join('  ·  ');
  texto(doc, `Detalhe para análise: ${det}`, M, y, { max: CW, size: 7, color: MUTED });
}

function pagina2(doc: jsPDF, report: MonthlyReport, logos: Logos) {
  moldura(doc, report, 2, 'Desempenho da loja', logos);
  let y = desempenho(doc, report, 44);
  y = produtos(doc, report, y + 11);
  blocoAds(doc, report.ads, y + 11);
  texto(doc, 'Visitas e conversão contam só os anúncios medidos (com leitura diária válida), não todas as visitas da loja.', M, 281.5, { size: 7, color: MUTED });
}

// ---------------------------------------------------------------------------------------------
// Página 3: Demonstrativo Daludi
// ---------------------------------------------------------------------------------------------
function linhaValor(doc: jsPDF, y: number, rotulo: string, valor: string, o: { bold?: boolean; cor?: Rgb } = {}) {
  texto(doc, rotulo, M + 3, y, { max: CW - 50, size: 8.6, bold: o.bold, color: o.cor ?? INK });
  texto(doc, valor, W - M - 3, y, { size: 8.6, bold: o.bold, color: o.cor ?? INK, align: 'right' });
}

/** Fatias de até `n` caracteres, sem perder nenhum: `fatias.join('') === s`. O corte nunca deixa espaço na
 *  borda da linha (leitores de PDF e a cópia descartam espaço no início/fim de linha → CRC do Pix inválido):
 *  quando cairia junto de um espaço, recua (ou, sem como recuar, avança) até ter caractere visível dos dois lados. */
export function fatiar(s: string, n: number): string[] {
  const passo = Math.max(2, n);
  const borda = (c: number) => s[c - 1] === ' ' || s[c] === ' ';
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    let c = Math.min(i + passo, s.length);
    if (c < s.length) {
      while (c > i + 1 && borda(c)) c--;
      if (borda(c)) { c = i + passo; while (c < s.length && borda(c)) c++; }
    }
    out.push(s.slice(i, c));
    i = c;
  }
  return out;
}

const comSinal = (cents: number) => (cents < 0 ? `– ${brl(-cents)}` : `+ ${brl(cents)}`);

/** Rótulo leigo de uma linha do demonstrativo; quantidade com unitário vira "14 × R$ 12,00". */
function rotuloLinha(l: BillingLine): string {
  const nome = l.key === 'sonar' ? 'Análises de mercado (Sonar)' : l.label.replace(/competências anteriores/i, 'meses anteriores');
  if (l.quantity == null || l.key === 'infrastructure' || l.key === 'setup') return nome;
  return l.unit_cents != null ? `${nome}: ${fmtInt(l.quantity)} × ${brl(l.unit_cents)}` : `${nome} (${fmtInt(l.quantity)})`;
}

type LinhaP3 = [string, string, { bold?: boolean; cor?: Rgb; sep?: boolean }?];

/** Ponte das vendas da página 1 até a remuneração. Números sempre do snapshot; aqui só a diferença
 *  entre o snapshot e as vendas do mês (cupons e ajustes) é exibida, nunca o total recalculado. */
function ponteP3(report: MonthlyReport, s: BillingStatement): LinhaP3[] {
  const vendas = report.summary.current.gross_cents;
  const linhas: LinhaP3[] = [['Vendas do mês (página 1)', brl(vendas)]];
  const cupom = s.seller_coupon_cents;
  if (cupom != null) {
    if (cupom !== 0) linhas.push(['+ Cupons de desconto da loja', comSinal(cupom)]);
    const ajuste = s.gross_cents - vendas - cupom;
    if (ajuste !== 0) linhas.push(['± Ajustes posteriores ao fechamento', comSinal(ajuste)]);
  } else if (s.gross_cents !== vendas) {
    linhas.push(['Diferença para as vendas do mês (cupons e ajustes)', comSinal(s.gross_cents - vendas)]);
  }
  const perc = s.applied_bps != null ? `${(s.applied_bps / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%` : 'sem percentual aplicado';
  linhas.push(
    ['= Faturamento bruto considerado', brl(s.gross_cents), { bold: true, sep: true }],
    ['– Devoluções', s.refund_cents > 0 ? `– ${brl(s.refund_cents)}` : brl(0)],
    ['= Base de cálculo', brl(s.base_cents), { bold: true, sep: true }],
    ['× Percentual do contrato', perc],
    ['= Remuneração sobre as vendas', brl(s.fee_cents), { bold: true, sep: true }],
  );
  return linhas;
}

function blocoLinhas(doc: jsPDF, titulo: string, linhas: LinhaP3[], y: number, rh: number): number {
  secao(doc, titulo, y);
  const h = 5 + linhas.length * rh;
  paineis(doc, M, y + 3, CW, h, WHITE);
  let ly = y + 3 + 2.5 + rh * 0.62;
  linhas.forEach(([r, v, o]) => {
    if (o?.sep) doc.setDrawColor(...HAIR).setLineWidth(0.25).line(M + 3, ly - rh * 0.62, W - M - 3, ly - rh * 0.62);
    linhaValor(doc, ly, r, v, o);
    ly += rh;
  });
  return y + 3 + h;
}

function pagina3(doc: jsPDF, a: RelatorioMensalArgs, logos: Logos) {
  const { report, statementSnapshot: s, paymentProfile: perfil, qrDataUrl, pixPayload } = a;
  moldura(doc, report, 3, 'Demonstrativo Daludi', logos);
  const mes = mesPorExtenso(report.month);
  texto(doc, `Remuneração sobre as vendas de ${mes}  ·  demonstrativo fechado em ${dataBr(s.closed_at)}`, M, 45, { size: 8.4, color: MUTED });
  const venc = vencimentoDaCompetencia(report.month, s.due_day ?? 5);

  // Total no topo: é o que o leitor procura.
  let y = 50;
  const sem = s.total_cents <= 0;
  const th = sem ? 22 : 31;
  if (sem) {
    paineis(doc, M, y, CW, th, [236, 247, 242]);
    doc.setFillColor(...GOOD).rect(M, y + 3, 1.2, th - 6, 'F');
    texto(doc, 'Sem valor a pagar nesta competência', M + 7, y + 9.5, { size: 13, bold: true, color: GOOD });
    texto(doc, s.total_cents < 0 ? `Crédito de ${brl(-s.total_cents)} a favor da loja, aplicado nos próximos meses.` : 'O total do demonstrativo é R$ 0,00.', M + 7, y + 16, { size: 8.4, color: MUTED });
  } else {
    const claro: Rgb = [232, 230, 253];
    faixaMarca(doc, M, y, CW, th);
    texto(doc, 'TOTAL A DEPOSITAR', M + 6, y + 7.5, { size: 8, bold: true, color: claro, spacing: 0.2 });
    texto(doc, brl(s.total_cents), M + 6, y + 18.5, { size: 22, bold: true, color: WHITE });
    texto(doc, 'VENCIMENTO', W - M - 6, y + 7.5, { size: 8, bold: true, color: claro, align: 'right', spacing: 0.2 });
    texto(doc, dataBr(venc), W - M - 6, y + 18.5, { size: 18, bold: true, color: WHITE, align: 'right' });
    const perc = s.applied_bps != null ? `a ${(s.applied_bps / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% das vendas` : 'às vendas';
    const outros = s.lines.some((l) => l.key !== 'revenue') ? ', com os demais itens abaixo' : '';
    texto(doc, `Referente ${perc} de ${mes.charAt(0).toLowerCase()}${mes.slice(1)}${outros}`, M + 6, y + 26, { max: CW - 12, size: 8.6, color: claro });
  }
  y += th + 8;

  const ponte = ponteP3(report, s);
  const composicao: LinhaP3[] = [
    ...s.lines.map((l): LinhaP3 => [rotuloLinha(l), l.amount_cents < 0 ? `– ${brl(-l.amount_cents)}` : brl(l.amount_cents)]),
    [sem ? '= Total do demonstrativo' : '= Total a depositar', s.total_cents < 0 ? `– ${brl(-s.total_cents)}` : brl(s.total_cents), { bold: true, sep: true }],
  ];
  // Altura das linhas cabe no espaço: pagamento (ou aviso) + duas seções até a linha do rodapé (285 mm).
  const pagamentoH = sem ? 0 : perfil ? 8 + 4 + 68 : 8 + 4 + 16;
  const fixo = 2 * (3 + 5) + 8;
  const rh = Math.max(5.2, Math.min(6.8, (282 - y - pagamentoH - fixo) / (ponte.length + composicao.length)));
  y = blocoLinhas(doc, 'Como chegamos ao valor', ponte, y, rh) + 8;
  y = blocoLinhas(doc, 'Composição do valor', composicao, y, rh);
  if (sem) return;
  y += 8;

  // Recebimento
  secao(doc, 'Dados para pagamento', y);
  y += 4;
  if (!perfil) {
    paineis(doc, M, y, CW, 16, WARN_BG);
    texto(doc, 'Dados de recebimento não cadastrados', M + 5, y + 7.4, { size: 9.5, bold: true, color: AMBER });
    texto(doc, 'Cadastre o favorecido e a chave Pix da Daludi para gerar as instruções de pagamento e o QR deste relatório.', M + 5, y + 12.4, { size: 7.4, color: MUTED });
    return;
  }
  const esq = 100;
  const qx = M + esq + 6;
  const tipo = { cpf: 'CPF', cnpj: 'CNPJ', email: 'e-mail', phone: 'celular', random: 'aleatória' }[perfil.pix_key_type];
  // Pix copia e cola: 7 pt, em fatias de largura fixa (Courier é monoespaçada). splitTextToSize
  // quebraria nos espaços do nome/cidade e os descartaria: a cópia perderia caracteres e o CRC falharia.
  doc.setFont('courier', 'normal').setFontSize(7);
  const codigo = qrDataUrl && pixPayload ? fatiar(pixPayload, Math.floor((W - M - 4 - qx) / doc.getTextWidth('0'))) : [];
  const bh = Math.max(56, codigo.length ? 54 + codigo.length * 2.85 + 3 : 0);
  paineis(doc, M, y, CW, bh, WHITE);
  const dados: Array<[string, string]> = [
    ['Favorecido', perfil.beneficiary_name], ['Documento', documentoBr(perfil.document)], ['Banco', perfil.bank_name],
    ['Agência / conta', `${perfil.branch} / ${perfil.account}`],
  ];
  dados.forEach(([r, v], i) => {
    texto(doc, r, M + 5, y + 8 + i * 12, { size: 7.4, bold: true, color: MUTED });
    texto(doc, v, M + 5, y + 13 + i * 12, { max: esq - 10, size: 9.5, bold: true });
  });
  doc.setDrawColor(...HAIR).line(M + esq, y + 6, M + esq, y + bh - 6);
  const chave = (xr: number, yr: number) => {
    texto(doc, `Chave Pix (${tipo})`, xr, yr, { size: 7.4, bold: true, color: MUTED });
    // Chave sempre inteira (e-mail vai a 77 caracteres): fonte desce de 10 a 7 pt até caber em 4 linhas; nunca corta.
    let tam = 10;
    let linhas: string[];
    for (;;) {
      doc.setFont('helvetica', 'bold').setFontSize(tam);
      linhas = doc.splitTextToSize(perfil.pix_key, W - M - 4 - xr) as string[];
      if (linhas.length <= 4 || tam <= 7) break;
      tam -= 0.5;
    }
    doc.setTextColor(...INDIGO).text(linhas, xr, yr + 1.5 + tam * 0.35, { lineHeightFactor: 1.2 });
  };
  if (qrDataUrl && pixPayload) {
    doc.addImage(qrDataUrl, 'PNG', qx, y + 6, 38, 38);
    const xr = qx + 41;
    texto(doc, 'Pix com valor exato', xr, y + 10, { size: 8.6, bold: true });
    texto(doc, brl(s.total_cents), xr, y + 16.5, { size: 11, bold: true, color: INDIGO });
    chave(xr, y + 25);
    texto(doc, 'Pix copia e cola (cole no app do banco)', qx, y + 50, { size: 7.4, bold: true, color: MUTED });
    doc.setFont('courier', 'normal').setFontSize(7).setTextColor(...INK);
    doc.text(codigo, qx, y + 54, { lineHeightFactor: 1.15 });
  } else {
    texto(doc, 'QR Pix indisponível', qx, y + 10, { size: 9, bold: true, color: MUTED });
    chave(qx, y + 20);
  }
}

// ---------------------------------------------------------------------------------------------
export function gerarRelatorioMensalPdf(args: RelatorioMensalArgs): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setProperties({ title: `Relatório mensal · ${args.report.org.nome} · ${args.report.month}`, author: 'Daludi' });
  const logos = args.logos ?? SEM_LOGOS;
  pagina1(doc, args.report, args.statementSnapshot, logos);
  doc.addPage();
  pagina2(doc, args.report, logos);
  doc.addPage();
  pagina3(doc, args, logos);
  return doc;
}
