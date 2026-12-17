import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ChangePasswordSchema } from '@ik/contracts';
import { AuthStore } from '../../core/auth/auth.store';
import { Api } from '../../core/http/api';
import { toApiError } from '../../core/http/api-error';
import { ToastService } from '../../core/ui/toast';
import { apiFieldErrors, validate, type FieldErrors } from '../../shared/util/forms';

/** Cambio de contraseña. Obligatorio tras una clave temporal; cierra las demás sesiones abiertas. */
@Component({
  selector: 'ik-change-password-page',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page" style="max-width: 520px">
      <div class="page-head">
        <div>
          <h2>{{ forced() ? 'Crea tu contraseña' : 'Cambiar contraseña' }}</h2>
          <p>{{ forced() ? 'Ingresaste con una contraseña temporal. Elige una propia para continuar.' : 'Al cambiarla se cierran tus sesiones en otros equipos.' }}</p>
        </div>
      </div>
      <form class="card form-card" (ngSubmit)="submit()" novalidate>
        @if (formError()) {
          <div class="form-error" role="alert">{{ formError() }}</div>
        }
        <div class="field">
          <label for="cp-current">{{ forced() ? 'Contraseña temporal' : 'Contraseña actual' }}</label>
          <input id="cp-current" class="input" type="password" name="current" autocomplete="current-password" [(ngModel)]="current" [attr.aria-invalid]="!!errors()['currentPassword'] || null" />
          @if (errors()['currentPassword']) { <span class="field-error">{{ errors()['currentPassword'] }}</span> }
        </div>
        <div class="field">
          <label for="cp-new">Nueva contraseña</label>
          <input id="cp-new" class="input" type="password" name="new" autocomplete="new-password" [(ngModel)]="next" [attr.aria-invalid]="!!errors()['newPassword'] || null" aria-describedby="cp-hint" />
          @if (errors()['newPassword']) {
            <span class="field-error">{{ errors()['newPassword'] }}</span>
          } @else {
            <span class="field-hint" id="cp-hint">Mínimo 10 caracteres, con al menos una letra y un número. Una frase corta es fácil de recordar.</span>
          }
        </div>
        <div class="field">
          <label for="cp-repeat">Repite la nueva contraseña</label>
          <input id="cp-repeat" class="input" type="password" name="repeat" autocomplete="new-password" [(ngModel)]="repeat" [attr.aria-invalid]="!!errors()['repeat'] || null" />
          @if (errors()['repeat']) { <span class="field-error">{{ errors()['repeat'] }}</span> }
        </div>
        <div class="form-actions">
          @if (forced()) {
            <button class="btn" type="button" (click)="logout()">Salir</button>
          } @else {
            <button class="btn" type="button" (click)="back()">Cancelar</button>
          }
          <button class="btn btn-primary" type="submit" [disabled]="saving()">{{ saving() ? 'Guardando…' : 'Guardar contraseña' }}</button>
        </div>
      </form>
    </section>
  `,
})
export class ChangePasswordPage {
  private readonly auth = inject(AuthStore);
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastService);

  protected readonly forced = computed(() => !!this.auth.user()?.mustChangePassword);
  protected current = '';
  protected next = '';
  protected repeat = '';
  protected readonly errors = signal<FieldErrors>({});
  protected readonly formError = signal<string | null>(null);
  protected readonly saving = signal(false);

  async submit() {
    this.formError.set(null);
    const v = validate(ChangePasswordSchema, { currentPassword: this.current, newPassword: this.next });
    const errs = { ...(v.errors ?? {}) };
    if (this.next && this.repeat !== this.next) errs['repeat'] = 'No coincide con la nueva contraseña';
    if (Object.keys(errs).length || !v.data) return this.errors.set(errs);
    this.errors.set({});
    this.saving.set(true);
    try {
      await this.api.post('/api/auth/password', v.data);
      this.auth.markPasswordChanged();
      this.toasts.ok('Contraseña actualizada', 'Tus otras sesiones se cerraron.');
      await this.router.navigateByUrl('/dashboard');
    } catch (err) {
      const e = toApiError(err);
      this.errors.set(apiFieldErrors(e));
      this.formError.set(e.statusCode === 429 ? 'Demasiados intentos. Espera un minuto.' : e.message);
    } finally {
      this.saving.set(false);
    }
  }

  protected back() {
    history.length > 1 ? history.back() : void this.router.navigateByUrl('/dashboard');
  }

  async logout() {
    await this.auth.logout().catch(() => undefined);
    await this.router.navigate(['/login']);
  }
}
