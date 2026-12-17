import { Directive, effect, inject, input, TemplateRef, ViewContainerRef } from '@angular/core';
import type { Permission } from '@ik/contracts';
import { AuthStore } from '../auth/auth.store';

/** <button *ikCan="'movement.create'">…</button> — oculta lo que el rol no puede usar. */
@Directive({ selector: '[ikCan]' })
export class CanDirective {
  readonly ikCan = input.required<Permission>();
  private readonly auth = inject(AuthStore);
  private readonly tpl = inject(TemplateRef);
  private readonly vcr = inject(ViewContainerRef);
  private shown = false;

  constructor() {
    effect(() => {
      this.auth.user();
      const allowed = this.auth.can(this.ikCan());
      if (allowed && !this.shown) {
        this.vcr.createEmbeddedView(this.tpl);
        this.shown = true;
      } else if (!allowed && this.shown) {
        this.vcr.clear();
        this.shown = false;
      }
    });
  }
}
