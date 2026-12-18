import { z } from 'zod';

/** How POST /orders claims seats (Week 5: compared with k6, see ADR-002). */
export const BUY_STRATEGIES = [
  'naive',
  'pessimistic',
  'skip_locked',
  'optimistic',
] as const;
export type BuyStrategy = (typeof BUY_STRATEGIES)[number];

const placeholders = new Set([
  'replace-with-at-least-32-random-characters',
  'local-only-replace-this-webhook-secret',
  'local-only-replace-this-ticket-secret',
]);

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    REDIS_URL: z.url().default('redis://localhost:6379'),
    CACHE_ENABLED: z.stringbool().default(true),
    CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(30),
    THROTTLE_ENABLED: z.stringbool().default(true),
    THROTTLE_TTL_SECONDS: z.coerce.number().int().positive().default(60),
    THROTTLE_IP_LIMIT: z.coerce.number().int().positive().default(600),
    THROTTLE_USER_LIMIT: z.coerce.number().int().positive().default(10),
    RUN_WORKERS: z.stringbool().default(true),
    PAYMENT_WEBHOOK_SECRET: z.string().min(32),
    TICKET_SIGNING_SECRET: z.string().min(32),
    MOCK_PAYMENT_DELAY_MS: z.coerce.number().int().nonnegative().default(750),
    PAYMENT_JOB_DELAY_MS: z.coerce.number().int().nonnegative().default(0),
    WAITING_ROOM_ENABLED: z.stringbool().default(false),
    WAITING_ROOM_ADMIT_PER_MINUTE: z.coerce
      .number()
      .int()
      .positive()
      .default(1200),
    WAITING_ROOM_TOKEN_TTL_SECONDS: z.coerce
      .number()
      .int()
      .positive()
      .default(120),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
    // true behind HTTPS (Phase 4); false for http://localhost
    COOKIE_SECURE: z.stringbool().default(false),
    BUY_STRATEGY: z.enum(BUY_STRATEGIES).default('pessimistic'),
    // How long POST /orders holds seats before an unpaid order expires (Week 6).
    HOLD_TTL_SECONDS: z.coerce.number().int().positive().default(600),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'test') return;
    for (const key of [
      'PAYMENT_WEBHOOK_SECRET',
      'TICKET_SIGNING_SECRET',
      'JWT_ACCESS_SECRET',
    ] as const) {
      if (placeholders.has(env[key].trim()))
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'Replace the example secret',
        });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Used by ConfigModule at startup: the app refuses to boot with bad config. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(
      `Invalid environment variables:\n${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
}
