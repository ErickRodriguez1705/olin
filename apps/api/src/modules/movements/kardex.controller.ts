import { Controller, Get, NotFoundException, Param, Query } from '@nestjs/common';
import { KardexQuerySchema, type KardexLine, type KardexPage, type ProductStockHeader } from '@ik/contracts';
import { Can } from '../../common/decorators/can.decorator.js';
import { UuidParam } from '../../common/pipes/uuid-param.pipe.js';
import { ZodPipe } from '../../common/pipes/zod.pipe.js';
import { LIMA, SqlWhere } from '../../common/util/sql.js';
import { DbService } from '../../database/db.service.js';

/** SQL del encabezado de stock de un producto, reutilizado por productos y reportes. */
export const PRODUCT_STOCK_HEADER = `
  SELECT p.id, p.sku, p.name, u.code AS uom, u.decimals AS "uomDecimals",
         COALESCE(b.quantity, 0.000)::text AS quantity, COALESCE(b.avg_cost, 0.0000)::text AS "avgCost",
         round(COALESCE(b.quantity, 0) * COALESCE(b.avg_cost, 0), 2)::text AS "stockValue",
         p.min_stock::text AS "minStock", p.reorder_point::text AS "reorderPoint",
         CASE WHEN COALESCE(b.quantity, 0) = 0 THEN 'OUT_OF_STOCK'
              WHEN COALESCE(b.quantity, 0) <= p.min_stock THEN 'CRITICAL'
              WHEN COALESCE(b.quantity, 0) <= p.reorder_point THEN 'LOW'
              ELSE 'NORMAL' END AS status,
         p.is_active AS "isActive"
    FROM products p
    JOIN units_of_measure u ON u.id = p.uom_id
    LEFT JOIN warehouses w  ON w.is_default
    LEFT JOIN stock_balances b ON b.product_id = p.id AND b.warehouse_id = w.id`;

@Controller('kardex')
export class KardexController {
  constructor(private readonly db: DbService) {}

  /** Kardex de un producto: saldo y costo promedio después de cada movimiento, del más nuevo al más antiguo. */
  @Can('movement.view')
  @Get(':productId')
  async kardex(
    @Param('productId', UuidParam) productId: string,
    @Query(new ZodPipe(KardexQuerySchema)) q: { limit: number; cursor?: string; from?: string; to?: string },
  ): Promise<KardexPage> {
    const product = await this.db.one<ProductStockHeader>(`${PRODUCT_STOCK_HEADER} WHERE p.id = $1`, [productId]);
    if (!product) throw new NotFoundException({ error: 'NOT_FOUND', message: 'El producto no existe' });

    const w = new SqlWhere().add('m.product_id = ?::uuid', productId);
    if (q.cursor) w.add('m.seq < ?::bigint', q.cursor);
    if (q.from) w.add(`m.occurred_at >= (?::date)::timestamp AT TIME ZONE '${LIMA}'`, q.from);
    if (q.to) w.add(`m.occurred_at < (?::date + 1)::timestamp AT TIME ZONE '${LIMA}'`, q.to);
    const limit = w.param(q.limit + 1);

    const rows = await this.db.query<KardexLine & { seq: string }>(
      `SELECT m.id, m.movement_no AS "movementNo", m.occurred_at AS "occurredAt", m.type, m.direction,
              m.quantity::text AS quantity, m.unit_cost::text AS "unitCost", m.total_cost::text AS "totalCost",
              m.balance_after::text AS "balanceAfter", m.avg_cost_after::text AS "avgCostAfter",
              m.reference_doc AS reference, us.full_name AS "userName",
              m.adjustment_reason AS "adjustmentReason", m.seq::text AS seq
         FROM stock_movements m
         JOIN users us ON us.id = m.created_by
         ${w}
        ORDER BY m.seq DESC
        LIMIT ${limit}`,
      w.params,
    );
    const hasMore = rows.length > q.limit;
    const items = rows.slice(0, q.limit);
    return {
      product,
      items: items.map(({ seq: _s, ...r }) => r),
      nextCursor: hasMore ? items[items.length - 1]!.seq : null,
    };
  }
}
