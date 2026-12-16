/**
 * Load-test seed: adds N BUYER accounts (loadtest-buyer-1..N@ticketrush.test) for k6.
 * Run after the main seed, which wipes all users: pnpm prisma db seed && pnpm seed:loadtest
 *
 * The password hash uses bcrypt cost 4 instead of 12. These are throwaway test accounts:
 * a cheap hash lets k6 log in 1,000 buyers in seconds instead of minutes, so the
 * load test measures the buy flow, not password hashing.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';
import { config } from 'dotenv';
import { PrismaClient, UserRole } from '../src/generated/prisma/client';

config({ path: '../.env', quiet: true });

const LOADTEST_BCRYPT_ROUNDS = 4;
const LOADTEST_PASSWORD = process.env.SEED_PASSWORD ?? 'TicketRush#2026';
const BUYER_COUNT = Number(process.env.LOADTEST_BUYERS ?? 1000);

function createClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

function buildBuyers(passwordHash: string) {
  return Array.from({ length: BUYER_COUNT }, (_, i) => ({
    email: `loadtest-buyer-${i + 1}@ticketrush.test`,
    fullName: `Load Test Buyer ${i + 1}`,
    role: UserRole.BUYER,
    passwordHash,
  }));
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed: NODE_ENV is production');
  }
  const prisma = createClient();
  try {
    const passwordHash = await bcrypt.hash(
      LOADTEST_PASSWORD,
      LOADTEST_BCRYPT_ROUNDS,
    );
    const { count } = await prisma.user.createMany({
      data: buildBuyers(passwordHash),
      skipDuplicates: true,
    });
    console.log(`Seeded ${count} load-test buyers.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
