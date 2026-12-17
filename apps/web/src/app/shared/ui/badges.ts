import type { AdjustmentReason, AlertLevel, AlertStatus, MovementType, StockStatus } from '@ik/contracts';

/** Etiqueta y color de cada estado. Un solo lugar para que todas las pantallas digan lo mismo. */
export const TYPE_BADGE: Record<MovementType, { label: string; badge: string }> = {
  IN: { label: 'Ingreso', badge: 'badge-ok' },
  OUT: { label: 'Salida', badge: 'badge-info' },
  WASTE: { label: 'Merma', badge: 'badge-warn' },
  ADJUSTMENT: { label: 'Ajuste', badge: 'badge-neutral' },
};

export const STATUS_BADGE: Record<StockStatus, { label: string; badge: string }> = {
  NORMAL: { label: 'Normal', badge: 'badge-ok' },
  LOW: { label: 'Bajo', badge: 'badge-warn' },
  CRITICAL: { label: 'Crítico', badge: 'badge-danger' },
  OUT_OF_STOCK: { label: 'Agotado', badge: 'badge-danger' },
};

export const LEVEL_BADGE: Record<AlertLevel, { label: string; badge: string }> = {
  OUT_OF_STOCK: { label: 'Agotado', badge: 'badge-danger' },
  CRITICAL: { label: 'Crítico', badge: 'badge-danger' },
  LOW: { label: 'Bajo', badge: 'badge-warn' },
};

export const ALERT_STATUS_BADGE: Record<AlertStatus, { label: string; badge: string }> = {
  OPEN: { label: 'Abierta', badge: 'badge-danger' },
  ACKNOWLEDGED: { label: 'Reconocida', badge: 'badge-info' },
  RESOLVED: { label: 'Resuelta', badge: 'badge-neutral' },
};

export const REASON_LABEL: Record<AdjustmentReason, string> = {
  REVERSAL: 'Anulación',
  CORRECTION: 'Corrección',
  PHYSICAL_COUNT: 'Conteo físico',
  OTHER: 'Otro',
};
