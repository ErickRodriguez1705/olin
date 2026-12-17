import { httpResource } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { AlertSummary } from '@ik/contracts';
import { AuthStore } from '../auth/auth.store';
import { LiveEvents } from '../events/live-events';
import { ToastService } from '../ui/toast';

const LEVEL_TEXT = { OUT_OF_STOCK: 'Producto agotado', CRITICAL: 'Stock crítico', LOW: 'Stock bajo' } as const;
const FALLBACK_MS = 60_000;

/** Contador de la campana y aviso emergente cuando se abre una alerta nueva. */
@Injectable({ providedIn: 'root' })
export class AlertSummaryStore {
  private readonly auth = inject(AuthStore);
  private readonly live = inject(LiveEvents);
  private readonly toasts = inject(ToastService);

  readonly summary = httpResource<AlertSummary>(() => (this.auth.user() && this.auth.can('alert.view') && !this.auth.user()?.mustChangePassword ? '/api/alerts/summary' : undefined));
  readonly open = computed(() => (this.summary.hasValue() ? this.summary.value().open : 0));
  readonly active = computed(() => (this.summary.hasValue() ? this.summary.value().active : 0));

  constructor() {
    this.live.events$.pipe(takeUntilDestroyed()).subscribe((e) => {
      if (e.kind !== 'alert') return;
      this.summary.reload();
      if (e.isNew && e.status === 'OPEN' && e.level) {
        this.toasts.show({
          tone: e.level === 'LOW' ? 'warn' : 'danger',
          title: LEVEL_TEXT[e.level],
          body: 'Se abrió una alerta de inventario.',
          link: { label: 'Ver alertas', path: '/alertas' },
        });
      }
    });
    // Respaldo si no hay canal en vivo (proxy que corta SSE o la demo sin servidor).
    const timer = setInterval(() => {
      if (!this.live.connected() && document.visibilityState === 'visible' && this.auth.user()) this.summary.reload();
    }, FALLBACK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }
}
