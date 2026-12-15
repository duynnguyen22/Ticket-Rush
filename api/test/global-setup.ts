import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { useTestEnvironment } from './test-env';

/** Runs once before all e2e files: creates the test database if needed and applies migrations. */
export default function globalSetup(): void {
  const databaseUrl = useTestEnvironment();
  execSync('pnpm prisma migrate deploy', {
    cwd: resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'ignore',
  });
}
