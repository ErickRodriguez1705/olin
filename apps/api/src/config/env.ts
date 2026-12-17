import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.string().startsWith('postgres'),
  DATABASE_ADMIN_URL: z.string().startsWith('postgres').optional(),
  WEB_ORIGIN: z.url().default('http://localhost:4200'),
  SESSION_ABSOLUTE_HOURS: z.coerce.number().int().min(1).max(24).default(8),
  SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(240).default(30),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  TZ_BUSINESS: z.string().default('America/Lima'),
  /** Proxies de confianza para leer la IP real (Express "trust proxy"). En Docker detrás de nginx: uniquelocal. */
  TRUST_PROXY: z.string().default('loopback'),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Variables de entorno inválidas: ${detail}`);
  }
  if (parsed.data.NODE_ENV === 'production' && !parsed.data.COOKIE_SECURE) {
    throw new Error('En producción COOKIE_SECURE debe ser true (las cookies de sesión solo viajan por HTTPS)');
  }
  return parsed.data;
}

export const ENV = Symbol('ENV');
