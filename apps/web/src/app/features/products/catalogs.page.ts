import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { CategorySchema, UomSchema, UpdateCategorySchema, UpdateUomSchema, UpdateWarehouseSchema, WarehouseSchema, type Category, type Uom, type Warehouse } from '@ik/contracts';
import { Api } from '../../core/http/api';
import { toApiError } from '../../core/http/api-error';
import { ToastService } from '../../core/ui/toast';
import { Dialog } from '../../shared/ui/dialog';
import { Skeleton } from '../../shared/ui/skeleton/skeleton';
import { apiFieldErrors, validate, type FieldErrors } from '../../shared/util/forms';

type Tab = 'categories' | 'units' | 'warehouses';

interface Draft {
  id: string | number | null;
  code: string;
  name: string;
  decimals: number;
  isActive: boolean;
  isDefault: boolean;
}

const EMPTY: Draft = { id: null, code: '', name: '', decimals: 0, isActive: true, isDefault: false };

/** Catálogos que usa el resto del sistema. Solo el Administrador los cambia; cada cambio va a la auditoría. */
@Component({
  selector: 'ik-catalogs-page',
  imports: [FormsModule, RouterLink, Dialog, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page" style="max-width: 960px">
      <div>
        <a class="back-link" routerLink="/productos">← Productos</a>
        <div class="page-head">
          <div>
            <h2>Catálogos</h2>
            <p>Categorías, unidades de medida y almacenes.</p>
          </div>
          <div class="page-actions">
            <button class="btn btn-primary" type="button" (click)="create()">{{ newLabel[tab()] }}</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="tabs" role="tablist">
          <button class="tab" role="tab" type="button" [attr.aria-selected]="tab() === 'categories'" (click)="tab.set('categories')">Categorías</button>
          <button class="tab" role="tab" type="button" [attr.aria-selected]="tab() === 'units'" (click)="tab.set('units')">Unidades</button>
          <button class="tab" role="tab" type="button" [attr.aria-selected]="tab() === 'warehouses'" (click)="tab.set('warehouses')">Almacenes</button>
        </div>
        <div class="dt-wrap" role="tabpanel">
          @switch (tab()) {
            @case ('categories') {
              <table class="dt">
                <thead><tr><th scope="col">Nombre</th><th scope="col" class="r">Productos activos</th><th scope="col">Estado</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
                <tbody>
                  @if (categories.isLoading() && !categories.hasValue()) {
                    @for (r of rows; track r) {
                      <tr class="sk-row"><td><ik-skeleton width="140px" /></td><td class="r"><ik-skeleton width="30px" /></td><td><ik-skeleton width="60px" height="20px" radius="999px" /></td><td></td></tr>
                    }
                  }
                  @for (c of categories.value() ?? []; track c.id) {
                    <tr>
                      <td>{{ c.name }}</td>
                      <td class="r num">{{ c.productCount }}</td>
                      <td><span class="badge" [class]="c.isActive ? 'badge-ok' : 'badge-neutral'">{{ c.isActive ? 'Activa' : 'Inactiva' }}</span></td>
                      <td class="r"><button class="link-btn" type="button" (click)="edit({ id: c.id, name: c.name, isActive: c.isActive })">Editar</button></td>
                    </tr>
                  }
                </tbody>
              </table>
            }
            @case ('units') {
              <table class="dt">
                <thead><tr><th scope="col">Código</th><th scope="col">Nombre</th><th scope="col" class="r">Decimales</th><th scope="col" class="r">Productos</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
                <tbody>
                  @if (units.isLoading() && !units.hasValue()) {
                    @for (r of rows; track r) {
                      <tr class="sk-row"><td><ik-skeleton width="40px" /></td><td><ik-skeleton width="120px" /></td><td class="r"><ik-skeleton width="20px" /></td><td class="r"><ik-skeleton width="30px" /></td><td></td></tr>
                    }
                  }
                  @for (u of units.value() ?? []; track u.id) {
                    <tr>
                      <td class="mono">{{ u.code }}</td>
                      <td>{{ u.name }}</td>
                      <td class="r num">{{ u.decimals }}</td>
                      <td class="r num">{{ u.productCount }}</td>
                      <td class="r"><button class="link-btn" type="button" (click)="edit({ id: u.id, code: u.code, name: u.name, decimals: u.decimals })">Editar</button></td>
                    </tr>
                  }
                </tbody>
              </table>
            }
            @case ('warehouses') {
              <table class="dt">
                <thead><tr><th scope="col">Código</th><th scope="col">Nombre</th><th scope="col">Estado</th><th scope="col"><span class="sr-only">Acciones</span></th></tr></thead>
                <tbody>
                  @if (warehouses.isLoading() && !warehouses.hasValue()) {
                    @for (r of rows; track r) {
                      <tr class="sk-row"><td><ik-skeleton width="60px" /></td><td><ik-skeleton width="140px" /></td><td><ik-skeleton width="80px" height="20px" radius="999px" /></td><td></td></tr>
                    }
                  }
                  @for (w of warehouses.value() ?? []; track w.id) {
                    <tr>
                      <td class="mono">{{ w.code }}</td>
                      <td>{{ w.name }}</td>
                      <td>
                        @if (w.isDefault) {
                          <span class="badge badge-info">Principal</span>
                        } @else {
                          <span class="badge" [class]="w.isActive ? 'badge-ok' : 'badge-neutral'">{{ w.isActive ? 'Activo' : 'Inactivo' }}</span>
                        }
                      </td>
                      <td class="r"><button class="link-btn" type="button" (click)="edit({ id: w.id, code: w.code, name: w.name, isActive: w.isActive, isDefault: w.isDefault })">Editar</button></td>
                    </tr>
                  }
                </tbody>
              </table>
              <div class="form-note" style="margin: var(--sp-4)">Los movimientos se registran en el almacén principal. El principal solo se cambia cuando no tiene stock.</div>
            }
          }
        </div>
      </div>

      <ik-dialog [heading]="dialogTitle()" [(open)]="dialogOpen">
        <form (ngSubmit)="save()" novalidate>
          <div class="dlg-body">
            @if (formError()) {
              <div class="form-error" role="alert">{{ formError() }}</div>
            }
            @if (tab() !== 'categories') {
              <div class="field">
                <label for="c-code">Código</label>
                <input id="c-code" class="input mono" name="code" [(ngModel)]="draft.code" [disabled]="draft.id !== null" [attr.aria-invalid]="!!errors()['code'] || null" />
                @if (errors()['code']) {
                  <span class="field-error">{{ errors()['code'] }}</span>
                } @else if (draft.id !== null) {
                  <span class="field-hint">El código no cambia porque aparece en documentos ya emitidos.</span>
                }
              </div>
            }
            <div class="field">
              <label for="c-name">Nombre</label>
              <input id="c-name" class="input" name="name" [(ngModel)]="draft.name" [attr.aria-invalid]="!!errors()['name'] || null" />
              @if (errors()['name']) {
                <span class="field-error">{{ errors()['name'] }}</span>
              }
            </div>
            @if (tab() === 'units') {
              <div class="field">
                <label for="c-dec">Decimales permitidos</label>
                <select id="c-dec" class="select" name="decimals" [(ngModel)]="draft.decimals">
                  <option [ngValue]="0">0 (unidades enteras)</option>
                  <option [ngValue]="1">1</option>
                  <option [ngValue]="2">2</option>
                  <option [ngValue]="3">3 (por ejemplo, kilos con gramos)</option>
                </select>
                @if (errors()['decimals']) {
                  <span class="field-error">{{ errors()['decimals'] }}</span>
                }
              </div>
            }
            @if (tab() !== 'units' && draft.id !== null) {
              <label class="check"><input type="checkbox" name="active" [(ngModel)]="draft.isActive" [disabled]="draft.isDefault" /> Activo</label>
            }
            @if (tab() === 'warehouses' && draft.id !== null && !originalDefault) {
              <label class="check"><input type="checkbox" name="default" [(ngModel)]="draft.isDefault" /> Usar como almacén principal</label>
            }
          </div>
          <div class="dlg-foot">
            <button class="btn" type="button" (click)="dialogOpen.set(false)">Cancelar</button>
            <button class="btn btn-primary" type="submit" [disabled]="saving()">{{ saving() ? 'Guardando…' : 'Guardar' }}</button>
          </div>
        </form>
      </ik-dialog>
    </section>
  `,
})
export class CatalogsPage {
  private readonly api = inject(Api);
  private readonly toasts = inject(ToastService);

  protected readonly rows = [1, 2, 3, 4];
  protected readonly newLabel: Record<Tab, string> = { categories: 'Nueva categoría', units: 'Nueva unidad', warehouses: 'Nuevo almacén' };
  protected readonly tab = signal<Tab>('categories');
  protected readonly categories = httpResource<Category[]>(() => '/api/categories');
  protected readonly units = httpResource<Uom[]>(() => '/api/units');
  protected readonly warehouses = httpResource<Warehouse[]>(() => '/api/warehouses');

  protected draft: Draft = { ...EMPTY };
  protected originalDefault = false;
  protected readonly dialogOpen = signal(false);
  protected readonly dialogTitle = signal('');
  protected readonly errors = signal<FieldErrors>({});
  protected readonly formError = signal<string | null>(null);
  protected readonly saving = signal(false);

  protected create() {
    this.open({ ...EMPTY }, this.newLabel[this.tab()]);
  }

  protected edit(d: Partial<Draft>) {
    this.open({ ...EMPTY, ...d }, 'Editar');
  }

  private open(d: Draft, title: string) {
    this.draft = d;
    this.originalDefault = d.isDefault;
    this.errors.set({});
    this.formError.set(null);
    this.dialogTitle.set(title);
    this.dialogOpen.set(true);
  }

  async save() {
    const d = this.draft;
    const isNew = d.id === null;
    const tab = this.tab();
    let url: string;
    let body: Record<string, unknown>;
    let schema;
    if (tab === 'categories') {
      url = isNew ? '/api/categories' : `/api/categories/${d.id}`;
      body = isNew ? { name: d.name } : { name: d.name, isActive: d.isActive };
      schema = isNew ? CategorySchema : UpdateCategorySchema;
    } else if (tab === 'units') {
      url = isNew ? '/api/units' : `/api/units/${d.id}`;
      body = isNew ? { code: d.code, name: d.name, decimals: d.decimals } : { name: d.name, decimals: d.decimals };
      schema = isNew ? UomSchema : UpdateUomSchema;
    } else {
      url = isNew ? '/api/warehouses' : `/api/warehouses/${d.id}`;
      body = isNew ? { code: d.code, name: d.name } : { name: d.name, isActive: d.isActive, ...(d.isDefault && !this.originalDefault ? { isDefault: true } : {}) };
      schema = isNew ? WarehouseSchema : UpdateWarehouseSchema;
    }
    const v = validate(schema as Parameters<typeof validate>[0], body);
    if (v.errors) {
      this.errors.set(v.errors);
      return;
    }
    this.saving.set(true);
    this.formError.set(null);
    try {
      await (isNew ? this.api.post(url, v.data) : this.api.patch(url, v.data));
      this.dialogOpen.set(false);
      this.toasts.ok(isNew ? 'Creado' : 'Cambios guardados', d.name);
      (tab === 'categories' ? this.categories : tab === 'units' ? this.units : this.warehouses).reload();
    } catch (err) {
      const e = toApiError(err);
      this.errors.set(apiFieldErrors(e));
      this.formError.set(e.message);
    } finally {
      this.saving.set(false);
    }
  }
}
