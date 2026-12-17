/**
 * Pruebas de integración contra una API real con PostgreSQL.
 *
 * Se saltan salvo que IK_API_URL esté definida, para que `pnpm test` siga
 * funcionando sin base de datos. En local o en CI:
 *
 *   pnpm --filter @ik/api db:migrate && pnpm --filter @ik/api db:seed
 *   pnpm --filter @ik/api start &
 *   IK_API_URL=http://localhost:3000 DATABASE_URL=... pnpm --filter @ik/api test
 *
 * Usan las cuentas de desarrollo que crea el seed y crean sus propios productos
 * con un SKU único, así que se pueden repetir sin limpiar la base. Cada corrida
 * inicia 3 sesiones: el login admite 10 por minuto, así que no las encadenes.
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { beforeAll, describe, expect, it } from 'vitest';

const BASE = process.env.IK_API_URL;
const run = BASE ? describe : describe.skip;

class Client {
  private cookies = new Map<string, string>();

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const h: Record<string, string> = { ...headers, cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') };
    const csrf = this.cookies.get('csrf');
    if (method !== 'GET' && csrf) h['x-csrf-token'] = csrf;
    if (body !== undefined) h['content-type'] = 'application/json';
    const res = await fetch(`${BASE}/api${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      this.cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, body: json };
  }

  static async login(email: string, password: string) {
    const c = new Client();
    await c.call('GET', '/auth/csrf');
    const r = await c.call('POST', '/auth/login', { email, password });
    if (r.status !== 200 && r.status !== 201) throw new Error(`login ${email}: ${r.status} ${JSON.stringify(r.body)}`);
    return c;
  }
}

const tag = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;

run('API con base real', () => {
  let admin: Client;
  let operator: Client;
  let auditor: Client;
  let categoryId: string;
  let uomId: number;

  async function newProduct() {
    const r = await admin.call('POST', '/products', {
      sku: `IT-${tag}-${++seq}`,
      name: `Producto de prueba ${seq}`,
      categoryId,
      uomId,
      minStock: '2',
      reorderPoint: '5',
    });
    expect(r.status).toBe(201);
    return r.body.id as string;
  }

  const move = (c: Client, body: Record<string, unknown>, key = randomUUID()) =>
    c.call('POST', '/movements', body, { 'idempotency-key': key });

  async function stockOf(productId: string) {
    const r = await admin.call('GET', `/products/${productId}`);
    return Number(r.body.quantity);
  }

  beforeAll(async () => {
    admin = await Client.login('admin@inventario.local', 'Admin#2026');
    operator = await Client.login('operador@inventario.local', 'Operador#2026');
    auditor = await Client.login('auditor@inventario.local', 'Auditor#2026');
    const cats = await admin.call('GET', '/categories');
    const units = await admin.call('GET', '/units');
    categoryId = (cats.body.items ?? cats.body)[0].id;
    const uom = (units.body.items ?? units.body).find((u: { decimals?: number }) => (u.decimals ?? 0) === 0) ?? (units.body.items ?? units.body)[0];
    uomId = uom.id;
  });

  it('rechaza escrituras sin token CSRF', async () => {
    const res = await fetch(`${BASE}/api/movements`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(res.status).toBe(403);
  });

  it('aplica los permisos por rol', async () => {
    const productId = await newProduct();
    const r = await move(auditor, { type: 'IN', productId, quantity: '1', unitCost: '1.00' });
    expect(r.status).toBe(403);
    expect((await operator.call('POST', '/products', { sku: 'NOPE-1' })).status).toBe(403);
    expect((await operator.call('GET', '/audit')).status).toBe(403);
    expect((await auditor.call('GET', '/audit')).status).toBe(200);
    expect((await auditor.call('GET', '/users')).status).toBe(403);
  });

  it('no deja el stock en negativo', async () => {
    const productId = await newProduct();
    expect((await move(operator, { type: 'IN', productId, quantity: '3', unitCost: '2.50' })).status).toBe(201);
    const r = await move(operator, { type: 'OUT', productId, quantity: '4' });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe('INSUFFICIENT_STOCK');
    expect(await stockOf(productId)).toBe(3);
  });

  it('repite la misma respuesta con la misma Idempotency-Key', async () => {
    const productId = await newProduct();
    const key = randomUUID();
    const body = { type: 'IN', productId, quantity: '5', unitCost: '1.20' };
    const a = await move(operator, body, key);
    const b = await move(operator, body, key);
    expect(a.status).toBe(201);
    expect(b.body.id).toBe(a.body.id);
    expect(await stockOf(productId)).toBe(5);
    const other = await move(operator, { ...body, quantity: '6' }, key);
    expect(other.status).toBe(409);
    expect(other.body.error).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('anula un movimiento una sola vez', async () => {
    const productId = await newProduct();
    const inn = await move(operator, { type: 'IN', productId, quantity: '8', unitCost: '3.00' });
    const reversal = {
      type: 'ADJUSTMENT',
      productId,
      quantity: '8',
      direction: -1,
      adjustmentReason: 'REVERSAL',
      correctsMovementId: inn.body.id,
      reason: 'Ingreso registrado por error',
    };
    expect((await move(operator, reversal)).status).toBe(201);
    expect(await stockOf(productId)).toBe(0);
    const again = await move(operator, reversal);
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('ALREADY_REVERSED');
    const detail = await admin.call('GET', `/movements/${inn.body.id}`);
    expect(detail.body.canReverse).toBe(false);
  });

  it('no permite editar ni borrar el Kardex desde la base', async () => {
    const productId = await newProduct();
    const inn = await move(operator, { type: 'IN', productId, quantity: '1', unitCost: '1.00' });
    const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    try {
      await expect(db.query('UPDATE stock_movements SET quantity = 99 WHERE id = $1', [inn.body.id])).rejects.toThrow();
      await expect(db.query('DELETE FROM stock_movements WHERE id = $1', [inn.body.id])).rejects.toThrow();
      await expect(db.query('UPDATE audit_log SET action = action')).rejects.toThrow();
    } finally {
      await db.end();
    }
  });

  it('serializa salidas concurrentes sin sobregirar', async () => {
    const productId = await newProduct();
    expect((await move(operator, { type: 'IN', productId, quantity: '20', unitCost: '1.00' })).status).toBe(201);
    const results = await Promise.all(Array.from({ length: 25 }, () => move(operator, { type: 'OUT', productId, quantity: '1' })));
    const ok = results.filter((r) => r.status === 201).length;
    const refused = results.filter((r) => r.status === 409 && r.body.error === 'INSUFFICIENT_STOCK').length;
    expect(ok).toBe(20);
    expect(refused).toBe(5);
    expect(await stockOf(productId)).toBe(0);
  });

  it('crea una alerta al bajar del mínimo y la resuelve con un ingreso', async () => {
    const productId = await newProduct();
    await move(operator, { type: 'IN', productId, quantity: '10', unitCost: '1.00' });
    await move(operator, { type: 'OUT', productId, quantity: '9' });
    const inbox = await operator.call('GET', `/alerts/inbox?view=active&q=IT-${tag}-${seq}&page=1&pageSize=10`);
    expect(inbox.status).toBe(200);
    expect(inbox.body.items.length).toBe(1);
    await move(operator, { type: 'IN', productId, quantity: '10', unitCost: '1.00' });
    const after = await operator.call('GET', `/alerts/inbox?view=active&q=IT-${tag}-${seq}&page=1&pageSize=10`);
    expect(after.body.items.length).toBe(0);
  });
});
