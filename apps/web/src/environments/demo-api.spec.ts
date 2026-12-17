import { HttpErrorResponse, HttpRequest, HttpResponse } from '@angular/common/http';
import { firstValueFrom, throwError } from 'rxjs';
import { demoInterceptor } from './demo-api';

/** La demo publicada no tiene servidor: estas pruebas cubren su API simulada. */
async function call(method: 'GET' | 'POST', url: string, body: unknown = null): Promise<{ status: number; body: any }> {
  const req = new HttpRequest(method, url, body);
  try {
    const res = (await firstValueFrom(demoInterceptor(req, () => throwError(() => new Error('sin red'))))) as HttpResponse<any>;
    return { status: res.status, body: res.body };
  } catch (e) {
    const err = e as HttpErrorResponse;
    return { status: err.status, body: err.error };
  }
}

describe('API de la demo', () => {
  beforeEach(() => sessionStorage.clear());

  it('pide sesión y acepta las cuentas de ejemplo', async () => {
    expect((await call('GET', '/api/products')).status).toBe(401);
    expect((await call('POST', '/api/auth/login', { email: 'admin@inventario.local', password: 'mala' })).status).toBe(401);
    const login = await call('POST', '/api/auth/login', { email: 'admin@inventario.local', password: 'Admin#2026' });
    expect(login.body.user.role).toBe('ADMIN');
  });

  it('filtra, ordena y pagina como la API real', async () => {
    await call('POST', '/api/auth/login', { email: 'operador@inventario.local', password: 'Operador#2026' });
    const all = await call('GET', '/api/products?pageSize=100');
    expect(all.body.total).toBe(40);
    const page = await call('GET', '/api/products?pageSize=5&page=2&sort=quantity&dir=desc');
    const q = page.body.items.map((p: any) => Number(p.quantity));
    expect(q).toEqual([...q].sort((a, b) => b - a));

    const first = await call('GET', '/api/movements?limit=30');
    expect(first.body.items).toHaveLength(30);
    const next = await call('GET', `/api/movements?limit=30&cursor=${first.body.nextCursor}`);
    expect(next.body.items[0].movementNo < first.body.items[29].movementNo).toBe(true);
    const outs = await call('GET', '/api/movements?limit=100&type=WASTE');
    expect(outs.body.items.every((m: any) => m.type === 'WASTE')).toBe(true);

    const pid = all.body.items[0].id;
    const kardex = await call('GET', `/api/kardex/${pid}?limit=50`);
    expect(kardex.body.product.id).toBe(pid);
    expect(kardex.body.items.length).toBeGreaterThan(0);

    const inbox = await call('GET', '/api/alerts/inbox?view=active&page=1&pageSize=20');
    expect(inbox.body.items.every((a: any) => a.status !== 'RESOLVED')).toBe(true);
  });

  it('muestra un anulado con su anulación y no deja escribir', async () => {
    await call('POST', '/api/auth/login', { email: 'operador@inventario.local', password: 'Operador#2026' });
    const list = await call('GET', '/api/movements?limit=100&type=ADJUSTMENT');
    const reversal = list.body.items.find((m: any) => m.adjustmentReason === 'REVERSAL');
    const original = await call('GET', `/api/movements/${reversal.correctsMovementId}`);
    expect(original.body.canReverse).toBe(false);
    expect(original.body.corrections[0].id).toBe(reversal.id);

    const write = await call('POST', '/api/movements', { type: 'IN' });
    expect(write.status).toBe(403);
    expect(write.body.error).toBe('DEMO_READ_ONLY');
    expect((await call('GET', '/api/audit')).status).toBe(403);
  });
});
