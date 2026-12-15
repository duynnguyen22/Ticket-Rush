import { validateEnv } from './env.schema';

const DATABASE_URL = 'postgresql://user:pass@localhost:5433/db';

describe('validateEnv', () => {
  it('applies defaults and coerces PORT to a number', () => {
    const env = validateEnv({ DATABASE_URL, PORT: '4000' });

    expect(env).toEqual({ NODE_ENV: 'development', PORT: 4000, DATABASE_URL });
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
  });

  it('rejects a non-Postgres URL', () => {
    expect(() =>
      validateEnv({ DATABASE_URL: 'mysql://user:pass@localhost/db' }),
    ).toThrow(/DATABASE_URL/);
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(() => validateEnv({ DATABASE_URL, NODE_ENV: 'staging' })).toThrow(
      /NODE_ENV/,
    );
  });
});
