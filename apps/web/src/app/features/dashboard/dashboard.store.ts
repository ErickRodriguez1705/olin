import { httpResource } from '@angular/common/http';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { auditTime } from 'rxjs';
import { LiveEvents } from '../../core/events/live-events';
import type {
  AlertListItem,
  DashboardKpis,
  MovementListItem,
  StatusDistributionItem,
  StockTrendPoint,
} from '@ik/contracts';

export const RECENT_MOVEMENTS = 8;
export const ACTIVE_ALERTS = 5;
const REFRESH_MS = 30_000;

/**
 * Cada widget tiene su propio recurso: carga, error y reintento independientes,
 * así un widget lento o caído no bloquea a los demás.
 * Al refrescar se conserva el dato anterior (no vuelve a mostrar skeleton).
 */
@Injectable()
export class DashboardStore {
  readonly kpis = httpResource<DashboardKpis>(() => '/api/dashboard/kpis');
  readonly trend = httpResource<StockTrendPoint[]>(() => '/api/dashboard/stock-trend?days=30');
  readonly distribution = httpResource<StatusDistributionItem[]>(() => '/api/dashboard/status-distribution');
  readonly movements = httpResource<MovementListItem[]>(() => `/api/movements/recent?limit=${RECENT_MOVEMENTS}`);
  readonly alerts = httpResource<AlertListItem[]>(() => `/api/alerts?status=active&limit=${ACTIVE_ALERTS}`);

  constructor() {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      this.kpis.reload();
      this.distribution.reload();
      this.movements.reload();
      this.alerts.reload();
    };
    // Con canal en vivo se refresca al instante; el intervalo queda como respaldo.
    inject(LiveEvents)
      .events$.pipe(auditTime(800), takeUntilDestroyed())
      .subscribe(() => {
        refresh();
        this.trend.reload();
      });
    const timer = setInterval(refresh, REFRESH_MS);
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    });
  }
}
