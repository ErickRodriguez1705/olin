import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  ADJUSTMENT_REASONS,
  CreateMovementSchema,
  decimalsOf,
  type AdjustmentReason,
  type MovementDetail,
  type MovementType,
  type ProductDetail,
  type ProductOption,
} from '@ik/contracts';
import { Api } from '../../core/http/api';
import { toApiError } from '../../core/http/api-error';
import { ToastService } from '../../core/ui/toast';
import { formatDateTime, MoneyPipe, QtyPipe } from '../../shared/pipes/format';
import { REASON_LABEL, STATUS_BADGE, TYPE_BADGE } from '../../shared/ui/badges';
import { ProductPicker } from '../../shared/ui/product-picker';
import { apiFieldErrors, compact, validate, type FieldErrors } from '../../shared/util/forms';

const TYPES: MovementType[] = ['IN', 'OUT', 'WASTE', 'ADJUSTMENT'];
const HINT: Record<MovementType, string> = {
  IN: 'Mercadería que entra: compras, devoluciones de clientes. Lleva costo unitario.',
  OUT: 'Mercadería que sale por venta o consumo. Se valoriza al costo promedio.',
  WASTE: 'Pérdida por vencimiento, daño o robo. Se valoriza al costo promedio.',
  ADJUSTMENT: 'Corrige el saldo con una explicación. Para deshacer un movimiento, usa Anular desde su detalle.',
};

/** Formulario de movimiento: valida con el mismo esquema que el backend y muestra el saldo resultante antes de guardar. */
@Component({
  selector: 'ik-new-movement-page',
  imports: [FormsModule, RouterLink, ProductPicker, QtyPipe, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page" style="max-width: 860px">
      <div>
        <a class="back-link" routerLink="/kardex">← Movimientos</a>
        <div class="page-head">
          <div>
            <h2>{{ original() ? 'Corregir movimiento #' + original()!.movementNo : 'Registrar movimiento' }}</h2>
            <p>{{ hint() }}</p>
          </div>
        </div>
      </div>

      <form class="card form-card" (ngSubmit)="submit()" novalidate>
        @if (formError()) {
          <div class="form-error" role="alert">{{ formError() }}</div>
        }

        @if (original(); as o) {
          <div class="link-card">
            <span>
              <span class="badge" [class]="typeBadge[o.type].badge">{{ typeBadge[o.type].label }}</span>
              #{{ o.movementNo }} · {{ o.sku }} · {{ o.direction > 0 ? '+' : '−' }}{{ o.quantity | qty }} {{ o.uom }} · {{ dt(o.occurredAt) }}
            </span>
            <a [routerLink]="['/kardex', o.id]">Ver original</a>
          </div>
        } @else {
          <div class="field">
            <span class="label" id="type-label">Tipo de movimiento</span>
            <div class="segmented" role="group" aria-labelledby="type-label">
              @for (t of types; track t) {
                <button type="button" [attr.aria-pressed]="type() === t" (click)="setType(t)">{{ typeBadge[t].label }}</button>
              }
            </div>
          </div>
        }

        <div class="field">
          <label for="product">Producto</label>
          @if (original() || lockedProduct()) {
            <input id="product" class="input" [value]="product() ? product()!.sku + ' · ' + product()!.name : 'Cargando…'" disabled />
          } @else {
            <ik-product-picker inputId="product" [invalid]="!!errors()['productId']" (picked)="pick($event)" />
          }
          @if (errors()['productId']) {
            <span class="field-error">{{ errors()['productId'] }}</span>
          }
        </div>

        @if (product(); as p) {
          <div class="balance-box" aria-live="polite">
            <div>
              <span>Saldo actual</span>
              <strong>{{ p.quantity | qty: p.uomDecimals }} {{ p.uom }}</strong>
            </div>
            <div>
              <span>Movimiento</span>
              <strong>{{ delta() === null ? '—' : (sign() > 0 ? '+' : '−') + (delta()! | qty: p.uomDecimals) }}</strong>
            </div>
            <div [class.neg]="resulting() !== null && resulting()! < 0">
              <span>Saldo después</span>
              <strong>{{ resulting() === null ? '—' : (resulting()! | qty: p.uomDecimals) }}</strong>
            </div>
          </div>
          @if (resulting() !== null && resulting()! < 0) {
            <div class="form-error" role="alert">No alcanza el stock: hay {{ p.quantity | qty: p.uomDecimals }} {{ p.uom }} y el saldo no puede quedar negativo.</div>
          }
          <span class="field-hint">
            Estado: <span class="badge" [class]="statusBadge[p.status].badge">{{ statusBadge[p.status].label }}</span>
            · Costo promedio {{ p.avgCost | money }}
          </span>
        }

        <div class="form-grid">
          @if (type() === 'ADJUSTMENT' && !original()) {
            <div class="field">
              <span class="label" id="dir-label">Sentido</span>
              <div class="segmented" role="group" aria-labelledby="dir-label">
                <button type="button" [attr.aria-pressed]="direction() === 1" (click)="direction.set(1)">Suma</button>
                <button type="button" [attr.aria-pressed]="direction() === -1" (click)="direction.set(-1)">Resta</button>
              </div>
              @if (errors()['direction']) {
                <span class="field-error">{{ errors()['direction'] }}</span>
              }
            </div>
            <div class="field">
              <label for="adj">Tipo de ajuste</label>
              <select id="adj" class="select" name="adj" [(ngModel)]="adjustmentReason" [attr.aria-invalid]="!!errors()['adjustmentReason'] || null">
                <option value="">Elige…</option>
                @for (r of manualReasons; track r) {
                  <option [value]="r">{{ reasonLabel[r] }}</option>
                }
              </select>
              @if (errors()['adjustmentReason']) {
                <span class="field-error">{{ errors()['adjustmentReason'] }}</span>
              }
            </div>
          }
          @if (original()) {
            <div class="field span-2">
              <span class="label" id="dir-label">Sentido de la corrección</span>
              <div class="segmented" role="group" aria-labelledby="dir-label">
                <button type="button" [attr.aria-pressed]="direction() === 1" (click)="direction.set(1)">Suma al saldo</button>
                <button type="button" [attr.aria-pressed]="direction() === -1" (click)="direction.set(-1)">Resta del saldo</button>
              </div>
              <span class="field-hint">Registra solo la diferencia. Ejemplo: si se anotaron 12 y eran 10, resta 2.</span>
            </div>
          }

          <div class="field">
            <label for="qty">Cantidad{{ product() ? ' (' + product()!.uom + ')' : '' }}</label>
            <input
              id="qty"
              class="input num"
              name="qty"
              inputmode="decimal"
              autocomplete="off"
              [(ngModel)]="quantity"
              (ngModelChange)="qtyText.set($event)"
              [attr.aria-invalid]="!!errors()['quantity'] || null"
            />
            @if (errors()['quantity']) {
              <span class="field-error">{{ errors()['quantity'] }}</span>
            } @else if (product()) {
              <span class="field-hint">{{ product()!.uomDecimals ? 'Hasta ' + product()!.uomDecimals + ' decimales' : 'Solo unidades enteras' }}</span>
            }
          </div>

          @if (type() === 'IN') {
            <div class="field">
              <label for="cost">Costo unitario (S/)</label>
              <input id="cost" class="input num" name="cost" inputmode="decimal" autocomplete="off" [(ngModel)]="unitCost" [attr.aria-invalid]="!!errors()['unitCost'] || null" />
              @if (errors()['unitCost']) {
                <span class="field-error">{{ errors()['unitCost'] }}</span>
              } @else {
                <span class="field-hint">Sin IGV. Recalcula el costo promedio.</span>
              }
            </div>
          }

          <div class="field">
            <label for="doc">Documento de referencia</label>
            <input id="doc" class="input" name="doc" maxlength="60" placeholder="Factura, guía u orden (opcional)" [(ngModel)]="referenceDoc" />
            @if (errors()['referenceDoc']) {
              <span class="field-error">{{ errors()['referenceDoc'] }}</span>
            }
          </div>

          <div class="field">
            <label for="when">Fecha y hora del hecho</label>
            <input id="when" class="input" name="when" type="datetime-local" [(ngModel)]="occurredAt" [attr.aria-invalid]="!!errors()['occurredAt'] || null" />
            @if (errors()['occurredAt']) {
              <span class="field-error">{{ errors()['occurredAt'] }}</span>
            } @else {
              <span class="field-hint">Vacío = ahora. Hora de Lima.</span>
            }
          </div>

          <div class="field span-2">
            <label for="reason">{{ type() === 'ADJUSTMENT' ? 'Motivo (obligatorio)' : 'Observación' }}</label>
            <textarea id="reason" class="input" name="reason" maxlength="500" [(ngModel)]="reason" [attr.aria-invalid]="!!errors()['reason'] || null"></textarea>
            @if (errors()['reason']) {
              <span class="field-error">{{ errors()['reason'] }}</span>
            }
          </div>
        </div>

        <div class="form-actions">
          <a class="btn" routerLink="/kardex">Cancelar</a>
          <button class="btn btn-primary" type="submit" [disabled]="saving() || (resulting() !== null && resulting()! < 0)">
            {{ saving() ? 'Registrando…' : 'Registrar ' + typeBadge[type()].label.toLowerCase() }}
          </button>
        </div>
      </form>
    </section>
  `,
})
export class NewMovementPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toasts = inject(ToastService);
  private readonly picker = viewChild(ProductPicker);

  protected readonly types = TYPES;
  protected readonly typeBadge = TYPE_BADGE;
  protected readonly statusBadge = STATUS_BADGE;
  protected readonly reasonLabel = REASON_LABEL;
  protected readonly manualReasons = ADJUSTMENT_REASONS.filter((r) => r === 'PHYSICAL_COUNT' || r === 'OTHER');
  protected readonly dt = formatDateTime;

  protected readonly type = signal<MovementType>('IN');
  protected readonly product = signal<ProductOption | null>(null);
  protected readonly lockedProduct = signal(false);
  protected readonly original = signal<MovementDetail | null>(null);
  protected readonly direction = signal<1 | -1 | null>(null);
  protected readonly qtyText = signal('');
  protected quantity = '';
  protected unitCost = '';
  protected referenceDoc = '';
  protected occurredAt = '';
  protected reason = '';
  protected adjustmentReason: AdjustmentReason | '' = '';

  protected readonly errors = signal<FieldErrors>({});
  protected readonly formError = signal<string | null>(null);
  protected readonly saving = signal(false);
  /** Misma clave en cada reintento: si la red falla después de guardar, el servidor no duplica el movimiento. */
  private idempotencyKey = crypto.randomUUID();

  protected readonly hint = computed(() => (this.original() ? 'La corrección queda vinculada al movimiento original; el original no cambia.' : HINT[this.type()]));
  protected readonly sign = computed(() => {
    const t = this.type();
    if (t === 'IN') return 1;
    if (t === 'OUT' || t === 'WASTE') return -1;
    return this.direction() ?? 1;
  });
  protected readonly delta = computed(() => {
    const n = Number(this.qtyText().replace(',', '.'));
    return this.qtyText().trim() && Number.isFinite(n) && n > 0 ? n : null;
  });
  protected readonly resulting = computed(() => {
    const p = this.product();
    const d = this.delta();
    if (!p || d === null || (this.type() === 'ADJUSTMENT' && !this.direction())) return null;
    return Math.round((Number(p.quantity) + this.sign() * d) * 1000) / 1000;
  });

  constructor() {
    const p = this.route.snapshot.queryParamMap;
    const tipo = p.get('tipo') as MovementType | null;
    if (tipo && TYPES.includes(tipo)) this.type.set(tipo);
    const corrige = p.get('corrige');
    const producto = p.get('producto');
    if (corrige) void this.loadOriginal(corrige);
    else if (producto) void this.loadProduct(producto, false);
  }

  protected setType(t: MovementType) {
    this.type.set(t);
    this.errors.set({});
    if (t !== 'IN') this.unitCost = '';
    if (t !== 'ADJUSTMENT') this.direction.set(null);
  }

  protected pick(o: ProductOption) {
    this.product.set(o);
    this.errors.update(({ productId: _, ...rest }) => rest);
  }

  private async loadOriginal(id: string) {
    try {
      const m = await this.api.get<MovementDetail>(`/api/movements/${id}`);
      this.original.set(m);
      this.type.set('ADJUSTMENT');
      this.adjustmentReason = 'CORRECTION';
      await this.loadProduct(m.productId, true);
    } catch (err) {
      this.formError.set(toApiError(err).message);
    }
  }

  private async loadProduct(id: string, lock: boolean) {
    try {
      const d = await this.api.get<ProductDetail>(`/api/products/${id}`);
      if (!d.isActive) {
        this.formError.set('El producto está desactivado: no admite movimientos.');
        return;
      }
      this.product.set({ id: d.id, sku: d.sku, name: d.name, uom: d.uom, uomDecimals: d.uomDecimals, quantity: d.quantity, avgCost: d.avgCost, status: d.status });
      this.lockedProduct.set(lock);
      this.picker()?.setText(`${d.sku} · ${d.name}`);
    } catch (err) {
      this.formError.set(toApiError(err).message);
    }
  }

  async submit() {
    this.formError.set(null);
    const p = this.product();
    const quantity = this.quantity.trim().replace(',', '.');
    const errs: FieldErrors = {};
    if (p && quantity && decimalsOf(quantity) > p.uomDecimals) {
      errs['quantity'] = p.uomDecimals ? `Máximo ${p.uomDecimals} decimales para ${p.uom}` : `${p.uom} solo admite cantidades enteras`;
    }
    const t = this.type();
    const body = compact({
      type: t,
      productId: p?.id ?? '',
      quantity,
      unitCost: t === 'IN' ? this.unitCost.trim().replace(',', '.') : '',
      direction: t === 'ADJUSTMENT' ? (this.direction() ?? undefined) : undefined,
      adjustmentReason: t === 'ADJUSTMENT' ? this.adjustmentReason : '',
      correctsMovementId: this.original()?.id ?? '',
      reason: this.reason.trim(),
      referenceDoc: this.referenceDoc.trim(),
      // Perú no tiene horario de verano: la hora local siempre es UTC-05:00.
      occurredAt: this.occurredAt ? `${this.occurredAt.length === 16 ? this.occurredAt + ':00' : this.occurredAt}-05:00` : '',
    });
    const v = validate(CreateMovementSchema, body);
    const all = { ...(v.errors ?? {}), ...errs };
    if (!p) all['productId'] = 'Elige un producto';
    if (Object.keys(all).length) {
      this.errors.set(all);
      return;
    }
    this.errors.set({});
    this.saving.set(true);
    try {
      const m = await this.api.post<MovementDetail>('/api/movements', v.data, { 'Idempotency-Key': this.idempotencyKey });
      this.idempotencyKey = crypto.randomUUID();
      this.toasts.ok(`Movimiento #${m.movementNo} registrado`, `Nuevo saldo de ${m.sku}: ${Number(m.balanceAfter).toLocaleString('es-PE')} ${m.uom}`);
      await this.router.navigate(['/kardex', m.id]);
    } catch (err) {
      const e = toApiError(err);
      this.errors.set(apiFieldErrors(e));
      if (e.error === 'IDEMPOTENCY_KEY_REUSED') this.idempotencyKey = crypto.randomUUID();
      this.formError.set(e.statusCode === 0 ? 'No hay conexión. Puedes volver a pulsar Registrar: no se duplicará.' : e.message);
      if (e.error === 'INSUFFICIENT_STOCK' && p) void this.loadProduct(p.id, this.lockedProduct());
    } finally {
      this.saving.set(false);
    }
  }
}
