/** Columnas comunes de un movimiento con su producto, unidad y usuario. */
export const MOVEMENT_ROW_SELECT = `
  SELECT m.id, m.movement_no AS "movementNo", m.occurred_at AS "occurredAt", m.type, m.direction,
         m.quantity::text AS quantity, m.balance_after::text AS "balanceAfter", m.product_id AS "productId",
         p.sku, p.name AS "productName", u.code AS uom, us.full_name AS "userName",
         m.reference_doc AS reference, m.adjustment_reason AS "adjustmentReason",
         m.corrects_movement_id AS "correctsMovementId", m.seq::text AS seq
    FROM stock_movements m
    JOIN products p          ON p.id = m.product_id
    JOIN units_of_measure u  ON u.id = p.uom_id
    JOIN users us            ON us.id = m.created_by`;

/** Quita la columna interna seq antes de responder. */
export function stripSeq<T extends { seq?: string }>(row: T): Omit<T, 'seq'> {
  const { seq: _seq, ...rest } = row;
  return rest;
}
