import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { AlertLevel } from '@ik/contracts';
import { QtyPipe } from '../../../shared/pipes/format';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ACTIVE_ALERTS, DashboardStore } from '../dashboard.store';
import { WidgetError } from './widget-error';

const LEVEL: Record<AlertLevel, { label: string; badge: string; bar: string }> = {
  OUT_OF_STOCK: { label: 'Agotado', badge: 'badge-danger', bar: 'var(--danger-chart)' },
  CRITICAL: { label: 'Crítico', badge: 'badge-danger', bar: 'var(--danger-chart)' },
  LOW: { label: 'Bajo', badge: 'badge-warn', bar: 'var(--warn-chart)' },
};

@Component({
  selector: 'ik-alerts-panel',
  imports: [Skeleton, WidgetError, QtyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside class="card alerts" aria-labelledby="alerts-title" [attr.aria-busy]="!store.alerts.hasValue()">
      <header class="card-header">
        <div>
          <h2 id="alerts-title" class="card-title">Alertas activas</h2>
          <span class="card-subtitle">De la más urgente a la menos urgente</span>
        </div>
        @if (store.kpis.hasValue()) {
          <span class="count num">{{ store.kpis.value().activeAlerts }}</span>
        }
      </header>
      @if (store.alerts.error()) {
        <ik-widget-error height="320px" [error]="store.alerts.error()" (retry)="store.alerts.reload()" />
      } @else {
        <ul class="list">
          @if (store.alerts.hasValue()) {
            @for (a of items(); track a.id) {
              <li class="item" [style.--bar]="level[a.level].bar">
                <div class="top">
                  <span class="pname">{{ a.productName }}</span>
                  <span class="badge" [class]="level[a.level].badge">{{ level[a.level].label }}</span>
                </div>
                <div class="bottom">
                  <span class="mono sku">{{ a.sku }}</span>
                  <span class="num stock">
                    Stock <strong>{{ a.quantity | qty }}</strong> / mín. {{ a.threshold | qty }} {{ a.uom }}
                  </span>
                </div>
              </li>
            } @empty {
              <li class="empty">No hay alertas activas. Todo el stock está sobre el mínimo.</li>
            }
          } @else {
            @for (i of skeletonItems; track i) {
              <li class="item sk-item">
                <div class="top"><ik-skeleton [width]="i % 2 ? 150 : 120" /><ik-skeleton [width]="58" [height]="20" radius="999px" /></div>
                <div class="bottom"><ik-skeleton [width]="64" [height]="10" /><ik-skeleton [width]="110" [height]="10" /></div>
              </li>
            }
          }
        </ul>
      }
    </aside>
  `,
  styles: `
    .alerts { padding-bottom: var(--sp-2); }
    .count { min-width: 24px; height: 22px; padding: 0 8px; display: inline-grid; place-items: center; border-radius: 999px; background: var(--danger-soft); color: var(--danger); font-size: var(--text-xs); font-weight: 600; }
    .list { list-style: none; margin: var(--sp-3) 0 0; padding: 0; }
    .item { position: relative; height: 64px; display: grid; align-content: center; gap: 6px; padding: 0 var(--sp-5) 0 calc(var(--sp-5) + 4px); border-top: 1px solid var(--border); }
    .item::before { content: ''; position: absolute; left: var(--sp-5); top: 14px; bottom: 14px; width: 2px; border-radius: 2px; background: var(--bar, transparent); }
    .sk-item::before { display: none; }
    .top, .bottom { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); padding-left: 8px; }
    .pname { font-size: var(--text-sm); font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sku { color: var(--text-muted); }
    .stock { font-size: var(--text-xs); color: var(--text-muted); white-space: nowrap; }
    .stock strong { color: var(--text); font-weight: 600; }
    .empty { padding: var(--sp-6) var(--sp-5); color: var(--text-muted); font-size: var(--text-sm); border-top: 1px solid var(--border); }
  `,
})
export class AlertsPanel {
  protected readonly store = inject(DashboardStore);
  protected readonly level = LEVEL;
  protected readonly skeletonItems = Array.from({ length: ACTIVE_ALERTS }, (_, i) => i);
  protected readonly items = computed(() => (this.store.alerts.hasValue() ? this.store.alerts.value() : []));
}
