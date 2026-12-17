import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { AuthStore } from '../auth/auth.store';
import { NAV } from './nav';
import { AlertSummaryStore } from '../alerts/alert-summary';
import { LiveEvents } from '../events/live-events';
import { Toasts } from '../ui/toast';

@Component({
  selector: 'ik-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Toasts],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shell.html',
  styleUrl: './shell.css',
})
export class Shell {
  protected readonly auth = inject(AuthStore);
  protected readonly alerts = inject(AlertSummaryStore);
  protected readonly live = inject(LiveEvents);
  private readonly router = inject(Router);

  protected readonly items = computed(() => {
    this.auth.user();
    return NAV.filter((i) => this.auth.can(i.permission));
  });

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );

  protected readonly title = computed(() => {
    const url = this.url();
    if (url.startsWith('/cuenta')) return 'Mi cuenta';
    if (url.startsWith('/catalogos')) return 'Productos';
    return NAV.find((i) => url.startsWith(i.path))?.label ?? 'Dashboard';
  });

  protected readonly initials = computed(() =>
    (this.auth.user()?.fullName ?? '')
      .split(' ')
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase(),
  );

  protected readonly loggingOut = signal(false);

  async logout() {
    this.loggingOut.set(true);
    await this.auth.logout().catch(() => undefined);
    this.loggingOut.set(false);
    await this.router.navigate(['/login']);
  }
}
