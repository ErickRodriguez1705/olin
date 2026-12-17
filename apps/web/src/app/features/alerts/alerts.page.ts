import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ALERT_LEVELS, type AlertInboxItem, type OffsetPage } from '@ik/contracts';
import { AlertSummaryStore } from '../../core/alerts/alert-summary';
import { AuthStore } from '../../core/auth/auth.store';
import { LiveEvents } from '../../core/events/live-events';
import { Api } from '../../core/http/api';
import { toApiError } from '../../core/http/api-error';
import { ToastService } from '../../core/ui/toast';
import { QtyPipe, RelativeDatePipe } from '../../shared/pipes/format';
import { ALERT_STATUS_BADGE, LEVEL_BADGE } from '../../shared/ui/badges';
import { Pager } from '../../shared/ui/pager';
import { Skeleton } from '../../shared/ui/skeleton/skeleton';
import { qs } from '../../shared/util/forms';

type View = 'active' | 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

/**
 * Bandeja de alertas de stock mínimo. Las abiertas van primero, luego por gravedad y antigüedad.
 * Reconocer una alerta avisa al equipo que alguien se está ocupando; se resuelve sola cuando el stock se repone.
 */
@Component({
  selector: 'ik-alerts-page',
  imports: [FormsModule, RouterLink, QtyPipe, RelativeDatePipe, Pager, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <div class="page-head">
        <div>
          <h2>Alertas</h2>
          <p>Productos por debajo del punto de reorden. Se cierran solas cuando el saldo se recupera.</p>
        </div>
      </div>

      @if (summary.summary.value(); as s) {
        <div class="kpi-strip">
          <div><span>Agotados</span><strong class="num text-danger">{{ s.outOfStock }}</strong></div>
          <div><span>Críticos</span><strong class="num text-danger">{{ s.critical }}</strong></div>
          <div><span>Bajos</span><strong class="num warn-text">{{ s.low }}</strong></div>
          <div><span>Sin reconocer</span><strong class="num">{{ s.open }}</strong></div>
        </div>
      }

      <div class="card">
        <div class="tabs" role="tablist" aria-label="Estado de las alertas">
          @for (t of tabs; track t.view) {
            <button class="tab" type="button" role="tab" [attr.aria-selected]="view() === t.view" (click)="set({ vista: t.view === 'active' ? null : t.view })">
              {{ t.label }}
              @if (t.view === 'active' && summary.active()) {
                <span class="count">{{ summary.active() }}</span>
              }
              @if (t.view === 'OPEN' && summary.open()) {
                <span class="count">{{ summary.open() }}</span>
              }
            </button>
          }
        </div>
        <form class="filters" (ngSubmit)="set({ q: q.trim() || null })">
          <div class="field grow">
            <label for="a-q">Buscar</label>
            <input id="a-q" class="input" type="search" name="q" placeholder="SKU o producto" [(ngModel)]="q" />
          </div>
          <div class="field">
            <label for="a-lvl">Nivel</label>
            <select id="a-lvl" class="select" [value]="params()['nivel'] ?? ''" (change)="set({ nivel: $any($event.target).value || null })">
              <option value="">Todos</option>
              @for (l of levels; track l) {
                <option [value]="l">{{ levelBadge[l].label }}</option>
              }
            </select>
          </div>
          <button class="btn btn-sm" type="submit">Buscar</button>
        </form>

        @if (list.error()) {
          <div class="empty-state" role="alert"><strong>No se pudo cargar la bandeja</strong><button class="btn btn-sm" type="button" (click)="list.reload()">Reintentar</button></div>
        } @else {
          <div class="dt-wrap">
            <table class="dt">
              <caption class="sr-only">Alertas de stock</caption>
              <thead>
                <tr>
                  <th scope="col">Nivel</th>
                  <th scope="col">Producto</th>
                  <th scope="col" class="r">Saldo</th>
                  <th scope="col" class="r">Mínimo</th>
                  <th scope="col" class="r">Reorden</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Desde</th>
                  <th scope="col"><span class="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                @if (list.isLoading() && !page()) {
                  @for (r of [1, 2, 3, 4, 5, 6]; track r) {
                    <tr class="sk-row">
                      <td><ik-skeleton width="64px" height="20px" radius="999px" /></td>
                      <td><ik-skeleton width="220px" /></td>
                      <td class="r"><ik-skeleton width="50px" /></td>
                      <td class="r"><ik-skeleton width="40px" /></td>
                      <td class="r"><ik-skeleton width="40px" /></td>
                      <td><ik-skeleton width="80px" height="20px" radius="999px" /></td>
                      <td><ik-skeleton width="80px" /></td>
                      <td class="r"><ik-skeleton width="140px" height="28px" /></td>
                    </tr>
                  }
                } @else {
                  @for (a of page()?.items ?? []; track a.id) {
                    <tr>
                      <td><span class="badge" [class]="levelBadge[a.level].badge">{{ levelBadge[a.level].label }}</span></td>
                      <td>
                        <a class="row-link cell-product" [routerLink]="['/kardex/producto', a.productId]"><span class="sku mono">{{ a.sku }}</span><span class="pname">{{ a.productName }}</span></a>
                      </td>
                      <td class="r num" [class.text-danger]="a.level !== 'LOW'"><strong>{{ a.quantity | qty }}</strong> <span class="uom">{{ a.uom }}</span></td>
                      <td class="r num muted">{{ a.minStock | qty }}</td>
                      <td class="r num muted">{{ a.reorderPoint | qty }}</td>
                      <td>
                        <span class="badge" [class]="statusBadge[a.status].badge">{{ statusBadge[a.status].label }}</span>
                        @if (a.acknowledgedByName && a.status === 'ACKNOWLEDGED') {
                          <span class="muted" style="font-size: var(--text-xs)"> por {{ a.acknowledgedByName }}</span>
                        }
                      </td>
                      <td class="muted">{{ a.createdAt | relativeDate }}</td>
                      <td class="r">
                        <span class="row-actions">
                          @if (a.status === 'OPEN' && auth.can('alert.acknowledge')) {
                            <button class="btn btn-sm" type="button" [disabled]="busy() === a.id" (click)="ack(a)">Reconocer</button>
                          }
                          @if (a.status !== 'RESOLVED' && auth.can('movement.create')) {
                            <a class="btn btn-sm" routerLink="/kardex/nuevo" [queryParams]="{ producto: a.productId, tipo: 'IN' }">Registrar ingreso</a>
                          }
                        </span>
                      </td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="8" class="empty-state">
                        <strong>{{ view() === 'RESOLVED' ? 'Aún no hay alertas resueltas' : 'Todo en orden' }}</strong>
                        {{ view() === 'RESOLVED' ? '' : 'Ningún producto está por debajo de su punto de reorden.' }}
                      </td>
                    </tr>
                  }
                }
              </tbody>
            </table>
          </div>
          @if (page(); as pg) {
            @if (pg.total > pg.pageSize) {
              <ik-pager [page]="pg.page" [pageSize]="pg.pageSize" [total]="pg.total" (pageChange)="set({ pagina: $event === 1 ? null : $event }, false)" />
            }
          }
        }
      </div>
    </section>
  `,
})
export class AlertsPage {
  protected readonly auth = inject(AuthStore);
  protected readonly summary = inject(AlertSummaryStore);
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly live = inject(LiveEvents);
  private readonly toasts = inject(ToastService);

  protected readonly tabs: { view: View; label: string }[] = [
    { view: 'active', label: 'Activas' },
    { view: 'OPEN', label: 'Sin reconocer' },
    { view: 'ACKNOWLEDGED', label: 'Reconocidas' },
    { view: 'RESOLVED', label: 'Resueltas' },
  ];
  protected readonly levels = ALERT_LEVELS;
  protected readonly levelBadge = LEVEL_BADGE;
  protected readonly statusBadge = ALERT_STATUS_BADGE;
  protected q = this.route.snapshot.queryParamMap.get('q') ?? '';
  protected readonly busy = signal<string | null>(null);

  protected readonly params = toSignal(this.route.queryParams, { initialValue: this.route.snapshot.queryParams }) as () => Record<string, string>;
  protected readonly view = computed(() => (this.params()['vista'] as View) ?? 'active');
  protected readonly list = httpResource<OffsetPage<AlertInboxItem>>(() => {
    const p = this.params();
    this.live.version();
    return `/api/alerts/inbox${qs({ view: this.view(), level: p['nivel'], q: p['q'], page: p['pagina'], pageSize: 25 })}`;
  });
  protected readonly page = computed(() => (this.list.hasValue() ? this.list.value() : null));

  protected set(patch: Record<string, string | number | null>, resetPage = true) {
    void this.router.navigate([], { queryParams: { ...patch, ...(resetPage ? { pagina: null } : {}) }, queryParamsHandling: 'merge' });
  }

  async ack(a: AlertInboxItem) {
    this.busy.set(a.id);
    try {
      await this.api.post(`/api/alerts/${a.id}/acknowledge`, {});
      this.toasts.ok('Alerta reconocida', `${a.sku} · ${a.productName}`);
      this.summary.summary.reload();
      this.list.reload();
    } catch (err) {
      this.toasts.error('No se pudo reconocer', toApiError(err).message);
    } finally {
      this.busy.set(null);
    }
  }
}
