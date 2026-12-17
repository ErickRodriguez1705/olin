-- 0002_kardex.sql · inmutabilidad, registro atómico de movimientos y permisos

-- 1. Tablas de solo inserción
CREATE FUNCTION fn_forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% es de solo inserción: registre un ajuste vinculado', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END $$;

CREATE TRIGGER trg_movements_immutable BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION fn_forbid_mutation();
CREATE TRIGGER trg_movements_no_truncate BEFORE TRUNCATE ON stock_movements
  FOR EACH STATEMENT EXECUTE FUNCTION fn_forbid_mutation();
CREATE TRIGGER trg_audit_immutable BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION fn_forbid_mutation();
CREATE TRIGGER trg_audit_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION fn_forbid_mutation();

-- 2. Única puerta de escritura del Kardex
CREATE FUNCTION fn_register_movement(
  p_product_id         uuid,
  p_warehouse_id       uuid,
  p_type               movement_type,
  p_direction          smallint,            -- solo cuenta para ADJUSTMENT
  p_quantity           numeric,
  p_unit_cost          numeric,             -- solo cuenta para IN; las salidas usan el costo promedio
  p_user_id            uuid,
  p_reason             text      DEFAULT NULL,
  p_reference_doc      text      DEFAULT NULL,
  p_adjustment_reason  adjustment_reason DEFAULT NULL,
  p_corrects_id        uuid      DEFAULT NULL,
  p_idempotency_key    uuid      DEFAULT NULL,
  p_occurred_at        timestamptz DEFAULT now(),
  p_ip                 inet      DEFAULT NULL,
  p_request_id         uuid      DEFAULT NULL
) RETURNS stock_movements
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user      users%ROWTYPE;
  v_product   products%ROWTYPE;
  v_balance   stock_balances%ROWTYPE;
  v_original  stock_movements%ROWTYPE;
  v_mov       stock_movements%ROWTYPE;
  v_dir       smallint;
  v_cost      numeric(14,4);
  v_new_qty   numeric(14,3);
  v_new_avg   numeric(14,4);
  v_level     alert_level;
  v_threshold numeric(14,3);
BEGIN
  -- Idempotencia: si la clave ya existe, se devuelve el movimiento original
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_mov FROM stock_movements WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN RETURN v_mov; END IF;
  END IF;

  -- Rol (defensa en profundidad: el backend ya lo verificó)
  SELECT * INTO v_user FROM users WHERE id = p_user_id AND is_active;
  IF NOT FOUND OR v_user.role NOT IN ('ADMIN', 'OPERATOR') THEN
    RAISE EXCEPTION 'Usuario sin permiso para registrar movimientos' USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Producto activo; FOR SHARE impide que lo desactiven a mitad de la operación
  SELECT * INTO v_product FROM products WHERE id = p_product_id FOR SHARE;
  IF NOT FOUND OR NOT v_product.is_active THEN
    RAISE EXCEPTION 'Producto inexistente o inactivo' USING ERRCODE = 'P0002';
  END IF;

  -- Sentido según el tipo
  v_dir := CASE p_type WHEN 'IN' THEN 1 WHEN 'OUT' THEN -1 WHEN 'WASTE' THEN -1 ELSE p_direction END;
  IF v_dir IS NULL OR v_dir NOT IN (-1, 1) THEN
    RAISE EXCEPTION 'Un ajuste debe indicar sentido +1 o -1' USING ERRCODE = 'check_violation';
  END IF;

  -- Corrección vinculada: el original debe existir, ser del mismo producto y almacén
  IF p_corrects_id IS NOT NULL THEN
    SELECT * INTO v_original FROM stock_movements WHERE id = p_corrects_id;
    IF NOT FOUND OR v_original.product_id <> p_product_id OR v_original.warehouse_id <> p_warehouse_id THEN
      RAISE EXCEPTION 'El movimiento a corregir no corresponde a este producto y almacén' USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF p_adjustment_reason = 'REVERSAL'
       AND (p_quantity <> v_original.quantity OR v_dir <> -v_original.direction) THEN
      RAISE EXCEPTION 'Una anulación debe revertir exactamente la cantidad y el sentido del original' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Garantiza la fila de saldo y la bloquea: los movimientos del mismo producto y almacén se ejecutan en fila
  INSERT INTO stock_balances (product_id, warehouse_id) VALUES (p_product_id, p_warehouse_id)
    ON CONFLICT DO NOTHING;
  SELECT * INTO v_balance FROM stock_balances
    WHERE product_id = p_product_id AND warehouse_id = p_warehouse_id
    FOR UPDATE;

  v_new_qty := v_balance.quantity + v_dir * p_quantity;
  IF v_new_qty < 0 THEN
    RAISE EXCEPTION 'Stock insuficiente: disponible %, solicitado %', v_balance.quantity, p_quantity
      USING ERRCODE = 'check_violation', HINT = 'INSUFFICIENT_STOCK';
  END IF;

  -- Costo promedio ponderado
  IF v_dir = 1 THEN
    v_cost := CASE
                WHEN p_type = 'IN' THEN p_unit_cost
                WHEN p_corrects_id IS NOT NULL AND v_original.direction = -1 THEN v_original.unit_cost
                ELSE v_balance.avg_cost
              END;
    IF v_cost IS NULL OR v_cost < 0 THEN
      RAISE EXCEPTION 'Costo unitario requerido para ingresos' USING ERRCODE = 'check_violation';
    END IF;
    v_new_avg := round((v_balance.quantity * v_balance.avg_cost + p_quantity * v_cost) / v_new_qty, 4);
  ELSE
    v_cost    := v_balance.avg_cost;
    v_new_avg := CASE WHEN v_new_qty = 0 THEN 0 ELSE v_balance.avg_cost END;
  END IF;

  INSERT INTO stock_movements (product_id, warehouse_id, type, direction, quantity, unit_cost,
                               balance_after, avg_cost_after, adjustment_reason, corrects_movement_id,
                               reason, reference_doc, occurred_at, created_by, idempotency_key)
  VALUES (p_product_id, p_warehouse_id, p_type, v_dir, p_quantity, v_cost,
          v_new_qty, v_new_avg, p_adjustment_reason, p_corrects_id,
          p_reason, p_reference_doc, p_occurred_at, p_user_id, p_idempotency_key)
  RETURNING * INTO v_mov;

  UPDATE stock_balances
     SET quantity = v_new_qty, avg_cost = v_new_avg, last_movement_id = v_mov.id, updated_at = now()
   WHERE product_id = p_product_id AND warehouse_id = p_warehouse_id;

  -- Alertas: abre, sube de nivel o resuelve en la misma transacción
  v_level := CASE
               WHEN v_new_qty = 0                        THEN 'OUT_OF_STOCK'
               WHEN v_new_qty <= v_product.min_stock     THEN 'CRITICAL'
               WHEN v_new_qty <= v_product.reorder_point THEN 'LOW'
             END;
  v_threshold := CASE WHEN v_level = 'LOW' THEN v_product.reorder_point ELSE v_product.min_stock END;

  IF v_level IS NULL THEN
    UPDATE stock_alerts
       SET status = 'RESOLVED', resolved_at = now(), resolved_by_movement_id = v_mov.id, updated_at = now()
     WHERE product_id = p_product_id AND warehouse_id = p_warehouse_id AND status <> 'RESOLVED';
  ELSE
    INSERT INTO stock_alerts (product_id, warehouse_id, level, quantity_at_trigger, threshold, triggered_by_movement_id)
    VALUES (p_product_id, p_warehouse_id, v_level, v_new_qty, v_threshold, v_mov.id)
    ON CONFLICT (product_id, warehouse_id) WHERE status <> 'RESOLVED'
    DO UPDATE SET level = EXCLUDED.level,
                  quantity_at_trigger = EXCLUDED.quantity_at_trigger,
                  threshold = EXCLUDED.threshold,
                  -- si empeora, vuelve a OPEN aunque estuviera reconocida
                  status = CASE WHEN EXCLUDED.level < stock_alerts.level THEN 'OPEN' ELSE stock_alerts.status END,
                  triggered_by_movement_id = EXCLUDED.triggered_by_movement_id,
                  updated_at = now();
  END IF;

  -- Auditoría en la misma transacción
  INSERT INTO audit_log (user_id, user_role, action, entity_type, entity_id, after_data, ip, request_id)
  VALUES (p_user_id, v_user.role, 'movement.create', 'stock_movement', v_mov.id::text,
          to_jsonb(v_mov), p_ip, p_request_id);

  RETURN v_mov;
END $$;

-- 3. Permisos: la app escribe el Kardex solo a través de la función
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
    CREATE ROLE app_rw LOGIN;   -- la contraseña la pone el script de migración desde DATABASE_URL
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO app_rw;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO app_rw;
GRANT INSERT, UPDATE ON users, sessions, categories, units_of_measure, warehouses, products,
                        stock_alerts, stock_daily_snapshots TO app_rw;
GRANT INSERT ON audit_log TO app_rw;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO app_rw;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON stock_movements, stock_balances FROM app_rw;
REVOKE ALL ON FUNCTION fn_register_movement FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fn_register_movement TO app_rw;
