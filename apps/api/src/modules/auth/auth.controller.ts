import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { randomBytes } from 'node:crypto';
import type { CookieOptions, Request, Response } from 'express';
import { ChangePasswordSchema, LoginSchema, type ChangePassword, type SessionUser } from '@ik/contracts';
import { ENV, type Env } from '../../config/env.js';
import { Can } from '../../common/decorators/can.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { AllowPendingPassword, Public } from '../../common/decorators/public.decorator.js';
import { CSRF_COOKIE, SESSION_COOKIE } from '../../common/http/cookies.js';
import { ZodPipe } from '../../common/pipes/zod.pipe.js';
import { AuthService } from './auth.service.js';
import { SessionService } from './session.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private base(): CookieOptions {
    return { secure: this.env.COOKIE_SECURE, sameSite: 'strict', path: '/' };
  }

  /** Entrega la cookie CSRF que el frontend copia en el encabezado X-CSRF-Token. */
  @Public()
  @Get('csrf')
  csrf(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const existing = req.cookies?.[CSRF_COOKIE];
    if (typeof existing !== 'string' || existing.length < 20) {
      res.cookie(CSRF_COOKIE, randomBytes(24).toString('base64url'), { ...this.base(), httpOnly: false });
    }
    return { ok: true };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(LoginSchema)) body: { email: string; password: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: SessionUser }> {
    const { token, user } = await this.auth.login(body, req);
    res.cookie(SESSION_COOKIE, token, { ...this.base(), httpOnly: true, maxAge: this.sessions.absoluteMs });
    // Nuevo token CSRF tras iniciar sesión.
    res.cookie(CSRF_COOKIE, randomBytes(24).toString('base64url'), { ...this.base(), httpOnly: false });
    return { user };
  }

  @AllowPendingPassword()
  @Can('dashboard.view')
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(req);
    res.clearCookie(SESSION_COOKIE, this.base());
  }

  @AllowPendingPassword()
  @Can('dashboard.view')
  @Get('me')
  me(@CurrentUser() user: SessionUser): { user: SessionUser } {
    return { user };
  }

  /** Cambio de contraseña propia (también la temporal que asigna un administrador). */
  @AllowPendingPassword()
  @Can('dashboard.view')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('password')
  @HttpCode(200)
  async changePassword(@Body(new ZodPipe(ChangePasswordSchema)) dto: ChangePassword, @Req() req: Request): Promise<{ user: SessionUser }> {
    return { user: await this.auth.changePassword(dto, req) };
  }
}
