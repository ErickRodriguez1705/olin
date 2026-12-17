import type { AlertInboxItem } from '@ik/contracts';
import { AUDITOR, click, mount, OPERATOR, settle, text } from '../../../testing/helpers';
import { AlertsPage } from './alerts.page';

const ALERT: AlertInboxItem = {
  id: 'a1',
  level: 'CRITICAL',
  status: 'OPEN',
  productId: 'p1',
  sku: 'ARR-005',
  productName: 'Arroz extra 5 kg',
  uom: 'UND',
  quantity: '3.000',
  quantityAtTrigger: '4.000',
  threshold: '10.000',
  minStock: '10.000',
  reorderPoint: '20.000',
  createdAt: '2026-12-16T15:00:00Z',
  updatedAt: '2026-12-16T15:00:00Z',
  acknowledgedAt: null,
  acknowledgedByName: null,
  resolvedAt: null,
};
const SUMMARY = { active: 1, open: 1, outOfStock: 0, critical: 1, low: 0 };

describe('AlertsPage', () => {
  it('reconoce una alerta y recarga el contador', async () => {
    const { fixture, http, el } = await mount(AlertsPage, { user: OPERATOR, url: '/alertas' });
    http.expectOne('/api/alerts/summary').flush(SUMMARY);
    await settle(fixture);
    http.expectOne((r) => r.url.startsWith('/api/alerts/inbox')).flush({ items: [ALERT], total: 1, page: 1, pageSize: 25 });
    await settle(fixture);
    expect(text(el)).toContain('Arroz extra 5 kg');
    expect(text(el)).toContain('Crítico');

    click(el, 'button', 'Reconocer');
    await settle(fixture);
    http.expectOne('/api/alerts/a1/acknowledge').flush({ ...ALERT, status: 'ACKNOWLEDGED' });
    await settle(fixture);
    http.expectOne('/api/alerts/summary').flush({ ...SUMMARY, open: 0 });
    http.expectOne((r) => r.url.startsWith('/api/alerts/inbox')).flush({ items: [{ ...ALERT, status: 'ACKNOWLEDGED', acknowledgedByName: 'Luis Rojas' }], total: 1, page: 1, pageSize: 25 });
    await settle(fixture);
    expect(text(el)).toContain('Reconocida');
  });

  it('el Auditor ve la bandeja sin botones de acción', async () => {
    const { fixture, http, el } = await mount(AlertsPage, { user: AUDITOR, url: '/alertas' });
    http.expectOne('/api/alerts/summary').flush(SUMMARY);
    await settle(fixture);
    http.expectOne((r) => r.url.startsWith('/api/alerts/inbox')).flush({ items: [ALERT], total: 1, page: 1, pageSize: 25 });
    await settle(fixture);
    expect(text(el)).toContain('Arroz extra 5 kg');
    expect(text(el)).not.toContain('Reconocer');
    expect(text(el)).not.toContain('Registrar ingreso');
  });
});
