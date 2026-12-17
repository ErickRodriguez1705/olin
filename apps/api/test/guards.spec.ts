import 'reflect-metadata';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { can, PERMISSIONS, type Permission, type Role } from '@ik/contracts';
import { CsrfGuard } from '../src/common/guards/csrf.guard.js';
import { RolesGuard } from '../src/common/guards/roles.guard.js';
import { PERMISSION } from '../src/common/decorators/can.decorator.js';
import { IS_PUBLIC } from '../src/common/decorators/public.decorator.js';

function ctx(req: Record<string, unknown>, meta: Record<string | symbol, unknown> = {}): ExecutionContext {
  const handler = () => undefined;
  for (const key of Reflect.ownKeys(meta)) Reflect.defineMetadata(key, meta[key as string], handler);
  const request = {
    method: 'GET',
    cookies: {},
    headers: {},
    header(name: string) {
      return (this.headers as Record<string, string>)[name.toLowerCase()];
    },
    ...req,
  };
  return {
    getHandler: () => handler,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('CsrfGuard', () => {
  const guard = new CsrfGuard();
  it('deja pasar GET sin token', () => {
    expect(guard.canActivate(ctx({ method: 'GET' }))).toBe(true);
  });
  it('rechaza POST sin encabezado', () => {
    expect(() => guard.canActivate(ctx({ method: 'POST', cookies: { csrf: 'a'.repeat(32) } }))).toThrow(ForbiddenException);
  });
  it('rechaza POST con token distinto', () => {
    const c = ctx({ method: 'POST', cookies: { csrf: 'a'.repeat(32) }, headers: { 'x-csrf-token': 'b'.repeat(32) } });
    expect(() => guard.canActivate(c)).toThrow(ForbiddenException);
  });
  it('acepta POST con cookie y encabezado iguales', () => {
    const c = ctx({ method: 'POST', cookies: { csrf: 'a'.repeat(32) }, headers: { 'x-csrf-token': 'a'.repeat(32) } });
    expect(guard.canActivate(c)).toBe(true);
  });
});

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());
  const user = (role: Role) => ({ user: { id: 'x', email: 'x@y.z', fullName: 'X', role } });

  it('niega un endpoint privado que no declara permiso', () => {
    expect(() => guard.canActivate(ctx(user('ADMIN')))).toThrow(ForbiddenException);
  });
  it('deja pasar un endpoint público', () => {
    expect(guard.canActivate(ctx({}, { [IS_PUBLIC]: true }))).toBe(true);
  });
  it('el Auditor ve el Dashboard pero no registra movimientos', () => {
    expect(guard.canActivate(ctx(user('AUDITOR'), { [PERMISSION]: 'dashboard.view' }))).toBe(true);
    expect(() => guard.canActivate(ctx(user('AUDITOR'), { [PERMISSION]: 'movement.create' }))).toThrow(ForbiddenException);
  });
  it('el Operador registra movimientos pero no gestiona usuarios', () => {
    expect(guard.canActivate(ctx(user('OPERATOR'), { [PERMISSION]: 'movement.create' }))).toBe(true);
    expect(() => guard.canActivate(ctx(user('OPERATOR'), { [PERMISSION]: 'user.manage' }))).toThrow(ForbiddenException);
  });
});

describe('Matriz de permisos', () => {
  it('el Admin tiene todos los permisos', () => {
    for (const p of Object.keys(PERMISSIONS) as Permission[]) expect(can('ADMIN', p)).toBe(true);
  });
  it('sin rol no hay permisos', () => {
    expect(can(undefined, 'dashboard.view')).toBe(false);
  });
});
