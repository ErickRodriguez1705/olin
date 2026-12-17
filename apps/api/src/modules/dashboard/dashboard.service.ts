import { Inject, Injectable } from '@nestjs/common';
import type { DashboardKpis, StatusDistributionItem, StockTrendPoint } from '@ik/contracts';
import { ENV, type Env } from '../../config/env.js';
import { DbService } from '../../database/db.service.js';

@Injectable()
export class DashboardService {
  constructor(
    private readonly db: DbService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async kpis(): Promise<DashboardKpis> {
    const row = await this.db.one<{
      total_skus: number;
      total_units: string;
      active_alerts: number;
      critical_alerts: number;
      this_month: number;
      last_month: number;
    }>(
      `WITH bounds AS (
         SELECT date_trunc('month', now() AT TIME ZONE $1) AT TIME ZONE $1                        AS this_start,
                (date_trunc('month', now() AT TIME ZONE $1) - interval '1 month') AT TIME ZONE $1 AS last_start
       )
       SELECT
         (SELECT count(*)::int FROM products WHERE is_active)                                        AS total_skus,
         (SELECT COALESCE(sum(b.quantity), 0)::text
            FROM stock_balances b JOIN products p ON p.id = b.product_id WHERE p.is_active)          AS total_units,
         (SELECT count(*)::int FROM stock_alerts WHERE status <> 'RESOLVED')                         AS active_alerts,
         (SELECT count(*)::int FROM stock_alerts
           WHERE status <> 'RESOLVED' AND level IN ('OUT_OF_STOCK', 'CRITICAL'))                     AS critical_alerts,
         (SELECT count(*)::int FROM stock_movements, bounds WHERE occurred_at >= this_start)         AS this_month,
         (SELECT count(*)::int FROM stock_movements, bounds
           WHERE occurred_at >= last_start AND occurred_at < this_start)                             AS last_month`,
      [this.env.TZ_BUSINESS],
    );
    return {
      totalSkus: row!.total_skus,
      totalUnits: row!.total_units,
      activeAlerts: row!.active_alerts,
      criticalAlerts: row!.critical_alerts,
      movementsThisMonth: row!.this_month,
      movementsLastMonth: row!.last_month,
      generatedAt: new Date().toISOString(),
    };
  }

  /** Cierre diario de los últimos N días (snapshots) más el saldo vivo de hoy. */
  async stockTrend(days: number): Promise<StockTrendPoint[]> {
    const rows = await this.db.query<{ day: string; units: string; value: string }>(
      `WITH today AS (SELECT (now() AT TIME ZONE $1)::date AS d),
       days AS (
         SELECT generate_series(d - ($2::int - 1), d - 1, interval '1 day')::date AS day FROM today
       ),
       past AS (
         SELECT days.day,
                COALESCE(sum(s.quantity), 0)    AS units,
                COALESCE(sum(s.stock_value), 0) AS value
           FROM days LEFT JOIN stock_daily_snapshots s ON s.snapshot_date = days.day
          GROUP BY days.day
       ),
       live AS (
         SELECT (SELECT d FROM today) AS day,
                COALESCE(sum(b.quantity), 0)              AS units,
                COALESCE(sum(b.quantity * b.avg_cost), 0) AS value
           FROM stock_balances b
       )
       SELECT to_char(day, 'YYYY-MM-DD') AS day, units::text, round(value, 2)::text AS value
         FROM (SELECT * FROM past UNION ALL SELECT * FROM live) t
        ORDER BY day`,
      [this.env.TZ_BUSINESS, days],
    );
    return rows;
  }

  async statusDistribution(): Promise<StatusDistributionItem[]> {
    const rows = await this.db.query<StatusDistributionItem>(
      `SELECT s.status, COALESCE(c.count, 0)::int AS count
         FROM unnest(ARRAY['NORMAL', 'LOW', 'CRITICAL', 'OUT_OF_STOCK']) WITH ORDINALITY AS s(status, ord)
         LEFT JOIN (SELECT stock_status, count(*) FROM v_product_stock_status GROUP BY stock_status) c
                ON c.stock_status = s.status
        ORDER BY s.ord`,
    );
    return rows;
  }
}
