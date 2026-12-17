import { Body, Controller, Get, HttpCode, HttpException, NotFoundException, Param, Patch, Post, Req } from '@nestjs/common';
import {
  CreateUserSchema,
  ResetPasswordSchema,
  UpdateUserSchema,
  type CreateUser,
  type UpdateUser,
  type UserListItem,
} from '@ik/contracts';
import argon2 from 'argon2';
import type { Request } from 'express';
import type pg from 'pg';
import { Can } from '../../common/decorators/can.decorator.js';
import { UuidParam } from '../../common/pipes/uuid-param.pipe.js';
import { ZodPipe } from '../../common/pipes/zod.pipe.js';
import { DbService } from '../../database/db.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SessionService } from '../auth/session.service.js';

const USER_SELECT = `
  SELECT u.id, u.email, u.full_name AS "fullName", u.role, u.is_active AS "isActive",
         CASE WHEN u.locked_until > now() THEN u.locked_until END AS "lockedUntil",
         u.must_change_password AS "mustChangePassword", u.created_at AS "createdAt",
         (SELECT max(s.created_at) FROM sessions s WHERE s.user_id = u.id) AS "lastLoginAt",
         (SELECT count(*)::int FROM sessions s
           WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > now()) AS "activeSessions"
    FROM users u`;

const conflict = (error: string, message: string) => new HttpException({ error, message }, 409);

@Controller('users')
export class UsersController {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
  ) {}

  @Can('user.manage')
  @Get()
  list(): Promise<UserListItem[]> {
    return this.db.query<UserListItem>(`${USER_SELECT} ORDER BY u.is_active DESC, lower(u.full_name)`);
  }

  /** Lista corta para filtros (Kardex, auditoría): nombre y rol, sin datos de sesión. */
  @Can('movement.view')
  @Get('options')
  options(): Promise<{ id: string; fullName: string }[]> {
    return this.db.query('SELECT id, full_name AS "fullName" FROM users ORDER BY lower(full_name)');
  }

  @Can('user.manage')
  @Post()
  async create(@Body(new ZodPipe(CreateUserSchema)) dto: CreateUser, @Req() req: Request): Promise<UserListItem> {
    const hash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const id = await this.db.tx(async (client) => {
      const res = await client
        .query<{ id: string }>(
          `INSERT INTO users (email, full_name, password_hash, role, must_change_password)
           VALUES ($1, $2, $3, $4, true) RETURNING id`,
          [dto.email, dto.fullName, hash, dto.role],
        )
        .catch((e: { code?: string }) => {
          if (e.code === '23505') {
            const message = 'Ya existe un usuario con ese correo';
            throw new HttpException({ error: 'DUPLICATE', message, issues: [{ path: 'email', message }] }, 409);
          }
          throw e;
        });
      const created = res.rows[0]!.id;
      // La auditoría nunca guarda contraseñas ni hashes.
      await this.audit.log(
        req,
        { action: 'user.create', entityType: 'user', entityId: created, after: { email: dto.email, fullName: dto.fullName, role: dto.role } },
        client,
      );
      return created;
    });
    return this.get(id);
  }

  @Can('user.manage')
  @Patch(':id')
  async update(@Param('id', UuidParam) id: string, @Body(new ZodPipe(UpdateUserSchema)) dto: UpdateUser, @Req() req: Request): Promise<UserListItem> {
    await this.db.tx(async (client) => {
      const before = await this.lock(client, id);
      const self = id === req.user!.id;
      if (self && (dto.isActive === false || (dto.role && dto.role !== 'ADMIN'))) {
        throw conflict('SELF_LOCKOUT', 'No puedes desactivarte ni quitarte el rol de Administrador a ti mismo');
      }
      const losesAdmin = before.role === 'ADMIN' && before.isActive && (dto.isActive === false || (dto.role && dto.role !== 'ADMIN'));
      if (losesAdmin) await this.assertAnotherAdmin(client, id);

      const res = await client.query<Record<string, unknown>>(
        `UPDATE users SET full_name = COALESCE($2, full_name), role = COALESCE($3::user_role, role),
                          is_active = COALESCE($4, is_active), updated_at = now()
          WHERE id = $1 RETURNING id, email, full_name AS "fullName", role, is_active AS "isActive"`,
        [id, dto.fullName ?? null, dto.role ?? null, dto.isActive ?? null],
      );
      const after = res.rows[0]!;
      // Un cambio de rol o una desactivación cierra las sesiones: los permisos nuevos rigen de inmediato.
      if (after.role !== before.role || after.isActive !== before.isActive) {
        await this.sessions.revokeAllForUser(id, undefined, client);
      }
      await this.audit.log(req, { action: 'user.update', entityType: 'user', entityId: id, before, after }, client);
    });
    return this.get(id);
  }

  /** Asigna una contraseña temporal, desbloquea la cuenta y cierra sus sesiones. */
  @Can('user.manage')
  @Post(':id/reset-password')
  @HttpCode(200)
  async resetPassword(@Param('id', UuidParam) id: string, @Body(new ZodPipe(ResetPasswordSchema)) dto: { password: string }, @Req() req: Request) {
    const hash = await argon2.hash(dto.password, { type: argon2.argon2id });
    await this.db.tx(async (client) => {
      await this.lock(client, id);
      await client.query(
        `UPDATE users SET password_hash = $2, must_change_password = true, failed_attempts = 0, locked_until = NULL,
                          password_changed_at = now(), updated_at = now()
          WHERE id = $1`,
        [id, hash],
      );
      const closed = await this.sessions.revokeAllForUser(id, id === req.user!.id ? req.sessionId : undefined, client);
      await this.audit.log(req, { action: 'user.password.reset', entityType: 'user', entityId: id, after: { sessionsClosed: closed } }, client);
    });
    return this.get(id);
  }

  @Can('user.manage')
  @Post(':id/revoke-sessions')
  @HttpCode(200)
  async revokeSessions(@Param('id', UuidParam) id: string, @Req() req: Request) {
    await this.db.tx(async (client) => {
      await this.lock(client, id);
      const closed = await this.sessions.revokeAllForUser(id, id === req.user!.id ? req.sessionId : undefined, client);
      await this.audit.log(req, { action: 'user.sessions.revoke', entityType: 'user', entityId: id, after: { sessionsClosed: closed } }, client);
    });
    return this.get(id);
  }

  private async get(id: string): Promise<UserListItem> {
    const row = await this.db.one<UserListItem>(`${USER_SELECT} WHERE u.id = $1`, [id]);
    if (!row) throw new NotFoundException({ error: 'NOT_FOUND', message: 'El usuario no existe' });
    return row;
  }

  private async lock(client: pg.PoolClient, id: string) {
    const res = await client.query<{ id: string; fullName: string; role: string; isActive: boolean }>(
      'SELECT id, full_name AS "fullName", role, is_active AS "isActive" FROM users WHERE id = $1 FOR UPDATE',
      [id],
    );
    if (!res.rows[0]) throw new NotFoundException({ error: 'NOT_FOUND', message: 'El usuario no existe' });
    return res.rows[0];
  }

  /** Siempre debe quedar al menos un Administrador activo. Bloquea las filas para evitar carreras. */
  private async assertAnotherAdmin(client: pg.PoolClient, exceptId: string) {
    const res = await client.query(
      `SELECT id FROM users WHERE role = 'ADMIN' AND is_active AND id <> $1 FOR UPDATE`,
      [exceptId],
    );
    if (!res.rowCount) throw conflict('LAST_ADMIN', 'Debe quedar al menos un Administrador activo');
  }
}
