import * as z from 'zod';
import { isoDate, uuid } from './common.schema.js';
import { ROLES, type Role } from './roles.js';

/** Política de contraseñas: 10 a 200 caracteres, con al menos una letra y un número. */
export const passwordSchema = () =>
  z
    .string()
    .min(10, 'Mínimo 10 caracteres')
    .max(200, 'Máximo 200 caracteres')
    .refine((v) => /[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(v) && /\d/.test(v), 'Incluye al menos una letra y un número');

export const ChangePasswordSchema = z
  .object({ currentPassword: z.string().min(1, 'Ingresa tu contraseña actual').max(200), newPassword: passwordSchema() })
  .strict()
  .refine((v) => v.currentPassword !== v.newPassword, { message: 'La nueva contraseña debe ser distinta', path: ['newPassword'] });
export type ChangePassword = z.infer<typeof ChangePasswordSchema>;

const fullName = () => z.string().trim().min(2, 'Mínimo 2 caracteres').max(120, 'Máximo 120 caracteres');

export const CreateUserSchema = z
  .object({
    email: z.email({ error: 'Ingresa un correo válido' }).max(160).transform((v) => v.trim().toLowerCase()),
    fullName: fullName(),
    role: z.enum(ROLES),
    /** Contraseña temporal: la persona la cambia en su primer ingreso. */
    password: passwordSchema(),
  })
  .strict();
export type CreateUser = z.infer<typeof CreateUserSchema>;

export const UpdateUserSchema = z
  .object({ fullName: fullName(), role: z.enum(ROLES), isActive: z.boolean() })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'No hay cambios');
export type UpdateUser = z.infer<typeof UpdateUserSchema>;

export const ResetPasswordSchema = z.object({ password: passwordSchema() }).strict();

export interface UserListItem {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  isActive: boolean;
  lockedUntil: string | null;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  activeSessions: number;
  createdAt: string;
}

// ---------- Auditoría ----------

export const AuditQuerySchema = z
  .object({
    from: isoDate().optional(),
    to: isoDate().optional(),
    userId: uuid().optional(),
    action: z.string().trim().regex(/^[a-z.]{2,40}$/, 'Acción inválida').optional(),
    entityType: z.string().trim().regex(/^[a-z_]{2,30}$/, 'Entidad inválida').optional(),
    entityId: z.string().trim().max(80).optional(),
    cursor: z.string().regex(/^\d{1,19}$/, 'Cursor inválido').optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
export type AuditQuery = z.infer<typeof AuditQuerySchema>;

export interface AuditItem {
  id: string;
  occurredAt: string;
  userId: string | null;
  userName: string | null;
  userRole: Role | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  ip: string | null;
  requestId: string | null;
  hasChanges: boolean;
}

export interface AuditDetail extends AuditItem {
  userAgent: string | null;
  before: unknown;
  after: unknown;
}

/** Nombres legibles de las acciones que registra la API. */
export const AUDIT_ACTION_LABELS: Record<string, string> = {
  'auth.login': 'Inicio de sesión',
  'auth.login.failed': 'Intento de ingreso fallido',
  'auth.login.locked': 'Ingreso con cuenta bloqueada',
  'auth.logout': 'Cierre de sesión',
  'auth.password.change': 'Cambio de contraseña',
  'movement.create': 'Movimiento registrado',
  'product.create': 'Producto creado',
  'product.update': 'Producto editado',
  'product.activate': 'Producto activado',
  'product.deactivate': 'Producto desactivado',
  'category.create': 'Categoría creada',
  'category.update': 'Categoría editada',
  'uom.create': 'Unidad creada',
  'uom.update': 'Unidad editada',
  'warehouse.create': 'Almacén creado',
  'warehouse.update': 'Almacén editado',
  'alert.acknowledge': 'Alerta reconocida',
  'report.export': 'Reporte exportado',
  'user.create': 'Usuario creado',
  'user.update': 'Usuario editado',
  'user.password.reset': 'Contraseña restablecida',
  'user.sessions.revoke': 'Sesiones cerradas',
};
