import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CreateUserSchema, ResetPasswordSchema, ROLE_LABELS, ROLES, UpdateUserSchema, type Role, type UserListItem } from '@ik/contracts';
import { AuthStore } from '../../core/auth/auth.store';
import { Api } from '../../core/http/api';
import { toApiError } from '../../core/http/api-error';
import { ToastService } from '../../core/ui/toast';
import { RelativeDatePipe } from '../../shared/pipes/format';
import { Dialog } from '../../shared/ui/dialog';
import { Skeleton } from '../../shared/ui/skeleton/skeleton';
import { apiFieldErrors, validate, type FieldErrors } from '../../shared/util/forms';

const ROLE_HINT: Record<Role, string> = {
  ADMIN: 'Todo, incluidos productos, catálogos y usuarios.',
  OPERATOR: 'Registra movimientos y reconoce alertas.',
  AUDITOR: 'Solo lectura, con acceso a la auditoría y a los reportes.',
};

/** Genera una contraseña temporal que cumple la política (letras y números, 14 caracteres). */
function tempPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  let s = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  if (!/\d/.test(s)) s = s.slice(0, -1) + '7';
  if (!/[A-Za-z]/.test(s)) s = 'K' + s.slice(1);
  return s;
}

@Component({
  selector: 'ik-users-page',
  imports: [FormsModule, Dialog, Skeleton, RelativeDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page" style="max-width: 1080px">
      <div class="page-head">
        <div>
          <h2>Usuarios</h2>
          <p>Cada persona entra con su propia cuenta. Las contraseñas temporales se cambian en el primer ingreso.</p>
        </div>
        <div class="page-actions"><button class="btn btn-primary" type="button" (click)="openCreate()">Nuevo usuario</button></div>
      </div>

      <div class="card">
        <div class="dt-wrap">
          <table class="dt">
            <caption class="sr-only">Usuarios del sistema</caption>
            <thead>
              <tr>
                <th scope="col">Nombre</th>
                <th scope="col">Correo</th>
                <th scope="col">Rol</th>
                <th scope="col">Estado</th>
                <th scope="col">Último ingreso</th>
                <th scope="col" class="r">Sesiones</th>
                <th scope="col"><span class="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              @if (list.isLoading() && !list.hasValue()) {
                @for (r of [1, 2, 3, 4]; track r) {
                  <tr class="sk-row">
                    <td><ik-skeleton width="140px" /></td>
                    <td><ik-skeleton width="180px" /></td>
                    <td><ik-skeleton width="90px" /></td>
                    <td><ik-skeleton width="70px" height="20px" radius="999px" /></td>
                    <td><ik-skeleton width="90px" /></td>
                    <td class="r"><ik-skeleton width="20px" /></td>
                    <td></td>
                  </tr>
                }
              }
              @for (u of list.value() ?? []; track u.id) {
                <tr>
                  <td>{{ u.fullName }}@if (u.id === auth.user()?.id) {<span class="muted"> (tú)</span>}</td>
                  <td class="muted">{{ u.email }}</td>
                  <td>{{ roles[u.role] }}</td>
                  <td>
                    @if (!u.isActive) {
                      <span class="badge badge-neutral">Desactivado</span>
                    } @else if (isLocked(u)) {
                      <span class="badge badge-danger">Bloqueado</span>
                    } @else if (u.mustChangePassword) {
                      <span class="badge badge-warn">Clave temporal</span>
                    } @else {
                      <span class="badge badge-ok">Activo</span>
                    }
                  </td>
                  <td class="muted">{{ u.lastLoginAt ? (u.lastLoginAt | relativeDate) : 'Nunca' }}</td>
                  <td class="r num">{{ u.activeSessions }}</td>
                  <td class="r"><button class="link-btn" type="button" (click)="openEdit(u)">Gestionar</button></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>

      <div class="form-note">
        <strong>Permisos por rol.</strong>
        @for (r of roleList; track r) {
          <span> {{ roles[r] }}: {{ roleHint[r] }}</span>
        }
      </div>

      <!-- Alta -->
      <ik-dialog heading="Nuevo usuario" [(open)]="createOpen">
        <form (ngSubmit)="create()" novalidate>
          <div class="dlg-body">
            @if (formError()) {
              <div class="form-error" role="alert">{{ formError() }}</div>
            }
            <div class="field">
              <label for="u-name">Nombre completo</label>
              <input id="u-name" class="input" name="fullName" [(ngModel)]="fullName" [attr.aria-invalid]="!!errors()['fullName'] || null" />
              @if (errors()['fullName']) { <span class="field-error">{{ errors()['fullName'] }}</span> }
            </div>
            <div class="field">
              <label for="u-email">Correo</label>
              <input id="u-email" class="input" name="email" type="email" autocomplete="off" [(ngModel)]="email" [attr.aria-invalid]="!!errors()['email'] || null" />
              @if (errors()['email']) { <span class="field-error">{{ errors()['email'] }}</span> }
            </div>
            <div class="field">
              <label for="u-role">Rol</label>
              <select id="u-role" class="select" name="role" [(ngModel)]="role">
                @for (r of roleList; track r) {
                  <option [value]="r">{{ roles[r] }}</option>
                }
              </select>
              <span class="field-hint">{{ roleHint[role] }}</span>
            </div>
            <div class="field">
              <label for="u-pass">Contraseña temporal</label>
              <div class="chip-row" style="height: auto">
                <input id="u-pass" class="input mono" name="password" autocomplete="new-password" [(ngModel)]="password" [attr.aria-invalid]="!!errors()['password'] || null" style="flex: 1" />
                <button class="btn btn-sm" type="button" (click)="password = newTemp()">Generar</button>
              </div>
              @if (errors()['password']) { <span class="field-error">{{ errors()['password'] }}</span> }
              @else { <span class="field-hint">Entrégala en persona. Se pedirá cambiarla al ingresar.</span> }
            </div>
          </div>
          <div class="dlg-foot">
            <button class="btn" type="button" (click)="createOpen.set(false)">Cancelar</button>
            <button class="btn btn-primary" type="submit" [disabled]="saving()">{{ saving() ? 'Creando…' : 'Crear usuario' }}</button>
          </div>
        </form>
      </ik-dialog>

      <!-- Gestión -->
      <ik-dialog [heading]="editing()?.fullName ?? 'Usuario'" [(open)]="editOpen">
        @if (editing(); as u) {
          <form (ngSubmit)="saveEdit(u)" novalidate>
            <div class="dlg-body">
              @if (formError()) {
                <div class="form-error" role="alert">{{ formError() }}</div>
              }
              <div class="field">
                <label for="e-name">Nombre completo</label>
                <input id="e-name" class="input" name="fullName" [(ngModel)]="fullName" [attr.aria-invalid]="!!errors()['fullName'] || null" />
                @if (errors()['fullName']) { <span class="field-error">{{ errors()['fullName'] }}</span> }
              </div>
              <div class="field">
                <label for="e-role">Rol</label>
                <select id="e-role" class="select" name="role" [(ngModel)]="role" [disabled]="u.id === auth.user()?.id">
                  @for (r of roleList; track r) {
                    <option [value]="r">{{ roles[r] }}</option>
                  }
                </select>
                <span class="field-hint">{{ u.id === auth.user()?.id ? 'No puedes cambiar tu propio rol.' : 'Cambiar el rol cierra sus sesiones abiertas.' }}</span>
              </div>
              @if (u.id !== auth.user()?.id) {
                <label class="check"><input type="checkbox" name="active" [(ngModel)]="isActive" /> Cuenta activa</label>
              }

              <div class="link-card">
                <span><strong>Restablecer contraseña</strong><br /><span class="muted">Genera una clave temporal, desbloquea la cuenta y cierra sus sesiones.</span></span>
                <button class="btn btn-sm" type="button" [disabled]="saving()" (click)="resetPassword(u)">Restablecer</button>
              </div>
              @if (issuedPassword()) {
                <div class="form-note" role="status">
                  Nueva contraseña temporal: <strong class="mono">{{ issuedPassword() }}</strong><br />
                  Cópiala ahora; no se volverá a mostrar.
                </div>
              }
              <div class="link-card">
                <span><strong>Cerrar sesiones</strong><br /><span class="muted">{{ u.activeSessions }} {{ u.activeSessions === 1 ? 'sesión abierta' : 'sesiones abiertas' }}.</span></span>
                <button class="btn btn-sm" type="button" [disabled]="saving() || !u.activeSessions || u.id === auth.user()?.id" (click)="revoke(u)">Cerrar sesiones</button>
              </div>
            </div>
            <div class="dlg-foot">
              <button class="btn" type="button" (click)="editOpen.set(false)">Cerrar</button>
              <button class="btn btn-primary" type="submit" [disabled]="saving()">Guardar cambios</button>
            </div>
          </form>
        }
      </ik-dialog>
    </section>
  `,
})
export class UsersPage {
  protected readonly auth = inject(AuthStore);
  private readonly api = inject(Api);
  private readonly toasts = inject(ToastService);

  protected readonly roles = ROLE_LABELS;
  protected readonly roleList = ROLES;
  protected readonly roleHint = ROLE_HINT;
  protected readonly list = httpResource<UserListItem[]>(() => '/api/users');

  protected fullName = '';
  protected email = '';
  protected role: Role = 'OPERATOR';
  protected password = '';
  protected isActive = true;
  protected readonly createOpen = signal(false);
  protected readonly editOpen = signal(false);
  protected readonly editing = signal<UserListItem | null>(null);
  protected readonly issuedPassword = signal<string | null>(null);
  protected readonly errors = signal<FieldErrors>({});
  protected readonly formError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly newTemp = tempPassword;

  protected isLocked(u: UserListItem) {
    return !!u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now();
  }

  private reset() {
    this.errors.set({});
    this.formError.set(null);
    this.issuedPassword.set(null);
  }

  openCreate() {
    this.reset();
    this.fullName = '';
    this.email = '';
    this.role = 'OPERATOR';
    this.password = tempPassword();
    this.createOpen.set(true);
  }

  openEdit(u: UserListItem) {
    this.reset();
    this.editing.set(u);
    this.fullName = u.fullName;
    this.role = u.role;
    this.isActive = u.isActive;
    this.editOpen.set(true);
  }

  async create() {
    const v = validate(CreateUserSchema, { fullName: this.fullName, email: this.email, role: this.role, password: this.password });
    if (v.errors) return this.errors.set(v.errors);
    await this.run(async () => {
      await this.api.post('/api/users', v.data);
      this.createOpen.set(false);
      this.toasts.ok('Usuario creado', `${v.data.fullName} ingresará con la contraseña temporal.`);
    });
  }

  async saveEdit(u: UserListItem) {
    const patch: Record<string, unknown> = {};
    if (this.fullName.trim() !== u.fullName) patch['fullName'] = this.fullName.trim();
    if (this.role !== u.role) patch['role'] = this.role;
    if (this.isActive !== u.isActive) patch['isActive'] = this.isActive;
    if (!Object.keys(patch).length) return this.editOpen.set(false);
    const v = validate(UpdateUserSchema, patch);
    if (v.errors) return this.errors.set(v.errors);
    await this.run(async () => {
      await this.api.patch(`/api/users/${u.id}`, v.data);
      this.editOpen.set(false);
      this.toasts.ok('Cambios guardados', u.fullName);
    });
  }

  async resetPassword(u: UserListItem) {
    const password = tempPassword();
    const v = validate(ResetPasswordSchema, { password });
    if (v.errors) return;
    await this.run(async () => {
      const r = await this.api.post<UserListItem>(`/api/users/${u.id}/reset-password`, v.data);
      this.issuedPassword.set(password);
      this.editing.set(r);
    });
  }

  async revoke(u: UserListItem) {
    await this.run(async () => {
      const r = await this.api.post<UserListItem>(`/api/users/${u.id}/revoke-sessions`, {});
      this.toasts.ok('Sesiones cerradas', u.fullName);
      this.editing.set(r);
    });
  }

  private async run(fn: () => Promise<void>) {
    this.saving.set(true);
    this.formError.set(null);
    try {
      await fn();
      this.list.reload();
    } catch (err) {
      const e = toApiError(err);
      this.errors.set(apiFieldErrors(e));
      this.formError.set(e.message);
    } finally {
      this.saving.set(false);
    }
  }
}
