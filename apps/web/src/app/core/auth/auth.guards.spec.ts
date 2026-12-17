import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree, type ActivatedRouteSnapshot, type RouterStateSnapshot } from '@angular/router';
import { ADMIN } from '../../../testing/helpers';
import { passwordChangeGuard } from './auth.guards';
import { AuthStore } from './auth.store';

function run(url: string) {
  return TestBed.runInInjectionContext(() => passwordChangeGuard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot));
}

describe('passwordChangeGuard', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
  });

  it('con contraseña temporal solo deja entrar a /cuenta/clave', async () => {
    const auth = TestBed.inject(AuthStore);
    auth.setUser({ ...ADMIN, mustChangePassword: true });
    (auth as unknown as { loading: Promise<unknown> }).loading = Promise.resolve(auth.user());
    const blocked = (await run('/productos')) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(blocked)).toBe('/cuenta/clave');
    expect(await run('/cuenta/clave')).toBe(true);
  });

  it('sin cambio pendiente no interviene', async () => {
    const auth = TestBed.inject(AuthStore);
    auth.setUser(ADMIN);
    (auth as unknown as { loading: Promise<unknown> }).loading = Promise.resolve(auth.user());
    expect(await run('/productos')).toBe(true);
  });
});
