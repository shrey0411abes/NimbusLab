import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  CSRF_SECRET: z.string().min(32, 'CSRF_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('2h'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:3000'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;

  const isTest = process.env.NODE_ENV === 'test';
  const raw = {
    ...process.env,
    // Test runner populates dynamic in-memory URI; ephemeral secrets only for isolated test runs.
    MONGODB_URI: process.env.MONGODB_URI ?? (isTest ? 'mongodb://127.0.0.1:27017/nimbuslab_test' : undefined),
    JWT_SECRET: process.env.JWT_SECRET ?? (isTest ? 'test-only-ephemeral-jwt-secret-key' : undefined),
    CSRF_SECRET: process.env.CSRF_SECRET ?? (isTest ? 'test-only-ephemeral-csrf-secret-key' : undefined),
  };

  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}

export function getAllowedOrigins(): string[] {
  return getEnv()
    .ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function resetEnvCacheForTests(): void {
  cachedEnv = null;
}
