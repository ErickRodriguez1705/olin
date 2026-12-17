import { ForbiddenException, HttpException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import {
  can,
  decimalsOf,
  type CreateMovement,
  type CreateMovementBatch,
  type MovementDetail,
  type MovementListQuery,
  type MovementRow,
  type Page,
} from '@ik/contracts';
import type { Request } from 'express';
import { mapPgError } from '../../common/filters/all-exceptions.filter.js';
import { LIMA, likePattern, SqlWhere } from '../../common/util/sql.js';
import { derivedUuid } from '../../common/util/uuid.js';
import { DbService, type Queryable } from '../../database/db.service.js';
import { MOVEMENT_ROW_SELECT, stripSeq } from './movement.sql.js';

type Row = MovementRow & { seq: string };

interface PgError {
  code?: string;
  constraint?: string;
  hint?: string;
  message?: string;
}

@Injectable()
export class MovementsService {
  private defaultWarehouse: string | null = null;

  constructor(private readonly db: DbService) {}

  // ---------- Lectura ----------

  async list(q: MovementListQuery): Promise<Page<MovementRow>> {
    const w = new SqlWhere();
    if (q.cursor) w.add('m.seq < ?::bigint', q.cursor);
    if (q.type) w.add('m.type = ?::movement_type', q.type);
    if (q.productId) w.add('m.product_id = ?::uuid', q.productId);
    if (q.userId) w.add('m.created_by = ?::uuid', q.userId);
    if (q.from) w.add(`m.occurred_at >= (?::date)::timestamp AT TIME ZONE '${LIMA}'`, q.from);
    if (q.to) w.add(`m.occurred_at < (?::date + 1)::timestamp AT TIME ZONE '${LIMA}'`, q.to);
    if (q.q) {
      const like = likePattern(q.q);
      w.add('(p.sku ILIKE ? OR p.name ILIKE ? OR m.reference_doc ILIKE ? OR m.movement_no ILIKE ?)', like, like, like, like);
    }
    const limit = w.param(q.limit + 1);
    const rows = await this.db.query<Row>(`${MOVEMENT_ROW_SELECT} ${w} ORDER BY m.seq DESC LIMIT ${limit}`, w.params);
    return page(rows, q.limit);
  }

  /** Movimientos recientes del Dashboard, por fecha del hecho. */
  async recent(limit: number): Promise<MovementRow[]> {
    const rows = await this.db.query<Row>(`${MOVEMENT_ROW_SELECT} ORDER BY m.occurred_at DESC, m.seq DESC LIMIT $1`, [limit]);
    return rows.map(stripSeq);
  }

  async detail(id: string): Promise<MovementDetail> {
    const row = await this.db.one<Row & Omit<MovementDetail, keyof MovementRow | 'original' | 'corrections' | 'canReverse'>>(
      `SELECT x.*, m.unit_cost::text AS "unitCost", m.total_cost::text AS "totalCost",
              m.avg_cost_after::text AS "avgCostAfter", m.reason, w.code AS "warehouseCode",
              u.decimals AS "uomDecimals", m.created_at AS "createdAt"
         FROM (${MOVEMENT_ROW_SELECT} WHERE m.id = $1) x
         JOIN stock_movements m   ON m.id = x.id
         JOIN warehouses w        ON w.id = m.warehouse_id
         JOIN products p          ON p.id = m.product_id
         JOIN units_of_measure u  ON u.id = p.uom_id`,
      [id],
    );
    if (!row) throw new NotFoundException({ error: 'NOT_FOUND', message: 'El movimiento no existe' });

    const [original, corrections] = await Promise.all([
      row.correctsMovementId
        ? this.db.one<Row>(`${MOVEMENT_ROW_SELECT} WHERE m.id = $1`, [row.correctsMovementId])
        : Promise.resolve(null),
      this.db.query<Row>(`${MOVEMENT_ROW_SELECT} WHERE m.corrects_movement_id = $1 ORDER BY m.seq`, [id]),
    ]);
    const reversed = corrections.some((c) => c.adjustmentReason === 'REVERSAL');
    return {
      ...stripSeq(row),
      original: original ? stripSeq(original) : null,
      corrections: corrections.map(stripSeq),
      canReverse: !reversed && row.adjustmentReason !== 'REVERSAL',
    } as MovementDetail;
  }

  // ---------- Escritura ----------

  async create(dto: CreateMovement, req: Request, idempotencyKey: string | null): Promise<MovementDetail> {
    this.assertCanRegister(req, dto.type);
    const warehouseId = dto.warehouseId ?? (await this.getDefaultWarehouse());
    await this.assertDecimals(this.db.pool, [{ productId: dto.productId, quantity: dto.quantity }]);

    const id = await this.register(this.db.pool, req, { ...dto, warehouseId }, idempotencyKey);
    return this.detail(id);
  }

  async createBatch(dto: CreateMovementBatch, req: Request, idempotencyKey: string | null): Promise<{ items: MovementRow[] }> {
    this.assertCanRegister(req, dto.type);
    const warehouseId = dto.warehouseId ?? (await this.getDefaultWarehouse());

    // Orden fijo por producto: dos documentos que comparten productos bloquean en el mismo orden y no se traban.
    const lines = dto.lines.map((l, index) => ({ ...l, index })).sort((a, b) => a.productId.localeCompare(b.productId));

    const ids = await this.db.tx(async (client) => {
      await this.assertDecimals(client, lines);
      const out: { index: number; id: string }[] = [];
      for (const line of lines) {
        try {
          const id = await this.register(
            client,
            req,
            {
              type: dto.type,
              productId: line.productId,
              warehouseId,
              quantity: line.quantity,
              unitCost: line.unitCost,
              reason: dto.reason,
              referenceDoc: dto.referenceDoc,
              occurredAt: dto.occurredAt,
            },
            idempotencyKey ? derivedUuid(idempotencyKey, line.index) : null,
          );
          out.push({ index: line.index, id });
        } catch (e) {
          throw lineError(e, line.index);
        }
      }
      return out.sort((a, b) => a.index - b.index).map((o) => o.id);
    });

    const rows = await this.db.query<Row>(`${MOVEMENT_ROW_SELECT} WHERE m.id = ANY($1::uuid[])`, [ids]);
    const byId = new Map(rows.map((r) => [r.id, stripSeq(r) as MovementRow]));
    return { items: ids.map((id) => byId.get(id)!).filter(Boolean) };
  }

  // ---------- Internos ----------

  private assertCanRegister(req: Request, type: CreateMovement['type']) {
    const role = req.user?.role;
    if (type === 'ADJUSTMENT' && !can(role, 'movement.adjust')) {
      throw new ForbiddenException({ error: 'FORBIDDEN', message: 'Tu rol no puede registrar ajustes' });
    }
  }

  private async getDefaultWarehouse(): Promise<string> {
    if (this.defaultWarehouse) return this.defaultWarehouse;
    const w = await this.db.one<{ id: string }>(`SELECT id FROM warehouses WHERE is_default AND is_active`);
    if (!w) throw new UnprocessableEntityException({ error: 'NO_WAREHOUSE', message: 'No hay un almacén por defecto configurado' });
    this.defaultWarehouse = w.id;
    return w.id;
  }

  /** La cantidad no puede tener más decimales que su unidad (UND = 0, KG = 3…). */
  private async assertDecimals(client: Queryable, lines: { productId: string; quantity: string; index?: number }[]) {
    const { rows } = await client.query<{ id: string; sku: string; code: string; decimals: number }>(
      `SELECT p.id, p.sku, u.code, u.decimals FROM products p JOIN units_of_measure u ON u.id = p.uom_id
        WHERE p.id = ANY($1::uuid[])`,
      [lines.map((l) => l.productId)],
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const l of lines) {
      const p = byId.get(l.productId);
      const path = l.index === undefined ? ['quantity'] : ['lines', l.index, 'quantity'];
      if (!p) {
        throw new NotFoundException({ error: 'NOT_FOUND', message: 'Producto inexistente o inactivo' });
      }
      if (decimalsOf(l.quantity) > p.decimals) {
        const message =
          p.decimals === 0
            ? `${p.sku} se mide en ${p.code}: usa cantidades enteras`
            : `${p.sku} se mide en ${p.code}: usa hasta ${p.decimals} decimales`;
        throw new UnprocessableEntityException({ error: 'VALIDATION_FAILED', message, issues: [{ path: path.join('.'), message }] });
      }
    }
  }

  /** Llama a la única puerta de escritura del Kardex y devuelve el id del movimiento. */
  private async register(
    client: Queryable,
    req: Request,
    dto: CreateMovement & { warehouseId: string },
    idempotencyKey: string | null,
  ): Promise<string> {
    const params = [
      dto.productId,
      dto.warehouseId,
      dto.type,
      dto.direction ?? null,
      dto.quantity,
      dto.unitCost ?? null,
      req.user!.id,
      dto.reason || null,
      dto.referenceDoc || null,
      dto.adjustmentReason ?? null,
      dto.correctsMovementId ?? null,
      idempotencyKey,
      dto.occurredAt ?? new Date().toISOString(),
      req.ip ?? null,
      req.requestId,
    ];
    // Una segunda anulación fallaría antes por falta de stock; se informa la causa real.
    // El índice único ux_mov_one_reversal sigue cubriendo dos anulaciones simultáneas.
    if (dto.adjustmentReason === 'REVERSAL' && dto.correctsMovementId) {
      const prev = await client.query(
        `SELECT 1 FROM stock_movements WHERE corrects_movement_id = $1 AND adjustment_reason = 'REVERSAL' LIMIT 1`,
        [dto.correctsMovementId],
      );
      if (prev.rowCount) throw new HttpException({ error: 'ALREADY_REVERSED', message: 'Ese movimiento ya fue anulado' }, 409);
    }
    let row: { id: string; product_id: string; type: string; quantity: string } | undefined;
    try {
      const res = await client.query<{ id: string; product_id: string; type: string; quantity: string }>(
        `SELECT id, product_id, type, quantity::text AS quantity
           FROM fn_register_movement($1::uuid, $2::uuid, $3::movement_type, $4::smallint, $5::numeric, $6::numeric,
                                     $7::uuid, $8, $9, $10::adjustment_reason, $11::uuid, $12::uuid,
                                     $13::timestamptz, $14::inet, $15::uuid)`,
        params,
      );
      row = res.rows[0];
    } catch (e) {
      const err = e as PgError;
      // Dos peticiones con la misma clave a la vez: la segunda devuelve el movimiento de la primera.
      if (err.code === '23505' && err.constraint === 'ux_mov_idempotency' && idempotencyKey) {
        const res = await this.db.pool.query<{ id: string; product_id: string; type: string; quantity: string }>(
          `SELECT id, product_id, type, quantity::text AS quantity FROM stock_movements WHERE idempotency_key = $1`,
          [idempotencyKey],
        );
        row = res.rows[0];
      } else if (err.code === '23505' && err.constraint === 'ux_mov_one_reversal') {
        throw new HttpException({ error: 'ALREADY_REVERSED', message: 'Ese movimiento ya fue anulado' }, 409);
      } else {
        throw e;
      }
    }
    if (!row) throw new HttpException({ error: 'INTERNAL', message: 'No se pudo registrar el movimiento' }, 500);

    // La misma clave con otro contenido es un error del cliente, no un reintento.
    if (idempotencyKey && (row.product_id !== dto.productId || row.type !== dto.type || Number(row.quantity) !== Number(dto.quantity))) {
      throw new HttpException(
        { error: 'IDEMPOTENCY_KEY_REUSED', message: 'Esta clave de idempotencia ya se usó con otro movimiento' },
        409,
      );
    }
    return row.id;
  }
}

function page(rows: Row[], limit: number): Page<MovementRow> {
  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit);
  return { items: items.map((r) => stripSeq(r) as MovementRow), nextCursor: hasMore ? items[items.length - 1]!.seq : null };
}

/** Traduce el error de una línea del documento e indica cuál falló. */
function lineError(e: unknown, index: number): unknown {
  if (e instanceof HttpException) return e;
  const err = e as PgError;
  if (typeof err?.code !== 'string') return e;
  const mapped = mapPgError(err);
  const message = `Línea ${index + 1}: ${String(mapped.body['message'] ?? '')}`;
  return new HttpException({ ...mapped.body, message, issues: [{ path: `lines.${index}`, message }] }, mapped.status);
}
