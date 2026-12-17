import { HttpException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type {
  CreateProduct,
  OffsetPage,
  ProductDetail,
  ProductListItem,
  ProductListQuery,
  ProductOption,
  UpdateProduct,
} from '@ik/contracts';
import type { Request } from 'express';
import type pg from 'pg';
import { mapPgError } from '../../common/filters/all-exceptions.filter.js';
import { likePattern, SqlWhere } from '../../common/util/sql.js';
import { DbService } from '../../database/db.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AUDIT_COLUMNS, cleanProduct, PRODUCT_BASE, SORT_SQL } from './product.sql.js';

interface PgError {
  code?: string;
  constraint?: string;
  message?: string;
}

const conflict = (error: string, message: string, extra: Record<string, unknown> = {}) =>
  new HttpException({ error, message, ...extra }, 409);

@Injectable()
export class ProductsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  // ---------- Lectura ----------

  async list(q: ProductListQuery): Promise<OffsetPage<ProductListItem>> {
    const w = new SqlWhere();
    if (q.active !== 'all') w.add('x."isActive" = ?::boolean', q.active === 'true');
    if (q.categoryId) w.add('x.category_id = ?::uuid', q.categoryId);
    if (q.status) w.add('x.status = ?', q.status);
    if (q.q) w.add('(x.sku ILIKE ? OR x.name ILIKE ?)', likePattern(q.q), likePattern(q.q));
    const order = `${SORT_SQL[q.sort]} ${q.dir === 'desc' ? 'DESC' : 'ASC'}, upper(x.sku) ASC`;
    const limit = w.param(q.pageSize);
    const offset = w.param((q.page - 1) * q.pageSize);

    const rows = await this.db.query<Record<string, unknown> & { total: number }>(
      `SELECT x.*, count(*) OVER ()::int AS total
         FROM (${PRODUCT_BASE}) x
         ${w}
        ORDER BY ${order}
        LIMIT ${limit} OFFSET ${offset}`,
      w.params,
    );
    let total = rows[0]?.total ?? 0;
    if (!rows.length && q.page > 1) {
      // Página fuera de rango: igual devolvemos el total para que la UI pueda volver atrás.
      const c = await this.db.one<{ n: number }>(`SELECT count(*)::int AS n FROM (${PRODUCT_BASE}) x ${w.toString()}`, w.params.slice(0, -2));
      total = c?.n ?? 0;
    }
    return { items: rows.map((r) => cleanProduct(r) as unknown as ProductListItem), total, page: q.page, pageSize: q.pageSize };
  }

  async detail(id: string): Promise<ProductDetail> {
    const row = await this.db.one<Record<string, unknown>>(
      `SELECT x.*, x.category_id AS "categoryId", x.uom_id AS "uomId",
              p.description, p.version, p.created_at AS "createdAt",
              cu.full_name AS "createdByName", uu.full_name AS "updatedByName",
              (SELECT count(*)::int FROM stock_movements m WHERE m.product_id = p.id) AS "movementCount"
         FROM (${PRODUCT_BASE}) x
         JOIN products p ON p.id = x.id
         JOIN users cu   ON cu.id = p.created_by
         JOIN users uu   ON uu.id = p.updated_by
        WHERE x.id = $1`,
      [id],
    );
    if (!row) throw new NotFoundException({ error: 'NOT_FOUND', message: 'El producto no existe' });
    return cleanProduct(row) as unknown as ProductDetail;
  }

  /** Búsqueda corta para el formulario de movimientos: solo productos activos. */
  lookup(q: string, limit: number): Promise<ProductOption[]> {
    const w = new SqlWhere().add('x."isActive"');
    if (q) w.add('(x.sku ILIKE ? OR x.name ILIKE ?)', likePattern(q), likePattern(q));
    const exact = w.param(q.toUpperCase());
    const lim = w.param(limit);
    return this.db.query<ProductOption>(
      `SELECT x.id, x.sku, x.name, x.uom, x."uomDecimals", x.quantity, x."avgCost", x.status
         FROM (${PRODUCT_BASE}) x
         ${w}
        ORDER BY (upper(x.sku) = ${exact}) DESC, upper(x.sku)
        LIMIT ${lim}`,
      w.params,
    );
  }

  async skuAvailable(sku: string, excludeId?: string): Promise<{ available: boolean }> {
    const row = await this.db.one(
      'SELECT 1 FROM products WHERE upper(sku) = upper($1) AND ($2::uuid IS NULL OR id <> $2::uuid)',
      [sku, excludeId ?? null],
    );
    return { available: !row };
  }

  // ---------- Escritura ----------

  async create(dto: CreateProduct, req: Request): Promise<ProductDetail> {
    const id = await this.db.tx(async (client) => {
      await this.assertCatalogs(client, dto.categoryId, dto.uomId);
      const row = await this.write(client, () =>
        client.query<Record<string, unknown>>(
          `INSERT INTO products (sku, name, description, category_id, uom_id, min_stock, reorder_point, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
           RETURNING ${AUDIT_COLUMNS}`,
          [dto.sku, dto.name, dto.description || null, dto.categoryId, dto.uomId, dto.minStock, dto.reorderPoint, req.user!.id],
        ),
      );
      await this.audit.log(req, { action: 'product.create', entityType: 'product', entityId: String(row.id), after: row }, client);
      await client.query('SELECT fn_refresh_product_alerts($1)', [row.id]);
      return String(row.id);
    });
    return this.detail(id);
  }

  async update(id: string, dto: UpdateProduct, req: Request): Promise<ProductDetail> {
    await this.db.tx(async (client) => {
      const before = await this.lockForEdit(client, id, dto.version);

      if (dto.uomId !== undefined && dto.uomId !== before.uomId) {
        const used = await client.query('SELECT 1 FROM stock_movements WHERE product_id = $1 LIMIT 1', [id]);
        if (used.rowCount) {
          throw conflict('UOM_LOCKED', 'No se puede cambiar la unidad de un producto que ya tiene movimientos');
        }
      }
      await this.assertCatalogs(
        client,
        dto.categoryId !== undefined && dto.categoryId !== before.categoryId ? dto.categoryId : undefined,
        dto.uomId !== undefined && dto.uomId !== before.uomId ? dto.uomId : undefined,
      );

      const min = dto.minStock ?? String(before.minStock);
      const reorder = dto.reorderPoint ?? String(before.reorderPoint);
      if (Number(reorder) < Number(min)) {
        const message = 'El punto de reorden debe ser mayor o igual al stock mínimo';
        throw new UnprocessableEntityException({ error: 'VALIDATION_FAILED', message, issues: [{ path: 'reorderPoint', message }] });
      }

      const after = await this.write(client, () =>
        client.query<Record<string, unknown>>(
          `UPDATE products
              SET sku = COALESCE($2, sku), name = COALESCE($3, name),
                  description = CASE WHEN $4::boolean THEN NULLIF($5, '') ELSE description END,
                  category_id = COALESCE($6, category_id), uom_id = COALESCE($7, uom_id),
                  min_stock = $8, reorder_point = $9,
                  version = version + 1, updated_by = $10, updated_at = now()
            WHERE id = $1
            RETURNING ${AUDIT_COLUMNS}`,
          [
            id,
            dto.sku ?? null,
            dto.name ?? null,
            dto.description !== undefined,
            dto.description ?? null,
            dto.categoryId ?? null,
            dto.uomId ?? null,
            min,
            reorder,
            req.user!.id,
          ],
        ),
      );
      await this.audit.log(req, { action: 'product.update', entityType: 'product', entityId: id, before, after }, client);
      if (min !== String(before.minStock) || reorder !== String(before.reorderPoint)) {
        await client.query('SELECT fn_refresh_product_alerts($1)', [id]);
      }
    });
    return this.detail(id);
  }

  async setActive(id: string, active: boolean, version: number, req: Request): Promise<ProductDetail> {
    await this.db.tx(async (client) => {
      const before = await this.lockForEdit(client, id, version);
      if (before.isActive === active) return;
      if (!active) {
        const stock = await client.query<{ q: string }>(
          'SELECT COALESCE(sum(quantity), 0)::text AS q FROM stock_balances WHERE product_id = $1',
          [id],
        );
        if (Number(stock.rows[0]?.q ?? 0) > 0) {
          throw conflict(
            'HAS_STOCK',
            `El producto todavía tiene ${stock.rows[0]!.q} en stock. Registra una salida o una merma antes de desactivarlo`,
          );
        }
      }
      const after = await client.query<Record<string, unknown>>(
        `UPDATE products SET is_active = $2, version = version + 1, updated_by = $3, updated_at = now()
          WHERE id = $1 RETURNING ${AUDIT_COLUMNS}`,
        [id, active, req.user!.id],
      );
      await this.audit.log(
        req,
        { action: active ? 'product.activate' : 'product.deactivate', entityType: 'product', entityId: id, before, after: after.rows[0] },
        client,
      );
      await client.query('SELECT fn_refresh_product_alerts($1)', [id]);
    });
    return this.detail(id);
  }

  // ---------- Apoyo ----------

  /** Bloquea la fila y verifica que nadie la haya cambiado desde que el usuario la abrió. */
  private async lockForEdit(client: pg.PoolClient, id: string, version: number): Promise<Record<string, unknown>> {
    const res = await client.query<Record<string, unknown>>(`SELECT ${AUDIT_COLUMNS} FROM products WHERE id = $1 FOR UPDATE`, [id]);
    const row = res.rows[0];
    if (!row) throw new NotFoundException({ error: 'NOT_FOUND', message: 'El producto no existe' });
    if (row.version !== version) {
      throw conflict('VERSION_CONFLICT', 'Otra persona cambió este producto mientras lo editabas. Revisa los datos nuevos', {
        currentVersion: row.version,
      });
    }
    return row;
  }

  private async assertCatalogs(client: pg.PoolClient, categoryId?: string, uomId?: number) {
    if (categoryId) {
      const c = await client.query<{ is_active: boolean }>('SELECT is_active FROM categories WHERE id = $1', [categoryId]);
      if (!c.rows[0]?.is_active) {
        const message = 'La categoría no existe o está inactiva';
        throw new UnprocessableEntityException({ error: 'VALIDATION_FAILED', message, issues: [{ path: 'categoryId', message }] });
      }
    }
    if (uomId) {
      const u = await client.query('SELECT 1 FROM units_of_measure WHERE id = $1', [uomId]);
      if (!u.rowCount) {
        const message = 'La unidad no existe';
        throw new UnprocessableEntityException({ error: 'VALIDATION_FAILED', message, issues: [{ path: 'uomId', message }] });
      }
    }
  }

  private async write(
    _client: pg.PoolClient,
    fn: () => Promise<pg.QueryResult<Record<string, unknown>>>,
  ): Promise<Record<string, unknown>> {
    try {
      const res = await fn();
      return res.rows[0]!;
    } catch (e) {
      const err = e as PgError;
      if (err.code === '23505' && err.constraint === 'ux_products_sku') {
        const message = 'Ya existe un producto con ese SKU';
        throw new HttpException({ error: 'SKU_TAKEN', message, issues: [{ path: 'sku', message }] }, 409);
      }
      const mapped = mapPgError(err);
      throw new HttpException(mapped.body, mapped.status);
    }
  }
}
