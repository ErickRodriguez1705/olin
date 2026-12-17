import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Chart } from '../../../shared/charts/chart';
import { cssVar, type EChartsOption } from '../../../shared/charts/echarts-setup';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { DashboardStore } from '../dashboard.store';
import { WidgetError } from './widget-error';

type Metric = 'units' | 'value';
const dayFmt = new Intl.DateTimeFormat('es-PE', { day: '2-digit', month: 'short', timeZone: 'UTC' });
const intFmt = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 0 });
const moneyFmt = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN', maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('es-PE', { notation: 'compact', maximumFractionDigits: 1 });

@Component({
  selector: 'ik-stock-trend',
  imports: [Chart, Skeleton, WidgetError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card trend" [attr.aria-busy]="!store.trend.hasValue()">
      <header class="card-header">
        <div>
          <h2 class="card-title">Evolución del stock</h2>
          <span class="card-subtitle">Saldo al cierre de cada día, últimos 30 días</span>
        </div>
        <div class="segmented" role="group" aria-label="Métrica">
          <button type="button" [class.on]="metric() === 'units'" [attr.aria-pressed]="metric() === 'units'" (click)="metric.set('units')">Unidades</button>
          <button type="button" [class.on]="metric() === 'value'" [attr.aria-pressed]="metric() === 'value'" (click)="metric.set('value')">Valor S/</button>
        </div>
      </header>
      <div class="body">
        @if (store.trend.error()) {
          <ik-widget-error height="252px" [error]="store.trend.error()" (retry)="store.trend.reload()" />
        } @else if (store.trend.hasValue()) {
          <ik-chart [option]="option()" [height]="252" ariaLabel="Gráfico de evolución del stock de los últimos 30 días" />
        } @else {
          <div class="sk-chart">
            <div class="sk-axis">
              @for (i of [0, 1, 2, 3, 4]; track i) { <ik-skeleton [width]="32" [height]="10" /> }
            </div>
            <ik-skeleton class="sk-plot" height="212px" radius="6px" />
          </div>
        }
      </div>
    </section>
  `,
  styles: `
    .trend { height: 320px; display: grid; grid-template-rows: 60px 1fr; }
    .body { padding: 0 var(--sp-3) var(--sp-2); }
    .segmented { display: inline-flex; border: 1px solid var(--border); border-radius: var(--radius); padding: 2px; background: var(--surface-muted); }
    .segmented button { border: 0; background: transparent; height: 26px; padding: 0 10px; border-radius: 4px; font-size: var(--text-xs); font-weight: 500; color: var(--text-secondary); cursor: pointer; }
    .segmented button.on { background: var(--surface); color: var(--text); box-shadow: var(--shadow-xs); }
    .sk-chart { height: 252px; display: grid; grid-template-columns: 40px 1fr; gap: var(--sp-2); padding: var(--sp-4) var(--sp-3) var(--sp-6); }
    .sk-axis { display: flex; flex-direction: column; justify-content: space-between; }
  `,
})
export class StockTrend {
  protected readonly store = inject(DashboardStore);
  protected readonly metric = signal<Metric>('units');

  protected readonly option = computed<EChartsOption>(() => {
    const points = this.store.trend.hasValue() ? this.store.trend.value() : [];
    const metric = this.metric();
    const primary = cssVar('--chart-1');
    const grid = cssVar('--chart-grid');
    const muted = cssVar('--text-muted');
    const border = cssVar('--border');
    const fmt = metric === 'units' ? (v: number) => intFmt.format(v) : (v: number) => moneyFmt.format(v);

    return {
      animationDuration: 300,
      grid: { left: 52, right: 16, top: 16, bottom: 28 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#fff',
        borderColor: border,
        borderWidth: 1,
        padding: [8, 10],
        textStyle: { color: '#101828', fontSize: 12 },
        extraCssText: 'box-shadow:0 4px 12px rgb(16 24 40 / 0.08);font-variant-numeric:tabular-nums;',
        valueFormatter: (v: unknown) => fmt(Number(v)),
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: points.map((p) => dayFmt.format(new Date(`${p.day}T00:00:00Z`))),
        axisLine: { lineStyle: { color: border } },
        axisTick: { show: false },
        axisLabel: { color: muted, fontSize: 11, interval: 6 },
      },
      yAxis: {
        type: 'value',
        scale: true,
        splitNumber: 4,
        splitLine: { lineStyle: { color: grid } },
        axisLabel: { color: muted, fontSize: 11, formatter: (v: number) => compact.format(v) },
      },
      series: [
        {
          name: metric === 'units' ? 'Unidades' : 'Valor',
          type: 'line',
          smooth: false,
          showSymbol: false,
          symbolSize: 6,
          lineStyle: { width: 2, color: primary },
          itemStyle: { color: primary },
          // relleno plano y muy tenue: sin degradados
          areaStyle: { color: 'rgba(30, 58, 95, 0.06)' },
          data: points.map((p) => Number(metric === 'units' ? p.units : p.value)),
        },
      ],
    };
  });
}
