/**
 * Aplica las migraciones SQL de db/migrations en orden, una sola vez cada una.
 * Usa DATABASE_ADMIN_URL (dueño de la base) y luego pone la contraseña del rol
 * app_rw tomada de DATABASE_URL, para que la app se conecte con permisos mínimos.
 */
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg from 'pg';

const dir = resolve(import.meta.dirname, '../../../../db/migrations');

async function main() {
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  const appUrl = process.env.DATABASE_URL;
  if (!adminUrl || !appUrl) throw new Error('Faltan DATABASE_ADMIN_URL y DATABASE_URL en .env');

  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const done = new Set((await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    const files = (await readdir(dir)).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();

    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await readFile(resolve(dir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`✓ ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Falló ${file}: ${(err as Error).message}`);
      }
    }

    const appUser = new URL(appUrl);
    if (decodeURIComponent(appUser.username) === 'app_rw') {
      const password = decodeURIComponent(appUser.password);
      await client.query(`ALTER ROLE app_rw PASSWORD ${client.escapeLiteral(password)}`);
    }
    console.log('Migraciones al día');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
