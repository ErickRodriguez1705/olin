import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
} from '@angular/core';
import { echarts, type EChartsOption } from './echarts-setup';

/** Contenedor de ECharts: se dibuja en el tamaño que le da su padre y se ajusta al redimensionar. */
@Component({
  selector: 'ik-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.height.px]': 'height()', style: 'display:block;width:100%' },
  template: '',
})
export class Chart {
  readonly option = input.required<EChartsOption>();
  readonly height = input(240);
  readonly ariaLabel = input<string>('');

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private instance: ReturnType<typeof echarts.init> | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.instance = echarts.init(this.el.nativeElement, undefined, { renderer: 'canvas' });
      this.instance.setOption(this.option());
      const ro = new ResizeObserver(() => this.instance?.resize());
      ro.observe(this.el.nativeElement);
      destroyRef.onDestroy(() => {
        ro.disconnect();
        this.instance?.dispose();
        this.instance = null;
      });
    });

    effect(() => {
      const opt = this.option();
      this.el.nativeElement.setAttribute('role', 'img');
      this.el.nativeElement.setAttribute('aria-label', this.ariaLabel());
      this.instance?.setOption(opt, { notMerge: false, lazyUpdate: true });
    });
  }
}
