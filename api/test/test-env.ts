import { config } from 'dotenv';
import { resolve } from 'node:path';

/**
 * Points the app at a separate database so e2e runs never wipe dev data.
 * DATABASE_URL_TEST wins; otherwise "<dev db>_test" on the same server.
 */
export function useTestEnvironment(): string {
  config({ path: resolve(__dirname, '../../.env'), quiet: true });
  const testUrl = process.env.DATABASE_URL_TEST ?? deriveTestUrl();
  if (testUrl === process.env.DATABASE_URL_DEV) {
    throw new Error('DATABASE_URL_TEST must not point at the dev database');
  }
  process.env.DATABASE_URL_TEST = testUrl;
  process.env.DATABASE_URL = testUrl;
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET ??= 'e2e-only-secret-'.padEnd(48, 'x');
  return testUrl;
}

function deriveTestUrl(): string {
  const devUrl = process.env.DATABASE_URL;
  if (!devUrl) throw new Error('DATABASE_URL is not set (see .env.example)');
  process.env.DATABASE_URL_DEV = devUrl;
  const url = new URL(devUrl);
  url.pathname = `${url.pathname}_test`;
  return url.toString();
}
