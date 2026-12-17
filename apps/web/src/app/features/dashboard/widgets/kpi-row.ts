import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { QtyPipe } from '../../../shared/pipes/format';
import { KpiCard } from '../../../shared/ui/kpi-card/kpi-card';
import { DashboardStore } from '../dashboard.store';
import { WidgetError } from './widget-error';

const qty = new QtyPipe();
const int = new Intl.NumberFormat('es-PE');

@Component({
  selector: 'ik-kpi-row',
  imports: [KpiCard, WidgetError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (store.kpis.error() && !store.kpis.hasValue()) {
      <div class="card"><ik-widget-error height="110px" [error]="store.kpis.error()" (retry)="store.kpis.reload()" /></div>
    } @else {
      <div class="kpis">
        <ik-kpi-card label="Total de SKUs" [value]="totalSkus()" hint="Productos activos" [loading]="loading()" />
        <ik-kpi-card label="Unidades en stock" [value]="totalUnits()" hint="Suma de todos los almacenes" [loading]="loading()" />
        <ik-kpi-card label="Alertas de stock bajo" [value]="alerts()" [hint]="alertsHint()" [tone]="alertsTone()" [loading]="loading()" />
        <ik-kpi-card label="Movimientos del mes" [value]="movements()" [hint]="movementsHint()" [loading]="loading()" />
      </div>
    }
  `,
  styles: `
    .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--sp-5); }
    @media (max-width: 1100px) { .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  `,
})
export class KpiRow {
  protected readonly store = inject(DashboardStore);
  private readonly k = computed(() => (this.store.kpis.hasValue() ? this.store.kpis.value() : null));

  protected readonly loading = computed(() => !this.store.kpis.hasValue());
  protected readonly totalSkus = computed(() => int.format(this.k()?.totalSkus ?? 0));
  protected readonly totalUnits = computed(() => qty.transform(this.k()?.totalUnits ?? '0', 0));
  protected readonly alerts = computed(() => int.format(this.k()?.activeAlerts ?? 0));
  protected readonly alertsTone = computed(() => {
    const k = this.k();
    if (!k || k.activeAlerts === 0) return 'neutral' as const;
    return k.criticalAlerts > 0 ? ('danger' as const) : ('warn' as const);
  });
  protected readonly alertsHint = computed(() => {
    const k = this.k();
    if (!k) return '';
    if (k.activeAlerts === 0) return 'Todo el stock sobre el mínimo';
    return k.criticalAlerts === 1 ? '1 crítica o agotada' : `${int.format(k.criticalAlerts)} críticas o agotadas`;
  });
  protected readonly movements = computed(() => int.format(this.k()?.movementsThisMonth ?? 0));
  protected readonly movementsHint = computed(() => {
    const k = this.k();
    return k ? `Mes anterior completo: ${int.format(k.movementsLastMonth)}` : '';
  });
}
