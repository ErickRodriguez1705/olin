import { ChangeDetectionStrategy, Component, effect, ElementRef, input, model, viewChild } from '@angular/core';

/** Diálogo modal nativo (<dialog>): foco atrapado, Esc para cerrar y fondo inerte sin librerías. */
@Component({
  selector: 'ik-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dlg class="dlg" [attr.aria-labelledby]="titleId" (close)="open.set(false)" (cancel)="open.set(false)">
      @if (open()) {
        <div class="dlg-head">
          <h3 [id]="titleId">{{ heading() }}</h3>
          <button type="button" class="btn btn-sm btn-ghost" aria-label="Cerrar" (click)="open.set(false)">✕</button>
        </div>
        <ng-content />
      }
    </dialog>
  `,
})
export class Dialog {
  readonly heading = input.required<string>();
  readonly open = model(false);
  protected readonly titleId = `dlg-${Math.random().toString(36).slice(2, 8)}`;
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  constructor() {
    effect(() => {
      const el = this.dlg().nativeElement;
      if (this.open() && !el.open) el.showModal();
      if (!this.open() && el.open) el.close();
    });
  }
}
