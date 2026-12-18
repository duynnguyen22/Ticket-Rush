import { EventStatus, UserRole } from '../src/generated/prisma/enums';
import { createUser, loginAs, resetDatabase, TestContext } from './helpers';

export async function seedCheckout(ctx: TestContext) {
  await resetDatabase(ctx.prisma);
  const organizerId = await createUser(
    ctx.prisma,
    'organizer@e2e.test',
    UserRole.ORGANIZER,
  );
  await createUser(ctx.prisma, 'buyer@e2e.test', UserRole.BUYER);
  const venue = await ctx.prisma.venue.create({
    data: { name: 'E2E Hall', address: '1 Test St', city: 'HCMC' },
  });
  const startsAt = new Date(Date.now() + 10 * 24 * 3600 * 1000);
  const event = await ctx.prisma.event.create({
    data: {
      title: 'Checkout event',
      status: EventStatus.PUBLISHED,
      venueId: venue.id,
      organizerId,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 3600_000),
      seats: {
        create: ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(
          (seatNumber) => ({
            section: 'A',
            rowLabel: '1',
            seatNumber,
            price: 100_000n,
          }),
        ),
      },
    },
    include: { seats: { orderBy: { seatNumber: 'asc' } } },
  });

  const seatIds = event.seats.map((seat) => seat.id);
  const token = await loginAs(ctx, 'buyer@e2e.test');
  return { token, seatIds };
}
