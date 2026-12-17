import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthStore } from '../auth/auth.store';
import { readCookie } from './cookies';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Toda llamada a /api viaja con la cookie de sesión y, si modifica datos,
 * con el encabezado X-CSRF-Token copiado de la cookie `csrf`.
 * Un 401 fuera del login lleva a la pantalla de ingreso.
 */
export const apiInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/')) return next(req);

  const auth = inject(AuthStore);
  const router = inject(Router);

  let headers = req.headers;
  if (!SAFE.has(req.method)) {
    const token = readCookie('csrf');
    if (token) headers = headers.set('X-CSRF-Token', token);
  }

  return next(req.clone({ headers, withCredentials: true })).pipe(
    catchError((err: unknown) => {
      const isAuthCall = req.url.startsWith('/api/auth/');
      if (err instanceof HttpErrorResponse && err.status === 401 && !isAuthCall) {
        auth.clear();
        void router.navigate(['/login'], { queryParams: { volver: router.url } });
      }
      // La sesión exige cambiar la contraseña temporal (por ejemplo, un administrador la restableció).
      if (err instanceof HttpErrorResponse && err.status === 403 && (err.error as { error?: string } | null)?.error === 'PASSWORD_CHANGE_REQUIRED') {
        const u = auth.user();
        if (u && !u.mustChangePassword) auth.setUser({ ...u, mustChangePassword: true });
        void router.navigate(['/cuenta/clave']);
      }
      return throwError(() => err);
    }),
  );
};
