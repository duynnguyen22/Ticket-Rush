import request from 'supertest';
import { EventStatus, UserRole } from '../src/generated/prisma/enums';
import { ConditionalUpdateClaim } from '../src/modules/orders/claims/conditional-update.claim';
import { ForUpdateClaim } from '../src/modules/orders/claims/for-update.claim';
import { NaiveClaim } from '../src/modules/orders/claims/naive.claim';
import { SEAT_CLAIM, SeatClaim } from '../src/modules/orders/claims/seat-claim';
import {
  createTestApp,
  createUser,
  loginAs,
  resetDatabase,
  TestContext,
} from './helpers';

/**
 * Week 5: the race from Week 4, in-process. RIVALS buyers POST /orders for the
 * same seat at once; a correct strategy creates exactly one order. The naive
 * strategy only passes thanks to the unique index on active order items.
 */
const RIVALS = 10;
const STRATEGIES: [string, SeatClaim][] = [
  ['naive (saved by the unique index)', new NaiveClaim()],
  ['pessimistic (FOR UPDATE)', new ForUpdateClaim(false)],
  ['skip_locked (FOR UPDATE SKIP LOCKED)', new ForUpdateClaim(true)],
  ['optimistic (conditional UPDATE)', new ConditionalUpdateClaim()],
];

describe.each(STRATEGIES)('Concurrent buyers · %s', (_name, claim) => {
  let ctx: TestContext;
  let seatId: string;
  let tokens: string[];

  beforeAll(async () => {
    ctx = await createTestApp({ [SEAT_CLAIM]: claim });
    await resetDatabase(ctx.prisma);
    const organizerId = await createUser(
      ctx.prisma,
      'organizer@e2e.test',
      UserRole.ORGANIZER,
    );
    const venue = await ctx.prisma.venue.create({
      data: { name: 'E2E Hall', address: '1 Test St', city: 'HCMC' },
    });
    const startsAt = new Date(Date.now() + 10 * 24 * 3600 * 1000);
    const event = await ctx.prisma.event.create({
      data: {
        title: 'Flash sale',
        status: EventStatus.PUBLISHED,
        venueId: venue.id,
        organizerId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 3600_000),
        seats: {
          create: { section: 'A', rowLabel: '1', seatNumber: '1', price: 1n },
        },
      },
      include: { seats: true },
    });
    seatId = event.seats[0].id;
    const emails = Array.from(
      { length: RIVALS },
      (_, i) => `rival-${i}@e2e.test`,
    );
    for (const email of emails) {
      await createUser(ctx.prisma, email, UserRole.BUYER);
    }
    tokens = await Promise.all(emails.map((email) => loginAs(ctx, email)));
  });

  afterAll(() => ctx.app.close());

  it(`${RIVALS} parallel buyers of one seat -> exactly 1 order, the rest 409`, async () => {
    const responses = await Promise.all(
      tokens.map((token) =>
        request(ctx.app.getHttpServer())
          .post('/orders')
          .set('Authorization', `Bearer ${token}`)
          .send({ seatIds: [seatId] }),
      ),
    );
    const statuses = responses.map((res) => res.status).sort();
    expect(statuses).toEqual([201, ...Array<number>(RIVALS - 1).fill(409)]);

    const sold = await ctx.prisma.orderItem.count({ where: { seatId } });
    expect(sold).toBe(1);
    const seat = await ctx.prisma.seat.findUniqueOrThrow({
      where: { id: seatId },
    });
    expect(seat.status).toBe('HELD');
  });
});
