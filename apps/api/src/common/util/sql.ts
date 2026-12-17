/** Arma un WHERE con parámetros numerados ($1, $2, …) sin concatenar valores en el SQL. */
export class SqlWhere {
  readonly params: unknown[] = [];
  private readonly parts: string[] = [];

  /** Agrega una condición; cada "?" se reemplaza por el siguiente parámetro. */
  add(condition: string, ...values: unknown[]): this {
    let i = 0;
    const text = condition.replace(/\?/g, () => {
      this.params.push(values[i++]);
      return `$${this.params.length}`;
    });
    this.parts.push(text);
    return this;
  }

  /** Reserva un parámetro y devuelve su marcador, para LIMIT u ORDER. */
  param(value: unknown): string {
    this.params.push(value);
    return `$${this.params.length}`;
  }

  toString(): string {
    return this.parts.length ? `WHERE ${this.parts.join(' AND ')}` : '';
  }
}

/** Escapa % y _ para usar texto del usuario dentro de ILIKE. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Límite superior exclusivo de un día en hora de Lima, como timestamptz. */
export const LIMA = 'America/Lima';
