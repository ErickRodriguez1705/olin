import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { apiInterceptor } from '../http/api.interceptor';
import { AuthStore } from './auth.store';

describe('AuthStore e interceptor', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([apiInterceptor])), provideHttpClientTesting()],
    });
    document.cookie = 'csrf=token-de-prueba-1234567890; path=/';
  });

  it('envía el token CSRF en el login y guarda el usuario', async () => {
    const auth = TestBed.inject(AuthStore);
    const http = TestBed.inject(HttpTestingController);
    const done = auth.login({ email: 'admin@inventario.local', password: 'Admin#2026' });

    await Promise.resolve();
    http.expectOne('/api/auth/csrf').flush({ ok: true });
    await new Promise((r) => setTimeout(r, 0));
    const req = http.expectOne('/api/auth/login');
    expect(req.request.headers.get('X-CSRF-Token')).toBe('token-de-prueba-1234567890');
    expect(req.request.withCredentials).toBe(true);
    req.flush({ user: { id: '1', email: 'admin@inventario.local', fullName: 'Ana Torres', role: 'ADMIN' } });
    await done;

    expect(auth.isLoggedIn()).toBe(true);
    expect(auth.can('user.manage')).toBe(true);
    expect(auth.roleLabel()).toBe('Administrador');
  });

  it('el Auditor no puede registrar movimientos', () => {
    const auth = TestBed.inject(AuthStore);
    (auth as unknown as { _user: { set(u: unknown): void } })._user.set({ id: '3', email: 'a@b.c', fullName: 'Carla', role: 'AUDITOR' });
    expect(auth.can('dashboard.view')).toBe(true);
    expect(auth.can('movement.create')).toBe(false);
  });
});
