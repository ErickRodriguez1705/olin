import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { apiInterceptor } from '../../core/http/api.interceptor';
import { Chart } from '../../shared/charts/chart';
import alerts from '../../../environments/demo-data/alerts.json';
import distribution from '../../../environments/demo-data/distribution.json';
import kpis from '../../../environments/demo-data/kpis.json';
import movements from '../../../environments/demo-data/movements.json';
import trend from '../../../environments/demo-data/trend.json';
import { DashboardPage } from './dashboard.page';
import { StatusDonut } from './widgets/status-donut';
import { StockTrend } from './widgets/stock-trend';

// jsdom no tiene canvas: el gráfico se reemplaza por un marcador.
@Component({ selector: 'ik-chart', template: '<div class="chart-stub"></div>' })
class ChartStub {
  readonly option = input<unknown>();
  readonly height = input(240);
  readonly ariaLabel = input('');
}

async function setup() {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), provideHttpClient(withInterceptors([apiInterceptor])), provideHttpClientTesting()],
  });
  for (const cmp of [StockTrend, StatusDonut]) {
    TestBed.overrideComponent(cmp, { remove: { imports: [Chart] }, add: { imports: [ChartStub] } });
  }
  const fixture = TestBed.createComponent(DashboardPage);
  fixture.detectChanges();
  return { fixture, http: TestBed.inject(HttpTestingController), el: fixture.nativeElement as HTMLElement };
}

// No se usa whenStable: las peticiones abiertas cuentan como trabajo pendiente.
const settle = async (fixture: { detectChanges(): void }) => {
  for (let i = 0; i < 3; i++) {
    TestBed.tick();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
  }
};

describe('DashboardPage', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify({ ignoreCancelled: true }));

  it('muestra skeletons con la forma exacta mientras carga', async () => {
    const { fixture, http, el } = await setup();
    await settle(fixture);

    // 4 tarjetas KPI de 112 px, en estado de carga
    const kpiCards = el.querySelectorAll('ik-kpi-card .kpi');
    expect(kpiCards.length).toBe(4);
    kpiCards.forEach((c) => expect(c.getAttribute('aria-busy')).toBe('true'));
    // 8 filas de tabla y 5 alertas de skeleton
    expect(el.querySelectorAll('ik-recent-movements tr.sk-row').length).toBe(8);
    expect(el.querySelectorAll('ik-alerts-panel li.sk-item').length).toBe(5);
    // círculo de 160 px para la dona
    const ring = el.querySelector<HTMLElement>('ik-status-donut ik-skeleton.sk-circle');
    expect(ring?.style.width).toBe('160px');
    expect(ring?.style.height).toBe('160px');

    // Pide cada widget por separado
    for (const url of ['/api/dashboard/kpis', '/api/dashboard/stock-trend?days=30', '/api/dashboard/status-distribution', '/api/movements/recent?limit=8', '/api/alerts?status=active&limit=5']) {
      const req = http.expectOne(url);
      expect(req.request.withCredentials).toBe(true);
      req.flush([]);
    }
  });

  it('pinta los datos y deja cada widget independiente', async () => {
    const { fixture, http, el } = await setup();
    await settle(fixture);

    http.expectOne('/api/dashboard/kpis').flush(kpis);
    http.expectOne('/api/movements/recent?limit=8').flush(movements);
    http.expectOne('/api/alerts?status=active&limit=5').flush(alerts);
    http.expectOne('/api/dashboard/status-distribution').flush(distribution);
    // el gráfico falla: solo ese widget muestra error
    http.expectOne('/api/dashboard/stock-trend?days=30').flush({ statusCode: 500, error: 'INTERNAL', message: 'Ocurrió un error inesperado' }, { status: 500, statusText: 'Error' });
    await settle(fixture);

    const values = [...el.querySelectorAll('ik-kpi-card .value')].map((v) => v.textContent?.trim());
    expect(values[0]).toBe(String(kpis.totalSkus));
    expect(el.querySelectorAll('ik-recent-movements tbody tr').length).toBe(movements.length);
    expect(el.querySelector('ik-recent-movements tbody')?.textContent).toContain(movements[0].sku);
    expect(el.querySelectorAll('ik-alerts-panel li.item:not(.sk-item)').length).toBe(alerts.length);
    expect(el.querySelector('ik-status-donut .total')?.textContent?.trim()).toBe(String(kpis.totalSkus));

    const trendError = el.querySelector('ik-stock-trend ik-widget-error');
    expect(trendError?.textContent).toContain('Reintentar');
    expect(el.querySelectorAll('ik-widget-error').length).toBe(1);

    // reintentar vuelve a pedir solo ese widget
    trendError!.querySelector('button')!.click();
    await settle(fixture);
    http.expectOne('/api/dashboard/stock-trend?days=30').flush(trend);
    await settle(fixture);
    expect(el.querySelector('ik-stock-trend .chart-stub')).not.toBeNull();
  });
});
