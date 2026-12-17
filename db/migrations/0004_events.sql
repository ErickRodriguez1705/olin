-- 0004 · Eventos en vivo: avisa a la API cada vez que el Kardex cambia.
-- pg_notify se entrega al confirmar la transacción, así nadie ve un cambio que luego se revierte.

CREATE FUNCTION fn_notify_stock_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('stock_changed',
    json_build_object('kind', 'movement', 'productId', NEW.product_id, 'movementId', NEW.id)::text);
  RETURN NULL;
END $$;

CREATE TRIGGER trg_stock_movements_notify
  AFTER INSERT ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION fn_notify_stock_changed();

-- Alertas: avisa cuando una alerta se abre, cambia de nivel o de estado.
CREATE FUNCTION fn_notify_alert_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.level = OLD.level AND NEW.status = OLD.status THEN
    RETURN NULL;
  END IF;
  PERFORM pg_notify('stock_changed',
    json_build_object('kind', 'alert', 'productId', NEW.product_id, 'alertId', NEW.id,
                      'level', NEW.level, 'status', NEW.status,
                      'isNew', TG_OP = 'INSERT')::text);
  RETURN NULL;
END $$;

CREATE TRIGGER trg_stock_alerts_notify
  AFTER INSERT OR UPDATE ON stock_alerts
  FOR EACH ROW EXECUTE FUNCTION fn_notify_alert_changed();

-- Recalcula la alerta de un producto sin movimiento de por medio: al cambiar su stock mínimo
-- o punto de reorden, o al desactivarlo (un producto inactivo no genera alertas).
CREATE FUNCTION fn_refresh_product_alerts(p_product_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_product products%ROWTYPE;
  r         record;
  v_level   alert_level;
BEGIN
  SELECT * INTO v_product FROM products WHERE id = p_product_id;
  IF NOT FOUND THEN RETURN; END IF;

  FOR r IN
    SELECT w.id AS warehouse_id, COALESCE(b.quantity, 0) AS quantity
      FROM warehouses w
      LEFT JOIN stock_balances b ON b.warehouse_id = w.id AND b.product_id = p_product_id
     WHERE w.is_default OR b.product_id IS NOT NULL
  LOOP
    v_level := CASE
                 WHEN NOT v_product.is_active                 THEN NULL
                 WHEN r.quantity = 0                          THEN 'OUT_OF_STOCK'
                 WHEN r.quantity <= v_product.min_stock       THEN 'CRITICAL'
                 WHEN r.quantity <= v_product.reorder_point   THEN 'LOW'
               END;
    IF v_level IS NULL THEN
      UPDATE stock_alerts SET status = 'RESOLVED', resolved_at = now(), updated_at = now()
       WHERE product_id = p_product_id AND warehouse_id = r.warehouse_id AND status <> 'RESOLVED';
    ELSE
      INSERT INTO stock_alerts (product_id, warehouse_id, level, quantity_at_trigger, threshold)
      VALUES (p_product_id, r.warehouse_id, v_level, r.quantity,
              CASE WHEN v_level = 'LOW' THEN v_product.reorder_point ELSE v_product.min_stock END)
      ON CONFLICT (product_id, warehouse_id) WHERE status <> 'RESOLVED'
      DO UPDATE SET level = EXCLUDED.level,
                    quantity_at_trigger = EXCLUDED.quantity_at_trigger,
                    threshold = EXCLUDED.threshold,
                    status = CASE WHEN EXCLUDED.level < stock_alerts.level THEN 'OPEN' ELSE stock_alerts.status END,
                    updated_at = now();
    END IF;
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION fn_refresh_product_alerts FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fn_refresh_product_alerts TO app_rw;
