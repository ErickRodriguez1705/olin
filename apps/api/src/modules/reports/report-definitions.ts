import { UnprocessableEntityException } from '@nestjs/common';
import {
  ADJUSTMENT_REASON_LABELS,
  MOVEMENT_TYPE_LABELS,
  REPORTS,
  type ReportColumn,
  type ReportKind,
  type ReportQuery,
} from '@ik/contracts';
import { LIMA, SqlWhere } from '../../common/util/sql.js';

export interface BuiltReport {
  title: string;
  columns: ReportColumn[];
  /** SELECT completo, ya ordenado. Las columnas numéricas vuelven como NUMERIC (string). */
  sql: string;
  params: unknown[];
  /** Columnas que se suman para la fila de totales. */
  sumKeys: string[];
}

const esc = (s: string) => s.replace(/'/g, "''");
const typeLabelSql = `CASE m.type ${Object.entries(MOVEMENT_TYPE_LABELS)
  .map(([k, v]) => `WHEN '${k}' THEN '${esc(v)}'`)
  .join(' ')} END || COALESCE(' (' || CASE m.adjustment_reason ${Object.entries(ADJUSTMENT_REASON_LABELS)
  .map(([k, v]) => `WHEN '${k}' THEN '${esc(v)}'`)
  .join(' ')} END || ')', '')`;
const localTs = (col: string) => `to_char(${col} AT TIME ZONE '${LIMA}', 'YYYY-MM-DD HH24:MI')`;
const statusLabelSql = (q: string) =>
  `CASE WHEN ${q} = 0 THEN 'Agotado' WHEN ${q} <= p.min_stock THEN 'Crítico' WHEN ${q} <= p.reorder_point THEN 'Bajo' ELSE 'Normal' END`;

function period(w: SqlWhere, q: ReportQuery, col = 'm.occurred_at') {
  if (q.from) w.add(`${col} >= (?::date)::timestamp AT TIME ZONE '${LIMA}'`, q.from);
  if (q.to) w.add(`${col} < (?::date + 1)::timestamp AT TIME ZONE '${LIMA}'`, q.to);
}

const PRODUCT_JOINS = `
  JOIN categories c        ON c.id = p.category_id
  JOIN units_of_measure u  ON u.id = p.uom_id
  LEFT JOIN warehouses w   ON w.is_default
  LEFT JOIN stock_balances b ON b.product_id = p.id AND b.warehouse_id = w.id`;

export function buildReport(kind: ReportKind, q: ReportQuery): BuiltReport {
  const title = REPORTS.find((r) => r.kind === kind)!.title;
  switch (kind) {
    case 'kardex': {
      if (!q.productId) {
        const message = 'Elige un producto para el Kardex valorizado';
        throw new UnprocessableEntityException({ error: 'VALIDATION_FAILED', message, issues: [{ path: 'productId', message }] });
      }
      const w = new SqlWhere().add('m.product_id = ?::uuid', q.productId);
      period(w, q);
      const pid = '$1';
      const opening = q.from
        ? `SELECT 0::bigint AS seq, NULL::text AS "occurredAt", NULL::text AS "movementNo", 'Saldo inicial' AS type,
                  NULL::text AS reference, NULL::numeric AS "inQty", NULL::numeric AS "inCost",
                  NULL::numeric AS "outQty", NULL::numeric AS "outCost",
                  COALESCE(o.balance_after, 0)::numeric(14,3) AS "balanceQty",
                  COALESCE(o.avg_cost_after, 0)::numeric(14,4) AS "avgCost",
                  round(COALESCE(o.balance_after, 0) * COALESCE(o.avg_cost_after, 0), 2) AS "balanceValue"
             FROM (SELECT 1) d
             LEFT JOIN LATERAL (
               SELECT balance_after, avg_cost_after FROM stock_movements
                WHERE product_id = ${pid}::uuid AND occurred_at < ($2::date)::timestamp AT TIME ZONE '${LIMA}'
                ORDER BY seq DESC LIMIT 1) o ON true
           UNION ALL `
        : '';
      return {
        title,
        columns: [
          { key: 'occurredAt', label: 'Fecha', type: 'date' },
          { key: 'movementNo', label: 'Movimiento', type: 'text' },
          { key: 'type', label: 'Tipo', type: 'text' },
          { key: 'reference', label: 'Documento', type: 'text' },
          { key: 'inQty', label: 'Entrada cant.', type: 'qty' },
          { key: 'inCost', label: 'Entrada S/', type: 'money' },
          { key: 'outQty', label: 'Salida cant.', type: 'qty' },
          { key: 'outCost', label: 'Salida S/', type: 'money' },
          { key: 'balanceQty', label: 'Saldo cant.', type: 'qty' },
          { key: 'avgCost', label: 'Costo prom.', type: 'cost' },
          { key: 'balanceValue', label: 'Saldo S/', type: 'money' },
        ],
        sql: `SELECT * FROM (
                ${opening}
                SELECT m.seq, ${localTs('m.occurred_at')} AS "occurredAt", m.movement_no AS "movementNo",
                       ${typeLabelSql} AS type, m.reference_doc AS reference,
                       CASE WHEN m.direction = 1 THEN m.quantity END AS "inQty",
                       CASE WHEN m.direction = 1 THEN round(m.total_cost, 2) END AS "inCost",
                       CASE WHEN m.direction = -1 THEN m.quantity END AS "outQty",
                       CASE WHEN m.direction = -1 THEN round(m.total_cost, 2) END AS "outCost",
                       m.balance_after AS "balanceQty", m.avg_cost_after AS "avgCost",
                       round(m.balance_after * m.avg_cost_after, 2) AS "balanceValue"
                  FROM stock_movements m ${w}
              ) k ORDER BY seq`,
        params: w.params,
        sumKeys: ['inQty', 'inCost', 'outQty', 'outCost'],
      };
    }

    case 'movements': {
      const w = new SqlWhere();
      period(w, q);
      if (q.productId) w.add('m.product_id = ?::uuid', q.productId);
      if (q.categoryId) w.add('p.category_id = ?::uuid', q.categoryId);
      if (q.type) w.add('m.type = ?::movement_type', q.type);
      return {
        title,
        columns: [
          { key: 'occurredAt', label: 'Fecha', type: 'date' },
          { key: 'movementNo', label: 'Movimiento', type: 'text' },
          { key: 'sku', label: 'SKU', type: 'text' },
          { key: 'productName', label: 'Producto', type: 'text' },
          { key: 'type', label: 'Tipo', type: 'text' },
          { key: 'quantity', label: 'Cantidad', type: 'qty' },
          { key: 'uom', label: 'Unidad', type: 'text' },
          { key: 'unitCost', label: 'Costo unit.', type: 'cost' },
          { key: 'totalCost', label: 'Total S/ (+/-)', type: 'money' },
          { key: 'balanceAfter', label: 'Saldo', type: 'qty' },
          { key: 'userName', label: 'Usuario', type: 'text' },
          { key: 'reference', label: 'Documento', type: 'text' },
          { key: 'reason', label: 'Motivo', type: 'text' },
        ],
        sql: `SELECT ${localTs('m.occurred_at')} AS "occurredAt", m.movement_no AS "movementNo", p.sku, p.name AS "productName",
                     ${typeLabelSql} AS type, (m.quantity * m.direction)::numeric(14,3) AS quantity, u.code AS uom,
                     m.unit_cost AS "unitCost", round(m.total_cost * m.direction, 2) AS "totalCost",
                     m.balance_after AS "balanceAfter", us.full_name AS "userName",
                     m.reference_doc AS reference, m.reason
                FROM stock_movements m
                JOIN products p         ON p.id = m.product_id
                JOIN units_of_measure u ON u.id = p.uom_id
                JOIN users us           ON us.id = m.created_by
                ${w}
               ORDER BY m.occurred_at, m.seq`,
        params: w.params,
        sumKeys: ['totalCost'],
      };
    }

    case 'waste': {
      const w = new SqlWhere().add(`m.type = 'WASTE'`);
      period(w, q);
      if (q.categoryId) w.add('p.category_id = ?::uuid', q.categoryId);
      return {
        title,
        columns: [
          { key: 'sku', label: 'SKU', type: 'text' },
          { key: 'productName', label: 'Producto', type: 'text' },
          { key: 'categoryName', label: 'Categoría', type: 'text' },
          { key: 'events', label: 'Registros', type: 'int' },
          { key: 'quantity', label: 'Cantidad', type: 'qty' },
          { key: 'uom', label: 'Unidad', type: 'text' },
          { key: 'cost', label: 'Costo perdido S/', type: 'money' },
          { key: 'lastAt', label: 'Última merma', type: 'date' },
        ],
        sql: `SELECT p.sku, p.name AS "productName", c.name AS "categoryName", count(*)::int AS events,
                     sum(m.quantity)::numeric(14,3) AS quantity, u.code AS uom, round(sum(m.total_cost), 2) AS cost,
                     ${localTs('max(m.occurred_at)')} AS "lastAt"
                FROM stock_movements m
                JOIN products p         ON p.id = m.product_id
                JOIN categories c       ON c.id = p.category_id
                JOIN units_of_measure u ON u.id = p.uom_id
                ${w}
               GROUP BY p.id, p.sku, p.name, c.name, u.code
               ORDER BY sum(m.total_cost) DESC, p.sku`,
        params: w.params,
        sumKeys: ['events', 'cost'],
      };
    }

    case 'below-min': {
      const w = new SqlWhere().add('p.is_active').add('COALESCE(b.quantity, 0) <= p.reorder_point');
      if (q.categoryId) w.add('p.category_id = ?::uuid', q.categoryId);
      const qty = 'COALESCE(b.quantity, 0)';
      return {
        title,
        columns: [
          { key: 'status', label: 'Estado', type: 'text' },
          { key: 'sku', label: 'SKU', type: 'text' },
          { key: 'productName', label: 'Producto', type: 'text' },
          { key: 'categoryName', label: 'Categoría', type: 'text' },
          { key: 'quantity', label: 'Stock', type: 'qty' },
          { key: 'minStock', label: 'Mínimo', type: 'qty' },
          { key: 'reorderPoint', label: 'Punto de reorden', type: 'qty' },
          { key: 'shortfall', label: 'Falta para reorden', type: 'qty' },
          { key: 'uom', label: 'Unidad', type: 'text' },
          { key: 'avgCost', label: 'Costo ref.', type: 'cost' },
          { key: 'shortfallValue', label: 'Reposición estimada S/', type: 'money' },
        ],
        sql: `SELECT ${statusLabelSql(qty)} AS status, p.sku, p.name AS "productName", c.name AS "categoryName",
                     ${qty}::numeric(14,3) AS quantity, p.min_stock AS "minStock", p.reorder_point AS "reorderPoint",
                     (p.reorder_point - ${qty})::numeric(14,3) AS shortfall, u.code AS uom,
                     lc.cost::numeric(14,4) AS "avgCost",
                     round((p.reorder_point - ${qty}) * lc.cost, 2) AS "shortfallValue"
                FROM products p ${PRODUCT_JOINS}
                -- sin stock el promedio queda en 0: se usa el último costo de ingreso para estimar
                LEFT JOIN LATERAL (
                  SELECT COALESCE(NULLIF(b.avg_cost, 0),
                                  (SELECT m.unit_cost FROM stock_movements m
                                    WHERE m.product_id = p.id AND m.type = 'IN' ORDER BY m.seq DESC LIMIT 1), 0) AS cost
                ) lc ON true
                ${w}
               ORDER BY CASE WHEN ${qty} = 0 THEN 0 WHEN ${qty} <= p.min_stock THEN 1 ELSE 2 END,
                        (${qty} / NULLIF(p.reorder_point, 0)) NULLS FIRST, p.sku`,
        params: w.params,
        sumKeys: ['shortfallValue'],
      };
    }

    case 'valuation': {
      const w = new SqlWhere().add('p.is_active');
      if (q.categoryId) w.add('p.category_id = ?::uuid', q.categoryId);
      return {
        title,
        columns: [
          { key: 'sku', label: 'SKU', type: 'text' },
          { key: 'productName', label: 'Producto', type: 'text' },
          { key: 'categoryName', label: 'Categoría', type: 'text' },
          { key: 'quantity', label: 'Stock', type: 'qty' },
          { key: 'uom', label: 'Unidad', type: 'text' },
          { key: 'avgCost', label: 'Costo prom.', type: 'cost' },
          { key: 'value', label: 'Valor S/', type: 'money' },
          { key: 'share', label: '% del total', type: 'money' },
        ],
        sql: `SELECT p.sku, p.name AS "productName", c.name AS "categoryName",
                     COALESCE(b.quantity, 0)::numeric(14,3) AS quantity, u.code AS uom,
                     COALESCE(b.avg_cost, 0)::numeric(14,4) AS "avgCost",
                     round(COALESCE(b.quantity, 0) * COALESCE(b.avg_cost, 0), 2) AS value,
                     round(100 * COALESCE(b.quantity, 0) * COALESCE(b.avg_cost, 0)
                           / NULLIF(sum(COALESCE(b.quantity, 0) * COALESCE(b.avg_cost, 0)) OVER (), 0), 2) AS share
                FROM products p ${PRODUCT_JOINS}
                ${w}
               ORDER BY COALESCE(b.quantity, 0) * COALESCE(b.avg_cost, 0) DESC, p.sku`,
        params: w.params,
        sumKeys: ['value'],
      };
    }
  }
}
