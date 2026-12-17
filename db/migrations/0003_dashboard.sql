-- 0003_dashboard.sql · saldo de cierre diario para el gráfico de 30 días

-- Guarda (o reemplaza) el saldo de cierre de un día, leído del Kardex.
-- Un día termina a las 24:00 hora de Lima.
CREATE FUNCTION fn_take_daily_snapshot(p_date date) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_rows integer;
  v_end  timestamptz := ((p_date + 1)::timestamp AT TIME ZONE 'America/Lima');
BEGIN
  DELETE FROM stock_daily_snapshots WHERE snapshot_date = p_date;

  INSERT INTO stock_daily_snapshots (snapshot_date, product_id, warehouse_id, quantity, stock_value)
  SELECT p_date, m.product_id, m.warehouse_id, m.balance_after, m.balance_after * m.avg_cost_after
  FROM (
    SELECT DISTINCT ON (product_id, warehouse_id) product_id, warehouse_id, balance_after, avg_cost_after
    FROM stock_movements
    WHERE occurred_at < v_end
    ORDER BY product_id, warehouse_id, occurred_at DESC, seq DESC
  ) m;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows;
END $$;

-- Reconstruye los últimos p_days días (sin contar hoy) desde el Kardex.
CREATE FUNCTION fn_backfill_snapshots(p_days integer DEFAULT 30) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'America/Lima')::date;
  v_total integer := 0;
  d       date;
BEGIN
  FOR d IN SELECT generate_series(v_today - p_days, v_today - 1, interval '1 day')::date LOOP
    v_total := v_total + fn_take_daily_snapshot(d);
  END LOOP;
  RETURN v_total;
END $$;

REVOKE ALL ON FUNCTION fn_take_daily_snapshot, fn_backfill_snapshots FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fn_take_daily_snapshot, fn_backfill_snapshots TO app_rw;
-- la tabla se escribe solo con estas funciones
REVOKE INSERT, UPDATE, DELETE ON stock_daily_snapshots FROM app_rw;
