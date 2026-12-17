/**
 * Arranque de una instalación real (sin datos de prueba):
 * crea el almacén por defecto, las unidades básicas y el primer administrador.
 *
 *   ADMIN_EMAIL=ana@empresa.pe ADMIN_NAME="Ana Torres" node dist/scripts/bootstrap.js
 *
 * Imprime una contraseña temporal una sola vez; el sistema obliga a cambiarla
 * en el primer ingreso. Si ya existe un administrador activo, no crea otro.
 */
import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import pg from 'pg';

const UOMS = [
  ['UND', 'Unidad', 0],
  ['CJA', 'Caja', 0],
  ['KG', 'Kilogramo', 3],
  ['LT', 'Litro', 3],
  ['M', 'Metro', 2],
] as const;

function tempPassword(): string {
  // 4 bloques legibles + símbolo y dígito: cumple la política de contraseñas.
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(16);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}#7`;
}

async function main() {
  const url = process.env.DATABASE_URL;
  const email = process.env.ADMIN_EMAIL?.trim();
  const name = process.env.ADMIN_NAME?.trim();
  if (!url) throw new Error('Falta DATABASE_URL');
  if (!email || !name) throw new Error('Indica ADMIN_EMAIL y ADMIN_NAME');

  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    await db.query('BEGIN');
    for (const [code, uomName, decimals] of UOMS) {
      await db.query(
        'INSERT INTO units_of_measure (code, name, decimals) VALUES ($1, $2, $3) ON CONFLICT (code) DO NOTHING',
        [code, uomName, decimals],
      );
    }
    const wh = await db.query('SELECT 1 FROM warehouses WHERE is_default');
    if (!wh.rowCount) {
      await db.query(`INSERT INTO warehouses (code, name, is_default) VALUES ('ALM-01', 'Almacén central', true)`);
    }
    const admins = await db.query(`SELECT 1 FROM users WHERE role = 'ADMIN' AND is_active`);
    let password: string | null = null;
    if (!admins.rowCount) {
      password = tempPassword();
      const hash = await argon2.hash(password, { type: argon2.argon2id });
      await db.query(
        `INSERT INTO users (email, full_name, password_hash, role, must_change_password) VALUES ($1, $2, $3, 'ADMIN', true)`,
        [email, name, hash],
      );
    }
    await db.query('COMMIT');
    console.log('✓ Almacén por defecto y unidades listos');
    if (password) {
      console.log(`✓ Administrador ${email} creado.`);
      console.log(`  Contraseña temporal (se muestra una sola vez): ${password}`);
      console.log('  Deberá cambiarla en el primer ingreso.');
    } else {
      console.log('· Ya hay un administrador activo: no se creó otro.');
    }
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally {
    await db.end();
  }
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
