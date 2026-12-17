import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import type { MovementDetail } from '@ik/contracts';
import { AuthStore } from '../../core/auth/auth.store';
import { Api } from '../../core/http/api';
import { toApiError } from '../../core/http/api-error';
import { ToastService } from '../../core/ui/toast';
import { formatDateTime, MoneyPipe, QtyPipe } from '../../shared/pipes/format';
import { REASON_LABEL, TYPE_BADGE } from '../../shared/ui/badges';
import { Dialog } from '../../shared/ui/dialog';
import { Skeleton } from '../../shared/ui/skeleton/skeleton';

/** Ficha de un movimiento. No se edita: se anula o se corrige con un ajuste vinculado. */
@Component({
  selector: 'ik-movement-detail-page',
  imports: [FormsModule, RouterLink, QtyPipe, MoneyPipe, Skeleton, Dialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page" style="max-width: 960px">
      <a class="back-link" routerLink="/kardex">← Movimientos</a>
      @if (res.error()) {
        <div class="card empty-state" role="alert">
          <strong>No se encontró el movimiento</strong>Puede que el enlace esté incompleto.
        </div>
      } @else if (m(); as m) {
        <div class="page-head">
          <div>
            <h2>
              Movimiento #{{ m.movementNo }}
              <span class="badge" [class]="typeBadge[m.type].badge">{{ typeBadge[m.type].label }}</span>
            </h2>
            <p>{{ dt(m.occurredAt) }} · registrado por {{ m.userName }}</p>
          </div>
          @if (auth.can('movement.adjust')) {
            <div class="page-actions">
              @if (m.canReverse) {
                <a class="btn" [routerLink]="['/kardex/nuevo']" [queryParams]="{ corrige: m.id }">Corregir</a>
              } @else {
                <button class="btn" type="button" disabled>Corregir</button>
              }
              <button class="btn btn-danger" type="button" [disabled]="!m.canReverse" (click)="reverseOpen.set(true)">Anular</button>
            </div>
          }
        </div>

        @if (!m.canReverse) {
          <div class="form-note">
            {{ m.adjustmentReason === 'REVERSAL' ? 'Este movimiento es una anulación: no se puede anular ni corregir.' : 'Este movimiento ya fue anulado. Su anulación aparece abajo.' }}
          </div>
        }

        <div class="card">
          <dl class="facts">
            <div><dt>Producto</dt><dd><a [routerLink]="['/kardex/producto', m.productId]">{{ m.sku }} · {{ m.productName }}</a></dd></div>
            <div>
              <dt>Cantidad</dt>
              <dd class="big" [class.pos]="m.direction > 0" [class.text-danger]="m.direction < 0">{{ m.direction > 0 ? '+' : '−' }}{{ m.quantity | qty: m.uomDecimals }} {{ m.uom }}</dd>
            </div>
            <div><dt>Saldo después</dt><dd class="big">{{ m.balanceAfter | qty: m.uomDecimals }} {{ m.uom }}</dd></div>
            <div><dt>Costo unitario</dt><dd>{{ m.unitCost | money }}</dd></div>
            <div><dt>Costo total</dt><dd>{{ m.totalCost | money }}</dd></div>
            <div><dt>Costo promedio después</dt><dd>{{ m.avgCostAfter | money }}</dd></div>
            <div><dt>Almacén</dt><dd>{{ m.warehouseCode }}</dd></div>
            <div><dt>Documento</dt><dd>{{ m.reference ?? '—' }}</dd></div>
            @if (m.adjustmentReason) {
              <div><dt>Tipo de ajuste</dt><dd>{{ reason[m.adjustmentReason] }}</dd></div>
            }
            <div><dt>Registrado en el sistema</dt><dd>{{ dt(m.createdAt) }}</dd></div>
            @if (m.reason) {
              <div style="grid-column: 1 / -1"><dt>Motivo u observación</dt><dd>{{ m.reason }}</dd></div>
            }
          </dl>
        </div>

        @if (m.original; as o) {
          <div class="card">
            <div class="card-header"><h3 class="card-title">Corrige al movimiento</h3></div>
            <div class="form-card" style="padding-top: 0">
              <a class="link-card row-link" [routerLink]="['/kardex', o.id]">
                <span>#{{ o.movementNo }} · {{ typeBadge[o.type].label }} · {{ o.direction > 0 ? '+' : '−' }}{{ o.quantity | qty }} {{ o.uom }} · {{ dt(o.occurredAt) }}</span>
                <span aria-hidden="true">→</span>
              </a>
            </div>
          </div>
        }
        @if (m.corrections.length) {
          <div class="card">
            <div class="card-header"><h3 class="card-title">Ajustes vinculados</h3></div>
            <div class="form-card inline-list" style="padding-top: 0">
              @for (c of m.corrections; track c.id) {
                <a class="link-card row-link" [routerLink]="['/kardex', c.id]">
                  <span>#{{ c.movementNo }} · {{ c.adjustmentReason ? reason[c.adjustmentReason] : 'Ajuste' }} · {{ c.direction > 0 ? '+' : '−' }}{{ c.quantity | qty }} {{ c.uom }} · {{ c.userName }} · {{ dt(c.occurredAt) }}</span>
                  <span aria-hidden="true">→</span>
                </a>
              }
            </div>
          </div>
        }

        <ik-dialog heading="Anular movimiento" [(open)]="reverseOpen">
          <form (ngSubmit)="reverse(m)">
            <div class="dlg-body">
              <p style="margin: 0">
                Se registrará un ajuste de {{ m.direction > 0 ? '−' : '+' }}{{ m.quantity | qty: m.uomDecimals }} {{ m.uom }} vinculado al #{{ m.movementNo }}.
                El movimiento original se conserva tal cual.
              </p>
              <div class="field">
                <label for="rev-reason">Motivo de la anulación</label>
                <textarea id="rev-reason" class="input" name="reason" maxlength="500" [(ngModel)]="reverseReason" [attr.aria-invalid]="!!reverseError() || null"></textarea>
                @if (reverseError()) {
                  <span class="field-error">{{ reverseError() }}</span>
                }
              </div>
            </div>
            <div class="dlg-foot">
              <button class="btn" type="button" (click)="reverseOpen.set(false)">Cancelar</button>
              <button class="btn btn-primary" type="submit" [disabled]="saving()">{{ saving() ? 'Anulando…' : 'Anular movimiento' }}</button>
            </div>
          </form>
        </ik-dialog>
      } @else {
        <div class="page-head"><div><ik-skeleton width="260px" height="24px" /><div style="height: 6px"></div><ik-skeleton width="200px" /></div></div>
        <div class="card">
          <dl class="facts">
            @for (i of [1, 2, 3, 4, 5, 6, 7, 8]; track i) {
              <div><dt><ik-skeleton width="80px" /></dt><dd><ik-skeleton width="120px" height="16px" /></dd></div>
            }
          </dl>
        </div>
      }
    </section>
  `,
})
export class MovementDetailPage {
  readonly id = input.required<string>();
  protected readonly auth = inject(AuthStore);
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastService);

  protected readonly typeBadge = TYPE_BADGE;
  protected readonly reason = REASON_LABEL;
  protected readonly dt = formatDateTime;

  protected readonly res = httpResource<MovementDetail>(() => `/api/movements/${this.id()}`);
  protected readonly m = computed(() => (this.res.hasValue() ? this.res.value() : null));

  protected readonly reverseOpen = signal(false);
  protected reverseReason = '';
  protected readonly reverseError = signal<string | null>(null);
  protected readonly saving = signal(false);
  private key = crypto.randomUUID();

  async reverse(m: MovementDetail) {
    const reason = this.reverseReason.trim();
    if (reason.length < 5) {
      this.reverseError.set('Explica la anulación (mínimo 5 caracteres)');
      return;
    }
    this.reverseError.set(null);
    this.saving.set(true);
    try {
      const r = await this.api.post<MovementDetail>(
        '/api/movements',
        {
          type: 'ADJUSTMENT',
          productId: m.productId,
          quantity: m.quantity,
          direction: m.direction === 1 ? -1 : 1,
          adjustmentReason: 'REVERSAL',
          correctsMovementId: m.id,
          reason,
        },
        { 'Idempotency-Key': this.key },
      );
      this.key = crypto.randomUUID();
      this.reverseOpen.set(false);
      this.toasts.ok(`Movimiento #${m.movementNo} anulado`, `Se registró el ajuste #${r.movementNo}.`);
      await this.router.navigate(['/kardex', r.id]);
    } catch (err) {
      this.reverseError.set(toApiError(err).message);
    } finally {
      this.saving.set(false);
    }
  }
}
