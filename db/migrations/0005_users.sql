-- 0005 · Gestión de usuarios: contraseña temporal que se debe cambiar en el primer ingreso.
ALTER TABLE users
  ADD COLUMN must_change_password boolean     NOT NULL DEFAULT false,
  ADD COLUMN password_changed_at  timestamptz;

-- El visor de auditoría filtra por acción y por fecha.
CREATE INDEX ix_audit_action ON audit_log (action, occurred_at DESC);
