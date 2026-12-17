/** Fila de producto con su saldo en el almacén principal y su estado de stock. */
export const PRODUCT_BASE = `
  SELECT p.id, p.sku, p.name, c.name AS "categoryName", u.code AS uom, u.decimals AS "uomDecimals",
         COALESCE(b.quantity, 0) AS qty_n,
         COALESCE(b.quantity, 0.000)::text AS quantity, COALESCE(b.avg_cost, 0.0000)::text AS "avgCost",
         round(COALESCE(b.quantity, 0) * COALESCE(b.avg_cost, 0), 2)::text AS "stockValue",
         p.min_stock::text AS "minStock", p.reorder_point::text AS "reorderPoint",
         CASE WHEN COALESCE(b.quantity, 0) = 0 THEN 'OUT_OF_STOCK'
              WHEN COALESCE(b.quantity, 0) <= p.min_stock THEN 'CRITICAL'
              WHEN COALESCE(b.quantity, 0) <= p.reorder_point THEN 'LOW'
              ELSE 'NORMAL' END AS status,
         p.is_active AS "isActive", p.updated_at AS "updatedAt",
         p.category_id, p.uom_id
    FROM products p
    JOIN categories c        ON c.id = p.category_id
    JOIN units_of_measure u  ON u.id = p.uom_id
    LEFT JOIN warehouses w   ON w.is_default
    LEFT JOIN stock_balances b ON b.product_id = p.id AND b.warehouse_id = w.id`;

export const SORT_SQL: Record<string, string> = {
  sku: 'upper(x.sku)',
  name: 'lower(x.name)',
  quantity: 'x.qty_n',
  status: "CASE x.status WHEN 'OUT_OF_STOCK' THEN 0 WHEN 'CRITICAL' THEN 1 WHEN 'LOW' THEN 2 ELSE 3 END",
  updated: 'x."updatedAt"',
};

/** Quita las columnas internas antes de responder. */
export function cleanProduct<T extends Record<string, unknown>>(row: T) {
  const { qty_n: _q, category_id: _c, uom_id: _u, total: _t, ...rest } = row;
  return rest;
}

/** Columnas que se guardan en la auditoría (antes / después). */
export const AUDIT_COLUMNS = `id, sku, name, description, category_id AS "categoryId", uom_id AS "uomId",
  min_stock::text AS "minStock", reorder_point::text AS "reorderPoint", is_active AS "isActive", version`;
