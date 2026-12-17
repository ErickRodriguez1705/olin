import { ChangeDetectionStrategy, Component, inject, Injectable, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

export interface Toast {
  id: number;
  tone: 'ok' | 'warn' | 'danger' | 'info';
  title: string;
  body?: string;
  link?: { label: string; path: string; query?: Record<string, string> };
}

/** Avisos breves en la esquina inferior derecha; se cierran solos a los 6 segundos. */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private seq = 0;
  readonly items = signal<Toast[]>([]);

  show(t: Omit<Toast, 'id'>, ms = 6000) {
    const id = ++this.seq;
    this.items.update((list) => [...list.slice(-3), { ...t, id }]);
    setTimeout(() => this.dismiss(id), ms);
  }

  ok(title: string, body?: string) {
    this.show({ tone: 'ok', title, body });
  }

  error(title: string, body?: string) {
    this.show({ tone: 'danger', title, body }, 8000);
  }

  dismiss(id: number) {
    this.items.update((list) => list.filter((t) => t.id !== id));
  }
}

@Component({
  selector: 'ik-toasts',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toasts" role="status" aria-live="polite">
      @for (t of toasts.items(); track t.id) {
        <div class="toast" [class]="'toast toast-' + t.tone">
          <span aria-hidden="true">{{ icon[t.tone] }}</span>
          <div>
            <strong>{{ t.title }}</strong>
            @if (t.body) {
              <span class="t-body">{{ t.body }}</span>
            }
            @if (t.link) {
              <div><a [routerLink]="t.link.path" [queryParams]="t.link.query" (click)="toasts.dismiss(t.id)">{{ t.link.label }}</a></div>
            }
          </div>
          <button type="button" class="btn btn-sm btn-ghost" aria-label="Cerrar aviso" (click)="toasts.dismiss(t.id)">✕</button>
        </div>
      }
    </div>
  `,
})
export class Toasts {
  protected readonly toasts = inject(ToastService);
  protected readonly icon = { ok: '✓', warn: '!', danger: '!', info: 'i' };
}
