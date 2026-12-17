import { inject } from '@angular/core';
import { CanActivateChildFn, CanActivateFn, CanMatchFn, Router } from '@angular/router';
import type { Permission } from '@ik/contracts';
import { AuthStore } from './auth.store';

export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthStore);
  const router = inject(Router);
  const user = await auth.ensureLoaded();
  return user ? true : router.createUrlTree(['/login'], { queryParams: { volver: state.url } });
};

/** Con contraseña temporal solo se puede entrar a la pantalla de cambio de clave. */
export const passwordChangeGuard: CanActivateChildFn = async (_route, state) => {
  const auth = inject(AuthStore);
  const router = inject(Router);
  const user = await auth.ensureLoaded();
  if (user?.mustChangePassword && !state.url.startsWith('/cuenta/clave')) {
    return router.createUrlTree(['/cuenta/clave']);
  }
  return true;
};

// inject() solo funciona antes del primer await: después ya no hay contexto de inyección.
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthStore);
  const router = inject(Router);
  const user = await auth.ensureLoaded();
  return user ? router.createUrlTree(['/']) : true;
};

/** Solo carga la ruta si el rol tiene el permiso. El backend vuelve a verificarlo. */
export const requirePermission =
  (permission: Permission): CanMatchFn =>
  async () => {
    const auth = inject(AuthStore);
    const router = inject(Router);
    const user = await auth.ensureLoaded();
    if (!user) return router.createUrlTree(['/login']);
    return auth.can(permission) ? true : router.createUrlTree(['/']);
  };
