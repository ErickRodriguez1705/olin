import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { toApiError } from '../../../core/http/api-error';

@Component({
  selector: 'ik-widget-error',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.height]': 'height()', style: 'display:block' },
  template: `
    <div class="widget-error" role="alert">
      <span>{{ message() }}</span>
      <button type="button" class="btn btn-sm" (click)="retry.emit()">Reintentar</button>
    </div>
  `,
})
export class WidgetError {
  readonly error = input<unknown>();
  readonly height = input<string>('auto');
  readonly retry = output<void>();
  protected readonly message = computed(() => `No se pudo cargar. ${toApiError(this.error()).message}.`.replace('..', '.'));
}
