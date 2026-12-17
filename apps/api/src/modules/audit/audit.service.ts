import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DbService, type Queryable } from '../../database/db.service.js';

export interface AuditEntry {
  action: string;
  entityType?: string;
  entityId?: string;
  before?: unknown;
  after?: unknown;
  userId?: string | null;
  userRole?: string | null;
}

/**
 * Escribe en audit_log (solo inserción). Acepta un cliente de transacción para que
 * la auditoría se confirme o se revierta junto con la operación que registra.
 */
@Injectable()
export class AuditService {
  constructor(private readonly db: DbService) {}

  async log(req: Request, entry: AuditEntry, client: Queryable = this.db.pool): Promise<void> {
    await client.query(
      `INSERT INTO audit_log (user_id, user_role, action, entity_type, entity_id,
                              before_data, after_data, ip, user_agent, request_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        entry.userId ?? req.user?.id ?? null,
        entry.userRole ?? req.user?.role ?? null,
        entry.action,
        entry.entityType ?? null,
        entry.entityId ?? null,
        entry.before === undefined ? null : JSON.stringify(entry.before),
        entry.after === undefined ? null : JSON.stringify(entry.after),
        req.ip ?? null,
        req.header('user-agent')?.slice(0, 300) ?? null,
        req.requestId,
      ],
    );
  }
}
