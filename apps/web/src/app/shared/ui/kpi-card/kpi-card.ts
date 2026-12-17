import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Skeleton } from '../skeleton/skeleton';

export type KpiTone = 'neutral' | 'ok' | 'warn' | 'danger';

/** Tarjeta KPI de 112 px de alto; su skeleton ocupa exactamente lo mismo. */
@Component({
  selector: 'ik-kpi-card',
  imports: [Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="card kpi" [attr.aria-busy]="loading()">
      @if (loading()) {
        <ik-skeleton [width]="96" [height]="12" />
        <ik-skeleton class="value-sk" [width]="120" [height]="28" />
        <ik-skeleton [width]="140" [height]="12" />
      } @else {
        <span class="label">{{ label() }}</span>
        <span class="value num" [class]="'tone-' + tone()">{{ value() }}</span>
        <span class="hint">{{ hint() }}</span>
      }
    </div>
  `,
  styles: `
    .kpi {
      height: 112px;
      display: grid;
      grid-template-rows: 16px 36px 16px;
      align-content: center;
      gap: 6px;
      padding: 0 var(--sp-5);
    }
    .label { font-size: var(--text-sm); color: var(--text-secondary); font-weight: 500; line-height: 16px; }
    .value { font-size: var(--text-kpi); font-weight: 600; letter-spacing: -0.02em; line-height: 36px; }
    .hint { font-size: var(--text-xs); color: var(--text-muted); line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .value-sk { align-self: center; }
    .tone-warn { color: var(--warn); }
    .tone-danger { color: var(--danger); }
    .tone-ok { color: var(--ok); }
  `,
})
export class KpiCard {
  readonly label = input('');
  readonly value = input<string | number>('');
  readonly hint = input('');
  readonly tone = input<KpiTone>('neutral');
  readonly loading = input(false);
}
