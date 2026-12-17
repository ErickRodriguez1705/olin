import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MOVEMENT_TYPES, type MovementRow, type MovementType, type Page } from '@ik/contracts';
import { AuthStore } from '../../core/auth/auth.store';
import { LiveEvents } from '../../core/events/live-events';
import { Api } from '../../core/http/api';
import { toApiError } from '../../core/http/api-error';
import { formatDateTime, QtyPipe } from '../../shared/pipes/format';
import { REASON_LABEL, TYPE_BADGE } from '../../shared/ui/badges';
import { Skeleton } from '../../shared/ui/skeleton/skeleton';
import { qs } from '../../shared/util/forms';

const PAGE = 30;

/** Historial de movimientos (Kardex general): filtros en la URL para poder compartirlos. */
@Component({
  selector: 'ik-movements-page',
  imports: [FormsModule, RouterLink, QtyPipe, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <div class="page-head">
        <div>
          <h2>Movimientos</h2>
          <p>Cada ingreso, salida, merma y ajuste queda registrado y no se puede editar ni borrar.</p>
        </div>
        @if (auth.can('movement.create')) {
          <div class="page-actions">
            <a class="btn btn-primary" routerLink="/kardex/nuevo">Registrar movimiento</a>
          </div>
        }
      </div>

      <div class="card">
        <form class="filters" (ngSubmit)="apply()">
          <div class="field grow">
            <label for="f-q">Buscar</label>
            <input id="f-q" class="input" name="q" type="search" placeholder="SKU, producto o documento" [(ngModel)]="q" />
          </div>
          <div class="field">
            <label for="f-type">Tipo</label>
            <select id="f-type" class="select" name="type" [(ngModel)]="type" (change)="apply()">
              <option value="">Todos</option>
              @for (t of types; track t) {
                <option [value]="t">{{ typeBadge[t].label }}</option>
              }
            </select>
          </div>
          <div class="field">
            <label for="f-from">Desde</label>
            <input id="f-from" class="input" name="from" type="date" [(ngModel)]="from" (change)="apply()" />
          </div>
          <div class="field">
            <label for="f-to">Hasta</label>
            <input id="f-to" class="input" name="to" type="date" [(ngModel)]="to" (change)="apply()" />
          </div>
          <button class="btn btn-sm" type="submit">Filtrar</button>
          @if (hasFilters()) {
            <button class="btn btn-sm btn-ghost" type="button" (click)="clear()">Quitar filtros</button>
          }
        </form>

        @if (error()) {
          <div class="empty-state" role="alert">
            <strong>No se pudo cargar el historial</strong>{{ error() }}
            <div><button class="btn btn-sm" type="button" (click)="load(false)">Reintentar</button></div>
          </div>
        } @else {
          <div class="dt-wrap">
            <table class="dt">
              <caption class="sr-only">Historial de movimientos de inventario</caption>
              <thead>
                <tr>
                  <th scope="col">N.º</th>
                  <th scope="col">Fecha</th>
                  <th scope="col">Tipo</th>
                  <th scope="col">Producto</th>
                  <th scope="col" class="r">Cantidad</th>
                  <th scope="col" class="r">Saldo</th>
                  <th scope="col">Documento</th>
                  <th scope="col">Usuario</th>
                </tr>
              </thead>
              <tbody>
                @if (loading() && !items().length) {
                  @for (r of skeletonRows; track r) {
                    <tr class="sk-row">
                      <td><ik-skeleton width="48px" /></td>
                      <td><ik-skeleton width="110px" /></td>
                      <td><ik-skeleton width="64px" height="20px" radius="999px" /></td>
                      <td><ik-skeleton width="220px" /></td>
                      <td class="r"><ik-skeleton width="56px" /></td>
                      <td class="r"><ik-skeleton width="56px" /></td>
                      <td><ik-skeleton width="80px" /></td>
                      <td><ik-skeleton width="96px" /></td>
                    </tr>
                  }
                } @else {
                  @for (m of items(); track m.id) {
                    <tr class="clickable" (click)="open(m)">
                      <td class="num"><a class="row-link" [routerLink]="['/kardex', m.id]" (click)="$event.stopPropagation()">#{{ m.movementNo }}</a></td>
                      <td class="num muted">{{ dt(m.occurredAt) }}</td>
                      <td>
                        <span class="badge" [class]="typeBadge[m.type].badge">{{ typeBadge[m.type].label }}</span>
                        @if (m.adjustmentReason) {
                          <span class="muted"> · {{ reason[m.adjustmentReason] }}</span>
                        }
                      </td>
                      <td>
                        <span class="cell-product"><span class="sku mono">{{ m.sku }}</span><span class="pname">{{ m.productName }}</span></span>
                      </td>
                      <td class="r num" [class.pos]="m.direction > 0" [class.text-danger]="m.direction < 0">
                        {{ m.direction > 0 ? '+' : '−' }}{{ m.quantity | qty }} <span class="uom">{{ m.uom }}</span>
                      </td>
                      <td class="r num">{{ m.balanceAfter | qty }}</td>
                      <td class="muted ellipsis">{{ m.reference ?? '—' }}</td>
                      <td class="muted">{{ m.userName }}</td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="8" class="empty-state">
                        <strong>{{ hasFilters() ? 'Ningún movimiento coincide con los filtros' : 'Todavía no hay movimientos' }}</strong>
                        {{ hasFilters() ? 'Prueba con otras fechas o quita los filtros.' : 'El primer ingreso de mercadería aparecerá aquí.' }}
                      </td>
                    </tr>
                  }
                }
              </tbody>
            </table>
          </div>
          @if (cursor()) {
            <div class="load-more">
              <button class="btn btn-sm" type="button" (click)="load(true)" [disabled]="loading()">
                {{ loading() ? 'Cargando…' : 'Cargar más' }}
              </button>
            </div>
          }
        }
      </div>
    </section>
  `,
})
export class MovementsPage {
  protected readonly auth = inject(AuthStore);
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly live = inject(LiveEvents);

  protected readonly types = MOVEMENT_TYPES;
  protected readonly typeBadge = TYPE_BADGE;
  protected readonly reason = REASON_LABEL;
  protected readonly skeletonRows = [1, 2, 3, 4, 5, 6, 7, 8];
  protected readonly dt = formatDateTime;

  protected q = '';
  protected type: MovementType | '' = '';
  protected from = '';
  protected to = '';

  protected readonly items = signal<MovementRow[]>([]);
  protected readonly cursor = signal<string | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  private readonly filterKey = signal('');
  protected readonly hasFilters = computed(() => this.filterKey() !== '');

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((p) => {
      this.q = p.get('q') ?? '';
      this.type = (p.get('tipo') as MovementType) ?? '';
      this.from = p.get('desde') ?? '';
      this.to = p.get('hasta') ?? '';
      this.filterKey.set([this.q, this.type, this.from, this.to].join('|').replace(/^\|+$/, ''));
      void this.load(false);
    });
    // Un movimiento nuevo en otra pestaña o de otro usuario refresca la primera página.
    effect(() => {
      if (this.live.version() === 0) return;
      untracked(() => {
        if (this.items().length <= PAGE) void this.load(false, true);
      });
    });
  }

  protected apply() {
    void this.router.navigate([], {
      queryParams: { q: this.q.trim() || null, tipo: this.type || null, desde: this.from || null, hasta: this.to || null },
    });
  }

  protected clear() {
    void this.router.navigate([], { queryParams: {} });
  }

  protected open(m: MovementRow) {
    void this.router.navigate(['/kardex', m.id]);
  }

  async load(more: boolean, quiet = false) {
    if (!quiet) this.loading.set(true);
    this.error.set(null);
    try {
      const page = await this.api.get<Page<MovementRow>>(
        `/api/movements${qs({ limit: PAGE, q: this.q.trim(), type: this.type, from: this.from, to: this.to, cursor: more ? this.cursor() : null })}`,
      );
      this.items.update((list) => (more ? [...list, ...page.items] : page.items));
      this.cursor.set(page.nextCursor);
    } catch (err) {
      this.error.set(toApiError(err).message);
    } finally {
      this.loading.set(false);
    }
  }
}
