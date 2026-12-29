import * as XLSX from 'xlsx';
import { linhasRelatorio, type PlanoFull } from './planos-full';

/** Relatório de separação do plano (ADR-0235). Importado sob demanda: o xlsx é pesado. */
export function gerarPlanoXlsx(p: PlanoFull): Uint8Array {
  const ws = XLSX.utils.aoa_to_sheet(linhasRelatorio(p)); // strings viram células de texto
  ws['!cols'] = [8, 18, 44, 14, 24, 10, 16, 11, 10, 16].map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Plano ${p.numero}`);
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}
