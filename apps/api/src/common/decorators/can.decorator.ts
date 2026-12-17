import { SetMetadata } from '@nestjs/common';
import type { Permission } from '@ik/contracts';

export const PERMISSION = 'permission';
/** Exige un permiso de la matriz de packages/contracts/src/roles.ts. */
export const Can = (permission: Permission) => SetMetadata(PERMISSION, permission);
