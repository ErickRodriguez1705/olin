import type { ColumnType, ReportColumn } from '@ik/contracts';

const NUMERIC: ColumnType[] = ['qty', 'money', 'cost', 'int'];

/**
 * Celda CSV: comillas cuando hace falta y protección contra inyección de fórmulas
 * (un texto que empieza con = + - @ o tabulador se antepone con un apóstrofo).
 */
export function csvCell(value: unknown, type: ColumnType): string {
  if (value === null || value === undefined) return '';
  let s = String(value);
  if (!NUMERIC.includes(type) && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const csvHeader = (columns: ReportColumn[]) => columns.map((c) => csvCell(c.label, 'text')).join(',') + '\r\n';

export const csvRow = (columns: ReportColumn[], row: Record<string, unknown>) =>
  columns.map((c) => csvCell(row[c.key], c.type)).join(',') + '\r\n';
