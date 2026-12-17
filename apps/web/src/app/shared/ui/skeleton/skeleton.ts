import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Bloque de carga. Se le da el tamaño exacto del contenido que reemplaza. */
@Component({
  selector: 'ik-skeleton',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'sk',
    '[class.sk-circle]': 'circle()',
    '[style.width]': 'w()',
    '[style.height]': 'h()',
    '[style.border-radius]': 'radius()',
    'aria-hidden': 'true',
  },
  template: '',
})
export class Skeleton {
  readonly width = input<string | number>('100%');
  readonly height = input<string | number>(12);
  readonly radius = input<string | null>(null);
  readonly circle = input(false);

  protected readonly w = computed(() => toCss(this.width()));
  protected readonly h = computed(() => toCss(this.height()));
}

function toCss(v: string | number) {
  return typeof v === 'number' ? `${v}px` : v;
}
