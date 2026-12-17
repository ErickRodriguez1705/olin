import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { ProductDetail } from '@ik/contracts';
import { click, mount, settle, text, type } from '../../../testing/helpers';
import { NewMovementPage } from './new-movement.page';

const PRODUCT: ProductDetail = {
  id: '11111111-1111-4111-8111-111111111111',
  sku: 'ACE-001',
  name: 'Aceite vegetal 1 L',
  categoryName: 'Abarrotes',
  uom: 'UND',
  uomDecimals: 0,
  quantity: '12.000',
  avgCost: '6.5000',
  stockValue: '78.00',
  minStock: '10.000',
  reorderPoint: '20.000',
  status: 'LOW',
  isActive: true,
  updatedAt: '2026-12-16T10:00:00Z',
  description: null,
  categoryId: '22222222-2222-4222-8222-222222222222',
  uomId: 1,
  version: 3,
  createdAt: '2026-11-01T10:00:00Z',
  createdByName: 'Ana Torres',
  updatedByName: 'Ana Torres',
  movementCount: 4,
};

describe('NewMovementPage', () => {
  it('muestra el saldo resultante y no deja dejar el stock en negativo', async () => {
    const { fixture, http, el } = await mount(NewMovementPage, { url: `/kardex/nuevo?producto=${PRODUCT.id}&tipo=OUT` });
    http.expectOne(`/api/products/${PRODUCT.id}`).flush(PRODUCT);
    await settle(fixture);

    expect(text(el)).toContain('Saldo actual');
    type(el, '#qty', '5');
    await settle(fixture);
    expect(el.querySelector('.balance-box')?.textContent).toContain('7');

    type(el, '#qty', '15');
    await settle(fixture);
    expect(text(el)).toContain('No alcanza el stock');
    const submit = el.querySelector<HTMLButtonElement>('button[type=submit]')!;
    expect(submit.disabled).toBe(true);
  });

  it('valida decimales según la unidad antes de enviar', async () => {
    const { fixture, http, el } = await mount(NewMovementPage, { url: `/kardex/nuevo?producto=${PRODUCT.id}&tipo=OUT` });
    http.expectOne(`/api/products/${PRODUCT.id}`).flush(PRODUCT);
    await settle(fixture);
    type(el, '#qty', '1.5');
    await settle(fixture);
    click(el, 'button[type=submit]');
    await settle(fixture);
    expect(text(el)).toContain('UND solo admite cantidades enteras');
    http.expectNone('/api/movements');
  });

  it('envía el ingreso con clave de idempotencia y reutiliza la clave al reintentar', async () => {
    const { fixture, http, el } = await mount(NewMovementPage, { url: `/kardex/nuevo?producto=${PRODUCT.id}&tipo=IN` });
    http.expectOne(`/api/products/${PRODUCT.id}`).flush(PRODUCT);
    await settle(fixture);
    type(el, '#qty', '10');
    type(el, '#cost', '6.80');
    await settle(fixture);

    click(el, 'button[type=submit]');
    await settle(fixture);
    const first = http.expectOne('/api/movements');
    expect(first.request.body).toMatchObject({ type: 'IN', productId: PRODUCT.id, quantity: '10', unitCost: '6.80' });
    const key = first.request.headers.get('Idempotency-Key');
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    first.error(new ProgressEvent('error'), { status: 0, statusText: '' });
    await settle(fixture);
    expect(text(el)).toContain('no se duplicará');

    click(el, 'button[type=submit]');
    await settle(fixture);
    const retry = http.expectOne('/api/movements');
    expect(retry.request.headers.get('Idempotency-Key')).toBe(key);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    retry.flush({ id: 'm1', movementNo: '41', sku: PRODUCT.sku, balanceAfter: '22.000', uom: 'UND' });
    await settle(fixture);
    expect(navigate).toHaveBeenCalledWith(['/kardex', 'm1']);
  });

  it('muestra los errores de campo que devuelve la API', async () => {
    const { fixture, http, el } = await mount(NewMovementPage, { url: `/kardex/nuevo?producto=${PRODUCT.id}&tipo=WASTE` });
    http.expectOne(`/api/products/${PRODUCT.id}`).flush(PRODUCT);
    await settle(fixture);
    type(el, '#qty', '2');
    await settle(fixture);
    click(el, 'button[type=submit]');
    await settle(fixture);
    http
      .expectOne('/api/movements')
      .flush(
        { statusCode: 409, error: 'INSUFFICIENT_STOCK', message: 'Stock insuficiente: hay 1 UND', issues: [{ path: 'quantity', message: 'Hay 1 UND disponibles' }] },
        { status: 409, statusText: 'Conflict' },
      );
    await settle(fixture);
    expect(text(el)).toContain('Stock insuficiente');
    expect(text(el)).toContain('Hay 1 UND disponibles');
    // vuelve a leer el saldo
    http.expectOne(`/api/products/${PRODUCT.id}`).flush({ ...PRODUCT, quantity: '1.000' });
  });
});
