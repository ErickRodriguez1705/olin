import { Routes } from '@angular/router';
import { authGuard, guestGuard, passwordChangeGuard, requirePermission } from './core/auth/auth.guards';
import { Shell } from './core/layout/shell';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    title: 'Ingresar · Olin',
    loadComponent: () => import('./features/auth/login.page').then((m) => m.LoginPage),
  },
  {
    path: '',
    component: Shell,
    canActivate: [authGuard],
    canActivateChild: [passwordChangeGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        canMatch: [requirePermission('dashboard.view')],
        title: 'Dashboard · Olin',
        loadComponent: () => import('./features/dashboard/dashboard.page').then((m) => m.DashboardPage),
      },
      {
        path: 'kardex',
        canMatch: [requirePermission('movement.view')],
        children: [
          { path: '', title: 'Movimientos · Olin', loadComponent: () => import('./features/kardex/movements.page').then((m) => m.MovementsPage) },
          {
            path: 'nuevo',
            canMatch: [requirePermission('movement.create')],
            title: 'Registrar movimiento · Olin',
            loadComponent: () => import('./features/kardex/new-movement.page').then((m) => m.NewMovementPage),
          },
          { path: 'producto/:id', title: 'Kardex del producto · Olin', loadComponent: () => import('./features/kardex/product-kardex.page').then((m) => m.ProductKardexPage) },
          { path: ':id', title: 'Movimiento · Olin', loadComponent: () => import('./features/kardex/movement-detail.page').then((m) => m.MovementDetailPage) },
        ],
      },
      {
        path: 'productos',
        canMatch: [requirePermission('product.view')],
        children: [
          { path: '', title: 'Productos · Olin', loadComponent: () => import('./features/products/products.page').then((m) => m.ProductsPage) },
          {
            path: 'nuevo',
            canMatch: [requirePermission('product.manage')],
            title: 'Nuevo producto · Olin',
            loadComponent: () => import('./features/products/product-form.page').then((m) => m.ProductFormPage),
          },
          {
            path: ':id/editar',
            canMatch: [requirePermission('product.manage')],
            title: 'Editar producto · Olin',
            loadComponent: () => import('./features/products/product-form.page').then((m) => m.ProductFormPage),
          },
          { path: ':id', title: 'Producto · Olin', loadComponent: () => import('./features/products/product-detail.page').then((m) => m.ProductDetailPage) },
        ],
      },
      {
        path: 'catalogos',
        canMatch: [requirePermission('catalog.manage')],
        title: 'Catálogos · Olin',
        loadComponent: () => import('./features/products/catalogs.page').then((m) => m.CatalogsPage),
      },
      {
        path: 'alertas',
        canMatch: [requirePermission('alert.view')],
        title: 'Alertas · Olin',
        loadComponent: () => import('./features/alerts/alerts.page').then((m) => m.AlertsPage),
      },
      {
        path: 'reportes',
        canMatch: [requirePermission('report.view')],
        title: 'Reportes · Olin',
        loadComponent: () => import('./features/reports/reports.page').then((m) => m.ReportsPage),
      },
      {
        path: 'auditoria',
        canMatch: [requirePermission('audit.view')],
        title: 'Auditoría · Olin',
        loadComponent: () => import('./features/admin/audit.page').then((m) => m.AuditPage),
      },
      {
        path: 'usuarios',
        canMatch: [requirePermission('user.manage')],
        title: 'Usuarios · Olin',
        loadComponent: () => import('./features/admin/users.page').then((m) => m.UsersPage),
      },
      {
        path: 'cuenta/clave',
        title: 'Contraseña · Olin',
        loadComponent: () => import('./features/account/change-password.page').then((m) => m.ChangePasswordPage),
      },
      {
        path: '**',
        title: 'No encontrado · Olin',
        loadComponent: () => import('./features/placeholder/placeholder.page').then((m) => m.PlaceholderPage),
      },
    ],
  },
];
