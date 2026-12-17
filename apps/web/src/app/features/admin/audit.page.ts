import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AUDIT_ACTION_LABELS, ROLE_LABELS, type AuditDetail, type AuditItem, type Page } from '@ik/contracts';
import { Api } from '../../core/http/api';
import { toApiError } from '../../core/http/api-error';
import { formatDateTime } from '../../shared/pipes/format';
import { Dialog } from '../../shared/ui/dialog';
import { Skeleton } from '../../shared/ui/skeleton/skeleton';
import { qs } from '../../shared/util/forms';

interface DiffRow {
  key: string;
  before: string;
  after: string;
  changed: boolean;
}

const ACTION_GROUPS: { value: string; label: string }[] = [
  { value: 'auth', label: 'Sesiones y accesos' },
  { value: 'movement', label: 'Movimientos' },
  { value: 'product', label: 'Productos' },
  { value: 'category', label: 'Categorías' },
  { value: 'uom', label: 'Unidades' },
  { value: 'warehouse', label: 'Almacenes' },
  { value: 'alert', label: 'Alertas' },
  { value: 'report', label: 'Reportes' },
  { value: 'user', label: 'Usuarios' },
];

/** Registro de auditoría: quién hizo qué, cuándo y desde dónde. Solo lectura, para Administrador y Auditor. */
@Component({
  selector: 'ik-audit-page',
  imports: [FormsModule, Dialog, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <div class="page-head">
        <div>
          <h2>Auditoría</h2>
          <p>Cada acción queda registrada con su autor, fecha, dirección IP y, si cambió datos, el valor anterior y el nuevo.</p>
        </div>
      </div>
      <div class="card">
        <form class="filters" (ngSubmit)="load(false)">
          <div class="field">
            <label for="au-action">Acción</label>
            <select id="au-action" class="select" name="action" [(ngModel)]="action" (change)="load(false)">
              <option value="">Todas</option>
              @for (g of groups; track g.value) {
                <option [value]="g.value">{{ g.label }}</option>
              }
            </select>
          </div>
          <div class="field">
            <label for="au-user">Usuario</label>
            <select id="au-user" class="select" name="user" [(ngModel)]="userId" (change)="load(false)">
              <option value="">Todos</option>
              @for (u of users.value() ?? []; track u.id) {
                <option [value]="u.id">{{ u.fullName }}</option>
              }
            </select>
          </div>
          <div class="field">
            <label for="au-from">Desde</label>
            <input id="au-from" class="input" type="date" name="from" [(ngModel)]="from" (change)="load(false)" />
          </div>
          <div class="field">
            <label for="au-to">Hasta</label>
            <input id="au-to" class="input" type="date" name="to" [(ngModel)]="to" (change)="load(false)" />
          </div>
        </form>
        @if (error()) {
          <div class="empty-state" role="alert"><strong>No se pudo cargar la auditoría</strong>{{ error() }}</div>
        } @else {
          <div class="dt-wrap">
            <table class="dt">
              <caption class="sr-only">Registro de auditoría</caption>
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Usuario</th>
                  <th scope="col">Acción</th>
                  <th scope="col">Entidad</th>
                  <th scope="col">IP</th>
                  <th scope="col"><span class="sr-only">Detalle</span></th>
                </tr>
              </thead>
              <tbody>
                @if (loading() && !items().length) {
                  @for (r of [1, 2, 3, 4, 5, 6, 7, 8]; track r) {
                    <tr class="sk-row">
                      <td><ik-skeleton width="110px" /></td>
                      <td><ik-skeleton width="120px" /></td>
                      <td><ik-skeleton width="150px" /></td>
                      <td><ik-skeleton width="90px" /></td>
                      <td><ik-skeleton width="80px" /></td>
                      <td></td>
                    </tr>
                  }
                } @else {
                  @for (a of items(); track a.id) {
                    <tr class="clickable" (click)="open(a)">
                      <td class="num muted">{{ dt(a.occurredAt) }}</td>
                      <td>{{ a.userName ?? '—' }} @if (a.userRole) {<span class="muted" style="font-size: var(--text-xs)">· {{ roles[a.userRole] }}</span>}</td>
                      <td [class.text-danger]="a.action.endsWith('failed') || a.action.endsWith('locked')">{{ label(a.action) }}</td>
                      <td class="muted mono ellipsis">{{ a.entityType ?? '' }}{{ a.entityId ? ' · ' + a.entityId.slice(0, 8) : '' }}</td>
                      <td class="muted mono">{{ a.ip ?? '—' }}</td>
                      <td class="r"><button class="link-btn" type="button" (click)="$event.stopPropagation(); open(a)">{{ a.hasChanges ? 'Ver cambios' : 'Ver' }}</button></td>
                    </tr>
                  } @empty {
                    <tr><td colspan="6" class="empty-state"><strong>Sin registros para estos filtros</strong></td></tr>
                  }
                }
              </tbody>
            </table>
          </div>
          @if (cursor()) {
            <div class="load-more"><button class="btn btn-sm" type="button" (click)="load(true)" [disabled]="loading()">{{ loading() ? 'Cargando…' : 'Cargar más' }}</button></div>
          }
        }
      </div>

      <ik-dialog [heading]="detail() ? label(detail()!.action) : 'Detalle'" [(open)]="detailOpen">
        <div class="dlg-body">
          @if (detail(); as d) {
            <dl class="facts" style="padding: 0">
              <div><dt>Fecha</dt><dd>{{ dt(d.occurredAt) }}</dd></div>
              <div><dt>Usuario</dt><dd>{{ d.userName ?? '—' }}</dd></div>
              <div><dt>IP</dt><dd class="mono">{{ d.ip ?? '—' }}</dd></div>
              <div><dt>Solicitud</dt><dd class="mono">{{ d.requestId ?? '—' }}</dd></div>
              @if (d.entityId) {
                <div style="grid-column: 1 / -1"><dt>Entidad</dt><dd class="mono">{{ d.entityType }} · {{ d.entityId }}</dd></div>
              }
              @if (d.userAgent) {
                <div style="grid-column: 1 / -1"><dt>Navegador</dt><dd class="muted" style="font-size: var(--text-xs)">{{ d.userAgent }}</dd></div>
              }
            </dl>
            @if (diff().length) {
              <table class="diff">
                <thead><tr><th scope="col">Campo</th><th scope="col">Antes</th><th scope="col">Después</th></tr></thead>
                <tbody>
                  @for (r of diff(); track r.key) {
                    <tr [class.changed]="r.changed">
                      <th scope="row">{{ r.key }}</th>
                      <td class="before">{{ r.before }}</td>
                      <td class="after">{{ r.after }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          } @else {
            <ik-skeleton height="120px" />
          }
        </div>
      </ik-dialog>
    </section>
  `,
})
export class AuditPage {
  private readonly api = inject(Api);
  protected readonly groups = ACTION_GROUPS;
  protected readonly roles = ROLE_LABELS;
  protected readonly dt = formatDateTime;
  protected readonly users = httpResource<{ id: string; fullName: string }[]>(() => '/api/users/options');

  protected action = '';
  protected userId = '';
  protected from = '';
  protected to = '';
  protected readonly items = signal<AuditItem[]>([]);
  protected readonly cursor = signal<string | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly detailOpen = signal(false);
  protected readonly detail = signal<AuditDetail | null>(null);
  protected readonly diff = signal<DiffRow[]>([]);

  constructor() {
    void this.load(false);
  }

  protected label(action: string) {
    return AUDIT_ACTION_LABELS[action] ?? action;
  }

  async load(more: boolean) {
    this.loading.set(true);
    this.error.set(null);
    try {
      const page = await this.api.get<Page<AuditItem>>(
        `/api/audit${qs({ limit: 50, action: this.action, userId: this.userId, from: this.from, to: this.to, cursor: more ? this.cursor() : null })}`,
      );
      this.items.update((l) => (more ? [...l, ...page.items] : page.items));
      this.cursor.set(page.nextCursor);
    } catch (err) {
      this.error.set(toApiError(err).message);
    } finally {
      this.loading.set(false);
    }
  }

  async open(a: AuditItem) {
    this.detail.set(null);
    this.diff.set([]);
    this.detailOpen.set(true);
    try {
      const d = await this.api.get<AuditDetail>(`/api/audit/${a.id}`);
      this.detail.set(d);
      this.diff.set(buildDiff(d.before, d.after));
    } catch (err) {
      this.detailOpen.set(false);
      this.error.set(toApiError(err).message);
    }
  }
}

function show(v: unknown): string {
  if (v === undefined) return '';
  if (v === null) return '—';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

/** Tabla campo por campo; los campos que cambiaron se resaltan. */
export function buildDiff(before: unknown, after: unknown): DiffRow[] {
  const b = (before && typeof before === 'object' ? before : {}) as Record<string, unknown>;
  const a = (after && typeof after === 'object' ? after : {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  return keys.map((key) => {
    const bs = show(b[key]);
    const as = show(a[key]);
    return { key, before: bs, after: as, changed: before !== null && after !== null && bs !== as };
  });
}
