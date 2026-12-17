import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { KardexLine, KardexPage, ProductStockHeader } from '@ik/contracts';
import { AuthStore } from '../../core/auth/auth.store';
import { LiveEvents } from '../../core/events/live-events';
import { Api } from '../../core/http/api';
import { toApiError } from '../../core/http/api-error';
import { formatDateTime, MoneyPipe, QtyPipe } from '../../shared/pipes/format';
import { REASON_LABEL, STATUS_BADGE, TYPE_BADGE } from '../../shared/ui/badges';
import { Skeleton } from '../../shared/ui/skeleton/skeleton';
import { qs } from '../../shared/util/forms';

/** Kardex valorizado de un producto: entradas, salidas, saldo y costo promedio línea por línea. */
@Component({
  selector: 'ik-product-kardex-page',
  imports: [FormsModule, RouterLink, QtyPipe, MoneyPipe, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <a class="back-link" routerLink="/productos">← Productos</a>
      @if (header(); as p) {
        <div class="page-head">
          <div>
            <h2>Kardex · {{ p.sku }} <span class="badge" [class]="statusBadge[p.status].badge">{{ statusBadge[p.status].label }}</span></h2>
            <p>{{ p.name }}{{ p.isActive ? '' : ' · desactivado' }}</p>
          </div>
          <div class="page-actions">
            <a class="btn" [routerLink]="['/reportes']" [queryParams]="{ tipo: 'kardex', producto: p.id }">Exportar</a>
            @if (auth.can('movement.create') && p.isActive) {
              <a class="btn btn-primary" routerLink="/kardex/nuevo" [queryParams]="{ producto: p.id }">Registrar movimiento</a>
            }
          </div>
        </div>
        <div class="card">
          <dl class="facts">
            <div><dt>Saldo</dt><dd class="big">{{ p.quantity | qty: p.uomDecimals }} {{ p.uom }}</dd></div>
            <div><dt>Costo promedio</dt><dd class="big">{{ p.avgCost | money }}</dd></div>
            <div><dt>Valor en stock</dt><dd class="big">{{ p.stockValue | money }}</dd></div>
            <div><dt>Stock mínimo</dt><dd>{{ p.minStock | qty: p.uomDecimals }} {{ p.uom }}</dd></div>
            <div><dt>Punto de reorden</dt><dd>{{ p.reorderPoint | qty: p.uomDecimals }} {{ p.uom }}</dd></div>
          </dl>
        </div>
      } @else if (!error()) {
        <div class="page-head"><div><ik-skeleton width="280px" height="24px" /><div style="height: 6px"></div><ik-skeleton width="180px" /></div></div>
        <div class="card">
          <dl class="facts">
            @for (i of [1, 2, 3, 4, 5]; track i) {
              <div><dt><ik-skeleton width="80px" /></dt><dd><ik-skeleton width="110px" height="22px" /></dd></div>
            }
          </dl>
        </div>
      }

      <div class="card">
        <form class="filters" (ngSubmit)="reload()">
          <div class="field">
            <label for="k-from">Desde</label>
            <input id="k-from" class="input" type="date" name="from" [(ngModel)]="from" (change)="reload()" />
          </div>
          <div class="field">
            <label for="k-to">Hasta</label>
            <input id="k-to" class="input" type="date" name="to" [(ngModel)]="to" (change)="reload()" />
          </div>
          <span class="muted" style="font-size: var(--text-xs); margin-left: auto">Del más reciente al más antiguo</span>
        </form>
        @if (error()) {
          <div class="empty-state" role="alert"><strong>No se pudo cargar el Kardex</strong>{{ error() }}</div>
        } @else {
          <div class="dt-wrap">
            <table class="dt">
              <caption class="sr-only">Kardex valorizado del producto</caption>
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">N.º</th>
                  <th scope="col">Concepto</th>
                  <th scope="col" class="r">Entrada</th>
                  <th scope="col" class="r">Salida</th>
                  <th scope="col" class="r">Saldo</th>
                  <th scope="col" class="r">Costo unit.</th>
                  <th scope="col" class="r">Costo total</th>
                  <th scope="col" class="r">C. promedio</th>
                  <th scope="col">Documento</th>
                </tr>
              </thead>
              <tbody>
                @if (loading() && !lines().length) {
                  @for (r of [1, 2, 3, 4, 5, 6]; track r) {
                    <tr class="sk-row">
                      <td><ik-skeleton width="110px" /></td>
                      <td><ik-skeleton width="40px" /></td>
                      <td><ik-skeleton width="90px" /></td>
                      @for (c of [1, 2, 3, 4, 5, 6]; track c) {
                        <td class="r"><ik-skeleton width="56px" /></td>
                      }
                      <td><ik-skeleton width="70px" /></td>
                    </tr>
                  }
                } @else {
                  @for (l of lines(); track l.id) {
                    <tr>
                      <td class="num muted">{{ dt(l.occurredAt) }}</td>
                      <td class="num"><a class="row-link" [routerLink]="['/kardex', l.id]">#{{ l.movementNo }}</a></td>
                      <td>
                        {{ typeBadge[l.type].label }}@if (l.adjustmentReason) {<span class="muted"> · {{ reason[l.adjustmentReason] }}</span>}
                      </td>
                      <td class="r num pos">{{ l.direction > 0 ? (l.quantity | qty) : '' }}</td>
                      <td class="r num text-danger">{{ l.direction < 0 ? (l.quantity | qty) : '' }}</td>
                      <td class="r num"><strong>{{ l.balanceAfter | qty }}</strong></td>
                      <td class="r num">{{ l.unitCost | money }}</td>
                      <td class="r num">{{ l.totalCost | money }}</td>
                      <td class="r num muted">{{ l.avgCostAfter | money }}</td>
                      <td class="muted ellipsis">{{ l.reference ?? '—' }}</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="10" class="empty-state"><strong>Sin movimientos en el periodo</strong>Cambia las fechas para ver otros meses.</td></tr>
                  }
                }
              </tbody>
            </table>
          </div>
          @if (cursor()) {
            <div class="load-more">
              <button class="btn btn-sm" type="button" (click)="load(true)" [disabled]="loading()">{{ loading() ? 'Cargando…' : 'Cargar más' }}</button>
            </div>
          }
        }
      </div>
    </section>
  `,
})
export class ProductKardexPage {
  readonly id = input.required<string>();
  protected readonly auth = inject(AuthStore);
  private readonly api = inject(Api);
  private readonly live = inject(LiveEvents);

  protected readonly typeBadge = TYPE_BADGE;
  protected readonly statusBadge = STATUS_BADGE;
  protected readonly reason = REASON_LABEL;
  protected readonly dt = formatDateTime;

  protected from = '';
  protected to = '';
  protected readonly header = signal<ProductStockHeader | null>(null);
  protected readonly lines = signal<KardexLine[]>([]);
  protected readonly cursor = signal<string | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      this.id();
      untracked(() => this.reload());
    });
    this.live.events$.pipe(takeUntilDestroyed()).subscribe((e) => {
      if (e.productId === this.id() && e.kind === 'movement') void this.load(false, true);
    });
  }

  protected reload() {
    void this.load(false);
  }

  async load(more: boolean, quiet = false) {
    if (!quiet) this.loading.set(true);
    this.error.set(null);
    try {
      const page = await this.api.get<KardexPage>(
        `/api/kardex/${this.id()}${qs({ limit: 50, from: this.from, to: this.to, cursor: more ? this.cursor() : null })}`,
      );
      this.header.set(page.product);
      this.lines.update((l) => (more ? [...l, ...page.items] : page.items));
      this.cursor.set(page.nextCursor);
    } catch (err) {
      this.error.set(toApiError(err).message);
    } finally {
      this.loading.set(false);
    }
  }
}
