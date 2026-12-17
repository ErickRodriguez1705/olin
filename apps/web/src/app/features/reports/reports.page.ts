import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  MOVEMENT_TYPES,
  REPORT_PREVIEW_LIMIT,
  REPORTS,
  type Category,
  type ColumnType,
  type ProductDetail,
  type ProductOption,
  type ReportKind,
  type ReportResult,
} from '@ik/contracts';
import { isDemo } from '../../../environments/environment';
import { AuthStore } from '../../core/auth/auth.store';
import { TYPE_BADGE } from '../../shared/ui/badges';
import { ProductPicker } from '../../shared/ui/product-picker';
import { Skeleton } from '../../shared/ui/skeleton/skeleton';
import { qs, todayLima } from '../../shared/util/forms';

const money = new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cost = new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const qty = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 3 });

/** Reportes con vista previa y descarga en CSV o Excel. Cada descarga queda en la auditoría. */
@Component({
  selector: 'ik-reports-page',
  imports: [FormsModule, ProductPicker, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <div class="page-head">
        <div>
          <h2>Reportes</h2>
          <p>Revisa la vista previa y descarga el archivo completo en CSV o Excel.</p>
        </div>
      </div>

      <div class="card">
        <div class="tabs" role="tablist" aria-label="Tipo de reporte">
          @for (r of reports; track r.kind) {
            <button class="tab" role="tab" type="button" [attr.aria-selected]="kind() === r.kind" (click)="go({ tipo: r.kind === 'kardex' ? null : r.kind, producto: null })">{{ r.title }}</button>
          }
        </div>
        <div class="report-desc">{{ info().description }}</div>
        <form class="filters" (ngSubmit)="apply()">
          @if (info().filters.includes('period')) {
            <div class="field">
              <label for="r-from">Desde</label>
              <input id="r-from" class="input" type="date" name="from" [(ngModel)]="from" />
            </div>
            <div class="field">
              <label for="r-to">Hasta</label>
              <input id="r-to" class="input" type="date" name="to" [(ngModel)]="to" />
            </div>
          }
          @if (info().filters.includes('product')) {
            <div class="field grow">
              <label for="r-product">Producto{{ info().needsProduct ? '' : ' (opcional)' }}</label>
              @if (productLabel()) {
                <div class="chip-row">
                  <span class="chip">{{ productLabel() }}</span>
                  <button class="link-btn" type="button" (click)="go({ producto: null })">Cambiar</button>
                </div>
              } @else {
                <ik-product-picker inputId="r-product" (picked)="pickProduct($event)" />
              }
            </div>
          }
          @if (info().filters.includes('category')) {
            <div class="field">
              <label for="r-cat">Categoría</label>
              <select id="r-cat" class="select" name="cat" [(ngModel)]="categoryId">
                <option value="">Todas</option>
                @for (c of categories.value() ?? []; track c.id) {
                  <option [value]="c.id">{{ c.name }}</option>
                }
              </select>
            </div>
          }
          @if (info().filters.includes('type')) {
            <div class="field">
              <label for="r-type">Tipo</label>
              <select id="r-type" class="select" name="type" [(ngModel)]="type">
                <option value="">Todos</option>
                @for (t of types; track t) {
                  <option [value]="t">{{ typeBadge[t].label }}</option>
                }
              </select>
            </div>
          }
          <button class="btn btn-sm" type="submit">Ver vista previa</button>
          <span class="ml download-group">
            <a class="btn btn-sm" [class.disabled]="!canDownload()" [attr.aria-disabled]="!canDownload() || null" [attr.href]="canDownload() && !demo ? exportUrl('csv') : null" (click)="demoCsv($event)">Descargar CSV</a>
            <a class="btn btn-sm btn-primary" [class.disabled]="!canDownload() || demo" [attr.aria-disabled]="!canDownload() || demo || null" [attr.href]="canDownload() && !demo ? exportUrl('xlsx') : null" [attr.title]="demo ? 'En la demo solo está disponible el CSV' : null">Descargar Excel</a>
          </span>
        </form>

        @if (info().needsProduct && !params()['producto']) {
          <div class="empty-state"><strong>Elige un producto</strong>El Kardex valorizado se arma para un producto a la vez.</div>
        } @else if (preview.error()) {
          <div class="empty-state" role="alert"><strong>No se pudo generar el reporte</strong>{{ errorMessage() }}</div>
        } @else if (preview.isLoading() && !result()) {
          <div class="dt-wrap">
            <table class="dt">
              <tbody>
                @for (r of [1, 2, 3, 4, 5, 6, 7]; track r) {
                  <tr class="sk-row">
                    @for (c of [1, 2, 3, 4, 5, 6]; track c) {
                      <td><ik-skeleton [width]="c === 2 ? '180px' : '70px'" /></td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else if (result(); as r) {
          <div class="report-meta">
            <span>{{ r.subtitle }}</span>
            <span class="num">{{ r.total === 0 ? 'Sin filas' : r.total > r.rows.length ? 'Mostrando ' + r.rows.length + ' de ' + r.total + ' filas; la descarga trae todas' : r.total + (r.total === 1 ? ' fila' : ' filas') }}</span>
          </div>
          <div class="dt-wrap">
            <table class="dt">
              <caption class="sr-only">{{ r.title }}</caption>
              <thead>
                <tr>
                  @for (c of r.columns; track c.key) {
                    <th scope="col" [class.r]="isNum(c.type)">{{ c.label }}</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of r.rows; track $index) {
                  <tr>
                    @for (c of r.columns; track c.key) {
                      <td [class.r]="isNum(c.type)" [class.num]="isNum(c.type) || c.type === 'date'" [class.wrap]="c.type === 'text' && c.key !== 'sku'">{{ cell(row[c.key], c.type) }}</td>
                    }
                  </tr>
                } @empty {
                  <tr><td [attr.colspan]="r.columns.length" class="empty-state"><strong>No hay datos para estos filtros</strong>Amplía el periodo o quita la categoría.</td></tr>
                }
              </tbody>
              @if (r.rows.length && hasTotals(r)) {
                <tfoot>
                  <tr>
                    @for (c of r.columns; track c.key; let first = $first) {
                      <td [class.r]="isNum(c.type)" class="num">{{ first ? 'Total' : r.totals[c.key] !== undefined ? cell(r.totals[c.key], c.type) : '' }}</td>
                    }
                  </tr>
                </tfoot>
              }
            </table>
          </div>
        }
      </div>
    </section>
  `,
})
export class ReportsPage {
  protected readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly demo = isDemo;
  protected readonly reports = REPORTS;
  protected readonly types = MOVEMENT_TYPES;
  protected readonly typeBadge = TYPE_BADGE;
  protected readonly params = toSignal(this.route.queryParams, { initialValue: this.route.snapshot.queryParams }) as () => Record<string, string>;
  protected readonly kind = computed<ReportKind>(() => (this.params()['tipo'] as ReportKind) ?? 'kardex');
  protected readonly info = computed(() => REPORTS.find((r) => r.kind === this.kind()) ?? REPORTS[0]);

  protected from = this.route.snapshot.queryParamMap.get('desde') ?? todayLima(-30);
  protected to = this.route.snapshot.queryParamMap.get('hasta') ?? todayLima();
  protected categoryId = this.route.snapshot.queryParamMap.get('categoria') ?? '';
  protected type = this.route.snapshot.queryParamMap.get('mov') ?? '';
  private readonly pickedLabel = signal<string | null>(null);

  protected readonly categories = httpResource<Category[]>(() => '/api/categories');
  private readonly productRes = httpResource<ProductDetail>(() => {
    const id = this.params()['producto'];
    return id && !this.pickedLabel() ? `/api/products/${id}` : undefined;
  });
  protected readonly productLabel = computed(() => {
    if (!this.params()['producto']) return null;
    if (this.pickedLabel()) return this.pickedLabel();
    return this.productRes.hasValue() ? `${this.productRes.value().sku} · ${this.productRes.value().name}` : 'Cargando…';
  });

  /** Filtros que realmente aplican al reporte elegido. */
  private readonly query = computed(() => {
    const p = this.params();
    const f = this.info().filters;
    return {
      from: f.includes('period') ? (p['desde'] ?? todayLima(-30)) : null,
      to: f.includes('period') ? (p['hasta'] ?? todayLima()) : null,
      productId: f.includes('product') ? p['producto'] : null,
      categoryId: f.includes('category') ? p['categoria'] : null,
      type: f.includes('type') ? p['mov'] : null,
    };
  });
  protected readonly canDownload = computed(() => !(this.info().needsProduct && !this.params()['producto']) && !!this.result());

  protected readonly preview = httpResource<ReportResult>(() => {
    if (this.info().needsProduct && !this.params()['producto']) return undefined;
    return `/api/reports/${this.kind()}${qs(this.query())}`;
  });
  protected readonly result = computed(() => (this.preview.hasValue() ? this.preview.value() : null));
  protected readonly errorMessage = computed(() => {
    const e = this.preview.error() as { error?: { message?: string } } | undefined;
    return e?.error?.message ?? 'Revisa los filtros e inténtalo de nuevo.';
  });

  protected go(patch: Record<string, string | null>) {
    if ('producto' in patch) this.pickedLabel.set(null);
    void this.router.navigate([], { queryParams: patch, queryParamsHandling: 'merge' });
  }

  protected apply() {
    this.go({ desde: this.from || null, hasta: this.to || null, categoria: this.categoryId || null, mov: this.type || null });
  }

  protected pickProduct(o: ProductOption) {
    this.go({ producto: o.id });
    this.pickedLabel.set(`${o.sku} · ${o.name}`);
  }

  protected exportUrl(format: 'csv' | 'xlsx') {
    return `/api/reports/${this.kind()}/export${qs({ ...this.query(), format })}`;
  }

  protected isNum(t: ColumnType) {
    return t === 'qty' || t === 'money' || t === 'cost' || t === 'int';
  }

  protected hasTotals(r: ReportResult) {
    return Object.keys(r.totals).length > 0;
  }

  protected cell(v: string | number | null | undefined, t: ColumnType): string {
    if (v === null || v === undefined || v === '') return '';
    switch (t) {
      case 'money':
        return money.format(Number(v));
      case 'cost':
        return cost.format(Number(v));
      case 'qty':
      case 'int':
        return qty.format(Number(v));
      case 'date': {
        const s = String(v);
        const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(s);
        return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ' ' + m[4] : ''}` : s;
      }
      default:
        return String(v);
    }
  }

  /** La demo no tiene servidor: arma el CSV con la vista previa. */
  protected demoCsv(e: Event) {
    if (!this.demo) return;
    e.preventDefault();
    const r = this.result();
    if (!r) return;
    const esc = (s: string) => (/[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const lines = [r.columns.map((c) => esc(c.label)).join(','), ...r.rows.map((row) => r.columns.map((c) => esc(String(row[c.key] ?? ''))).join(','))];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `olin-${r.kind}-${todayLima()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  protected readonly previewLimit = REPORT_PREVIEW_LIMIT;
}
