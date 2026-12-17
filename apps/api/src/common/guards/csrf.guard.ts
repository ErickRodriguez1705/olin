import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { CSRF_COOKIE, CSRF_HEADER } from '../http/cookies.js';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Doble envío: la cookie `csrf` (legible por JS) debe coincidir con el encabezado
 * X-CSRF-Token en toda petición que modifica datos, incluido el login.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<Request>();
    if (SAFE.has(req.method)) return true;

    const cookie = req.cookies?.[CSRF_COOKIE];
    const header = req.header(CSRF_HEADER);
    if (typeof cookie !== 'string' || typeof header !== 'string' || cookie.length !== header.length) {
      throw new ForbiddenException({ error: 'CSRF_INVALID', message: 'Token CSRF inválido o ausente' });
    }
    if (!timingSafeEqual(Buffer.from(cookie), Buffer.from(header))) {
      throw new ForbiddenException({ error: 'CSRF_INVALID', message: 'Token CSRF inválido o ausente' });
    }
    return true;
  }
}
