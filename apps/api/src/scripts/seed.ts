/**
 * Datos de prueba para desarrollo: usuarios de los 3 roles, catálogos, 40 productos
 * y 30 días de movimientos registrados con fn_register_movement (la misma vía que usa la app),
 * de modo que el Dashboard tenga KPIs, alertas y gráfico desde el primer arranque.
 * Se conecta con DATABASE_URL (rol app_rw): si algo pasara por fuera de los permisos, fallaría.
 */
import argon2 from 'argon2';
import pg from 'pg';

// Generador pseudoaleatorio con semilla fija: siempre los mismos datos.
let state = 20261217;
const rnd = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const int = (min: number, max: number) => Math.floor(rnd() * (max - min + 1)) + min;
const pick = <T>(arr: readonly T[]): T => arr[int(0, arr.length - 1)]!;

const USERS = [
  { email: 'admin@inventario.local', name: 'Ana Torres', role: 'ADMIN', password: 'Admin#2026' },
  { email: 'operador@inventario.local', name: 'Luis Paredes', role: 'OPERATOR', password: 'Operador#2026' },
  { email: 'auditor@inventario.local', name: 'Carla Méndez', role: 'AUDITOR', password: 'Auditor#2026' },
] as const;

const UOMS = [
  ['UND', 'Unidad', 0],
  ['CJA', 'Caja', 0],
  ['KG', 'Kilogramo', 3],
  ['LT', 'Litro', 3],
  ['M', 'Metro', 2],
] as const;

const CATALOG: Record<string, { prefix: string; uom: string; items: string[] }> = {
  'Ferretería': { prefix: 'FER', uom: 'UND', items: ['Tornillo autorroscante 1"', 'Perno hexagonal 3/8"', 'Tuerca galvanizada 1/2"', 'Arandela plana 3/8"', 'Bisagra de acero 3"', 'Candado de bronce 40 mm', 'Broca para concreto 8 mm', 'Disco de corte 4 1/2"'] },
  'Eléctricos': { prefix: 'ELE', uom: 'UND', items: ['Interruptor simple', 'Tomacorriente doble', 'Foco LED 9 W', 'Cinta aislante', 'Llave térmica 2x20 A', 'Canaleta 20x12 mm', 'Enchufe industrial', 'Fluorescente LED 18 W'] },
  'Insumos de limpieza': { prefix: 'LIM', uom: 'LT', items: ['Detergente industrial', 'Desinfectante de pisos', 'Lejía concentrada', 'Alcohol isopropílico', 'Limpiavidrios', 'Desengrasante', 'Jabón líquido', 'Ambientador'] },
  'Embalaje': { prefix: 'EMB', uom: 'CJA', items: ['Cinta de embalaje 2"', 'Film stretch 18"', 'Caja de cartón 40x30', 'Bolsa de burbujas', 'Esquinero de cartón', 'Etiqueta térmica 4x6', 'Precinto de seguridad', 'Fleje plástico'] },
  'Materias primas': { prefix: 'MPR', uom: 'KG', items: ['Resina PET', 'Pigmento blanco', 'Polietileno de baja densidad', 'Carbonato de calcio', 'Aditivo UV', 'Polipropileno', 'Masterbatch negro', 'Estabilizante térmico'] },
};

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Falta DATABASE_URL en .env');
  if (process.env.NODE_ENV === 'production') {
    throw new Error('El seed crea cuentas con contraseñas conocidas: no se usa en producción. Usa dist/scripts/bootstrap.js');
  }
  const db = new pg.Client({ connectionString: url });
  await db.connect();

  try {
    const { rows: existing } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM products');
    if (existing[0]!.n > 0) {
      console.log('La base ya tiene productos: no se cargaron datos de prueba.');
      return;
    }

    await db.query('BEGIN');
    const userIds: Record<string, string> = {};
    for (const u of USERS) {
      const hash = await argon2.hash(u.password, { type: argon2.argon2id });
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO users (email, full_name, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id`,
        [u.email, u.name, hash, u.role],
      );
      userIds[u.role] = rows[0]!.id;
    }
    const uomIds: Record<string, number> = {};
    for (const [code, name, decimals] of UOMS) {
      const { rows } = await db.query<{ id: number }>(
        'INSERT INTO units_of_measure (code, name, decimals) VALUES ($1, $2, $3) RETURNING id',
        [code, name, decimals],
      );
      uomIds[code] = rows[0]!.id;
    }
    const { rows: wh } = await db.query<{ id: string }>(
      `INSERT INTO warehouses (code, name, is_default) VALUES ('ALM-01', 'Almacén central', true) RETURNING id`,
    );
    const warehouseId = wh[0]!.id;

    interface P { id: string; min: number; reorder: number; cost: number; demand: number; qty: number }
    const products: P[] = [];
    let n = 0;
    for (const [category, { prefix, uom, items }] of Object.entries(CATALOG)) {
      const { rows } = await db.query<{ id: string }>('INSERT INTO categories (name) VALUES ($1) RETURNING id', [category]);
      for (const item of items) {
        n += 1;
        const min = int(2, 6) * 5;
        const reorder = min * 2;
        const { rows: p } = await db.query<{ id: string }>(
          `INSERT INTO products (sku, name, category_id, uom_id, min_stock, reorder_point, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id`,
          [`${prefix}-${String(n).padStart(4, '0')}`, item, rows[0]!.id, uomIds[uom], min, reorder, userIds.ADMIN],
        );
        products.push({ id: p[0]!.id, min, reorder, cost: int(150, 4500) / 100, demand: int(1, 6), qty: 0 });
      }
    }
    await db.query('COMMIT');

    // Final deseado: unos pocos productos terminan agotados, críticos o bajos.
    const ending = new Map<string, number>();
    products.forEach((p, i) => {
      if (i % 13 === 3) ending.set(p.id, 0);
      else if (i % 9 === 5) ending.set(p.id, Math.max(1, p.min - int(1, 4)));
      else if (i % 7 === 2) ending.set(p.id, p.min + int(1, p.reorder - p.min - 1));
    });

    const operator = userIds.OPERATOR!;
    const admin = userIds.ADMIN!;
    const now = Date.now();
    const DAY = 86_400_000;
    let count = 0;

    const register = async (p: P, type: 'IN' | 'OUT' | 'WASTE' | 'ADJUSTMENT', qty: number, at: Date, extra: { dir?: number; ref?: string; reason?: string } = {}) => {
      if (qty <= 0) return;
      await db.query(
        `SELECT fn_register_movement($1, $2, $3::movement_type, $4::smallint, $5, $6, $7, $8, $9, $10::adjustment_reason, NULL, NULL, $11)`,
        [p.id, warehouseId, type, extra.dir ?? null, qty, type === 'IN' ? p.cost : 0,
         type === 'ADJUSTMENT' ? admin : operator, extra.reason ?? null, extra.ref ?? null,
         type === 'ADJUSTMENT' ? 'PHYSICAL_COUNT' : null, at.toISOString()],
      );
      const sign = type === 'IN' ? 1 : type === 'ADJUSTMENT' ? (extra.dir ?? 1) : -1;
      p.qty += sign * qty;
      count += 1;
    };

    // Recorre los días en orden; dentro de cada día, los productos en orden. Así el Kardex queda cronológico.
    for (let d = 30; d >= 0; d--) {
      const dayStart = now - d * DAY - 10 * 3_600_000; // hora de trabajo del día
      for (const [i, p] of products.entries()) {
        const at = (h: number) => new Date(Math.min(dayStart + h * 60_000 + i * 1000, now - 60_000));
        if (d === 30) {
          await register(p, 'IN', p.reorder * 3 + int(10, 60), at(0), { ref: `GR-${1000 + i}` });
          continue;
        }
        const target = ending.get(p.id);
        if (d <= 2 && target !== undefined) {
          // Últimos días: lleva el producto a su nivel final con salidas.
          if (d === 0 && p.qty > target) await register(p, 'OUT', p.qty - target, at(30), { ref: `OS-${5000 + count}` });
          continue;
        }
        if (rnd() < 0.55) {
          const out = Math.min(p.qty, p.demand * int(1, 4));
          await register(p, 'OUT', out, at(60), { ref: `OS-${5000 + count}` });
        }
        if (rnd() < 0.05 && p.qty > 3) await register(p, 'WASTE', int(1, 2), at(90), { reason: 'Merma por daño en manipulación' });
        if (p.qty <= p.reorder && target === undefined) {
          await register(p, 'IN', p.reorder * 2 + int(5, 40), at(120), { ref: `GR-${2000 + count}` });
        }
        if (d === 10 && i % 11 === 0 && p.qty > 5) {
          await register(p, 'ADJUSTMENT', 2, at(150), { dir: -1, reason: 'Conteo físico mensual: faltante de 2' });
        }
      }
    }

    const { rows: snap } = await db.query<{ n: number }>('SELECT fn_backfill_snapshots(30) AS n');
    console.log(`Datos de prueba listos: ${USERS.length} usuarios, ${products.length} productos, ${count} movimientos, ${snap[0]!.n} saldos de cierre.`);
    console.log('Usuarios de desarrollo:');
    for (const u of USERS) console.log(`  ${u.role.padEnd(8)} ${u.email}  /  ${u.password}`);
  } catch (err) {
    await db.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
