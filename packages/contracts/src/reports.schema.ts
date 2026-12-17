import * as z from 'zod';
import { isoDate, uuid } from './common.schema.js';
import { MOVEMENT_TYPES } from './dashboard.schema.js';

export const REPORT_KINDS = ['kardex', 'movements', 'waste', 'below-min', 'valuation'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export interface ReportInfo {
  kind: ReportKind;
  title: string;
  description: string;
  /** Filtros que usa este reporte. */
  filters: ReadonlyArray<'period' | 'product' | 'category' | 'type'>;
  /** true si el producto es obligatorio. */
  needsProduct?: boolean;
}

export const REPORTS: readonly ReportInfo[] = [
  {
    kind: 'kardex',
    title: 'Kardex valorizado',
    description: 'Entradas, salidas y saldo de un producto con costo promedio, desde un saldo inicial.',
    filters: ['period', 'product'],
    needsProduct: true,
  },
  {
    kind: 'movements',
    title: 'Movimientos por periodo',
    description: 'Todos los movimientos del periodo, con usuario, documento y motivo.',
    filters: ['period', 'product', 'category', 'type'],
  },
  {
    kind: 'waste',
    title: 'Mermas',
    description: 'Unidades y costo perdido por producto en el periodo.',
    filters: ['period', 'category'],
  },
  {
    kind: 'below-min',
    title: 'Productos bajo mínimo',
    description: 'Productos agotados, críticos o bajo el punto de reorden, con lo que falta para reponer.',
    filters: ['category'],
  },
  {
    kind: 'valuation',
    title: 'Valor del inventario',
    description: 'Cantidad, costo promedio y valor actual por producto.',
    filters: ['category'],
  },
];

const reportFilters = {
  from: isoDate().optional(),
  to: isoDate().optional(),
  productId: uuid().optional(),
  categoryId: uuid().optional(),
  type: z.enum(MOVEMENT_TYPES).optional(),
};
const periodRule = (v: { from?: string; to?: string }) => !v.from || !v.to || v.from <= v.to;
const periodIssue = { message: 'La fecha inicial debe ser anterior a la final', path: ['to'] };

export const ReportQuerySchema = z
  .object(reportFilters)
  .strict()
  .refine(periodRule, periodIssue);
export type ReportQuery = z.infer<typeof ReportQuerySchema>;

export const ExportQuerySchema = z
  .object({ ...reportFilters, format: z.enum(['csv', 'xlsx']) })
  .strict()
  .refine(periodRule, periodIssue);
export type ExportQuery = z.infer<typeof ExportQuerySchema>;

export type ColumnType = 'text' | 'date' | 'qty' | 'money' | 'cost' | 'int';

export interface ReportColumn {
  key: string;
  label: string;
  type: ColumnType;
}

export interface ReportResult {
  kind: ReportKind;
  title: string;
  /** Descripción de los filtros aplicados, para el encabezado del archivo. */
  subtitle: string;
  columns: ReportColumn[];
  rows: Record<string, string | number | null>[];
  /** Total de filas (la vista previa muestra como máximo PREVIEW_LIMIT). */
  total: number;
  /** Totales por columna numérica, cuando tienen sentido. */
  totals: Record<string, string>;
}

export const REPORT_PREVIEW_LIMIT = 200;
export const REPORT_EXPORT_LIMIT = 100_000;
