import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

/** Paginación por páginas numeradas (listas con total conocido). */
@Component({
  selector: 'ik-pager',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pager">
      <span class="num">{{ from() }}–{{ to() }} de {{ total() }}</span>
      <div class="pager-buttons">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="pageChange.emit(page() - 1)">Anterior</button>
        <button type="button" class="btn btn-sm" [disabled]="page() >= pages()" (click)="pageChange.emit(page() + 1)">Siguiente</button>
      </div>
    </div>
  `,
})
export class Pager {
  readonly page = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly total = input.required<number>();
  readonly pageChange = output<number>();
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize())));
  protected readonly from = computed(() => (this.total() ? (this.page() - 1) * this.pageSize() + 1 : 0));
  protected readonly to = computed(() => Math.min(this.total(), this.page() * this.pageSize()));
}
