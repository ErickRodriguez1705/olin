import { Body, Controller, Get, HttpException, NotFoundException, Param, ParseIntPipe, Patch, Post, Req } from '@nestjs/common';
import {
  CategorySchema,
  UomSchema,
  UpdateCategorySchema,
  UpdateUomSchema,
  UpdateWarehouseSchema,
  WarehouseSchema,
  type Category,
  type Uom,
  type Warehouse,
} from '@ik/contracts';
import type { Request } from 'express';
import type pg from 'pg';
import { Can } from '../../common/decorators/can.decorator.js';
import { mapPgError } from '../../common/filters/all-exceptions.filter.js';
import { UuidParam } from '../../common/pipes/uuid-param.pipe.js';
import { ZodPipe } from '../../common/pipes/zod.pipe.js';
import { DbService } from '../../database/db.service.js';
import { AuditService } from '../audit/audit.service.js';

const conflict = (error: string, message: string) => new HttpException({ error, message }, 409);

function duplicate(e: unknown, field: string, message: string): never {
  const err = e as { code?: string };
  if (err.code === '23505') {
    throw new HttpException({ error: 'DUPLICATE', message, issues: [{ path: field, message }] }, 409);
  }
  const mapped = mapPgError(err);
  throw new HttpException(mapped.body, mapped.status);
}

/** Catálogos: categorías, unidades y almacenes. Leer: todos; cambiar: solo Administrador. */
@Controller()
export class CatalogsController {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  // ---------- Categorías ----------

  @Can('product.view')
  @Get('categories')
  categories(): Promise<Category[]> {
    return this.db.query<Category>(
      `SELECT c.id, c.name, c.is_active AS "isActive",
              (SELECT count(*)::int FROM products p WHERE p.category_id = c.id) AS "productCount"
         FROM categories c ORDER BY lower(c.name)`,
    );
  }

  @Can('catalog.manage')
  @Post('categories')
  async createCategory(@Body(new ZodPipe(CategorySchema)) dto: { name: string; isActive?: boolean }, @Req() req: Request) {
    return this.db.tx(async (client) => {
      const row = await client
        .query<Category>(
          `INSERT INTO categories (name, is_active) VALUES ($1, COALESCE($2, true))
           RETURNING id, name, is_active AS "isActive", 0 AS "productCount"`,
          [dto.name, dto.isActive ?? null],
        )
        .catch((e) => duplicate(e, 'name', 'Ya existe una categoría con ese nombre'));
      const created = row.rows[0]!;
      await this.audit.log(req, { action: 'category.create', entityType: 'category', entityId: created.id, after: created }, client);
      return created;
    });
  }

  @Can('catalog.manage')
  @Patch('categories/:id')
  async updateCategory(
    @Param('id', UuidParam) id: string,
    @Body(new ZodPipe(UpdateCategorySchema)) dto: { name?: string; isActive?: boolean },
    @Req() req: Request,
  ) {
    return this.db.tx(async (client) => {
      const before = await this.lock(client, 'SELECT id, name, is_active AS "isActive" FROM categories WHERE id = $1 FOR UPDATE', id, 'La categoría no existe');
      if (dto.isActive === false && before.isActive) {
        const used = await client.query('SELECT 1 FROM products WHERE category_id = $1 AND is_active LIMIT 1', [id]);
        if (used.rowCount) throw conflict('IN_USE', 'La categoría tiene productos activos. Muévelos a otra categoría antes de desactivarla');
      }
      const res = await client
        .query<Category>(
          `UPDATE categories SET name = COALESCE($2, name), is_active = COALESCE($3, is_active) WHERE id = $1
           RETURNING id, name, is_active AS "isActive",
                     (SELECT count(*)::int FROM products p WHERE p.category_id = categories.id) AS "productCount"`,
          [id, dto.name ?? null, dto.isActive ?? null],
        )
        .catch((e) => duplicate(e, 'name', 'Ya existe una categoría con ese nombre'));
      const after = res.rows[0]!;
      await this.audit.log(req, { action: 'category.update', entityType: 'category', entityId: id, before, after }, client);
      return after;
    });
  }

  // ---------- Unidades de medida ----------

  @Can('product.view')
  @Get('units')
  units(): Promise<Uom[]> {
    return this.db.query<Uom>(
      `SELECT u.id, u.code, u.name, u.decimals,
              (SELECT count(*)::int FROM products p WHERE p.uom_id = u.id) AS "productCount"
         FROM units_of_measure u ORDER BY u.code`,
    );
  }

  @Can('catalog.manage')
  @Post('units')
  async createUnit(@Body(new ZodPipe(UomSchema)) dto: { code: string; name: string; decimals: number }, @Req() req: Request) {
    return this.db.tx(async (client) => {
      const res = await client
        .query<Uom>(
          `INSERT INTO units_of_measure (code, name, decimals) VALUES ($1, $2, $3)
           RETURNING id, code, name, decimals, 0 AS "productCount"`,
          [dto.code, dto.name, dto.decimals],
        )
        .catch((e) => duplicate(e, 'code', 'Ya existe una unidad con ese código'));
      const created = res.rows[0]!;
      await this.audit.log(req, { action: 'uom.create', entityType: 'uom', entityId: String(created.id), after: created }, client);
      return created;
    });
  }

  @Can('catalog.manage')
  @Patch('units/:id')
  async updateUnit(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(UpdateUomSchema)) dto: { name?: string; decimals?: number },
    @Req() req: Request,
  ) {
    return this.db.tx(async (client) => {
      const before = await this.lock(client, 'SELECT id, code, name, decimals FROM units_of_measure WHERE id = $1 FOR UPDATE', id, 'La unidad no existe');
      if (dto.decimals !== undefined && dto.decimals < Number(before.decimals)) {
        const used = await client.query('SELECT 1 FROM products WHERE uom_id = $1 LIMIT 1', [id]);
        if (used.rowCount) throw conflict('IN_USE', 'No se pueden quitar decimales a una unidad que ya usan productos');
      }
      const res = await client.query<Uom>(
        `UPDATE units_of_measure SET name = COALESCE($2, name), decimals = COALESCE($3, decimals) WHERE id = $1
         RETURNING id, code, name, decimals,
                   (SELECT count(*)::int FROM products p WHERE p.uom_id = units_of_measure.id) AS "productCount"`,
        [id, dto.name ?? null, dto.decimals ?? null],
      );
      const after = res.rows[0]!;
      await this.audit.log(req, { action: 'uom.update', entityType: 'uom', entityId: String(id), before, after }, client);
      return after;
    });
  }

  // ---------- Almacenes ----------

  @Can('product.view')
  @Get('warehouses')
  warehouses(): Promise<Warehouse[]> {
    return this.db.query<Warehouse>(
      `SELECT id, code, name, is_active AS "isActive", is_default AS "isDefault"
         FROM warehouses ORDER BY is_default DESC, code`,
    );
  }

  @Can('catalog.manage')
  @Post('warehouses')
  async createWarehouse(@Body(new ZodPipe(WarehouseSchema)) dto: { code: string; name: string; isActive?: boolean; isDefault?: boolean }, @Req() req: Request) {
    if (dto.isDefault) throw conflict('DEFAULT_LOCKED', 'Crea el almacén primero; el almacén principal se cambia desde su edición');
    return this.db.tx(async (client) => {
      const res = await client
        .query<Warehouse>(
          `INSERT INTO warehouses (code, name, is_active) VALUES ($1, $2, COALESCE($3, true))
           RETURNING id, code, name, is_active AS "isActive", is_default AS "isDefault"`,
          [dto.code, dto.name, dto.isActive ?? null],
        )
        .catch((e) => duplicate(e, 'code', 'Ya existe un almacén con ese código'));
      const created = res.rows[0]!;
      await this.audit.log(req, { action: 'warehouse.create', entityType: 'warehouse', entityId: created.id, after: created }, client);
      return created;
    });
  }

  @Can('catalog.manage')
  @Patch('warehouses/:id')
  async updateWarehouse(
    @Param('id', UuidParam) id: string,
    @Body(new ZodPipe(UpdateWarehouseSchema)) dto: { name?: string; isActive?: boolean; isDefault?: boolean },
    @Req() req: Request,
  ) {
    return this.db.tx(async (client) => {
      const before = await this.lock(
        client,
        'SELECT id, code, name, is_active AS "isActive", is_default AS "isDefault" FROM warehouses WHERE id = $1 FOR UPDATE',
        id,
        'El almacén no existe',
      );
      if (before.isDefault && (dto.isActive === false || dto.isDefault === false)) {
        throw conflict('DEFAULT_LOCKED', 'El almacén principal no se puede desactivar ni dejar de ser principal; elige otro como principal');
      }
      if (dto.isActive === false) {
        const stock = await client.query('SELECT 1 FROM stock_balances WHERE warehouse_id = $1 AND quantity > 0 LIMIT 1', [id]);
        if (stock.rowCount) throw conflict('HAS_STOCK', 'El almacén tiene stock; no se puede desactivar');
      }
      if (dto.isDefault === true && !before.isDefault) {
        if (dto.isActive === false || (!before.isActive && dto.isActive !== true)) {
          throw conflict('DEFAULT_LOCKED', 'El almacén principal debe estar activo');
        }
        // Todo el Kardex trabaja sobre el almacén principal: cambiarlo con stock dejaría saldos a la vista en cero.
        const stock = await client.query('SELECT 1 FROM stock_balances b JOIN warehouses w ON w.id = b.warehouse_id WHERE w.is_default AND b.quantity > 0 LIMIT 1');
        if (stock.rowCount) throw conflict('HAS_STOCK', 'El almacén principal actual tiene stock; no se puede cambiar el principal');
        await client.query('UPDATE warehouses SET is_default = false WHERE is_default');
      }
      const res = await client.query<Warehouse>(
        `UPDATE warehouses SET name = COALESCE($2, name), is_active = COALESCE($3, is_active), is_default = COALESCE($4, is_default)
          WHERE id = $1 RETURNING id, code, name, is_active AS "isActive", is_default AS "isDefault"`,
        [id, dto.name ?? null, dto.isActive ?? null, dto.isDefault ?? null],
      );
      const after = res.rows[0]!;
      await this.audit.log(req, { action: 'warehouse.update', entityType: 'warehouse', entityId: id, before, after }, client);
      return after;
    });
  }

  private async lock(client: pg.PoolClient, sql: string, id: unknown, notFound: string): Promise<Record<string, unknown>> {
    const res = await client.query<Record<string, unknown>>(sql, [id]);
    if (!res.rows[0]) throw new NotFoundException({ error: 'NOT_FOUND', message: notFound });
    return res.rows[0];
  }
}
