import type { Permission } from '@ik/contracts';

export interface NavItem {
  label: string;
  path: string;
  permission: Permission;
  icon: string; // trazo SVG de 20×20
}

export const NAV: NavItem[] = [
  { label: 'Dashboard', path: '/dashboard', permission: 'dashboard.view', icon: 'M3 3h6v8H3zM11 3h6v5h-6zM11 10h6v7h-6zM3 13h6v4H3z' },
  { label: 'Productos', path: '/productos', permission: 'product.view', icon: 'M3 6l7-3 7 3-7 3-7-3zM3 6v8l7 3 7-3V6M10 9v8' },
  { label: 'Kardex', path: '/kardex', permission: 'movement.view', icon: 'M4 3h12v14H4zM7 7h6M7 10h6M7 13h4' },
  { label: 'Alertas', path: '/alertas', permission: 'alert.view', icon: 'M10 3l7 13H3L10 3zM10 8v4M10 14.5v.01' },
  { label: 'Reportes', path: '/reportes', permission: 'report.view', icon: 'M4 16V9M8 16V5M12 16v-6M16 16V3' },
  { label: 'Auditoría', path: '/auditoria', permission: 'audit.view', icon: 'M10 3l6 2v5c0 4-3 6-6 7-3-1-6-3-6-7V5l6-2zM7.5 10l2 2 3.5-4' },
  { label: 'Usuarios', path: '/usuarios', permission: 'user.manage', icon: 'M7 9a3 3 0 100-6 3 3 0 000 6zM2 17c0-3 2-5 5-5s5 2 5 5M13 9a2.5 2.5 0 100-5M14 12c2 .5 4 2 4 5' },
];
