import * as z from 'zod';
import { nonNegativeQuantity, uuid } from './common.schema.js';
import { STOCK_STATUSES, type StockStatus } from './dashboard.schema.js';

const sku = () =>
  z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]{3,40}$/, 'SKU de 3 a 40 caracteres: letras, números, punto, guion o guion bajo');

const ProductFields = {
  sku: sku(),
  name: z.string().trim().min(2, 'Mínimo 2 caracteres').max(160, 'Máximo 160 caracteres'),
  description: z.string().trim().max(1000, 'Máximo 1000 caracteres').optional(),
  categoryId: uuid(),
  uomId: z.coerce.number().int().positive('Elige una unidad'),
  minStock: nonNegativeQuantity(),
  reorderPoint: nonNegativeQuantity(),
};

const reorderRule = (v: { minStock?: string; reorderPoint?: string }) =>
  v.minStock === undefined || v.reorderPoint === undefined || Number(v.reorderPoint) >= Number(v.minStock);
const reorderIssue = { message: 'El punto de reorden debe ser mayor o igual al stock mínimo', path: ['reorderPoint'] };

export const CreateProductSchema = z.object(ProductFields).strict().refine(reorderRule, reorderIssue);
export type CreateProduct = z.infer<typeof CreateProductSchema>;

/** Edición con bloqueo optimista: version es la que el usuario vio al abrir el formulario. */
export const UpdateProductSchema = z
  .object({ ...ProductFields, version: z.number().int().positive() })
  .partial()
  .required({ version: true })
  .strict()
  .refine(reorderRule, reorderIssue);
export type UpdateProduct = z.infer<typeof UpdateProductSchema>;

export const SetProductActiveSchema = z
  .object({ active: z.boolean(), version: z.number().int().positive() })
  .strict();
export type SetProductActive = z.infer<typeof SetProductActiveSchema>;

export const PRODUCT_SORTS = ['sku', 'name', 'quantity', 'status', 'updated'] as const;

export const ProductListQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(60).optional(),
    categoryId: uuid().optional(),
    status: z.enum(STOCK_STATUSES).optional(),
    active: z.enum(['true', 'false', 'all']).default('true'),
    sort: z.enum(PRODUCT_SORTS).default('sku'),
    dir: z.enum(['asc', 'desc']).default('asc'),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(5).max(100).default(25),
  })
  .strict();
export type ProductListQuery = z.infer<typeof ProductListQuerySchema>;

export const ProductLookupQuerySchema = z
  .object({ q: z.string().trim().max(60).default(''), limit: z.coerce.number().int().min(1).max(20).default(8) })
  .strict();

export const SkuAvailableQuerySchema = z.object({ sku: sku(), excludeId: uuid().optional() }).strict();

export interface ProductListItem {
  id: string;
  sku: string;
  name: string;
  categoryName: string;
  uom: string;
  uomDecimals: number;
  quantity: string;
  avgCost: string;
  stockValue: string;
  minStock: string;
  reorderPoint: string;
  status: StockStatus;
  isActive: boolean;
  updatedAt: string;
}

export interface ProductDetail extends ProductListItem {
  description: string | null;
  categoryId: string;
  uomId: number;
  version: number;
  createdAt: string;
  createdByName: string;
  updatedByName: string;
  movementCount: number;
}

export interface OffsetPage<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// ---------- Catálogos ----------

export const CategorySchema = z
  .object({
    name: z.string().trim().min(2, 'Mínimo 2 caracteres').max(80, 'Máximo 80 caracteres'),
    isActive: z.boolean().optional(),
  })
  .strict();
export const UpdateCategorySchema = CategorySchema.partial().strict();

export const UomSchema = z
  .object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z]{1,6}$/, 'Código de 1 a 6 letras, por ejemplo KG'),
    name: z.string().trim().min(2, 'Mínimo 2 caracteres').max(40, 'Máximo 40 caracteres'),
    decimals: z.coerce.number().int().min(0).max(3),
  })
  .strict();
export const UpdateUomSchema = UomSchema.omit({ code: true }).partial().strict();

export const WarehouseSchema = z
  .object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,12}$/, 'Código de 2 a 12 caracteres: letras, números o guion'),
    name: z.string().trim().min(2, 'Mínimo 2 caracteres').max(80, 'Máximo 80 caracteres'),
    isActive: z.boolean().optional(),
    isDefault: z.boolean().optional(),
  })
  .strict();
export const UpdateWarehouseSchema = WarehouseSchema.omit({ code: true }).partial().strict();

export interface Category {
  id: string;
  name: string;
  isActive: boolean;
  productCount: number;
}

export interface Uom {
  id: number;
  code: string;
  name: string;
  decimals: number;
  productCount: number;
}

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  isDefault: boolean;
}
