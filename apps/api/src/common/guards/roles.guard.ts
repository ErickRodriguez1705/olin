import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { can, type Permission } from '@ik/contracts';
import type { Request } from 'express';
import { PERMISSION } from '../decorators/can.decorator.js';
import { IS_PUBLIC } from '../decorators/public.decorator.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const permission = this.reflector.getAllAndOverride<Permission | undefined>(PERMISSION, targets);
    // Todo endpoint privado debe declarar su permiso: si falta, se niega.
    if (!permission) {
      throw new ForbiddenException({ error: 'PERMISSION_UNDECLARED', message: 'Acción no permitida' });
    }
    const user = ctx.switchToHttp().getRequest<Request>().user;
    if (!can(user?.role, permission)) {
      throw new ForbiddenException({ error: 'FORBIDDEN', message: 'Tu rol no tiene permiso para esta acción' });
    }
    return true;
  }
}
