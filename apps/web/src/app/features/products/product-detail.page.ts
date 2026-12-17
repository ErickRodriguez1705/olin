import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ProductDetail } from '@ik/contracts';
import { AuthStore } from '../../core/auth/auth.store';
import { Api } from '../../core/http/api';
import { toApiError } from '../../core/http/api-error';
import { ToastService } from '../../core/ui/toast';
import { formatDateTime, MoneyPipe, QtyPipe } from '../../shared/pipes/format';
import { STATUS_BADGE } from '../../shared/ui/badges';
import { Dialog } from '../../shared/ui/dialog';
import { Skeleton } from '../../shared/ui/skeleton/skeleton';

@Component({
  selector: 'ik-product-detail-page',
  imports: [RouterLink, QtyPipe, MoneyPipe, Skeleton, Dialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page" style="max-width: 960px">
      <a class="back-link" routerLink="/productos">← Productos</a>
      @if (res.error()) {
        <div class="card empty-state" role="alert"><strong>No se encontró el producto</strong>Puede que el enlace esté incompleto.</div>
      } @else if (p(); as p) {
        <div class="page-head">
          <div>
            <h2>
              {{ p.name }}
              @if (p.isActive) {
                <span class="badge" [class]="statusBadge[p.status].badge">{{ statusBadge[p.status].label }}</span>
              } @else {
                <span class="badge badge-neutral">Desactivado</span>
              }
            </h2>
            <p class="mono">{{ p.sku }} · {{ p.categoryName }}</p>
          </div>
          <div class="page-actions">
            <a class="btn" [routerLink]="['/kardex/producto', p.id]">Ver Kardex</a>
            @if (auth.can('movement.create') && p.isActive) {
              <a class="btn" routerLink="/kardex/nuevo" [queryParams]="{ producto: p.id }">Registrar movimiento</a>
            }
            @if (auth.can('product.manage')) {
              <a class="btn btn-primary" [routerLink]="['/productos', p.id, 'editar']">Editar</a>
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
            <div><dt>Movimientos</dt><dd>{{ p.movementCount }}</dd></div>
            <div><dt>Creado</dt><dd>{{ dt(p.createdAt) }} · {{ p.createdByName }}</dd></div>
            <div><dt>Última edición</dt><dd>{{ dt(p.updatedAt) }} · {{ p.updatedByName }}</dd></div>
            @if (p.description) {
              <div style="grid-column: 1 / -1"><dt>Descripción</dt><dd>{{ p.description }}</dd></div>
            }
          </dl>
        </div>

        @if (auth.can('product.manage')) {
          <div class="card">
            <div class="form-card">
              @if (p.isActive) {
                <div class="link-card">
                  <span>
                    <strong>Desactivar producto</strong><br />
                    <span class="muted">Deja de aparecer en el registro de movimientos. Su Kardex se conserva. Solo es posible con saldo cero.</span>
                  </span>
                  <button class="btn btn-danger" type="button" (click)="confirmOpen.set(true)">Desactivar</button>
                </div>
              } @else {
                <div class="link-card">
                  <span><strong>Producto desactivado</strong><br /><span class="muted">Actívalo para volver a registrar movimientos.</span></span>
                  <button class="btn" type="button" [disabled]="saving()" (click)="setActive(p, true)">Activar</button>
                </div>
              }
            </div>
          </div>
        }

        <ik-dialog heading="Desactivar producto" [(open)]="confirmOpen">
          <div class="dlg-body">
            @if (actionError()) {
              <div class="form-error" role="alert">{{ actionError() }}</div>
            }
            <p style="margin: 0">¿Desactivar {{ p.sku }} · {{ p.name }}? Puedes volver a activarlo cuando quieras.</p>
          </div>
          <div class="dlg-foot">
            <button class="btn" type="button" (click)="confirmOpen.set(false)">Cancelar</button>
            <button class="btn btn-primary" type="button" [disabled]="saving()" (click)="setActive(p, false)">Desactivar</button>
          </div>
        </ik-dialog>
      } @else {
        <div class="page-head"><div><ik-skeleton width="300px" height="24px" /><div style="height: 6px"></div><ik-skeleton width="160px" /></div></div>
        <div class="card">
          <dl class="facts">
            @for (i of [1, 2, 3, 4, 5, 6, 7, 8]; track i) {
              <div><dt><ik-skeleton width="80px" /></dt><dd><ik-skeleton width="120px" height="18px" /></dd></div>
            }
          </dl>
        </div>
      }
    </section>
  `,
})
export class ProductDetailPage {
  readonly id = input.required<string>();
  protected readonly auth = inject(AuthStore);
  private readonly api = inject(Api);
  private readonly toasts = inject(ToastService);

  protected readonly statusBadge = STATUS_BADGE;
  protected readonly dt = formatDateTime;
  protected readonly res = httpResource<ProductDetail>(() => `/api/products/${this.id()}`);
  protected readonly p = computed(() => (this.res.hasValue() ? this.res.value() : null));
  protected readonly confirmOpen = signal(false);
  protected readonly saving = signal(false);
  protected readonly actionError = signal<string | null>(null);

  async setActive(p: ProductDetail, active: boolean) {
    this.saving.set(true);
    this.actionError.set(null);
    try {
      await this.api.patch(`/api/products/${p.id}/active`, { active, version: p.version });
      this.confirmOpen.set(false);
      this.toasts.ok(active ? 'Producto activado' : 'Producto desactivado', `${p.sku} · ${p.name}`);
      this.res.reload();
    } catch (err) {
      const e = toApiError(err);
      const msg = e.error === 'VERSION_CONFLICT' ? 'Otra persona cambió el producto. Recarga la página e inténtalo de nuevo.' : e.message;
      if (active) this.toasts.error('No se pudo activar', msg);
      else this.actionError.set(msg);
    } finally {
      this.saving.set(false);
    }
  }
}
