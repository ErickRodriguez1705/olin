import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { StockStatus } from '@ik/contracts';
import { Chart } from '../../../shared/charts/chart';
import { cssVar, type EChartsOption } from '../../../shared/charts/echarts-setup';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { DashboardStore } from '../dashboard.store';
import { WidgetError } from './widget-error';

const STATUS: Record<StockStatus, { label: string; color: string }> = {
  NORMAL: { label: 'Normal', color: '--ok-chart' },
  LOW: { label: 'Bajo', color: '--warn-chart' },
  CRITICAL: { label: 'Crítico', color: '--danger-chart' },
  OUT_OF_STOCK: { label: 'Agotado', color: '--neutral' },
};

@Component({
  selector: 'ik-status-donut',
  imports: [Chart, Skeleton, WidgetError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card donut" [attr.aria-busy]="!store.distribution.hasValue()">
      <header class="card-header">
        <div>
          <h2 class="card-title">Estado del inventario</h2>
          <span class="card-subtitle">Productos activos por nivel de stock</span>
        </div>
      </header>
      @if (store.distribution.error()) {
        <ik-widget-error height="252px" [error]="store.distribution.error()" (retry)="store.distribution.reload()" />
      } @else {
        <div class="body">
          <div class="ring">
            @if (store.distribution.hasValue()) {
              <ik-chart [option]="option()" [height]="160" [ariaLabel]="ariaLabel()" />
              <div class="center"><span class="total num">{{ total() }}</span><span class="total-label">SKUs</span></div>
            } @else {
              <ik-skeleton [circle]="true" [width]="160" [height]="160" />
            }
          </div>
          <ul class="legend">
            @for (item of legend(); track item.status) {
              <li>
                @if (store.distribution.hasValue()) {
                  <span class="dot" [style.background]="item.color"></span>
                  <span class="name">{{ item.label }}</span>
                  <span class="count num">{{ item.count }}</span>
                  <span class="pct num">{{ item.pct }}</span>
                } @else {
                  <ik-skeleton [width]="8" [height]="8" [circle]="true" />
                  <ik-skeleton [width]="64" [height]="12" />
                  <ik-skeleton class="count" [width]="24" [height]="12" />
                  <ik-skeleton [width]="32" [height]="12" />
                }
              </li>
            }
          </ul>
        </div>
      }
    </section>
  `,
  styles: `
    .donut { height: 320px; display: grid; grid-template-rows: 60px 1fr; }
    .body { display: grid; grid-template-columns: 160px 1fr; align-items: center; gap: var(--sp-5); padding: 0 var(--sp-5) var(--sp-4); }
    .ring { position: relative; width: 160px; height: 160px; }
    .center { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; pointer-events: none; }
    .total { font-size: 22px; font-weight: 600; line-height: 1.1; }
    .total-label { font-size: var(--text-xs); color: var(--text-muted); }
    .legend { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sp-3); }
    .legend li { display: grid; grid-template-columns: 8px 1fr 28px 40px; align-items: center; gap: var(--sp-2); height: 20px; font-size: var(--text-sm); }
    .dot { width: 8px; height: 8px; border-radius: 50%; }
    .name { color: var(--text-secondary); }
    .count { text-align: right; font-weight: 600; justify-self: end; }
    .pct { text-align: right; color: var(--text-muted); font-size: var(--text-xs); }
  `,
})
export class StatusDonut {
  protected readonly store = inject(DashboardStore);
  private readonly items = computed(() => (this.store.distribution.hasValue() ? this.store.distribution.value() : []));

  protected readonly total = computed(() => this.items().reduce((s, i) => s + i.count, 0));

  protected readonly legend = computed(() => {
    const total = this.total();
    return (Object.keys(STATUS) as StockStatus[]).map((status) => {
      const count = this.items().find((i) => i.status === status)?.count ?? 0;
      return {
        status,
        label: STATUS[status].label,
        color: cssVar(STATUS[status].color),
        count,
        pct: total ? `${Math.round((count / total) * 100)} %` : '0 %',
      };
    });
  });

  protected readonly ariaLabel = computed(() =>
    this.legend().map((l) => `${l.label}: ${l.count}`).join(', '),
  );

  protected readonly option = computed<EChartsOption>(() => ({
    animationDuration: 300,
    tooltip: {
      trigger: 'item',
      backgroundColor: '#fff',
      borderColor: cssVar('--border'),
      textStyle: { color: '#101828', fontSize: 12 },
      formatter: '{b}: {c} ({d} %)',
    },
    series: [
      {
        type: 'pie',
        radius: ['68%', '96%'],
        padAngle: 1.5,
        itemStyle: { borderRadius: 2 },
        label: { show: false },
        emphasis: { scale: false },
        data: this.legend()
          .filter((l) => l.count > 0)
          .map((l) => ({ name: l.label, value: l.count, itemStyle: { color: l.color } })),
      },
    ],
  }));
}
