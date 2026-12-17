import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { STOCK_STATUSES, type Category, type OffsetPage, type ProductListItem } from '@ik/contracts';
import { AuthStore } from '../../core/auth/auth.store';
import { LiveEvents } from '../../core/events/live-events';
import { MoneyPipe, QtyPipe } from '../../shared/pipes/format';
import { STATUS_BADGE } from '../../shared/ui/badges';
import { Pager } from '../../shared/ui/pager';
import { Skeleton } from '../../shared/ui/skeleton/skeleton';
import { qs } from '../../shared/util/forms';

type SortKey = 'sku' | 'name' | 'quantity' | 'status' | 'updated';

/** Catálogo de productos con saldo y estado. Los filtros viven en la URL. */
@Component({
  selector: 'ik-products-page',
  imports: [FormsModule, RouterLink, QtyPipe, MoneyPipe, Pager, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <div class="page-head">
        <div>
          <h2>Productos</h2>
          <p>Saldo, costo promedio y estado de cada producto.</p>
        </div>
        <div class="page-actions">
          @if (auth.can('catalog.manage')) {
            <a class="btn" routerLink="/catalogos">Categorías y unidades</a>
          }
          @if (auth.can('product.manage')) {
            <a class="btn btn-primary" routerLink="/productos/nuevo">Nuevo producto</a>
          }
        </div>
      </div>

      <div class="card">
        <form class="filters" (ngSubmit)="set({ q: q.trim() || null })">
          <div class="field grow">
            <label for="p-q">Buscar</label>
            <input id="p-q" class="input" type="search" name="q" placeholder="SKU o nombre" [(ngModel)]="q" />
          </div>
          <div class="field">
            <label for="p-cat">Categoría</label>
            <select id="p-cat" class="select" [value]="params()['categoria'] ?? ''" (change)="set({ categoria: $any($event.target).value || null })">
              <option value="">Todas</option>
              @for (c of categories.value() ?? []; track c.id) {
                <option [value]="c.id">{{ c.name }}</option>
              }
            </select>
          </div>
          <div class="field">
            <label for="p-st">Estado</label>
            <select id="p-st" class="select" [value]="params()['estado'] ?? ''" (change)="set({ estado: $any($event.target).value || null })">
              <option value="">Todos</option>
              @for (s of statuses; track s) {
                <option [value]="s">{{ statusBadge[s].label }}</option>
              }
            </select>
          </div>
          <div class="field">
            <label for="p-act">Mostrar</label>
            <select id="p-act" class="select" [value]="params()['activos'] ?? 'true'" (change)="set({ activos: $any($event.target).value === 'true' ? null : $any($event.target).value })">
              <option value="true">Activos</option>
              <option value="false">Desactivados</option>
              <option value="all">Todos</option>
            </select>
          </div>
          <button class="btn btn-sm" type="submit">Buscar</button>
        </form>

        @if (list.error()) {
          <div class="empty-state" role="alert">
            <strong>No se pudo cargar la lista</strong>
            <button class="btn btn-sm" type="button" (click)="list.reload()">Reintentar</button>
          </div>
        } @else {
          <div class="dt-wrap">
            <table class="dt">
              <caption class="sr-only">Lista de productos</caption>
              <thead>
                <tr>
                  <th scope="col" [attr.aria-sort]="ariaSort('sku')"><button class="sort" type="button" (click)="sortBy('sku')">SKU {{ arrow('sku') }}</button></th>
                  <th scope="col" [attr.aria-sort]="ariaSort('name')"><button class="sort" type="button" (click)="sortBy('name')">Producto {{ arrow('name') }}</button></th>
                  <th scope="col">Categoría</th>
                  <th scope="col" class="r" [attr.aria-sort]="ariaSort('quantity')"><button class="sort" type="button" (click)="sortBy('quantity')">Saldo {{ arrow('quantity') }}</button></th>
                  <th scope="col" class="r">Mínimo</th>
                  <th scope="col" class="r">C. promedio</th>
                  <th scope="col" class="r">Valor</th>
                  <th scope="col" [attr.aria-sort]="ariaSort('status')"><button class="sort" type="button" (click)="sortBy('status')">Estado {{ arrow('status') }}</button></th>
                </tr>
              </thead>
              <tbody>
                @if (list.isLoading() && !page()) {
                  @for (r of [1, 2, 3, 4, 5, 6, 7, 8]; track r) {
                    <tr class="sk-row">
                      <td><ik-skeleton width="70px" /></td>
                      <td><ik-skeleton width="200px" /></td>
                      <td><ik-skeleton width="90px" /></td>
                      <td class="r"><ik-skeleton width="60px" /></td>
                      <td class="r"><ik-skeleton width="40px" /></td>
                      <td class="r"><ik-skeleton width="60px" /></td>
                      <td class="r"><ik-skeleton width="70px" /></td>
                      <td><ik-skeleton width="64px" height="20px" radius="999px" /></td>
                    </tr>
                  }
                } @else {
                  @for (p of page()?.items ?? []; track p.id) {
                    <tr class="clickable" [class.muted]="!p.isActive" (click)="open(p)">
                      <td class="mono"><a class="row-link" [routerLink]="['/productos', p.id]" (click)="$event.stopPropagation()">{{ p.sku }}</a></td>
                      <td class="ellipsis" style="max-width: 320px">{{ p.name }}</td>
                      <td class="muted">{{ p.categoryName }}</td>
                      <td class="r num">{{ p.quantity | qty: p.uomDecimals }} <span class="uom">{{ p.uom }}</span></td>
                      <td class="r num muted">{{ p.minStock | qty: p.uomDecimals }}</td>
                      <td class="r num">{{ p.avgCost | money }}</td>
                      <td class="r num">{{ p.stockValue | money }}</td>
                      <td>
                        @if (p.isActive) {
                          <span class="badge" [class]="statusBadge[p.status].badge">{{ statusBadge[p.status].label }}</span>
                        } @else {
                          <span class="badge badge-neutral">Desactivado</span>
                        }
                      </td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="8" class="empty-state">
                        <strong>Ningún producto coincide</strong>Prueba con otro texto o quita filtros.
                      </td>
                    </tr>
                  }
                }
              </tbody>
            </table>
          </div>
          @if (page(); as pg) {
            <ik-pager [page]="pg.page" [pageSize]="pg.pageSize" [total]="pg.total" (pageChange)="set({ pagina: $event === 1 ? null : $event }, false)" />
          }
        }
      </div>
    </section>
  `,
})
export class ProductsPage {
  protected readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly live = inject(LiveEvents);

  protected readonly statuses = STOCK_STATUSES;
  protected readonly statusBadge = STATUS_BADGE;
  protected q = this.route.snapshot.queryParamMap.get('q') ?? '';

  protected readonly params = toSignal(this.route.queryParams, { initialValue: this.route.snapshot.queryParams }) as () => Record<string, string>;
  private readonly sort = computed(() => (this.params()['orden'] as SortKey) ?? 'sku');
  private readonly dir = computed(() => (this.params()['dir'] === 'desc' ? 'desc' : 'asc'));

  protected readonly categories = httpResource<Category[]>(() => '/api/categories');
  protected readonly list = httpResource<OffsetPage<ProductListItem>>(() => {
    const p = this.params();
    this.live.version(); // recarga cuando cambia un saldo
    return `/api/products${qs({ q: p['q'], categoryId: p['categoria'], status: p['estado'], active: p['activos'], sort: this.sort(), dir: this.dir(), page: p['pagina'], pageSize: 25 })}`;
  });
  protected readonly page = computed(() => (this.list.hasValue() ? this.list.value() : null));

  protected set(patch: Record<string, string | number | null>, resetPage = true) {
    void this.router.navigate([], { queryParams: { ...patch, ...(resetPage ? { pagina: null } : {}) }, queryParamsHandling: 'merge' });
  }

  protected sortBy(k: SortKey) {
    const dir = this.sort() === k && this.dir() === 'asc' ? 'desc' : 'asc';
    this.set({ orden: k === 'sku' ? null : k, dir: dir === 'asc' ? null : dir });
  }

  protected arrow(k: SortKey) {
    return this.sort() === k ? (this.dir() === 'asc' ? '↑' : '↓') : '';
  }

  protected ariaSort(k: SortKey) {
    return this.sort() === k ? (this.dir() === 'asc' ? 'ascending' : 'descending') : null;
  }

  protected open(p: ProductListItem) {
    void this.router.navigate(['/productos', p.id]);
  }
}
