import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import type { SessionUser } from '@ik/contracts';
import { defer, delay, from, Observable, of, switchMap, throwError } from 'rxjs';

/**
 * API simulada para la demo sin servidor (ng build -c demo).
 * Los datos se capturaron de la API real con la semilla de desarrollo y se cargan
 * aparte, solo en esta build. Filtros, orden y paginación se resuelven aquí;
 * las escrituras se rechazan con un mensaje claro: la demo es de solo lectura.
 */

type Row = Record<string, any>;
interface DemoData {
  kpis: Row;
  trend: Row[];
  distribution: Row[];
  categories: Row[];
  units: Row[];
  warehouses: Row[];
  products: Row[];
  movements: Row[];
  kardex: Record<string, { product: Row; items: Row[] }>;
  alertInbox: Row[];
  alertSummary: Row;
  alerts: Row[];
  reports: { list: Row[]; byKind: Record<string, Row>; kardex: Record<string, Row> };
  audit: { items: Row[]; details: Record<string, Row> };
  users: Row[];
  userOptions: Row[];
}

const PASSWORDS: Record<string, string> = {
  'admin@inventario.local': 'Admin#2026',
  'operador@inventario.local': 'Operador#2026',
  'auditor@inventario.local': 'Auditor#2026',
};
const DAY = 86_400_000;
const LIMA = -5 * 3_600_000;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const LIST_KEYS = [
  'id', 'movementNo', 'occurredAt', 'type', 'direction', 'quantity', 'balanceAfter', 'productId', 'sku',
  'productName', 'uom', 'userName', 'reference', 'adjustmentReason', 'correctsMovementId',
] as const;

let loading: Promise<DemoData> | null = null;

/** Carga los datos una vez y los mueve en días enteros para que lo último sea de hoy o de ayer. */
function load(): Promise<DemoData> {
  loading ??= Promise.all([
    import('./demo-data/kpis.json'),
    import('./demo-data/trend.json'),
    import('./demo-data/distribution.json'),
    import('./demo-data/categories.json'),
    import('./demo-data/units.json'),
    import('./demo-data/warehouses.json'),
    import('./demo-data/products.json'),
    import('./demo-data/movements.json'),
    import('./demo-data/kardex.json'),
    import('./demo-data/alert-inbox.json'),
    import('./demo-data/alert-summary.json'),
    import('./demo-data/alerts.json'),
    import('./demo-data/reports.json'),
    import('./demo-data/audit.json'),
    import('./demo-data/users.json'),
    import('./demo-data/user-options.json'),
  ]).then((mods) => {
    const [kpis, trend, distribution, categories, units, warehouses, products, movements, kardex, alertInbox, alertSummary, alerts, reports, audit, users, userOptions] =
      mods.map((m) => (m as { default: unknown }).default) as any[];
    const newest = Math.max(...(movements as Row[]).map((m) => Date.parse(m['createdAt'])));
    const days = Math.max(0, Math.floor((Date.now() - newest) / DAY));
    const shift = (v: unknown): any => {
      if (typeof v === 'string') {
        if (ISO_TIME.test(v)) return new Date(Date.parse(v) + days * DAY).toISOString();
        if (ISO_DAY.test(v)) return new Date(Date.parse(v) + days * DAY).toISOString().slice(0, 10);
        return v;
      }
      if (Array.isArray(v)) return v.map(shift);
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shift(x)]));
      return v;
    };
    return shift({ kpis, trend, distribution, categories, units, warehouses, products, movements, kardex, alertInbox, alertSummary, alerts, reports, audit, users, userOptions }) as DemoData;
  });
  return loading;
}

const KEY = 'ik-demo-user';
let memoryUser: string | null = null; // si el navegador no deja usar sessionStorage
const store = {
  get: () => { try { return sessionStorage.getItem(KEY); } catch { return memoryUser; } },
  set: (v: string) => { memoryUser = v; try { sessionStorage.setItem(KEY, v); } catch { /* sin almacenamiento */ } },
  clear: () => { memoryUser = null; try { sessionStorage.removeItem(KEY); } catch { /* sin almacenamiento */ } },
};

const ok = <T>(body: T, ms = 350) => of(new HttpResponse({ status: 200, body })).pipe(delay(ms));
const fail = (status: number, error: string, message: string, ms = 350) =>
  throwError(() => new HttpErrorResponse({ status, error: { statusCode: status, error, message } })).pipe(delay(ms));
const readOnly = () =>
  fail(403, 'DEMO_READ_ONLY', 'Esta demo es de solo lectura: el cambio no se guarda. Con el servidor real sí se registra.', 500);

const limaDay = (iso: string) => new Date(Date.parse(iso) + LIMA).toISOString().slice(0, 10);
const seqOf = (movementNo: string) => Number(movementNo.replace(/\D/g, ''));
const has = (q: string | null, ...fields: unknown[]) =>
  !q || fields.some((f) => typeof f === 'string' && f.toLowerCase().includes(q.toLowerCase()));
const inPeriod = (iso: string, p: URLSearchParams) => {
  const d = limaDay(iso);
  return (!p.get('from') || d >= p.get('from')!) && (!p.get('to') || d <= p.get('to')!);
};
const toListItem = (m: Row) => Object.fromEntries(LIST_KEYS.map((k) => [k, m[k]]));

function cursorPage(rows: Row[], p: URLSearchParams, seq: (r: Row) => number, max: number) {
  const limit = Math.min(Number(p.get('limit') ?? 50), max);
  const cursor = p.get('cursor') ? Number(p.get('cursor')) : Infinity;
  const after = rows.filter((r) => seq(r) < cursor);
  const items = after.slice(0, limit);
  return { items, nextCursor: after.length > limit ? String(seq(items[items.length - 1]!)) : null };
}

function offsetPage(rows: Row[], p: URLSearchParams, defaultSize: number) {
  const page = Number(p.get('page') ?? 1);
  const pageSize = Number(p.get('pageSize') ?? defaultSize);
  return { items: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, pageSize };
}

const STATUS_RANK: Record<string, number> = { OUT_OF_STOCK: 0, CRITICAL: 1, LOW: 2, NORMAL: 3 };

function products(d: DemoData, p: URLSearchParams) {
  const active = p.get('active') ?? 'true';
  let rows = d.products.filter(
    (r) =>
      (active === 'all' || String(r['isActive']) === active) &&
      (!p.get('categoryId') || r['categoryId'] === p.get('categoryId')) &&
      (!p.get('status') || r['status'] === p.get('status')) &&
      has(p.get('q'), r['sku'], r['name']),
  );
  const sort = p.get('sort') ?? 'sku';
  const dir = p.get('dir') === 'desc' ? -1 : 1;
  const key = (r: Row): string | number =>
    sort === 'quantity' ? Number(r['quantity']) : sort === 'status' ? STATUS_RANK[r['status']] ?? 9 : sort === 'updated' ? r['updatedAt'] : r[sort];
  rows = [...rows].sort((a, b) => (key(a) < key(b) ? -dir : key(a) > key(b) ? dir : 0));
  return offsetPage(rows, p, 25);
}

function route(d: DemoData, user: SessionUser, path: string, p: URLSearchParams): Observable<HttpResponse<unknown>> {
  const seg = path.replace(/^\/api\//, '').split('/');
  const [root, id, sub] = seg;
  switch (root) {
    case 'dashboard':
      if (id === 'kpis') return ok({ ...d.kpis, generatedAt: new Date().toISOString() }, 900);
      if (id === 'stock-trend') return ok(d.trend, 1400);
      if (id === 'status-distribution') return ok(d.distribution, 1100);
      break;
    case 'categories':
      return ok(d.categories);
    case 'units':
      return ok(d.units);
    case 'warehouses':
      return ok(d.warehouses);
    case 'products': {
      if (!id) return ok(products(d, p), 500);
      if (id === 'lookup') {
        const rows = d.products.filter((r) => r['isActive'] && has(p.get('q'), r['sku'], r['name']));
        return ok(rows.slice(0, Number(p.get('limit') ?? 8)).map((r) => ({
          id: r['id'], sku: r['sku'], name: r['name'], uom: r['uom'], uomDecimals: r['uomDecimals'], quantity: r['quantity'], avgCost: r['avgCost'], status: r['status'],
        })), 200);
      }
      if (id === 'sku-available') {
        const sku = (p.get('sku') ?? '').toUpperCase();
        return ok({ available: !d.products.some((r) => r['sku'] === sku && r['id'] !== p.get('excludeId')) }, 200);
      }
      const prod = d.products.find((r) => r['id'] === id);
      return prod ? ok(prod) : fail(404, 'NOT_FOUND', 'Ese producto no existe');
    }
    case 'movements': {
      if (!id) {
        const userName = p.get('userId') ? d.userOptions.find((u) => u['id'] === p.get('userId'))?.['fullName'] : null;
        const rows = d.movements.filter(
          (m) =>
            (!p.get('type') || m['type'] === p.get('type')) &&
            (!p.get('productId') || m['productId'] === p.get('productId')) &&
            (!userName || m['userName'] === userName) &&
            inPeriod(m['occurredAt'], p) &&
            has(p.get('q'), m['sku'], m['productName'], m['movementNo'], m['reference']),
        );
        const page = cursorPage(rows, p, (m) => seqOf(m['movementNo']), 100);
        return ok({ ...page, items: page.items.map(toListItem) }, 600);
      }
      if (id === 'recent') return ok(d.movements.slice(0, Number(p.get('limit') ?? 8)).map(toListItem), 1300);
      const mov = d.movements.find((m) => m['id'] === id);
      return mov ? ok(mov) : fail(404, 'NOT_FOUND', 'Ese movimiento no existe');
    }
    case 'kardex': {
      const k = id ? d.kardex[id] : undefined;
      if (!k) return fail(404, 'NOT_FOUND', 'Ese producto no existe');
      const rows = k.items.filter((r) => inPeriod(r['occurredAt'], p));
      return ok({ ...cursorPage(rows, p, (r) => seqOf(r['movementNo']), 200), product: k.product }, 600);
    }
    case 'alerts': {
      if (!id) return ok(d.alerts, 1100);
      if (id === 'summary') return ok(d.alertSummary, 300);
      if (id === 'inbox') {
        const view = p.get('view') ?? 'active';
        const rows = d.alertInbox.filter(
          (a) =>
            (view === 'active' ? a['status'] !== 'RESOLVED' : a['status'] === view) &&
            (!p.get('level') || a['level'] === p.get('level')) &&
            (!p.get('productId') || a['productId'] === p.get('productId')) &&
            has(p.get('q'), a['sku'], a['productName']),
        );
        return ok(offsetPage(rows, p, 20), 500);
      }
      const alert = d.alertInbox.find((a) => a['id'] === id);
      return alert ? ok(alert) : fail(404, 'NOT_FOUND', 'Esa alerta no existe');
    }
    case 'reports': {
      if (!id) return ok(d.reports.list);
      if (sub === 'export') return fail(400, 'DEMO_EXPORT', 'En la demo el CSV se genera en el navegador y el Excel necesita el servidor.');
      if (id === 'kardex') {
        const r = p.get('productId') ? d.reports.kardex[p.get('productId')!] : undefined;
        return r ? ok(r, 700) : fail(400, 'VALIDATION_ERROR', 'Elige un producto para el Kardex');
      }
      const r = d.reports.byKind[id];
      if (!r) return fail(404, 'NOT_FOUND', 'Ese reporte no existe');
      const filtered = [...p.keys()].some((k) => ['from', 'to', 'productId', 'categoryId', 'type'].includes(k));
      return ok(filtered ? { ...r, subtitle: `${r['subtitle']} · En la demo se muestran los datos sin filtrar` } : r, 700);
    }
    case 'audit': {
      if (user.role === 'OPERATOR') return fail(403, 'FORBIDDEN', 'No tienes permiso para ver la auditoría');
      if (!id) {
        const rows = d.audit.items.filter(
          (a) =>
            (!p.get('action') || a['action'].startsWith(p.get('action')!)) &&
            (!p.get('userId') || a['userId'] === p.get('userId')) &&
            inPeriod(a['occurredAt'], p),
        );
        return ok(cursorPage(rows, p, (a) => Number(a['id']), 100), 500);
      }
      const item = d.audit.items.find((a) => a['id'] === id);
      if (!item) return fail(404, 'NOT_FOUND', 'Ese registro no existe');
      return ok(d.audit.details[id] ?? { ...item, userAgent: null, before: null, after: null });
    }
    case 'users':
      if (id === 'options') return ok(d.userOptions);
      if (user.role !== 'ADMIN') return fail(403, 'FORBIDDEN', 'No tienes permiso para gestionar usuarios');
      if (!id) return ok(d.users);
      break;
  }
  return fail(404, 'NOT_FOUND', 'Recurso no disponible en la demo');
}

export const demoInterceptor: HttpInterceptorFn = (req) => {
  const url = new URL(req.urlWithParams, 'http://demo.local');
  const path = url.pathname;
  const current = store.get();
  return from(load()).pipe(
    switchMap((d) => {
      const userOf = (email: string): SessionUser | null => {
        const u = d.users.find((x) => x['email'] === email);
        return u ? { id: u['id'], email: u['email'], fullName: u['fullName'], role: u['role'], mustChangePassword: false } as SessionUser : null;
      };
      switch (`${req.method} ${path}`) {
        case 'GET /api/auth/csrf':
          return ok({ ok: true }, 50);
        case 'GET /api/auth/me': {
          const u = current ? userOf(current) : null;
          return u ? ok({ user: u }, 150) : fail(401, 'SESSION_REQUIRED', 'Inicia sesión para continuar', 150);
        }
        case 'POST /api/auth/login': {
          const body = req.body as { email: string; password: string };
          const email = body.email?.trim().toLowerCase();
          const u = userOf(email);
          if (!u || PASSWORDS[email] !== body.password) return fail(401, 'INVALID_CREDENTIALS', 'Correo o contraseña incorrectos', 600);
          store.set(email);
          return ok({ user: u }, 600);
        }
        case 'POST /api/auth/logout':
          store.clear();
          return ok(null, 150);
      }
      const user = current ? userOf(current) : null;
      if (!user) return fail(401, 'SESSION_REQUIRED', 'Inicia sesión para continuar');
      if (req.method !== 'GET') return readOnly();
      return defer(() => route(d, user, path, url.searchParams));
    }),
  );
};
