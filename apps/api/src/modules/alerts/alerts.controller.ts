import { Controller, Get, HttpCode, HttpException, NotFoundException, Param, Post, Query, Req } from '@nestjs/common';
import {
  AlertInboxQuerySchema,
  AlertListQuerySchema,
  type AlertInboxItem,
  type AlertInboxQuery,
  type AlertListItem,
  type AlertSummary,
  type OffsetPage,
} from '@ik/contracts';
import type { Request } from 'express';
import { Can } from '../../common/decorators/can.decorator.js';
import { UuidParam } from '../../common/pipes/uuid-param.pipe.js';
import { ZodPipe } from '../../common/pipes/zod.pipe.js';
import { likePattern, SqlWhere } from '../../common/util/sql.js';
import { DbService } from '../../database/db.service.js';
import { AuditService } from '../audit/audit.service.js';

const LEVEL_RANK = `CASE a.level WHEN 'OUT_OF_STOCK' THEN 0 WHEN 'CRITICAL' THEN 1 ELSE 2 END`;

const INBOX_SELECT = `
  SELECT a.id, a.level, a.status, a.product_id AS "productId", p.sku, p.name AS "productName", u.code AS uom,
         COALESCE(b.quantity, 0.000)::text AS quantity, a.quantity_at_trigger::text AS "quantityAtTrigger",
         a.threshold::text AS threshold, p.min_stock::text AS "minStock", p.reorder_point::text AS "reorderPoint",
         a.created_at AS "createdAt", a.updated_at AS "updatedAt",
         a.acknowledged_at AS "acknowledgedAt", ack.full_name AS "acknowledgedByName", a.resolved_at AS "resolvedAt"
    FROM stock_alerts a
    JOIN products p         ON p.id = a.product_id
    JOIN units_of_measure u ON u.id = p.uom_id
    LEFT JOIN stock_balances b ON b.product_id = a.product_id AND b.warehouse_id = a.warehouse_id
    LEFT JOIN users ack     ON ack.id = a.acknowledged_by`;

@Controller('alerts')
export class AlertsController {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  /** Alertas activas, de la más urgente a la menos urgente (panel del Dashboard). */
  @Can('alert.view')
  @Get()
  active(@Query(new ZodPipe(AlertListQuerySchema)) q: { limit: number }): Promise<AlertListItem[]> {
    return this.db.query<AlertListItem>(
      `SELECT a.id, a.level, a.status, p.sku, p.name AS "productName",
              COALESCE(b.quantity, 0.000)::text AS quantity, a.threshold::text AS threshold,
              u.code AS uom, a.created_at AS "createdAt"
         FROM stock_alerts a
         JOIN products p         ON p.id = a.product_id
         JOIN units_of_measure u ON u.id = p.uom_id
         LEFT JOIN stock_balances b ON b.product_id = a.product_id AND b.warehouse_id = a.warehouse_id
        WHERE a.status <> 'RESOLVED'
        ORDER BY ${LEVEL_RANK}, a.created_at ASC
        LIMIT $1`,
      [q.limit],
    );
  }

  /** Bandeja de alertas con filtros. Activas: abiertas primero, luego por urgencia y antigüedad. */
  @Can('alert.view')
  @Get('inbox')
  async inbox(@Query(new ZodPipe(AlertInboxQuerySchema)) q: AlertInboxQuery): Promise<OffsetPage<AlertInboxItem>> {
    const w = new SqlWhere();
    if (q.view === 'active') w.add(`a.status <> 'RESOLVED'`);
    else w.add('a.status = ?::alert_status', q.view);
    if (q.level) w.add('a.level = ?::alert_level', q.level);
    if (q.productId) w.add('a.product_id = ?::uuid', q.productId);
    if (q.q) w.add('(p.sku ILIKE ? OR p.name ILIKE ?)', likePattern(q.q), likePattern(q.q));
    const order =
      q.view === 'RESOLVED'
        ? 'a.resolved_at DESC'
        : `CASE a.status WHEN 'OPEN' THEN 0 ELSE 1 END, ${LEVEL_RANK}, a.created_at ASC`;
    const limit = w.param(q.pageSize);
    const offset = w.param((q.page - 1) * q.pageSize);
    const rows = await this.db.query<AlertInboxItem & { total: number }>(
      `SELECT x.*, count(*) OVER ()::int AS total FROM (${INBOX_SELECT} ${w} ORDER BY ${order}) x LIMIT ${limit} OFFSET ${offset}`,
      w.params,
    );
    return {
      items: rows.map(({ total: _t, ...r }) => r),
      total: rows[0]?.total ?? 0,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  /** Conteos para el contador de la barra superior y las pestañas de la bandeja. */
  @Can('alert.view')
  @Get('summary')
  async summary(): Promise<AlertSummary> {
    const row = await this.db.one<AlertSummary>(
      `SELECT count(*)::int AS active,
              count(*) FILTER (WHERE status = 'OPEN')::int AS open,
              count(*) FILTER (WHERE level = 'OUT_OF_STOCK')::int AS "outOfStock",
              count(*) FILTER (WHERE level = 'CRITICAL')::int AS critical,
              count(*) FILTER (WHERE level = 'LOW')::int AS low
         FROM stock_alerts WHERE status <> 'RESOLVED'`,
    );
    return row ?? { active: 0, open: 0, outOfStock: 0, critical: 0, low: 0 };
  }

  @Can('alert.view')
  @Get(':id')
  async detail(@Param('id', UuidParam) id: string): Promise<AlertInboxItem> {
    const row = await this.db.one<AlertInboxItem>(`${INBOX_SELECT} WHERE a.id = $1`, [id]);
    if (!row) throw new NotFoundException({ error: 'NOT_FOUND', message: 'La alerta no existe' });
    return row;
  }

  /**
   * Reconocer = "ya lo vi y me encargo". No cambia el stock; la alerta se resuelve sola
   * cuando un ingreso deja el saldo sobre el punto de reorden. Si empeora, vuelve a abrirse.
   */
  @Can('alert.acknowledge')
  @Post(':id/acknowledge')
  @HttpCode(200)
  async acknowledge(@Param('id', UuidParam) id: string, @Req() req: Request): Promise<AlertInboxItem> {
    await this.db.tx(async (client) => {
      const res = await client.query<{ id: string; status: string; level: string }>(
        'SELECT id, status, level FROM stock_alerts WHERE id = $1 FOR UPDATE',
        [id],
      );
      const before = res.rows[0];
      if (!before) throw new NotFoundException({ error: 'NOT_FOUND', message: 'La alerta no existe' });
      if (before.status === 'RESOLVED') {
        throw new HttpException({ error: 'ALREADY_RESOLVED', message: 'La alerta ya se resolvió con un ingreso' }, 409);
      }
      if (before.status === 'ACKNOWLEDGED') return; // idempotente
      await client.query(
        `UPDATE stock_alerts SET status = 'ACKNOWLEDGED', acknowledged_by = $2, acknowledged_at = now(), updated_at = now()
          WHERE id = $1`,
        [id, req.user!.id],
      );
      await this.audit.log(
        req,
        { action: 'alert.acknowledge', entityType: 'stock_alert', entityId: id, before, after: { ...before, status: 'ACKNOWLEDGED' } },
        client,
      );
    });
    return this.detail(id);
  }
}
