import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'isPublic';
/** Marca un endpoint que no requiere sesión (login, csrf). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ALLOW_PENDING_PASSWORD = 'allowPendingPassword';
/** Rutas que se pueden usar aunque la persona deba cambiar su contraseña temporal. */
export const AllowPendingPassword = () => SetMetadata(ALLOW_PENDING_PASSWORD, true);
