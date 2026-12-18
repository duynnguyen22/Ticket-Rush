import { validateEnv } from './env.schema';

const VALID = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5433/db',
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

  it('rejects an unknown NODE_ENV', () => {
    expect(() => validateEnv({ ...VALID, NODE_ENV: 'staging' })).toThrow(
      /NODE_ENV/,
    );
  });
});
