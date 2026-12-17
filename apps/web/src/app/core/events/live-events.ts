import { DestroyRef, effect, inject, Injectable, signal } from '@angular/core';
import type { StockEvent } from '@ik/contracts';
import { Subject } from 'rxjs';
import { liveEventsEnabled } from '../../../environments/environment';
import { AuthStore } from '../auth/auth.store';

/**
 * Conexión única a /api/events (Server-Sent Events) mientras haya sesión.
 * Si el navegador o un proxy no la permiten, `connected` queda en false y las pantallas
 * siguen con su recarga periódica de respaldo.
 */
@Injectable({ providedIn: 'root' })
export class LiveEvents {
  private readonly auth = inject(AuthStore);
  private source: EventSource | null = null;
  private readonly subject = new Subject<StockEvent>();

  readonly events$ = this.subject.asObservable();
  readonly connected = signal(false);
  /** Cambia con cada evento: sirve como disparador en computed/effect. */
  readonly version = signal(0);

  constructor() {
    effect(() => {
      const user = this.auth.user();
      if (user && !user.mustChangePassword) this.open();
      else this.close();
    });
    inject(DestroyRef).onDestroy(() => this.close());
  }

  private open() {
    if (this.source || !liveEventsEnabled || typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/events', { withCredentials: true });
    es.onopen = () => this.connected.set(true);
    es.onerror = () => this.connected.set(false); // EventSource reintenta solo
    es.addEventListener('stock', (msg) => {
      try {
        this.subject.next(JSON.parse((msg as MessageEvent<string>).data) as StockEvent);
        this.version.update((v) => v + 1);
      } catch {
        /* evento mal formado: se ignora */
      }
    });
    this.source = es;
  }

  private close() {
    this.source?.close();
    this.source = null;
    this.connected.set(false);
  }
}
