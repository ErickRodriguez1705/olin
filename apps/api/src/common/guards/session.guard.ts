import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ALLOW_PENDING_PASSWORD, IS_PUBLIC } from '../decorators/public.decorator.js';
import { SESSION_COOKIE } from '../http/cookies.js';
import { SessionService } from '../../modules/auth/session.service.js';

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<Request>();
    const token = req.cookies?.[SESSION_COOKIE];
    if (typeof token !== 'string' || token.length < 20) {
      throw new UnauthorizedException({ error: 'SESSION_REQUIRED', message: 'Inicia sesión para continuar' });
    }

    const found = await this.sessions.resolve(token);
    if (!found) {
      throw new UnauthorizedException({ error: 'SESSION_EXPIRED', message: 'Tu sesión expiró, vuelve a iniciar sesión' });
    }
    req.user = found.user;
    req.sessionId = found.sessionId;

    if (found.user.mustChangePassword) {
      const allowed = this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_PASSWORD, [ctx.getHandler(), ctx.getClass()]);
      if (!allowed) {
        throw new ForbiddenException({ error: 'PASSWORD_CHANGE_REQUIRED', message: 'Cambia tu contraseña temporal para continuar' });
      }
    }
    return true;
  }
}
