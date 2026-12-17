import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import type { LoginInput, SessionUser } from '@ik/contracts';
import { can, ROLE_LABELS, type Permission } from '@ik/contracts/roles';
import { firstValueFrom } from 'rxjs';

/** Usuario en sesión y su rol. La cookie es HttpOnly: el navegador nunca ve el token. */
@Injectable({ providedIn: 'root' })
export class AuthStore {
  private readonly http = inject(HttpClient);
  private readonly _user = signal<SessionUser | null>(null);
  private loading: Promise<SessionUser | null> | null = null;

  readonly user = this._user.asReadonly();
  readonly isLoggedIn = computed(() => this._user() !== null);
  readonly roleLabel = computed(() => {
    const u = this._user();
    return u ? ROLE_LABELS[u.role] : '';
  });

  can(permission: Permission): boolean {
    return can(this._user()?.role, permission);
  }

  /** Pide la cookie CSRF y averigua si ya hay sesión. Se ejecuta una vez por carga de la app. */
  ensureLoaded(): Promise<SessionUser | null> {
    this.loading ??= (async () => {
      await this.csrf();
      try {
        const { user } = await firstValueFrom(this.http.get<{ user: SessionUser }>('/api/auth/me'));
        this._user.set(user);
        return user;
      } catch {
        this._user.set(null);
        return null;
      }
    })();
    return this.loading;
  }

  async login(input: LoginInput): Promise<SessionUser> {
    await this.csrf();
    const { user } = await firstValueFrom(this.http.post<{ user: SessionUser }>('/api/auth/login', input));
    this._user.set(user);
    this.loading = Promise.resolve(user);
    return user;
  }

  async logout(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', {}));
    } finally {
      this.clear();
    }
  }

  /** Tras cambiar la contraseña temporal, la sesión sigue y ya no se exige el cambio. */
  markPasswordChanged(): void {
    const u = this._user();
    if (u) this._user.set({ ...u, mustChangePassword: false });
  }

  setUser(user: SessionUser): void {
    this._user.set(user);
  }

  clear(): void {
    this._user.set(null);
    this.loading = Promise.resolve(null);
  }

  private async csrf(): Promise<void> {
    await firstValueFrom(this.http.get('/api/auth/csrf')).catch(() => undefined);
  }
}
