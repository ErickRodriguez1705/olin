import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { LoginSchema } from '@ik/contracts';
import { AuthStore } from '../../core/auth/auth.store';
import { toApiError } from '../../core/http/api-error';

type FieldErrors = Partial<Record<'email' | 'password', string>>;

@Component({
  selector: 'ik-login-page',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './login.page.html',
  styleUrl: './login.page.css',
})
export class LoginPage {
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true }),
    password: new FormControl('', { nonNullable: true }),
  });
  protected readonly submitting = signal(false);
  protected readonly errors = signal<FieldErrors>({});
  protected readonly formError = signal<string | null>(null);

  async submit() {
    this.formError.set(null);
    // Mismo esquema Zod que valida el backend.
    const parsed = LoginSchema.safeParse(this.form.getRawValue());
    if (!parsed.success) {
      const errs: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof FieldErrors;
        errs[key] ??= issue.message;
      }
      this.errors.set(errs);
      return;
    }
    this.errors.set({});
    this.submitting.set(true);
    try {
      await this.auth.login(parsed.data);
      const back = this.route.snapshot.queryParamMap.get('volver');
      await this.router.navigateByUrl(back?.startsWith('/') && !back.startsWith('//') ? back : '/dashboard');
    } catch (err) {
      const e = toApiError(err);
      this.formError.set(e.statusCode === 429 ? 'Demasiados intentos. Espera un minuto e inténtalo otra vez.' : e.message);
    } finally {
      this.submitting.set(false);
    }
  }
}
