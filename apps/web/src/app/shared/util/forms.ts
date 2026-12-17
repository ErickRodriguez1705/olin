interface ZodType<T> {
  safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } };
}
import type { ApiError } from '../../core/http/api-error';

export type FieldErrors = Record<string, string>;

/** Valida con el mismo esquema Zod que el backend y devuelve el primer error por campo. */
export function validate<T>(schema: ZodType<T>, value: unknown): { data: T; errors: null } | { data: null; errors: FieldErrors } {
  const r = schema.safeParse(value);
  if (r.success) return { data: r.data, errors: null };
  return { data: null, errors: issuesToErrors(r.error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message }))) };
}

export function issuesToErrors(issues: { path: string; message: string }[] = []): FieldErrors {
  const out: FieldErrors = {};
  for (const i of issues) out[i.path || '_'] ??= i.message;
  return out;
}

/** Errores de campo devueltos por la API (422/409 con issues). */
export function apiFieldErrors(e: ApiError): FieldErrors {
  return issuesToErrors(e.issues);
}

/** Quita claves vacías para no mandar "" donde el esquema espera un valor opcional. */
export function compact<T extends Record<string, unknown>>(v: T): Partial<T> {
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== '' && x !== null && x !== undefined)) as Partial<T>;
}

/** Arma ?a=1&b=2 omitiendo vacíos. */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== '' && v !== null && v !== undefined) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** Fecha de hoy en Lima como AAAA-MM-DD. */
export function todayLima(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima' }).format(d);
}
