/**
 * Dev seed: 3 users (one per role), 1 venue, 1 published event, 500 seats.
 * Wipes all data first, so it can be re-run any time. Run: pnpm prisma db seed
 */
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';
import { config } from 'dotenv';
import {
  EventStatus,
  Prisma,
  PrismaClient,
  UserRole,
} from '../src/generated/prisma/client';

config({ path: '../.env', quiet: true });

const BCRYPT_ROUNDS = 12;
// Local test password for all seed users; override with SEED_PASSWORD.
const SEED_PASSWORD = process.env.SEED_PASSWORD ?? 'TicketRush#2026';

const SEED_USERS = [
  {
    email: 'admin@ticketrush.test',
    fullName: 'Ada Admin',
    role: UserRole.ADMIN,
  },
  {
    email: 'organizer@ticketrush.test',
    fullName: 'Olly Organizer',
    role: UserRole.ORGANIZER,
  },
  {
    email: 'buyer@ticketrush.test',
    fullName: 'Bao Buyer',
    role: UserRole.BUYER,
  },
];

// 5 sections x 10 rows x 10 seats = 500 seats. Prices in VND.
const SECTION_PRICES: Record<string, bigint> = {
  A: 1_500_000n,
  B: 1_200_000n,
  C: 900_000n,
  D: 600_000n,
  E: 400_000n,
};
const ROWS_PER_SECTION = 10;
const SEATS_PER_ROW = 10;

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

function createClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

/** Children first, so foreign keys never block a delete. */
async function clearDatabase(prisma: PrismaClient): Promise<void> {
  await prisma.$transaction([
    prisma.orderEventReceipt.deleteMany(),
    prisma.outboxEvent.deleteMany(),
    prisma.payment.deleteMany(),
    prisma.orderItem.deleteMany(),
    prisma.order.deleteMany(),
    prisma.seat.deleteMany(),
    prisma.event.deleteMany(),
    prisma.venue.deleteMany(),
    prisma.user.deleteMany(),
  ]);
}

/** Returns the organizer's id, who owns the seeded event. */
async function seedUsers(prisma: PrismaClient): Promise<string> {
  let organizerId = '';
  for (const user of SEED_USERS) {
    const passwordHash = await bcrypt.hash(SEED_PASSWORD, BCRYPT_ROUNDS);
    const created = await prisma.user.create({
      data: { ...user, passwordHash },
    });
    if (user.role === UserRole.ORGANIZER) organizerId = created.id;
  }
  return organizerId;
}

async function seedEvent(
  prisma: PrismaClient,
  organizerId: string,
): Promise<string> {
  const startsAt = new Date(Date.now() + 30 * DAY_MS);
  const event = await prisma.event.create({
    data: {
      title: 'TicketRush Launch Night',
      description: 'The first flash sale. 500 seats, one chance.',
      startsAt,
      endsAt: new Date(startsAt.getTime() + 3 * HOUR_MS),
      status: EventStatus.PUBLISHED,
      organizer: { connect: { id: organizerId } },
      venue: {
        create: {
          name: 'Saigon Arena',
          address: '1 Nguyễn Huệ, Bến Nghé, District 1',
          city: 'Ho Chi Minh City',
        },
      },
    },
  });
  return event.id;
}

function buildSeats(eventId: string): Prisma.SeatCreateManyInput[] {
  return Object.entries(SECTION_PRICES).flatMap(([section, price]) =>
    Array.from({ length: ROWS_PER_SECTION * SEATS_PER_ROW }, (_, i) => ({
      eventId,
      section,
      rowLabel: String(Math.floor(i / SEATS_PER_ROW) + 1),
      seatNumber: String((i % SEATS_PER_ROW) + 1),
      price,
    })),
  );
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed: NODE_ENV is production');
  }
  const prisma = createClient();
  try {
    await clearDatabase(prisma);
    const organizerId = await seedUsers(prisma);
    const eventId = await seedEvent(prisma, organizerId);
    const { count } = await prisma.seat.createMany({
      data: buildSeats(eventId),
    });
    console.log(
      `Seeded ${SEED_USERS.length} users, 1 venue, 1 event, ${count} seats.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
