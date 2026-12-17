import * as z from 'zod';

/** Respuesta paginada por cursor: nextCursor es null cuando no hay más filas. */
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export const uuid = () => z.uuid({ message: 'Identificador inválido' });

/** Fecha de calendario YYYY-MM-DD (se interpreta en hora de Lima). */
export const isoDate = () => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');

/** Cantidad positiva como texto, hasta 3 decimales (NUMERIC 14,3). */
export const quantityString = () =>
  z
    .string()
    .trim()
    .regex(/^\d{1,11}(\.\d{1,3})?$/, 'Cantidad inválida: usa hasta 3 decimales')
    .refine((v) => Number(v) > 0, 'La cantidad debe ser mayor que 0');

/** Cantidad mayor o igual a 0 (stock mínimo, punto de reorden). */
export const nonNegativeQuantity = () =>
  z
    .string()
    .trim()
    .regex(/^\d{1,11}(\.\d{1,3})?$/, 'Cantidad inválida: usa hasta 3 decimales');

/** Costo unitario como texto, hasta 4 decimales (NUMERIC 14,4). */
export const costString = () =>
  z
    .string()
    .trim()
    .regex(/^\d{1,10}(\.\d{1,4})?$/, 'Costo inválido: usa hasta 4 decimales');

export const cursorSchema = () => z.string().regex(/^\d{1,19}$/, 'Cursor inválido');

export function decimalsOf(value: string): number {
  const i = value.indexOf('.');
  return i < 0 ? 0 : value.length - i - 1;
}
