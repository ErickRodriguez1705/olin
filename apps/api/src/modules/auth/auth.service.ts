import { Injectable, UnauthorizedException, UnprocessableEntityException } from '@nestjs/common';
import argon2 from 'argon2';
import type { Request } from 'express';
import type { ChangePassword, LoginInput, Role, SessionUser } from '@ik/contracts';
import { DbService } from '../../database/db.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SessionService } from './session.service.js';

const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
// Hash de relleno para gastar el mismo tiempo cuando el correo no existe (evita enumerar usuarios).
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= argon2.hash('relleno-para-tiempo-constante', { type: argon2.argon2id }));

interface UserRow {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  password_hash: string;
  is_active: boolean;
  failed_attempts: number;
  locked_until: Date | null;
  must_change_password: boolean;
}

const INVALID = () =>
  new UnauthorizedException({ error: 'INVALID_CREDENTIALS', message: 'Correo o contraseña incorrectos' });

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DbService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  async login(input: LoginInput & { email: string }, req: Request): Promise<{ token: string; user: SessionUser }> {
    const user = await this.db.one<UserRow>(
      `SELECT id, email, full_name, role, password_hash, is_active, failed_attempts, locked_until, must_change_password
         FROM users WHERE lower(email) = $1`,
      [input.email],
    );

    if (!user) {
      await argon2.verify(await getDummyHash(), input.password).catch(() => false);
      await this.audit.log(req, { action: 'auth.login.failed', entityType: 'user', after: { email: input.email } });
      throw INVALID();
    }

    if (user.locked_until && user.locked_until > new Date()) {
      await this.audit.log(req, { action: 'auth.login.locked', entityType: 'user', entityId: user.id, userId: user.id, userRole: user.role });
      throw new UnauthorizedException({
        error: 'ACCOUNT_LOCKED',
        message: `Cuenta bloqueada por intentos fallidos. Intenta de nuevo en ${LOCK_MINUTES} minutos.`,
      });
    }

    const ok = user.is_active && (await argon2.verify(user.password_hash, input.password));
    if (!ok) {
      await this.db.query(
        `UPDATE users
            SET failed_attempts = failed_attempts + 1,
                locked_until = CASE WHEN failed_attempts + 1 >= $2 THEN now() + make_interval(mins => $3) END,
                updated_at = now()
          WHERE id = $1`,
        [user.id, MAX_ATTEMPTS, LOCK_MINUTES],
      );
      await this.audit.log(req, { action: 'auth.login.failed', entityType: 'user', entityId: user.id, userId: user.id, userRole: user.role });
      throw INVALID();
    }

    await this.db.query('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = $1', [user.id]);
    const token = await this.sessions.create(user.id, req.ip, req.header('user-agent'));
    const sessionUser: SessionUser = {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
      mustChangePassword: user.must_change_password,
    };
    await this.audit.log(req, { action: 'auth.login', entityType: 'user', entityId: user.id, userId: user.id, userRole: user.role });
    return { token, user: sessionUser };
  }

  async logout(req: Request): Promise<void> {
    if (!req.sessionId) return;
    await this.sessions.revoke(req.sessionId);
    await this.audit.log(req, { action: 'auth.logout', entityType: 'session', entityId: req.sessionId });
  }

  /** Cambia la contraseña propia y cierra las demás sesiones abiertas de la persona. */
  async changePassword(dto: ChangePassword, req: Request): Promise<SessionUser> {
    const user = await this.db.one<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [req.user!.id]);
    const ok = user ? await argon2.verify(user.password_hash, dto.currentPassword).catch(() => false) : false;
    if (!ok) {
      const message = 'La contraseña actual no es correcta';
      throw new UnprocessableEntityException({ error: 'INVALID_CREDENTIALS', message, issues: [{ path: 'currentPassword', message }] });
    }
    const hash = await argon2.hash(dto.newPassword, { type: argon2.argon2id });
    await this.db.tx(async (client) => {
      await client.query(
        `UPDATE users SET password_hash = $2, must_change_password = false, password_changed_at = now(), updated_at = now()
          WHERE id = $1`,
        [req.user!.id, hash],
      );
      const closed = await this.sessions.revokeAllForUser(req.user!.id, req.sessionId, client);
      await this.audit.log(req, { action: 'auth.password.change', entityType: 'user', entityId: req.user!.id, after: { otherSessionsClosed: closed } }, client);
    });
    return { ...req.user!, mustChangePassword: false };
  }
}
