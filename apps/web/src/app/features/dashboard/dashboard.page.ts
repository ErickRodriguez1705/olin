import { ChangeDetectionStrategy, Component } from '@angular/core';
import { DashboardStore } from './dashboard.store';
import { AlertsPanel } from './widgets/alerts-panel';
import { KpiRow } from './widgets/kpi-row';
import { RecentMovements } from './widgets/recent-movements';
import { StatusDonut } from './widgets/status-donut';
import { StockTrend } from './widgets/stock-trend';

@Component({
  selector: 'ik-dashboard-page',
  imports: [KpiRow, StockTrend, StatusDonut, RecentMovements, AlertsPanel],
  providers: [DashboardStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dashboard">
      <ik-kpi-row />
      <div class="row">
        <ik-stock-trend />
        <ik-status-donut />
      </div>
      <div class="row">
        <ik-recent-movements />
        <ik-alerts-panel />
      </div>
    </div>
  `,
  styles: `
    .dashboard { display: grid; gap: var(--sp-5); }
    .row { display: grid; grid-template-columns: minmax(0, 2fr) minmax(300px, 1fr); gap: var(--sp-5); align-items: start; }
    @media (max-width: 1100px) { .row { grid-template-columns: 1fr; } }
  `,
})
export class DashboardPage {}
