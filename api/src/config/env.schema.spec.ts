import { validateEnv } from './env.schema';

const VALID = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5433/db',
  TICKET_SIGNING_SECRET: 't'.repeat(32),
  PAYMENT_WEBHOOK_SECRET: 'y'.repeat(32),
  JWT_ACCESS_SECRET: 'x'.repeat(32),
};

describe('validateEnv', () => {
  it('applies defaults and coerces numbers and booleans', () => {
    const env = validateEnv({ ...VALID, PORT: '4000', COOKIE_SECURE: 'true' });

    expect(env).toEqual({
      ...VALID,
      NODE_ENV: 'development',
      PORT: 4000,
      REDIS_URL: 'redis://localhost:6379',
      CACHE_ENABLED: true,
      CACHE_TTL_SECONDS: 30,
      THROTTLE_ENABLED: true,
      THROTTLE_TTL_SECONDS: 60,
      THROTTLE_IP_LIMIT: 600,
      THROTTLE_USER_LIMIT: 10,
      RUN_WORKERS: true,
      MOCK_PAYMENT_DELAY_MS: 750,
      PAYMENT_JOB_DELAY_MS: 0,
      WAITING_ROOM_ENABLED: false,
      WAITING_ROOM_ADMIT_PER_MINUTE: 1200,
      WAITING_ROOM_TOKEN_TTL_SECONDS: 120,
      JWT_ACCESS_TTL_SECONDS: 900,
      REFRESH_TOKEN_TTL_DAYS: 7,
      COOKIE_SECURE: true,
      BUY_STRATEGY: 'pessimistic',
      HOLD_TTL_SECONDS: 600,
    });
  });

  it('can disable cache and throttle independently and rejects invalid windows', () => {
    const env = validateEnv({
      ...VALID,
      CACHE_ENABLED: 'false',
      THROTTLE_ENABLED: 'true',
    });
    expect(env.CACHE_ENABLED).toBe(false);
    expect(env.THROTTLE_ENABLED).toBe(true);
    for (const key of [
      'CACHE_TTL_SECONDS',
      'THROTTLE_TTL_SECONDS',
      'THROTTLE_IP_LIMIT',
      'THROTTLE_USER_LIMIT',
    ]) {
      expect(() => validateEnv({ ...VALID, [key]: '0' })).toThrow(key);
    }
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(() => validateEnv({ ...VALID, DATABASE_URL: undefined })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('rejects a non-Postgres URL', () => {
    expect(() =>
      validateEnv({ ...VALID, DATABASE_URL: 'mysql://user:pass@localhost/db' }),
    ).toThrow(/DATABASE_URL/);
  });

  it('rejects a JWT secret shorter than 32 characters', () => {
    expect(() => validateEnv({ ...VALID, JWT_ACCESS_SECRET: 'short' })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
  });

  it('rejects a short webhook secret', () => {
    expect(() =>
      validateEnv({ ...VALID, PAYMENT_WEBHOOK_SECRET: 'short' }),
    ).toThrow(/PAYMENT_WEBHOOK_SECRET/);
  });

  it.each([
    ['JWT_ACCESS_SECRET', 'replace-with-at-least-32-random-characters'],
    ['PAYMENT_WEBHOOK_SECRET', 'local-only-replace-this-webhook-secret'],
    ['TICKET_SIGNING_SECRET', 'local-only-replace-this-ticket-secret'],
  ])('refuses sample %s outside tests', (key, value) => {
    const env = { ...VALID, [key]: value };
    expect(() => validateEnv(env)).toThrow(key);
    expect(() => validateEnv({ ...env, NODE_ENV: 'production' })).toThrow(key);
    expect(() => validateEnv({ ...env, NODE_ENV: 'test' })).not.toThrow();
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(() => validateEnv({ ...VALID, NODE_ENV: 'staging' })).toThrow(
      /NODE_ENV/,
    );
  });
});
