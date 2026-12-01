import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: ['.env.local', '.env'], quiet: true });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI: z.string().trim().optional(),
  MONGODB_TEST_URI: z.string().trim().optional(),
  CLIENT_ORIGIN: z.string().trim().default('http://localhost:3000'),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16, 'JWT_ACCESS_SECRET must be at least 16 characters')
    .default('dev_only_access_secret_replace_in_production_32chars'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16, 'JWT_REFRESH_SECRET must be at least 16 characters')
    .default('dev_only_refresh_secret_replace_in_production_32chars'),
  JWT_ACCESS_EXPIRES_IN: z.string().trim().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().trim().default('7d'),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('lax'),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(30000),
  MAX_LOGIN_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
  LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
  PAYMENT_WEBHOOK_SECRET: z.string().trim().optional(),
  REDIS_URL: z.string().trim().optional(),
  SENTRY_DSN: z.string().trim().optional(),
  CLOUDINARY_CLOUD_NAME: z.string().trim().optional(),
  CLOUDINARY_API_KEY: z.string().trim().optional(),
  CLOUDINARY_API_SECRET: z.string().trim().optional(),
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: z.string().trim().optional(),
  SMTP_PASS: z.string().trim().optional(),
  SMTP_FROM: z.string().trim().default('no-reply@trackflow.app'),
});

export function loadEnv(overrides = {}) {
  const raw = { ...process.env, ...overrides };
  const parsed = envSchema.safeParse(raw);

  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid server environment configuration: ${details}`);
  }

  const data = parsed.data;

  if (
    data.MONGODB_URI &&
    (/<[^>]+>/.test(data.MONGODB_URI) || /@cluster\.mongodb\.net(?:\/|\?|$)/i.test(data.MONGODB_URI))
  ) {
    throw new Error(
      'MONGODB_URI still contains example placeholders. Set a valid MongoDB connection URI in server/.env.local.'
    );
  }

  const cookieSecure = data.COOKIE_SECURE ?? data.NODE_ENV === 'production';

  if (data.NODE_ENV === 'production') {
    if (!data.MONGODB_URI) {
      throw new Error('MONGODB_URI is required in production.');
    }
    if (data.JWT_ACCESS_SECRET.length < 32 || data.JWT_REFRESH_SECRET.length < 32) {
      throw new Error('JWT secrets must be at least 32 characters in production.');
    }
    if (data.COOKIE_SAME_SITE === 'none' && !cookieSecure) {
      throw new Error('COOKIE_SECURE must be true when COOKIE_SAME_SITE is none in production.');
    }
  }

  return {
    ...data,
    isProd: data.NODE_ENV === 'production',
    isTest: data.NODE_ENV === 'test',
    cookieSecure,
    allowedOrigins: data.CLIENT_ORIGIN.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  };
}

export const env = loadEnv();
