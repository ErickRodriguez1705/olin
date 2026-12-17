import * as z from 'zod';
import { ROLES } from './roles.js';

export const LoginSchema = z
  .object({
    email: z.email({ error: 'Ingresa un correo válido' }).max(160).transform((v) => v.trim().toLowerCase()),
    password: z.string().min(8, { error: 'La contraseña tiene al menos 8 caracteres' }).max(200),
  })
  .strict();
export type LoginInput = z.input<typeof LoginSchema>;

export const SessionUserSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  fullName: z.string(),
  role: z.enum(ROLES),
  /** true tras una contraseña temporal: la app solo deja cambiarla. */
  mustChangePassword: z.boolean().optional(),
});
export type SessionUser = z.infer<typeof SessionUserSchema>;
