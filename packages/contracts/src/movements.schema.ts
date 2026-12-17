import * as z from 'zod';
import { costString, cursorSchema, isoDate, quantityString, uuid, type Page } from './common.schema.js';
import { MOVEMENT_TYPES, type MovementType, type StockStatus } from './dashboard.schema.js';

export const ADJUSTMENT_REASONS = ['REVERSAL', 'CORRECTION', 'PHYSICAL_COUNT', 'OTHER'] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

export const MOVEMENT_TYPE_LABELS: Record<MovementType, string> = {
  IN: 'Ingreso',
  OUT: 'Salida',
  WASTE: 'Merma',
  ADJUSTMENT: 'Ajuste',
};

export const ADJUSTMENT_REASON_LABELS: Record<AdjustmentReason, string> = {
  REVERSAL: 'Anulación',
  CORRECTION: 'Corrección',
  PHYSICAL_COUNT: 'Conteo físico',
  OTHER: 'Otro',
};

const LINKED: readonly AdjustmentReason[] = ['REVERSAL', 'CORRECTION'];

/** Alta de un movimiento del Kardex. Nunca se edita ni se borra: se corrige con un ajuste vinculado. */
export const CreateMovementSchema = z
  .object({
    type: z.enum(MOVEMENT_TYPES),
    productId: uuid(),
    warehouseId: uuid().optional(),
    quantity: quantityString(),
    unitCost: costString().optional(),
    direction: z.union([z.literal(1), z.literal(-1)]).optional(),
    adjustmentReason: z.enum(ADJUSTMENT_REASONS).optional(),
    correctsMovementId: uuid().optional(),
    reason: z.string().trim().max(500, 'Máximo 500 caracteres').optional(),
    referenceDoc: z.string().trim().max(60, 'Máximo 60 caracteres').optional(),
    occurredAt: z.iso.datetime({ offset: true, message: 'Fecha y hora inválidas' }).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const add = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.type === 'IN' && !v.unitCost) add('unitCost', 'El costo unitario es obligatorio en un ingreso');
    if (v.type !== 'IN' && v.unitCost) add('unitCost', 'Solo los ingresos llevan costo; las salidas usan el costo promedio');
    if (v.type === 'ADJUSTMENT') {
      if (!v.direction) add('direction', 'Indica si el ajuste suma o resta');
      if (!v.adjustmentReason) add('adjustmentReason', 'Indica el tipo de ajuste');
      if (!v.reason || v.reason.length < 5) add('reason', 'Explica el ajuste (mínimo 5 caracteres)');
      const linked = v.adjustmentReason ? LINKED.includes(v.adjustmentReason) : false;
      if (linked && !v.correctsMovementId) add('correctsMovementId', 'Una anulación o corrección debe apuntar al movimiento original');
      if (!linked && v.correctsMovementId) add('correctsMovementId', 'Solo una anulación o corrección se vincula a otro movimiento');
    } else {
      if (v.direction) add('direction', 'El sentido solo aplica a ajustes');
      if (v.adjustmentReason) add('adjustmentReason', 'El tipo de ajuste solo aplica a ajustes');
      if (v.correctsMovementId) add('correctsMovementId', 'Solo un ajuste puede corregir otro movimiento');
    }
    if (v.occurredAt && new Date(v.occurredAt).getTime() > Date.now() + 5 * 60_000) {
      add('occurredAt', 'La fecha no puede estar en el futuro');
    }
  });
export type CreateMovement = z.infer<typeof CreateMovementSchema>;

/** Documento con varias líneas (guía de ingreso, despacho): todo o nada. */
export const CreateMovementBatchSchema = z
  .object({
    type: z.enum(['IN', 'OUT', 'WASTE']),
    warehouseId: uuid().optional(),
    referenceDoc: z.string().trim().max(60, 'Máximo 60 caracteres').optional(),
    reason: z.string().trim().max(500, 'Máximo 500 caracteres').optional(),
    occurredAt: z.iso.datetime({ offset: true, message: 'Fecha y hora inválidas' }).optional(),
    lines: z
      .array(z.object({ productId: uuid(), quantity: quantityString(), unitCost: costString().optional() }).strict())
      .min(1, 'Agrega al menos una línea')
      .max(100, 'Máximo 100 líneas por documento'),
  })
  .strict()
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    v.lines.forEach((l, i) => {
      if (seen.has(l.productId)) ctx.addIssue({ code: 'custom', path: ['lines', i, 'productId'], message: 'Producto repetido en el documento' });
      seen.add(l.productId);
      if (v.type === 'IN' && !l.unitCost) ctx.addIssue({ code: 'custom', path: ['lines', i, 'unitCost'], message: 'El costo unitario es obligatorio en un ingreso' });
      if (v.type !== 'IN' && l.unitCost) ctx.addIssue({ code: 'custom', path: ['lines', i, 'unitCost'], message: 'Solo los ingresos llevan costo' });
    });
  });
export type CreateMovementBatch = z.infer<typeof CreateMovementBatchSchema>;

export const MovementListQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: cursorSchema().optional(),
    type: z.enum(MOVEMENT_TYPES).optional(),
    productId: uuid().optional(),
    userId: uuid().optional(),
    from: isoDate().optional(),
    to: isoDate().optional(),
    q: z.string().trim().min(1).max(60).optional(),
  })
  .strict()
  .refine((v) => !v.from || !v.to || v.from <= v.to, { message: 'La fecha inicial debe ser anterior a la final', path: ['to'] });
export type MovementListQuery = z.infer<typeof MovementListQuerySchema>;

export const KardexQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    cursor: cursorSchema().optional(),
    from: isoDate().optional(),
    to: isoDate().optional(),
  })
  .strict();

export interface MovementRow {
  id: string;
  movementNo: string;
  occurredAt: string;
  type: MovementType;
  direction: 1 | -1;
  quantity: string;
  balanceAfter: string;
  productId: string;
  sku: string;
  productName: string;
  uom: string;
  userName: string;
  reference: string | null;
  adjustmentReason: AdjustmentReason | null;
  correctsMovementId: string | null;
}

export interface MovementDetail extends MovementRow {
  unitCost: string;
  totalCost: string;
  avgCostAfter: string;
  reason: string | null;
  warehouseCode: string;
  uomDecimals: number;
  createdAt: string;
  original: MovementRow | null;
  corrections: MovementRow[];
  /** Falso si ya tiene una anulación o si este movimiento es una anulación. */
  canReverse: boolean;
}

export interface KardexLine {
  id: string;
  movementNo: string;
  occurredAt: string;
  type: MovementType;
  direction: 1 | -1;
  quantity: string;
  unitCost: string;
  totalCost: string;
  balanceAfter: string;
  avgCostAfter: string;
  reference: string | null;
  userName: string;
  adjustmentReason: AdjustmentReason | null;
}

export interface ProductStockHeader {
  id: string;
  sku: string;
  name: string;
  uom: string;
  uomDecimals: number;
  quantity: string;
  avgCost: string;
  stockValue: string;
  minStock: string;
  reorderPoint: string;
  status: StockStatus;
  isActive: boolean;
}

export interface KardexPage extends Page<KardexLine> {
  product: ProductStockHeader;
}

/** Opción del buscador de productos del formulario de movimientos. */
export interface ProductOption {
  id: string;
  sku: string;
  name: string;
  uom: string;
  uomDecimals: number;
  quantity: string;
  avgCost: string;
  status: 'NORMAL' | 'LOW' | 'CRITICAL' | 'OUT_OF_STOCK';
}

/** Evento en vivo (SSE /api/events): un movimiento nuevo o una alerta que cambió. */
export interface StockEvent {
  kind: 'movement' | 'alert';
  productId: string;
  movementId?: string;
  alertId?: string;
  level?: 'OUT_OF_STOCK' | 'CRITICAL' | 'LOW';
  status?: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
  /** true cuando la alerta se acaba de abrir (para el aviso emergente). */
  isNew?: boolean;
}
