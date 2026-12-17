-- 0001_schema.sql · PostgreSQL 16
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Tipos
CREATE TYPE user_role         AS ENUM ('ADMIN', 'OPERATOR', 'AUDITOR');
CREATE TYPE movement_type     AS ENUM ('IN', 'OUT', 'WASTE', 'ADJUSTMENT');
CREATE TYPE adjustment_reason AS ENUM ('REVERSAL', 'CORRECTION', 'PHYSICAL_COUNT', 'OTHER');
CREATE TYPE alert_level       AS ENUM ('OUT_OF_STOCK', 'CRITICAL', 'LOW');
CREATE TYPE alert_status      AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');

-- Usuarios y sesiones
CREATE TABLE users (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email            text        NOT NULL CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  full_name        text        NOT NULL CHECK (length(full_name) BETWEEN 2 AND 120),
  password_hash    text        NOT NULL,               -- argon2id
  role             user_role   NOT NULL,
  is_active        boolean     NOT NULL DEFAULT true,
  failed_attempts  smallint    NOT NULL DEFAULT 0,
  locked_until     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_users_email ON users (lower(email));

CREATE TABLE sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    bytea       NOT NULL,                  -- SHA-256 del token de la cookie
  ip            inet,
  user_agent    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz
);
CREATE UNIQUE INDEX ux_sessions_token  ON sessions (token_hash);
CREATE INDEX ix_sessions_user_active   ON sessions (user_id) WHERE revoked_at IS NULL;

-- Catálogos
CREATE TABLE categories (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text    NOT NULL CHECK (length(name) BETWEEN 2 AND 80),
  parent_id  uuid    REFERENCES categories(id) ON DELETE RESTRICT,
  is_active  boolean NOT NULL DEFAULT true,
  CHECK (parent_id IS DISTINCT FROM id)
);
CREATE UNIQUE INDEX ux_categories_name ON categories (lower(name));

CREATE TABLE units_of_measure (
  id        smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code      text     NOT NULL UNIQUE CHECK (code ~ '^[A-Z]{1,6}$'),  -- UND, KG, LT, M
  name      text     NOT NULL,
  decimals  smallint NOT NULL DEFAULT 0 CHECK (decimals BETWEEN 0 AND 3)
);

CREATE TABLE warehouses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text    NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9-]{2,12}$'),
  name        text    NOT NULL,
  is_default  boolean NOT NULL DEFAULT false,
  is_active   boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX ux_warehouses_one_default ON warehouses (is_default) WHERE is_default;

-- Productos
CREATE TABLE products (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku            text          NOT NULL CHECK (sku ~ '^[A-Za-z0-9._-]{3,40}$'),
  name           text          NOT NULL CHECK (length(name) BETWEEN 2 AND 160),
  description    text,
  category_id    uuid          NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  uom_id         smallint      NOT NULL REFERENCES units_of_measure(id) ON DELETE RESTRICT,
  min_stock      numeric(14,3) NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  reorder_point  numeric(14,3) NOT NULL DEFAULT 0,
  is_active      boolean       NOT NULL DEFAULT true,
  version        integer       NOT NULL DEFAULT 1,      -- bloqueo optimista en ediciones
  created_by     uuid          NOT NULL REFERENCES users(id),
  updated_by     uuid          NOT NULL REFERENCES users(id),
  created_at     timestamptz   NOT NULL DEFAULT now(),
  updated_at     timestamptz   NOT NULL DEFAULT now(),
  CHECK (reorder_point >= min_stock)
);
CREATE UNIQUE INDEX ux_products_sku      ON products (upper(sku));
CREATE INDEX ix_products_category        ON products (category_id);
CREATE INDEX ix_products_active          ON products (category_id) WHERE is_active;
CREATE INDEX ix_products_name_trgm       ON products USING gin (name gin_trgm_ops);

-- Saldos vigentes (una fila por producto y almacén)
CREATE TABLE stock_balances (
  product_id        uuid          NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  warehouse_id      uuid          NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  quantity          numeric(14,3) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  avg_cost          numeric(14,4) NOT NULL DEFAULT 0 CHECK (avg_cost >= 0),
  last_movement_id  uuid,
  updated_at        timestamptz   NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, warehouse_id)
);
CREATE INDEX ix_balances_warehouse ON stock_balances (warehouse_id);

-- Kardex (solo inserción)
CREATE TABLE stock_movements (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq                   bigint GENERATED ALWAYS AS IDENTITY UNIQUE,   -- orden global
  movement_no           text GENERATED ALWAYS AS ('MOV-' || lpad(seq::text, 8, '0')) STORED,
  product_id            uuid              NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  warehouse_id          uuid              NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  type                  movement_type     NOT NULL,
  direction             smallint          NOT NULL CHECK (direction IN (-1, 1)),
  quantity              numeric(14,3)     NOT NULL CHECK (quantity > 0),
  unit_cost             numeric(14,4)     NOT NULL CHECK (unit_cost >= 0),
  total_cost            numeric(16,4)     GENERATED ALWAYS AS (quantity * unit_cost) STORED,
  balance_after         numeric(14,3)     NOT NULL CHECK (balance_after >= 0),
  avg_cost_after        numeric(14,4)     NOT NULL CHECK (avg_cost_after >= 0),
  adjustment_reason     adjustment_reason,
  corrects_movement_id  uuid              REFERENCES stock_movements(id) ON DELETE RESTRICT,
  reason                text              CHECK (length(reason) <= 500),
  reference_doc         text              CHECK (length(reference_doc) <= 60),  -- guía, factura, OC
  occurred_at           timestamptz       NOT NULL DEFAULT now(),
  created_by            uuid              NOT NULL REFERENCES users(id),
  created_at            timestamptz       NOT NULL DEFAULT now(),
  idempotency_key       uuid,
  -- coherencia tipo / sentido
  CHECK (    (type = 'IN'    AND direction =  1)
          OR (type IN ('OUT', 'WASTE') AND direction = -1)
          OR  type = 'ADJUSTMENT'),
  -- solo los ajustes llevan adjustment_reason, y siempre con motivo escrito
  CHECK ((type = 'ADJUSTMENT') = (adjustment_reason IS NOT NULL)),
  CHECK (type <> 'ADJUSTMENT' OR length(trim(reason)) >= 5),
  -- anulación y corrección apuntan al movimiento original; los demás no
  CHECK ((adjustment_reason IN ('REVERSAL', 'CORRECTION')) = (corrects_movement_id IS NOT NULL)),
  CHECK (corrects_movement_id IS DISTINCT FROM id)
);
CREATE INDEX ix_mov_kardex       ON stock_movements (product_id, warehouse_id, seq);
CREATE INDEX ix_mov_occurred     ON stock_movements (occurred_at DESC);
CREATE INDEX ix_mov_type_date    ON stock_movements (type, occurred_at DESC);
CREATE INDEX ix_mov_user_date    ON stock_movements (created_by, occurred_at DESC);
CREATE INDEX ix_mov_corrects     ON stock_movements (corrects_movement_id) WHERE corrects_movement_id IS NOT NULL;
CREATE UNIQUE INDEX ux_mov_one_reversal ON stock_movements (corrects_movement_id) WHERE adjustment_reason = 'REVERSAL';
CREATE UNIQUE INDEX ux_mov_idempotency  ON stock_movements (idempotency_key) WHERE idempotency_key IS NOT NULL;

ALTER TABLE stock_balances
  ADD CONSTRAINT fk_balances_last_movement FOREIGN KEY (last_movement_id) REFERENCES stock_movements(id);

-- Alertas
CREATE TABLE stock_alerts (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id                uuid          NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  warehouse_id              uuid          NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  level                     alert_level   NOT NULL,
  status                    alert_status  NOT NULL DEFAULT 'OPEN',
  quantity_at_trigger       numeric(14,3) NOT NULL,
  threshold                 numeric(14,3) NOT NULL,
  triggered_by_movement_id  uuid          REFERENCES stock_movements(id),
  resolved_by_movement_id   uuid          REFERENCES stock_movements(id),
  acknowledged_by           uuid          REFERENCES users(id),
  acknowledged_at           timestamptz,
  resolved_at               timestamptz,
  created_at                timestamptz   NOT NULL DEFAULT now(),
  updated_at                timestamptz   NOT NULL DEFAULT now(),
  CHECK ((status = 'RESOLVED') = (resolved_at IS NOT NULL))
);
CREATE UNIQUE INDEX ux_alerts_one_open  ON stock_alerts (product_id, warehouse_id) WHERE status <> 'RESOLVED';
CREATE INDEX ix_alerts_active           ON stock_alerts (level, created_at DESC) WHERE status <> 'RESOLVED';

-- Saldo de cierre diario (gráfico de 30 días)
CREATE TABLE stock_daily_snapshots (
  snapshot_date  date          NOT NULL,
  product_id     uuid          NOT NULL REFERENCES products(id),
  warehouse_id   uuid          NOT NULL REFERENCES warehouses(id),
  quantity       numeric(14,3) NOT NULL,
  stock_value    numeric(16,4) NOT NULL,
  PRIMARY KEY (snapshot_date, product_id, warehouse_id)
);

-- Auditoría (solo inserción)
CREATE TABLE audit_log (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  user_id      uuid        REFERENCES users(id),     -- NULL en login fallido de usuario inexistente
  user_role    user_role,
  action       text        NOT NULL,                 -- 'product.update', 'movement.create', 'auth.login.failed'
  entity_type  text,
  entity_id    text,
  before_data  jsonb,
  after_data   jsonb,
  ip           inet,
  user_agent   text,
  request_id   uuid
);
CREATE INDEX ix_audit_entity    ON audit_log (entity_type, entity_id, occurred_at DESC);
CREATE INDEX ix_audit_user      ON audit_log (user_id, occurred_at DESC);
CREATE INDEX ix_audit_occurred  ON audit_log USING brin (occurred_at);

-- Estado de stock por producto (lo usan dashboard, alertas y reportes)
CREATE VIEW v_product_stock_status AS
SELECT p.id AS product_id, p.sku, p.name, p.category_id, b.warehouse_id,
       COALESCE(b.quantity, 0) AS quantity, p.min_stock, p.reorder_point,
       CASE
         WHEN COALESCE(b.quantity, 0) = 0               THEN 'OUT_OF_STOCK'
         WHEN COALESCE(b.quantity, 0) <= p.min_stock     THEN 'CRITICAL'
         WHEN COALESCE(b.quantity, 0) <= p.reorder_point THEN 'LOW'
         ELSE 'NORMAL'
       END AS stock_status
FROM products p
LEFT JOIN stock_balances b ON b.product_id = p.id
WHERE p.is_active;
