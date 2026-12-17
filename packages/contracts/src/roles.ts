export const ROLES = ['ADMIN', 'OPERATOR', 'AUDITOR'] as const;
export type Role = (typeof ROLES)[number];

/**
 * Matriz de permisos. Es la única fuente de verdad:
 * NestJS la aplica con @Can() + RolesGuard y Angular con can() / roleGuard.
 */
export const PERMISSIONS = {
  'dashboard.view': ['ADMIN', 'OPERATOR', 'AUDITOR'],
  'product.view': ['ADMIN', 'OPERATOR', 'AUDITOR'],
  'product.manage': ['ADMIN'],
  'catalog.manage': ['ADMIN'],
  'movement.view': ['ADMIN', 'OPERATOR', 'AUDITOR'],
  'movement.create': ['ADMIN', 'OPERATOR'],
  'movement.adjust': ['ADMIN', 'OPERATOR'],
  'alert.view': ['ADMIN', 'OPERATOR', 'AUDITOR'],
  'alert.acknowledge': ['ADMIN', 'OPERATOR'],
  'report.view': ['ADMIN', 'OPERATOR', 'AUDITOR'],
  'report.export': ['ADMIN', 'OPERATOR', 'AUDITOR'],
  'audit.view': ['ADMIN', 'AUDITOR'],
  'user.manage': ['ADMIN'],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Administrador',
  OPERATOR: 'Operador',
  AUDITOR: 'Auditor',
};
