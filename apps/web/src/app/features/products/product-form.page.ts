import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { CreateProductSchema, UpdateProductSchema, type Category, type ProductDetail, type Uom } from '@ik/contracts';
import { catchError, debounceTime, distinctUntilChanged, of, Subject, switchMap } from 'rxjs';
import { Api } from '../../core/http/api';
import { toApiError } from '../../core/http/api-error';
import { ToastService } from '../../core/ui/toast';
import { apiFieldErrors, compact, qs, validate, type FieldErrors } from '../../shared/util/forms';
import { HttpClient } from '@angular/common/http';

/** Alta y edición de producto. El SKU se verifica mientras se escribe; la edición usa control de versión. */
@Component({
  selector: 'ik-product-form-page',
  imports: [FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page" style="max-width: 860px">
      <div>
        <a class="back-link" [routerLink]="id() ? ['/productos', id()] : ['/productos']">← {{ id() ? 'Producto' : 'Productos' }}</a>
        <div class="page-head">
          <div>
            <h2>{{ id() ? 'Editar producto' : 'Nuevo producto' }}</h2>
            <p>{{ id() ? 'Los cambios quedan en la auditoría con el valor anterior y el nuevo.' : 'El saldo empieza en cero: registra un ingreso para cargar stock.' }}</p>
          </div>
        </div>
      </div>

      <form class="card form-card" (ngSubmit)="submit()" novalidate>
        @if (conflict()) {
          <div class="form-error" role="alert">
            Otra persona guardó cambios en este producto mientras lo editabas.
            <button type="button" class="link-btn" (click)="reloadCurrent()">Cargar la versión actual</button> y vuelve a aplicar tus cambios.
          </div>
        } @else if (formError()) {
          <div class="form-error" role="alert">{{ formError() }}</div>
        }

        <div class="form-grid">
          <div class="field">
            <label for="sku">SKU</label>
            <input id="sku" class="input mono" name="sku" autocomplete="off" maxlength="40" [(ngModel)]="sku" (ngModelChange)="sku$.next($event)" [attr.aria-invalid]="!!errors()['sku'] || skuTaken() || null" />
            @if (errors()['sku']) {
              <span class="field-error">{{ errors()['sku'] }}</span>
            } @else if (skuTaken()) {
              <span class="field-error">Ese SKU ya existe</span>
            } @else if (skuFree()) {
              <span class="field-ok">Disponible</span>
            } @else {
              <span class="field-hint">Letras, números, punto, guion o guion bajo</span>
            }
          </div>
          <div class="field">
            <label for="name">Nombre</label>
            <input id="name" class="input" name="name" maxlength="160" [(ngModel)]="name" [attr.aria-invalid]="!!errors()['name'] || null" />
            @if (errors()['name']) {
              <span class="field-error">{{ errors()['name'] }}</span>
            }
          </div>
          <div class="field">
            <label for="cat">Categoría</label>
            <select id="cat" class="select" name="cat" [(ngModel)]="categoryId" [attr.aria-invalid]="!!errors()['categoryId'] || null">
              <option value="">Elige…</option>
              @for (c of activeCategories(); track c.id) {
                <option [value]="c.id">{{ c.name }}</option>
              }
            </select>
            @if (errors()['categoryId']) {
              <span class="field-error">{{ errors()['categoryId'] }}</span>
            }
          </div>
          <div class="field">
            <label for="uom">Unidad de medida</label>
            <select id="uom" class="select" name="uom" [(ngModel)]="uomId" [disabled]="uomLocked()" [attr.aria-invalid]="!!errors()['uomId'] || null">
              <option value="">Elige…</option>
              @for (u of units.value() ?? []; track u.id) {
                <option [value]="u.id">{{ u.code }} · {{ u.name }}{{ u.decimals ? ' (' + u.decimals + ' dec.)' : '' }}</option>
              }
            </select>
            @if (errors()['uomId']) {
              <span class="field-error">{{ errors()['uomId'] }}</span>
            } @else if (uomLocked()) {
              <span class="field-hint">No se puede cambiar: el producto ya tiene movimientos.</span>
            }
          </div>
          <div class="field">
            <label for="min">Stock mínimo</label>
            <input id="min" class="input num" name="min" inputmode="decimal" [(ngModel)]="minStock" [attr.aria-invalid]="!!errors()['minStock'] || null" />
            @if (errors()['minStock']) {
              <span class="field-error">{{ errors()['minStock'] }}</span>
            } @else {
              <span class="field-hint">Por debajo, la alerta es crítica.</span>
            }
          </div>
          <div class="field">
            <label for="rop">Punto de reorden</label>
            <input id="rop" class="input num" name="rop" inputmode="decimal" [(ngModel)]="reorderPoint" [attr.aria-invalid]="!!errors()['reorderPoint'] || null" />
            @if (errors()['reorderPoint']) {
              <span class="field-error">{{ errors()['reorderPoint'] }}</span>
            } @else {
              <span class="field-hint">Por debajo, la alerta es de stock bajo. Mayor o igual al mínimo.</span>
            }
          </div>
          <div class="field span-2">
            <label for="desc">Descripción</label>
            <textarea id="desc" class="input" name="desc" maxlength="1000" [(ngModel)]="description"></textarea>
          </div>
        </div>

        <div class="form-actions">
          <a class="btn" [routerLink]="id() ? ['/productos', id()] : ['/productos']">Cancelar</a>
          <button class="btn btn-primary" type="submit" [disabled]="saving() || loadingCurrent()">{{ saving() ? 'Guardando…' : id() ? 'Guardar cambios' : 'Crear producto' }}</button>
        </div>
      </form>
    </section>
  `,
})
export class ProductFormPage implements OnInit {
  readonly id = input<string>();
  private readonly api = inject(Api);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastService);

  protected readonly categories = httpResource<Category[]>(() => '/api/categories');
  protected readonly units = httpResource<Uom[]>(() => '/api/units');

  protected sku = '';
  protected name = '';
  protected categoryId = '';
  protected uomId: string | number = '';
  protected minStock = '0';
  protected reorderPoint = '0';
  protected description = '';
  private version = 0;
  private original: ProductDetail | null = null;

  protected readonly sku$ = new Subject<string>();
  protected readonly skuTaken = signal(false);
  protected readonly skuFree = signal(false);
  protected readonly uomLocked = signal(false);
  protected readonly errors = signal<FieldErrors>({});
  protected readonly formError = signal<string | null>(null);
  protected readonly conflict = signal(false);
  protected readonly saving = signal(false);
  protected readonly loadingCurrent = signal(false);
  private readonly currentCategory = signal<string>('');
  protected readonly activeCategories = computed(() =>
    (this.categories.value() ?? []).filter((c) => c.isActive || c.id === this.currentCategory()),
  );

  constructor() {
    this.sku$
      .pipe(
        debounceTime(300),
        distinctUntilChanged(),
        switchMap((v) => {
          this.skuTaken.set(false);
          this.skuFree.set(false);
          const sku = v.trim();
          if (!/^[A-Za-z0-9._-]{3,40}$/.test(sku) || sku === this.original?.sku) return of(null);
          return this.http
            .get<{ available: boolean }>(`/api/products/sku-available${qs({ sku, excludeId: this.id() })}`)
            .pipe(catchError(() => of(null)));
        }),
        takeUntilDestroyed(),
      )
      .subscribe((r) => {
        if (!r) return;
        this.skuTaken.set(!r.available);
        this.skuFree.set(r.available);
      });
  }

  ngOnInit() {
    if (this.id()) void this.reloadCurrent();
  }

  async reloadCurrent() {
    this.loadingCurrent.set(true);
    try {
      const p = await this.api.get<ProductDetail>(`/api/products/${this.id()}`);
      this.original = p;
      this.version = p.version;
      this.sku = p.sku;
      this.name = p.name;
      this.categoryId = p.categoryId;
      this.currentCategory.set(p.categoryId);
      this.uomId = p.uomId;
      this.minStock = p.minStock;
      this.reorderPoint = p.reorderPoint;
      this.description = p.description ?? '';
      this.uomLocked.set(p.movementCount > 0);
      this.conflict.set(false);
      this.formError.set(null);
    } catch (err) {
      this.formError.set(toApiError(err).message);
    } finally {
      this.loadingCurrent.set(false);
    }
  }

  async submit() {
    this.formError.set(null);
    const values = {
      sku: this.sku.trim(),
      name: this.name.trim(),
      categoryId: this.categoryId,
      uomId: this.uomId === '' ? '' : Number(this.uomId),
      minStock: String(this.minStock).trim().replace(',', '.'),
      reorderPoint: String(this.reorderPoint).trim().replace(',', '.'),
      description: this.description.trim(),
    };
    const id = this.id();
    let body: Record<string, unknown>;
    if (id && this.original) {
      // Solo se envía lo que cambió.
      const o = this.original;
      const changed: Record<string, unknown> = { version: this.version };
      if (values.sku !== o.sku) changed['sku'] = values.sku;
      if (values.name !== o.name) changed['name'] = values.name;
      if (values.categoryId !== o.categoryId) changed['categoryId'] = values.categoryId;
      if (values.uomId !== o.uomId) changed['uomId'] = values.uomId;
      if (Number(values.minStock) !== Number(o.minStock) || values.minStock === '') changed['minStock'] = values.minStock;
      if (Number(values.reorderPoint) !== Number(o.reorderPoint) || values.reorderPoint === '') changed['reorderPoint'] = values.reorderPoint;
      if (values.description !== (o.description ?? '')) changed['description'] = values.description;
      if (Object.keys(changed).length === 1) {
        void this.router.navigate(['/productos', id]);
        return;
      }
      // El mínimo y el reorden se validan juntos.
      if ('minStock' in changed || 'reorderPoint' in changed) {
        changed['minStock'] = values.minStock;
        changed['reorderPoint'] = values.reorderPoint;
      }
      body = changed;
    } else {
      body = compact(values);
    }
    const v = id ? validate<unknown>(UpdateProductSchema, body) : validate<unknown>(CreateProductSchema, body);
    if (v.errors || this.skuTaken()) {
      this.errors.set({ ...(v.errors ?? {}), ...(this.skuTaken() ? { sku: 'Ese SKU ya existe' } : {}) });
      return;
    }
    this.errors.set({});
    this.saving.set(true);
    try {
      const saved = id
        ? await this.api.patch<ProductDetail>(`/api/products/${id}`, v.data)
        : await this.api.post<ProductDetail>('/api/products', v.data);
      this.toasts.ok(id ? 'Cambios guardados' : 'Producto creado', `${saved.sku} · ${saved.name}`);
      await this.router.navigate(['/productos', saved.id]);
    } catch (err) {
      const e = toApiError(err);
      if (e.error === 'VERSION_CONFLICT') {
        this.conflict.set(true);
      } else {
        this.errors.set(apiFieldErrors(e));
        this.formError.set(e.message);
      }
    } finally {
      this.saving.set(false);
    }
  }
}
