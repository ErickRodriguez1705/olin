import * as z from 'zod';
import { uuid } from './common.schema.js';
import { ALERT_LEVELS, type AlertLevel } from './dashboard.schema.js';

export const ALERT_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

export const ALERT_LEVEL_LABELS: Record<AlertLevel, string> = {
  OUT_OF_STOCK: 'Agotado',
  CRITICAL: 'Crítico',
  LOW: 'Bajo',
};

export const ALERT_STATUS_LABELS: Record<AlertStatus, string> = {
  OPEN: 'Abierta',
  ACKNOWLEDGED: 'Reconocida',
  RESOLVED: 'Resuelta',
};

export const AlertInboxQuerySchema = z
  .object({
    view: z.enum(['active', 'OPEN', 'ACKNOWLEDGED', 'RESOLVED']).default('active'),
    level: z.enum(ALERT_LEVELS).optional(),
    productId: uuid().optional(),
    q: z.string().trim().min(1).max(60).optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(5).max(100).default(25),
  })
  .strict();
export type AlertInboxQuery = z.infer<typeof AlertInboxQuerySchema>;

export interface AlertInboxItem {
  id: string;
  level: AlertLevel;
  status: AlertStatus;
  productId: string;
  sku: string;
  productName: string;
  uom: string;
  quantity: string;
  quantityAtTrigger: string;
  threshold: string;
  minStock: string;
  reorderPoint: string;
  createdAt: string;
  updatedAt: string;
  acknowledgedAt: string | null;
  acknowledgedByName: string | null;
  resolvedAt: string | null;
}

export interface AlertSummary {
  active: number;
  open: number;
  outOfStock: number;
  critical: number;
  low: number;
}
