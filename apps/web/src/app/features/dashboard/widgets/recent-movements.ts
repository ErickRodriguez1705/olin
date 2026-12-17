import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { MovementType } from '@ik/contracts';
import { formatDateTime, QtyPipe, RelativeDatePipe } from '../../../shared/pipes/format';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { DashboardStore, RECENT_MOVEMENTS } from '../dashboard.store';
import { WidgetError } from './widget-error';

const TYPE: Record<MovementType, { label: string; badge: string }> = {
  IN: { label: 'Ingreso', badge: 'badge-ok' },
  OUT: { label: 'Salida', badge: 'badge-info' },
  WASTE: { label: 'Merma', badge: 'badge-warn' },
  ADJUSTMENT: { label: 'Ajuste', badge: 'badge-neutral' },
};

@Component({
  selector: 'ik-recent-movements',
  imports: [Skeleton, WidgetError, QtyPipe, RelativeDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card movements" [attr.aria-busy]="!store.movements.hasValue()">
      <header class="card-header">
        <div>
          <h2 class="card-title">Movimientos recientes</h2>
          <span class="card-subtitle">Últimos {{ rowsCount }} registros del Kardex</span>
        </div>
      </header>
      @if (store.movements.error()) {
        <ik-widget-error height="360px" [error]="store.movements.error()" (retry)="store.movements.reload()" />
      } @else {
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">N.º</th>
                <th scope="col">Producto</th>
                <th scope="col">Tipo</th>
                <th scope="col" class="r">Cantidad</th>
                <th scope="col" class="r">Saldo</th>
                <th scope="col">Usuario</th>
                <th scope="col" class="r">Cuándo</th>
              </tr>
            </thead>
            <tbody>
              @if (store.movements.hasValue()) {
                @for (m of rows(); track m.id) {
                  <tr>
                    <td class="mono muted">{{ m.movementNo }}</td>
                    <td class="product">
                      <span class="sku mono">{{ m.sku }}</span>
                      <span class="pname">{{ m.productName }}</span>
                    </td>
                    <td><span class="badge" [class]="type[m.type].badge">{{ type[m.type].label }}</span></td>
                    <td class="r num" [class.neg]="m.direction === -1">
                      {{ m.direction === 1 ? '+' : '−' }}{{ m.quantity | qty }} <span class="uom">{{ m.uom }}</span>
                    </td>
                    <td class="r num">{{ m.balanceAfter | qty }}</td>
                    <td class="muted ellipsis">{{ m.userName }}</td>
                    <td class="r muted" [attr.title]="when(m.occurredAt)">{{ m.occurredAt | relativeDate }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="7" class="empty">Aún no hay movimientos registrados.</td></tr>
                }
              } @else {
                @for (i of skeletonRows; track i) {
                  <tr class="sk-row">
                    <td><ik-skeleton [width]="88" /></td>
                    <td><ik-skeleton [width]="i % 2 ? 180 : 140" /></td>
                    <td><ik-skeleton [width]="64" [height]="20" radius="999px" /></td>
                    <td class="r"><ik-skeleton class="ml" [width]="56" /></td>
                    <td class="r"><ik-skeleton class="ml" [width]="40" /></td>
                    <td><ik-skeleton [width]="80" /></td>
                    <td class="r"><ik-skeleton class="ml" [width]="72" /></td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
  styles: `
    .movements { padding-bottom: var(--sp-2); }
    .table-wrap { overflow-x: auto; margin-top: var(--sp-3); }
    table { width: 100%; border-collapse: collapse; font-size: var(--text-sm); }
    th { height: 36px; padding: 0 var(--sp-3); text-align: left; font-size: var(--text-xs); font-weight: 500; color: var(--text-muted); background: var(--surface-muted); border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); white-space: nowrap; }
    th:first-child, td:first-child { padding-left: var(--sp-5); }
    th:last-child, td:last-child { padding-right: var(--sp-5); }
    td { height: 40px; padding: 0 var(--sp-3); border-bottom: 1px solid var(--border); white-space: nowrap; }
    tbody tr:last-child td { border-bottom: 0; }
    tbody tr:not(.sk-row):hover td { background: #fafbfc; }
    .r { text-align: right; }
    .muted { color: var(--text-muted); }
    .neg { color: var(--text); }
    .uom { color: var(--text-muted); font-size: var(--text-xs); }
    .product { display: flex; align-items: baseline; gap: var(--sp-2); max-width: 280px; }
    .sku { color: var(--text-muted); flex: none; }
    .pname { overflow: hidden; text-overflow: ellipsis; }
    .ellipsis { max-width: 120px; overflow: hidden; text-overflow: ellipsis; }
    .ml { margin-left: auto; }
    .empty { text-align: center; color: var(--text-muted); height: 120px; }
  `,
})
export class RecentMovements {
  protected readonly store = inject(DashboardStore);
  protected readonly type = TYPE;
  protected readonly rowsCount = RECENT_MOVEMENTS;
  protected readonly skeletonRows = Array.from({ length: RECENT_MOVEMENTS }, (_, i) => i);
  protected readonly rows = computed(() => (this.store.movements.hasValue() ? this.store.movements.value() : []));
  protected when(v: string) {
    return formatDateTime(v);
  }
}
