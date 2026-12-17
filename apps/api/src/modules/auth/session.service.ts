import { Inject, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { Role, SessionUser } from '@ik/contracts';
import { ENV, type Env } from '../../config/env.js';
import { DbService, type Queryable } from '../../database/db.service.js';

const hash = (token: string) => createHash('sha256').update(token).digest();

interface SessionRow {
  session_id: string;
  last_seen_at: Date;
  id: string;
  email: string;
  full_name: string;
  must_change_password: boolean;
  role: Role;
}

@Injectable()
export class SessionService {
  constructor(
    private readonly db: DbService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  get absoluteMs() {
    return this.env.SESSION_ABSOLUTE_HOURS * 3_600_000;
  }

  /** Crea la sesión y devuelve el token en claro (solo viaja en la cookie; en la base se guarda su hash). */
  async create(userId: string, ip: string | undefined, userAgent: string | undefined): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.db.query(
      `INSERT INTO sessions (user_id, token_hash, ip, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(hours => $5))`,
      [userId, hash(token), ip ?? null, userAgent?.slice(0, 300) ?? null, this.env.SESSION_ABSOLUTE_HOURS],
    );
    return token;
  }

  /** Devuelve el usuario si la sesión existe, no expiró, no está revocada y no superó el tiempo de inactividad. */
  async resolve(token: string): Promise<{ sessionId: string; user: SessionUser } | null> {
    const row = await this.db.one<SessionRow>(
      `SELECT s.id AS session_id, s.last_seen_at, u.id, u.email, u.full_name, u.role, u.must_change_password
         FROM sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1
          AND s.revoked_at IS NULL
          AND s.expires_at > now()
          AND s.last_seen_at > now() - make_interval(mins => $2)
          AND u.is_active`,
      [hash(token), this.env.SESSION_IDLE_MINUTES],
    );
    if (!row) return null;

    // Renueva la marca de actividad como máximo una vez por minuto.
    if (Date.now() - row.last_seen_at.getTime() > 60_000) {
      await this.db.query('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [row.session_id]);
    }
    return {
      sessionId: row.session_id,
      user: { id: row.id, email: row.email, fullName: row.full_name, role: row.role, mustChangePassword: row.must_change_password },
    };
  }

  async revoke(sessionId: string): Promise<void> {
    await this.db.query('UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [sessionId]);
  }

  /** Cierra todas las sesiones de un usuario, salvo opcionalmente la actual. Devuelve cuántas cerró. */
  async revokeAllForUser(userId: string, exceptSessionId?: string, client: Queryable = this.db.pool): Promise<number> {
    const res = await client.query(
      'UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR id <> $2::uuid)',
      [userId, exceptSessionId ?? null],
    );
    return res.rowCount ?? 0;
  }
}
