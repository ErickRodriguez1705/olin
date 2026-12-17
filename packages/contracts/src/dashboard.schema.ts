import * as z from 'zod';

export const STOCK_STATUSES = ['NORMAL', 'LOW', 'CRITICAL', 'OUT_OF_STOCK'] as const;
export type StockStatus = (typeof STOCK_STATUSES)[number];

export const MOVEMENT_TYPES = ['IN', 'OUT', 'WASTE', 'ADJUSTMENT'] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const ALERT_LEVELS = ['OUT_OF_STOCK', 'CRITICAL', 'LOW'] as const;
export type AlertLevel = (typeof ALERT_LEVELS)[number];

/** Las cantidades viajan como string para no perder decimales (NUMERIC en PostgreSQL). */
export interface DashboardKpis {
  totalSkus: number;
  totalUnits: string;
  activeAlerts: number;
  criticalAlerts: number;
  movementsThisMonth: number;
  movementsLastMonth: number;
  generatedAt: string;
}

export interface StockTrendPoint {
  day: string; // YYYY-MM-DD en hora de Lima
  units: string;
  value: string;
}

export interface StatusDistributionItem {
  status: StockStatus;
  count: number;
}

export type { MovementRow as MovementListItem } from './movements.schema.js';

export interface AlertListItem {
  id: string;
  level: AlertLevel;
  status: 'OPEN' | 'ACKNOWLEDGED';
  sku: string;
  productName: string;
  quantity: string;
  threshold: string;
  uom: string;
  createdAt: string;
}

export const StockTrendQuerySchema = z
  .object({ days: z.coerce.number().int().min(7).max(90).default(30) })
  .strict();

export const ListLimitQuerySchema = z
  .object({ limit: z.coerce.number().int().min(1).max(50).default(10) })
  .strict();

export const AlertListQuerySchema = z
  .object({
    status: z.enum(['active']).default('active'),
    limit: z.coerce.number().int().min(1).max(50).default(5),
  })
  .strict();
