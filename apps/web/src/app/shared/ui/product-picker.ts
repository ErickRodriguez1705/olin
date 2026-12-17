import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import type { ProductOption } from '@ik/contracts';
import { catchError, debounceTime, distinctUntilChanged, of, Subject, switchMap } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { QtyPipe } from '../pipes/format';
import { STATUS_BADGE } from './badges';

/**
 * Buscador de productos por SKU o nombre (combobox accesible).
 * Un SKU exacto aparece primero; con lector de código de barras basta escanear y pulsar Enter.
 */
@Component({
  selector: 'ik-product-picker',
  imports: [QtyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="picker">
      <input
        class="input"
        [id]="inputId()"
        type="search"
        role="combobox"
        autocomplete="off"
        aria-autocomplete="list"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="inputId() + '-list'"
        [attr.aria-activedescendant]="open() && options().length ? inputId() + '-opt-' + active() : null"
        [attr.aria-invalid]="invalid() || null"
        placeholder="Escribe un SKU o nombre"
        [value]="text()"
        (input)="onInput($any($event.target).value)"
        (keydown)="onKey($event)"
        (focus)="open.set(options().length > 0)"
        (blur)="close()"
      />
      @if (open()) {
        <ul class="picker-list" role="listbox" [id]="inputId() + '-list'">
          @for (o of options(); track o.id; let i = $index) {
            <li
              role="option"
              [id]="inputId() + '-opt-' + i"
              [attr.aria-selected]="i === active()"
              [class.active]="i === active()"
              (mousedown)="$event.preventDefault(); choose(o)"
            >
              <span class="mono">{{ o.sku }}</span>
              <span class="pname">{{ o.name }}</span>
              <span class="num muted">{{ o.quantity | qty: o.uomDecimals }} {{ o.uom }}</span>
              <span class="badge" [class]="status[o.status].badge">{{ status[o.status].label }}</span>
            </li>
          } @empty {
            <li class="muted picker-empty">Sin coincidencias entre los productos activos</li>
          }
        </ul>
      }
    </div>
  `,
})
export class ProductPicker {
  readonly inputId = input('product');
  readonly invalid = input(false);
  readonly picked = output<ProductOption>();

  private readonly http = inject(HttpClient);
  private readonly query$ = new Subject<string>();
  protected readonly status = STATUS_BADGE;
  protected readonly text = signal('');
  protected readonly options = signal<ProductOption[]>([]);
  protected readonly open = signal(false);
  protected readonly active = signal(0);

  constructor() {
    this.query$
      .pipe(
        debounceTime(200),
        distinctUntilChanged(),
        switchMap((q) =>
          this.http.get<ProductOption[]>(`/api/products/lookup?limit=8&q=${encodeURIComponent(q)}`).pipe(catchError(() => of([]))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((list) => {
        this.options.set(list);
        this.active.set(0);
        this.open.set(true);
      });
  }

  /** Muestra un producto ya elegido (por ejemplo, al llegar desde su ficha). */
  setText(v: string) {
    this.text.set(v);
  }

  protected onInput(v: string) {
    this.text.set(v);
    this.query$.next(v.trim());
  }

  protected onKey(e: KeyboardEvent) {
    const n = this.options().length;
    if (e.key === 'ArrowDown' && n) {
      e.preventDefault();
      this.open.set(true);
      this.active.update((i) => (i + 1) % n);
    } else if (e.key === 'ArrowUp' && n) {
      e.preventDefault();
      this.active.update((i) => (i - 1 + n) % n);
    } else if (e.key === 'Enter' && this.open() && n) {
      e.preventDefault();
      this.choose(this.options()[this.active()]);
    } else if (e.key === 'Escape') {
      this.open.set(false);
    }
  }

  protected choose(o: ProductOption) {
    this.text.set(`${o.sku} · ${o.name}`);
    this.open.set(false);
    this.picked.emit(o);
  }

  protected close() {
    setTimeout(() => this.open.set(false), 120);
  }
}
