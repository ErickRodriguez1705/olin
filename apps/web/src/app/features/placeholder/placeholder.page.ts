import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'ik-placeholder-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="card empty">
      <h2>Página no encontrada</h2>
      <p>La dirección no existe o tu rol no tiene acceso.</p>
      <a class="btn" routerLink="/dashboard">Ir al Dashboard</a>
    </div>
  `,
  styles: `
    .empty { display: grid; justify-items: start; gap: var(--sp-3); padding: var(--sp-8); max-width: 520px; }
    h2 { font-size: var(--text-lg); }
    p { margin: 0; color: var(--text-muted); }
  `,
})
export class PlaceholderPage {}
