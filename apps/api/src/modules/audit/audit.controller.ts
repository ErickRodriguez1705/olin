import { Controller, Get, NotFoundException, Param, ParseIntPipe, Query } from '@nestjs/common';
import { AuditQuerySchema, type AuditDetail, type AuditItem, type AuditQuery, type Page } from '@ik/contracts';
import { Can } from '../../common/decorators/can.decorator.js';
import { ZodPipe } from '../../common/pipes/zod.pipe.js';
import { LIMA, SqlWhere } from '../../common/util/sql.js';
import { DbService } from '../../database/db.service.js';

const ITEM = `
  a.id::text AS id, a.occurred_at AS "occurredAt", a.user_id AS "userId", u.full_name AS "userName",
  a.user_role AS "userRole", a.action, a.entity_type AS "entityType", a.entity_id AS "entityId",
  host(a.ip) AS ip, a.request_id AS "requestId",
  (a.before_data IS NOT NULL OR a.after_data IS NOT NULL) AS "hasChanges"`;

/** Visor de la bitácora de auditoría (solo lectura; la tabla no admite cambios). */
@Controller('audit')
export class AuditController {
  constructor(private readonly db: DbService) {}

  @Can('audit.view')
  @Get()
  async list(@Query(new ZodPipe(AuditQuerySchema)) q: AuditQuery): Promise<Page<AuditItem>> {
    const w = new SqlWhere();
    if (q.cursor) w.add('a.id < ?::bigint', q.cursor);
    if (q.from) w.add(`a.occurred_at >= (?::date)::timestamp AT TIME ZONE '${LIMA}'`, q.from);
    if (q.to) w.add(`a.occurred_at < (?::date + 1)::timestamp AT TIME ZONE '${LIMA}'`, q.to);
    if (q.userId) w.add('a.user_id = ?::uuid', q.userId);
    if (q.action) w.add('(a.action = ? OR a.action LIKE ?)', q.action, `${q.action}.%`);
    if (q.entityType) w.add('a.entity_type = ?', q.entityType);
    if (q.entityId) w.add('a.entity_id = ?', q.entityId);
    const limit = w.param(q.limit + 1);
    const rows = await this.db.query<AuditItem>(
      `SELECT ${ITEM} FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ${w} ORDER BY a.id DESC LIMIT ${limit}`,
      w.params,
    );
    const hasMore = rows.length > q.limit;
    const items = rows.slice(0, q.limit);
    return { items, nextCursor: hasMore ? items[items.length - 1]!.id : null };
  }

  @Can('audit.view')
  @Get(':id')
  async detail(@Param('id', ParseIntPipe) id: number): Promise<AuditDetail> {
    const row = await this.db.one<AuditDetail>(
      `SELECT ${ITEM}, a.user_agent AS "userAgent", a.before_data AS before, a.after_data AS after
         FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = $1`,
      [id],
    );
    if (!row) throw new NotFoundException({ error: 'NOT_FOUND', message: 'El registro no existe' });
    return row;
  }
}
