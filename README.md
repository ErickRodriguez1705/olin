# Olin · Gestión de inventario

Aplicación web de inventario con Kardex valorizado e inmutable, alertas de stock mínimo, reportes y auditoría. Monorepo con:

- `apps/api`: NestJS 12 + PostgreSQL 16 (driver `pg`, SQL explícito).
- `apps/web`: Angular 22 (standalone, signals, sin zone.js) + ECharts.
- `packages/contracts`: roles, permisos y esquemas Zod compartidos por API y web.
- `db/migrations`: SQL versionado. El Kardex solo se escribe con `fn_register_movement`.
- `deploy/`, `docker-compose.prod.yml`, `scripts/backup.sh`: despliegue con Docker y respaldos.

## Puesta en marcha (desarrollo)

Requisitos: Node 22, pnpm 10 y Docker.

```bash
docker compose up -d            # PostgreSQL 16 en localhost:5432
cp .env.example .env
pnpm install
pnpm build:contracts
pnpm db:migrate                 # crea tablas, funciones y el rol app_rw
pnpm db:seed                    # 3 usuarios, 40 productos y 30 días de movimientos
pnpm dev:api                    # http://localhost:3000/api
pnpm dev:web                    # http://localhost:4200 (redirige /api al backend)
```

Usuarios de desarrollo (solo para tu máquina; el seed se niega a correr con `NODE_ENV=production`):

| Rol | Correo | Contraseña |
|---|---|---|
| Administrador | admin@inventario.local | Admin#2026 |
| Operador | operador@inventario.local | Operador#2026 |
| Auditor | auditor@inventario.local | Auditor#2026 |

## Pantallas

| Ruta | Qué hace | Quién entra |
|---|---|---|
| `/dashboard` | KPIs, tendencia de 30 días, distribución por estado, últimos movimientos y alertas, en vivo | todos |
| `/kardex` | Historial de movimientos con filtros | todos |
| `/kardex/nuevo` | Registrar ingreso, salida, merma o ajuste, con saldo en vivo y bloqueo de stock negativo | Admin, Operador |
| `/kardex/:id` | Detalle, anulación (con motivo) y corrección enlazada | todos (anular: Admin, Operador) |
| `/kardex/producto/:id` | Kardex valorizado de un producto | todos |
| `/productos` | Catálogo con búsqueda, filtros y orden | todos |
| `/productos/nuevo`, `/productos/:id/editar` | Alta y edición con control de versión | Admin |
| `/catalogos` | Categorías, unidades y almacenes | Admin |
| `/alertas` | Bandeja priorizada: reconocer o registrar el ingreso | todos (reconocer: Admin, Operador) |
| `/reportes` | Kardex, movimientos, mermas, bajo mínimo y valorización; CSV y Excel | todos |
| `/auditoria` | Bitácora con el antes y el después de cada cambio | Admin, Auditor |
| `/usuarios` | Altas, roles, bloqueo, contraseña temporal y cierre de sesiones | Admin |
| `/cuenta/clave` | Cambio de contraseña (obligatorio tras una temporal) | todos |

## Reglas del Kardex

- Un movimiento nunca se edita ni se borra: hay triggers que lo impiden incluso desde la base.
- Para corregir se registra un ajuste enlazado: **anulación** (revierte todo) o **corrección** (diferencia). Un movimiento se anula una sola vez.
- El costo de salida es el promedio ponderado; solo los ingresos llevan costo.
- El stock nunca queda negativo: `fn_register_movement` bloquea la fila del saldo y rechaza la salida (`INSUFFICIENT_STOCK`).
- `POST /api/movements` acepta `Idempotency-Key`: un reintento devuelve el mismo movimiento.
- Al bajar del mínimo se abre una alerta; un ingreso que repone el stock la resuelve sola.

## API

Todas las rutas van bajo `/api`, con sesión y CSRF salvo las públicas. Errores con el formato `{ statusCode, error, message, requestId, issues? }`.

| Área | Rutas |
|---|---|
| Sesión | `GET auth/csrf`, `POST auth/login`, `POST auth/logout`, `GET auth/me`, `POST auth/password` |
| Dashboard | `GET dashboard/kpis`, `dashboard/stock-trend?days=30`, `dashboard/status-distribution` |
| Movimientos | `GET movements` (cursor y filtros), `GET movements/recent`, `GET movements/:id`, `POST movements`, `POST movements/batch` |
| Kardex | `GET kardex/:productId` (cursor y periodo) |
| Productos | `GET products`, `products/lookup`, `products/sku-available`, `products/:id`; `POST products`; `PATCH products/:id`, `products/:id/active` |
| Catálogos | `GET/POST categories`, `units`, `warehouses`; `PATCH …/:id` |
| Alertas | `GET alerts`, `alerts/inbox`, `alerts/summary`, `alerts/:id`; `POST alerts/:id/acknowledge` |
| Reportes | `GET reports`, `reports/:kind`, `reports/:kind/export?format=csv\|xlsx` |
| Auditoría | `GET audit`, `audit/:id` |
| Usuarios | `GET users`, `users/options`; `POST users`, `users/:id/reset-password`, `users/:id/revoke-sessions`; `PATCH users/:id` |
| Eventos | `GET events` (SSE: cambios de stock y alertas en vivo) |
| Salud | `GET health` (público; 503 si la base no responde) |

## Pruebas

```bash
pnpm test                                   # unitarias de API y web
# Integración contra una API real (base migrada y con seed):
IK_API_URL=http://localhost:3000 DATABASE_URL=postgres://app_rw:...@localhost:5432/inventario \
  pnpm --filter @ik/api test
```

La integración cubre CSRF, permisos por rol, stock negativo, idempotencia, anulación única, inmutabilidad en la base, 25 salidas concurrentes sobre 20 unidades y el ciclo de una alerta. El CI (`.github/workflows/ci.yml`) corre todo contra PostgreSQL 16.

## Producción con Docker

```bash
cp .env.example .env.prod      # completa DOMAIN, POSTGRES_PASSWORD y APP_DB_PASSWORD
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
# Primer administrador (imprime una contraseña temporal que se cambia al entrar):
docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm \
  -e ADMIN_EMAIL=tu@correo.pe -e ADMIN_NAME="Tu nombre" migrate node apps/api/dist/scripts/bootstrap.js
```

- Caddy pone HTTPS automático para `DOMAIN`; nginx sirve la web, reenvía `/api` y deja pasar los eventos en vivo sin búfer.
- Las migraciones corren solas antes de la API. PostgreSQL no publica puerto.
- Cookies `Secure`, HSTS, CSP estricta en la web y en la API, `TRUST_PROXY=uniquelocal` para registrar la IP real.
- Respaldo: `./scripts/backup.sh` (pg_dump comprimido, verificado con `pg_restore --list`, conserva 14 días). Hay un ejemplo de cron y de restauración en el propio script.

## Demo sin servidor

`pnpm --filter @ik/web build:demo` genera una versión estática con datos capturados de la API real. Filtra, ordena y pagina como la API, pero es de solo lectura: los cambios devuelven un aviso y el Excel necesita el servidor.
