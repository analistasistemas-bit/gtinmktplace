// ADR-0181 Plano 2a — relatório de vendas (xlsx). Chave/número/série como texto; valores em reais (2 casas).
import * as XLSX from 'xlsx';
import { totaisPorGrupo, rotuloTipo, rotuloStatus, type LeituraPacote } from './tipos';
import { dataHoraBR, linhasConferencia, reais, type Cabecalho } from './cabecalho';
import { CABECALHO_DEVOLUCOES, COLUNAS_DINHEIRO_DEVOLUCOES, linhasPlanilhaDevolucoes, type SecaoDevolucoes } from './devolucoes';

const CABECALHO = ['Data de emissão', 'Tipo', 'Status', 'Número', 'Série', 'Chave', 'Produtos', 'Frete', 'Desconto', 'Total', 'Carta de correção'];

export function gerarRelatorioXlsx(l: LeituraPacote, cab: Cabecalho): Uint8Array {
  const c = l.conferencia;
  const aoa: Array<Array<string | number>> = [];
  if (c.parcial) aoa.push([`PACOTE PARCIAL — ${c.motivosParcial.join('; ')}`], []);
  aoa.push([`Relatório de vendas · ${cab.org} · ${c.mes}`], []);
  const dinheiro = new Map<number, [number, number]>();   // linha → [1ª, última] coluna de dinheiro
  if (c.indisponivel) {
    aoa.push([c.indisponivel]);   // sem notas nem totais: valores desconhecidos
  } else {
    aoa.push(CABECALHO);
    for (const n of l.notas) {
      dinheiro.set(aoa.length, [6, 9]);
      aoa.push([dataHoraBR(n.instante), rotuloTipo(n.tipo), rotuloStatus(n.status), n.numero, n.serie, n.chave,
        reais(n.produtosC), reais(n.freteC), reais(n.descontoC), reais(n.totalC), n.cartaCorrecao ? 'sim' : '']);
    }
    aoa.push([], ['Grupo', 'Quantidade', 'Produtos', 'Frete', 'Desconto', 'Total']);
    for (const t of totaisPorGrupo(l.notas)) {
      dinheiro.set(aoa.length, [2, 5]);
      aoa.push([t.grupo, t.quantidade, reais(t.produtosC), reais(t.freteC), reais(t.descontoC), reais(t.totalC)]);
    }
  }
  const vendas = XLSX.utils.aoa_to_sheet(aoa);   // strings viram células 't: s' — chave de 44 dígitos fica texto
  for (const [r, [c0, c1]] of dinheiro) {
    for (let c = c0; c <= c1; c++) {
      const cel = vendas[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
      if (cel?.t === 'n') cel.z = '#,##0.00';
    }
  }
  vendas['!cols'] = [{ wch: 16 }, { wch: 13 }, { wch: 11 }, { wch: 10 }, { wch: 6 }, { wch: 46 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 10 }];

  const devolucoes = l.devolucoes ? abaDevolucoes(l.devolucoes, cab) : null;
  const conf = XLSX.utils.aoa_to_sheet(linhasConferencia(l, cab));
  conf['!cols'] = [{ wch: 60 }, { wch: 60 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, vendas, 'Vendas');
  if (devolucoes) XLSX.utils.book_append_sheet(wb, devolucoes, 'Devoluções');
  XLSX.utils.book_append_sheet(wb, conf, 'Conferência');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

/** ADR-0181 (adendo): lista de trabalho do contador para emitir as NF-e de devolução. */
function abaDevolucoes(s: SecaoDevolucoes, cab: Cabecalho): XLSX.WorkSheet {
  const aoa: Array<Array<string | number>> = [[`Devoluções · ${cab.org} · ${s.mes}`], []];
  const corpo = s.indisponivel ? [] : linhasPlanilhaDevolucoes(s);
  if (s.indisponivel) aoa.push([s.indisponivel]);
  else if (!corpo.length) aoa.push(['Nenhuma devolução no mês']);
  else aoa.push([...CABECALHO_DEVOLUCOES]);
  const ini = aoa.length;
  aoa.push(...corpo, [], ...s.avisos.map((a) => [a]));
  const ws = XLSX.utils.aoa_to_sheet(aoa);   // strings ficam texto: chave, CPF/CNPJ, NCM e CFOP mantêm zeros à esquerda
  for (let r = ini; r < ini + corpo.length; r++) {
    for (const c of COLUNAS_DINHEIRO_DEVOLUCOES) {
      const cel = ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
      if (cel?.t === 'n') cel.z = '#,##0.00';
    }
  }
  ws['!cols'] = CABECALHO_DEVOLUCOES.map((h) => ({ wch: h === 'Chave da nota original' || h === 'Já tem nota de devolução' ? 46 : Math.max(10, h.length + 2) }));
  return ws;
}
