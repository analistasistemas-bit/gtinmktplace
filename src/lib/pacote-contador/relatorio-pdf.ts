// ADR-0181 Plano 2a — relatório de vendas (PDF, A4 paisagem). Tabela multipágina com cabeçalho repetido.
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { totaisPorGrupo, rotuloTipo, rotuloStatus, type LeituraPacote } from './tipos';
import { dataHoraBR, linhasConferencia, reais, type Cabecalho } from './cabecalho';
import { BLOCOS, type SecaoDevolucoes } from './devolucoes';

const brl = (c: number) => reais(c).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function montarRelatorioPdf(l: LeituraPacote, cab: Cabecalho): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });   // compress: false (padrão)
  const c = l.conferencia;
  let y = 12;
  if (c.parcial) {
    doc.setTextColor(180, 0, 0); doc.setFontSize(11);
    doc.text(`PACOTE PARCIAL — ${c.motivosParcial.join('; ')}`, 10, y); y += 6;
    doc.setTextColor(0, 0, 0);
  }
  doc.setFontSize(12);
  doc.text(`Relatório de vendas · ${cab.org} · ${c.mes}`, 10, y); y += 4;
  if (c.indisponivel) {
    doc.setFontSize(10);
    doc.text(c.indisponivel, 10, y + 6, { maxWidth: 270 });
  } else {
    autoTable(doc, {
      startY: y + 2,
      head: [['Data de emissão', 'Tipo', 'Status', 'Número', 'Série', 'Chave', 'Produtos', 'Frete', 'Desconto', 'Total', 'CC-e']],
      body: l.notas.map((n) => [dataHoraBR(n.instante), rotuloTipo(n.tipo), rotuloStatus(n.status), n.numero, n.serie, n.chave,
        brl(n.produtosC), brl(n.freteC), brl(n.descontoC), brl(n.totalC), n.cartaCorrecao ? 'sim' : '']),
      styles: { fontSize: 7, cellPadding: 1 },
      headStyles: { fillColor: [60, 60, 60] },
      columnStyles: { 5: { fontSize: 6, cellWidth: 78 }, 6: { halign: 'right' }, 7: { halign: 'right' }, 8: { halign: 'right' }, 9: { halign: 'right' } },
      showHead: 'everyPage',
    });

    autoTable(doc, {
      head: [['Grupo', 'Quantidade', 'Produtos', 'Frete', 'Desconto', 'Total']],
      body: totaisPorGrupo(l.notas).map((t) => [t.grupo, String(t.quantidade), brl(t.produtosC), brl(t.freteC), brl(t.descontoC), brl(t.totalC)]),
      styles: { fontSize: 8 },
    });
  }
  if (l.devolucoes) paginaDevolucoes(doc, l.devolucoes, cab);
  doc.addPage();
  doc.setFontSize(12);
  doc.text('Conferência', 10, 12);
  // 2 colunas explícitas: se a 1ª linha (selo PARCIAL) tivesse 1 célula, o autotable inferiria 1 coluna e cortaria os valores.
  autoTable(doc, {
    startY: 16,
    columns: [{ header: '', dataKey: 0 }, { header: '', dataKey: 1 }],
    showHead: 'never',
    body: linhasConferencia(l, cab),
    styles: { fontSize: 8 },
    columnStyles: { 0: { cellWidth: 140 } },
  });
  return doc;
}

export function gerarRelatorioPdf(l: LeituraPacote, cab: Cabecalho): Uint8Array {
  return new Uint8Array(montarRelatorioPdf(l, cab).output('arraybuffer'));
}

/** ADR-0181 (adendo): uma tabela por bloco, uma linha por item. A aba do xlsx tem todas as colunas. */
function paginaDevolucoes(doc: jsPDF, s: SecaoDevolucoes, cab: Cabecalho): void {
  doc.addPage();
  doc.setFontSize(12);
  doc.text(`Devoluções · ${cab.org} · ${s.mes}`, 10, 12);
  doc.setFontSize(9);
  let y = 18;
  const msg = s.indisponivel ?? (s.linhas.length ? null : 'Nenhuma devolução no mês');
  if (msg) { doc.text(msg, 10, y); y += 6; }
  for (const [bloco, titulo] of BLOCOS) {
    const ls = s.linhas.filter((l) => l.bloco === bloco);
    if (!ls.length) continue;
    autoTable(doc, {
      startY: y,
      head: [[{ content: `${titulo} (${ls.length})`, colSpan: 11, styles: { fillColor: [235, 235, 235], textColor: 20 } }],
        ['Pedido(s)', 'Chave da nota original', 'Nº/Série', 'Destinatário (UF)', 'SKU / Descrição', 'NCM', 'CFOP', 'Qtd dev.', 'Reembolso', 'Chegada', 'Conferir']],
      body: ls.flatMap((l) => (l.itens.length ? l.itens : [null]).map((i, k) => [
        l.pedidos.join(', '), l.chaveParaDevolucao ?? '', l.nota ? `${l.nota.numero ?? ''}/${l.nota.serie ?? ''}` : '',
        l.nota ? `${l.nota.destinatario.nome ?? ''} (${l.nota.destinatario.uf ?? ''})` : '',
        i ? `${i.sku ?? ''} ${i.descricao ?? ''}`.trim() : '', i?.ncm ?? '', i?.cfop ?? '',
        i?.quantidadeDevolvida == null ? '' : String(i.quantidadeDevolvida),
        k === 0 && l.reembolsoC != null ? brl(l.reembolsoC) : '',
        l.chegadaEm ? dataHoraBR(Date.parse(l.chegadaEm)) : '',
        [l.jaTemDevolucao ? `já tem devolução (${l.jaTemDevolucao})` : '', ...l.conferir].filter(Boolean).join('; '),
      ])),
      styles: { fontSize: 6.5, cellPadding: 0.8 },
      headStyles: { fillColor: [60, 60, 60] },
      columnStyles: { 1: { fontSize: 5.5, cellWidth: 62 }, 8: { halign: 'right' } },
      showHead: 'everyPage',
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 6;
  }
  doc.setFontSize(8);
  for (const a of s.avisos) { if (y > 195) { doc.addPage(); y = 12; } doc.text(a, 10, y, { maxWidth: 270 }); y += 5; }
}
