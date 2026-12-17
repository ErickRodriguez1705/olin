import type { Category, ProductDetail, Uom } from '@ik/contracts';
import { click, mount, settle, text, type } from '../../../testing/helpers';
import { ProductFormPage } from './product-form.page';

const CATS: Category[] = [{ id: '22222222-2222-4222-8222-222222222222', name: 'Abarrotes', isActive: true, productCount: 3 }];
const UNITS: Uom[] = [{ id: 1, code: 'UND', name: 'Unidad', decimals: 0, productCount: 3 }];
const P = {
  id: '11111111-1111-4111-8111-111111111111', sku: 'ACE-001', name: 'Aceite', categoryName: 'Abarrotes', uom: 'UND', uomDecimals: 0,
  quantity: '0.000', avgCost: '0.0000', stockValue: '0.00', minStock: '10.000', reorderPoint: '20.000', status: 'OUT_OF_STOCK',
  isActive: true, updatedAt: '', description: null, categoryId: CATS[0].id, uomId: 1, version: 3, createdAt: '', createdByName: '', updatedByName: '', movementCount: 2,
} satisfies ProductDetail;

describe('ProductFormPage', () => {
  it('envía solo lo que cambió con la versión y avisa si otra persona guardó antes', async () => {
    const { fixture, http, el } = await mount(ProductFormPage, { url: `/productos/${P.id}/editar`, inputs: { id: P.id } });
    http.expectOne('/api/categories').flush(CATS);
    http.expectOne('/api/units').flush(UNITS);
    http.expectOne(`/api/products/${P.id}`).flush(P);
    await settle(fixture);
    // la unidad queda bloqueada porque ya hay movimientos
    expect(el.querySelector<HTMLSelectElement>('#uom')!.disabled).toBe(true);

    type(el, '#name', 'Aceite vegetal 1 L');
    await settle(fixture);
    click(el, 'button[type=submit]');
    await settle(fixture);
    const req = http.expectOne(`/api/products/${P.id}`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ version: 3, name: 'Aceite vegetal 1 L' });
    req.flush({ statusCode: 409, error: 'VERSION_CONFLICT', message: 'Versión desactualizada' }, { status: 409, statusText: 'Conflict' });
    await settle(fixture);
    expect(text(el)).toContain('Otra persona guardó cambios');
  });

  it('valida en el navegador con el mismo esquema que la API', async () => {
    const { fixture, http, el } = await mount(ProductFormPage, { url: '/productos/nuevo' });
    http.expectOne('/api/categories').flush(CATS);
    http.expectOne('/api/units').flush(UNITS);
    await settle(fixture);
    type(el, '#sku', 'a');
    type(el, '#min', '20');
    type(el, '#rop', '5');
    await settle(fixture);
    click(el, 'button[type=submit]');
    await settle(fixture);
    expect(text(el)).toContain('SKU de 3 a 40 caracteres');
    http.expectNone('/api/products');

    // Con los campos básicos válidos aparece la regla entre mínimo y reorden.
    type(el, '#sku', 'ACE-002');
    type(el, '#name', 'Aceite de oliva');
    const cat = el.querySelector<HTMLSelectElement>('#cat')!;
    cat.value = cat.options[1].value;
    cat.dispatchEvent(new Event('change'));
    const uom = el.querySelector<HTMLSelectElement>('#uom')!;
    uom.value = uom.options[1].value;
    uom.dispatchEvent(new Event('change'));
    await settle(fixture);
    click(el, 'button[type=submit]');
    await settle(fixture);
    http.match((r) => r.url.startsWith('/api/products/sku-available')).forEach((r) => r.flush({ available: true }));
    expect(text(el)).toContain('El punto de reorden debe ser mayor o igual al stock mínimo');
    http.expectNone('/api/products');
  });
});
